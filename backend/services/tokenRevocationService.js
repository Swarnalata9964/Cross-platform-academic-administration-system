const crypto = require("crypto");
const db = require("../config/database");

/**
 * Academic Administration System
 * Token Revocation Service (Phase 32)
 *
 * Manages server-side JWT invalidation and revocation tracking.
 * All tokens are stored and queried using SHA-256 cryptographic hashes
 * to prevent raw JWT exposure in database records and server logs.
 */

/**
 * Format a Date object, timestamp, or date string into a MySQL UTC DATETIME string.
 * Format: "YYYY-MM-DD HH:MM:SS"
 *
 * @param {Date|number|string} expiresAt - Expiration timestamp or date representation
 * @returns {string} MySQL UTC DATETIME string
 */
const formatExpiryToUtcDatetime = (expiresAt) => {
    let date;

    if (expiresAt instanceof Date) {
        date = expiresAt;
    } else if (typeof expiresAt === "number") {
        // Handle Unix epoch seconds (standard JWT exp) vs milliseconds
        const ms = expiresAt < 10000000000 ? expiresAt * 1000 : expiresAt;
        date = new Date(ms);
    } else if (typeof expiresAt === "string" && expiresAt.trim() !== "") {
        date = new Date(expiresAt);
    } else {
        throw new Error("Invalid expiresAt parameter: expected Date, epoch number, or ISO date string");
    }

    if (isNaN(date.getTime())) {
        throw new Error("Invalid expiresAt value: unable to parse valid date");
    }

    // toISOString() yields UTC: "YYYY-MM-DDTHH:MM:SS.sssZ" -> slice to "YYYY-MM-DD HH:MM:SS"
    return date.toISOString().slice(0, 19).replace("T", " ");
};

/**
 * Compute SHA-256 hexadecimal hash of a JWT token.
 * Raw JWT strings are never persisted or logged.
 *
 * @param {string} token - The raw JWT token string
 * @returns {string} 64-character lowercase hex digest
 */
const hashToken = (token) => {
    if (!token || typeof token !== "string" || !token.trim()) {
        throw new Error("Invalid token: token must be a non-empty string");
    }
    return crypto.createHash("sha256").update(token.trim()).digest("hex");
};

/**
 * Revoke an active JWT token by recording its hash in the database.
 * Duplicate revocations are handled idempotently via ER_DUP_ENTRY handling.
 *
 * @param {string} token - Raw JWT token string
 * @param {number|string} userId - ID of the authenticated user
 * @param {Date|number|string} expiresAt - Expiration date/time of the token
 * @returns {Promise<{success: boolean, revoked: boolean, alreadyRevoked?: boolean}>}
 */
const revokeToken = async (token, userId, expiresAt) => {
    const tokenHash = hashToken(token);

    const numericUserId = parseInt(userId, 10);
    if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
        throw new Error("Invalid userId: must be a positive integer");
    }

    const formattedExpiry = formatExpiryToUtcDatetime(expiresAt);

    try {
        await db.query(
            "INSERT INTO revoked_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            [tokenHash, numericUserId, formattedExpiry]
        );
        return { success: true, revoked: true };
    } catch (err) {
        // Idempotent handling: duplicate key error means already revoked
        if (err && err.code === "ER_DUP_ENTRY") {
            return { success: true, revoked: false, alreadyRevoked: true };
        }
        // Propagate all other database errors to caller
        throw err;
    }
};

/**
 * Check whether a token has been revoked.
 * Propagates database errors to caller so authentication middleware can fail closed.
 *
 * @param {string} token - Raw JWT token string
 * @returns {Promise<boolean>} True if token is revoked, false otherwise
 */
const isTokenRevoked = async (token) => {
    if (!token || typeof token !== "string" || !token.trim()) {
        return false;
    }

    const tokenHash = hashToken(token);

    const [rows] = await db.query(
        "SELECT 1 FROM revoked_tokens WHERE token_hash = ? LIMIT 1",
        [tokenHash]
    );

    return rows.length > 0;
};

/**
 * Generate a deterministic, collision-resistant MySQL advisory lock name.
 * MySQL 5.5 truncates advisory lock names to 64 characters.
 *
 * Pattern: <sanitizedPrefix32>_<hash16>_token_cleanup
 * Total maximum length: 32 (prefix) + 1 (_) + 16 (hash) + 14 (_token_cleanup) = 63 characters (<= 64 chars).
 *
 * @param {string} [databaseName] - Optional explicit database name (defaults to process.env.DB_NAME or "ams")
 * @returns {string} Deterministic, collision-resistant lock name <= 64 characters
 */
const getCleanupLockName = (databaseName) => {
    const rawDb = String(databaseName || process.env.DB_NAME || "ams").trim().toLowerCase();
    const hash = crypto.createHash("sha256").update(rawDb).digest("hex").slice(0, 16);
    const sanitizedPrefix = rawDb.replace(/[^a-z0-9_]/g, "_").slice(0, 32);
    return `${sanitizedPrefix}_${hash}_token_cleanup`;
};

/**
 * Remove expired token records from the database in a bounded batch.
 * Only tokens whose expires_at is strictly in the past (UTC) are removed.
 *
 * @param {number} [batchSize=1000] - Maximum rows to delete in this execution (clamped 1-10000)
 * @returns {Promise<{success: boolean, deletedCount: number}>}
 */
const cleanupExpiredTokens = async (batchSize = 1000) => {
    const limit = Math.min(Math.max(parseInt(batchSize, 10) || 1000, 1), 10000);
    const nowUtc = new Date().toISOString().slice(0, 19).replace("T", " ");

    const [result] = await db.query(
        "DELETE FROM revoked_tokens WHERE expires_at < ? ORDER BY expires_at ASC LIMIT ?",
        [nowUtc, limit]
    );

    return {
        success: true,
        deletedCount: result ? result.affectedRows : 0
    };
};

/**
 * Remove expired token records across all batches using cross-process MySQL advisory locking.
 * Uses a single dedicated connection checked out from the pool to acquire GET_LOCK(),
 * execute all deletion batches, and cleanly release the lock via RELEASE_LOCK().
 *
 * If the lock is held by another process, skips immediately without executing any DELETE.
 *
 * @param {number} [batchSize=1000] - Maximum rows to delete per batch (clamped 1-10000)
 * @param {string} [databaseName] - Optional explicit database name for lock scoping
 * @returns {Promise<{success: boolean, skipped: boolean, deletedCount: number, reason?: string}>}
 */
const cleanupExpiredTokensWithLock = async (batchSize = 1000, databaseName) => {
    const limit = Math.min(Math.max(parseInt(batchSize, 10) || 1000, 1), 10000);
    const lockName = getCleanupLockName(databaseName);

    let connection;
    let lockAcquired = false;

    try {
        connection = await db.getConnection();

        // 1. Non-blocking lock acquisition (timeout = 0)
        const [lockRows] = await connection.query(
            "SELECT GET_LOCK(?, 0) AS lock_status",
            [lockName]
        );

        const lockStatus = lockRows && lockRows[0] ? lockRows[0].lock_status : null;

        if (lockStatus === 0) {
            // Lock is held by another process; skip execution safely
            return {
                success: true,
                skipped: true,
                reason: `Lock '${lockName}' is currently held by another process`,
                deletedCount: 0
            };
        }

        if (lockStatus !== 1) {
            throw new Error(`Failed to acquire advisory lock '${lockName}': returned ${lockStatus}`);
        }

        lockAcquired = true;

        // 2. Perform bounded deletions on THIS SAME connection
        const nowUtc = new Date().toISOString().slice(0, 19).replace("T", " ");
        let totalDeleted = 0;
        let batchDeleted = 0;

        do {
            const [result] = await connection.query(
                "DELETE FROM revoked_tokens WHERE expires_at < ? ORDER BY expires_at ASC LIMIT ?",
                [nowUtc, limit]
            );
            batchDeleted = result ? result.affectedRows : 0;
            totalDeleted += batchDeleted;
        } while (batchDeleted === limit);

        return {
            success: true,
            skipped: false,
            deletedCount: totalDeleted
        };
    } finally {
        if (connection) {
            let releaseConfirmed = false;

            if (lockAcquired) {
                try {
                    const [releaseRows] = await connection.query(
                        "SELECT RELEASE_LOCK(?) AS release_status",
                        [lockName]
                    );
                    const releaseStatus = releaseRows && releaseRows[0] ? releaseRows[0].release_status : null;
                    if (releaseStatus === 1) {
                        releaseConfirmed = true;
                    } else {
                        console.error(`[LOCK WARNING] RELEASE_LOCK('${lockName}') returned unexpected status: ${releaseStatus}`);
                    }
                } catch (releaseErr) {
                    console.error(`[LOCK ERROR] Error during RELEASE_LOCK('${lockName}'): ${releaseErr.message}`);
                }
            }

            if (lockAcquired && !releaseConfirmed) {
                // If lock cannot be confirmed released, destroy connection to force MySQL server
                // to close the session and release all advisory locks immediately.
                connection.destroy();
            } else {
                connection.release();
            }
        }
    }
};

module.exports = {
    hashToken,
    revokeToken,
    isTokenRevoked,
    cleanupExpiredTokens,
    cleanupExpiredTokensWithLock,
    formatExpiryToUtcDatetime,
    getCleanupLockName
};

