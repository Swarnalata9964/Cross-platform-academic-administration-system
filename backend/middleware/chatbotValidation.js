/**
 * Academic Administration System
 * Chatbot Request Validation & Rate Limiting Middleware
 *
 * Enforces:
 * - Non-empty message validation (1 to 500 characters)
 * - String type check and whitespace sanitization
 * - In-memory rate limiting: 20 requests per minute per authenticated user
 */

// In-memory rate limit store: Map<userId, { count: number, resetTime: number }>
const rateLimitStore = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 20;

/**
 * Validate incoming chat message payload
 */
const validateChatMessage = (req, res, next) => {
    const { message } = req.body;

    if (message === undefined || message === null) {
        return res.status(400).json({
            success: false,
            message: "Missing 'message' field in request body."
        });
    }

    if (typeof message !== "string") {
        return res.status(400).json({
            success: false,
            message: "'message' must be a valid text string."
        });
    }

    const trimmed = message.trim();

    if (trimmed.length === 0) {
        return res.status(400).json({
            success: false,
            message: "Message cannot be empty or contain only whitespace."
        });
    }

    if (trimmed.length > 500) {
        return res.status(400).json({
            success: false,
            message: "Message exceeds the maximum allowed length of 500 characters."
        });
    }

    // Attach sanitized message to request body
    req.body.message = trimmed;
    next();
};

/**
 * Enforce user-based rate limit
 */
const rateLimitChatbot = (req, res, next) => {
    const userId = req.user?.user_id;

    if (!userId) {
        // Fallback for unexpected missing user context
        return res.status(401).json({
            success: false,
            message: "Authentication required for rate limit tracking."
        });
    }

    const now = Date.now();
    let userLimit = rateLimitStore.get(userId);

    if (!userLimit || now > userLimit.resetTime) {
        userLimit = {
            count: 1,
            resetTime: now + RATE_LIMIT_WINDOW_MS
        };
        rateLimitStore.set(userId, userLimit);
        return next();
    }

    userLimit.count++;

    if (userLimit.count > MAX_REQUESTS_PER_WINDOW) {
        const retryAfterSec = Math.ceil((userLimit.resetTime - now) / 1000);
        res.setHeader("Retry-After", retryAfterSec);
        return res.status(429).json({
            success: false,
            message: `Too many chatbot requests. Please wait ${retryAfterSec} seconds before sending another message.`
        });
    }

    next();
};

module.exports = {
    validateChatMessage,
    rateLimitChatbot
};

