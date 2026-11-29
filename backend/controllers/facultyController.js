const facultyService = require("../services/facultyService");
const { isValidId, isValidPositiveInt, isValidDate } = require("../utils/validators");

/**
 * Validate faculty status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return facultyService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List faculty records
 * GET /api/faculty
 */
const listFaculty = async (req, res) => {
    try {
        const faculty = await facultyService.getAllFaculty();
        return res.status(200).json({
            success: true,
            count: faculty.length,
            faculty
        });
    } catch (error) {
        console.error("listFaculty error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single faculty record by ID
 * GET /api/faculty/:id
 */
const getFacultyById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid faculty ID"
            });
        }

        const faculty = await facultyService.getFacultyById(id);

        if (!faculty) {
            return res.status(404).json({
                success: false,
                message: "Faculty not found"
            });
        }

        return res.status(200).json({
            success: true,
            faculty
        });
    } catch (error) {
        console.error("getFacultyById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new faculty record
 * POST /api/faculty
 */
const createFaculty = async (req, res) => {
    try {
        // Disallow direct provision of internal/immutable fields
        if (req.body && (req.body.faculty_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify faculty_id or created_at"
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
            employee_id,
            first_name,
            last_name,
            phone,
            department_id,
            designation,
            date_of_joining,
            status
        } = req.body || {};

        // 1. Validate required fields
        if (user_id === undefined || user_id === null || !isValidPositiveInt(user_id)) {
            return res.status(400).json({
                success: false,
                message: "user_id is required and must be a positive integer"
            });
        }

        if (!employee_id || typeof employee_id !== "string" || !employee_id.trim()) {
            return res.status(400).json({
                success: false,
                message: "Employee ID is required"
            });
        }
        if (employee_id.trim().length > 30) {
            return res.status(400).json({
                success: false,
                message: "Employee ID cannot exceed 30 characters"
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

        if (department_id === undefined || department_id === null || !isValidPositiveInt(department_id)) {
            return res.status(400).json({
                success: false,
                message: "department_id is required and must be a positive integer"
            });
        }

        if (!designation || typeof designation !== "string" || !designation.trim()) {
            return res.status(400).json({
                success: false,
                message: "Designation is required"
            });
        }
        if (designation.trim().length > 50) {
            return res.status(400).json({
                success: false,
                message: "Designation cannot exceed 50 characters"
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

        if (phone !== undefined && phone !== null) {
            if (typeof phone !== "string" || phone.trim().length > 15) {
                return res.status(400).json({
                    success: false,
                    message: "Phone must be a string up to 15 characters"
                });
            }
        }

        if (date_of_joining !== undefined && date_of_joining !== null && date_of_joining !== "") {
            if (!isValidDate(date_of_joining)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date_of_joining format. Expected YYYY-MM-DD"
                });
            }
        }

        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${facultyService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const newFaculty = await facultyService.createFaculty({
            user_id,
            employee_id,
            first_name,
            last_name,
            phone,
            department_id,
            designation,
            date_of_joining: date_of_joining || null,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        return res.status(201).json({
            success: true,
            message: "Faculty created successfully",
            faculty: newFaculty
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_faculty_user_id") || error.message.includes("user_id")) {
                return res.status(409).json({
                    success: false,
                    message: "User ID is already associated with an existing faculty member"
                });
            }
            if (error.message.includes("uq_faculty_employee_id") || error.message.includes("employee_id")) {
                return res.status(409).json({
                    success: false,
                    message: "Employee ID already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for faculty record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_faculty_user")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced user does not exist"
                });
            }
            if (error.message.includes("fk_faculty_department")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced department does not exist"
                });
            }
        }

        console.error("createFaculty error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing faculty record
 * PUT /api/faculty/:id
 */
const updateFaculty = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid faculty ID"
            });
        }

        // Disallow direct modification of internal/immutable fields
        if (req.body && (req.body.faculty_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Modification of faculty_id or created_at is not permitted"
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
            employee_id,
            first_name,
            last_name,
            phone,
            department_id,
            designation,
            date_of_joining,
            status
        } = req.body || {};

        // Verify that at least one field is provided for update
        const hasUpdatableField = [
            user_id,
            employee_id,
            first_name,
            last_name,
            phone,
            department_id,
            designation,
            date_of_joining,
            status
        ].some((val) => val !== undefined);

        if (!hasUpdatableField) {
            return res.status(400).json({
                success: false,
                message: "At least one valid faculty field must be provided for update"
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

        if (employee_id !== undefined) {
            if (typeof employee_id !== "string" || !employee_id.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Employee ID cannot be empty"
                });
            }
            if (employee_id.trim().length > 30) {
                return res.status(400).json({
                    success: false,
                    message: "Employee ID cannot exceed 30 characters"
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

        if (department_id !== undefined) {
            if (!isValidPositiveInt(department_id)) {
                return res.status(400).json({
                    success: false,
                    message: "department_id must be a positive integer"
                });
            }
        }

        if (designation !== undefined) {
            if (typeof designation !== "string" || !designation.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Designation cannot be empty"
                });
            }
            if (designation.trim().length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Designation cannot exceed 50 characters"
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

        if (phone !== undefined && phone !== null) {
            if (typeof phone !== "string" || phone.trim().length > 15) {
                return res.status(400).json({
                    success: false,
                    message: "Phone must be a string up to 15 characters"
                });
            }
        }

        if (date_of_joining !== undefined && date_of_joining !== null && date_of_joining !== "") {
            if (!isValidDate(date_of_joining)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid date_of_joining format. Expected YYYY-MM-DD"
                });
            }
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${facultyService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const updateData = {};
        if (user_id !== undefined) updateData.user_id = user_id;
        if (employee_id !== undefined) updateData.employee_id = employee_id;
        if (first_name !== undefined) updateData.first_name = first_name;
        if (last_name !== undefined) updateData.last_name = last_name;
        if (phone !== undefined) updateData.phone = phone;
        if (department_id !== undefined) updateData.department_id = department_id;
        if (designation !== undefined) updateData.designation = designation;
        if (date_of_joining !== undefined) updateData.date_of_joining = date_of_joining || null;
        if (status !== undefined) updateData.status = status;

        const updatedFaculty = await facultyService.updateFaculty(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Faculty updated successfully",
            faculty: updatedFaculty
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_faculty_user_id") || error.message.includes("user_id")) {
                return res.status(409).json({
                    success: false,
                    message: "User ID is already associated with another faculty member"
                });
            }
            if (error.message.includes("uq_faculty_employee_id") || error.message.includes("employee_id")) {
                return res.status(409).json({
                    success: false,
                    message: "Employee ID already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for faculty record"
            });
        }

        if (error.code === "ER_NO_REFERENCED_ROW_2" || error.code === "ER_NO_REFERENCED_ROW") {
            if (error.message.includes("fk_faculty_user")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced user does not exist"
                });
            }
            if (error.message.includes("fk_faculty_department")) {
                return res.status(400).json({
                    success: false,
                    message: "Referenced department does not exist"
                });
            }
        }

        console.error("updateFaculty error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update faculty status
 * PATCH /api/faculty/:id/status
 */
const updateFacultyStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid faculty ID"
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
                message: `Invalid status. Allowed statuses: ${facultyService.VALID_STATUSES.join(", ")}`
            });
        }

        const updatedFaculty = await facultyService.updateFacultyStatus(id, status);

        return res.status(200).json({
            success: true,
            message: "Faculty status updated successfully",
            faculty: updatedFaculty
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateFacultyStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listFaculty,
    getFacultyById,
    createFaculty,
    updateFaculty,
    updateFacultyStatus
};
