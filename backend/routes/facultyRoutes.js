const express = require("express");
const facultyController = require("../controllers/facultyController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all faculty management endpoints
router.use(authenticateToken);

// 1. List faculty (ADMIN, FACULTY)
router.get("/", requireRole("ADMIN", "FACULTY"), facultyController.listFaculty);

// 2. Get single faculty by ID (ADMIN, FACULTY, STUDENT)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid faculty ID"), facultyController.getFacultyById);

// 3. Create a faculty record (ADMIN only)
router.post("/", requireRole("ADMIN"), facultyController.createFaculty);

// 4. Update a faculty record (ADMIN only)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid faculty ID"), facultyController.updateFaculty);

// 5. Change faculty status (ADMIN only)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid faculty ID"), facultyController.updateFacultyStatus);

module.exports = router;
