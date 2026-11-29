const db = require("../config/database");

/**
 * Base SELECT SQL with INNER JOIN users for actor context.
 * Excludes password_hash and sensitive credentials.
 */
const buildAuditLogSelectSQL = () => `
    SELECT 
        a.log_id,
        a.user_id,
        u.email AS actor_email,
        u.role AS actor_role,
        a.action,
        a.entity_type,
        a.entity_id,
        a.details,
        DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
    FROM audit_logs a
    INNER JOIN users u ON a.user_id = u.user_id
`;

/**
 * Get a single audit log entry by ID
 * @param {number|string} logId
 * @returns {Promise<Object|null>}
 */
const getAuditLogById = async (logId) => {
    const sql = `${buildAuditLogSelectSQL()} WHERE a.log_id = ?`;
    const [rows] = await db.query(sql, [logId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * List all audit log entries matching optional filter criteria
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const getAllAuditLogs = async (filters = {}) => {
    const conditions = [];
    const params = [];

    if (filters.user_id !== undefined && filters.user_id !== null && filters.user_id !== "") {
        conditions.push("a.user_id = ?");
        params.push(parseInt(filters.user_id, 10));
    }

    if (filters.action !== undefined && filters.action !== null && filters.action !== "") {
        conditions.push("a.action = ?");
        params.push(String(filters.action).trim());
    }

    if (filters.entity_type !== undefined && filters.entity_type !== null && filters.entity_type !== "") {
        conditions.push("a.entity_type = ?");
        params.push(String(filters.entity_type).trim());
    }

    if (filters.entity_id !== undefined && filters.entity_id !== null && filters.entity_id !== "") {
        conditions.push("a.entity_id = ?");
        params.push(parseInt(filters.entity_id, 10));
    }

    if (filters.start_date !== undefined && filters.start_date !== null && filters.start_date !== "") {
        conditions.push("a.created_at >= ?");
        const startDateStr = String(filters.start_date).trim();
        params.push(startDateStr.includes(" ") || startDateStr.includes("T") ? startDateStr : `${startDateStr} 00:00:00`);
    }

    if (filters.end_date !== undefined && filters.end_date !== null && filters.end_date !== "") {
        conditions.push("a.created_at <= ?");
        const endDateStr = String(filters.end_date).trim();
        params.push(endDateStr.includes(" ") || endDateStr.includes("T") ? endDateStr : `${endDateStr} 23:59:59`);
    }

    if (filters.search !== undefined && filters.search !== null && filters.search !== "") {
        const searchPattern = `%${String(filters.search).trim()}%`;
        conditions.push("(a.action LIKE ? OR a.entity_type LIKE ? OR a.details LIKE ?)");
        params.push(searchPattern, searchPattern, searchPattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${buildAuditLogSelectSQL()} ${whereClause} ORDER BY a.log_id DESC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * List audit log entries matching optional filter criteria with a strict upper bound.
 * Used for CSV export to prevent unbounded memory allocation.
 *
 * @param {Object} filters
 * @param {number} [limit=5000]
 * @returns {Promise<Array<Object>>}
 */
const getAuditLogsForExport = async (filters = {}, limit = 5000) => {
    const conditions = [];
    const params = [];

    if (filters.user_id !== undefined && filters.user_id !== null && filters.user_id !== "") {
        conditions.push("a.user_id = ?");
        params.push(parseInt(filters.user_id, 10));
    }

    if (filters.action !== undefined && filters.action !== null && filters.action !== "") {
        conditions.push("a.action = ?");
        params.push(String(filters.action).trim());
    }

    if (filters.entity_type !== undefined && filters.entity_type !== null && filters.entity_type !== "") {
        conditions.push("a.entity_type = ?");
        params.push(String(filters.entity_type).trim());
    }

    if (filters.entity_id !== undefined && filters.entity_id !== null && filters.entity_id !== "") {
        conditions.push("a.entity_id = ?");
        params.push(parseInt(filters.entity_id, 10));
    }

    if (filters.start_date !== undefined && filters.start_date !== null && filters.start_date !== "") {
        conditions.push("a.created_at >= ?");
        const startDateStr = String(filters.start_date).trim();
        params.push(startDateStr.includes(" ") || startDateStr.includes("T") ? startDateStr : `${startDateStr} 00:00:00`);
    }

    if (filters.end_date !== undefined && filters.end_date !== null && filters.end_date !== "") {
        conditions.push("a.created_at <= ?");
        const endDateStr = String(filters.end_date).trim();
        params.push(endDateStr.includes(" ") || endDateStr.includes("T") ? endDateStr : `${endDateStr} 23:59:59`);
    }

    if (filters.search !== undefined && filters.search !== null && filters.search !== "") {
        const searchPattern = `%${String(filters.search).trim()}%`;
        conditions.push("(a.action LIKE ? OR a.entity_type LIKE ? OR a.details LIKE ?)");
        params.push(searchPattern, searchPattern, searchPattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const boundLimit = Math.max(1, Math.min(parseInt(limit, 10) || 5000, 5000));
    const sql = `${buildAuditLogSelectSQL()} ${whereClause} ORDER BY a.log_id DESC LIMIT ?`;
    params.push(boundLimit);

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Create a new audit log record
 * @param {Object} auditData
 * @returns {Promise<Object>}
 */
const createAuditLog = async ({ user_id, action, entity_type, entity_id, details = null }) => {
    const numericUserId = parseInt(user_id, 10);
    const cleanAction = String(action).trim();
    const cleanEntityType = String(entity_type).trim();
    const numericEntityId = parseInt(entity_id, 10);

    let cleanDetails = null;
    if (details !== undefined && details !== null) {
        if (typeof details === "object") {
            cleanDetails = JSON.stringify(details);
        } else {
            cleanDetails = String(details);
        }
    }

    const [result] = await db.query(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)`,
        [numericUserId, cleanAction, cleanEntityType, numericEntityId, cleanDetails]
    );

    return getAuditLogById(result.insertId);
};

module.exports = {
    getAuditLogById,
    getAllAuditLogs,
    getAuditLogsForExport,
    createAuditLog
};
