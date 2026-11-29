const express = require("express");
const attendanceController = require("../controllers/attendanceController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all attendance endpoints
router.use(authenticateToken);

// 1. List attendance records
//    ADMIN: administrative oversight
//    FACULTY: assigned subjects only
//    STUDENT: own records only
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), attendanceController.listAttendance);

// 2. List attendance sessions
//    ADMIN: administrative oversight
//    FACULTY: assigned subjects only
router.get("/sessions", requireRole("ADMIN", "FACULTY"), attendanceController.listAttendanceSessions);

// 3. Record complete class bulk attendance session
//    FACULTY only — ADMIN and STUDENT are forbidden (403)
router.post("/bulk", requireRole("FACULTY"), attendanceController.createBulkAttendance);

// 4. Get single attendance record by ID
//    ADMIN: administrative oversight
//    FACULTY: assigned subjects only
//    STUDENT: own record only
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid attendance ID"), attendanceController.getAttendanceById);

// 5. Record a new attendance entry (single-record legacy support)
//    FACULTY only — ADMIN and STUDENT are forbidden (403)
router.post("/", requireRole("FACULTY"), attendanceController.createAttendance);

// 6. Update attendance record (status and/or remarks)
//    FACULTY only — ADMIN and STUDENT are forbidden (403)
router.put("/:id", requireRole("FACULTY"), validateIdParam("id", "Invalid attendance ID"), attendanceController.updateAttendance);

// 7. Change attendance status only
//    FACULTY only — ADMIN and STUDENT are forbidden (403)
//    Note: No DELETE endpoint — attendance records are corrected via PUT, never deleted
router.patch("/:id/status", requireRole("FACULTY"), validateIdParam("id", "Invalid attendance ID"), attendanceController.updateAttendanceStatus);

module.exports = router;
