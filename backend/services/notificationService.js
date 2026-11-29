const db = require("../config/database");

/**
 * Valid target role ENUM values
 */
const VALID_TARGET_ROLES = ["ADMIN", "FACULTY", "STUDENT"];

/**
 * Valid status ENUM values
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Check if a user exists by user_id
 * @param {number|string} userId
 * @returns {Promise<Object|null>}
 */
const checkUserExists = async (userId) => {
    const [rows] = await db.query(
        "SELECT user_id, email, role, status FROM users WHERE user_id = ?",
        [userId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Base SELECT query with JOINs for creator and recipient user details.
 * Strictly excludes password_hash and sensitive credentials.
 */
const buildNotificationSelectSQL = () => `
    SELECT 
        n.notification_id,
        n.created_by,
        n.target_role,
        n.recipient_user_id,
        n.title,
        n.message,
        DATE_FORMAT(n.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
        DATE_FORMAT(n.expires_at, '%Y-%m-%d %H:%i:%s') AS expires_at,
        n.status,
        u_creator.email AS creator_email,
        u_creator.role AS creator_role,
        u_rec.email AS recipient_email,
        u_rec.role AS recipient_role
    FROM notifications n
    INNER JOIN users u_creator ON n.created_by = u_creator.user_id
    LEFT JOIN users u_rec ON n.recipient_user_id = u_rec.user_id
`;

/**
 * Fetch single notification by notification_id
 * @param {number|string} notificationId
 * @returns {Promise<Object|null>}
 */
const getNotificationById = async (notificationId) => {
    const sql = `${buildNotificationSelectSQL()} WHERE n.notification_id = ?`;
    const [rows] = await db.query(sql, [notificationId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all notifications with optional filters and role recipient scoping
 * @param {Object} filters
 * @param {Object|null} userContext { user_id, role }
 * @returns {Promise<Array<Object>>}
 */
const getAllNotifications = async (filters = {}, userContext = null) => {
    const conditions = [];
    const params = [];

    // Role-based recipient / ownership scoping
    if (userContext) {
        if (userContext.role === "STUDENT") {
            conditions.push(
                "(n.recipient_user_id = ? OR n.target_role = 'STUDENT' OR (n.target_role IS NULL AND n.recipient_user_id IS NULL))"
            );
            params.push(userContext.user_id);
        } else if (userContext.role === "FACULTY") {
            conditions.push(
                "(n.recipient_user_id = ? OR n.target_role = 'FACULTY' OR (n.target_role IS NULL AND n.recipient_user_id IS NULL) OR n.created_by = ?)"
            );
            params.push(userContext.user_id, userContext.user_id);
        }
        // ADMIN has unrestricted access, no mandatory condition added for recipient scoping
    }

    // Query filters
    if (filters.target_role !== undefined && filters.target_role !== null && filters.target_role !== "") {
        conditions.push("n.target_role = ?");
        params.push(String(filters.target_role).trim().toUpperCase());
    }

    if (filters.recipient_user_id !== undefined && filters.recipient_user_id !== null && filters.recipient_user_id !== "") {
        conditions.push("n.recipient_user_id = ?");
        params.push(parseInt(filters.recipient_user_id, 10));
    }

    if (filters.created_by !== undefined && filters.created_by !== null && filters.created_by !== "") {
        conditions.push("n.created_by = ?");
        params.push(parseInt(filters.created_by, 10));
    }

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("n.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    if (filters.active_only === true || filters.active_only === "true" || filters.active_only === "1" || filters.active_only === 1) {
        conditions.push("n.status = 'ACTIVE' AND (n.expires_at IS NULL OR n.expires_at > NOW())");
    }

    if (filters.search !== undefined && filters.search !== null && String(filters.search).trim() !== "") {
        const searchTerm = `%${String(filters.search).trim()}%`;
        conditions.push("(n.title LIKE ? OR n.message LIKE ?)");
        params.push(searchTerm, searchTerm);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${buildNotificationSelectSQL()} ${whereClause} ORDER BY n.notification_id DESC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Create a new notification record
 * @param {Object} notificationData
 * @returns {Promise<Object>}
 */
const createNotification = async ({
    created_by,
    target_role = null,
    recipient_user_id = null,
    title,
    message,
    expires_at = null,
    status = "ACTIVE"
}) => {
    const numericCreatedBy = parseInt(created_by, 10);
    const cleanTargetRole = target_role && VALID_TARGET_ROLES.includes(String(target_role).trim().toUpperCase())
        ? String(target_role).trim().toUpperCase()
        : null;
    const numericRecipientUserId = recipient_user_id !== undefined && recipient_user_id !== null && recipient_user_id !== ""
        ? parseInt(recipient_user_id, 10)
        : null;
    const cleanTitle = String(title).trim();
    const cleanMessage = String(message).trim();
    const cleanExpiresAt = expires_at && typeof expires_at === "string" && expires_at.trim() !== ""
        ? expires_at.trim()
        : null;
    const cleanStatus = status && VALID_STATUSES.includes(String(status).trim().toUpperCase())
        ? String(status).trim().toUpperCase()
        : "ACTIVE";

    const [result] = await db.query(
        `INSERT INTO notifications (
            created_by,
            target_role,
            recipient_user_id,
            title,
            message,
            expires_at,
            status
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
            numericCreatedBy,
            cleanTargetRole,
            numericRecipientUserId,
            cleanTitle,
            cleanMessage,
            cleanExpiresAt,
            cleanStatus
        ]
    );

    return getNotificationById(result.insertId);
};

/**
 * Update an existing notification record (PUT)
 * @param {number|string} notificationId
 * @param {Object} updateData
 * @returns {Promise<Object>}
 */
const updateNotification = async (notificationId, updateData) => {
    const existing = await getNotificationById(notificationId);
    if (!existing) {
        const error = new Error("Notification not found");
        error.statusCode = 404;
        throw error;
    }

    const fields = [];
    const params = [];

    if (updateData.target_role !== undefined) {
        const cleanRole = updateData.target_role && VALID_TARGET_ROLES.includes(String(updateData.target_role).trim().toUpperCase())
            ? String(updateData.target_role).trim().toUpperCase()
            : null;
        fields.push("target_role = ?");
        params.push(cleanRole);
    }

    if (updateData.recipient_user_id !== undefined) {
        const numericRec = updateData.recipient_user_id !== null && updateData.recipient_user_id !== ""
            ? parseInt(updateData.recipient_user_id, 10)
            : null;
        fields.push("recipient_user_id = ?");
        params.push(numericRec);
    }

    if (updateData.title !== undefined) {
        fields.push("title = ?");
        params.push(String(updateData.title).trim());
    }

    if (updateData.message !== undefined) {
        fields.push("message = ?");
        params.push(String(updateData.message).trim());
    }

    if (updateData.expires_at !== undefined) {
        const cleanExp = updateData.expires_at && String(updateData.expires_at).trim() !== ""
            ? String(updateData.expires_at).trim()
            : null;
        fields.push("expires_at = ?");
        params.push(cleanExp);
    }

    if (updateData.status !== undefined) {
        const cleanStatus = updateData.status && VALID_STATUSES.includes(String(updateData.status).trim().toUpperCase())
            ? String(updateData.status).trim().toUpperCase()
            : existing.status;
        fields.push("status = ?");
        params.push(cleanStatus);
    }

    if (fields.length > 0) {
        params.push(notificationId);
        await db.query(`UPDATE notifications SET ${fields.join(", ")} WHERE notification_id = ?`, params);
    }

    return getNotificationById(notificationId);
};

/**
 * Toggle notification status (PATCH /api/notifications/:id/status)
 * @param {number|string} notificationId
 * @param {string} status
 * @returns {Promise<Object>}
 */
const updateNotificationStatus = async (notificationId, status) => {
    const existing = await getNotificationById(notificationId);
    if (!existing) {
        const error = new Error("Notification not found");
        error.statusCode = 404;
        throw error;
    }

    const cleanStatus = String(status).trim().toUpperCase();
    await db.query("UPDATE notifications SET status = ? WHERE notification_id = ?", [cleanStatus, notificationId]);

    return getNotificationById(notificationId);
};

module.exports = {
    VALID_TARGET_ROLES,
    VALID_STATUSES,
    checkUserExists,
    getNotificationById,
    getAllNotifications,
    createNotification,
    updateNotification,
    updateNotificationStatus
};
