const db = require("../config/database");

/**
 * Valid enrollment status values
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Check if a student record exists by student_id
 * @param {number|string} studentId
 * @returns {Promise<Object|null>}
 */
const checkStudentExists = async (studentId) => {
    const [rows] = await db.query(
        "SELECT student_id, user_id, usn, first_name, last_name, course_id, status FROM students WHERE student_id = ?",
        [studentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a faculty_subjects assignment exists by assignment_id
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
 * Check for existing enrollment with same (student_id, assignment_id) combination
 * @param {number} studentId
 * @param {number} assignmentId
 * @returns {Promise<Object|null>}
 */
const getEnrollmentByTuple = async (studentId, assignmentId) => {
    const [rows] = await db.query(
        "SELECT enrollment_id, student_id, assignment_id, status FROM enrollments WHERE student_id = ? AND assignment_id = ?",
        [studentId, assignmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Build the enriched SELECT with all required JOINs.
 * Returns the SQL string without a WHERE clause (caller appends conditions).
 */
const buildEnrollmentSelectSQL = () => `
    SELECT
        e.enrollment_id,
        e.student_id,
        s.usn                                                    AS student_usn,
        s.first_name                                             AS student_first_name,
        s.last_name                                              AS student_last_name,
        CONCAT(s.first_name, ' ', COALESCE(s.last_name, ''))    AS student_name,
        u.email                                                  AS student_email,
        c.course_id                                              AS student_course_id,
        c.course_name                                            AS student_course_name,
        c.course_code                                            AS student_course_code,
        e.assignment_id,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        sub.semester                                             AS subject_semester,
        sub.credits                                              AS subject_credits,
        f.faculty_id,
        CONCAT(f.first_name, ' ', COALESCE(f.last_name, ''))    AS faculty_name,
        f.employee_id,
        fs.academic_year,
        fs.section,
        DATE_FORMAT(e.enrolled_on, '%Y-%m-%d')                  AS enrolled_on,
        e.status
    FROM enrollments e
    JOIN students s         ON e.student_id    = s.student_id
    JOIN users u            ON s.user_id       = u.user_id
    JOIN courses c          ON s.course_id     = c.course_id
    JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
    JOIN subjects sub       ON fs.subject_id   = sub.subject_id
    JOIN faculty f          ON fs.faculty_id   = f.faculty_id
`;

/**
 * Fetch all enrollments with optional filters
 * @param {Object} filters - Optional query filters (student_id, assignment_id, status)
 * @returns {Promise<Array<Object>>}
 */
const getAllEnrollments = async (filters = {}) => {
    const conditions = [];
    const params = [];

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
        conditions.push("e.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const sql = `${buildEnrollmentSelectSQL()} ${whereClause} ORDER BY e.enrollment_id ASC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Fetch a single enrollment by enrollment_id with enriched joined info
 * @param {number|string} enrollmentId
 * @returns {Promise<Object|null>}
 */
const getEnrollmentById = async (enrollmentId) => {
    const sql = `${buildEnrollmentSelectSQL()} WHERE e.enrollment_id = ?`;
    const [rows] = await db.query(sql, [enrollmentId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new enrollment record
 * @param {Object} enrollmentData
 * @returns {Promise<Object>} Enriched created enrollment record
 */
const createEnrollment = async ({
    student_id,
    assignment_id,
    enrolled_on,
    status = "ACTIVE"
}) => {
    const numericStudentId = parseInt(student_id, 10);
    const numericAssignmentId = parseInt(assignment_id, 10);
    const normalizedEnrolledOn = String(enrolled_on).trim();
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify referenced student exists
    const student = await checkStudentExists(numericStudentId);
    if (!student) {
        const error = new Error("Referenced student does not exist");
        error.statusCode = 404;
        throw error;
    }

    // 2. Verify referenced assignment exists
    const assignment = await checkAssignmentExists(numericAssignmentId);
    if (!assignment) {
        const error = new Error("Referenced faculty subject assignment does not exist");
        error.statusCode = 404;
        throw error;
    }

    // 3. Verify unique (student_id, assignment_id) combination
    const existing = await getEnrollmentByTuple(numericStudentId, numericAssignmentId);
    if (existing) {
        const error = new Error("Student is already enrolled in this faculty subject assignment");
        error.statusCode = 409;
        throw error;
    }

    // 4. Insert using parameterized query
    const [result] = await db.query(
        `INSERT INTO enrollments (
            student_id,
            assignment_id,
            enrolled_on,
            status
        ) VALUES (?, ?, ?, ?)`,
        [numericStudentId, numericAssignmentId, normalizedEnrolledOn, normalizedStatus]
    );

    return getEnrollmentById(result.insertId);
};

/**
 * Update an existing enrollment record
 * @param {number|string} enrollmentId
 * @param {Object} updateData
 * @returns {Promise<Object>} Enriched updated enrollment record
 */
const updateEnrollment = async (enrollmentId, updateData) => {
    const existingEnrollment = await getEnrollmentById(enrollmentId);
    if (!existingEnrollment) {
        const error = new Error("Enrollment not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    let targetStudentId = existingEnrollment.student_id;
    let targetAssignmentId = existingEnrollment.assignment_id;

    // 1. student_id validation
    if (updateData.student_id !== undefined) {
        const numericStudentId = parseInt(updateData.student_id, 10);
        const student = await checkStudentExists(numericStudentId);
        if (!student) {
            const error = new Error("Referenced student does not exist");
            error.statusCode = 404;
            throw error;
        }
        targetStudentId = numericStudentId;
        if (targetStudentId !== existingEnrollment.student_id) {
            updates.push("student_id = ?");
            values.push(targetStudentId);
        }
    }

    // 2. assignment_id validation
    if (updateData.assignment_id !== undefined) {
        const numericAssignmentId = parseInt(updateData.assignment_id, 10);
        const assignment = await checkAssignmentExists(numericAssignmentId);
        if (!assignment) {
            const error = new Error("Referenced faculty subject assignment does not exist");
            error.statusCode = 404;
            throw error;
        }
        targetAssignmentId = numericAssignmentId;
        if (targetAssignmentId !== existingEnrollment.assignment_id) {
            updates.push("assignment_id = ?");
            values.push(targetAssignmentId);
        }
    }

    // 3. enrolled_on validation
    if (updateData.enrolled_on !== undefined) {
        const normalizedEnrolledOn = String(updateData.enrolled_on).trim();
        if (normalizedEnrolledOn !== existingEnrollment.enrolled_on) {
            updates.push("enrolled_on = ?");
            values.push(normalizedEnrolledOn);
        }
    }

    // 4. status validation
    if (updateData.status !== undefined) {
        const normalizedStatus = String(updateData.status).trim().toUpperCase();
        if (normalizedStatus !== existingEnrollment.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // 5. Check unique constraint collision if compound key changed
    const compoundChanged =
        targetStudentId !== existingEnrollment.student_id ||
        targetAssignmentId !== existingEnrollment.assignment_id;

    if (compoundChanged) {
        const duplicate = await getEnrollmentByTuple(targetStudentId, targetAssignmentId);
        if (duplicate && duplicate.enrollment_id !== Number(enrollmentId)) {
            const error = new Error("Student is already enrolled in this faculty subject assignment");
            error.statusCode = 409;
            throw error;
        }
    }

    // If nothing changed, return existing enrollment
    if (updates.length === 0) {
        return existingEnrollment;
    }

    values.push(enrollmentId);
    const sql = `UPDATE enrollments SET ${updates.join(", ")} WHERE enrollment_id = ?`;
    await db.query(sql, values);

    return getEnrollmentById(enrollmentId);
};

/**
 * Update enrollment status (ACTIVE / INACTIVE)
 * @param {number|string} enrollmentId
 * @param {string} status
 * @returns {Promise<Object>} Enriched updated enrollment record
 */
const updateEnrollmentStatus = async (enrollmentId, status) => {
    const existingEnrollment = await getEnrollmentById(enrollmentId);
    if (!existingEnrollment) {
        const error = new Error("Enrollment not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = String(status).trim().toUpperCase();
    await db.query(
        "UPDATE enrollments SET status = ? WHERE enrollment_id = ?",
        [normalizedStatus, enrollmentId]
    );

    return getEnrollmentById(enrollmentId);
};

module.exports = {
    VALID_STATUSES,
    checkStudentExists,
    checkAssignmentExists,
    getEnrollmentByTuple,
    getAllEnrollments,
    getEnrollmentById,
    createEnrollment,
    updateEnrollment,
    updateEnrollmentStatus
};
