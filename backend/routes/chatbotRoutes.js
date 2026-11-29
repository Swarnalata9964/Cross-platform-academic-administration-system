/**
 * Academic Administration System
 * Chatbot API Routes
 *
 * All endpoints require valid JWT authentication (authenticateToken).
 */

const express = require("express");
const chatbotController = require("../controllers/chatbotController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { validateChatMessage, rateLimitChatbot } = require("../middleware/chatbotValidation");

const router = express.Router();

// Enforce JWT authentication across all chatbot endpoints
router.use(authenticateToken);

// 1. Post chat message (rate-limited, validated)
router.post("/message", rateLimitChatbot, validateChatMessage, chatbotController.sendMessage);

// 2. Health check probe for local AI runtime status
router.get("/status", chatbotController.getStatus);

// 3. Get role-tailored prompt suggestions
router.get("/suggestions", chatbotController.getSuggestions);

// 4. Clear active conversation memory
router.post("/clear", chatbotController.clearConversation);

module.exports = router;

