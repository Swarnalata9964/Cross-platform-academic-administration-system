const express = require("express");
const departmentController = require("../controllers/departmentController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all department management endpoints
router.use(authenticateToken);

// 1. List departments (ADMIN, FACULTY, STUDENT)
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), departmentController.listDepartments);

// 2. Get single department by ID (ADMIN, FACULTY, STUDENT)
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid department ID"), departmentController.getDepartmentById);

// 3. Create a department (ADMIN only)
router.post("/", requireRole("ADMIN"), departmentController.createDepartment);

// 4. Update a department (ADMIN only)
router.put("/:id", requireRole("ADMIN"), validateIdParam("id", "Invalid department ID"), departmentController.updateDepartment);

// 5. Change department status (ADMIN only)
router.patch("/:id/status", requireRole("ADMIN"), validateIdParam("id", "Invalid department ID"), departmentController.updateDepartmentStatus);

module.exports = router;
