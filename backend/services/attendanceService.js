const db = require("../config/database");

/**
 * Valid attendance status values (ENUM from schema)
 */
const VALID_STATUSES = ["PRESENT", "ABSENT", "LATE"];

/**
 * Valid attendance status values for NEW bulk attendance sessions.
 * Strictly PRESENT or ABSENT. Historical records may still contain LATE.
 */
const BULK_VALID_STATUSES = ["PRESENT", "ABSENT"];

/**
 * Check if an enrollment exists by enrollment_id
 * Returns the full enrollment row including status so the caller
 * can enforce the ACTIVE-enrollment business rule.
 * @param {number|string} enrollmentId
 * @returns {Promise<Object|null>}
 */
const checkEnrollmentExists = async (enrollmentId) => {
    const [rows] = await db.query(
        "SELECT enrollment_id, student_id, assignment_id, status FROM enrollments WHERE enrollment_id = ?",
        [enrollmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check for an existing attendance record for the same (enrollment_id, attendance_date)
 * Used to detect duplicates before INSERT.
 * @param {number} enrollmentId
 * @param {string} attendanceDate  YYYY-MM-DD
 * @returns {Promise<Object|null>}
 */
const getAttendanceByTuple = async (enrollmentId, attendanceDate) => {
    const [rows] = await db.query(
        "SELECT attendance_id, enrollment_id, attendance_date, status FROM attendance WHERE enrollment_id = ? AND attendance_date = ?",
        [enrollmentId, attendanceDate]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Build the enriched SELECT with all required JOINs.
 * Returns the SQL string without a WHERE clause (caller appends conditions).
 * password_hash is never selected.
 */
const buildAttendanceSelectSQL = () => `
    SELECT
        a.attendance_id,
        a.enrollment_id,
        a.session_id,
        att_sess.session_name,
        att_sess.is_locked,
        DATE_FORMAT(a.attendance_date, '%Y-%m-%d')              AS attendance_date,
        a.status,
        a.remarks,
        e.student_id,
        s.usn                                                    AS student_usn,
        s.first_name                                             AS student_first_name,
        s.last_name                                              AS student_last_name,
        CONCAT(s.first_name, ' ', COALESCE(s.last_name, ''))    AS student_name,
        u_s.email                                                AS student_email,
        c.course_id,
        c.course_name,
        c.course_code,
        e.assignment_id,
        fs.academic_year,
        fs.section,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        f.faculty_id,
        CONCAT(f.first_name, ' ', COALESCE(f.last_name, ''))    AS faculty_name,
        f.employee_id
    FROM attendance a
    JOIN enrollments e        ON a.enrollment_id  = e.enrollment_id
    JOIN students s           ON e.student_id     = s.student_id
    JOIN users u_s            ON s.user_id        = u_s.user_id
    JOIN courses c            ON s.course_id      = c.course_id
    JOIN faculty_subjects fs  ON e.assignment_id  = fs.assignment_id
    JOIN subjects sub         ON fs.subject_id    = sub.subject_id
    JOIN faculty f            ON fs.faculty_id    = f.faculty_id
    LEFT JOIN attendance_sessions att_sess ON a.session_id = att_sess.session_id
`;

/**
 * Check if an attendance session is locked.
 * @param {number|string} sessionId
 * @returns {Promise<boolean>}
 */
const isSessionLocked = async (sessionId) => {
    if (!sessionId) return false;
    const [rows] = await db.query(
        "SELECT is_locked FROM attendance_sessions WHERE session_id = ?",
        [sessionId]
    );
    if (rows.length === 0) return false;
    return rows[0].is_locked === 1;
};

/**
 * Fetch all attendance records with optional filters.
 * Supported filters: enrollment_id, student_id, assignment_id, status, attendance_date.
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const getAllAttendance = async (filters = {}) => {
    const conditions = [];
    const params = [];

    if (filters.enrollment_id !== undefined && filters.enrollment_id !== null && filters.enrollment_id !== "") {
        conditions.push("a.enrollment_id = ?");
        params.push(parseInt(filters.enrollment_id, 10));
    }

    if (filters.student_id !== undefined && filters.student_id !== null && filters.student_id !== "") {
        conditions.push("e.student_id = ?");
        params.push(parseInt(filters.student_id, 10));
    }

    if (filters.assignment_id !== undefined && filters.assignment_id !== null && filters.assignment_id !== "") {
        conditions.push("e.assignment_id = ?");
        params.push(parseInt(filters.assignment_id, 10));
    }

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("fs.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.subject_id !== undefined && filters.subject_id !== null && filters.subject_id !== "") {
        conditions.push("fs.subject_id = ?");
        params.push(parseInt(filters.subject_id, 10));
    }

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("a.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    if (filters.attendance_date !== undefined && filters.attendance_date !== null && filters.attendance_date !== "") {
        conditions.push("a.attendance_date = ?");
        params.push(String(filters.attendance_date).trim());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${buildAttendanceSelectSQL()} ${whereClause} ORDER BY a.attendance_id ASC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Fetch a single attendance record by attendance_id with enriched joined info.
 * @param {number|string} attendanceId
 * @returns {Promise<Object|null>}
 */
const getAttendanceById = async (attendanceId) => {
    const sql = `${buildAttendanceSelectSQL()} WHERE a.attendance_id = ?`;
    const [rows] = await db.query(sql, [attendanceId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new attendance record.
 * Enforces:
 *   - enrollment existence
 *   - enrollment ACTIVE status (application-level business rule)
 *   - duplicate (enrollment_id, attendance_date) prevention
 * @param {Object} attendanceData
 * @returns {Promise<Object>} Enriched created attendance record
 */
const createAttendance = async ({
    enrollment_id,
    attendance_date,
    status,
    remarks,
    session_id = null,
    user_id = 1
}) => {
    const numericEnrollmentId = parseInt(enrollment_id, 10);
    const normalizedDate = String(attendance_date).trim();
    const normalizedStatus = String(status).trim().toUpperCase();
    const normalizedRemarks = (remarks !== undefined && remarks !== null)
        ? String(remarks).trim()
        : null;

    // 1. Verify referenced enrollment exists
    const enrollment = await checkEnrollmentExists(numericEnrollmentId);
    if (!enrollment) {
        const error = new Error("Referenced enrollment does not exist");
        error.statusCode = 404;
        throw error;
    }

    // 2. Application-level business rule: enrollment must be ACTIVE
    if (enrollment.status !== "ACTIVE") {
        const error = new Error("Cannot record attendance for an inactive enrollment.");
        error.statusCode = 400;
        throw error;
    }

    // 3. Resolve or validate session
    let targetSessionId = session_id;
    if (targetSessionId) {
        const [sessRows] = await db.query(
            "SELECT session_id, assignment_id, is_locked FROM attendance_sessions WHERE session_id = ?",
            [targetSessionId]
        );
        if (sessRows.length === 0) {
            const error = new Error("Specified attendance session does not exist");
            error.statusCode = 404;
            throw error;
        }
        if (sessRows[0].is_locked === 1) {
            const error = new Error("Attendance session is locked and cannot receive new records");
            error.statusCode = 409;
            throw error;
        }
        if (sessRows[0].assignment_id !== enrollment.assignment_id) {
            const error = new Error("Session does not match enrollment subject assignment");
            error.statusCode = 400;
            throw error;
        }
    } else {
        // Auto-provision or find an unlocked session for backward compatibility
        const [openSessions] = await db.query(
            "SELECT session_id, is_locked FROM attendance_sessions WHERE assignment_id = ? AND attendance_date = ? AND is_locked = 0 ORDER BY session_id DESC LIMIT 1",
            [enrollment.assignment_id, normalizedDate]
        );
        if (openSessions.length > 0) {
            targetSessionId = openSessions[0].session_id;
        } else {
            const [namedSessions] = await db.query(
                "SELECT session_id, is_locked FROM attendance_sessions WHERE assignment_id = ? AND attendance_date = ? AND session_name = 'DEFAULT'",
                [enrollment.assignment_id, normalizedDate]
            );
            if (namedSessions.length > 0) {
                if (namedSessions[0].is_locked === 1) {
                    const error = new Error("Attendance session is locked");
                    error.statusCode = 409;
                    throw error;
                }
                targetSessionId = namedSessions[0].session_id;
            } else {
                const [newSess] = await db.query(
                    "INSERT INTO attendance_sessions (assignment_id, attendance_date, session_name, is_locked, created_by) VALUES (?, ?, 'DEFAULT', 0, ?)",
                    [enrollment.assignment_id, normalizedDate, user_id]
                );
                targetSessionId = newSess.insertId;
            }
        }
    }

    // 4. Duplicate check for this session + enrollment
    const [duplicateInSession] = await db.query(
        "SELECT attendance_id FROM attendance WHERE session_id = ? AND enrollment_id = ?",
        [targetSessionId, numericEnrollmentId]
    );
    if (duplicateInSession.length > 0) {
        const error = new Error("Attendance already recorded for this enrollment on this date");
        error.statusCode = 409;
        throw error;
    }

    // 5. Insert using parameterized query
    const [result] = await db.query(
        `INSERT INTO attendance (enrollment_id, session_id, attendance_date, status, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [numericEnrollmentId, targetSessionId, normalizedDate, normalizedStatus, normalizedRemarks]
    );

    return getAttendanceById(result.insertId);
};

/**
 * Update an existing attendance record.
 * Only 'status' and 'remarks' may be changed.
 * Returns existing record unchanged if submitted values are identical.
 * @param {number|string} attendanceId
 * @param {Object} updateData  { status?, remarks? }
 * @returns {Promise<Object>} Enriched updated attendance record
 */
const updateAttendance = async (attendanceId, updateData) => {
    const existing = await getAttendanceById(attendanceId);
    if (!existing) {
        const error = new Error("Attendance record not found");
        error.statusCode = 404;
        throw error;
    }

    // Attendance Locking: Records in locked sessions cannot be updated
    if (existing.is_locked === 1 || (existing.session_id && await isSessionLocked(existing.session_id))) {
        const error = new Error("Attendance record belongs to a locked session and cannot be modified");
        error.statusCode = 409;
        throw error;
    }

    const updates = [];
    const values = [];

    // status
    if (updateData.status !== undefined) {
        const normalizedStatus = String(updateData.status).trim().toUpperCase();
        if (normalizedStatus !== existing.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // remarks (allow explicit null to clear the value)
    if (Object.prototype.hasOwnProperty.call(updateData, "remarks")) {
        const normalizedRemarks = updateData.remarks === null
            ? null
            : String(updateData.remarks).trim();
        const currentRemarks = existing.remarks === undefined ? null : existing.remarks;
        if (normalizedRemarks !== currentRemarks) {
            updates.push("remarks = ?");
            values.push(normalizedRemarks);
        }
    }

    // No-op: nothing changed
    if (updates.length === 0) {
        return existing;
    }

    values.push(attendanceId);
    const sql = `UPDATE attendance SET ${updates.join(", ")} WHERE attendance_id = ?`;
    await db.query(sql, values);

    return getAttendanceById(attendanceId);
};

/**
 * Update only the status of an attendance record.
 * @param {number|string} attendanceId
 * @param {string} status  PRESENT | ABSENT | LATE
 * @returns {Promise<Object>} Enriched updated attendance record
 */
const updateAttendanceStatus = async (attendanceId, status) => {
    const existing = await getAttendanceById(attendanceId);
    if (!existing) {
        const error = new Error("Attendance record not found");
        error.statusCode = 404;
        throw error;
    }

    // Attendance Locking: Records in locked sessions cannot be updated
    if (existing.is_locked === 1 || (existing.session_id && await isSessionLocked(existing.session_id))) {
        const error = new Error("Attendance record belongs to a locked session and cannot be modified");
        error.statusCode = 409;
        throw error;
    }

    const normalizedStatus = String(status).trim().toUpperCase();

    await db.query(
        "UPDATE attendance SET status = ? WHERE attendance_id = ?",
        [normalizedStatus, attendanceId]
    );

    return getAttendanceById(attendanceId);
};

/**
 * Create complete class bulk attendance for an assigned subject session.
 * Enforces atomic transaction, student validation, duplicate session check, and session locking.
 * @param {Object} params
 * @returns {Promise<Object>} Created session summary
 */
const createBulkAttendance = async ({
    assignment_id,
    attendance_date,
    session_name,
    records,
    user_id
}) => {
    const normalizedDate = String(attendance_date).trim();
    const normalizedSessionName = String(session_name).trim();

    // 1. Check if session already exists for this (assignment_id, attendance_date, session_name)
    const [existingSessions] = await db.query(
        "SELECT session_id FROM attendance_sessions WHERE assignment_id = ? AND attendance_date = ? AND session_name = ?",
        [assignment_id, normalizedDate, normalizedSessionName]
    );
    if (existingSessions.length > 0) {
        const error = new Error("Attendance session already exists for this subject, date, and session name");
        error.statusCode = 409;
        throw error;
    }

    // 2. Fetch all ACTIVE enrollments for this assignment_id
    const [activeEnrollments] = await db.query(
        "SELECT enrollment_id, student_id FROM enrollments WHERE assignment_id = ? AND status = 'ACTIVE'",
        [assignment_id]
    );

    if (activeEnrollments.length === 0) {
        const error = new Error("No active student enrollments found for this subject assignment");
        error.statusCode = 400;
        throw error;
    }

    const activeEnrollmentIdSet = new Set(activeEnrollments.map(e => e.enrollment_id));

    // 3. Validate student records completeness and accuracy
    const submittedEnrollmentIds = new Set();
    for (const item of records) {
        if (!item || item.enrollment_id === undefined || item.enrollment_id === null) {
            const error = new Error("Each attendance item must include a valid enrollment_id");
            error.statusCode = 400;
            throw error;
        }
        const eid = Number(item.enrollment_id);
        if (!Number.isInteger(eid) || eid <= 0) {
            const error = new Error("enrollment_id must be a positive integer");
            error.statusCode = 400;
            throw error;
        }

        if (submittedEnrollmentIds.has(eid)) {
            const error = new Error(`Duplicate student enrollment_id ${eid} in attendance sheet`);
            error.statusCode = 400;
            throw error;
        }
        submittedEnrollmentIds.add(eid);

        if (!activeEnrollmentIdSet.has(eid)) {
            const error = new Error(`Student enrollment_id ${eid} is not an active enrolled student in this subject`);
            error.statusCode = 400;
            throw error;
        }

        if (!item.status || !BULK_VALID_STATUSES.includes(String(item.status).trim().toUpperCase())) {
            const error = new Error(`Invalid status for enrollment_id ${eid}. Allowed: ${BULK_VALID_STATUSES.join(", ")}`);
            error.statusCode = 400;
            throw error;
        }

        if (item.remarks !== undefined && item.remarks !== null) {
            if (typeof item.remarks !== "string" && typeof item.remarks !== "number") {
                const error = new Error("remarks must be a string or null");
                error.statusCode = 400;
                throw error;
            }
            if (String(item.remarks).trim().length > 255) {
                const error = new Error("remarks must not exceed 255 characters");
                error.statusCode = 400;
                throw error;
            }
        }
    }

    // Check for missing students
    if (submittedEnrollmentIds.size !== activeEnrollmentIdSet.size) {
        const missingIds = [...activeEnrollmentIdSet].filter(id => !submittedEnrollmentIds.has(id));
        const error = new Error(`Attendance sheet is incomplete. Missing ${missingIds.length} enrolled student(s): ${missingIds.join(", ")}`);
        error.statusCode = 400;
        throw error;
    }

    // 4. Atomic transaction
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        // Insert session record with is_locked = 1
        const [sessionResult] = await connection.query(
            `INSERT INTO attendance_sessions (assignment_id, attendance_date, session_name, is_locked, created_by, submitted_at)
             VALUES (?, ?, ?, 1, ?, NOW())`,
            [assignment_id, normalizedDate, normalizedSessionName, user_id]
        );
        const sessionId = sessionResult.insertId;

        // Insert all attendance items
        for (const item of records) {
            const eid = Number(item.enrollment_id);
            const status = String(item.status).trim().toUpperCase();
            const remarks = (item.remarks !== undefined && item.remarks !== null && String(item.remarks).trim() !== "")
                ? String(item.remarks).trim()
                : null;

            await connection.query(
                `INSERT INTO attendance (enrollment_id, session_id, attendance_date, status, remarks)
                 VALUES (?, ?, ?, ?, ?)`,
                [eid, sessionId, normalizedDate, status, remarks]
            );
        }

        await connection.commit();

        return {
            session: {
                session_id: sessionId,
                assignment_id,
                attendance_date: normalizedDate,
                session_name: normalizedSessionName,
                is_locked: 1,
                count: records.length
            },
            count: records.length
        };
    } catch (err) {
        await connection.rollback();
        throw err;
    } finally {
        connection.release();
    }
};

/**
 * List attendance sessions with optional filters.
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const listAttendanceSessions = async (filters = {}) => {
    let sql = `
        SELECT
            s.session_id,
            s.assignment_id,
            DATE_FORMAT(s.attendance_date, '%Y-%m-%d') AS attendance_date,
            s.session_name,
            s.is_locked,
            s.created_by,
            s.submitted_at,
            fs.academic_year,
            fs.section,
            sub.subject_code,
            sub.subject_name,
            f.faculty_id,
            CONCAT(f.first_name, ' ', COALESCE(f.last_name, '')) AS faculty_name,
            (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.session_id) AS student_count
        FROM attendance_sessions s
        JOIN faculty_subjects fs ON s.assignment_id = fs.assignment_id
        JOIN subjects sub ON fs.subject_id = sub.subject_id
        JOIN faculty f ON fs.faculty_id = f.faculty_id
    `;
    const conditions = [];
    const params = [];

    if (filters.assignment_id !== undefined && filters.assignment_id !== null && filters.assignment_id !== "") {
        conditions.push("s.assignment_id = ?");
        params.push(parseInt(filters.assignment_id, 10));
    }

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("f.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.attendance_date !== undefined && filters.attendance_date !== null && filters.attendance_date !== "") {
        conditions.push("s.attendance_date = ?");
        params.push(String(filters.attendance_date).trim());
    }

    if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(" AND ")}`;
    }

    sql += " ORDER BY s.attendance_date DESC, s.session_id DESC";

    const [rows] = await db.query(sql, params);
    return rows;
};

module.exports = {
    VALID_STATUSES,
    BULK_VALID_STATUSES,
    checkEnrollmentExists,
    getAttendanceByTuple,
    getAllAttendance,
    getAttendanceById,
    createAttendance,
    updateAttendance,
    updateAttendanceStatus,
    isSessionLocked,
    createBulkAttendance,
    listAttendanceSessions
};
