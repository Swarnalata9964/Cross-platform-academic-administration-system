const notificationService = require("../services/notificationService");
const { isValidId } = require("../utils/validators");

/**
 * Validate positive integer value (from request body or query)
 * @param {*} val
 * @returns {boolean}
 */
const isValidPositiveInt = (val) => {
    if (val === undefined || val === null || val === "") return false;
    if (typeof val === "boolean") return false;
    const num = Number(val);
    return Number.isInteger(num) && num > 0;
};

/**
 * Validate target_role ENUM value
 * @param {*} role
 * @returns {boolean}
 */
const isValidTargetRole = (role) => {
    if (typeof role !== "string") return false;
    return notificationService.VALID_TARGET_ROLES.includes(role.trim().toUpperCase());
};

/**
 * Validate status ENUM value
 * @param {*} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (typeof status !== "string") return false;
    return notificationService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * Validate date/time string format
 * @param {*} dateTimeStr
 * @returns {boolean}
 */
const isValidDateTime = (dateTimeStr) => {
    if (!dateTimeStr || typeof dateTimeStr !== "string") return false;
    const trimmed = dateTimeStr.trim();
    const d = new Date(trimmed);
    return !isNaN(d.getTime());
};

/**
 * List notification records with filtering and role recipient scoping
 * GET /api/notifications
 */
const listNotifications = async (req, res) => {
    try {
        const {
            target_role,
            recipient_user_id,
            created_by,
            status,
            active_only,
            search
        } = req.query;

        const filters = {};

        if (target_role !== undefined && target_role !== "") {
            if (!isValidTargetRole(target_role)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid target_role filter: must be ADMIN, FACULTY, or STUDENT"
                });
            }
            filters.target_role = target_role;
        }

        if (recipient_user_id !== undefined && recipient_user_id !== "") {
            if (!isValidPositiveInt(recipient_user_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid recipient_user_id filter: must be a positive integer"
                });
            }
            filters.recipient_user_id = recipient_user_id;
        }

        if (created_by !== undefined && created_by !== "") {
            if (!isValidPositiveInt(created_by)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid created_by filter: must be a positive integer"
                });
            }
            filters.created_by = created_by;
        }

        if (status !== undefined && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status filter: must be ACTIVE or INACTIVE"
                });
            }
            filters.status = status;
        }

        if (active_only !== undefined && active_only !== "") {
            filters.active_only = active_only;
        }

        if (search !== undefined && search !== "") {
            if (typeof search !== "string" || search.trim().length > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid search filter: must be a string up to 100 characters"
                });
            }
            filters.search = search.trim();
        }

        const userContext = {
            user_id: req.user.user_id,
            role: req.user.role
        };

        const notifications = await notificationService.getAllNotifications(filters, userContext);

        return res.status(200).json({
            success: true,
            count: notifications.length,
            notifications
        });
    } catch (error) {
        console.error("Error in listNotifications:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get single notification by ID
 * GET /api/notifications/:id
 */
const getNotificationById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID parameter"
            });
        }

        const notification = await notificationService.getNotificationById(id);
        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        // Student access verification
        if (req.user.role === "STUDENT") {
            const isDirectRecipient = notification.recipient_user_id === req.user.user_id;
            const isStudentRoleBroadcast = notification.target_role === "STUDENT";
            const isGlobalBroadcast = notification.target_role === null && notification.recipient_user_id === null;

            if (!isDirectRecipient && !isStudentRoleBroadcast && !isGlobalBroadcast) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you do not have permission to view this notification"
                });
            }
        }

        // Faculty access verification
        if (req.user.role === "FACULTY") {
            const isDirectRecipient = notification.recipient_user_id === req.user.user_id;
            const isFacultyRoleBroadcast = notification.target_role === "FACULTY";
            const isGlobalBroadcast = notification.target_role === null && notification.recipient_user_id === null;
            const isCreator = notification.created_by === req.user.user_id;

            if (!isDirectRecipient && !isFacultyRoleBroadcast && !isGlobalBroadcast && !isCreator) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you do not have permission to view this notification"
                });
            }
        }

        return res.status(200).json({
            success: true,
            notification
        });
    } catch (error) {
        console.error("Error in getNotificationById:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new notification record
 * POST /api/notifications
 */
const createNotification = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Students are not authorized to create notifications"
            });
        }

        const allowedKeys = [
            "target_role",
            "recipient_user_id",
            "title",
            "message",
            "expires_at",
            "status"
        ];
        const providedKeys = Object.keys(req.body);

        // Check for forbidden, unrecognized, or sensitive fields
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const {
            target_role,
            recipient_user_id,
            title,
            message,
            expires_at,
            status
        } = req.body;

        // Verify required fields
        if (title === undefined || message === undefined) {
            return res.status(400).json({
                success: false,
                message: "Missing required fields: title and message are required"
            });
        }

        // Validate title
        if (typeof title !== "string" || title.trim().length === 0 || title.trim().length > 150) {
            return res.status(400).json({
                success: false,
                message: "Invalid title: must be a non-empty string up to 150 characters"
            });
        }

        // Validate message
        if (typeof message !== "string" || message.trim().length === 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid message: must be a non-empty string"
            });
        }

        // Target mutual exclusion check
        const hasTargetRole = target_role !== undefined && target_role !== null && target_role !== "";
        const hasRecipientUser = recipient_user_id !== undefined && recipient_user_id !== null && recipient_user_id !== "";

        if (hasTargetRole && hasRecipientUser) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify both target_role and recipient_user_id"
            });
        }

        // Validate target_role
        if (hasTargetRole && !isValidTargetRole(target_role)) {
            return res.status(400).json({
                success: false,
                message: "Invalid target_role: must be ADMIN, FACULTY, or STUDENT"
            });
        }

        // Validate recipient_user_id
        if (hasRecipientUser) {
            if (!isValidPositiveInt(recipient_user_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid recipient_user_id: must be a positive integer"
                });
            }
            const recipientUser = await notificationService.checkUserExists(recipient_user_id);
            if (!recipientUser) {
                return res.status(404).json({
                    success: false,
                    message: "Referenced recipient user does not exist"
                });
            }
        }

        // Validate expires_at
        if (expires_at !== undefined && expires_at !== null && expires_at !== "") {
            if (!isValidDateTime(expires_at)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid expires_at: must be a valid date/time string"
                });
            }
            const expiryDate = new Date(expires_at.trim());
            if (expiryDate <= new Date()) {
                return res.status(400).json({
                    success: false,
                    message: "Expiration date must be in the future"
                });
            }
        }

        // Validate status
        if (status !== undefined && status !== null && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status: must be ACTIVE or INACTIVE"
                });
            }
        }

        const newNotification = await notificationService.createNotification({
            created_by: req.user.user_id,
            target_role: hasTargetRole ? target_role : null,
            recipient_user_id: hasRecipientUser ? recipient_user_id : null,
            title,
            message,
            expires_at,
            status
        });

        return res.status(201).json({
            success: true,
            message: "Notification created successfully",
            notification: newNotification
        });
    } catch (error) {
        console.error("Error in createNotification:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing notification record
 * PUT /api/notifications/:id
 */
const updateNotification = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Students are not authorized to update notifications"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID parameter"
            });
        }

        const existing = await notificationService.getNotificationById(id);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        // Faculty creator ownership check
        if (req.user.role === "FACULTY" && existing.created_by !== req.user.user_id) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only update notifications created by yourself"
            });
        }

        const allowedKeys = [
            "target_role",
            "recipient_user_id",
            "title",
            "message",
            "expires_at",
            "status"
        ];
        const providedKeys = Object.keys(req.body);

        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const {
            target_role,
            recipient_user_id,
            title,
            message,
            expires_at,
            status
        } = req.body;

        if (
            target_role === undefined &&
            recipient_user_id === undefined &&
            title === undefined &&
            message === undefined &&
            expires_at === undefined &&
            status === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one mutable field must be provided for update"
            });
        }

        // Determine effective targeting after update
        const finalTargetRole = target_role !== undefined
            ? (target_role && String(target_role).trim() !== "" ? String(target_role).trim().toUpperCase() : null)
            : existing.target_role;

        const finalRecipientUserId = recipient_user_id !== undefined
            ? (recipient_user_id !== null && recipient_user_id !== "" ? parseInt(recipient_user_id, 10) : null)
            : existing.recipient_user_id;

        if (finalTargetRole !== null && finalRecipientUserId !== null) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify both target_role and recipient_user_id"
            });
        }

        if (target_role !== undefined && target_role !== null && target_role !== "") {
            if (!isValidTargetRole(target_role)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid target_role: must be ADMIN, FACULTY, or STUDENT"
                });
            }
        }

        if (recipient_user_id !== undefined && recipient_user_id !== null && recipient_user_id !== "") {
            if (!isValidPositiveInt(recipient_user_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid recipient_user_id: must be a positive integer"
                });
            }
            const recipientUser = await notificationService.checkUserExists(recipient_user_id);
            if (!recipientUser) {
                return res.status(404).json({
                    success: false,
                    message: "Referenced recipient user does not exist"
                });
            }
        }

        if (title !== undefined) {
            if (typeof title !== "string" || title.trim().length === 0 || title.trim().length > 150) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid title: must be a non-empty string up to 150 characters"
                });
            }
        }

        if (message !== undefined) {
            if (typeof message !== "string" || message.trim().length === 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid message: must be a non-empty string"
                });
            }
        }

        if (expires_at !== undefined && expires_at !== null && expires_at !== "") {
            if (!isValidDateTime(expires_at)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid expires_at: must be a valid date/time string"
                });
            }
            const expiryDate = new Date(expires_at.trim());
            if (expiryDate <= new Date()) {
                return res.status(400).json({
                    success: false,
                    message: "Expiration date must be in the future"
                });
            }
        }

        if (status !== undefined && status !== null && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status: must be ACTIVE or INACTIVE"
                });
            }
        }

        const updatedNotification = await notificationService.updateNotification(id, req.body);

        return res.status(200).json({
            success: true,
            message: "Notification updated successfully",
            notification: updatedNotification
        });
    } catch (error) {
        console.error("Error in updateNotification:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Toggle notification status (PATCH /api/notifications/:id/status)
 */
const updateNotificationStatus = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Students are not authorized to update notification status"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID parameter"
            });
        }

        const existing = await notificationService.getNotificationById(id);
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: "Notification not found"
            });
        }

        // Faculty creator ownership check
        if (req.user.role === "FACULTY" && existing.created_by !== req.user.user_id) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only update status of notifications created by yourself"
            });
        }

        const allowedKeys = ["status"];
        const providedKeys = Object.keys(req.body);

        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { status } = req.body;

        if (status === undefined || status === null || status === "") {
            return res.status(400).json({
                success: false,
                message: "Missing required field: status is required"
            });
        }

        if (!isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status: must be ACTIVE or INACTIVE"
            });
        }

        const updatedNotification = await notificationService.updateNotificationStatus(id, status);

        return res.status(200).json({
            success: true,
            message: "Notification status updated successfully",
            notification: updatedNotification
        });
    } catch (error) {
        console.error("Error in updateNotificationStatus:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listNotifications,
    getNotificationById,
    createNotification,
    updateNotification,
    updateNotificationStatus
};
