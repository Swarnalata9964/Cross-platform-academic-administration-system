const courseService = require("../services/courseService");
const auditLogService = require("../services/auditLogService");
const { isValidId, isValidPositiveInt } = require("../utils/validators");

/**
 * Validate course status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return courseService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List courses
 * GET /api/courses
 */
const listCourses = async (req, res) => {
    try {
        const courses = await courseService.getAllCourses();
        return res.status(200).json({
            success: true,
            count: courses.length,
            courses
        });
    } catch (error) {
        console.error("listCourses error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single course by ID
 * GET /api/courses/:id
 */
const getCourseById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid course ID"
            });
        }

        const course = await courseService.getCourseById(id);

        if (!course) {
            return res.status(404).json({
                success: false,
                message: "Course not found"
            });
        }

        return res.status(200).json({
            success: true,
            course
        });
    } catch (error) {
        console.error("getCourseById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new course
 * POST /api/courses
 */
const createCourse = async (req, res) => {
    try {
        // Disallow direct provision of internal/immutable fields
        if (req.body && (req.body.course_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify course_id or created_at"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
            department_id,
            course_name,
            course_code,
            duration_years,
            status
        } = req.body || {};

        // 1. Validate required fields
        if (department_id === undefined || department_id === null || !isValidPositiveInt(department_id)) {
            return res.status(400).json({
                success: false,
                message: "department_id is required and must be a positive integer"
            });
        }

        if (!course_name || typeof course_name !== "string" || !course_name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Course name is required"
            });
        }
        if (course_name.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: "Course name cannot exceed 100 characters"
            });
        }

        if (!course_code || typeof course_code !== "string" || !course_code.trim()) {
            return res.status(400).json({
                success: false,
                message: "Course code is required"
            });
        }
        if (course_code.trim().length > 20) {
            return res.status(400).json({
                success: false,
                message: "Course code cannot exceed 20 characters"
            });
        }

        if (duration_years === undefined || duration_years === null || !isValidPositiveInt(duration_years)) {
            return res.status(400).json({
                success: false,
                message: "duration_years is required and must be a positive integer"
            });
        }

        // 2. Validate optional fields
        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${courseService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const newCourse = await courseService.createCourse({
            department_id,
            course_name,
            course_code,
            duration_years,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "CREATE",
                entity_type: "COURSE",
                entity_id: newCourse.course_id,
                details: {
                    course_code: newCourse.course_code,
                    course_name: newCourse.course_name
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in createCourse:", auditErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "Course created successfully",
            course: newCourse
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_courses_code") || error.message.includes("course_code")) {
                return res.status(409).json({
                    success: false,
                    message: "Course code already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for course record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_courses_department")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced department does not exist"
                });
            }
        }

        console.error("createCourse error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing course
 * PUT /api/courses/:id
 */
const updateCourse = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid course ID"
            });
        }

        // Disallow direct modification of internal/immutable fields
        if (req.body && (req.body.course_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Modification of course_id or created_at is not permitted"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
            department_id,
            course_name,
            course_code,
            duration_years,
            status
        } = req.body || {};

        // Verify that at least one field is provided for update
        const hasUpdatableField = [
            department_id,
            course_name,
            course_code,
            duration_years,
            status
        ].some((val) => val !== undefined);

        if (!hasUpdatableField) {
            return res.status(400).json({
                success: false,
                message: "At least one valid course field must be provided for update"
            });
        }

        // Validate provided fields
        if (department_id !== undefined) {
            if (!isValidPositiveInt(department_id)) {
                return res.status(400).json({
                    success: false,
                    message: "department_id must be a positive integer"
                });
            }
        }

        if (course_name !== undefined) {
            if (typeof course_name !== "string" || !course_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Course name cannot be empty"
                });
            }
            if (course_name.trim().length > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Course name cannot exceed 100 characters"
                });
            }
        }

        if (course_code !== undefined) {
            if (typeof course_code !== "string" || !course_code.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Course code cannot be empty"
                });
            }
            if (course_code.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Course code cannot exceed 20 characters"
                });
            }
        }

        if (duration_years !== undefined) {
            if (!isValidPositiveInt(duration_years)) {
                return res.status(400).json({
                    success: false,
                    message: "duration_years must be a positive integer"
                });
            }
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${courseService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const updateData = {};
        if (department_id !== undefined) updateData.department_id = department_id;
        if (course_name !== undefined) updateData.course_name = course_name;
        if (course_code !== undefined) updateData.course_code = course_code;
        if (duration_years !== undefined) updateData.duration_years = duration_years;
        if (status !== undefined) updateData.status = status;

        const updatedCourse = await courseService.updateCourse(id, updateData);

        try {
            const auditDetails = {};
            if (updateData.course_name !== undefined) auditDetails.course_name = updatedCourse.course_name;
            if (updateData.course_code !== undefined) auditDetails.course_code = updatedCourse.course_code;
            if (updateData.status !== undefined) auditDetails.status = updatedCourse.status;
            if (updateData.department_id !== undefined) auditDetails.department_id = updatedCourse.department_id;
            if (updateData.duration_years !== undefined) auditDetails.duration_years = updatedCourse.duration_years;

            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "UPDATE",
                entity_type: "COURSE",
                entity_id: updatedCourse.course_id,
                details: auditDetails
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateCourse:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Course updated successfully",
            course: updatedCourse
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_courses_code") || error.message.includes("course_code")) {
                return res.status(409).json({
                    success: false,
                    message: "Course code already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for course record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_courses_department")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced department does not exist"
                });
            }
        }

        console.error("updateCourse error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update course status
 * PATCH /api/courses/:id/status
 */
const updateCourseStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid course ID"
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
                message: `Invalid status. Allowed statuses: ${courseService.VALID_STATUSES.join(", ")}`
            });
        }

        const updatedCourse = await courseService.updateCourseStatus(id, status);

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "STATUS_CHANGE",
                entity_type: "COURSE",
                entity_id: updatedCourse.course_id,
                details: {
                    status: updatedCourse.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in updateCourseStatus:", auditErr.message);
        }

        return res.status(200).json({
            success: true,
            message: "Course status updated successfully",
            course: updatedCourse
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateCourseStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listCourses,
    getCourseById,
    createCourse,
    updateCourse,
    updateCourseStatus
};
