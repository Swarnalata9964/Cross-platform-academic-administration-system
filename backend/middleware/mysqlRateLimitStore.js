const crypto = require("crypto");
const defaultDb = require("../config/database");

/**
 * MySQL-backed distributed rate limit store for express-rate-limit v8+.
 * Compatible with MySQL 5.5.41+ and PM2 cluster mode.
 *
 * Provides atomic counter increments using row-level locking (SELECT ... FOR UPDATE)
 * within short, dedicated transactions to ensure all independent application workers
 * share the exact same rate-limiting state.
 */
class MySQLRateLimitStore {
    /**
     * @param {Object} [options]
     * @param {Object} [options.db] - mysql2 connection/pool instance
     * @param {string} [options.tableName='rate_limits'] - Name of the rate_limits table
     */
    constructor(options = {}) {
        this.db = options.db || defaultDb;
        this.tableName = options.tableName || "rate_limits";
        this.windowMs = 15 * 60 * 1000; // default fallback: 15 minutes
        this.localKeys = false; // informs express-rate-limit that keys are distributed
    }

    /**
     * Initializes the store with options from express-rate-limit
     * @param {Object} options
     */
    init(options) {
        if (options && typeof options.windowMs === "number") {
            this.windowMs = options.windowMs;
        }
    }

    /**
     * Increments the hit count for a client key
     * @param {string} key
     * @returns {Promise<{totalHits: number, resetTime: Date}>}
     */
    async increment(key) {
        const connection = await this.db.getConnection();
        try {
            await connection.beginTransaction();

            const [rows] = await connection.query(
                `SELECT total_hits, reset_time FROM ${this.tableName} WHERE rate_key = ? FOR UPDATE`,
                [key]
            );

            const now = Date.now();
            let totalHits;
            let resetTimeMs;

            if (rows.length === 0 || Number(rows[0].reset_time) <= now) {
                totalHits = 1;
                resetTimeMs = now + this.windowMs;

                await connection.query(
                    `INSERT INTO ${this.tableName} (rate_key, total_hits, reset_time) VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE total_hits = ?, reset_time = ?`,
                    [key, totalHits, resetTimeMs, totalHits, resetTimeMs]
                );
            } else {
                totalHits = Number(rows[0].total_hits) + 1;
                resetTimeMs = Number(rows[0].reset_time);

                await connection.query(
                    `UPDATE ${this.tableName} SET total_hits = total_hits + 1 WHERE rate_key = ?`,
                    [key]
                );
            }

            await connection.commit();

            return {
                totalHits,
                resetTime: new Date(resetTimeMs)
            };
        } catch (err) {
            await connection.rollback();
            throw err;
        } finally {
            connection.release();
        }
    }

    /**
     * Decrements the hit counter for a key (used for skipSuccessfulRequests)
     * @param {string} key
     */
    async decrement(key) {
        try {
            await this.db.query(
                `UPDATE ${this.tableName} SET total_hits = GREATEST(0, total_hits - 1) WHERE rate_key = ?`,
                [key]
            );
        } catch (err) {
            console.error("[RATE-LIMIT STORE DECREMENT ERROR]:", err.message);
        }
    }

    /**
     * Resets the hit counter for a specific key
     * @param {string} key
     */
    async resetKey(key) {
        try {
            await this.db.query(
                `DELETE FROM ${this.tableName} WHERE rate_key = ?`,
                [key]
            );
        } catch (err) {
            console.error("[RATE-LIMIT STORE RESETKEY ERROR]:", err.message);
        }
    }

    /**
     * Resets all keys in the store
     */
    async resetAll() {
        try {
            await this.db.query(`DELETE FROM ${this.tableName}`);
        } catch (err) {
            console.error("[RATE-LIMIT STORE RESETALL ERROR]:", err.message);
        }
    }

    /**
     * Fetches current hit count and reset time for a key
     * @param {string} key
     * @returns {Promise<{totalHits: number, resetTime: Date}|undefined>}
     */
    async get(key) {
        try {
            const [rows] = await this.db.query(
                `SELECT total_hits, reset_time FROM ${this.tableName} WHERE rate_key = ?`,
                [key]
            );
            if (rows.length === 0) return undefined;

            const now = Date.now();
            const resetTimeMs = Number(rows[0].reset_time);
            if (resetTimeMs <= now) return undefined;

            return {
                totalHits: Number(rows[0].total_hits),
                resetTime: new Date(resetTimeMs)
            };
        } catch (err) {
            console.error("[RATE-LIMIT STORE GET ERROR]:", err.message);
            return undefined;
        }
    }
}

/**
 * Derives a privacy-preserving keyed HMAC identifier for account-based rate limiting.
 * Plaintext email addresses are never persisted in the rate limit table.
 *
 * @param {string} email
 * @returns {string}
 */
const deriveAccountRateLimitKey = (email) => {
    const normalized = String(email || "").trim().toLowerCase();
    const secret = process.env.JWT_SECRET || "ams_rate_limit_secret_fallback";
    const hmac = crypto.createHmac("sha256", secret).update(normalized).digest("hex");
    return `rl:acct:${hmac}`;
};

/**
 * Derives an IP rate limit key.
 * @param {Object} req - Express request
 * @param {string} [prefix='rl:ip']
 * @returns {string}
 */
const deriveIpRateLimitKey = (req, prefix = "rl:ip") => {
    const rawIp = req.ip || req.headers["x-forwarded-for"] || req.connection?.remoteAddress || "127.0.0.1";
    const cleanIp = String(rawIp).split(",")[0].trim();
    return `${prefix}:${cleanIp}`;
};

module.exports = {
    MySQLRateLimitStore,
    deriveAccountRateLimitKey,
    deriveIpRateLimitKey
};

