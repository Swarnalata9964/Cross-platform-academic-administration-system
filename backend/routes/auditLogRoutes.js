const express = require("express");
const auditLogController = require("../controllers/auditLogController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication and ADMIN role on all audit log endpoints
router.use(authenticateToken);
router.use(requireRole("ADMIN"));

// 1. Export audit log records as CSV (ADMIN only)
// Note: Must precede /:id route so 'export-csv' is not captured as an id parameter
router.get("/export-csv", auditLogController.exportAuditLogsCsv);

// 2. List audit log records (ADMIN only)
router.get("/", auditLogController.listAuditLogs);

// 3. Get single audit log record by ID (ADMIN only)
router.get("/:id", validateIdParam("id", "Invalid audit log ID parameter"), auditLogController.getAuditLogById);

// 4. Create a new audit log record (ADMIN only)
router.post("/", auditLogController.createAuditLog);

module.exports = router;
