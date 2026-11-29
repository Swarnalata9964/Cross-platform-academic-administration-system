/**
 * Academic Administration System
 * Chatbot Controller
 *
 * Handles HTTP requests for:
 * - POST /api/chatbot/message
 * - GET  /api/chatbot/status
 * - GET  /api/chatbot/suggestions
 * - POST /api/chatbot/clear
 */

const chatbotService = require("../services/chatbotService");
const localAIService = require("../services/localAIService");

/**
 * Handle incoming chat message
 * POST /api/chatbot/message
 */
const sendMessage = async (req, res) => {
    try {
        const { message } = req.body;
        const user = req.user; // From authenticateToken middleware: { user_id, role }

        const result = await chatbotService.processMessage(user, message);

        return res.status(200).json({
            success: true,
            response: result.response,
            sources: result.sources,
            model: result.model,
            isAIGenerated: result.isAIGenerated,
            latencyMs: result.latencyMs,
            runtimeNotice: result.runtimeNotice || null
        });
    } catch (err) {
        console.error("[CHATBOT CONTROLLER ERROR] Failed to process message:", err);
        return res.status(500).json({
            success: false,
            message: "Failed to process chat message due to an internal server error."
        });
    }
};

/**
 * Check local AI runtime status & available models
 * GET /api/chatbot/status
 */
const getStatus = async (req, res) => {
    try {
        const status = await localAIService.checkStatus();
        return res.status(200).json({
            success: true,
            ...status
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            online: false,
            message: "Error probing local AI runtime: " + err.message
        });
    }
};

/**
 * Get role-tailored prompt suggestions
 * GET /api/chatbot/suggestions
 */
const getSuggestions = async (req, res) => {
    try {
        const role = req.user?.role || "STUDENT";
        const suggestions = chatbotService.getSuggestionsForRole(role);
        return res.status(200).json({
            success: true,
            role,
            suggestions
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: "Failed to load suggestions."
        });
    }
};

/**
 * Clear conversational history for the authenticated user session
 * POST /api/chatbot/clear
 */
const clearConversation = async (req, res) => {
    try {
        const userId = req.user?.user_id;
        chatbotService.clearUserHistory(userId);
        return res.status(200).json({
            success: true,
            message: "Conversation history cleared successfully."
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: "Failed to clear conversation."
        });
    }
};

module.exports = {
    sendMessage,
    getStatus,
    getSuggestions,
    clearConversation
};

