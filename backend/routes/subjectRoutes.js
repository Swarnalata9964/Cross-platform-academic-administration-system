const express = require("express");
const subjectController = require("../controllers/subjectController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all subject management endpoints
router.use(authenticateToken);

// 1. List subjects (ADMIN, FACULTY, STUDENT)
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), subjectController.listSubjects);

// 2. Get single subject by ID (ADMIN, FACULTY, STUDENT)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid subject ID"), subjectController.getSubjectById);

// 3. Create a subject (ADMIN only)
router.post("/", requireRole("ADMIN"), subjectController.createSubject);

// 4. Update a subject (ADMIN only)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid subject ID"), subjectController.updateSubject);

// 5. Change subject status (ADMIN only)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid subject ID"), subjectController.updateSubjectStatus);

module.exports = router;
