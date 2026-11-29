const facultySubjectService = require("../services/facultySubjectService");
const { isValidId } = require("../utils/validators");

/**
 * Validate positive integer value
 * @param {any} val
 * @returns {boolean}
 */
const isValidPositiveInt = (val) => {
    if (val === undefined || val === null || val === "") return false;
    const num = Number(val);
    return Number.isInteger(num) && num > 0;
};

/**
 * Validate assignment status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return facultySubjectService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List faculty subject assignments with optional filters
 * GET /api/faculty-subjects
 */
const listFacultySubjects = async (req, res) => {
    try {
        const { faculty_id, subject_id, academic_year, section, status } = req.query || {};

        if (faculty_id !== undefined && faculty_id !== "" && !isValidPositiveInt(faculty_id)) {
            return res.status(400).json({
                success: false,
                message: "faculty_id filter must be a positive integer"
            });
        }

        if (subject_id !== undefined && subject_id !== "" && !isValidPositiveInt(subject_id)) {
            return res.status(400).json({
                success: false,
                message: "subject_id filter must be a positive integer"
            });
        }

        if (status !== undefined && status !== "" && !isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status filter. Allowed values: ACTIVE, INACTIVE"
            });
        }

        const assignments = await facultySubjectService.getAllFacultySubjects({
            faculty_id,
            subject_id,
            academic_year,
            section,
            status
        });

        return res.status(200).json({
            success: true,
            count: assignments.length,
            assignments
        });
    } catch (error) {
        console.error("listFacultySubjects error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single faculty subject assignment by ID
 * GET /api/faculty-subjects/:id
 */
const getFacultySubjectById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid assignment ID"
            });
        }

        const assignment = await facultySubjectService.getFacultySubjectById(id);

        if (!assignment) {
            return res.status(404).json({
                success: false,
                message: "Faculty subject assignment not found"
            });
        }

        return res.status(200).json({
            success: true,
            assignment
        });
    } catch (error) {
        console.error("getFacultySubjectById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new faculty subject assignment
 * POST /api/faculty-subjects
 */
const createFacultySubject = async (req, res) => {
    try {
        // Disallow direct provision of internal/immutable fields
        if (req.body && req.body.assignment_id !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify assignment_id"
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

        const {
            faculty_id,
            subject_id,
            academic_year,
            section,
            status
        } = req.body || {};

        // 1. Validate required fields
        if (faculty_id === undefined || faculty_id === null || !isValidPositiveInt(faculty_id)) {
            return res.status(400).json({
                success: false,
                message: "faculty_id is required and must be a positive integer"
            });
        }

        if (subject_id === undefined || subject_id === null || !isValidPositiveInt(subject_id)) {
            return res.status(400).json({
                success: false,
                message: "subject_id is required and must be a positive integer"
            });
        }

        if (!academic_year || typeof academic_year !== "string" || !academic_year.trim()) {
            return res.status(400).json({
                success: false,
                message: "Academic year is required"
            });
        }
        if (academic_year.trim().length > 20) {
            return res.status(400).json({
                success: false,
                message: "Academic year cannot exceed 20 characters"
            });
        }

        if (!section || typeof section !== "string" || !section.trim()) {
            return res.status(400).json({
                success: false,
                message: "Section is required"
            });
        }
        if (section.trim().length > 20) {
            return res.status(400).json({
                success: false,
                message: "Section cannot exceed 20 characters"
            });
        }

        // 2. Validate status if provided
        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status value. Allowed values: ACTIVE, INACTIVE"
                });
            }
        }

        const newAssignment = await facultySubjectService.createFacultySubject({
            faculty_id,
            subject_id,
            academic_year,
            section,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        return res.status(201).json({
            success: true,
            message: "Faculty subject assignment created successfully",
            assignment: newAssignment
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
                message: "Faculty subject assignment already exists for this faculty, subject, academic year, and section"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            return res.status(404).json({
                success: false,
                message: "Referenced faculty or subject does not exist"
            });
        }

        console.error("createFacultySubject error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing faculty subject assignment
 * PUT /api/faculty-subjects/:id
 */
const updateFacultySubject = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid assignment ID"
            });
        }

        if (req.body && req.body.assignment_id !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify or modify assignment_id"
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

        const {
            faculty_id,
            subject_id,
            academic_year,
            section,
            status
        } = req.body || {};

        // Validate that at least one field is provided
        if (
            faculty_id === undefined &&
            subject_id === undefined &&
            academic_year === undefined &&
            section === undefined &&
            status === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: "At least one valid field must be provided for update"
            });
        }

        const updateData = {};

        // 1. faculty_id validation
        if (faculty_id !== undefined) {
            if (!isValidPositiveInt(faculty_id)) {
                return res.status(400).json({
                    success: false,
                    message: "faculty_id must be a positive integer"
                });
            }
            updateData.faculty_id = parseInt(faculty_id, 10);
        }

        // 2. subject_id validation
        if (subject_id !== undefined) {
            if (!isValidPositiveInt(subject_id)) {
                return res.status(400).json({
                    success: false,
                    message: "subject_id must be a positive integer"
                });
            }
            updateData.subject_id = parseInt(subject_id, 10);
        }

        // 3. academic_year validation
        if (academic_year !== undefined) {
            if (typeof academic_year !== "string" || !academic_year.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Academic year cannot be empty"
                });
            }
            if (academic_year.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Academic year cannot exceed 20 characters"
                });
            }
            updateData.academic_year = academic_year.trim();
        }

        // 4. section validation
        if (section !== undefined) {
            if (typeof section !== "string" || !section.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Section cannot be empty"
                });
            }
            if (section.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Section cannot exceed 20 characters"
                });
            }
            updateData.section = section.trim();
        }

        // 5. status validation
        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status value. Allowed values: ACTIVE, INACTIVE"
                });
            }
            updateData.status = status.trim().toUpperCase();
        }

        const updatedAssignment = await facultySubjectService.updateFacultySubject(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Faculty subject assignment updated successfully",
            assignment: updatedAssignment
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
                message: "Faculty subject assignment already exists for this faculty, subject, academic year, and section"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            return res.status(404).json({
                success: false,
                message: "Referenced faculty or subject does not exist"
            });
        }

        console.error("updateFacultySubject error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update faculty subject assignment status (ACTIVE / INACTIVE)
 * PATCH /api/faculty-subjects/:id/status
 */
const updateFacultySubjectStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid assignment ID"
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

        const updatedAssignment = await facultySubjectService.updateFacultySubjectStatus(id, status);

        return res.status(200).json({
            success: true,
            message: "Faculty subject assignment status updated successfully",
            assignment: updatedAssignment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateFacultySubjectStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listFacultySubjects,
    getFacultySubjectById,
    createFacultySubject,
    updateFacultySubject,
    updateFacultySubjectStatus
};
