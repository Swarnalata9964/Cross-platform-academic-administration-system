const db = require("../config/database");

/**
 * Valid student status values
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
 * Check if a course exists by course_id
 * @param {number|string} courseId
 * @returns {Promise<Object|null>}
 */
const checkCourseExists = async (courseId) => {
    const [rows] = await db.query(
        "SELECT course_id, course_name, course_code, status FROM courses WHERE course_id = ?",
        [courseId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a student exists by user_id
 * @param {number|string} userId
 * @returns {Promise<Object|null>}
 */
const getStudentByUserId = async (userId) => {
    const [rows] = await db.query(
        "SELECT student_id, user_id, usn, first_name, last_name, course_id, current_semester, status FROM students WHERE user_id = ?",
        [userId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a student exists by USN
 * @param {string} usn
 * @returns {Promise<Object|null>}
 */
const getStudentByUsn = async (usn) => {
    const [rows] = await db.query(
        "SELECT student_id, user_id, usn, first_name, last_name, course_id, current_semester, status FROM students WHERE usn = ?",
        [usn.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all students with joined user and course info (excluding sensitive credentials)
 * @returns {Promise<Array<Object>>}
 */
const getAllStudents = async () => {
    const [rows] = await db.query(
        `SELECT 
            s.student_id,
            s.user_id,
            u.email,
            s.usn,
            s.first_name,
            s.last_name,
            DATE_FORMAT(s.date_of_birth, '%Y-%m-%d') AS date_of_birth,
            s.gender,
            s.phone,
            s.address,
            s.course_id,
            c.course_name,
            c.course_code,
            s.current_semester,
            DATE_FORMAT(s.admission_date, '%Y-%m-%d') AS admission_date,
            s.status,
            s.created_at
        FROM students s
        LEFT JOIN users u ON s.user_id = u.user_id
        LEFT JOIN courses c ON s.course_id = c.course_id
        ORDER BY s.student_id ASC`
    );
    return rows;
};

/**
 * Fetch a single student by student_id with safe joined info
 * @param {number|string} studentId
 * @returns {Promise<Object|null>}
 */
const getStudentById = async (studentId) => {
    const [rows] = await db.query(
        `SELECT 
            s.student_id,
            s.user_id,
            u.email,
            s.usn,
            s.first_name,
            s.last_name,
            DATE_FORMAT(s.date_of_birth, '%Y-%m-%d') AS date_of_birth,
            s.gender,
            s.phone,
            s.address,
            s.course_id,
            c.course_name,
            c.course_code,
            s.current_semester,
            DATE_FORMAT(s.admission_date, '%Y-%m-%d') AS admission_date,
            s.status,
            s.created_at
        FROM students s
        LEFT JOIN users u ON s.user_id = u.user_id
        LEFT JOIN courses c ON s.course_id = c.course_id
        WHERE s.student_id = ?`,
        [studentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new student record
 * @param {Object} studentData
 * @returns {Promise<Object>} Safe created student record
 */
const createStudent = async ({
    user_id,
    usn,
    first_name,
    last_name = null,
    date_of_birth = null,
    gender = null,
    phone = null,
    address = null,
    course_id,
    current_semester,
    admission_date = null,
    status = "ACTIVE"
}) => {
    const numericUserId = parseInt(user_id, 10);
    const numericCourseId = parseInt(course_id, 10);
    const numericSemester = parseInt(current_semester, 10);
    const normalizedUsn = usn.trim();
    const normalizedFirstName = first_name.trim();
    const normalizedLastName = last_name && typeof last_name === "string" ? last_name.trim() : null;
    const normalizedGender = gender && typeof gender === "string" ? gender.trim() : null;
    const normalizedPhone = phone && typeof phone === "string" ? phone.trim() : null;
    const normalizedAddress = address && typeof address === "string" ? address.trim() : null;
    const normalizedDob = date_of_birth && typeof date_of_birth === "string" ? date_of_birth.trim() : null;
    const normalizedAdmissionDate = admission_date && typeof admission_date === "string" ? admission_date.trim() : null;
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify referenced user exists
    const user = await checkUserExists(numericUserId);
    if (!user) {
        const error = new Error("Referenced user does not exist");
        error.statusCode = 400;
        throw error;
    }

    // 2. Verify referenced course exists
    const course = await checkCourseExists(numericCourseId);
    if (!course) {
        const error = new Error("Referenced course does not exist");
        error.statusCode = 400;
        throw error;
    }

    // 3. Verify user_id uniqueness for students
    const existingWithUser = await getStudentByUserId(numericUserId);
    if (existingWithUser) {
        const error = new Error("User ID is already associated with an existing student");
        error.statusCode = 409;
        throw error;
    }

    // 4. Verify USN uniqueness
    const existingWithUsn = await getStudentByUsn(normalizedUsn);
    if (existingWithUsn) {
        const error = new Error("USN already in use");
        error.statusCode = 409;
        throw error;
    }

    // 5. Insert student record using parameterized query
    const [result] = await db.query(
        `INSERT INTO students (
            user_id,
            usn,
            first_name,
            last_name,
            date_of_birth,
            gender,
            phone,
            address,
            course_id,
            current_semester,
            admission_date,
            status,
            created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
            numericUserId,
            normalizedUsn,
            normalizedFirstName,
            normalizedLastName,
            normalizedDob,
            normalizedGender,
            normalizedPhone,
            normalizedAddress,
            numericCourseId,
            numericSemester,
            normalizedAdmissionDate,
            normalizedStatus
        ]
    );

    return getStudentById(result.insertId);
};

/**
 * Update an existing student record
 * @param {number|string} studentId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated student record
 */
const updateStudent = async (studentId, updateData) => {
    const existingStudent = await getStudentById(studentId);
    if (!existingStudent) {
        const error = new Error("Student not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    // 1. user_id update validation
    if (updateData.user_id !== undefined) {
        const numericUserId = parseInt(updateData.user_id, 10);
        if (numericUserId !== existingStudent.user_id) {
            const user = await checkUserExists(numericUserId);
            if (!user) {
                const error = new Error("Referenced user does not exist");
                error.statusCode = 400;
                throw error;
            }

            const existingWithUser = await getStudentByUserId(numericUserId);
            if (existingWithUser && existingWithUser.student_id !== Number(studentId)) {
                const error = new Error("User ID is already associated with another student");
                error.statusCode = 409;
                throw error;
            }

            updates.push("user_id = ?");
            values.push(numericUserId);
        }
    }

    // 2. usn update validation
    if (updateData.usn !== undefined) {
        const normalizedUsn = updateData.usn.trim();
        if (normalizedUsn !== existingStudent.usn) {
            const existingWithUsn = await getStudentByUsn(normalizedUsn);
            if (existingWithUsn && existingWithUsn.student_id !== Number(studentId)) {
                const error = new Error("USN already in use");
                error.statusCode = 409;
                throw error;
            }

            updates.push("usn = ?");
            values.push(normalizedUsn);
        }
    }

    // 3. course_id update validation
    if (updateData.course_id !== undefined) {
        const numericCourseId = parseInt(updateData.course_id, 10);
        if (numericCourseId !== existingStudent.course_id) {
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

    // 4. current_semester
    if (updateData.current_semester !== undefined) {
        const numericSemester = parseInt(updateData.current_semester, 10);
        if (numericSemester !== existingStudent.current_semester) {
            updates.push("current_semester = ?");
            values.push(numericSemester);
        }
    }

    // 5. first_name
    if (updateData.first_name !== undefined) {
        const normalizedFirstName = updateData.first_name.trim();
        if (normalizedFirstName !== existingStudent.first_name) {
            updates.push("first_name = ?");
            values.push(normalizedFirstName);
        }
    }

    // 6. last_name
    if (updateData.last_name !== undefined) {
        const normalizedLastName = updateData.last_name ? updateData.last_name.trim() : null;
        if (normalizedLastName !== existingStudent.last_name) {
            updates.push("last_name = ?");
            values.push(normalizedLastName);
        }
    }

    // 7. date_of_birth
    if (updateData.date_of_birth !== undefined) {
        const normalizedDob = updateData.date_of_birth ? updateData.date_of_birth.trim() : null;
        if (normalizedDob !== existingStudent.date_of_birth) {
            updates.push("date_of_birth = ?");
            values.push(normalizedDob);
        }
    }

    // 8. gender
    if (updateData.gender !== undefined) {
        const normalizedGender = updateData.gender ? updateData.gender.trim() : null;
        if (normalizedGender !== existingStudent.gender) {
            updates.push("gender = ?");
            values.push(normalizedGender);
        }
    }

    // 9. phone
    if (updateData.phone !== undefined) {
        const normalizedPhone = updateData.phone ? updateData.phone.trim() : null;
        if (normalizedPhone !== existingStudent.phone) {
            updates.push("phone = ?");
            values.push(normalizedPhone);
        }
    }

    // 10. address
    if (updateData.address !== undefined) {
        const normalizedAddress = updateData.address ? updateData.address.trim() : null;
        if (normalizedAddress !== existingStudent.address) {
            updates.push("address = ?");
            values.push(normalizedAddress);
        }
    }

    // 11. admission_date
    if (updateData.admission_date !== undefined) {
        const normalizedAdmissionDate = updateData.admission_date ? updateData.admission_date.trim() : null;
        if (normalizedAdmissionDate !== existingStudent.admission_date) {
            updates.push("admission_date = ?");
            values.push(normalizedAdmissionDate);
        }
    }

    // 12. status
    if (updateData.status !== undefined) {
        const normalizedStatus = updateData.status.trim().toUpperCase();
        if (normalizedStatus !== existingStudent.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // If nothing changed, return existing student
    if (updates.length === 0) {
        return existingStudent;
    }

    values.push(studentId);
    const sql = `UPDATE students SET ${updates.join(", ")} WHERE student_id = ?`;
    await db.query(sql, values);

    return getStudentById(studentId);
};

/**
 * Update student status (ACTIVE / INACTIVE)
 * @param {number|string} studentId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated student record
 */
const updateStudentStatus = async (studentId, status) => {
    const existingStudent = await getStudentById(studentId);
    if (!existingStudent) {
        const error = new Error("Student not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = status.trim().toUpperCase();
    await db.query(
        "UPDATE students SET status = ? WHERE student_id = ?",
        [normalizedStatus, studentId]
    );

    return getStudentById(studentId);
};

module.exports = {
    VALID_STATUSES,
    checkUserExists,
    checkCourseExists,
    getStudentByUserId,
    getStudentByUsn,
    getAllStudents,
    getStudentById,
    createStudent,
    updateStudent,
    updateStudentStatus
};
