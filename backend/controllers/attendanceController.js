const attendanceService = require("../services/attendanceService");
const studentService = require("../services/studentService");
const { isValidId, isValidDate } = require("../utils/validators");
const { getAuthenticatedFaculty, verifyAssignmentOwnership, verifyAttendanceOwnership, verifyEnrollmentOwnership } = require("../utils/facultyOwnership");
const { isAttendanceMarkingAllowed } = require("../utils/attendanceTimeWindow");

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
 * Validate attendance status (PRESENT / ABSENT / LATE)
 * @param {string} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (!status || typeof status !== "string") return false;
    return attendanceService.VALID_STATUSES.includes(status.trim().toUpperCase());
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
 * List attendance records
 * GET /api/attendance
 *
 * - ADMIN: all records (administrative oversight, with optional filters)
 * - FACULTY: scoped strictly to assigned subjects (403 if querying another faculty's subject)
 * - STUDENT: own records only (forced filter by resolved student_id)
 */
const listAttendance = async (req, res) => {
    try {
        const { enrollment_id, status, attendance_date, student_id, assignment_id } = req.query || {};

        // ---- Filter validation ----
        if (enrollment_id !== undefined && enrollment_id !== "") {
            if (!isValidPositiveInt(enrollment_id)) {
                return res.status(400).json({ success: false, message: "enrollment_id filter must be a positive integer" });
            }
        }
        if (assignment_id !== undefined && assignment_id !== "") {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({ success: false, message: "assignment_id filter must be a positive integer" });
            }
        }
        if (status !== undefined && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({ success: false, message: "Invalid status filter. Allowed: PRESENT, ABSENT, LATE" });
            }
        }
        if (attendance_date !== undefined && attendance_date !== "") {
            if (!isValidDate(attendance_date)) {
                return res.status(400).json({ success: false, message: "Invalid attendance_date filter. Expected valid YYYY-MM-DD" });
            }
        }

        const filters = {};
        if (enrollment_id !== undefined && enrollment_id !== "") filters.enrollment_id = enrollment_id;
        if (assignment_id !== undefined && assignment_id !== "") filters.assignment_id = assignment_id;
        if (status !== undefined && status !== "") filters.status = status;
        if (attendance_date !== undefined && attendance_date !== "") filters.attendance_date = attendance_date;

        // Role-based data isolation
        if (req.user.role === "STUDENT") {
            if (student_id !== undefined && student_id !== "") {
                if (!isValidPositiveInt(student_id)) {
                    return res.status(400).json({ success: false, message: "student_id filter must be a positive integer" });
                }
            }
            const ownStudentId = await resolveStudentId(req.user.user_id);
            if (!ownStudentId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no student profile found for this user." });
            }
            filters.student_id = ownStudentId;
        } else if (req.user.role === "FACULTY") {
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({ success: false, message: "Access forbidden: active faculty profile required" });
            }

            // If assignment_id filter is passed, verify ownership
            if (assignment_id !== undefined && assignment_id !== "") {
                const { isOwner, assignment } = await verifyAssignmentOwnership(faculty.faculty_id, assignment_id);
                if (!assignment || !isOwner) {
                    return res.status(403).json({
                        success: false,
                        message: "Access denied: you cannot access another faculty member's subject attendance"
                    });
                }
            }

            if (student_id !== undefined && student_id !== "") {
                if (!isValidPositiveInt(student_id)) {
                    return res.status(400).json({ success: false, message: "student_id filter must be a positive integer" });
                }
                filters.student_id = student_id;
            }

            // Scope query to authenticated faculty
            filters.faculty_id = faculty.faculty_id;
        } else {
            // ADMIN: administrative oversight
            if (student_id !== undefined && student_id !== "") {
                if (!isValidPositiveInt(student_id)) {
                    return res.status(400).json({ success: false, message: "student_id filter must be a positive integer" });
                }
                filters.student_id = student_id;
            }
        }

        const records = await attendanceService.getAllAttendance(filters);

        return res.status(200).json({
            success: true,
            count: records.length,
            attendance: records
        });
    } catch (err) {
        console.error("listAttendance error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

/**
 * Get single attendance record by ID
 * GET /api/attendance/:id
 *
 * - ADMIN: any record (administrative oversight)
 * - FACULTY: assigned subjects only (403 if belonging to another faculty's subject)
 * - STUDENT: own enrollment only
 */
const getAttendanceById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({ success: false, message: "Invalid attendance ID" });
        }

        const record = await attendanceService.getAttendanceById(parseInt(id, 10));
        if (!record) {
            return res.status(404).json({ success: false, message: "Attendance record not found" });
        }

        // STUDENT ownership check
        if (req.user.role === "STUDENT") {
            const ownStudentId = await resolveStudentId(req.user.user_id);
            if (!ownStudentId) {
                return res.status(403).json({ success: false, message: "Access forbidden: no student profile found for this user." });
            }
            if (record.student_id !== ownStudentId) {
                return res.status(403).json({ success: false, message: "Access forbidden: you may only view your own attendance records." });
            }
        }

        // FACULTY ownership check
        if (req.user.role === "FACULTY") {
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({ success: false, message: "Access forbidden: active faculty profile required" });
            }
            if (Number(record.faculty_id) !== Number(faculty.faculty_id)) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you cannot access another faculty member's subject attendance"
                });
            }
        }

        return res.status(200).json({ success: true, attendance: record });
    } catch (err) {
        console.error("getAttendanceById error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

/**
 * Create a new attendance record
 * POST /api/attendance
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 * Restricted to institution hours between 09:00 AM and 05:00 PM.
 */
const createAttendance = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: attendance marking is a faculty-owned academic operation"
            });
        }

        // Institution Time Window Security Restriction (09:00 to 17:00)
        const timeCheck = isAttendanceMarkingAllowed(req);
        if (!timeCheck.allowed) {
            return res.status(403).json({
                success: false,
                message: timeCheck.reason
            });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        const body = req.body || {};

        // Block immutable / forbidden fields
        if (body.attendance_id !== undefined) {
            return res.status(400).json({ success: false, message: "Cannot specify attendance_id" });
        }
        if (body.password_hash !== undefined) {
            return res.status(400).json({ success: false, message: "Directly providing password_hash is not permitted" });
        }

        const { enrollment_id, attendance_date, status, remarks } = body;

        // enrollment_id
        if (enrollment_id === undefined || enrollment_id === null || enrollment_id === "") {
            return res.status(400).json({ success: false, message: "enrollment_id is required" });
        }
        if (!isValidPositiveInt(enrollment_id)) {
            return res.status(400).json({ success: false, message: "enrollment_id must be a positive integer" });
        }

        // Verify Faculty Ownership over the subject assignment of this enrollment
        const { isOwner, enrollment } = await verifyEnrollmentOwnership(faculty.faculty_id, enrollment_id);
        if (!enrollment) {
            return res.status(404).json({ success: false, message: "Referenced enrollment does not exist" });
        }
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only mark attendance for your assigned subjects"
            });
        }

        // attendance_date
        if (attendance_date === undefined || attendance_date === null || attendance_date === "") {
            return res.status(400).json({ success: false, message: "attendance_date is required" });
        }
        if (!isValidDate(String(attendance_date))) {
            return res.status(400).json({ success: false, message: "Invalid attendance_date. Expected valid YYYY-MM-DD (e.g. 2025-08-01)" });
        }

        // status
        if (status === undefined || status === null || status === "") {
            return res.status(400).json({ success: false, message: "status is required" });
        }
        if (!isValidStatus(status)) {
            return res.status(400).json({ success: false, message: "Invalid status. Allowed values: PRESENT, ABSENT, LATE" });
        }

        // remarks (optional)
        if (remarks !== undefined && remarks !== null) {
            if (typeof remarks !== "string" && typeof remarks !== "number") {
                return res.status(400).json({ success: false, message: "remarks must be a string or null" });
            }
            if (String(remarks).trim().length > 255) {
                return res.status(400).json({ success: false, message: "remarks must not exceed 255 characters" });
            }
        }

        const created = await attendanceService.createAttendance({
            enrollment_id,
            attendance_date,
            status,
            remarks: remarks !== undefined ? remarks : null
        });

        return res.status(201).json({
            success: true,
            message: "Attendance recorded successfully",
            attendance: created
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("createAttendance error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Update an attendance record (status and/or remarks only)
 * PUT /api/attendance/:id
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 * Restricted to institution hours between 09:00 AM and 05:00 PM.
 */
const updateAttendance = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: attendance modification is a faculty-owned academic operation"
            });
        }

        // Institution Time Window Security Restriction (09:00 to 17:00)
        const timeCheck = isAttendanceMarkingAllowed(req);
        if (!timeCheck.allowed) {
            return res.status(403).json({
                success: false,
                message: timeCheck.reason
            });
        }

        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({ success: false, message: "Invalid attendance ID" });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        // Verify Faculty Ownership over this attendance record
        const { isOwner, attendance } = await verifyAttendanceOwnership(faculty.faculty_id, id);
        if (!attendance) {
            return res.status(404).json({ success: false, message: "Attendance record not found" });
        }
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only update attendance for your assigned subjects"
            });
        }

        const body = req.body || {};

        // Immutable / forbidden fields
        if (body.attendance_id !== undefined) {
            return res.status(400).json({ success: false, message: "attendance_id cannot be modified" });
        }
        if (body.enrollment_id !== undefined) {
            return res.status(400).json({ success: false, message: "enrollment_id cannot be modified" });
        }
        if (body.attendance_date !== undefined) {
            return res.status(400).json({ success: false, message: "attendance_date cannot be modified" });
        }
        if (body.password_hash !== undefined) {
            return res.status(400).json({ success: false, message: "Directly providing password_hash is not permitted" });
        }

        // At least one updatable field
        const hasStatus = body.status !== undefined;
        const hasRemarks = Object.prototype.hasOwnProperty.call(body, "remarks");

        if (!hasStatus && !hasRemarks) {
            return res.status(400).json({ success: false, message: "At least one valid field must be provided for update (status, remarks)" });
        }

        // Validate status if provided
        if (hasStatus) {
            if (!isValidStatus(body.status)) {
                return res.status(400).json({ success: false, message: "Invalid status. Allowed values: PRESENT, ABSENT, LATE" });
            }
        }

        // Validate remarks if provided
        if (hasRemarks && body.remarks !== null) {
            if (typeof body.remarks !== "string" && typeof body.remarks !== "number") {
                return res.status(400).json({ success: false, message: "remarks must be a string or null" });
            }
            if (String(body.remarks).trim().length > 255) {
                return res.status(400).json({ success: false, message: "remarks must not exceed 255 characters" });
            }
        }

        const updateData = {};
        if (hasStatus) updateData.status = body.status;
        if (hasRemarks) updateData.remarks = body.remarks;

        const updated = await attendanceService.updateAttendance(parseInt(id, 10), updateData);

        return res.status(200).json({
            success: true,
            message: "Attendance updated successfully",
            attendance: updated
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("updateAttendance error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Update only the status of an attendance record
 * PATCH /api/attendance/:id/status
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 * Restricted to institution hours between 09:00 AM and 05:00 PM.
 */
const updateAttendanceStatus = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: attendance status modification is a faculty-owned academic operation"
            });
        }

        // Institution Time Window Security Restriction (09:00 to 17:00)
        const timeCheck = isAttendanceMarkingAllowed(req);
        if (!timeCheck.allowed) {
            return res.status(403).json({
                success: false,
                message: timeCheck.reason
            });
        }

        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({ success: false, message: "Invalid attendance ID" });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        // Verify Faculty Ownership over this attendance record
        const { isOwner, attendance } = await verifyAttendanceOwnership(faculty.faculty_id, id);
        if (!attendance) {
            return res.status(404).json({ success: false, message: "Attendance record not found" });
        }
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only update attendance for your assigned subjects"
            });
        }

        const { status } = req.body || {};

        if (status === undefined || status === null || status === "") {
            return res.status(400).json({ success: false, message: "status is required" });
        }
        if (!isValidStatus(status)) {
            return res.status(400).json({ success: false, message: "Invalid status. Allowed values: PRESENT, ABSENT, LATE" });
        }

        const updated = await attendanceService.updateAttendanceStatus(parseInt(id, 10), status);

        return res.status(200).json({
            success: true,
            message: "Attendance status updated successfully",
            attendance: updated
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("updateAttendanceStatus error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * Record complete class bulk attendance for a subject session
 * POST /api/attendance/bulk
 *
 * Owned by authenticated FACULTY responsible for the subject assignment.
 * ADMIN and STUDENT direct requests are rejected with 403 Forbidden.
 * Restricted to institution hours between 09:00 AM and 05:00 PM Asia/Kolkata.
 */
const createBulkAttendance = async (req, res) => {
    try {
        if (!req.user || req.user.role !== "FACULTY") {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: attendance marking is a faculty-owned academic operation"
            });
        }

        // Institution Time Window Security Restriction (09:00 to 17:00 Asia/Kolkata)
        const timeCheck = isAttendanceMarkingAllowed(req);
        if (!timeCheck.allowed) {
            return res.status(403).json({
                success: false,
                message: timeCheck.reason
            });
        }

        const { faculty, error: facErr } = await getAuthenticatedFaculty(req.user.user_id);
        if (facErr || !faculty) {
            return res.status(403).json({
                success: false,
                message: "Access forbidden: active faculty profile required"
            });
        }

        const body = req.body || {};
        const { assignment_id, attendance_date, session_name, records } = body;

        // Validation
        if (assignment_id === undefined || assignment_id === null || assignment_id === "") {
            return res.status(400).json({ success: false, message: "assignment_id is required" });
        }
        if (!isValidPositiveInt(assignment_id)) {
            return res.status(400).json({ success: false, message: "assignment_id must be a positive integer" });
        }

        if (attendance_date === undefined || attendance_date === null || attendance_date === "") {
            return res.status(400).json({ success: false, message: "attendance_date is required" });
        }
        if (!isValidDate(String(attendance_date))) {
            return res.status(400).json({ success: false, message: "Invalid attendance_date. Expected valid YYYY-MM-DD (e.g. 2025-08-01)" });
        }

        if (session_name === undefined || session_name === null || typeof session_name !== "string" || !session_name.trim()) {
            return res.status(400).json({ success: false, message: "session_name is required" });
        }

        if (!Array.isArray(records) || records.length === 0) {
            return res.status(400).json({ success: false, message: "records must be a non-empty array of student attendance items" });
        }

        // Verify Faculty Ownership over the subject assignment
        const { isOwner, assignment } = await verifyAssignmentOwnership(faculty.faculty_id, assignment_id);
        if (!assignment) {
            return res.status(404).json({ success: false, message: "Subject assignment not found" });
        }
        if (!isOwner) {
            return res.status(403).json({
                success: false,
                message: "Access denied: you can only record attendance for your assigned subjects"
            });
        }

        const result = await attendanceService.createBulkAttendance({
            assignment_id: parseInt(assignment_id, 10),
            attendance_date: String(attendance_date).trim(),
            session_name: String(session_name).trim(),
            records,
            user_id: req.user.user_id
        });

        return res.status(201).json({
            success: true,
            message: "Bulk attendance recorded successfully",
            session: result.session,
            count: result.count
        });
    } catch (err) {
        const code = err.statusCode || 500;
        if (code === 500) console.error("createBulkAttendance error:", err.message);
        return res.status(code).json({ success: false, message: err.message });
    }
};

/**
 * List attendance sessions
 * GET /api/attendance/sessions
 *
 * - ADMIN: all sessions
 * - FACULTY: scoped strictly to assigned subjects
 */
const listAttendanceSessions = async (req, res) => {
    try {
        const { assignment_id, attendance_date } = req.query || {};
        const filters = {};

        if (assignment_id !== undefined && assignment_id !== "") {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({ success: false, message: "assignment_id filter must be a positive integer" });
            }
            filters.assignment_id = assignment_id;
        }

        if (attendance_date !== undefined && attendance_date !== "") {
            if (!isValidDate(attendance_date)) {
                return res.status(400).json({ success: false, message: "Invalid attendance_date filter. Expected valid YYYY-MM-DD" });
            }
            filters.attendance_date = attendance_date;
        }

        if (req.user.role === "FACULTY") {
            const { faculty, error } = await getAuthenticatedFaculty(req.user.user_id);
            if (error || !faculty) {
                return res.status(403).json({ success: false, message: "Access forbidden: active faculty profile required" });
            }

            if (assignment_id !== undefined && assignment_id !== "") {
                const { isOwner, assignment } = await verifyAssignmentOwnership(faculty.faculty_id, assignment_id);
                if (!assignment || !isOwner) {
                    return res.status(403).json({
                        success: false,
                        message: "Access denied: you cannot access another faculty member's subject sessions"
                    });
                }
            }
            filters.faculty_id = faculty.faculty_id;
        }

        const sessions = await attendanceService.listAttendanceSessions(filters);
        return res.status(200).json({
            success: true,
            count: sessions.length,
            sessions
        });
    } catch (err) {
        console.error("listAttendanceSessions error:", err.message);
        return res.status(500).json({ success: false, message: "Internal server error" });
    }
};

module.exports = {
    listAttendance,
    getAttendanceById,
    createAttendance,
    updateAttendance,
    updateAttendanceStatus,
    createBulkAttendance,
    listAttendanceSessions
};
