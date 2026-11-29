const db = require("../config/database");

/**
 * Valid subject status values
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Check if a course exists by course_id
 * @param {number|string} courseId
 * @returns {Promise<Object|null>}
 */
const checkCourseExists = async (courseId) => {
    const [rows] = await db.query(
        "SELECT course_id, department_id, course_name, course_code, status FROM courses WHERE course_id = ?",
        [courseId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a subject exists by subject_code
 * @param {string} subjectCode
 * @returns {Promise<Object|null>}
 */
const getSubjectByCode = async (subjectCode) => {
    const [rows] = await db.query(
        "SELECT subject_id, course_id, subject_code, subject_name, semester, credits, status FROM subjects WHERE subject_code = ?",
        [subjectCode.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all subjects with joined course info
 * @returns {Promise<Array<Object>>}
 */
const getAllSubjects = async () => {
    const [rows] = await db.query(
        `SELECT 
            s.subject_id,
            s.course_id,
            c.course_name,
            c.course_code,
            s.subject_code,
            s.subject_name,
            s.semester,
            s.credits,
            s.status
        FROM subjects s
        LEFT JOIN courses c ON s.course_id = c.course_id
        ORDER BY s.subject_id ASC`
    );
    return rows;
};

/**
 * Fetch a single subject by subject_id with joined course info
 * @param {number|string} subjectId
 * @returns {Promise<Object|null>}
 */
const getSubjectById = async (subjectId) => {
    const [rows] = await db.query(
        `SELECT 
            s.subject_id,
            s.course_id,
            c.course_name,
            c.course_code,
            s.subject_code,
            s.subject_name,
            s.semester,
            s.credits,
            s.status
        FROM subjects s
        LEFT JOIN courses c ON s.course_id = c.course_id
        WHERE s.subject_id = ?`,
        [subjectId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new subject record
 * @param {Object} subjectData
 * @returns {Promise<Object>} Safe created subject record
 */
const createSubject = async ({
    course_id,
    subject_code,
    subject_name,
    semester,
    credits,
    status = "ACTIVE"
}) => {
    const numericCourseId = parseInt(course_id, 10);
    const normalizedSubjectCode = subject_code.trim();
    const normalizedSubjectName = subject_name.trim();
    const numericSemester = parseInt(semester, 10);
    const numericCredits = parseInt(credits, 10);
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify referenced course exists
    const course = await checkCourseExists(numericCourseId);
    if (!course) {
        const error = new Error("Referenced course does not exist");
        error.statusCode = 400;
        throw error;
    }

    // 2. Verify subject_code uniqueness
    const existingWithCode = await getSubjectByCode(normalizedSubjectCode);
    if (existingWithCode) {
        const error = new Error("Subject code already in use");
        error.statusCode = 409;
        throw error;
    }

    // 3. Insert subject record using parameterized query
    const [result] = await db.query(
        `INSERT INTO subjects (
            course_id,
            subject_code,
            subject_name,
            semester,
            credits,
            status
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        [
            numericCourseId,
            normalizedSubjectCode,
            normalizedSubjectName,
            numericSemester,
            numericCredits,
            normalizedStatus
        ]
    );

    return getSubjectById(result.insertId);
};

/**
 * Update an existing subject record
 * @param {number|string} subjectId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated subject record
 */
const updateSubject = async (subjectId, updateData) => {
    const existingSubject = await getSubjectById(subjectId);
    if (!existingSubject) {
        const error = new Error("Subject not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    // 1. course_id update validation
    if (updateData.course_id !== undefined) {
        const numericCourseId = parseInt(updateData.course_id, 10);
        if (numericCourseId !== existingSubject.course_id) {
            const course = await checkCourseExists(numericCourseId);
            if (!course) {
                const error = new Error("Referenced course does not exist");
                error.statusCode = 400;
                throw error;
            }

            updates.push("course_id = ?");
            values.push(numericCourseId);
        }
    }

    // 2. subject_code update validation
    if (updateData.subject_code !== undefined) {
        const normalizedCode = updateData.subject_code.trim();
        if (normalizedCode !== existingSubject.subject_code) {
            const existingWithCode = await getSubjectByCode(normalizedCode);
            if (existingWithCode && existingWithCode.subject_id !== Number(subjectId)) {
                const error = new Error("Subject code already in use");
                error.statusCode = 409;
                throw error;
            }

            updates.push("subject_code = ?");
            values.push(normalizedCode);
        }
    }

    // 3. subject_name
    if (updateData.subject_name !== undefined) {
        const normalizedName = updateData.subject_name.trim();
        if (normalizedName !== existingSubject.subject_name) {
            updates.push("subject_name = ?");
            values.push(normalizedName);
        }
    }

    // 4. semester
    if (updateData.semester !== undefined) {
        const numericSemester = parseInt(updateData.semester, 10);
        if (numericSemester !== existingSubject.semester) {
            updates.push("semester = ?");
            values.push(numericSemester);
        }
    }

    // 5. credits
    if (updateData.credits !== undefined) {
        const numericCredits = parseInt(updateData.credits, 10);
        if (numericCredits !== existingSubject.credits) {
            updates.push("credits = ?");
            values.push(numericCredits);
        }
    }

    // 6. status
    if (updateData.status !== undefined) {
        const normalizedStatus = updateData.status.trim().toUpperCase();
        if (normalizedStatus !== existingSubject.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // If nothing changed, return existing subject
    if (updates.length === 0) {
        return existingSubject;
    }

    values.push(subjectId);
    const sql = `UPDATE subjects SET ${updates.join(", ")} WHERE subject_id = ?`;
    await db.query(sql, values);

    return getSubjectById(subjectId);
};

/**
 * Update subject status (ACTIVE / INACTIVE)
 * @param {number|string} subjectId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated subject record
 */
const updateSubjectStatus = async (subjectId, status) => {
    const existingSubject = await getSubjectById(subjectId);
    if (!existingSubject) {
        const error = new Error("Subject not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = status.trim().toUpperCase();
    await db.query(
        "UPDATE subjects SET status = ? WHERE subject_id = ?",
        [normalizedStatus, subjectId]
    );

    return getSubjectById(subjectId);
};

module.exports = {
    VALID_STATUSES,
    checkCourseExists,
    getSubjectByCode,
    getAllSubjects,
    getSubjectById,
    createSubject,
    updateSubject,
    updateSubjectStatus
};
