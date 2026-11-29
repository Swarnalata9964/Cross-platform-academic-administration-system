const db = require("../config/database");
const bcrypt = require("bcrypt");
const auditLogService = require("./auditLogService");

const SALT_ROUNDS = 10;

/**
 * Find user by email for authentication verification.
 * Only retrieves fields needed for authentication.
 * Uses parameterized queries to prevent SQL injection.
 * @param {string} email
 * @returns {Promise<Object|null>}
 */
const findUserByEmail = async (email) => {
    const [rows] = await db.query(
        "SELECT user_id, email, password_hash, password_hash_version, token_version, role, status FROM users WHERE email = ?",
        [email]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Find safe user information by user ID.
 * Excludes password_hash.
 * @param {number|string} userId
 * @returns {Promise<Object|null>}
 */
const findUserById = async (userId) => {
    const [rows] = await db.query(
        "SELECT user_id, email, role, status, token_version, password_hash_version FROM users WHERE user_id = ?",
        [userId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Authenticate user credentials.
 * Handles user existence, account status, versioned password verification,
 * and safe CAS opportunistic migration for eligible legacy credentials.
 *
 * @param {string} email
 * @param {string} password
 * @returns {Promise<Object>}
 */
const authenticateUser = async (email, password) => {
    const trimmedEmail = typeof email === "string" ? email.trim() : "";

    const user = await findUserByEmail(trimmedEmail);

    // If user does not exist, return generic credential error
    if (!user) {
        return {
            success: false,
            statusCode: 401,
            message: "Invalid email or password"
        };
    }

    // Check account status
    if (user.status !== "ACTIVE") {
        return {
            success: false,
            statusCode: 403,
            message: "Account is inactive"
        };
    }

    const hashVersion = user.password_hash_version ?? 1;
    let isMatch = false;

    if (hashVersion === 1) {
        // Legacy Credential Verification (password_hash_version = 1):
        // 1. Do not pre-normalize; compare raw string first
        isMatch = await bcrypt.compare(password, user.password_hash);

        // 2. Secondary fallback check if raw comparison fails and input differs from its NFC form
        if (!isMatch && typeof password.normalize === "function") {
            const normalized = password.normalize("NFC");
            if (password !== normalized) {
                isMatch = await bcrypt.compare(normalized, user.password_hash);
            }
        }

        if (!isMatch) {
            return {
                success: false,
                statusCode: 401,
                message: "Invalid email or password"
            };
        }

        // 3. Safe opportunistic CAS migration on successful login:
        // Only migrate if both raw and normalized byte lengths satisfy bcrypt's 72-byte safe boundary
        const rawByteLength = Buffer.byteLength(password, "utf8");
        const normalized = typeof password.normalize === "function" ? password.normalize("NFC") : password;
        const normByteLength = Buffer.byteLength(normalized, "utf8");

        if (rawByteLength <= 72 && normByteLength <= 72) {
            const originalHash = user.password_hash;
            const targetUserId = user.user_id;

            // Execute in background so login response is not delayed; failure is non-fatal
            (async () => {
                try {
                    const newHash = await bcrypt.hash(normalized, SALT_ROUNDS);
                    // Compare-and-Swap (CAS): update only if password_hash has not changed concurrently
                    const [casResult] = await db.query(
                        `UPDATE users 
                         SET password_hash = ?, 
                             password_hash_version = 2, 
                             updated_at = NOW() 
                         WHERE user_id = ? 
                           AND password_hash = ? 
                           AND password_hash_version = 1`,
                        [newHash, targetUserId, originalHash]
                    );

                    if (casResult.affectedRows > 0) {
                        // Successfully migrated legacy hash to version 2 — log the upgrade
                        try {
                            await auditLogService.createAuditLog({
                                user_id: targetUserId,
                                action: "PASSWORD_HASH_UPGRADE",
                                entity_type: "USER",
                                entity_id: targetUserId,
                                details: { old_version: 1, new_version: 2 }
                            });
                        } catch (auditErr) {
                            console.warn("[AUTH WARNING] Audit log for hash upgrade failed:", auditErr.message);
                        }
                    }
                } catch (migrationErr) {
                    // Non-fatal warning — does not disrupt authenticated user session
                    console.warn(`[AUTH WARNING] Opportunistic migration failed for user ${targetUserId}:`, migrationErr.message);
                }
            })();
        }
    } else {
        // Modern Credential Verification (password_hash_version = 2):
        // Strict NFC normalization and byte boundary check
        const normalized = typeof password.normalize === "function" ? password.normalize("NFC") : password;
        const normByteLength = Buffer.byteLength(normalized, "utf8");

        if (normByteLength > 72) {
            return {
                success: false,
                statusCode: 401,
                message: "Invalid email or password"
            };
        }

        isMatch = await bcrypt.compare(normalized, user.password_hash);
        if (!isMatch) {
            return {
                success: false,
                statusCode: 401,
                message: "Invalid email or password"
            };
        }
    }

    // Return safe user information with verified token_version snapshot
    return {
        success: true,
        statusCode: 200,
        user: {
            user_id: user.user_id,
            email: user.email,
            role: user.role,
            status: user.status,
            token_version: user.token_version ?? 0,
            password_hash_version: user.password_hash_version ?? 1
        }
    };
};

module.exports = {
    findUserByEmail,
    findUserById,
    authenticateUser
};
