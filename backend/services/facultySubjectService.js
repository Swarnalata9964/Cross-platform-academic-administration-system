const db = require("../config/database");

/**
 * Valid assignment status values
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Check if a faculty record exists by faculty_id
 * @param {number|string} facultyId
 * @returns {Promise<Object|null>}
 */
const checkFacultyExists = async (facultyId) => {
    const [rows] = await db.query(
        "SELECT faculty_id, user_id, employee_id, first_name, last_name, department_id, designation, status FROM faculty WHERE faculty_id = ?",
        [facultyId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a subject exists by subject_id
 * @param {number|string} subjectId
 * @returns {Promise<Object|null>}
 */
const checkSubjectExists = async (subjectId) => {
    const [rows] = await db.query(
        "SELECT subject_id, course_id, subject_code, subject_name, semester, credits, status FROM subjects WHERE subject_id = ?",
        [subjectId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check for duplicate assignment combination
 * @param {number|string} facultyId
 * @param {number|string} subjectId
 * @param {string} academicYear
 * @param {string} section
 * @returns {Promise<Object|null>}
 */
const getAssignmentByTuple = async (facultyId, subjectId, academicYear, section) => {
    const [rows] = await db.query(
        `SELECT assignment_id, faculty_id, subject_id, academic_year, section, status 
         FROM faculty_subjects 
         WHERE faculty_id = ? 
           AND subject_id = ? 
           AND LOWER(academic_year) = LOWER(?) 
           AND LOWER(section) = LOWER(?)`,
        [facultyId, subjectId, academicYear.trim(), section.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all faculty subject assignments with optional filters and safe joined academic info
 * @param {Object} filters - Optional query filters (faculty_id, subject_id, academic_year, section, status)
 * @returns {Promise<Array<Object>>}
 */
const getAllFacultySubjects = async (filters = {}) => {
    const conditions = [];
    const params = [];

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("fs.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.subject_id !== undefined && filters.subject_id !== null && filters.subject_id !== "") {
        conditions.push("fs.subject_id = ?");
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

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("fs.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const sql = `
        SELECT 
            fs.assignment_id,
            fs.faculty_id,
            f.employee_id,
            f.first_name AS faculty_first_name,
            f.last_name AS faculty_last_name,
            CONCAT(f.first_name, ' ', COALESCE(f.last_name, '')) AS faculty_name,
            f.designation AS faculty_designation,
            u.email AS faculty_email,
            d.department_id,
            d.department_name,
            d.department_code,
            fs.subject_id,
            s.subject_code,
            s.subject_name,
            s.semester AS subject_semester,
            s.credits AS subject_credits,
            c.course_id,
            c.course_name,
            c.course_code,
            fs.academic_year,
            fs.section,
            fs.status
        FROM faculty_subjects fs
        LEFT JOIN faculty f ON fs.faculty_id = f.faculty_id
        LEFT JOIN users u ON f.user_id = u.user_id
        LEFT JOIN departments d ON f.department_id = d.department_id
        LEFT JOIN subjects s ON fs.subject_id = s.subject_id
        LEFT JOIN courses c ON s.course_id = c.course_id
        ${whereClause}
        ORDER BY fs.assignment_id ASC
    `;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Fetch a single faculty subject assignment by assignment_id with safe joined academic info
 * @param {number|string} assignmentId
 * @returns {Promise<Object|null>}
 */
const getFacultySubjectById = async (assignmentId) => {
    const sql = `
        SELECT 
            fs.assignment_id,
            fs.faculty_id,
            f.employee_id,
            f.first_name AS faculty_first_name,
            f.last_name AS faculty_last_name,
            CONCAT(f.first_name, ' ', COALESCE(f.last_name, '')) AS faculty_name,
            f.designation AS faculty_designation,
            u.email AS faculty_email,
            d.department_id,
            d.department_name,
            d.department_code,
            fs.subject_id,
            s.subject_code,
            s.subject_name,
            s.semester AS subject_semester,
            s.credits AS subject_credits,
            c.course_id,
            c.course_name,
            c.course_code,
            fs.academic_year,
            fs.section,
            fs.status
        FROM faculty_subjects fs
        LEFT JOIN faculty f ON fs.faculty_id = f.faculty_id
        LEFT JOIN users u ON f.user_id = u.user_id
        LEFT JOIN departments d ON f.department_id = d.department_id
        LEFT JOIN subjects s ON fs.subject_id = s.subject_id
        LEFT JOIN courses c ON s.course_id = c.course_id
        WHERE fs.assignment_id = ?
    `;

    const [rows] = await db.query(sql, [assignmentId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new faculty subject assignment record
 * @param {Object} assignmentData
 * @returns {Promise<Object>} Safe created assignment record
 */
const createFacultySubject = async ({
    faculty_id,
    subject_id,
    academic_year,
    section,
    status = "ACTIVE"
}) => {
    const numericFacultyId = parseInt(faculty_id, 10);
    const numericSubjectId = parseInt(subject_id, 10);
    const normalizedAcademicYear = String(academic_year).trim();
    const normalizedSection = String(section).trim();
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify referenced faculty exists
    const faculty = await checkFacultyExists(numericFacultyId);
    if (!faculty) {
        const error = new Error("Referenced faculty does not exist");
        error.statusCode = 404;
        throw error;
    }

    // 2. Verify referenced subject exists
    const subject = await checkSubjectExists(numericSubjectId);
    if (!subject) {
        const error = new Error("Referenced subject does not exist");
        error.statusCode = 404;
        throw error;
    }

    // 3. Verify unique combination constraint
    const existing = await getAssignmentByTuple(
        numericFacultyId,
        numericSubjectId,
        normalizedAcademicYear,
        normalizedSection
    );
    if (existing) {
        const error = new Error(
            "Faculty subject assignment already exists for this faculty, subject, academic year, and section"
        );
        error.statusCode = 409;
        throw error;
    }

    // 4. Insert assignment record using parameterized query
    const [result] = await db.query(
        `INSERT INTO faculty_subjects (
            faculty_id,
            subject_id,
            academic_year,
            section,
            status
        ) VALUES (?, ?, ?, ?, ?)`,
        [
            numericFacultyId,
            numericSubjectId,
            normalizedAcademicYear,
            normalizedSection,
            normalizedStatus
        ]
    );

    return getFacultySubjectById(result.insertId);
};

/**
 * Update an existing faculty subject assignment record
 * @param {number|string} assignmentId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated assignment record
 */
const updateFacultySubject = async (assignmentId, updateData) => {
    const existingAssignment = await getFacultySubjectById(assignmentId);
    if (!existingAssignment) {
        const error = new Error("Faculty subject assignment not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    let targetFacultyId = existingAssignment.faculty_id;
    let targetSubjectId = existingAssignment.subject_id;
    let targetAcademicYear = existingAssignment.academic_year;
    let targetSection = existingAssignment.section;

    // 1. Faculty ID validation
    if (updateData.faculty_id !== undefined) {
        const numericFacultyId = parseInt(updateData.faculty_id, 10);
        const faculty = await checkFacultyExists(numericFacultyId);
        if (!faculty) {
            const error = new Error("Referenced faculty does not exist");
            error.statusCode = 404;
            throw error;
        }
        targetFacultyId = numericFacultyId;
        if (targetFacultyId !== existingAssignment.faculty_id) {
            updates.push("faculty_id = ?");
            values.push(targetFacultyId);
        }
    }

    // 2. Subject ID validation
    if (updateData.subject_id !== undefined) {
        const numericSubjectId = parseInt(updateData.subject_id, 10);
        const subject = await checkSubjectExists(numericSubjectId);
        if (!subject) {
            const error = new Error("Referenced subject does not exist");
            error.statusCode = 404;
            throw error;
        }
        targetSubjectId = numericSubjectId;
        if (targetSubjectId !== existingAssignment.subject_id) {
            updates.push("subject_id = ?");
            values.push(targetSubjectId);
        }
    }

    // 3. Academic Year validation
    if (updateData.academic_year !== undefined) {
        targetAcademicYear = String(updateData.academic_year).trim();
        if (targetAcademicYear !== existingAssignment.academic_year) {
            updates.push("academic_year = ?");
            values.push(targetAcademicYear);
        }
    }

    // 4. Section validation
    if (updateData.section !== undefined) {
        targetSection = String(updateData.section).trim();
        if (targetSection !== existingAssignment.section) {
            updates.push("section = ?");
            values.push(targetSection);
        }
    }

    // 5. Status validation
    if (updateData.status !== undefined) {
        const normalizedStatus = String(updateData.status).trim().toUpperCase();
        if (normalizedStatus !== existingAssignment.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // Check unique constraint collision if any part of the compound key changed
    const compoundChanged =
        targetFacultyId !== existingAssignment.faculty_id ||
        targetSubjectId !== existingAssignment.subject_id ||
        targetAcademicYear.toLowerCase() !== existingAssignment.academic_year.toLowerCase() ||
        targetSection.toLowerCase() !== existingAssignment.section.toLowerCase();

    if (compoundChanged) {
        const duplicate = await getAssignmentByTuple(
            targetFacultyId,
            targetSubjectId,
            targetAcademicYear,
            targetSection
        );
        if (duplicate && duplicate.assignment_id !== Number(assignmentId)) {
            const error = new Error(
                "Faculty subject assignment already exists for this faculty, subject, academic year, and section"
            );
            error.statusCode = 409;
            throw error;
        }
    }

    // If nothing changed, return existing assignment
    if (updates.length === 0) {
        return existingAssignment;
    }

    values.push(assignmentId);
    const sql = `UPDATE faculty_subjects SET ${updates.join(", ")} WHERE assignment_id = ?`;
    await db.query(sql, values);

    return getFacultySubjectById(assignmentId);
};

/**
 * Update faculty subject assignment status (ACTIVE / INACTIVE)
 * @param {number|string} assignmentId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated assignment record
 */
const updateFacultySubjectStatus = async (assignmentId, status) => {
    const existingAssignment = await getFacultySubjectById(assignmentId);
    if (!existingAssignment) {
        const error = new Error("Faculty subject assignment not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = String(status).trim().toUpperCase();
    await db.query(
        "UPDATE faculty_subjects SET status = ? WHERE assignment_id = ?",
        [normalizedStatus, assignmentId]
    );

    return getFacultySubjectById(assignmentId);
};

module.exports = {
    VALID_STATUSES,
    checkFacultyExists,
    checkSubjectExists,
    getAssignmentByTuple,
    getAllFacultySubjects,
    getFacultySubjectById,
    createFacultySubject,
    updateFacultySubject,
    updateFacultySubjectStatus
};
