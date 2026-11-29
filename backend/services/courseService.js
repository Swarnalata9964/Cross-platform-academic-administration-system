const db = require("../config/database");

/**
 * Valid course status values
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Check if a department exists by department_id
 * @param {number|string} departmentId
 * @returns {Promise<Object|null>}
 */
const checkDepartmentExists = async (departmentId) => {
    const [rows] = await db.query(
        "SELECT department_id, department_name, department_code, status FROM departments WHERE department_id = ?",
        [departmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a course exists by course_code
 * @param {string} courseCode
 * @returns {Promise<Object|null>}
 */
const getCourseByCode = async (courseCode) => {
    const [rows] = await db.query(
        "SELECT course_id, department_id, course_name, course_code, duration_years, status, created_at FROM courses WHERE course_code = ?",
        [courseCode.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all courses with joined department info
 * @returns {Promise<Array<Object>>}
 */
const getAllCourses = async () => {
    const [rows] = await db.query(
        `SELECT 
            c.course_id,
            c.department_id,
            d.department_name,
            d.department_code,
            c.course_name,
            c.course_code,
            c.duration_years,
            c.status,
            c.created_at
        FROM courses c
        LEFT JOIN departments d ON c.department_id = d.department_id
        ORDER BY c.course_id ASC`
    );
    return rows;
};

/**
 * Fetch a single course by course_id with joined department info
 * @param {number|string} courseId
 * @returns {Promise<Object|null>}
 */
const getCourseById = async (courseId) => {
    const [rows] = await db.query(
        `SELECT 
            c.course_id,
            c.department_id,
            d.department_name,
            d.department_code,
            c.course_name,
            c.course_code,
            c.duration_years,
            c.status,
            c.created_at
        FROM courses c
        LEFT JOIN departments d ON c.department_id = d.department_id
        WHERE c.course_id = ?`,
        [courseId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new course record
 * @param {Object} courseData
 * @returns {Promise<Object>} Safe created course record
 */
const createCourse = async ({
    department_id,
    course_name,
    course_code,
    duration_years,
    status = "ACTIVE"
}) => {
    const numericDepartmentId = parseInt(department_id, 10);
    const normalizedCourseName = course_name.trim();
    const normalizedCourseCode = course_code.trim();
    const numericDuration = parseInt(duration_years, 10);
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify referenced department exists
    const department = await checkDepartmentExists(numericDepartmentId);
    if (!department) {
        const error = new Error("Referenced department does not exist");
        error.statusCode = 400;
        throw error;
    }

    // 2. Verify course_code uniqueness
    const existingWithCode = await getCourseByCode(normalizedCourseCode);
    if (existingWithCode) {
        const error = new Error("Course code already in use");
        error.statusCode = 409;
        throw error;
    }

    // 3. Insert course record using parameterized query
    const [result] = await db.query(
        `INSERT INTO courses (
            department_id,
            course_name,
            course_code,
            duration_years,
            status,
            created_at
        ) VALUES (?, ?, ?, ?, ?, NOW())`,
        [
            numericDepartmentId,
            normalizedCourseName,
            normalizedCourseCode,
            numericDuration,
            normalizedStatus
        ]
    );

    return getCourseById(result.insertId);
};

/**
 * Update an existing course record
 * @param {number|string} courseId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated course record
 */
const updateCourse = async (courseId, updateData) => {
    const existingCourse = await getCourseById(courseId);
    if (!existingCourse) {
        const error = new Error("Course not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    // 1. department_id update validation
    if (updateData.department_id !== undefined) {
        const numericDepartmentId = parseInt(updateData.department_id, 10);
        if (numericDepartmentId !== existingCourse.department_id) {
            const department = await checkDepartmentExists(numericDepartmentId);
            if (!department) {
                const error = new Error("Referenced department does not exist");
                error.statusCode = 400;
                throw error;
            }

            updates.push("department_id = ?");
            values.push(numericDepartmentId);
        }
    }

    // 2. course_code update validation
    if (updateData.course_code !== undefined) {
        const normalizedCode = updateData.course_code.trim();
        if (normalizedCode !== existingCourse.course_code) {
            const existingWithCode = await getCourseByCode(normalizedCode);
            if (existingWithCode && existingWithCode.course_id !== Number(courseId)) {
                const error = new Error("Course code already in use");
                error.statusCode = 409;
                throw error;
            }

            updates.push("course_code = ?");
            values.push(normalizedCode);
        }
    }

    // 3. course_name
    if (updateData.course_name !== undefined) {
        const normalizedName = updateData.course_name.trim();
        if (normalizedName !== existingCourse.course_name) {
            updates.push("course_name = ?");
            values.push(normalizedName);
        }
    }

    // 4. duration_years
    if (updateData.duration_years !== undefined) {
        const numericDuration = parseInt(updateData.duration_years, 10);
        if (numericDuration !== existingCourse.duration_years) {
            updates.push("duration_years = ?");
            values.push(numericDuration);
        }
    }

    // 5. status
    if (updateData.status !== undefined) {
        const normalizedStatus = updateData.status.trim().toUpperCase();
        if (normalizedStatus !== existingCourse.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // If nothing changed, return existing course
    if (updates.length === 0) {
        return existingCourse;
    }

    values.push(courseId);
    const sql = `UPDATE courses SET ${updates.join(", ")} WHERE course_id = ?`;
    await db.query(sql, values);

    return getCourseById(courseId);
};

/**
 * Update course status (ACTIVE / INACTIVE)
 * @param {number|string} courseId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated course record
 */
const updateCourseStatus = async (courseId, status) => {
    const existingCourse = await getCourseById(courseId);
    if (!existingCourse) {
        const error = new Error("Course not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = status.trim().toUpperCase();
    await db.query(
        "UPDATE courses SET status = ? WHERE course_id = ?",
        [normalizedStatus, courseId]
    );

    return getCourseById(courseId);
};

module.exports = {
    VALID_STATUSES,
    checkDepartmentExists,
    getCourseByCode,
    getAllCourses,
    getCourseById,
    createCourse,
    updateCourse,
    updateCourseStatus
};
