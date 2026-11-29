const express = require("express");
const timetableController = require("../controllers/timetableController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all timetable endpoints
router.use(authenticateToken);

// 1. List timetable records
//    ADMIN: all records (with optional filters)
//    FACULTY: scoped to own teaching assignments
//    STUDENT: strictly scoped to actively enrolled subjects
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), timetableController.listTimetable);

// 2. Get single timetable slot by ID
//    ADMIN: any slot
//    FACULTY: only if assigned to faculty
//    STUDENT: only if student is actively enrolled in assignment
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid timetable ID parameter"), timetableController.getTimetableById);

// 3. Create a new timetable slot
//    ADMIN: allowed
//    FACULTY: allowed only for their own assigned subjects
//    STUDENT: forbidden (403)
router.post("/", requireRole("ADMIN", "FACULTY"), timetableController.createTimetable);

// 4. Update an existing timetable slot
//    ADMIN: allowed
//    FACULTY: allowed only for their own assigned subjects
//    STUDENT: forbidden (403)
router.put("/:id", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid timetable ID parameter"), timetableController.updateTimetable);

// 5. Update timetable slot status only (ACTIVE / INACTIVE)
//    ADMIN: allowed
//    FACULTY: allowed only for their own assigned subjects
//    STUDENT: forbidden (403)
router.patch("/:id/status", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid timetable ID parameter"), timetableController.updateTimetableStatus);

module.exports = router;
