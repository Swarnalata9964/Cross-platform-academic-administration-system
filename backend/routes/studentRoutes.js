const express = require("express");
const studentController = require("../controllers/studentController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all student management endpoints
router.use(authenticateToken);

// 1. List students (ADMIN, FACULTY)
router.get("/", requireRole("ADMIN", "FACULTY"), studentController.listStudents);

// 2. Get authenticated student's own profile (STUDENT only)
// IMPORTANT: Must be registered BEFORE /:id so "me" is not parsed as a numeric ID
router.get("/me", requireRole("STUDENT"), studentController.getOwnStudentProfile);

// 3. Get single student by ID (ADMIN, FACULTY, STUDENT)
// Note: STUDENT role ownership is enforced inside the controller (can only view own record)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid student ID"), studentController.getStudentById);

// 3. Create a student (ADMIN only)
router.post("/", requireRole("ADMIN"), studentController.createStudent);

// 4. Update a student (ADMIN only)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid student ID"), studentController.updateStudent);

// 5. Change student status (ADMIN only)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid student ID"), studentController.updateStudentStatus);

module.exports = router;
