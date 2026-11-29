const db = require("../config/database");

/**
 * Valid faculty status values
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
 * Check if a faculty record exists by user_id
 * @param {number|string} userId
 * @returns {Promise<Object|null>}
 */
const getFacultyByUserId = async (userId) => {
    const [rows] = await db.query(
        "SELECT faculty_id, user_id, employee_id, first_name, last_name, department_id, designation, status FROM faculty WHERE user_id = ?",
        [userId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a faculty record exists by employee_id
 * @param {string} employeeId
 * @returns {Promise<Object|null>}
 */
const getFacultyByEmployeeId = async (employeeId) => {
    const [rows] = await db.query(
        "SELECT faculty_id, user_id, employee_id, first_name, last_name, department_id, designation, status FROM faculty WHERE employee_id = ?",
        [employeeId.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all faculty records with joined user and department info (excluding sensitive credentials)
 * @returns {Promise<Array<Object>>}
 */
const getAllFaculty = async () => {
    const [rows] = await db.query(
        `SELECT 
            f.faculty_id,
            f.user_id,
            u.email,
            f.employee_id,
            f.first_name,
            f.last_name,
            f.phone,
            f.department_id,
            d.department_name,
            d.department_code,
            f.designation,
            DATE_FORMAT(f.date_of_joining, '%Y-%m-%d') AS date_of_joining,
            f.status,
            f.created_at
        FROM faculty f
        LEFT JOIN users u ON f.user_id = u.user_id
        LEFT JOIN departments d ON f.department_id = d.department_id
        ORDER BY f.faculty_id ASC`
    );
    return rows;
};

/**
 * Fetch a single faculty record by faculty_id with safe joined info
 * @param {number|string} facultyId
 * @returns {Promise<Object|null>}
 */
const getFacultyById = async (facultyId) => {
    const [rows] = await db.query(
        `SELECT 
            f.faculty_id,
            f.user_id,
            u.email,
            f.employee_id,
            f.first_name,
            f.last_name,
            f.phone,
            f.department_id,
            d.department_name,
            d.department_code,
            f.designation,
            DATE_FORMAT(f.date_of_joining, '%Y-%m-%d') AS date_of_joining,
            f.status,
            f.created_at
        FROM faculty f
        LEFT JOIN users u ON f.user_id = u.user_id
        LEFT JOIN departments d ON f.department_id = d.department_id
        WHERE f.faculty_id = ?`,
        [facultyId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new faculty record
 * @param {Object} facultyData
 * @returns {Promise<Object>} Safe created faculty record
 */
const createFaculty = async ({
    user_id,
    employee_id,
    first_name,
    last_name = null,
    phone = null,
    department_id,
    designation,
    date_of_joining = null,
    status = "ACTIVE"
}) => {
    const numericUserId = parseInt(user_id, 10);
    const numericDepartmentId = parseInt(department_id, 10);
    const normalizedEmployeeId = employee_id.trim();
    const normalizedFirstName = first_name.trim();
    const normalizedLastName = last_name && typeof last_name === "string" ? last_name.trim() : null;
    const normalizedPhone = phone && typeof phone === "string" ? phone.trim() : null;
    const normalizedDesignation = designation.trim();
    const normalizedDoj = date_of_joining && typeof date_of_joining === "string" ? date_of_joining.trim() : null;
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify referenced user exists
    const user = await checkUserExists(numericUserId);
    if (!user) {
        const error = new Error("Referenced user does not exist");
        error.statusCode = 400;
        throw error;
    }

    // 2. Verify referenced department exists
    const department = await checkDepartmentExists(numericDepartmentId);
    if (!department) {
        const error = new Error("Referenced department does not exist");
        error.statusCode = 400;
        throw error;
    }

    // 3. Verify user_id uniqueness for faculty
    const existingWithUser = await getFacultyByUserId(numericUserId);
    if (existingWithUser) {
        const error = new Error("User ID is already associated with an existing faculty member");
        error.statusCode = 409;
        throw error;
    }

    // 4. Verify employee_id uniqueness
    const existingWithEmployeeId = await getFacultyByEmployeeId(normalizedEmployeeId);
    if (existingWithEmployeeId) {
        const error = new Error("Employee ID already in use");
        error.statusCode = 409;
        throw error;
    }

    // 5. Insert faculty record using parameterized query
    const [result] = await db.query(
        `INSERT INTO faculty (
            user_id,
            employee_id,
            first_name,
            last_name,
            phone,
            department_id,
            designation,
            date_of_joining,
            status,
            created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
            numericUserId,
            normalizedEmployeeId,
            normalizedFirstName,
            normalizedLastName,
            normalizedPhone,
            numericDepartmentId,
            normalizedDesignation,
            normalizedDoj,
            normalizedStatus
        ]
    );

    return getFacultyById(result.insertId);
};

/**
 * Update an existing faculty record
 * @param {number|string} facultyId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated faculty record
 */
const updateFaculty = async (facultyId, updateData) => {
    const existingFaculty = await getFacultyById(facultyId);
    if (!existingFaculty) {
        const error = new Error("Faculty not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    // 1. user_id update validation
    if (updateData.user_id !== undefined) {
        const numericUserId = parseInt(updateData.user_id, 10);
        if (numericUserId !== existingFaculty.user_id) {
            const user = await checkUserExists(numericUserId);
            if (!user) {
                const error = new Error("Referenced user does not exist");
                error.statusCode = 400;
                throw error;
            }

            const existingWithUser = await getFacultyByUserId(numericUserId);
            if (existingWithUser && existingWithUser.faculty_id !== Number(facultyId)) {
                const error = new Error("User ID is already associated with another faculty member");
                error.statusCode = 409;
                throw error;
            }

            updates.push("user_id = ?");
            values.push(numericUserId);
        }
    }

    // 2. employee_id update validation
    if (updateData.employee_id !== undefined) {
        const normalizedEmployeeId = updateData.employee_id.trim();
        if (normalizedEmployeeId !== existingFaculty.employee_id) {
            const existingWithEmployeeId = await getFacultyByEmployeeId(normalizedEmployeeId);
            if (existingWithEmployeeId && existingWithEmployeeId.faculty_id !== Number(facultyId)) {
                const error = new Error("Employee ID already in use");
                error.statusCode = 409;
                throw error;
            }

            updates.push("employee_id = ?");
            values.push(normalizedEmployeeId);
        }
    }

    // 3. department_id update validation
    if (updateData.department_id !== undefined) {
        const numericDepartmentId = parseInt(updateData.department_id, 10);
        if (numericDepartmentId !== existingFaculty.department_id) {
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

    // 4. first_name
    if (updateData.first_name !== undefined) {
        const normalizedFirstName = updateData.first_name.trim();
        if (normalizedFirstName !== existingFaculty.first_name) {
            updates.push("first_name = ?");
            values.push(normalizedFirstName);
        }
    }

    // 5. last_name
    if (updateData.last_name !== undefined) {
        const normalizedLastName = updateData.last_name ? updateData.last_name.trim() : null;
        if (normalizedLastName !== existingFaculty.last_name) {
            updates.push("last_name = ?");
            values.push(normalizedLastName);
        }
    }

    // 6. phone
    if (updateData.phone !== undefined) {
        const normalizedPhone = updateData.phone ? updateData.phone.trim() : null;
        if (normalizedPhone !== existingFaculty.phone) {
            updates.push("phone = ?");
            values.push(normalizedPhone);
        }
    }

    // 7. designation
    if (updateData.designation !== undefined) {
        const normalizedDesignation = updateData.designation.trim();
        if (normalizedDesignation !== existingFaculty.designation) {
            updates.push("designation = ?");
            values.push(normalizedDesignation);
        }
    }

    // 8. date_of_joining
    if (updateData.date_of_joining !== undefined) {
        const normalizedDoj = updateData.date_of_joining ? updateData.date_of_joining.trim() : null;
        if (normalizedDoj !== existingFaculty.date_of_joining) {
            updates.push("date_of_joining = ?");
            values.push(normalizedDoj);
        }
    }

    // 9. status
    if (updateData.status !== undefined) {
        const normalizedStatus = updateData.status.trim().toUpperCase();
        if (normalizedStatus !== existingFaculty.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // If nothing changed, return existing faculty
    if (updates.length === 0) {
        return existingFaculty;
    }

    values.push(facultyId);
    const sql = `UPDATE faculty SET ${updates.join(", ")} WHERE faculty_id = ?`;
    await db.query(sql, values);

    return getFacultyById(facultyId);
};

/**
 * Update faculty status (ACTIVE / INACTIVE)
 * @param {number|string} facultyId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated faculty record
 */
const updateFacultyStatus = async (facultyId, status) => {
    const existingFaculty = await getFacultyById(facultyId);
    if (!existingFaculty) {
        const error = new Error("Faculty not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = status.trim().toUpperCase();
    await db.query(
        "UPDATE faculty SET status = ? WHERE faculty_id = ?",
        [normalizedStatus, facultyId]
    );

    return getFacultyById(facultyId);
};

module.exports = {
    VALID_STATUSES,
    checkUserExists,
    checkDepartmentExists,
    getFacultyByUserId,
    getFacultyByEmployeeId,
    getAllFaculty,
    getFacultyById,
    createFaculty,
    updateFaculty,
    updateFacultyStatus
};
