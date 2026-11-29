/**
 * Academic Administration System
 * Route Parameter Validation Middleware (Phase 32)
 *
 * Provides reusable Express middleware to validate route parameters
 * (such as :id) before controller logic is invoked.
 *
 * Conforms to the project standard:
 *   HTTP 400 Bad Request
 *   { "success": false, "message": "<descriptive error message>" }
 */

const { isValidId } = require("../utils/validators");

/**
 * Middleware factory to validate numeric ID route parameters (e.g. :id).
 *
 * @param {string} [paramName="id"] - Route parameter key to inspect in req.params
 * @param {string} [customMessage=""] - Optional custom error message to preserve existing API message contracts
 * @returns {Function} Express middleware (req, res, next)
 *
 * @example
 *   router.get("/:id", validateIdParam("id", "Invalid course ID"), courseController.getCourseById);
 */
const validateIdParam = (paramName = "id", customMessage = "") => {
    return (req, res, next) => {
        const val = req.params ? req.params[paramName] : undefined;

        if (!isValidId(val)) {
            const message = customMessage || `Invalid ${paramName} parameter`;
            return res.status(400).json({
                success: false,
                message
            });
        }

        next();
    };
};

module.exports = {
    validateIdParam
};

