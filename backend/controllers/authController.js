const authService = require("../services/authService");
const { generateToken, verifyToken } = require("../utils/token");
const auditLogService = require("../services/auditLogService");
const tokenRevocationService = require("../services/tokenRevocationService");
const passwordResetService = require("../services/passwordResetService");

/**
 * Handle user login
 * POST /api/auth/login
 */
const login = async (req, res) => {
    try {
        const { email, password } = req.body || {};

        // Validate required fields
        if (!email || !password || typeof email !== "string" || typeof password !== "string" || !email.trim()) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        // Authenticate credentials via service (versioned verification + CAS migration)
        const authResult = await authService.authenticateUser(email, password);

        if (!authResult.success) {
            return res.status(authResult.statusCode).json({
                success: false,
                message: authResult.message
            });
        }

        // Generate JWT token with current token_version snapshot
        const token = generateToken({
            user_id: authResult.user.user_id,
            role: authResult.user.role,
            token_version: authResult.user.token_version ?? 0
        });

        // Log successful login (fire-and-forget; failure must not block the login response)
        try {
            await auditLogService.createAuditLog({
                user_id: authResult.user.user_id,
                action: "LOGIN",
                entity_type: "USER",
                entity_id: authResult.user.user_id,
                details: {
                    role: authResult.user.role
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in login:", auditErr.message);
        }

        // Return token and safe user details (no password_hash)
        return res.status(200).json({
            success: true,
            message: "Login successful",
            token,
            user: authResult.user
        });
    } catch (error) {
        console.error("Login controller error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get current authenticated user profile
 * GET /api/auth/me
 */
const getMe = async (req, res) => {
    try {
        // req.user is set by authenticateToken middleware
        const userId = req.user?.user_id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        // Fetch fresh profile from database
        const user = await authService.findUserById(userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (user.status !== "ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "Account is inactive"
            });
        }

        return res.status(200).json({
            success: true,
            user: {
                user_id: user.user_id,
                email: user.email,
                role: user.role,
                status: user.status
            }
        });
    } catch (error) {
        console.error("getMe controller error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Handle user logout and server-side token revocation
 * POST /api/auth/logout
 */
const logout = async (req, res) => {
    try {
        const userId = req.user?.user_id;
        const role = req.user?.role;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        // Retrieve current Bearer JWT from verified context or Authorization header
        const token = req.token || (req.headers["authorization"] || req.headers["Authorization"])?.trim()?.split(/\s+/)?.[1];
        if (!token) {
            return res.status(400).json({
                success: false,
                message: "Session token required for logout"
            });
        }

        // Obtain token expiry from verified payload or verify directly
        let expiresAt = req.tokenPayload?.exp;
        if (!expiresAt) {
            try {
                const decoded = verifyToken(token);
                expiresAt = decoded.exp;
            } catch (err) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid session token"
                });
            }
        }

        // Revoke token via service (stores SHA-256 hash in database)
        await tokenRevocationService.revokeToken(token, userId, expiresAt);

        // Record LOGOUT audit event (fire-and-forget; failure must not block or undo revocation)
        try {
            await auditLogService.createAuditLog({
                user_id: userId,
                action: "LOGOUT",
                entity_type: "USER",
                entity_id: userId,
                details: {
                    role: role
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in logout:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Logout successful"
        });
    } catch (error) {
        console.error("Logout controller error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Initiate password reset request
 * POST /api/auth/forgot-password
 */
const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body || {};
        const result = await passwordResetService.requestPasswordReset(email);
        return res.status(200).json(result);
    } catch (error) {
        const statusCode = error.statusCode || 500;
        if (statusCode >= 500) {
            console.error("[FORGOT PASSWORD ERROR]:", error.message);
        }
        return res.status(statusCode).json({
            success: false,
            message: error.message || "Internal server error"
        });
    }
};

/**
 * Pre-validate password reset token
 * POST /api/auth/verify-reset-token
 */
const verifyResetToken = async (req, res) => {
    try {
        const { token } = req.body || {};
        const result = await passwordResetService.verifyResetToken(token);
        if (!result.valid) {
            return res.status(400).json({
                success: false,
                valid: false,
                message: result.message
            });
        }
        return res.status(200).json({
            success: true,
            valid: true,
            message: result.message
        });
    } catch (error) {
        console.error("[VERIFY RESET TOKEN ERROR]:", error.message);
        return res.status(500).json({
            success: false,
            valid: false,
            message: "Internal server error"
        });
    }
};

/**
 * Consume reset token and set new password
 * POST /api/auth/reset-password
 */
const resetPassword = async (req, res) => {
    try {
        const { token, password, confirmPassword } = req.body || {};
        const result = await passwordResetService.resetPassword({
            token,
            password,
            confirmPassword
        });
        return res.status(200).json(result);
    } catch (error) {
        const statusCode = error.statusCode || 500;
        // Never log plaintext token or password to console
        console.error("[RESET PASSWORD ERROR]:", {
            token: "[REDACTED]",
            password: "[REDACTED]",
            statusCode,
            message: error.message
        });
        return res.status(statusCode).json({
            success: false,
            message: error.message || "Internal server error"
        });
    }
};

module.exports = {
    login,
    getMe,
    logout,
    forgotPassword,
    verifyResetToken,
    resetPassword
};
