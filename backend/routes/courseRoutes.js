const express = require("express");
const courseController = require("../controllers/courseController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all course management endpoints
router.use(authenticateToken);

// 1. List courses (ADMIN, FACULTY, STUDENT)
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), courseController.listCourses);

// 2. Get single course by ID (ADMIN, FACULTY, STUDENT)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid course ID"), courseController.getCourseById);

// 3. Create a course (ADMIN only)
router.post("/", requireRole("ADMIN"), courseController.createCourse);

// 4. Update a course (ADMIN only)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid course ID"), courseController.updateCourse);

// 5. Change course status (ADMIN only)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid course ID"), courseController.updateCourseStatus);

module.exports = router;
