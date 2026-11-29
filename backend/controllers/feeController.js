const feeService = require("../services/feeService");
const studentService = require("../services/studentService");
const facultyService = require("../services/facultyService");
const auditLogService = require("../services/auditLogService");
const {
    isValidId,
    isValidDate,
    isValidNonNegativeNumber,
    isValidPositiveNumber
} = require("../utils/validators");

/**
 * Validate positive integer value (from request body or query)
 * @param {*} val
 * @returns {boolean}
 */
const isValidPositiveInt = (val) => {
    if (val === undefined || val === null || val === "") return false;
    if (typeof val === "boolean") return false;
    const num = Number(val);
    return Number.isInteger(num) && num > 0;
};

/**
 * Validate status ENUM value
 * @param {*} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (typeof status !== "string") return false;
    return feeService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List fee records with filtering and role-based data isolation
 * GET /api/fees
 */
const listFees = async (req, res) => {
    try {
        const {
            student_id,
            academic_year,
            fee_type,
            status,
            receipt_no,
            due_date,
            overdue,
            course_id,
            department_id
        } = req.query;

        const filters = {};

        if (student_id !== undefined && student_id !== "") {
            if (!isValidPositiveInt(student_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid student_id filter: must be a positive integer"
                });
            }
            filters.student_id = student_id;
        }

        if (academic_year !== undefined && academic_year !== "") {
            if (typeof academic_year !== "string" || academic_year.trim().length === 0 || academic_year.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid academic_year filter: must be a non-empty string up to 20 characters"
                });
            }
            filters.academic_year = academic_year.trim();
        }

        if (fee_type !== undefined && fee_type !== "") {
            if (typeof fee_type !== "string" || fee_type.trim().length === 0 || fee_type.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid fee_type filter: must be a non-empty string up to 50 characters"
                });
            }
            filters.fee_type = fee_type.trim();
        }

        if (status !== undefined && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status filter: must be PENDING, PARTIAL, or PAID"
                });
            }
            filters.status = status;
        }

        if (receipt_no !== undefined && receipt_no !== "") {
            if (typeof receipt_no !== "string" || receipt_no.trim().length === 0 || receipt_no.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid receipt_no filter: must be a non-empty string up to 50 characters"
                });
            }
            filters.receipt_no = receipt_no.trim();
        }

        if (due_date !== undefined && due_date !== "") {
            if (!isValidDate(due_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid due_date filter: must be a valid YYYY-MM-DD date string"
                });
            }
            filters.due_date = due_date.trim();
        }

        if (overdue !== undefined && overdue !== "") {
            filters.overdue = overdue;
        }

        if (course_id !== undefined && course_id !== "") {
            if (!isValidPositiveInt(course_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid course_id filter: must be a positive integer"
                });
            }
            filters.course_id = course_id;
        }

        if (department_id !== undefined && department_id !== "") {
            if (!isValidPositiveInt(department_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid department_id filter: must be a positive integer"
                });
            }
            filters.department_id = department_id;
        }

        // Apply role-based data isolation / scoping
        if (req.user.role === "STUDENT") {
            const student = await studentService.getStudentByUserId(req.user.user_id);
            if (!student) {
                return res.status(403).json({
                    success: false,
                    message: "Student profile not found for this account"
                });
            }
            if (student.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive student account"
                });
            }
            filters.student_id = student.student_id;
        } else if (req.user.role === "FACULTY") {
            const faculty = await facultyService.getFacultyByUserId(req.user.user_id);
            if (!faculty) {
                return res.status(403).json({
                    success: false,
                    message: "Faculty profile not found for this account"
                });
            }
            if (faculty.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive faculty account"
                });
            }
            filters.department_id = faculty.department_id;
        }

        const fees = await feeService.getAllFees(filters);

        return res.status(200).json({
            success: true,
            count: fees.length,
            fees
        });
    } catch (error) {
        console.error("Error in listFees:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get single fee record by ID
 * GET /api/fees/:id
 */
const getFeeById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid fee ID parameter"
            });
        }

        const fee = await feeService.getFeeById(id);
        if (!fee) {
            return res.status(404).json({
                success: false,
                message: "Fee record not found"
            });
        }

        // Student ownership check
        if (req.user.role === "STUDENT") {
            const student = await studentService.getStudentByUserId(req.user.user_id);
            if (!student) {
                return res.status(403).json({
                    success: false,
                    message: "Student profile not found for this account"
                });
            }
            if (student.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive student account"
                });
            }
            if (fee.student_id !== student.student_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only view your own fee records"
                });
            }
        }

        // Faculty department scoping check
        if (req.user.role === "FACULTY") {
            const faculty = await facultyService.getFacultyByUserId(req.user.user_id);
            if (!faculty) {
                return res.status(403).json({
                    success: false,
                    message: "Faculty profile not found for this account"
                });
            }
            if (faculty.status !== "ACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Inactive faculty account"
                });
            }
            if (fee.department_id !== faculty.department_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only view fee records for students in your department"
                });
            }
        }

        return res.status(200).json({
            success: true,
            fee
        });
    } catch (error) {
        console.error("Error in getFeeById:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new fee record
 * POST /api/fees
 */
const createFee = async (req, res) => {
    try {
        if (req.user.role !== "ADMIN") {
            return res.status(403).json({
                success: false,
                message: "Access denied: only administrators can manage fee records"
            });
        }

        const allowedKeys = [
            "student_id",
            "academic_year",
            "fee_type",
            "amount_due",
            "amount_paid",
            "due_date",
            "payment_date",
            "receipt_no",
            "status"
        ];
        const providedKeys = Object.keys(req.body);

        // Check for unrecognized, sensitive, or immutable fields
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const {
            student_id,
            academic_year,
            fee_type,
            amount_due,
            amount_paid,
            due_date,
            payment_date,
            receipt_no,
            status
        } = req.body;

        // Verify required fields
        if (student_id === undefined || academic_year === undefined || fee_type === undefined || amount_due === undefined) {
            return res.status(400).json({
                success: false,
                message: "Missing required fields: student_id, academic_year, fee_type, and amount_due are required"
            });
        }

        // Validate IDs
        if (!isValidPositiveInt(student_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid student_id: must be a positive integer"
            });
        }

        // Check student exists
        const student = await feeService.checkStudentExists(student_id);
        if (!student) {
            return res.status(404).json({
                success: false,
                message: "Referenced student does not exist"
            });
        }

        // Validate string fields
        if (typeof academic_year !== "string" || academic_year.trim().length === 0 || academic_year.trim().length > 20) {
            return res.status(400).json({
                success: false,
                message: "Invalid academic_year: must be a non-empty string up to 20 characters"
            });
        }

        if (typeof fee_type !== "string" || fee_type.trim().length === 0 || fee_type.trim().length > 50) {
            return res.status(400).json({
                success: false,
                message: "Invalid fee_type: must be a non-empty string up to 50 characters"
            });
        }

        // Validate amounts
        if (!isValidPositiveNumber(amount_due)) {
            return res.status(400).json({
                success: false,
                message: "Invalid amount_due: must be a positive number greater than 0"
            });
        }

        const numAmountDue = parseFloat(Number(amount_due).toFixed(2));
        let numAmountPaid = 0.00;

        if (amount_paid !== undefined && amount_paid !== null && amount_paid !== "") {
            if (!isValidNonNegativeNumber(amount_paid)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid amount_paid: must be a non-negative number"
                });
            }
            numAmountPaid = parseFloat(Number(amount_paid).toFixed(2));
        }

        if (numAmountPaid > numAmountDue) {
            return res.status(400).json({
                success: false,
                message: "Amount paid cannot exceed amount due"
            });
        }

        // Validate dates
        if (due_date !== undefined && due_date !== null && due_date !== "") {
            if (!isValidDate(due_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid due_date: must be a valid YYYY-MM-DD date string"
                });
            }
        }

        if (payment_date !== undefined && payment_date !== null && payment_date !== "") {
            if (!isValidDate(payment_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid payment_date: must be a valid YYYY-MM-DD date string"
                });
            }
        }

        // Validate status enum if provided
        if (status !== undefined && status !== null && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status: must be PENDING, PARTIAL, or PAID"
                });
            }
        }

        // Validate receipt_no string length & uniqueness if provided
        if (receipt_no !== undefined && receipt_no !== null && receipt_no !== "") {
            if (typeof receipt_no !== "string" || receipt_no.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid receipt_no: must be a string up to 50 characters"
                });
            }
            const existingReceipt = await feeService.getFeeByReceiptNo(receipt_no);
            if (existingReceipt) {
                return res.status(409).json({
                    success: false,
                    message: "Receipt number already exists"
                });
            }
        }

        // Check duplicate invoice
        const duplicate = await feeService.checkDuplicateInvoice(student_id, academic_year, fee_type);
        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: "A fee record for this student, academic year, and fee type already exists"
            });
        }

        const newFee = await feeService.createFee({
            student_id,
            academic_year,
            fee_type,
            amount_due: numAmountDue,
            amount_paid: numAmountPaid,
            due_date,
            payment_date,
            receipt_no,
            status
        });

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "CREATE",
                entity_type: "FEE",
                entity_id: newFee.fee_id,
                details: {
                    student_id: newFee.student_id,
                    fee_type: newFee.fee_type,
                    academic_year: newFee.academic_year,
                    amount_due: newFee.amount_due,
                    amount_paid: newFee.amount_paid,
                    status: newFee.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in createFee:", auditErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "Fee record created successfully",
            fee: newFee
        });
    } catch (error) {
        console.error("Error in createFee:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing fee record (PUT /api/fees/:id)
 */
const updateFee = async (req, res) => {
    try {
        if (req.user.role !== "ADMIN") {
            return res.status(403).json({
                success: false,
                message: "Access denied: only administrators can manage fee records"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid fee ID parameter"
            });
        }

        const allowedKeys = [
            "student_id",
            "academic_year",
            "fee_type",
            "amount_due",
            "amount_paid",
            "due_date",
            "payment_date",
            "receipt_no",
            "status"
        ];
        const providedKeys = Object.keys(req.body);

        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const existingFee = await feeService.getFeeById(id);
        if (!existingFee) {
            return res.status(404).json({
                success: false,
                message: "Fee record not found"
            });
        }

        const {
            student_id,
            academic_year,
            fee_type,
            amount_due,
            amount_paid,
            due_date,
            payment_date,
            receipt_no,
            status
        } = req.body;

        if (
            student_id === undefined &&
            academic_year === undefined &&
            fee_type === undefined &&
            amount_due === undefined &&
            amount_paid === undefined &&
            due_date === undefined &&
            payment_date === undefined &&
            receipt_no === undefined &&
            status === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one mutable field must be provided for update"
            });
        }

        let targetStudentId = existingFee.student_id;
        if (student_id !== undefined) {
            if (!isValidPositiveInt(student_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid student_id: must be a positive integer"
                });
            }
            const student = await feeService.checkStudentExists(student_id);
            if (!student) {
                return res.status(404).json({
                    success: false,
                    message: "Referenced student does not exist"
                });
            }
            targetStudentId = parseInt(student_id, 10);
        }

        let targetAcademicYear = existingFee.academic_year;
        if (academic_year !== undefined) {
            if (typeof academic_year !== "string" || academic_year.trim().length === 0 || academic_year.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid academic_year: must be a non-empty string up to 20 characters"
                });
            }
            targetAcademicYear = academic_year.trim();
        }

        let targetFeeType = existingFee.fee_type;
        if (fee_type !== undefined) {
            if (typeof fee_type !== "string" || fee_type.trim().length === 0 || fee_type.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid fee_type: must be a non-empty string up to 50 characters"
                });
            }
            targetFeeType = fee_type.trim();
        }

        let targetAmountDue = existingFee.amount_due;
        if (amount_due !== undefined) {
            if (!isValidPositiveNumber(amount_due)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid amount_due: must be a positive number greater than 0"
                });
            }
            targetAmountDue = parseFloat(Number(amount_due).toFixed(2));
        }

        let targetAmountPaid = existingFee.amount_paid;
        if (amount_paid !== undefined) {
            if (!isValidNonNegativeNumber(amount_paid)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid amount_paid: must be a non-negative number"
                });
            }
            targetAmountPaid = parseFloat(Number(amount_paid).toFixed(2));
        }

        if (targetAmountPaid > targetAmountDue) {
            return res.status(400).json({
                success: false,
                message: "Amount paid cannot exceed amount due"
            });
        }

        if (due_date !== undefined && due_date !== null && due_date !== "") {
            if (!isValidDate(due_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid due_date: must be a valid YYYY-MM-DD date string"
                });
            }
        }

        if (payment_date !== undefined && payment_date !== null && payment_date !== "") {
            if (!isValidDate(payment_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid payment_date: must be a valid YYYY-MM-DD date string"
                });
            }
        }

        if (status !== undefined && status !== null && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status: must be PENDING, PARTIAL, or PAID"
                });
            }
        }

        if (receipt_no !== undefined && receipt_no !== null && receipt_no !== "") {
            if (typeof receipt_no !== "string" || receipt_no.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid receipt_no: must be a string up to 50 characters"
                });
            }
            const existingReceipt = await feeService.getFeeByReceiptNo(receipt_no, id);
            if (existingReceipt) {
                return res.status(409).json({
                    success: false,
                    message: "Receipt number already exists"
                });
            }
        }

        // Duplicate invoice check
        const duplicate = await feeService.checkDuplicateInvoice(targetStudentId, targetAcademicYear, targetFeeType, id);
        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: "A fee record for this student, academic year, and fee type already exists"
            });
        }

        const updatedFee = await feeService.updateFee(id, req.body);

        try {
            const auditDetails = {};
            if (req.body.status !== undefined) auditDetails.status = updatedFee.status;
            if (req.body.amount_due !== undefined) auditDetails.amount_due = updatedFee.amount_due;
            if (req.body.amount_paid !== undefined) auditDetails.amount_paid = updatedFee.amount_paid;
            if (req.body.fee_type !== undefined) auditDetails.fee_type = updatedFee.fee_type;
            if (req.body.academic_year !== undefined) auditDetails.academic_year = updatedFee.academic_year;

            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "UPDATE",
                entity_type: "FEE",
                entity_id: updatedFee.fee_id,
                details: auditDetails
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateFee:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Fee record updated successfully",
            fee: updatedFee
        });
    } catch (error) {
        console.error("Error in updateFee:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update fee status / record payment (PATCH /api/fees/:id/status)
 */
const updateFeeStatus = async (req, res) => {
    try {
        if (req.user.role !== "ADMIN") {
            return res.status(403).json({
                success: false,
                message: "Access denied: only administrators can manage fee records"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid fee ID parameter"
            });
        }

        const allowedKeys = ["status", "amount_paid", "payment_date", "receipt_no"];
        const providedKeys = Object.keys(req.body);

        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const existingFee = await feeService.getFeeById(id);
        if (!existingFee) {
            return res.status(404).json({
                success: false,
                message: "Fee record not found"
            });
        }

        const { status, amount_paid, payment_date, receipt_no } = req.body;

        if (status === undefined && amount_paid === undefined && payment_date === undefined && receipt_no === undefined) {
            return res.status(400).json({
                success: false,
                message: "At least one status or payment field must be provided"
            });
        }

        if (status !== undefined && status !== null && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status: must be PENDING, PARTIAL, or PAID"
                });
            }
        }

        let numAmountPaid = existingFee.amount_paid;
        if (amount_paid !== undefined && amount_paid !== null && amount_paid !== "") {
            if (!isValidNonNegativeNumber(amount_paid)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid amount_paid: must be a non-negative number"
                });
            }
            numAmountPaid = parseFloat(Number(amount_paid).toFixed(2));
        }

        if (numAmountPaid > existingFee.amount_due) {
            return res.status(400).json({
                success: false,
                message: "Amount paid cannot exceed amount due"
            });
        }

        if (payment_date !== undefined && payment_date !== null && payment_date !== "") {
            if (!isValidDate(payment_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid payment_date: must be a valid YYYY-MM-DD date string"
                });
            }
        }

        if (receipt_no !== undefined && receipt_no !== null && receipt_no !== "") {
            if (typeof receipt_no !== "string" || receipt_no.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid receipt_no: must be a string up to 50 characters"
                });
            }
            const existingReceipt = await feeService.getFeeByReceiptNo(receipt_no, id);
            if (existingReceipt) {
                return res.status(409).json({
                    success: false,
                    message: "Receipt number already exists"
                });
            }
        }

        const updatedFee = await feeService.updateFeeStatus(id, {
            status,
            amount_paid: numAmountPaid,
            payment_date,
            receipt_no
        });

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "STATUS_CHANGE",
                entity_type: "FEE",
                entity_id: updatedFee.fee_id,
                details: {
                    status: updatedFee.status,
                    amount_paid: updatedFee.amount_paid
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateFeeStatus:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Fee status updated successfully",
            fee: updatedFee
        });
    } catch (error) {
        console.error("Error in updateFeeStatus:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listFees,
    getFeeById,
    createFee,
    updateFee,
    updateFeeStatus
};
