const express = require("express");
const facultySubjectController = require("../controllers/facultySubjectController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all faculty-subject assignment endpoints
router.use(authenticateToken);

// 1. List assignments (ADMIN, FACULTY, STUDENT)
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), facultySubjectController.listFacultySubjects);

// 2. Get single assignment by ID (ADMIN, FACULTY, STUDENT)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid assignment ID"), facultySubjectController.getFacultySubjectById);

// 3. Create an assignment (ADMIN only)
router.post("/", requireRole("ADMIN"), facultySubjectController.createFacultySubject);

// 4. Update an assignment (ADMIN only)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid assignment ID"), facultySubjectController.updateFacultySubject);

// 5. Change assignment status (ADMIN only)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid assignment ID"), facultySubjectController.updateFacultySubjectStatus);

module.exports = router;
