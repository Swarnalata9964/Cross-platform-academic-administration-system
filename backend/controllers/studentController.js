const studentService = require("../services/studentService");
const auditLogService = require("../services/auditLogService");
const { isValidId, isValidPositiveInt, isValidDate } = require("../utils/validators");

/**
 * Validate student status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return studentService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List students
 * GET /api/students
 */
const listStudents = async (req, res) => {
    try {
        const students = await studentService.getAllStudents();
        return res.status(200).json({
            success: true,
            count: students.length,
            students
        });
    } catch (error) {
        console.error("listStudents error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get authenticated student's own profile
 * GET /api/students/me
 *
 * Rules:
 * - STUDENT role only (enforced by requireRole in router).
 * - Resolves student record using req.user.user_id from JWT — no client input accepted.
 * - Never exposes password_hash or sensitive credentials.
 */
const getOwnStudentProfile = async (req, res) => {
    try {
        const userId = req.user?.user_id;

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        // Resolve student record from authenticated user_id
        const student = await studentService.getStudentByUserId(userId);

        if (!student) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: no student profile is linked to this account"
            });
        }

        // Fetch the full enriched profile (with course and email joins)
        const fullProfile = await studentService.getStudentById(student.student_id);

        if (!fullProfile) {
            return res.status(404).json({
                success: false,
                message: "Student profile not found"
            });
        }

        return res.status(200).json({
            success: true,
            student: fullProfile
        });
    } catch (error) {
        console.error("getOwnStudentProfile error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single student by ID
 * GET /api/students/:id
 * 
 * Rules:
 * - ADMIN & FACULTY can view any student.
 * - STUDENT can only view their own student record.
 */
const getStudentById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid student ID"
            });
        }

        const student = await studentService.getStudentById(id);

        if (!student) {
            return res.status(404).json({
                success: false,
                message: "Student not found"
            });
        }

        // Authorization check: Students can only view their own record
        if (req.user && req.user.role === "STUDENT") {
            if (student.user_id !== req.user.user_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: you may only view your own student record"
                });
            }
        }

        return res.status(200).json({
            success: true,
            student
        });
    } catch (error) {
        console.error("getStudentById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new student
 * POST /api/students
 */
const createStudent = async (req, res) => {
    try {
        // Disallow direct provision of internal/immutable fields
        if (req.body && (req.body.student_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify student_id or created_at"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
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
            status
        } = req.body || {};

        // 1. Validate required fields
        if (user_id === undefined || user_id === null || !isValidPositiveInt(user_id)) {
            return res.status(400).json({
                success: false,
                message: "user_id is required and must be a positive integer"
            });
        }

        if (!usn || typeof usn !== "string" || !usn.trim()) {
            return res.status(400).json({
                success: false,
                message: "USN is required"
            });
        }
        if (usn.trim().length > 30) {
            return res.status(400).json({
                success: false,
                message: "USN cannot exceed 30 characters"
            });
        }

        if (!first_name || typeof first_name !== "string" || !first_name.trim()) {
            return res.status(400).json({
                success: false,
                message: "First name is required"
            });
        }
        if (first_name.trim().length > 50) {
            return res.status(400).json({
                success: false,
                message: "First name cannot exceed 50 characters"
            });
        }

        if (course_id === undefined || course_id === null || !isValidPositiveInt(course_id)) {
            return res.status(400).json({
                success: false,
                message: "course_id is required and must be a positive integer"
            });
        }

        if (current_semester === undefined || current_semester === null || !isValidPositiveInt(current_semester)) {
            return res.status(400).json({
                success: false,
                message: "current_semester is required and must be a positive integer"
            });
        }

        // 2. Validate optional fields
        if (last_name !== undefined && last_name !== null) {
            if (typeof last_name !== "string" || last_name.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Last name must be a string up to 50 characters"
                });
            }
        }

        if (date_of_birth !== undefined && date_of_birth !== null && date_of_birth !== "") {
            if (!isValidDate(date_of_birth)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date_of_birth format. Expected YYYY-MM-DD"
                });
            }
        }

        if (admission_date !== undefined && admission_date !== null && admission_date !== "") {
            if (!isValidDate(admission_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid admission_date format. Expected YYYY-MM-DD"
                });
            }
        }

        if (gender !== undefined && gender !== null) {
            if (typeof gender !== "string" || gender.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Gender must be a string up to 20 characters"
                });
            }
        }

        if (phone !== undefined && phone !== null) {
            if (typeof phone !== "string" || phone.trim().length > 15) {
                return res.status(400).json({
                    success: false,
                    message: "Phone must be a string up to 15 characters"
                });
            }
        }

        if (address !== undefined && address !== null) {
            if (typeof address !== "string" || address.trim().length > 255) {
                return res.status(400).json({
                    success: false,
                    message: "Address must be a string up to 255 characters"
                });
            }
        }

        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${studentService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const newStudent = await studentService.createStudent({
            user_id,
            usn,
            first_name,
            last_name,
            date_of_birth: date_of_birth || null,
            gender,
            phone,
            address,
            course_id,
            current_semester,
            admission_date: admission_date || null,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "CREATE",
                entity_type: "STUDENT",
                entity_id: newStudent.student_id,
                details: {
                    usn: newStudent.usn,
                    first_name: newStudent.first_name,
                    last_name: newStudent.last_name,
                    course_id: newStudent.course_id,
                    status: newStudent.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in createStudent:", auditErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "Student created successfully",
            student: newStudent
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_students_user_id") || error.message.includes("user_id")) {
                return res.status(409).json({
                    success: false,
                    message: "User ID is already associated with an existing student"
                });
            }
            if (error.message.includes("uq_students_usn") || error.message.includes("usn")) {
                return res.status(409).json({
                    success: false,
                    message: "USN already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for student record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_students_user")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced user does not exist"
                });
            }
            if (error.message.includes("fk_students_course")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced course does not exist"
                });
            }
        }

        console.error("createStudent error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing student
 * PUT /api/students/:id
 */
const updateStudent = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid student ID"
            });
        }

        // Disallow direct modification of internal/immutable fields
        if (req.body && (req.body.student_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Modification of student_id or created_at is not permitted"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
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
            status
        } = req.body || {};

        // Verify that at least one field is provided for update
        const hasUpdatableField = [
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
            status
        ].some((val) => val !== undefined);

        if (!hasUpdatableField) {
            return res.status(400).json({
                success: false,
                message: "At least one valid student field must be provided for update"
            });
        }

        // Validate provided fields
        if (user_id !== undefined) {
            if (!isValidPositiveInt(user_id)) {
                return res.status(400).json({
                    success: false,
                    message: "user_id must be a positive integer"
                });
            }
        }

        if (usn !== undefined) {
            if (typeof usn !== "string" || !usn.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "USN cannot be empty"
                });
            }
            if (usn.trim().length > 30) {
                return res.status(400).json({
                    success: false,
                    message: "USN cannot exceed 30 characters"
                });
            }
        }

        if (first_name !== undefined) {
            if (typeof first_name !== "string" || !first_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "First name cannot be empty"
                });
            }
            if (first_name.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "First name cannot exceed 50 characters"
                });
            }
        }

        if (course_id !== undefined) {
            if (!isValidPositiveInt(course_id)) {
                return res.status(400).json({
                    success: false,
                    message: "course_id must be a positive integer"
                });
            }
        }

        if (current_semester !== undefined) {
            if (!isValidPositiveInt(current_semester)) {
                return res.status(400).json({
                    success: false,
                    message: "current_semester must be a positive integer"
                });
            }
        }

        if (last_name !== undefined && last_name !== null) {
            if (typeof last_name !== "string" || last_name.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Last name must be a string up to 50 characters"
                });
            }
        }

        if (date_of_birth !== undefined && date_of_birth !== null && date_of_birth !== "") {
            if (!isValidDate(date_of_birth)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date_of_birth format. Expected YYYY-MM-DD"
                });
            }
        }

        if (admission_date !== undefined && admission_date !== null && admission_date !== "") {
            if (!isValidDate(admission_date)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid admission_date format. Expected YYYY-MM-DD"
                });
            }
        }

        if (gender !== undefined && gender !== null) {
            if (typeof gender !== "string" || gender.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Gender must be a string up to 20 characters"
                });
            }
        }

        if (phone !== undefined && phone !== null) {
            if (typeof phone !== "string" || phone.trim().length > 15) {
                return res.status(400).json({
                    success: false,
                    message: "Phone must be a string up to 15 characters"
                });
            }
        }

        if (address !== undefined && address !== null) {
            if (typeof address !== "string" || address.trim().length > 255) {
                return res.status(400).json({
                    success: false,
                    message: "Address must be a string up to 255 characters"
                });
            }
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${studentService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const updateData = {};
        if (user_id !== undefined) updateData.user_id = user_id;
        if (usn !== undefined) updateData.usn = usn;
        if (first_name !== undefined) updateData.first_name = first_name;
        if (last_name !== undefined) updateData.last_name = last_name;
        if (date_of_birth !== undefined) updateData.date_of_birth = date_of_birth || null;
        if (gender !== undefined) updateData.gender = gender;
        if (phone !== undefined) updateData.phone = phone;
        if (address !== undefined) updateData.address = address;
        if (course_id !== undefined) updateData.course_id = course_id;
        if (current_semester !== undefined) updateData.current_semester = current_semester;
        if (admission_date !== undefined) updateData.admission_date = admission_date || null;
        if (status !== undefined) updateData.status = status;

        const updatedStudent = await studentService.updateStudent(id, updateData);

        try {
            const auditDetails = {};
            if (updateData.first_name !== undefined) auditDetails.first_name = updatedStudent.first_name;
            if (updateData.last_name !== undefined) auditDetails.last_name = updatedStudent.last_name;
            if (updateData.course_id !== undefined) auditDetails.course_id = updatedStudent.course_id;
            if (updateData.current_semester !== undefined) auditDetails.current_semester = updatedStudent.current_semester;
            if (updateData.status !== undefined) auditDetails.status = updatedStudent.status;

            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "UPDATE",
                entity_type: "STUDENT",
                entity_id: updatedStudent.student_id,
                details: auditDetails
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateStudent:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Student updated successfully",
            student: updatedStudent
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_students_user_id") || error.message.includes("user_id")) {
                return res.status(409).json({
                    success: false,
                    message: "User ID is already associated with another student"
                });
            }
            if (error.message.includes("uq_students_usn") || error.message.includes("usn")) {
                return res.status(409).json({
                    success: false,
                    message: "USN already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for student record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_students_user")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced user does not exist"
                });
            }
            if (error.message.includes("fk_students_course")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced course does not exist"
                });
            }
        }

        console.error("updateStudent error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update student status
 * PATCH /api/students/:id/status
 */
const updateStudentStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid student ID"
            });
        }

        const { status } = req.body || {};

        if (!status || typeof status !== "string" || !status.trim()) {
            return res.status(400).json({
                success: false,
                message: "Status is required"
            });
        }

        if (!isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status. Allowed statuses: ${studentService.VALID_STATUSES.join(", ")}`
            });
        }

        const updatedStudent = await studentService.updateStudentStatus(id, status);

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "STATUS_CHANGE",
                entity_type: "STUDENT",
                entity_id: updatedStudent.student_id,
                details: {
                    status: updatedStudent.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateStudentStatus:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Student status updated successfully",
            student: updatedStudent
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateStudentStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listStudents,
    getOwnStudentProfile,
    getStudentById,
    createStudent,
    updateStudent,
    updateStudentStatus
};
