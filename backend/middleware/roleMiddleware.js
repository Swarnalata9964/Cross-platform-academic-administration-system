/**
 * Reusable role-based authorization middleware factory.
 * Restricts route access to users with specified role(s).
 * Strictly relies on the role verified from the JWT by authenticateToken middleware.
 * Never trusts role values from request body, query parameters, or URL params.
 *
 * Supported Roles: ADMIN, FACULTY, STUDENT
 *
 * Example Usage:
 *   requireRole("ADMIN")
 *   requireRole("FACULTY")
 *   requireRole("STUDENT")
 *   requireRole("ADMIN", "FACULTY")
 *
 * @param {...string} allowedRoles - One or more authorized roles
 * @returns {Function} Express middleware function
 */
const requireRole = (...allowedRoles) => {
    return (req, res, next) => {
        // Ensure user was already authenticated via JWT
        if (!req.user || !req.user.role) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        // Verify the role matches allowed permissions
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: insufficient permissions"
            });
        }

        next();
    };
};

module.exports = {
    requireRole
};
