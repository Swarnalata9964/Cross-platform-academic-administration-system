const examinationService = require("../services/examinationService");
const studentService = require("../services/studentService");
const facultyService = require("../services/facultyService");
const { isValidId, isValidDate, isValidTime } = require("../utils/validators");

/**
 * Validate positive integer value (from request body or query)
 * @param {*} val
 * @returns {boolean}
 */
const isValidPositiveInt = (val) => {
    if (val === undefined || val === null || val === "") return false;
    const num = Number(val);
    return Number.isInteger(num) && num > 0;
};

/**
 * Validate examination status ENUM value.
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return examinationService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * Resolve student_id for a given user_id (for STUDENT role ownership checks).
 * Returns null if no student record exists for this user.
 * @param {number} userId
 * @returns {Promise<number|null>}
 */
const resolveStudentId = async (userId) => {
    const student = await studentService.getStudentByUserId(userId);
    return student ? student.student_id : null;
};

/**
 * Resolve faculty_id for a given user_id (for FACULTY role ownership checks).
 * Returns null if no faculty record exists for this user.
 * @param {number} userId
 * @returns {Promise<number|null>}
 */
const resolveFacultyId = async (userId) => {
    const faculty = await facultyService.getFacultyByUserId(userId);
    return faculty ? faculty.faculty_id : null;
};

/**
 * List examination records
 * GET /api/examinations
 *
 * - ADMIN / FACULTY: all records (with optional filters)
 * - STUDENT: own records only (restricted to ACTIVE enrollments)
 */
const listExaminations = async (req, res) => {
    try {
        const {
            assignment_id,
            exam_type,
            exam_date,
            status,
            faculty_id,
            subject_id,
            academic_year,
            section,
            course_id
        } = req.query || {};

        // ---- Filter validation ----
        if (assignment_id !== undefined && assignment_id !== "") {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({ success: false, message: "assignment_id filter must be a positive integer" });
            }
        }
        if (faculty_id !== undefined && faculty_id !== "") {
            if (!isValidPositiveInt(faculty_id)) {
                return res.status(400).json({ success: false, message: "faculty_id filter must be a positive integer" });
            }
        }
        if (subject_id !== undefined && subject_id !== "") {
            if (!isValidPositiveInt(subject_id)) {
                return res.status(400).json({ success: false, message: "subject_id filter must be a positive integer" });
            }
        }
        if (course_id !== undefined && course_id !== "") {
            if (!isValidPositiveInt(course_id)) {
                return res.status(400).json({ success: false, message: "course_id filter must be a positive integer" });
            }
        }
        if (status !== undefined && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({ success: false, message: "Invalid status filter. Allowed: SCHEDULED, COMPLETED, CANCELLED" });
            }
        }
        if (exam_date !== undefined && exam_date !== "") {
            if (!isValidDate(exam_date)) {
                return res.status(400).json({ success: false, message: "Invalid exam_date filter. Expected valid YYYY-MM-DD" });
            }
        }
        if (exam_type !== undefined && exam_type !== "") {
            const trimmedType = String(exam_type).trim();
            if (trimmedType.length === 0 || trimmedType.length > 50) {
                return res.status(400).json({ success: false, message: "exam_type filter must be a non-empty string of up to 50 characters" });
            }
        }
        if (academic_year !== undefined && academic_year !== "") {
            if (typeof academic_year !== "string" || String(academic_year).trim().length === 0) {
                return res.status(400).json({ success: false, message: "academic_year filter must be a non-empty string" });
            }
        }
        if (section !== undefined && section !== "") {
            if (typeof section !== "string" || String(section).trim().length === 0) {
                return res.status(400).json({ success: false, message: "section filter must be a non-empty string" });
            }
        }

        const filters = {};
        if (assignment_id !== undefined && assignment_id !== "") filters.assignment_id = assignment_id;
        if (faculty_id !== undefined && faculty_id !== "") filters.faculty_id = faculty_id;
        if (subject_id !== undefined && subject_id !== "") filters.subject_id = subject_id;
        if (course_id !== undefined && course_id !== "") filters.course_id = course_id;
        if (status !== undefined && status !== "") filters.status = status;
        if (exam_date !== undefined && exam_date !== "") filters.exam_date = exam_date;
        if (exam_type !== undefined && exam_type !== "") filters.exam_type = exam_type;
        if (academic_year !== undefined && academic_year !== "") filters.academic_year = academic_year;
        if (section !== undefined && section !== "") filters.section = section;

        // STUDENT: enforce isolation — override with own ACTIVE enrollment restriction
        if (req.user.role === "STUDENT") {
            const ownStudentId = await resolveStudentId(req.user.user_id);
            if (!ownStudentId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no student profile found for this user" });
            }
            // Force isolation filter; any caller-supplied assignment_id is ignored
            delete filters.assignment_id;
            filters.student_id = ownStudentId;
        }

        const records = await examinationService.getAllExaminations(filters);

        return res.status(200).json({
            success: true,
            count: records.length,
            examinations: records
        });
    } catch (err) {
        console.error("listExaminations error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

/**
 * Get single examination record by ID
 * GET /api/examinations/:id
 *
 * - ADMIN / FACULTY: any record
 * - STUDENT: only if they have an ACTIVE enrollment for that assignment
 */
const getExaminationById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({ success: false, message: "Invalid examination ID" });
        }

        const record = await examinationService.getExaminationById(parseInt(id, 10));
        if (!record) {
            return res.status(404).json({ success: false, message: "Examination not found" });
        }

        // STUDENT ownership check
        if (req.user.role === "STUDENT") {
            const ownStudentId = await resolveStudentId(req.user.user_id);
            if (!ownStudentId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no student profile found for this user" });
            }
            const enrollment = await examinationService.getActiveEnrollmentForStudent(ownStudentId, record.assignment_id);
            if (!enrollment) {
                return res.status(403).json({ success: false, message: "Access forbidden: you may only view examinations for your enrolled subjects" });
            }
        }

        return res.status(200).json({ success: true, examination: record });
    } catch (err) {
        console.error("getExaminationById error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

/**
 * Create a new examination record
 * POST /api/examinations
 *
 * Accessible by ADMIN (unrestricted) and FACULTY (own assignment only).
 */
const createExamination = async (req, res) => {
    try {
        const body = req.body || {};

        // Block immutable / forbidden fields
        if (body.exam_id !== undefined) {
            return res.status(400).json({ success: false, message: "Cannot specify exam_id" });
        }
        if (body.created_at !== undefined) {
            return res.status(400).json({ success: false, message: "Cannot specify created_at" });
        }
        if (body.password_hash !== undefined) {
            return res.status(400).json({ success: false, message: "Directly providing password_hash is not permitted" });
        }

        const { assignment_id, exam_type, exam_date, start_time, max_marks, status } = body;

        // assignment_id
        if (assignment_id === undefined || assignment_id === null || assignment_id === "") {
            return res.status(400).json({ success: false, message: "assignment_id is required" });
        }
        if (!isValidPositiveInt(assignment_id)) {
            return res.status(400).json({ success: false, message: "assignment_id must be a positive integer" });
        }

        // exam_type
        if (exam_type === undefined || exam_type === null || exam_type === "") {
            return res.status(400).json({ success: false, message: "exam_type is required" });
        }
        if (typeof exam_type !== "string" && typeof exam_type !== "number") {
            return res.status(400).json({ success: false, message: "exam_type must be a string" });
        }
        const trimmedExamType = String(exam_type).trim();
        if (trimmedExamType.length === 0) {
            return res.status(400).json({ success: false, message: "exam_type must not be empty" });
        }
        if (trimmedExamType.length > 50) {
            return res.status(400).json({ success: false, message: "exam_type must not exceed 50 characters" });
        }

        // exam_date
        if (exam_date === undefined || exam_date === null || exam_date === "") {
            return res.status(400).json({ success: false, message: "exam_date is required" });
        }
        if (!isValidDate(String(exam_date))) {
            return res.status(400).json({ success: false, message: "Invalid exam_date. Expected valid YYYY-MM-DD (e.g. 2025-08-01)" });
        }

        // start_time
        if (start_time === undefined || start_time === null || start_time === "") {
            return res.status(400).json({ success: false, message: "start_time is required" });
        }
        if (!isValidTime(String(start_time))) {
            return res.status(400).json({ success: false, message: "Invalid start_time. Expected valid 24-hour time (HH:MM or HH:MM:SS)" });
        }

        // max_marks
        if (max_marks === undefined || max_marks === null || max_marks === "") {
            return res.status(400).json({ success: false, message: "max_marks is required" });
        }
        if (!isValidPositiveInt(max_marks)) {
            return res.status(400).json({ success: false, message: "max_marks must be a positive integer" });
        }

        // status (optional)
        if (status !== undefined && status !== null && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({ success: false, message: "Invalid status. Allowed values: SCHEDULED, COMPLETED, CANCELLED" });
            }
        }

        // FACULTY: ownership check — faculty can only create exams for their own assignments
        if (req.user.role === "FACULTY") {
            const ownFacultyId = await resolveFacultyId(req.user.user_id);
            if (!ownFacultyId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no faculty profile found for this user" });
            }
            const assignment = await examinationService.checkAssignmentExists(parseInt(assignment_id, 10));
            if (!assignment) {
                // Will be caught again in service with proper 404; 404 is appropriate here
                return res.status(404).json({ success: false, message: "Referenced faculty subject assignment does not exist" });
            }
            if (assignment.faculty_id !== ownFacultyId) {
                return res.status(403).json({ success: false, message: "Access forbidden: you can only create examinations for your own assigned subjects" });
            }
        }

        const created = await examinationService.createExamination({
            assignment_id,
            exam_type: trimmedExamType,
            exam_date,
            start_time,
            max_marks,
            status: status !== undefined && status !== null && status !== "" ? status : "SCHEDULED"
        });

        return res.status(201).json({
            success: true,
            message: "Examination scheduled successfully",
            examination: created
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("createExamination error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Update an examination record (mutable fields only)
 * PUT /api/examinations/:id
 *
 * Accessible by ADMIN (unrestricted) and FACULTY (own assignment only).
 */
const updateExamination = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({ success: false, message: "Invalid examination ID" });
        }

        const body = req.body || {};

        // Immutable / forbidden fields
        if (body.exam_id !== undefined) {
            return res.status(400).json({ success: false, message: "exam_id cannot be modified" });
        }
        if (body.assignment_id !== undefined) {
            return res.status(400).json({ success: false, message: "assignment_id cannot be modified" });
        }
        if (body.created_at !== undefined) {
            return res.status(400).json({ success: false, message: "created_at cannot be modified" });
        }
        if (body.password_hash !== undefined) {
            return res.status(400).json({ success: false, message: "Directly providing password_hash is not permitted" });
        }

        // At least one updatable field must be provided
        const hasExamType = body.exam_type !== undefined;
        const hasExamDate = body.exam_date !== undefined;
        const hasStartTime = body.start_time !== undefined;
        const hasMaxMarks = body.max_marks !== undefined;
        const hasStatus = body.status !== undefined;

        if (!hasExamType && !hasExamDate && !hasStartTime && !hasMaxMarks && !hasStatus) {
            return res.status(400).json({ success: false, message: "At least one valid field must be provided for update (exam_type, exam_date, start_time, max_marks, status)" });
        }

        // Validate provided fields
        if (hasExamType) {
            if (typeof body.exam_type !== "string" && typeof body.exam_type !== "number") {
                return res.status(400).json({ success: false, message: "exam_type must be a string" });
            }
            const trimmed = String(body.exam_type).trim();
            if (trimmed.length === 0) {
                return res.status(400).json({ success: false, message: "exam_type must not be empty" });
            }
            if (trimmed.length > 50) {
                return res.status(400).json({ success: false, message: "exam_type must not exceed 50 characters" });
            }
            body.exam_type = trimmed;
        }

        if (hasExamDate) {
            if (!isValidDate(String(body.exam_date))) {
                return res.status(400).json({ success: false, message: "Invalid exam_date. Expected valid YYYY-MM-DD (e.g. 2025-08-01)" });
            }
        }

        if (hasStartTime) {
            if (!isValidTime(String(body.start_time))) {
                return res.status(400).json({ success: false, message: "Invalid start_time. Expected valid 24-hour time (HH:MM or HH:MM:SS)" });
            }
        }

        if (hasMaxMarks) {
            if (!isValidPositiveInt(body.max_marks)) {
                return res.status(400).json({ success: false, message: "max_marks must be a positive integer" });
            }
        }

        if (hasStatus) {
            if (!isValidStatus(body.status)) {
                return res.status(400).json({ success: false, message: "Invalid status. Allowed values: SCHEDULED, COMPLETED, CANCELLED" });
            }
            body.status = String(body.status).trim().toUpperCase();
        }

        // FACULTY: ownership check
        if (req.user.role === "FACULTY") {
            const ownFacultyId = await resolveFacultyId(req.user.user_id);
            if (!ownFacultyId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no faculty profile found for this user" });
            }
            const existing = await examinationService.getExaminationById(parseInt(id, 10));
            if (!existing) {
                return res.status(404).json({ success: false, message: "Examination not found" });
            }
            const assignment = await examinationService.checkAssignmentExists(existing.assignment_id);
            if (!assignment || assignment.faculty_id !== ownFacultyId) {
                return res.status(403).json({ success: false, message: "Access forbidden: you can only modify examinations for your own assigned subjects" });
            }
        }

        const updateData = {};
        if (hasExamType) updateData.exam_type = body.exam_type;
        if (hasExamDate) updateData.exam_date = body.exam_date;
        if (hasStartTime) updateData.start_time = body.start_time;
        if (hasMaxMarks) updateData.max_marks = body.max_marks;
        if (hasStatus) updateData.status = body.status;

        const updated = await examinationService.updateExamination(parseInt(id, 10), updateData);

        return res.status(200).json({
            success: true,
            message: "Examination updated successfully",
            examination: updated
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("updateExamination error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Update only the status of an examination record
 * PATCH /api/examinations/:id/status
 *
 * Accessible by ADMIN (unrestricted) and FACULTY (own assignment only).
 */
const updateExaminationStatus = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({ success: false, message: "Invalid examination ID" });
        }

        const { status } = req.body || {};

        if (status === undefined || status === null || status === "") {
            return res.status(400).json({ success: false, message: "status is required" });
        }
        if (!isValidStatus(status)) {
            return res.status(400).json({ success: false, message: "Invalid status. Allowed values: SCHEDULED, COMPLETED, CANCELLED" });
        }

        // FACULTY: ownership check
        if (req.user.role === "FACULTY") {
            const ownFacultyId = await resolveFacultyId(req.user.user_id);
            if (!ownFacultyId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no faculty profile found for this user" });
            }
            const existing = await examinationService.getExaminationById(parseInt(id, 10));
            if (!existing) {
                return res.status(404).json({ success: false, message: "Examination not found" });
            }
            const assignment = await examinationService.checkAssignmentExists(existing.assignment_id);
            if (!assignment || assignment.faculty_id !== ownFacultyId) {
                return res.status(403).json({ success: false, message: "Access forbidden: you can only modify examinations for your own assigned subjects" });
            }
        }

        const updated = await examinationService.updateExaminationStatus(parseInt(id, 10), status);

        return res.status(200).json({
            success: true,
            message: "Examination status updated successfully",
            examination: updated
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("updateExaminationStatus error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

module.exports = {
    listExaminations,
    getExaminationById,
    createExamination,
    updateExamination,
    updateExaminationStatus
};
