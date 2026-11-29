const subjectService = require("../services/subjectService");
const { isValidId, isValidPositiveInt } = require("../utils/validators");

/**
 * Validate subject status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return subjectService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List subjects
 * GET /api/subjects
 */
const listSubjects = async (req, res) => {
    try {
        const subjects = await subjectService.getAllSubjects();
        return res.status(200).json({
            success: true,
            count: subjects.length,
            subjects
        });
    } catch (error) {
        console.error("listSubjects error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single subject by ID
 * GET /api/subjects/:id
 */
const getSubjectById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid subject ID"
            });
        }

        const subject = await subjectService.getSubjectById(id);

        if (!subject) {
            return res.status(404).json({
                success: false,
                message: "Subject not found"
            });
        }

        return res.status(200).json({
            success: true,
            subject
        });
    } catch (error) {
        console.error("getSubjectById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new subject
 * POST /api/subjects
 */
const createSubject = async (req, res) => {
    try {
        // Disallow direct provision of internal/immutable fields
        if (req.body && req.body.subject_id !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify subject_id"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
            course_id,
            subject_code,
            subject_name,
            semester,
            credits,
            status
        } = req.body || {};

        // 1. Validate required fields
        if (course_id === undefined || course_id === null || !isValidPositiveInt(course_id)) {
            return res.status(400).json({
                success: false,
                message: "course_id is required and must be a positive integer"
            });
        }

        if (!subject_code || typeof subject_code !== "string" || !subject_code.trim()) {
            return res.status(400).json({
                success: false,
                message: "Subject code is required"
            });
        }
        if (subject_code.trim().length > 20) {
            return res.status(400).json({
                success: false,
                message: "Subject code cannot exceed 20 characters"
            });
        }

        if (!subject_name || typeof subject_name !== "string" || !subject_name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Subject name is required"
            });
        }
        if (subject_name.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: "Subject name cannot exceed 100 characters"
            });
        }

        if (semester === undefined || semester === null || !isValidPositiveInt(semester)) {
            return res.status(400).json({
                success: false,
                message: "semester is required and must be a positive integer"
            });
        }

        if (credits === undefined || credits === null || !isValidPositiveInt(credits)) {
            return res.status(400).json({
                success: false,
                message: "credits is required and must be a positive integer"
            });
        }

        // 2. Validate optional fields
        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${subjectService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const newSubject = await subjectService.createSubject({
            course_id,
            subject_code,
            subject_name,
            semester,
            credits,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        return res.status(201).json({
            success: true,
            message: "Subject created successfully",
            subject: newSubject
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_subjects_code") || error.message.includes("subject_code")) {
                return res.status(409).json({
                    success: false,
                    message: "Subject code already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for subject record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_subjects_course")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced course does not exist"
                });
            }
        }

        console.error("createSubject error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing subject
 * PUT /api/subjects/:id
 */
const updateSubject = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid subject ID"
            });
        }

        // Disallow direct modification of internal fields
        if (req.body && req.body.subject_id !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Modification of subject_id is not permitted"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
            course_id,
            subject_code,
            subject_name,
            semester,
            credits,
            status
        } = req.body || {};

        // Verify that at least one field is provided for update
        const hasUpdatableField = [
            course_id,
            subject_code,
            subject_name,
            semester,
            credits,
            status
        ].some((val) => val !== undefined);

        if (!hasUpdatableField) {
            return res.status(400).json({
                success: false,
                message: "At least one valid subject field must be provided for update"
            });
        }

        // Validate provided fields
        if (course_id !== undefined) {
            if (!isValidPositiveInt(course_id)) {
                return res.status(400).json({
                    success: false,
                    message: "course_id must be a positive integer"
                });
            }
        }

        if (subject_code !== undefined) {
            if (typeof subject_code !== "string" || !subject_code.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Subject code cannot be empty"
                });
            }
            if (subject_code.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Subject code cannot exceed 20 characters"
                });
            }
        }

        if (subject_name !== undefined) {
            if (typeof subject_name !== "string" || !subject_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Subject name cannot be empty"
                });
            }
            if (subject_name.trim().length > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Subject name cannot exceed 100 characters"
                });
            }
        }

        if (semester !== undefined) {
            if (!isValidPositiveInt(semester)) {
                return res.status(400).json({
                    success: false,
                    message: "semester must be a positive integer"
                });
            }
        }

        if (credits !== undefined) {
            if (!isValidPositiveInt(credits)) {
                return res.status(400).json({
                    success: false,
                    message: "credits must be a positive integer"
                });
            }
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${subjectService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const updateData = {};
        if (course_id !== undefined) updateData.course_id = course_id;
        if (subject_code !== undefined) updateData.subject_code = subject_code;
        if (subject_name !== undefined) updateData.subject_name = subject_name;
        if (semester !== undefined) updateData.semester = semester;
        if (credits !== undefined) updateData.credits = credits;
        if (status !== undefined) updateData.status = status;

        const updatedSubject = await subjectService.updateSubject(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Subject updated successfully",
            subject: updatedSubject
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_subjects_code") || error.message.includes("subject_code")) {
                return res.status(409).json({
                    success: false,
                    message: "Subject code already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for subject record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_subjects_course")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced course does not exist"
                });
            }
        }

        console.error("updateSubject error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update subject status
 * PATCH /api/subjects/:id/status
 */
const updateSubjectStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid subject ID"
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
                message: `Invalid status. Allowed statuses: ${subjectService.VALID_STATUSES.join(", ")}`
            });
        }

        const updatedSubject = await subjectService.updateSubjectStatus(id, status);

        return res.status(200).json({
            success: true,
            message: "Subject status updated successfully",
            subject: updatedSubject
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateSubjectStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listSubjects,
    getSubjectById,
    createSubject,
    updateSubject,
    updateSubjectStatus
};
