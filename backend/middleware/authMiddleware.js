const { verifyToken } = require("../utils/token");
const tokenRevocationService = require("../services/tokenRevocationService");
const authService = require("../services/authService");

/**
 * Middleware to authenticate requests using JWT Bearer token.
 * Reads Authorization header, verifies signature, expiration, server-side revocation,
 * database account status, and token_version session synchronization.
 * Attaches verified user info (user_id, role) to req.user and token context to req.token/req.tokenPayload.
 */
const authenticateToken = async (req, res, next) => {
    const authHeader = req.headers["authorization"] || req.headers["Authorization"];

    // 1. Reject missing Authorization header
    if (!authHeader) {
        return res.status(401).json({
            success: false,
            message: "Authorization token required"
        });
    }

    // 2. Expect Bearer token format: "Bearer <token>"
    const parts = authHeader.trim().split(/\s+/);
    if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
        return res.status(401).json({
            success: false,
            message: "Malformed token. Expected format: 'Bearer <token>'"
        });
    }

    const token = parts[1];

    // 3. Verify signature and expiration
    let decoded;
    try {
        decoded = verifyToken(token);
    } catch (error) {
        if (error.name === "TokenExpiredError") {
            return res.status(401).json({
                success: false,
                message: "Token has expired"
            });
        }

        if (error.name === "JsonWebTokenError") {
            return res.status(401).json({
                success: false,
                message: "Invalid token"
            });
        }

        return res.status(401).json({
            success: false,
            message: "Authentication failed"
        });
    }

    if (!decoded || !decoded.user_id || !decoded.role) {
        return res.status(401).json({
            success: false,
            message: "Invalid token payload"
        });
    }

    // 4. Server-side revocation, account-status, and token_version synchronization
    try {
        // A. Verify token has not been revoked on the server (explicit logout)
        const isRevoked = await tokenRevocationService.isTokenRevoked(token);
        if (isRevoked) {
            return res.status(401).json({
                success: false,
                message: "Token has been revoked. Please log in again."
            });
        }

        // B. Verify user account exists and is ACTIVE
        const user = await authService.findUserById(decoded.user_id);
        if (!user || user.status !== "ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "Account is inactive"
            });
        }

        // C. Verify token_version session validity:
        const currentVersion = user.token_version ?? 0;
        if (decoded.token_version === undefined) {
            // Legacy unversioned JWT: allow only if user has never changed credentials (token_version === 0)
            if (currentVersion > 0) {
                return res.status(401).json({
                    success: false,
                    message: "Session has expired due to a credential change. Please log in again."
                });
            }
        } else if (Number(decoded.token_version) !== currentVersion) {
            // Version mismatch: password or credentials changed since token was minted
            return res.status(401).json({
                success: false,
                message: "Session has expired due to a credential change. Please log in again."
            });
        }

        // D. Role consistency check: reject stale JWT privileges if role was updated in DB
        if (user.role !== decoded.role) {
            return res.status(403).json({
                success: false,
                message: "Role assignment has changed. Please log in again."
            });
        }

        // E. Attach verified user identity and token context to request
        req.user = {
            user_id: user.user_id,
            role: user.role
        };
        req.token = token;
        req.tokenPayload = decoded;

        next();
    } catch (dbError) {
        console.error("Authentication verification error:", dbError.message);
        return res.status(500).json({
            success: false,
            message: "Authentication verification unavailable"
        });
    }
};

module.exports = {
    authenticateToken
};
