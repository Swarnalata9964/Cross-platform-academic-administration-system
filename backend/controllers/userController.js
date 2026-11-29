const userService = require("../services/userService");
const auditLogService = require("../services/auditLogService");
const { isValidId, isValidEmail } = require("../utils/validators");

/**
 * Validate role
 * @param {string} role
 * @returns {boolean}
 */
const isValidRole = (role) => {
    if (!role || typeof role !== "string") return false;
    return userService.VALID_ROLES.includes(role.trim().toUpperCase());
};

/**
 * Validate status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return userService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * Validate password policy (>= 10 Unicode code points, <= 72 UTF-8 bytes)
 * Note: Deliberately configured to 10 characters (shorter than NIST SP 800-63B-4 single-factor recommendation).
 * @param {string} password
 * @returns {boolean}
 */
const isValidPassword = (password) => {
    if (!password || typeof password !== "string") return false;
    const normalized = password.normalize("NFC");
    const codePoints = [...normalized].length;
    const bytes = Buffer.byteLength(normalized, "utf8");
    return codePoints >= 10 && bytes <= 72;
};

/**
 * List all users
 * GET /api/users
 */
const listUsers = async (req, res) => {
    try {
        const users = await userService.getAllUsers();
        return res.status(200).json({
            success: true,
            count: users.length,
            users
        });
    } catch (error) {
        console.error("listUsers error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single user by ID
 * GET /api/users/:id
 */
const getUserById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        const user = await userService.getUserById(id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        return res.status(200).json({
            success: true,
            user
        });
    } catch (error) {
        console.error("getUserById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new user
 * POST /api/users
 */
const createUser = async (req, res) => {
    try {
        const { email, password, role, status } = req.body || {};

        // Reject if client directly attempts to provide password_hash
        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        // Validate required fields
        if (!email || typeof email !== "string" || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: "Email is required"
            });
        }

        if (!isValidEmail(email)) {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        if (!password || typeof password !== "string") {
            return res.status(400).json({
                success: false,
                message: "Password is required"
            });
        }

        if (!isValidPassword(password)) {
            return res.status(400).json({
                success: false,
                message: "Password must be at least 10 characters long and not exceed 72 bytes"
            });
        }

        if (!role || typeof role !== "string" || !role.trim()) {
            return res.status(400).json({
                success: false,
                message: "Role is required"
            });
        }

        if (!isValidRole(role)) {
            return res.status(400).json({
                success: false,
                message: `Invalid role. Allowed roles: ${userService.VALID_ROLES.join(", ")}`
            });
        }

        if (status !== undefined && !isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status. Allowed statuses: ${userService.VALID_STATUSES.join(", ")}`
            });
        }

        // Check if email already exists
        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await userService.getUserByEmail(normalizedEmail);
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "Email already in use"
            });
        }

        const newUser = await userService.createUser({
            email: normalizedEmail,
            password,
            role: role.trim().toUpperCase(),
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "CREATE",
                entity_type: "USER",
                entity_id: newUser.user_id,
                details: {
                    email: newUser.email,
                    role: newUser.role,
                    status: newUser.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in createUser:", auditErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "User created successfully",
            user: newUser
        });
    } catch (error) {
        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Email already in use"
            });
        }

        console.error("createUser error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update user account information
 * PUT /api/users/:id
 */
const updateUser = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        // Reject if client directly attempts to provide password_hash
        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const { email, password, role, status } = req.body || {};

        // At least one valid field to update must be provided
        if (email === undefined && password === undefined && role === undefined && status === undefined) {
            return res.status(400).json({
                success: false,
                message: "At least one field (email, password, role, status) must be provided for update"
            });
        }

        // Field validations
        if (email !== undefined) {
            if (!isValidEmail(email)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid email format"
                });
            }
        }

        if (password !== undefined) {
            if (!isValidPassword(password)) {
                return res.status(400).json({
                    success: false,
                    message: "Password must be at least 10 characters long and not exceed 72 bytes"
                });
            }
        }

        if (role !== undefined) {
            if (!isValidRole(role)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid role. Allowed roles: ${userService.VALID_ROLES.join(", ")}`
                });
            }
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${userService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const updateData = {};
        if (email !== undefined) updateData.email = email;
        if (password !== undefined) updateData.password = password;
        if (role !== undefined) updateData.role = role;
        if (status !== undefined) updateData.status = status;

        const updatedUser = await userService.updateUser(id, updateData);

        try {
            const auditDetails = {};
            if (updateData.email !== undefined) auditDetails.email = updatedUser.email;
            if (updateData.role !== undefined) auditDetails.role = updatedUser.role;
            if (updateData.status !== undefined) auditDetails.status = updatedUser.status;
            if (updateData.password !== undefined) auditDetails.password_updated = true;

            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "UPDATE",
                entity_type: "USER",
                entity_id: updatedUser.user_id,
                details: auditDetails
            });

            if (updateData.password !== undefined) {
                await auditLogService.createAuditLog({
                    user_id: req.user.user_id,
                    action: "USER_PASSWORD_CHANGE_ADMIN",
                    entity_type: "USER",
                    entity_id: updatedUser.user_id,
                    details: {
                        target_user_id: updatedUser.user_id,
                        admin_user_id: req.user.user_id
                    }
                });
            }
        } catch (auditErr) {
            console.error("Audit logging error in updateUser:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "User updated successfully",
            user: updatedUser
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Email already in use"
            });
        }

        console.error("updateUser error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update user account status
 * PATCH /api/users/:id/status
 */
const updateUserStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        const { status } = req.body || {};

        if (!status || typeof status !== "string" || !status.trim()) {
            return res.status(400).json({
                success: false,
                message: "Status is required"
            });
        }

        if (!isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status. Allowed statuses: ${userService.VALID_STATUSES.join(", ")}`
            });
        }

        const updatedUser = await userService.updateUserStatus(id, status);

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "STATUS_CHANGE",
                entity_type: "USER",
                entity_id: updatedUser.user_id,
                details: {
                    status: updatedUser.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateUserStatus:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "User status updated successfully",
            user: updatedUser
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateUserStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listUsers,
    getUserById,
    createUser,
    updateUser,
    updateUserStatus
};
