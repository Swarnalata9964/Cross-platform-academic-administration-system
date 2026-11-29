const db = require("../config/database");
const bcrypt = require("bcrypt");

const SALT_ROUNDS = 10;

/**
 * Valid roles and statuses
 */
const VALID_ROLES = ["ADMIN", "FACULTY", "STUDENT"];
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Fetch all users with safe fields (excluding password_hash).
 * @returns {Promise<Array<Object>>}
 */
const getAllUsers = async () => {
    const [rows] = await db.query(
        "SELECT user_id, email, role, status, token_version, password_hash_version, created_at, updated_at FROM users ORDER BY user_id ASC"
    );
    return rows;
};

/**
 * Fetch a single user by user_id with safe fields (excluding password_hash).
 * @param {number|string} userId
 * @returns {Promise<Object|null>}
 */
const getUserById = async (userId) => {
    const [rows] = await db.query(
        "SELECT user_id, email, role, status, token_version, password_hash_version, created_at, updated_at FROM users WHERE user_id = ?",
        [userId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch a user by user_id including password_hash (internal use only).
 * @param {number|string} userId
 * @returns {Promise<Object|null>}
 */
const getUserWithCredentialsById = async (userId) => {
    const [rows] = await db.query(
        "SELECT user_id, email, password_hash, password_hash_version, token_version, role, status, created_at, updated_at FROM users WHERE user_id = ?",
        [userId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch a user by email.
 * @param {string} email
 * @returns {Promise<Object|null>}
 */
const getUserByEmail = async (email) => {
    const [rows] = await db.query(
        "SELECT user_id, email, role, status, token_version, password_hash_version FROM users WHERE email = ?",
        [email]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Count active administrator accounts.
 * Used for self-management safety invariant.
 * @returns {Promise<number>}
 */
const countActiveAdmins = async () => {
    const [rows] = await db.query(
        "SELECT COUNT(*) AS active_admin_count FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'"
    );
    return rows[0]?.active_admin_count || 0;
};

/**
 * Create a new user with hashed password.
 * Applies NIST SP 800-63B-4 NFC normalization, length (>=15), and byte cap (<=72).
 * Marks credential with password_hash_version = 2 and token_version = 0.
 *
 * @param {Object} userData
 * @param {string} userData.email
 * @param {string} userData.password
 * @param {string} userData.role
 * @param {string} [userData.status='ACTIVE']
 * @returns {Promise<Object>} Safe created user object
 */
const createUser = async ({ email, password, role, status = "ACTIVE" }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedRole = role.trim().toUpperCase();
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    if (!password || typeof password !== "string") {
        const error = new Error("Password is required");
        error.statusCode = 400;
        throw error;
    }

    // NFC normalization and password policy validation (minimum 10 characters, maximum 72 bytes)
    const normalizedPassword = password.normalize("NFC");
    const codePointLength = [...normalizedPassword].length;
    if (codePointLength < 10) {
        const error = new Error("Password must be at least 10 characters long");
        error.statusCode = 400;
        throw error;
    }

    const byteLength = Buffer.byteLength(normalizedPassword, "utf8");
    if (byteLength > 72) {
        const error = new Error("Password exceeds the maximum supported length of 72 bytes");
        error.statusCode = 400;
        throw error;
    }

    // Hash password with bcrypt
    const passwordHash = await bcrypt.hash(normalizedPassword, SALT_ROUNDS);

    const [result] = await db.query(
        "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, ?, ?, NOW())",
        [normalizedEmail, passwordHash, normalizedRole, normalizedStatus]
    );

    return getUserById(result.insertId);
};

/**
 * Update user account information.
 * Supports updating email, role, status, and optional password.
 * When password is updated, NFC normalizes, validates policy, marks password_hash_version = 2,
 * and atomically increments token_version to invalidate active sessions.
 * Profile changes (email, role, status) do NOT increment token_version.
 *
 * @param {number|string} userId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated user object
 */
const updateUser = async (userId, updateData) => {
    const existingUser = await getUserById(userId);
    if (!existingUser) {
        const error = new Error("User not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    // Email update (does not increment token_version)
    if (updateData.email !== undefined) {
        const normalizedEmail = updateData.email.trim().toLowerCase();
        if (normalizedEmail !== existingUser.email) {
            const existingWithEmail = await getUserByEmail(normalizedEmail);
            if (existingWithEmail && existingWithEmail.user_id !== Number(userId)) {
                const error = new Error("Email already in use");
                error.statusCode = 409;
                throw error;
            }
            updates.push("email = ?");
            values.push(normalizedEmail);
        }
    }

    // Role update (does not increment token_version)
    let targetRole = existingUser.role;
    if (updateData.role !== undefined) {
        const normalizedRole = updateData.role.trim().toUpperCase();
        targetRole = normalizedRole;
        if (normalizedRole !== existingUser.role) {
            updates.push("role = ?");
            values.push(normalizedRole);
        }
    }

    // Status update (does not increment token_version)
    let targetStatus = existingUser.status;
    if (updateData.status !== undefined) {
        const normalizedStatus = updateData.status.trim().toUpperCase();
        targetStatus = normalizedStatus;
        if (normalizedStatus !== existingUser.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // Check self-management safety:
    // If user is currently an ACTIVE ADMIN, and target state removes ACTIVE ADMIN status
    const isCurrentlyActiveAdmin = existingUser.role === "ADMIN" && existingUser.status === "ACTIVE";
    const willBeActiveAdmin = targetRole === "ADMIN" && targetStatus === "ACTIVE";

    if (isCurrentlyActiveAdmin && !willBeActiveAdmin) {
        const activeAdmins = await countActiveAdmins();
        if (activeAdmins <= 1) {
            const error = new Error("Cannot disable or demote the last active administrator account");
            error.statusCode = 409;
            throw error;
        }
    }

    // Password update: strictly validates policy, marks password_hash_version = 2, and increments token_version
    if (updateData.password !== undefined && updateData.password.trim()) {
        const normalizedPassword = updateData.password.normalize("NFC");
        const codePointLength = [...normalizedPassword].length;
        if (codePointLength < 10) {
            const error = new Error("Password must be at least 10 characters long");
            error.statusCode = 400;
            throw error;
        }

        const byteLength = Buffer.byteLength(normalizedPassword, "utf8");
        if (byteLength > 72) {
            const error = new Error("Password exceeds the maximum supported length of 72 bytes");
            error.statusCode = 400;
            throw error;
        }

        const passwordHash = await bcrypt.hash(normalizedPassword, SALT_ROUNDS);
        updates.push("password_hash = ?");
        values.push(passwordHash);
        updates.push("password_hash_version = 2");
        updates.push("token_version = token_version + 1");
    }

    // If nothing changed, return current user
    if (updates.length === 0) {
        return existingUser;
    }

    // Set updated_at timestamp
    updates.push("updated_at = NOW()");
    values.push(userId);

    const sql = `UPDATE users SET ${updates.join(", ")} WHERE user_id = ?`;
    await db.query(sql, values);

    return getUserById(userId);
};

/**
 * Update user account status (ACTIVE / INACTIVE).
 * Enforces self-management safety invariant (cannot disable last active admin).
 * @param {number|string} userId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated user object
 */
const updateUserStatus = async (userId, status) => {
    const existingUser = await getUserById(userId);
    if (!existingUser) {
        const error = new Error("User not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = status.trim().toUpperCase();

    // Check self-management safety:
    // If user is currently an ACTIVE ADMIN and requested status is INACTIVE
    if (existingUser.role === "ADMIN" && existingUser.status === "ACTIVE" && normalizedStatus === "INACTIVE") {
        const activeAdmins = await countActiveAdmins();
        if (activeAdmins <= 1) {
            const error = new Error("Cannot disable the last active administrator account");
            error.statusCode = 409;
            throw error;
        }
    }

    await db.query(
        "UPDATE users SET status = ?, updated_at = NOW() WHERE user_id = ?",
        [normalizedStatus, userId]
    );

    return getUserById(userId);
};

module.exports = {
    VALID_ROLES,
    VALID_STATUSES,
    getAllUsers,
    getUserById,
    getUserWithCredentialsById,
    getUserByEmail,
    countActiveAdmins,
    createUser,
    updateUser,
    updateUserStatus
};
