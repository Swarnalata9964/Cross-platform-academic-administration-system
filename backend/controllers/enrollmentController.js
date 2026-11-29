const enrollmentService = require("../services/enrollmentService");
const studentService = require("../services/studentService");
const { isValidId, isValidPositiveInt, isValidDate } = require("../utils/validators");
const { getAuthenticatedFaculty, verifyAssignmentOwnership, verifyEnrollmentOwnership } = require("../utils/facultyOwnership");

/**
 * Validate enrollment status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return enrollmentService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * Resolve student_id for a given user_id (for STUDENT role ownership checks)
 * Returns null if no student record exists for this user.
 * @param {number} userId
 * @returns {Promise<number|null>}
 */
const resolveStudentId = async (userId) => {
    const student = await studentService.getStudentByUserId(userId);
    return student ? student.student_id : null;
};

/**
 * List enrollments
 * GET /api/enrollments
 *
 * - ADMIN / FACULTY: all records (with optional filters)
 * - STUDENT: own records only (forced filter by resolved student_id)
 */
const listEnrollments = async (req, res) => {
    try {
        const { student_id, assignment_id, status } = req.query || {};

        // Validate filter params
        if (student_id !== undefined && student_id !== "" && !isValidPositiveInt(student_id)) {
            return res.status(400).json({
                success: false,
                message: "student_id filter must be a positive integer"
            });
        }

        if (assignment_id !== undefined && assignment_id !== "" && !isValidPositiveInt(assignment_id)) {
            return res.status(400).json({
                success: false,
                message: "assignment_id filter must be a positive integer"
            });
        }

        if (status !== undefined && status !== "" && !isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status filter. Allowed values: ACTIVE, INACTIVE"
            });
        }

        const filters = {};

        // STUDENT: always force own student_id, regardless of supplied filter
        if (req.user && req.user.role === "STUDENT") {
            const ownStudentId = await resolveStudentId(req.user.user_id);
            if (!ownStudentId) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: you may only view your own enrollment records"
                });
            }
            filters.student_id = ownStudentId;
        } else if (req.user && req.user.role === "FACULTY") {
            // FACULTY: scoped strictly to assigned subjects
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: active faculty profile required"
                });
            }
            if (assignment_id !== undefined && assignment_id !== "") {
                const { isOwner, assignment } = await verifyAssignmentOwnership(faculty.faculty_id, assignment_id);
                if (!assignment || !isOwner) {
                    return res.status(403).json({
                        success: false,
                        message: "Access denied: you cannot view enrollments for another faculty's subject"
                    });
                }
            }
            if (student_id !== undefined && student_id !== "") {
                filters.student_id = student_id;
            }
            filters.faculty_id = faculty.faculty_id;
        } else {
            // ADMIN: administrative oversight
            if (student_id !== undefined && student_id !== "") {
                filters.student_id = student_id;
            }
        }

        if (assignment_id !== undefined && assignment_id !== "") {
            filters.assignment_id = assignment_id;
        }

        if (status !== undefined && status !== "") {
            filters.status = status;
        }

        const enrollments = await enrollmentService.getAllEnrollments(filters);

        return res.status(200).json({
            success: true,
            count: enrollments.length,
            enrollments
        });
    } catch (error) {
        console.error("listEnrollments error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single enrollment by ID
 * GET /api/enrollments/:id
 *
 * - ADMIN: administrative oversight
 * - FACULTY: assigned subjects only (403 if belonging to another faculty's subject)
 * - STUDENT: own enrollment only
 */
const getEnrollmentById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid enrollment ID"
            });
        }

        const enrollment = await enrollmentService.getEnrollmentById(id);

        if (!enrollment) {
            return res.status(404).json({
                success: false,
                message: "Enrollment not found"
            });
        }

        // Authorization check: STUDENT may only view their own enrollment
        if (req.user && req.user.role === "STUDENT") {
            const ownStudentId = await resolveStudentId(req.user.user_id);
            if (!ownStudentId || enrollment.student_id !== ownStudentId) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: you may only view your own enrollment records"
                });
            }
        }

        // Authorization check: FACULTY may only view enrollments for their assigned subjects
        if (req.user && req.user.role === "FACULTY") {
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({
                    success: false,
                    message: "Access forbidden: active faculty profile required"
                });
            }
            if (Number(enrollment.faculty_id) !== Number(faculty.faculty_id)) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you may only view enrollments for your assigned subjects"
                });
            }
        }

        return res.status(200).json({
            success: true,
            enrollment
        });
    } catch (error) {
        console.error("getEnrollmentById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new enrollment
 * POST /api/enrollments
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 */
const createEnrollment = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: student enrollment is a faculty-owned academic operation"
            });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        // Disallow internal/immutable fields
        if (req.body && req.body.enrollment_id !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify enrollment_id"
            });
        }

        if (req.body && req.body.created_at !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify created_at"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const { student_id, assignment_id, enrolled_on, status } = req.body || {};

        // 1. Validate student_id
        if (student_id === undefined || student_id === null || !isValidPositiveInt(student_id)) {
            return res.status(400).json({
                success: false,
                message: "student_id is required and must be a positive integer"
            });
        }

        // 2. Validate assignment_id
        if (assignment_id === undefined || assignment_id === null || !isValidPositiveInt(assignment_id)) {
            return res.status(400).json({
                success: false,
                message: "assignment_id is required and must be a positive integer"
            });
        }

        // 3. Verify Faculty Ownership over the assignment
        const { isOwner, assignment } = await verifyAssignmentOwnership(faculty.faculty_id, assignment_id);
        if (!assignment) {
            return res.status(404).json({
                success: false,
                message: "Referenced faculty subject assignment does not exist"
            });
        }
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only enroll students into your assigned subjects"
            });
        }

        // 4. Validate enrolled_on
        if (enrolled_on === undefined || enrolled_on === null || enrolled_on === "") {
            return res.status(400).json({
                success: false,
                message: "enrolled_on is required"
            });
        }
        if (!isValidDate(enrolled_on)) {
            return res.status(400).json({
                success: false,
                message: "Invalid enrolled_on date. Expected format: YYYY-MM-DD with a valid calendar date"
            });
        }

        // 5. Validate optional status
        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status value. Allowed values: ACTIVE, INACTIVE"
                });
            }
        }

        const newEnrollment = await enrollmentService.createEnrollment({
            student_id,
            assignment_id,
            enrolled_on,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        return res.status(201).json({
            success: true,
            message: "Enrollment created successfully",
            enrollment: newEnrollment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Student is already enrolled in this faculty subject assignment"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            return res.status(404).json({
                success: false,
                message: "Referenced student or faculty subject assignment does not exist"
            });
        }

        console.error("createEnrollment error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing enrollment
 * PUT /api/enrollments/:id
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 */
const updateEnrollment = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: student enrollment modification is a faculty-owned academic operation"
            });
        }

        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid enrollment ID"
            });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        // Verify existing enrollment exists and belongs to authenticated faculty
        const existingEnrollment = await enrollmentService.getEnrollmentById(id);
        if (!existingEnrollment) {
            return res.status(404).json({
                success: false,
                message: "Enrollment not found"
            });
        }
        if (Number(existingEnrollment.faculty_id) !== Number(faculty.faculty_id)) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only update enrollments for your assigned subjects"
            });
        }

        // Disallow internal/immutable fields
        if (req.body && req.body.enrollment_id !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify or modify enrollment_id"
            });
        }

        if (req.body && req.body.created_at !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify created_at"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const { student_id, assignment_id, enrolled_on, status } = req.body || {};

        // Verify at least one recognised field is provided
        if (
            student_id === undefined &&
            assignment_id === undefined &&
            enrolled_on === undefined &&
            status === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one valid field must be provided for update"
            });
        }

        const updateData = {};

        // 1. Validate student_id
        if (student_id !== undefined) {
            if (!isValidPositiveInt(student_id)) {
                return res.status(400).json({
                    success: false,
                    message: "student_id must be a positive integer"
                });
            }
            updateData.student_id = parseInt(student_id, 10);
        }

        // 2. Validate assignment_id
        if (assignment_id !== undefined) {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({
                    success: false,
                    message: "assignment_id must be a positive integer"
                });
            }
            // Verify new assignment belongs to this authenticated faculty
            const { isOwner: newIsOwner, assignment: newAssignment } = await verifyAssignmentOwnership(faculty.faculty_id, assignment_id);
            if (!newAssignment) {
                return res.status(404).json({
                    success: false,
                    message: "Referenced faculty subject assignment does not exist"
                });
            }
            if (!newIsOwner) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you cannot reassign an enrollment to a subject not assigned to you"
                });
            }
            updateData.assignment_id = parseInt(assignment_id, 10);
        }

        // 3. Validate enrolled_on
        if (enrolled_on !== undefined) {
            if (!enrolled_on || enrolled_on === "") {
                return res.status(400).json({
                    success: false,
                    message: "enrolled_on cannot be empty"
                });
            }
            if (!isValidDate(enrolled_on)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid enrolled_on date. Expected format: YYYY-MM-DD with a valid calendar date"
                });
            }
            updateData.enrolled_on = String(enrolled_on).trim();
        }

        // 4. Validate status
        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status value. Allowed values: ACTIVE, INACTIVE"
                });
            }
            updateData.status = status.trim().toUpperCase();
        }

        const updatedEnrollment = await enrollmentService.updateEnrollment(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Enrollment updated successfully",
            enrollment: updatedEnrollment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Student is already enrolled in this faculty subject assignment"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            return res.status(404).json({
                success: false,
                message: "Referenced student or faculty subject assignment does not exist"
            });
        }

        console.error("updateEnrollment error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update enrollment status (ACTIVE / INACTIVE)
 * PATCH /api/enrollments/:id/status
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 */
const updateEnrollmentStatus = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: student enrollment status modification is a faculty-owned academic operation"
            });
        }

        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid enrollment ID"
            });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        // Verify existing enrollment exists and belongs to authenticated faculty
        const existingEnrollment = await enrollmentService.getEnrollmentById(id);
        if (!existingEnrollment) {
            return res.status(404).json({
                success: false,
                message: "Enrollment not found"
            });
        }
        if (Number(existingEnrollment.faculty_id) !== Number(faculty.faculty_id)) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only update enrollments for your assigned subjects"
            });
        }

        const { status } = req.body || {};

        if (status === undefined || status === null || typeof status !== "string" || !status.trim()) {
            return res.status(400).json({
                success: false,
                message: "Status is required"
            });
        }

        if (!isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status value. Allowed values: ACTIVE, INACTIVE"
            });
        }

        const updatedEnrollment = await enrollmentService.updateEnrollmentStatus(id, status);

        return res.status(200).json({
            success: true,
            message: "Enrollment status updated successfully",
            enrollment: updatedEnrollment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateEnrollmentStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listEnrollments,
    getEnrollmentById,
    createEnrollment,
    updateEnrollment,
    updateEnrollmentStatus
};
