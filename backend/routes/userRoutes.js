const express = require("express");
const userController = require("../controllers/userController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Strict security: all User Management routes require valid JWT and ADMIN role
router.use(authenticateToken);
router.use(requireRole("ADMIN"));

// 1. List users
router.get("/", userController.listUsers);

// 2. Get a single user by ID
router.get("/:id", validateIdParam("id", "Invalid user ID"), userController.getUserById);

// 3. Create a user
router.post("/", userController.createUser);

// 4. Update a user's basic account information
router.put("/:id", validateIdParam("id", "Invalid user ID"), userController.updateUser);

// 5. Change user account status
router.patch("/:id/status", validateIdParam("id", "Invalid user ID"), userController.updateUserStatus);

module.exports = router;
