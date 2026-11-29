const jwt = require("jsonwebtoken");

/**
 * Generate a JWT token with user identification, role, and token_version
 * @param {Object} payload - Token payload containing user_id, role, and token_version
 * @returns {string} Signed JWT token
 */
const generateToken = (payload) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error("JWT_SECRET environment variable is not defined");
    }

    const expiresIn = process.env.JWT_EXPIRES_IN || "24h";

    const tokenPayload = {
        user_id: payload.user_id,
        role: payload.role,
        token_version: payload.token_version ?? 0
    };

    return jwt.sign(tokenPayload, secret, { expiresIn });
};

/**
 * Verify a JWT token and return the decoded payload
 * @param {string} token - The JWT token to verify
 * @returns {Object} Decoded token payload
 */
const verifyToken = (token) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error("JWT_SECRET environment variable is not defined");
    }

    return jwt.verify(token, secret);
};

module.exports = {
    generateToken,
    verifyToken
};
