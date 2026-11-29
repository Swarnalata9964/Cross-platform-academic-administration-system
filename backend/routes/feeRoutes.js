const express = require("express");
const feeController = require("../controllers/feeController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all fee endpoints
router.use(authenticateToken);

// 1. List fee records
//    ADMIN: all records (with optional filters)
//    FACULTY: scoped to students in their department
//    STUDENT: strictly scoped to own fee records
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), feeController.listFees);

// 2. Get single fee record by ID
//    ADMIN: any fee record
//    FACULTY: allowed if student belongs to department
//    STUDENT: allowed only if fee belongs to student
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid fee ID parameter"), feeController.getFeeById);

// 3. Create a new fee invoice / record
//    ADMIN: allowed
//    FACULTY: forbidden (403)
//    STUDENT: forbidden (403)
router.post("/", requireRole("ADMIN"), feeController.createFee);

// 4. Update an existing fee record details
//    ADMIN: allowed
//    FACULTY: forbidden (403)
//    STUDENT: forbidden (403)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid fee ID parameter"), feeController.updateFee);

// 5. Update fee status / record payment
//    ADMIN: allowed
//    FACULTY: forbidden (403)
//    STUDENT: forbidden (403)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid fee ID parameter"), feeController.updateFeeStatus);

module.exports = router;
