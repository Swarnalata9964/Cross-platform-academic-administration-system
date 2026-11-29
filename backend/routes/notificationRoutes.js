const express = require("express");
const notificationController = require("../controllers/notificationController");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");
const { validateIdParam } = require("../middleware/validateParams");

const router = express.Router();

// Enforce JWT authentication on all notification endpoints
router.use(authenticateToken);

// 1. List notification records
//    ADMIN: all records (with optional filters)
//    FACULTY: scoped to recipient, role-broadcast, creator, or global
//    STUDENT: strictly scoped to recipient, student role-broadcast, or global
router.get("/", requireRole("ADMIN", "FACULTY", "STUDENT"), notificationController.listNotifications);

// 2. Get single notification record by ID
//    ADMIN: any notification record
//    FACULTY: allowed if recipient, faculty role-broadcast, creator, or global
//    STUDENT: allowed if recipient, student role-broadcast, or global
router.get("/:id", requireRole("ADMIN", "FACULTY", "STUDENT"), validateIdParam("id", "Invalid notification ID parameter"), notificationController.getNotificationById);

// 3. Create a new notification record
//    ADMIN: allowed
//    FACULTY: allowed (targeting STUDENT or specific user)
//    STUDENT: forbidden (403)
router.post("/", requireRole("ADMIN", "FACULTY"), notificationController.createNotification);

// 4. Update an existing notification record
//    ADMIN: allowed
//    FACULTY: allowed only for notifications created by self
//    STUDENT: forbidden (403)
router.put("/:id", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid notification ID parameter"), notificationController.updateNotification);

// 5. Toggle notification status (ACTIVE / INACTIVE)
//    ADMIN: allowed
//    FACULTY: allowed only for notifications created by self
//    STUDENT: forbidden (403)
router.patch("/:id/status", requireRole("ADMIN", "FACULTY"), validateIdParam("id", "Invalid notification ID parameter"), notificationController.updateNotificationStatus);

module.exports = router;
