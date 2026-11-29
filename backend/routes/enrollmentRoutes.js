const express = require("express");
const enrollmentController = require("../controllers/enrollmentController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all enrollment endpoints
router.use(authenticateToken);

// 1. List enrollments (ADMIN: full oversight; FACULTY: assigned subjects only; STUDENT: own records only)
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), enrollmentController.listEnrollments);

// 2. Get single enrollment by ID (ADMIN: full oversight; FACULTY: assigned subject only; STUDENT: own only)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid enrollment ID"), enrollmentController.getEnrollmentById);

// 3. Create an enrollment (FACULTY owned — ADMIN/STUDENT forbidden with 403)
router.post("/", requireRole("FACULTY"), enrollmentController.createEnrollment);

// 4. Update an enrollment (FACULTY owned — ADMIN/STUDENT forbidden with 403)
router.put("/:id", requireRole("FACULTY"), validateIdParam("id", "Invalid enrollment ID"), enrollmentController.updateEnrollment);

// 5. Change enrollment status (FACULTY owned — ADMIN/STUDENT forbidden with 403)
// Note: No DELETE endpoint — enrollments may only be deactivated
router.patch("/:id/status", requireRole("FACULTY"), validateIdParam("id", "Invalid enrollment ID"), enrollmentController.updateEnrollmentStatus);

module.exports = router;
