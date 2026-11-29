const db = require("../config/database");

/**
 * Valid examination status values (ENUM from schema)
 */
const VALID_STATUSES = ["SCHEDULED", "COMPLETED", "CANCELLED"];

/**
 * Check if a faculty_subjects assignment exists by assignment_id.
 * Returns the full assignment row so caller can enforce ACTIVE status.
 * @param {number|string} assignmentId
 * @returns {Promise<Object|null>}
 */
const checkAssignmentExists = async (assignmentId) => {
    const [rows] = await db.query(
        "SELECT assignment_id, faculty_id, subject_id, academic_year, section, status FROM faculty_subjects WHERE assignment_id = ?",
        [assignmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check for an existing examination with the same (assignment_id, exam_type, exam_date).
 * Used to detect application-level duplicates before INSERT or after tuple change on PUT.
 * @param {number} assignmentId
 * @param {string} examType
 * @param {string} examDate  YYYY-MM-DD
 * @returns {Promise<Object|null>}
 */
const getExaminationByTuple = async (assignmentId, examType, examDate) => {
    const [rows] = await db.query(
        `SELECT exam_id, assignment_id, exam_type, exam_date, status
         FROM examinations
         WHERE assignment_id = ?
           AND LOWER(TRIM(exam_type)) = LOWER(TRIM(?))
           AND exam_date = ?`,
        [assignmentId, examType, examDate]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Build the enriched SELECT with all required JOINs.
 * Returns the SQL string without a WHERE clause (caller appends conditions).
 * password_hash is never selected.
 */
const buildExaminationSelectSQL = () => `
    SELECT
        ex.exam_id,
        ex.assignment_id,
        ex.exam_type,
        DATE_FORMAT(ex.exam_date, '%Y-%m-%d')                    AS exam_date,
        TIME_FORMAT(ex.start_time, '%H:%i:%s')                   AS start_time,
        ex.max_marks,
        ex.status,
        ex.created_at,
        fs.academic_year,
        fs.section,
        fs.status                                                 AS assignment_status,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        sub.semester                                              AS subject_semester,
        sub.credits                                               AS subject_credits,
        c.course_id,
        c.course_name,
        c.course_code,
        f.faculty_id,
        f.employee_id,
        CONCAT(f.first_name, ' ', COALESCE(f.last_name, ''))     AS faculty_name,
        u_f.email                                                 AS faculty_email,
        d.department_id,
        d.department_name,
        d.department_code
    FROM examinations ex
    JOIN faculty_subjects fs ON ex.assignment_id = fs.assignment_id
    JOIN subjects sub        ON fs.subject_id    = sub.subject_id
    JOIN courses c           ON sub.course_id    = c.course_id
    JOIN faculty f           ON fs.faculty_id    = f.faculty_id
    JOIN users u_f           ON f.user_id        = u_f.user_id
    JOIN departments d       ON f.department_id  = d.department_id
`;

/**
 * Fetch all examinations with optional filters.
 * Supported filters: assignment_id, exam_type, exam_date, status, faculty_id,
 *                    subject_id, academic_year, section, course_id.
 * Student isolation is applied by the caller by injecting a student_id filter.
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const getAllExaminations = async (filters = {}) => {
    const conditions = [];
    const params = [];

    if (filters.assignment_id !== undefined && filters.assignment_id !== null && filters.assignment_id !== "") {
        conditions.push("ex.assignment_id = ?");
        params.push(parseInt(filters.assignment_id, 10));
    }

    if (filters.exam_type !== undefined && filters.exam_type !== null && filters.exam_type !== "") {
        conditions.push("LOWER(TRIM(ex.exam_type)) = LOWER(TRIM(?))");
        params.push(String(filters.exam_type).trim());
    }

    if (filters.exam_date !== undefined && filters.exam_date !== null && filters.exam_date !== "") {
        conditions.push("ex.exam_date = ?");
        params.push(String(filters.exam_date).trim());
    }

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("ex.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("f.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.subject_id !== undefined && filters.subject_id !== null && filters.subject_id !== "") {
        conditions.push("sub.subject_id = ?");
        params.push(parseInt(filters.subject_id, 10));
    }

    if (filters.academic_year !== undefined && filters.academic_year !== null && filters.academic_year !== "") {
        conditions.push("LOWER(fs.academic_year) = LOWER(?)");
        params.push(String(filters.academic_year).trim());
    }

    if (filters.section !== undefined && filters.section !== null && filters.section !== "") {
        conditions.push("LOWER(fs.section) = LOWER(?)");
        params.push(String(filters.section).trim());
    }

    if (filters.course_id !== undefined && filters.course_id !== null && filters.course_id !== "") {
        conditions.push("c.course_id = ?");
        params.push(parseInt(filters.course_id, 10));
    }

    // Student isolation: restrict to assignments in which the student is actively enrolled
    if (filters.student_id !== undefined && filters.student_id !== null && filters.student_id !== "") {
        conditions.push(
            "ex.assignment_id IN (SELECT assignment_id FROM enrollments WHERE student_id = ? AND status = 'ACTIVE')"
        );
        params.push(parseInt(filters.student_id, 10));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${buildExaminationSelectSQL()} ${whereClause} ORDER BY ex.exam_id ASC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Fetch a single examination record by exam_id with enriched joined info.
 * @param {number|string} examId
 * @returns {Promise<Object|null>}
 */
const getExaminationById = async (examId) => {
    const sql = `${buildExaminationSelectSQL()} WHERE ex.exam_id = ?`;
    const [rows] = await db.query(sql, [examId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new examination record.
 * Enforces:
 *   - assignment existence
 *   - assignment ACTIVE status (application-level business rule)
 *   - duplicate (assignment_id, exam_type, exam_date) prevention
 * @param {Object} examinationData
 * @returns {Promise<Object>} Enriched created examination record
 */
const createExamination = async ({
    assignment_id,
    exam_type,
    exam_date,
    start_time,
    max_marks,
    status
}) => {
    const numericAssignmentId = parseInt(assignment_id, 10);
    const normalizedExamType = String(exam_type).trim();
    const normalizedExamDate = String(exam_date).trim();
    const normalizedStartTime = String(start_time).trim();
    const numericMaxMarks = parseInt(max_marks, 10);
    const normalizedStatus = (status || "SCHEDULED").trim().toUpperCase();

    // 1. Verify referenced assignment exists
    const assignment = await checkAssignmentExists(numericAssignmentId);
    if (!assignment) {
        const error = new Error("Referenced faculty subject assignment does not exist");
        error.statusCode = 404;
        throw error;
    }

    // 2. Application-level business rule: assignment must be ACTIVE
    if (assignment.status !== "ACTIVE") {
        const error = new Error("Cannot schedule an examination for an inactive assignment");
        error.statusCode = 400;
        throw error;
    }

    // 3. Application-level duplicate check: (assignment_id, exam_type, exam_date)
    const duplicate = await getExaminationByTuple(numericAssignmentId, normalizedExamType, normalizedExamDate);
    if (duplicate) {
        const error = new Error("An examination of this type already exists for this assignment on this date");
        error.statusCode = 409;
        throw error;
    }

    // 4. Insert using parameterized query
    const [result] = await db.query(
        `INSERT INTO examinations (assignment_id, exam_type, exam_date, start_time, max_marks, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [numericAssignmentId, normalizedExamType, normalizedExamDate, normalizedStartTime, numericMaxMarks, normalizedStatus]
    );

    return getExaminationById(result.insertId);
};

/**
 * Update an existing examination record.
 * Immutable fields: exam_id, assignment_id, created_at.
 * Mutable fields: exam_type, exam_date, start_time, max_marks, status.
 * Returns existing record unchanged if submitted values are identical.
 * @param {number|string} examId
 * @param {Object} updateData  { exam_type?, exam_date?, start_time?, max_marks?, status? }
 * @returns {Promise<Object>} Enriched updated examination record
 */
const updateExamination = async (examId, updateData) => {
    const existing = await getExaminationById(examId);
    if (!existing) {
        const error = new Error("Examination not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    let targetExamType = existing.exam_type;
    let targetExamDate = existing.exam_date;

    // exam_type
    if (updateData.exam_type !== undefined) {
        const normalizedExamType = String(updateData.exam_type).trim();
        targetExamType = normalizedExamType;
        if (normalizedExamType !== existing.exam_type) {
            updates.push("exam_type = ?");
            values.push(normalizedExamType);
        }
    }

    // exam_date
    if (updateData.exam_date !== undefined) {
        const normalizedExamDate = String(updateData.exam_date).trim();
        targetExamDate = normalizedExamDate;
        if (normalizedExamDate !== existing.exam_date) {
            updates.push("exam_date = ?");
            values.push(normalizedExamDate);
        }
    }

    // start_time
    if (updateData.start_time !== undefined) {
        const normalizedStartTime = String(updateData.start_time).trim();
        if (normalizedStartTime !== existing.start_time) {
            updates.push("start_time = ?");
            values.push(normalizedStartTime);
        }
    }

    // max_marks
    if (updateData.max_marks !== undefined) {
        const numericMaxMarks = parseInt(updateData.max_marks, 10);
        if (numericMaxMarks !== existing.max_marks) {
            updates.push("max_marks = ?");
            values.push(numericMaxMarks);
        }
    }

    // status
    if (updateData.status !== undefined) {
        const normalizedStatus = String(updateData.status).trim().toUpperCase();
        if (normalizedStatus !== existing.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // Duplicate check if exam_type or exam_date changed
    const tupleChanged =
        targetExamType.toLowerCase() !== existing.exam_type.toLowerCase() ||
        targetExamDate !== existing.exam_date;

    if (tupleChanged) {
        const duplicate = await getExaminationByTuple(existing.assignment_id, targetExamType, targetExamDate);
        if (duplicate && duplicate.exam_id !== Number(examId)) {
            const error = new Error("An examination of this type already exists for this assignment on this date");
            error.statusCode = 409;
            throw error;
        }
    }

    // No-op: nothing changed
    if (updates.length === 0) {
        return existing;
    }

    values.push(examId);
    const sql = `UPDATE examinations SET ${updates.join(", ")} WHERE exam_id = ?`;
    await db.query(sql, values);

    return getExaminationById(examId);
};

/**
 * Update only the status of an examination record.
 * @param {number|string} examId
 * @param {string} status  SCHEDULED | COMPLETED | CANCELLED
 * @returns {Promise<Object>} Enriched updated examination record
 */
const updateExaminationStatus = async (examId, status) => {
    const existing = await getExaminationById(examId);
    if (!existing) {
        const error = new Error("Examination not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = String(status).trim().toUpperCase();

    await db.query(
        "UPDATE examinations SET status = ? WHERE exam_id = ?",
        [normalizedStatus, examId]
    );

    return getExaminationById(examId);
};

/**
 * Check if a student has an ACTIVE enrollment for a given assignment.
 * Used for per-record student isolation on GET by ID.
 * @param {number} studentId
 * @param {number} assignmentId
 * @returns {Promise<Object|null>}
 */
const getActiveEnrollmentForStudent = async (studentId, assignmentId) => {
    const [rows] = await db.query(
        `SELECT enrollment_id, student_id, assignment_id, status
         FROM enrollments
         WHERE student_id = ? AND assignment_id = ? AND status = 'ACTIVE'`,
        [studentId, assignmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

module.exports = {
    VALID_STATUSES,
    checkAssignmentExists,
    getExaminationByTuple,
    getAllExaminations,
    getExaminationById,
    createExamination,
    updateExamination,
    updateExaminationStatus,
    getActiveEnrollmentForStudent
};
