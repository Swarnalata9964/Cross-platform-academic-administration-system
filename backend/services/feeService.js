const db = require("../config/database");

/**
 * Valid fee status values
 */
const VALID_STATUSES = ["PENDING", "PARTIAL", "PAID"];

/**
 * Helper to check if a student exists by student_id
 * @param {number|string} studentId
 * @returns {Promise<Object|null>}
 */
const checkStudentExists = async (studentId) => {
    const [rows] = await db.query(
        "SELECT student_id, user_id, usn, first_name, last_name, course_id, current_semester, status FROM students WHERE student_id = ?",
        [studentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Helper to check if a fee record exists by receipt_no (unique key)
 * @param {string} receiptNo
 * @param {number|string|null} excludeFeeId
 * @returns {Promise<Object|null>}
 */
const getFeeByReceiptNo = async (receiptNo, excludeFeeId = null) => {
    if (!receiptNo || typeof receiptNo !== "string" || receiptNo.trim() === "") {
        return null;
    }
    const cleanReceipt = receiptNo.trim();
    let sql = "SELECT fee_id, student_id, receipt_no, status FROM fees WHERE receipt_no = ?";
    const params = [cleanReceipt];

    if (excludeFeeId !== null && excludeFeeId !== undefined) {
        sql += " AND fee_id != ?";
        params.push(excludeFeeId);
    }

    const [rows] = await db.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Helper to check for duplicate invoice (same student_id, academic_year, and fee_type)
 * @param {number|string} studentId
 * @param {string} academicYear
 * @param {string} feeType
 * @param {number|string|null} excludeFeeId
 * @returns {Promise<Object|null>}
 */
const checkDuplicateInvoice = async (studentId, academicYear, feeType, excludeFeeId = null) => {
    let sql = "SELECT fee_id, student_id, academic_year, fee_type, amount_due, status FROM fees WHERE student_id = ? AND academic_year = ? AND fee_type = ?";
    const params = [studentId, academicYear.trim(), feeType.trim()];

    if (excludeFeeId !== null && excludeFeeId !== undefined) {
        sql += " AND fee_id != ?";
        params.push(excludeFeeId);
    }

    const [rows] = await db.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Base SELECT query with all required JOINs for rich fee responses.
 * Excludes sensitive credentials like password_hash.
 */
const buildFeeSelectSQL = () => `
    SELECT 
        f.fee_id,
        f.student_id,
        f.academic_year,
        f.fee_type,
        f.amount_due,
        f.amount_paid,
        ROUND(f.amount_due - f.amount_paid, 2) AS balance_due,
        DATE_FORMAT(f.due_date, '%Y-%m-%d') AS due_date,
        DATE_FORMAT(f.payment_date, '%Y-%m-%d') AS payment_date,
        f.receipt_no,
        f.status,
        s.usn,
        s.first_name AS student_first_name,
        s.last_name AS student_last_name,
        CONCAT(s.first_name, ' ', COALESCE(s.last_name, '')) AS student_name,
        s.current_semester,
        s.status AS student_status,
        u.email AS student_email,
        s.phone AS student_phone,
        c.course_id,
        c.course_name,
        c.course_code,
        d.department_id,
        d.department_name,
        d.department_code
    FROM fees f
    INNER JOIN students s ON f.student_id = s.student_id
    INNER JOIN users u ON s.user_id = u.user_id
    LEFT JOIN courses c ON s.course_id = c.course_id
    LEFT JOIN departments d ON c.department_id = d.department_id
`;

/**
 * Format numeric decimal outputs in fee record
 * @param {Object} row
 * @returns {Object}
 */
const formatFeeRecord = (row) => {
    if (!row) return null;
    return {
        ...row,
        amount_due: parseFloat(Number(row.amount_due).toFixed(2)),
        amount_paid: parseFloat(Number(row.amount_paid).toFixed(2)),
        balance_due: parseFloat(Number(row.balance_due).toFixed(2))
    };
};

/**
 * Fetch a single fee record by fee_id
 * @param {number|string} feeId
 * @returns {Promise<Object|null>}
 */
const getFeeById = async (feeId) => {
    const sql = `${buildFeeSelectSQL()} WHERE f.fee_id = ?`;
    const [rows] = await db.query(sql, [feeId]);
    if (rows.length === 0) return null;
    return formatFeeRecord(rows[0]);
};

/**
 * Fetch all fee records with optional filters.
 * @param {Object} filters
 * @returns {Promise<Array<Object>>}
 */
const getAllFees = async (filters = {}) => {
    const conditions = [];
    const params = [];

    if (filters.student_id !== undefined && filters.student_id !== null && filters.student_id !== "") {
        conditions.push("f.student_id = ?");
        params.push(parseInt(filters.student_id, 10));
    }

    if (filters.academic_year !== undefined && filters.academic_year !== null && filters.academic_year !== "") {
        conditions.push("f.academic_year = ?");
        params.push(String(filters.academic_year).trim());
    }

    if (filters.fee_type !== undefined && filters.fee_type !== null && filters.fee_type !== "") {
        conditions.push("f.fee_type = ?");
        params.push(String(filters.fee_type).trim());
    }

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("f.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    if (filters.receipt_no !== undefined && filters.receipt_no !== null && filters.receipt_no !== "") {
        conditions.push("f.receipt_no = ?");
        params.push(String(filters.receipt_no).trim());
    }

    if (filters.due_date !== undefined && filters.due_date !== null && filters.due_date !== "") {
        conditions.push("f.due_date = ?");
        params.push(String(filters.due_date).trim());
    }

    if (filters.overdue === true || filters.overdue === "true" || filters.overdue === "1" || filters.overdue === 1) {
        conditions.push("f.due_date IS NOT NULL AND f.due_date < CURDATE() AND f.status != 'PAID'");
    }

    if (filters.course_id !== undefined && filters.course_id !== null && filters.course_id !== "") {
        conditions.push("c.course_id = ?");
        params.push(parseInt(filters.course_id, 10));
    }

    if (filters.department_id !== undefined && filters.department_id !== null && filters.department_id !== "") {
        conditions.push("d.department_id = ?");
        params.push(parseInt(filters.department_id, 10));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${buildFeeSelectSQL()} ${whereClause} ORDER BY f.fee_id ASC`;

    const [rows] = await db.query(sql, params);
    return rows.map(formatFeeRecord);
};

/**
 * Compute fee status automatically based on amounts
 * @param {number} amountPaid
 * @param {number} amountDue
 * @returns {string} 'PENDING' | 'PARTIAL' | 'PAID'
 */
const computeStatus = (amountPaid, amountDue) => {
    const paid = parseFloat(Number(amountPaid).toFixed(2));
    const due = parseFloat(Number(amountDue).toFixed(2));

    if (paid <= 0) return "PENDING";
    if (paid >= due) return "PAID";
    return "PARTIAL";
};

/**
 * Generate unique receipt number fallback if payment recorded without receipt_no
 * @returns {string}
 */
const generateReceiptNo = () => {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const randomSuffix = Math.floor(10000 + Math.random() * 90000);
    return `REC-${today}-${randomSuffix}`;
};

/**
 * Create a new fee record
 * @param {Object} feeData
 * @returns {Promise<Object>}
 */
const createFee = async ({
    student_id,
    academic_year,
    fee_type,
    amount_due,
    amount_paid = 0.00,
    due_date = null,
    payment_date = null,
    receipt_no = null,
    status = null
}) => {
    const numericStudentId = parseInt(student_id, 10);
    const cleanAcademicYear = String(academic_year).trim();
    const cleanFeeType = String(fee_type).trim();
    const numAmountDue = parseFloat(Number(amount_due).toFixed(2));
    const numAmountPaid = amount_paid !== undefined && amount_paid !== null ? parseFloat(Number(amount_paid).toFixed(2)) : 0.00;

    let cleanDueDate = due_date && typeof due_date === "string" && due_date.trim() !== "" ? due_date.trim() : null;
    let cleanPaymentDate = payment_date && typeof payment_date === "string" && payment_date.trim() !== "" ? payment_date.trim() : null;
    let cleanReceiptNo = receipt_no && typeof receipt_no === "string" && receipt_no.trim() !== "" ? receipt_no.trim() : null;

    // Default payment date if amount_paid > 0 and payment_date omitted
    if (numAmountPaid > 0 && !cleanPaymentDate) {
        cleanPaymentDate = new Date().toISOString().slice(0, 10);
    } else if (numAmountPaid === 0 && !payment_date) {
        cleanPaymentDate = null;
    }

    // Default receipt number if amount_paid > 0 and receipt_no omitted
    if (numAmountPaid > 0 && !cleanReceiptNo) {
        cleanReceiptNo = generateReceiptNo();
    }

    // Auto-compute status
    const computedStatus = computeStatus(numAmountPaid, numAmountDue);
    const finalStatus = status && VALID_STATUSES.includes(String(status).trim().toUpperCase())
        ? String(status).trim().toUpperCase()
        : computedStatus;

    const [result] = await db.query(
        `INSERT INTO fees (
            student_id,
            academic_year,
            fee_type,
            amount_due,
            amount_paid,
            due_date,
            payment_date,
            receipt_no,
            status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            numericStudentId,
            cleanAcademicYear,
            cleanFeeType,
            numAmountDue,
            numAmountPaid,
            cleanDueDate,
            cleanPaymentDate,
            cleanReceiptNo,
            finalStatus
        ]
    );

    return getFeeById(result.insertId);
};

/**
 * Update an existing fee record (PUT)
 * @param {number|string} feeId
 * @param {Object} updateData
 * @returns {Promise<Object>}
 */
const updateFee = async (feeId, updateData) => {
    const existing = await getFeeById(feeId);
    if (!existing) {
        const error = new Error("Fee record not found");
        error.statusCode = 404;
        throw error;
    }

    const targetStudentId = updateData.student_id !== undefined ? parseInt(updateData.student_id, 10) : existing.student_id;
    const targetAcademicYear = updateData.academic_year !== undefined ? String(updateData.academic_year).trim() : existing.academic_year;
    const targetFeeType = updateData.fee_type !== undefined ? String(updateData.fee_type).trim() : existing.fee_type;
    const targetAmountDue = updateData.amount_due !== undefined ? parseFloat(Number(updateData.amount_due).toFixed(2)) : existing.amount_due;
    const targetAmountPaid = updateData.amount_paid !== undefined ? parseFloat(Number(updateData.amount_paid).toFixed(2)) : existing.amount_paid;

    let targetDueDate = updateData.due_date !== undefined
        ? (updateData.due_date && String(updateData.due_date).trim() !== "" ? String(updateData.due_date).trim() : null)
        : existing.due_date;

    let targetPaymentDate = updateData.payment_date !== undefined
        ? (updateData.payment_date && String(updateData.payment_date).trim() !== "" ? String(updateData.payment_date).trim() : null)
        : existing.payment_date;

    let targetReceiptNo = updateData.receipt_no !== undefined
        ? (updateData.receipt_no && String(updateData.receipt_no).trim() !== "" ? String(updateData.receipt_no).trim() : null)
        : existing.receipt_no;

    // Payment date handling
    if (targetAmountPaid > 0 && !targetPaymentDate) {
        targetPaymentDate = new Date().toISOString().slice(0, 10);
    } else if (targetAmountPaid === 0 && updateData.payment_date === undefined) {
        targetPaymentDate = null;
    }

    // Auto-compute status
    const computedStatus = computeStatus(targetAmountPaid, targetAmountDue);
    const targetStatus = updateData.status !== undefined && VALID_STATUSES.includes(String(updateData.status).trim().toUpperCase())
        ? String(updateData.status).trim().toUpperCase()
        : computedStatus;

    await db.query(
        `UPDATE fees SET
            student_id = ?,
            academic_year = ?,
            fee_type = ?,
            amount_due = ?,
            amount_paid = ?,
            due_date = ?,
            payment_date = ?,
            receipt_no = ?,
            status = ?
        WHERE fee_id = ?`,
        [
            targetStudentId,
            targetAcademicYear,
            targetFeeType,
            targetAmountDue,
            targetAmountPaid,
            targetDueDate,
            targetPaymentDate,
            targetReceiptNo,
            targetStatus,
            feeId
        ]
    );

    return getFeeById(feeId);
};

/**
 * Update fee status / payment details (PATCH /api/fees/:id/status)
 * @param {number|string} feeId
 * @param {Object} statusData
 * @returns {Promise<Object>}
 */
const updateFeeStatus = async (feeId, { status, amount_paid, payment_date, receipt_no }) => {
    const existing = await getFeeById(feeId);
    if (!existing) {
        const error = new Error("Fee record not found");
        error.statusCode = 404;
        throw error;
    }

    const updates = [];
    const params = [];

    let newAmountPaid = existing.amount_paid;
    if (amount_paid !== undefined && amount_paid !== null) {
        newAmountPaid = parseFloat(Number(amount_paid).toFixed(2));
        updates.push("amount_paid = ?");
        params.push(newAmountPaid);
    }

    if (receipt_no !== undefined) {
        const cleanReceipt = receipt_no && String(receipt_no).trim() !== "" ? String(receipt_no).trim() : null;
        updates.push("receipt_no = ?");
        params.push(cleanReceipt);
    }

    let newPaymentDate = existing.payment_date;
    if (payment_date !== undefined) {
        newPaymentDate = payment_date && String(payment_date).trim() !== "" ? String(payment_date).trim() : null;
        updates.push("payment_date = ?");
        params.push(newPaymentDate);
    } else if (newAmountPaid > 0 && !existing.payment_date) {
        newPaymentDate = new Date().toISOString().slice(0, 10);
        updates.push("payment_date = ?");
        params.push(newPaymentDate);
    }

    // Calculate updated status
    const computedStatus = computeStatus(newAmountPaid, existing.amount_due);
    const finalStatus = status && VALID_STATUSES.includes(String(status).trim().toUpperCase())
        ? String(status).trim().toUpperCase()
        : computedStatus;

    updates.push("status = ?");
    params.push(finalStatus);

    params.push(feeId);
    await db.query(`UPDATE fees SET ${updates.join(", ")} WHERE fee_id = ?`, params);

    return getFeeById(feeId);
};

module.exports = {
    VALID_STATUSES,
    checkStudentExists,
    getFeeByReceiptNo,
    checkDuplicateInvoice,
    getFeeById,
    getAllFees,
    createFee,
    updateFee,
    updateFeeStatus
};
