const departmentService = require("../services/departmentService");
const auditLogService = require("../services/auditLogService");
const { isValidId } = require("../utils/validators");

/**
 * Validate department status
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return departmentService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List departments
 * GET /api/departments
 */
const listDepartments = async (req, res) => {
    try {
        const departments = await departmentService.getAllDepartments();
        return res.status(200).json({
            success: true,
            count: departments.length,
            departments
        });
    } catch (error) {
        console.error("listDepartments error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get a single department by ID
 * GET /api/departments/:id
 */
const getDepartmentById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid department ID"
            });
        }

        const department = await departmentService.getDepartmentById(id);

        if (!department) {
            return res.status(404).json({
                success: false,
                message: "Department not found"
            });
        }

        return res.status(200).json({
            success: true,
            department
        });
    } catch (error) {
        console.error("getDepartmentById error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new department
 * POST /api/departments
 */
const createDepartment = async (req, res) => {
    try {
        // Disallow direct provision of internal/immutable fields
        if (req.body && (req.body.department_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Cannot specify department_id or created_at"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
            department_name,
            department_code,
            status
        } = req.body || {};

        // 1. Validate required fields
        if (!department_name || typeof department_name !== "string" || !department_name.trim()) {
            return res.status(400).json({
                success: false,
                message: "department_name is required"
            });
        }
        if (department_name.trim().length > 100) {
            return res.status(400).json({
                success: false,
                message: "department_name cannot exceed 100 characters"
            });
        }

        if (!department_code || typeof department_code !== "string" || !department_code.trim()) {
            return res.status(400).json({
                success: false,
                message: "department_code is required"
            });
        }
        if (department_code.trim().length > 20) {
            return res.status(400).json({
                success: false,
                message: "department_code cannot exceed 20 characters"
            });
        }

        // 2. Validate optional fields
        if (status !== undefined && status !== null) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${departmentService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const newDepartment = await departmentService.createDepartment({
            department_name,
            department_code,
            status: status ? status.trim().toUpperCase() : "ACTIVE"
        });

        try {
            await auditLogService.createAuditLog({
                user_id: req.user.user_id,
                action: "CREATE",
                entity_type: "DEPARTMENT",
                entity_id: newDepartment.department_id,
                details: {
                    department_name: newDepartment.department_name,
                    department_code: newDepartment.department_code,
                    status: newDepartment.status
                }
            });
        } catch (auditErr) {
            console.error("Audit logging error in createDepartment:", auditErr.message);
        }

        return res.status(201).json({
            success: true,
            message: "Department created successfully",
            department: newDepartment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_departments_name") || error.message.includes("department_name")) {
                return res.status(409).json({
                    success: false,
                    message: "Department name already in use"
                });
            }
            if (error.message.includes("uq_departments_code") || error.message.includes("department_code")) {
                return res.status(409).json({
                    success: false,
                    message: "Department code already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for department record"
            });
        }

        console.error("createDepartment error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing department
 * PUT /api/departments/:id
 */
const updateDepartment = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid department ID"
            });
        }

        // Disallow direct modification of internal/immutable fields
        if (req.body && (req.body.department_id !== undefined || req.body.created_at !== undefined)) {
            return res.status(400).json({
                success: false,
                message: "Modification of department_id or created_at is not permitted"
            });
        }

        if (req.body && req.body.password_hash !== undefined) {
            return res.status(400).json({
                success: false,
                message: "Directly providing password_hash is not permitted"
            });
        }

        const {
            department_name,
            department_code,
            status
        } = req.body || {};

        // Verify that at least one field is provided for update
        const hasUpdatableField = [
            department_name,
            department_code,
            status
        ].some((val) => val !== undefined);

        if (!hasUpdatableField) {
            return res.status(400).json({
                success: false,
                message: "At least one valid department field must be provided for update"
            });
        }

        // Validate provided fields
        if (department_name !== undefined) {
            if (typeof department_name !== "string" || !department_name.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "department_name cannot be empty"
                });
            }
            if (department_name.trim().length > 100) {
                return res.status(400).json({
                    success: false,
                    message: "department_name cannot exceed 100 characters"
                });
            }
        }

        if (department_code !== undefined) {
            if (typeof department_code !== "string" || !department_code.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "department_code cannot be empty"
                });
            }
            if (department_code.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "department_code cannot exceed 20 characters"
                });
            }
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid status. Allowed statuses: ${departmentService.VALID_STATUSES.join(", ")}`
                });
            }
        }

        const updateData = {};
        if (department_name !== undefined) updateData.department_name = department_name;
        if (department_code !== undefined) updateData.department_code = department_code;
        if (status !== undefined) updateData.status = status;

        const updatedDepartment = await departmentService.updateDepartment(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Department updated successfully",
            department: updatedDepartment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            if (error.message.includes("uq_departments_name") || error.message.includes("department_name")) {
                return res.status(409).json({
                    success: false,
                    message: "Department name already in use"
                });
            }
            if (error.message.includes("uq_departments_code") || error.message.includes("department_code")) {
                return res.status(409).json({
                    success: false,
                    message: "Department code already in use"
                });
            }
            return res.status(409).json({
                success: false,
                message: "Duplicate entry for department record"
            });
        }

        console.error("updateDepartment error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update department status
 * PATCH /api/departments/:id/status
 */
const updateDepartmentStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid department ID"
            });
        }

        const { status } = req.body || {};

        if (!status || typeof status !== "string" || !status.trim()) {
            return res.status(400).json({
                success: false,
                message: "status is required"
            });
        }

        if (!isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status. Allowed statuses: ${departmentService.VALID_STATUSES.join(", ")}`
            });
        }

        const updatedDepartment = await departmentService.updateDepartmentStatus(id, status);

        return res.status(200).json({
            success: true,
            message: "Department status updated successfully",
            department: updatedDepartment
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }

        console.error("updateDepartmentStatus error:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listDepartments,
    getDepartmentById,
    createDepartment,
    updateDepartment,
    updateDepartmentStatus
};
