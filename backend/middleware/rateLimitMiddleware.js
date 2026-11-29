const { rateLimit } = require("express-rate-limit");
const {
    MySQLRateLimitStore,
    deriveAccountRateLimitKey,
    deriveIpRateLimitKey
} = require("./mysqlRateLimitStore");

/**
 * Rate limiters backed by independent MySQLRateLimitStore instances.
 * express-rate-limit v8 prohibits sharing a single store instance across
 * multiple rateLimit() calls; each limiter must own its own instance.
 * All instances share the same underlying `rate_limits` MySQL table, so
 * counters remain distributed across PM2 cluster workers.
 */

/**
 * Rate limiter for user login requests (POST /api/auth/login).
 * Limit: 10 failed login attempts per client IP per 15-minute window.
 */
const loginRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: new MySQLRateLimitStore(),
    keyGenerator: (req) => deriveIpRateLimitKey(req, "rl:login:ip"),
    message: {
        success: false,
        message: "Too many failed login attempts from this IP, please try again after 15 minutes."
    },
    skip: () => process.env.DISABLE_LOGIN_RATE_LIMIT === "1"
});

/**
 * IP-based rate limiter for forgot-password requests (POST /api/auth/forgot-password).
 * Limit: 5 requests per client IP per 15-minute window.
 */
const forgotPasswordIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: new MySQLRateLimitStore(),
    keyGenerator: (req) => deriveIpRateLimitKey(req, "rl:forgot:ip"),
    message: {
        success: false,
        message: "Too many password reset requests. Please try again later."
    },
    skip: () => process.env.DISABLE_RATE_LIMIT === "1"
});

/**
 * Account-based rate limiter for forgot-password requests (POST /api/auth/forgot-password).
 * Limit: 3 requests per target account per 1-hour window.
 * Uses keyed HMAC derived key — plaintext email is never stored in rate_limits table.
 */
const forgotPasswordAccountLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 3,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: new MySQLRateLimitStore(),
    keyGenerator: (req) => deriveAccountRateLimitKey(req.body?.email),
    message: {
        success: false,
        message: "Too many password reset requests. Please try again later."
    },
    skip: () => process.env.DISABLE_RATE_LIMIT === "1"
});

/**
 * Rate limiter for reset-token verification requests (POST /api/auth/verify-reset-token).
 * Limit: 20 verification requests per client IP per 15-minute window.
 */
const verifyResetTokenLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: new MySQLRateLimitStore(),
    keyGenerator: (req) => deriveIpRateLimitKey(req, "rl:verify:ip"),
    message: {
        success: false,
        valid: false,
        message: "Too many verification attempts. Please try again later."
    },
    skip: () => process.env.DISABLE_RATE_LIMIT === "1"
});

/**
 * Rate limiter for password reset submissions (POST /api/auth/reset-password).
 * Limit: 5 failed submission attempts per client IP per 15-minute window.
 * Successful reset requests do NOT count toward this limit.
 */
const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: new MySQLRateLimitStore(),
    keyGenerator: (req) => deriveIpRateLimitKey(req, "rl:reset:ip"),
    message: {
        success: false,
        message: "Too many reset attempts. Please try again later."
    },
    skip: () => process.env.DISABLE_RATE_LIMIT === "1"
});

module.exports = {
    loginRateLimiter,
    forgotPasswordIpLimiter,
    forgotPasswordAccountLimiter,
    verifyResetTokenLimiter,
    resetPasswordLimiter
};
