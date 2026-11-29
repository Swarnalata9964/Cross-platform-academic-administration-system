const db = require("../config/database");

/**
 * Valid department status values
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Check if a department exists by department_name
 * @param {string} departmentName
 * @returns {Promise<Object|null>}
 */
const getDepartmentByName = async (departmentName) => {
    const [rows] = await db.query(
        "SELECT department_id, department_name, department_code, status, created_at FROM departments WHERE LOWER(department_name) = LOWER(?)",
        [departmentName.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a department exists by department_code
 * @param {string} departmentCode
 * @returns {Promise<Object|null>}
 */
const getDepartmentByCode = async (departmentCode) => {
    const [rows] = await db.query(
        "SELECT department_id, department_name, department_code, status, created_at FROM departments WHERE LOWER(department_code) = LOWER(?)",
        [departmentCode.trim()]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all departments
 * @returns {Promise<Array<Object>>}
 */
const getAllDepartments = async () => {
    const [rows] = await db.query(
        `SELECT 
            department_id,
            department_name,
            department_code,
            status,
            created_at
        FROM departments
        ORDER BY department_id ASC`
    );
    return rows;
};

/**
 * Fetch a single department by department_id
 * @param {number|string} departmentId
 * @returns {Promise<Object|null>}
 */
const getDepartmentById = async (departmentId) => {
    const [rows] = await db.query(
        `SELECT 
            department_id,
            department_name,
            department_code,
            status,
            created_at
        FROM departments
        WHERE department_id = ?`,
        [departmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new department record
 * @param {Object} departmentData
 * @returns {Promise<Object>} Safe created department record
 */
const createDepartment = async ({
    department_name,
    department_code,
    status = "ACTIVE"
}) => {
    const normalizedName = department_name.trim();
    const normalizedCode = department_code.trim();
    const normalizedStatus = (status || "ACTIVE").trim().toUpperCase();

    // 1. Verify department_name uniqueness
    const existingByName = await getDepartmentByName(normalizedName);
    if (existingByName) {
        const error = new Error("Department name already in use");
        error.statusCode = 409;
        throw error;
    }

    // 2. Verify department_code uniqueness
    const existingByCode = await getDepartmentByCode(normalizedCode);
    if (existingByCode) {
        const error = new Error("Department code already in use");
        error.statusCode = 409;
        throw error;
    }

    // 3. Insert department record using parameterized query
    const [result] = await db.query(
        `INSERT INTO departments (
            department_name,
            department_code,
            status,
            created_at
        ) VALUES (?, ?, ?, NOW())`,
        [normalizedName, normalizedCode, normalizedStatus]
    );

    return getDepartmentById(result.insertId);
};

/**
 * Update an existing department record
 * @param {number|string} departmentId
 * @param {Object} updateData
 * @returns {Promise<Object>} Safe updated department record
 */
const updateDepartment = async (departmentId, updateData) => {
    const existingDepartment = await getDepartmentById(departmentId);
    if (!existingDepartment) {
        const error = new Error("Department not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const values = [];

    // 1. department_name update validation
    if (updateData.department_name !== undefined) {
        const normalizedName = updateData.department_name.trim();
        if (normalizedName.toLowerCase() !== existingDepartment.department_name.toLowerCase()) {
            const existingWithName = await getDepartmentByName(normalizedName);
            if (existingWithName && existingWithName.department_id !== Number(departmentId)) {
                const error = new Error("Department name already in use");
                error.statusCode = 409;
                throw error;
            }
        }
        if (normalizedName !== existingDepartment.department_name) {
            updates.push("department_name = ?");
            values.push(normalizedName);
        }
    }

    // 2. department_code update validation
    if (updateData.department_code !== undefined) {
        const normalizedCode = updateData.department_code.trim();
        if (normalizedCode.toLowerCase() !== existingDepartment.department_code.toLowerCase()) {
            const existingWithCode = await getDepartmentByCode(normalizedCode);
            if (existingWithCode && existingWithCode.department_id !== Number(departmentId)) {
                const error = new Error("Department code already in use");
                error.statusCode = 409;
                throw error;
            }
        }
        if (normalizedCode !== existingDepartment.department_code) {
            updates.push("department_code = ?");
            values.push(normalizedCode);
        }
    }

    // 3. status update validation
    if (updateData.status !== undefined) {
        const normalizedStatus = updateData.status.trim().toUpperCase();
        if (normalizedStatus !== existingDepartment.status) {
            updates.push("status = ?");
            values.push(normalizedStatus);
        }
    }

    // If nothing changed, return existing department
    if (updates.length === 0) {
        return existingDepartment;
    }

    values.push(departmentId);
    const sql = `UPDATE departments SET ${updates.join(", ")} WHERE department_id = ?`;
    await db.query(sql, values);

    return getDepartmentById(departmentId);
};

/**
 * Update department status (ACTIVE / INACTIVE)
 * @param {number|string} departmentId
 * @param {string} status
 * @returns {Promise<Object>} Safe updated department record
 */
const updateDepartmentStatus = async (departmentId, status) => {
    const existingDepartment = await getDepartmentById(departmentId);
    if (!existingDepartment) {
        const error = new Error("Department not found");
        error.statusCode = 404;
        throw error;
    }

    const normalizedStatus = status.trim().toUpperCase();
    await db.query(
        "UPDATE departments SET status = ? WHERE department_id = ?",
        [normalizedStatus, departmentId]
    );

    return getDepartmentById(departmentId);
};

module.exports = {
    VALID_STATUSES,
    getDepartmentByName,
    getDepartmentByCode,
    getAllDepartments,
    getDepartmentById,
    createDepartment,
    updateDepartment,
    updateDepartmentStatus
};
