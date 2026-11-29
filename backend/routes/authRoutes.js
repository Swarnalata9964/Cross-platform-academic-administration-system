const express = require("express");
const {
    login,
    getMe,
    logout,
    forgotPassword,
    verifyResetToken,
    resetPassword
} = require("../controllers/authController");
const { authenticateToken } = require("../middleware/authMiddleware");
const {
    loginRateLimiter,
    forgotPasswordIpLimiter,
    forgotPasswordAccountLimiter,
    verifyResetTokenLimiter,
    resetPasswordLimiter
} = require("../middleware/rateLimitMiddleware");

const router = express.Router();

// Public login route with rate limiting on failed attempts
router.post("/login", loginRateLimiter, login);

// Protected current user profile route
router.get("/me", authenticateToken, getMe);

// Protected logout route with token revocation
router.post("/logout", authenticateToken, logout);

// Public password reset request with dual-dimension rate limiting (IP + Account HMAC)
router.post(
    "/forgot-password",
    forgotPasswordIpLimiter,
    forgotPasswordAccountLimiter,
    forgotPassword
);

// Public reset token verification route
router.post(
    "/verify-reset-token",
    verifyResetTokenLimiter,
    verifyResetToken
);

// Public password reset submission route with rate limiting on failed attempts
router.post(
    "/reset-password",
    resetPasswordLimiter,
    resetPassword
);

module.exports = router;
