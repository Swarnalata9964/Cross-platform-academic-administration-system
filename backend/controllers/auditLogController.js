const auditLogService = require("../services/auditLogService");
const { isValidId, isValidDate } = require("../utils/validators");

/**
 * Maximum number of rows returned in a single CSV export.
 * Prevents unbounded memory growth and accidental bulk extractions.
 */
const CSV_EXPORT_ROW_LIMIT = 5000;

/**
 * CSV formula-injection characters that must be prefixed with a single-quote
 * when they appear as the first character of any CSV field value.
 * Defends against CSV-injection attacks when users open the file in spreadsheet apps.
 * Ref: OWASP CSV Injection guidance.
 */
const CSV_INJECTION_PREFIXES = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * Escape a single CSV field value according to RFC 4180.
 * - If the value starts with a formula-injection character, prepend a literal single-quote.
 * - If the value contains commas, double-quotes, or newlines, enclose in double-quotes.
 * - Escape embedded double-quotes by doubling them.
 *
 * @param {*} value
 * @returns {string}
 */
const escapeCsvField = (value) => {
    if (value === null || value === undefined) return "";
    const str = String(value);

    // Formula-injection defence: prefix dangerous starters with a single-quote
    // Defends against directly prefixed formula characters and those preceded by whitespace/control characters
    let safe = str;
    const trimmed = safe.trimStart();
    if (safe.length > 0 && (CSV_INJECTION_PREFIXES.has(safe[0]) || (trimmed.length > 0 && CSV_INJECTION_PREFIXES.has(trimmed[0])))) {
        safe = "'" + safe;
    }

    // RFC 4180 quoting: wrap in quotes if the value contains comma, double-quote, CR, or LF
    if (safe.includes(",") || safe.includes('"') || safe.includes("\r") || safe.includes("\n")) {
        safe = '"' + safe.replace(/"/g, '""') + '"';
    }

    return safe;
};

/**
 * Validate positive integer value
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
 * List audit log records with optional filtering
 * GET /api/audit-logs
 */
const listAuditLogs = async (req, res) => {
    try {
        const {
            user_id,
            action,
            entity_type,
            entity_id,
            start_date,
            end_date,
            search
        } = req.query;

        const filters = {};

        if (user_id !== undefined && user_id !== "") {
            if (!isValidPositiveInt(user_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid user_id filter: must be a positive integer"
                });
            }
            filters.user_id = user_id;
        }

        if (action !== undefined && action !== "") {
            if (typeof action !== "string" || action.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid action filter: must be a string up to 50 characters"
                });
            }
            filters.action = action.trim();
        }

        if (entity_type !== undefined && entity_type !== "") {
            if (typeof entity_type !== "string" || entity_type.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid entity_type filter: must be a string up to 50 characters"
                });
            }
            filters.entity_type = entity_type.trim();
        }

        if (entity_id !== undefined && entity_id !== "") {
            if (!isValidPositiveInt(entity_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid entity_id filter: must be a positive integer"
                });
            }
            filters.entity_id = entity_id;
        }

        if (start_date !== undefined && start_date !== "") {
            if (!isValidDate(start_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid start_date filter: must be in YYYY-MM-DD format"
                });
            }
            filters.start_date = start_date.trim();
        }

        if (end_date !== undefined && end_date !== "") {
            if (!isValidDate(end_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid end_date filter: must be in YYYY-MM-DD format"
                });
            }
            filters.end_date = end_date.trim();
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

        const auditLogs = await auditLogService.getAllAuditLogs(filters);

        return res.status(200).json({
            success: true,
            count: auditLogs.length,
            audit_logs: auditLogs
        });
    } catch (error) {
        console.error("Error in listAuditLogs:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get single audit log entry by ID
 * GET /api/audit-logs/:id
 */
const getAuditLogById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid audit log ID parameter"
            });
        }

        const auditLog = await auditLogService.getAuditLogById(id);
        if (!auditLog) {
            return res.status(404).json({
                success: false,
                message: "Audit log not found"
            });
        }

        return res.status(200).json({
            success: true,
            audit_log: auditLog
        });
    } catch (error) {
        console.error("Error in getAuditLogById:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new audit log entry
 * POST /api/audit-logs
 */
const createAuditLog = async (req, res) => {
    try {
        const allowedKeys = ["action", "entity_type", "entity_id", "details"];
        const providedKeys = Object.keys(req.body);

        // Reject forbidden, immutable, or unrecognized fields (e.g. user_id, log_id, created_at, password_hash)
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Forbidden, immutable, or unrecognized fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { action, entity_type, entity_id, details } = req.body;

        // Verify required fields presence
        if (action === undefined || entity_type === undefined || entity_id === undefined) {
            return res.status(400).json({
                success: false,
                message: "Missing required fields: action, entity_type, and entity_id are required"
            });
        }

        // Validate action
        if (typeof action !== "string" || action.trim().length === 0 || action.trim().length > 50) {
            return res.status(400).json({
                success: false,
                message: "Invalid action: must be a non-empty string up to 50 characters"
            });
        }

        // Validate entity_type
        if (typeof entity_type !== "string" || entity_type.trim().length === 0 || entity_type.trim().length > 50) {
            return res.status(400).json({
                success: false,
                message: "Invalid entity_type: must be a non-empty string up to 50 characters"
            });
        }

        // Validate entity_id
        if (!isValidPositiveInt(entity_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid entity_id: must be a positive integer"
            });
        }

        // Derive user_id actor strictly from JWT token (req.user.user_id)
        const actorUserId = req.user.user_id;

        const newAuditLog = await auditLogService.createAuditLog({
            user_id: actorUserId,
            action,
            entity_type,
            entity_id,
            details
        });

        return res.status(201).json({
            success: true,
            message: "Audit log created successfully",
            audit_log: newAuditLog
        });
    } catch (error) {
        console.error("Error in createAuditLog:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Export filtered audit logs as a CSV file download.
 * GET /api/audit-logs/export-csv
 *
 * - ADMIN role only (enforced by route middleware).
 * - Accepts same filter query params as listAuditLogs.
 * - Bounded to CSV_EXPORT_ROW_LIMIT rows to prevent memory exhaustion.
 * - Formula-injection protection on every CSV field value.
 * - RFC 4180 compliant quoting.
 * - Records an AUDIT_LOG_EXPORT_CSV event in audit_logs.
 * - Never includes password_hash or any credential.
 */
const exportAuditLogsCsv = async (req, res) => {
    try {
        const {
            user_id,
            action,
            entity_type,
            entity_id,
            start_date,
            end_date,
            search
        } = req.query;

        const filters = {};

        if (user_id !== undefined && user_id !== "") {
            if (!isValidPositiveInt(user_id)) {
                return res.status(400).json({ success: false, message: "Invalid user_id filter: must be a positive integer" });
            }
            filters.user_id = user_id;
        }
        if (action !== undefined && action !== "") {
            if (typeof action !== "string" || action.trim().length > 50) {
                return res.status(400).json({ success: false, message: "Invalid action filter: must be a string up to 50 characters" });
            }
            filters.action = action.trim();
        }
        if (entity_type !== undefined && entity_type !== "") {
            if (typeof entity_type !== "string" || entity_type.trim().length > 50) {
                return res.status(400).json({ success: false, message: "Invalid entity_type filter: must be a string up to 50 characters" });
            }
            filters.entity_type = entity_type.trim();
        }
        if (entity_id !== undefined && entity_id !== "") {
            if (!isValidPositiveInt(entity_id)) {
                return res.status(400).json({ success: false, message: "Invalid entity_id filter: must be a positive integer" });
            }
            filters.entity_id = entity_id;
        }
        if (start_date !== undefined && start_date !== "") {
            if (!isValidDate(start_date)) {
                return res.status(400).json({ success: false, message: "Invalid start_date filter: must be in YYYY-MM-DD format" });
            }
            filters.start_date = start_date.trim();
        }
        if (end_date !== undefined && end_date !== "") {
            if (!isValidDate(end_date)) {
                return res.status(400).json({ success: false, message: "Invalid end_date filter: must be in YYYY-MM-DD format" });
            }
            filters.end_date = end_date.trim();
        }
        if (search !== undefined && search !== "") {
            if (typeof search !== "string" || search.trim().length > 100) {
                return res.status(400).json({ success: false, message: "Invalid search filter: must be a string up to 100 characters" });
            }
            filters.search = search.trim();
        }

        // Bounded fetch: service adds LIMIT CSV_EXPORT_ROW_LIMIT
        const rows = await auditLogService.getAuditLogsForExport(filters, CSV_EXPORT_ROW_LIMIT);

        // Build CSV headers
        const CSV_HEADERS = [
            "log_id",
            "user_id",
            "actor_email",
            "actor_role",
            "action",
            "entity_type",
            "entity_id",
            "details",
            "created_at"
        ];

        // Build CSV lines
        const lines = [CSV_HEADERS.join(",")];
        for (const row of rows) {
            const fields = [
                escapeCsvField(row.log_id),
                escapeCsvField(row.user_id),
                escapeCsvField(row.actor_email),
                escapeCsvField(row.actor_role),
                escapeCsvField(row.action),
                escapeCsvField(row.entity_type),
                escapeCsvField(row.entity_id),
                escapeCsvField(row.details),
                escapeCsvField(row.created_at)
            ];
            lines.push(fields.join(","));
        }

        const csvBody = lines.join("\r\n");

        // Timestamped filename for the attachment
        const now = new Date();
        const pad = (n) => String(n).padStart(2, "0");
        const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
        const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const filename = `audit-logs-${datePart}-${timePart}.csv`;

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        res.setHeader("Pragma", "no-cache");

        // Record export event in audit log (non-fatal)
        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "AUDIT_LOG_EXPORT_CSV",
                entity_type: "AUDIT_LOG",
                entity_id: req.user.user_id,
                details: {
                    row_count: rows.length,
                    bounded: rows.length === CSV_EXPORT_ROW_LIMIT,
                    filters: Object.keys(filters)
                }
            });
        } catch (auditErr) {
            console.error("[AUDIT LOG ERROR in exportAuditLogsCsv]:", auditErr.message);
        }

        return res.status(200).send(csvBody);
    } catch (error) {
        console.error("Error in exportAuditLogsCsv:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listAuditLogs,
    getAuditLogById,
    createAuditLog,
    exportAuditLogsCsv
};