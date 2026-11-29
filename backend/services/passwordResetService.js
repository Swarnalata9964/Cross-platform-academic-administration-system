const crypto = require("crypto");
const bcrypt = require("bcrypt");
const defaultDb = require("../config/database");
const emailService = require("./emailService");
const auditLogService = require("./auditLogService");
const notificationService = require("./notificationService");

const SALT_ROUNDS = 10;
const TOKEN_LIFESPAN_MINUTES = 15;
const MAX_OUTSTANDING_TOKENS = 3;
const EMAIL_COOLDOWN_SECONDS = 120; // 2 minutes

// Common/compromised password dictionary for NIST SP 800-63B-4 checks
const COMMON_PASSWORDS = new Set([
    "password1234567",
    "passwordpassword",
    "123456789012345",
    "academicadmin2026",
    "administrator123",
    "changethispassword",
    "qwertyuiopasdfg",
    "letmeinpleasenow",
    "welcome12345678",
    "passphrase12345"
]);

/**
 * Validate password against NIST SP 800-63B-4 policy
 * @param {string} password
 * @param {string} [confirmPassword]
 * @param {string} [email]
 */
const validatePasswordPolicy = (password, confirmPassword, email = "") => {
    if (typeof password !== "string" || !password) {
        const error = new Error("Password is required");
        error.statusCode = 400;
        throw error;
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
        const error = new Error("Passwords do not match");
        error.statusCode = 400;
        throw error;
    }

    // 1. NFC Normalization
    const normalized = password.normalize("NFC");

    // 2. Minimum 10 Unicode code points (institutional policy)
    const codePointLength = [...normalized].length;
    if (codePointLength < 10) {
        const error = new Error("Password must be at least 10 characters long");
        error.statusCode = 400;
        throw error;
    }

    // 3. Maximum 72 UTF-8 bytes (bcrypt boundary) — strictly reject, never truncate
    const byteLength = Buffer.byteLength(normalized, "utf8");
    if (byteLength > 72) {
        const error = new Error("Password exceeds the maximum supported length of 72 bytes. Please choose a shorter passphrase.");
        error.statusCode = 400;
        throw error;
    }

    // 4. Compromised/common password blocking
    const lower = normalized.toLowerCase();
    if (COMMON_PASSWORDS.has(lower)) {
        const error = new Error("Password is too common or easily guessed. Please choose a more unique passphrase.");
        error.statusCode = 400;
        throw error;
    }

    // Reject password matching user's email local-part
    if (email) {
        const localPart = email.split("@")[0].toLowerCase();
        if (localPart && localPart.length >= 3 && lower.includes(localPart)) {
            const error = new Error("Password cannot contain your username or email address.");
            error.statusCode = 400;
            throw error;
        }
    }

    return normalized;
};

/**
 * Compute SHA-256 hash of raw token
 * @param {string} token
 * @returns {string}
 */
const hashToken = (token) => {
    return crypto.createHash("sha256").update(token).digest("hex");
};

/**
 * Request password reset (POST /api/auth/forgot-password)
 * Implements enumeration-resistant response, accumulation cap (max 3),
 * outbound email cooldown (2 min), and post-commit delivery.
 *
 * @param {string} email
 * @param {Object} [dbInstance]
 * @returns {Promise<{success: boolean, message: string}>}
 */
const requestPasswordReset = async (email, dbInstance = defaultDb) => {
    const GENERIC_RESPONSE = {
        success: true,
        message: "If an active account exists with that email address, password reset instructions have been sent."
    };

    if (!email || typeof email !== "string" || !email.trim()) {
        const error = new Error("A valid email address is required");
        error.statusCode = 400;
        throw error;
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Preliminary non-locking lookup to check user existence and status
    const [users] = await dbInstance.query(
        "SELECT user_id, email, status FROM users WHERE email = ?",
        [normalizedEmail]
    );

    if (users.length === 0 || users[0].status !== "ACTIVE") {
        // Reduced-discrepancy delay to prevent timing-based email enumeration
        await new Promise((resolve) => setTimeout(resolve, 150 + Math.floor(Math.random() * 100)));
        return GENERIC_RESPONSE;
    }

    const user = users[0];
    const rawToken = crypto.randomBytes(32).toString("hex"); // 256 bits of entropy
    const tokenHash = hashToken(rawToken);

    const connection = await dbInstance.getConnection();
    let tokenCreated = false;

    try {
        await connection.beginTransaction();

        // Step 1: Lock user row (Lock Order: users first)
        const [lockedUser] = await connection.query(
            "SELECT user_id, status FROM users WHERE user_id = ? FOR UPDATE",
            [user.user_id]
        );

        if (lockedUser.length === 0 || lockedUser[0].status !== "ACTIVE") {
            await connection.rollback();
            return GENERIC_RESPONSE;
        }

        // Step 2: Check outstanding unexpired tokens cap (max 3)
        const [countRows] = await connection.query(
            `SELECT COUNT(*) AS outstanding 
             FROM password_reset_tokens 
             WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW()`,
            [user.user_id]
        );

        if (countRows[0]?.outstanding >= MAX_OUTSTANDING_TOKENS) {
            // Cap reached: do not issue another token; existing valid tokens remain usable
            await connection.rollback();
            return GENERIC_RESPONSE;
        }

        // Step 3: Check outbound email cooldown (2 minutes)
        const [recentRows] = await connection.query(
            `SELECT created_at 
             FROM password_reset_tokens 
             WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW() 
             ORDER BY created_at DESC LIMIT 1`,
            [user.user_id]
        );

        if (recentRows.length > 0) {
            const timeSinceLast = (Date.now() - new Date(recentRows[0].created_at).getTime()) / 1000;
            if (timeSinceLast < EMAIL_COOLDOWN_SECONDS) {
                // Cooldown active: do not dispatch duplicate email; do not invalidate existing token
                await connection.rollback();
                return GENERIC_RESPONSE;
            }
        }

        // Step 4: Insert the newly generated token (existing tokens preserved)
        await connection.query(
            `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) 
             VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
            [tokenHash, user.user_id, TOKEN_LIFESPAN_MINUTES]
        );

        await connection.commit();
        tokenCreated = true;
    } catch (err) {
        await connection.rollback();
        console.error("[RESET ISSUANCE ERROR]:", err.message);
        throw err;
    } finally {
        connection.release();
    }

    if (tokenCreated) {
        // Step 5: Post-commit asynchronous email dispatch
        try {
            await emailService.sendPasswordResetEmail(user.email, rawToken);
        } catch (emailErr) {
            console.error("[EMAIL DISPATCH ERROR]:", emailErr.message);
            // Delivery failure does not roll back DB or reveal internal state to requester
        }

        // Step 6: Post-commit audit log recording
        try {
            await auditLogService.createAuditLog({
                user_id: user.user_id,
                action: "PASSWORD_RESET_REQUEST",
                entity_type: "USER",
                entity_id: user.user_id,
                details: { ip: "CLIENT_REQUEST" }
            });
        } catch (auditErr) {
            console.error("[AUDIT LOG ERROR in reset request]:", auditErr.message);
        }
    }

    return GENERIC_RESPONSE;
};

/**
 * Verify reset token validity (POST /api/auth/verify-reset-token)
 * @param {string} rawToken
 * @param {Object} [dbInstance]
 * @returns {Promise<{valid: boolean, message: string}>}
 */
const verifyResetToken = async (rawToken, dbInstance = defaultDb) => {
    if (!rawToken || typeof rawToken !== "string" || !/^[a-f0-9]{64}$/i.test(rawToken.trim())) {
        return {
            valid: false,
            message: "Password reset link is invalid or has expired."
        };
    }

    const tokenHash = hashToken(rawToken.trim().toLowerCase());

    const [rows] = await dbInstance.query(
        `SELECT token_hash, user_id, expires_at, used_at 
         FROM password_reset_tokens 
         WHERE token_hash = ?`,
        [tokenHash]
    );

    if (rows.length === 0) {
        return { valid: false, message: "Password reset link is invalid or has expired." };
    }

    const tokenRecord = rows[0];

    // Rejection if already consumed or expired
    if (tokenRecord.used_at !== null || new Date(tokenRecord.expires_at) <= new Date()) {
        return { valid: false, message: "Password reset link is invalid or has expired." };
    }

    // Record verification success audit event
    try {
        await auditLogService.createAuditLog({
            user_id: tokenRecord.user_id,
            action: "PASSWORD_RESET_VERIFIED",
            entity_type: "USER",
            entity_id: tokenRecord.user_id
        });
    } catch (err) {
        console.error("[AUDIT LOG ERROR in verify token]:", err.message);
    }

    return {
        valid: true,
        message: "Token is valid"
    };
};

/**
 * Execute password reset (POST /api/auth/reset-password)
 * Implements two-phase execution, strict lock ordering (users -> tokens),
 * conditional UPDATE affected-rows check for single-use consumption,
 * session invalidation via token_version, and credential marking (password_hash_version = 2).
 *
 * @param {Object} params
 * @param {string} params.token
 * @param {string} params.password
 * @param {string} params.confirmPassword
 * @param {Object} [dbInstance]
 * @returns {Promise<{success: boolean, message: string}>}
 */
const resetPassword = async ({ token, password, confirmPassword }, dbInstance = defaultDb) => {
    if (!token || typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token.trim())) {
        const error = new Error("Password reset link is invalid or has expired.");
        error.statusCode = 400;
        throw error;
    }

    const rawToken = token.trim().toLowerCase();
    const tokenHash = hashToken(rawToken);

    // Phase 1: Preliminary non-locking lookup to determine user_id for lock order
    const [preliminaryRows] = await dbInstance.query(
        "SELECT user_id FROM password_reset_tokens WHERE token_hash = ?",
        [tokenHash]
    );

    if (preliminaryRows.length === 0) {
        const error = new Error("Password reset link is invalid or has expired.");
        error.statusCode = 400;
        throw error;
    }

    const targetUserId = preliminaryRows[0].user_id;

    // Validate password policy before taking locks
    const normalizedPassword = validatePasswordPolicy(password, confirmPassword);
    const passwordHash = await bcrypt.hash(normalizedPassword, SALT_ROUNDS);

    // Phase 2: Transaction with bounded deadlock retry
    const maxRetries = 2;
    let attempt = 0;
    let userEmail = "";

    while (attempt <= maxRetries) {
        const connection = await dbInstance.getConnection();
        try {
            await connection.beginTransaction();

            // Step 1: Lock user row (Lock Order: users first)
            const [users] = await connection.query(
                "SELECT user_id, email, status FROM users WHERE user_id = ? FOR UPDATE",
                [targetUserId]
            );

            if (users.length === 0 || users[0].status !== "ACTIVE") {
                await connection.rollback();
                const error = new Error("Password reset link is invalid or has expired.");
                error.statusCode = 400;
                throw error;
            }

            userEmail = users[0].email;

            // Step 2: Lock and re-read the specific token row (Lock Order: password_reset_tokens second)
            const [tokens] = await connection.query(
                `SELECT token_hash, user_id, expires_at, used_at 
                 FROM password_reset_tokens 
                 WHERE token_hash = ? FOR UPDATE`,
                [tokenHash]
            );

            if (tokens.length === 0) {
                await connection.rollback();
                const error = new Error("Password reset link is invalid or has expired.");
                error.statusCode = 400;
                throw error;
            }

            const tokenRow = tokens[0];

            // Step 3: Revalidate ownership, unused status, and expiration under lock
            if (tokenRow.user_id !== targetUserId || tokenRow.used_at !== null || new Date(tokenRow.expires_at) <= new Date()) {
                await connection.rollback();
                const error = new Error("Password reset link is invalid or has expired.");
                error.statusCode = 400;
                throw error;
            }

            // Step 4: Conditional UPDATE with affected-row check (atomic consumption & replay defense)
            const [consumeResult] = await connection.query(
                `UPDATE password_reset_tokens 
                 SET used_at = NOW() 
                 WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW()`,
                [tokenHash]
            );

            if (consumeResult.affectedRows === 0) {
                await connection.rollback();
                const error = new Error("Password reset link is invalid or has expired.");
                error.statusCode = 400;
                throw error;
            }

            // Step 5: Update password, set password_hash_version = 2, and increment token_version
            await connection.query(
                `UPDATE users 
                 SET password_hash = ?, 
                     password_hash_version = 2, 
                     token_version = token_version + 1, 
                     updated_at = NOW() 
                 WHERE user_id = ?`,
                [passwordHash, targetUserId]
            );

            // Step 6: Invalidate all other remaining outstanding tokens for this user
            await connection.query(
                `UPDATE password_reset_tokens 
                 SET used_at = NOW() 
                 WHERE user_id = ? AND used_at IS NULL`,
                [targetUserId]
            );

            await connection.commit();
            break; // Success — exit retry loop
        } catch (err) {
            await connection.rollback();
            if (err.code === "ER_LOCK_DEADLOCK" && attempt < maxRetries) {
                attempt++;
                const delay = 50 + Math.floor(Math.random() * 100);
                await new Promise((r) => setTimeout(r, delay));
                continue;
            }
            throw err;
        } finally {
            connection.release();
        }
    }

    // Step 7: Post-commit security notifications and audit logging
    try {
        await emailService.sendPasswordResetConfirmationEmail(userEmail);
    } catch (emailErr) {
        console.error("[EMAIL ERROR in confirmation]:", emailErr.message);
    }

    try {
        await notificationService.createNotification({
            created_by: targetUserId,
            recipient_user_id: targetUserId,
            title: "Password Changed Successfully",
            message: "The password for your Academic Administration System account was successfully changed."
        });
    } catch (notifErr) {
        console.error("[NOTIFICATION ERROR]:", notifErr.message);
    }

    try {
        await auditLogService.createAuditLog({
            user_id: targetUserId,
            action: "PASSWORD_RESET_SUCCESS",
            entity_type: "USER",
            entity_id: targetUserId,
            details: { format: "NIST_SP_800_63B_V2" }
        });
    } catch (auditErr) {
        console.error("[AUDIT LOG ERROR]:", auditErr.message);
    }

    return {
        success: true,
        message: "Password has been reset successfully. Please log in with your new password."
    };
};

module.exports = {
    validatePasswordPolicy,
    hashToken,
    requestPasswordReset,
    verifyResetToken,
    resetPassword
};

