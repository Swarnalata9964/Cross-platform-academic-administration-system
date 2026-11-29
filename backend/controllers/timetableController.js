const timetableService = require("../services/timetableService");
const studentService = require("../services/studentService");
const facultyService = require("../services/facultyService");
const { isValidId, isValidTime } = require("../utils/validators");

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
 * Validate day of week
 * @param {*} day
 * @returns {boolean}
 */
const isValidDayOfWeek = (day) => {
    if (typeof day !== "string") return false;
    const trimmed = day.trim().toUpperCase();
    return timetableService.VALID_DAYS.includes(trimmed);
};

/**
 * Normalize time string to HH:MM:SS format
 * @param {string} timeStr
 * @returns {string}
 */
const normalizeTime = (timeStr) => {
    const trimmed = timeStr.trim();
    const parts = trimmed.split(":");
    const hours = parts[0].padStart(2, "0");
    const minutes = parts[1].padStart(2, "0");
    const seconds = parts[2] !== undefined ? parts[2].padStart(2, "0") : "00";
    return `${hours}:${minutes}:${seconds}`;
};

/**
 * Validate room number string (optional, max 30 chars)
 * @param {*} room
 * @returns {boolean}
 */
const isValidRoom = (room) => {
    if (room === undefined || room === null || room === "") return true;
    if (typeof room !== "string") return false;
    const trimmed = room.trim();
    return trimmed.length >= 1 && trimmed.length <= 30;
};

/**
 * Validate status ENUM value
 * @param {*} status
 * @returns {boolean}
 */
const isValidStatus = (status) => {
    if (typeof status !== "string") return false;
    return timetableService.VALID_STATUSES.includes(status.trim().toUpperCase());
};

/**
 * List timetable records
 * GET /api/timetable
 *
 * - ADMIN: all records with optional filters
 * - FACULTY: scoped to own teaching assignments
 * - STUDENT: strictly scoped to actively enrolled subjects
 */
const listTimetable = async (req, res) => {
    try {
        const {
            assignment_id,
            day_of_week,
            room_no,
            status,
            faculty_id,
            subject_id,
            course_id,
            academic_year,
            section
        } = req.query;

        const filters = {};

        if (assignment_id !== undefined && assignment_id !== "") {
            if (!isValidPositiveInt(assignment_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid assignment_id filter: must be a positive integer"
                });
            }
            filters.assignment_id = assignment_id;
        }

        if (day_of_week !== undefined && day_of_week !== "") {
            if (!isValidDayOfWeek(day_of_week)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid day_of_week filter: must be a valid day (e.g. MONDAY)"
                });
            }
            filters.day_of_week = day_of_week;
        }

        if (room_no !== undefined && room_no !== "") {
            if (!isValidRoom(room_no)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid room_no filter: must be a string up to 30 characters"
                });
            }
            filters.room_no = room_no;
        }

        if (status !== undefined && status !== "") {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status filter: must be ACTIVE or INACTIVE"
                });
            }
            filters.status = status;
        }

        if (faculty_id !== undefined && faculty_id !== "") {
            if (!isValidPositiveInt(faculty_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid faculty_id filter: must be a positive integer"
                });
            }
            filters.faculty_id = faculty_id;
        }

        if (subject_id !== undefined && subject_id !== "") {
            if (!isValidPositiveInt(subject_id)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid subject_id filter: must be a positive integer"
                });
            }
            filters.subject_id = subject_id;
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

        if (academic_year !== undefined && academic_year !== "") {
            if (typeof academic_year !== "string" || academic_year.trim().length === 0 || academic_year.trim().length > 20) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid academic_year filter: must be a non-empty string up to 20 characters"
                });
            }
            filters.academic_year = academic_year.trim();
        }

        if (section !== undefined && section !== "") {
            if (typeof section !== "string" || section.trim().length === 0 || section.trim().length > 10) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid section filter: must be a non-empty string up to 10 characters"
                });
            }
            filters.section = section.trim().toUpperCase();
        }

        let studentId = null;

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
            studentId = student.student_id;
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
            filters.faculty_id = faculty.faculty_id;
        }

        const timetable = await timetableService.getAllTimetable(filters, studentId);

        return res.status(200).json({
            success: true,
            count: timetable.length,
            timetable
        });
    } catch (error) {
        console.error("Error in listTimetable:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Get single timetable slot by ID
 * GET /api/timetable/:id
 *
 * - ADMIN: any slot
 * - FACULTY: only if slot belongs to their assigned subject
 * - STUDENT: only if slot belongs to an actively enrolled subject
 */
const getTimetableById = async (req, res) => {
    try {
        const { id } = req.params;

        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid timetable ID parameter"
            });
        }

        const slot = await timetableService.getTimetableById(id);
        if (!slot) {
            return res.status(404).json({
                success: false,
                message: "Timetable slot not found"
            });
        }

        // Student access verification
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
            const isEnrolled = await timetableService.checkStudentEnrollment(student.student_id, slot.assignment_id);
            if (!isEnrolled) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you are not enrolled in this course offering"
                });
            }
        }

        // Faculty access verification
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
            if (slot.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only view timetable slots for your assigned subjects"
                });
            }
        }

        return res.status(200).json({
            success: true,
            timetable: slot
        });
    } catch (error) {
        console.error("Error in getTimetableById:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Create a new timetable slot
 * POST /api/timetable
 *
 * - ADMIN: allowed
 * - FACULTY: allowed only for their own assigned subjects
 * - STUDENT: forbidden (403)
 */
const createTimetable = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Students are not authorized to create timetable slots"
            });
        }

        let faculty = null;
        if (req.user.role === "FACULTY") {
            faculty = await facultyService.getFacultyByUserId(req.user.user_id);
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
        }

        const allowedKeys = ["assignment_id", "day_of_week", "start_time", "end_time", "room_no", "status"];
        const providedKeys = Object.keys(req.body);

        // Check for forbidden, immutable, or unknown fields
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { assignment_id, day_of_week, start_time, end_time, room_no, status } = req.body;

        // Verify required fields
        if (assignment_id === undefined || day_of_week === undefined || start_time === undefined || end_time === undefined) {
            return res.status(400).json({
                success: false,
                message: "Missing required fields: assignment_id, day_of_week, start_time, and end_time are required"
            });
        }

        // Validate IDs
        if (!isValidPositiveInt(assignment_id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid assignment_id: must be a positive integer"
            });
        }

        // Validate day of week
        if (!isValidDayOfWeek(day_of_week)) {
            return res.status(400).json({
                success: false,
                message: "Invalid day_of_week: must be one of MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY"
            });
        }

        // Validate times
        if (!isValidTime(start_time)) {
            return res.status(400).json({
                success: false,
                message: "Invalid start_time: must be a valid 24-hour time format (HH:MM or HH:MM:SS)"
            });
        }

        if (!isValidTime(end_time)) {
            return res.status(400).json({
                success: false,
                message: "Invalid end_time: must be a valid 24-hour time format (HH:MM or HH:MM:SS)"
            });
        }

        const normalizedStart = normalizeTime(start_time);
        const normalizedEnd = normalizeTime(end_time);

        if (normalizedEnd <= normalizedStart) {
            return res.status(400).json({
                success: false,
                message: "Invalid time range: end_time must be strictly greater than start_time"
            });
        }

        // Validate room
        if (!isValidRoom(room_no)) {
            return res.status(400).json({
                success: false,
                message: "Invalid room_no: must be a string up to 30 characters"
            });
        }

        // Validate status
        if (status !== undefined && !isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status: must be ACTIVE or INACTIVE"
            });
        }

        // 1. Verify assignment exists
        const assignment = await timetableService.checkAssignmentExists(assignment_id);
        if (!assignment) {
            return res.status(404).json({
                success: false,
                message: "Assignment not found"
            });
        }

        // 2. Verify assignment is ACTIVE
        if (assignment.status !== "ACTIVE") {
            return res.status(400).json({
                success: false,
                message: "Cannot create timetable for an inactive assignment"
            });
        }

        // 3. Faculty ownership check
        if (req.user.role === "FACULTY" && faculty) {
            if (assignment.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only manage timetable for your assigned subjects"
                });
            }
        }

        const slotStatus = status ? String(status).trim().toUpperCase() : "ACTIVE";

        // Conflict / Overlap checks (only for ACTIVE slots)
        if (slotStatus === "ACTIVE") {
            // Check Room conflict
            if (room_no && String(room_no).trim() !== "") {
                const roomClash = await timetableService.checkRoomConflict({
                    room_no,
                    day_of_week,
                    start_time: normalizedStart,
                    end_time: normalizedEnd
                });
                if (roomClash) {
                    return res.status(409).json({
                        success: false,
                        message: `Room conflict: room '${room_no.trim()}' is already booked for another class during this time slot`
                    });
                }
            }

            // Check Faculty conflict
            const facultyClash = await timetableService.checkFacultyConflict({
                faculty_id: assignment.faculty_id,
                day_of_week,
                start_time: normalizedStart,
                end_time: normalizedEnd
            });
            if (facultyClash) {
                return res.status(409).json({
                    success: false,
                    message: "Faculty conflict: faculty already has a class scheduled during this time slot"
                });
            }

            // Check Section conflict
            const sectionClash = await timetableService.checkSectionConflict({
                academic_year: assignment.academic_year,
                section: assignment.section,
                day_of_week,
                start_time: normalizedStart,
                end_time: normalizedEnd
            });
            if (sectionClash) {
                return res.status(409).json({
                    success: false,
                    message: `Section conflict: section '${assignment.section}' already has a class scheduled during this time slot`
                });
            }
        }

        const newSlot = await timetableService.createTimetable({
            assignment_id,
            day_of_week,
            start_time: normalizedStart,
            end_time: normalizedEnd,
            room_no,
            status: slotStatus
        });

        return res.status(201).json({
            success: true,
            message: "Timetable slot created successfully",
            timetable: newSlot
        });
    } catch (error) {
        console.error("Error in createTimetable:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Update an existing timetable slot
 * PUT /api/timetable/:id
 *
 * - ADMIN: allowed
 * - FACULTY: allowed only for their own assigned subjects
 * - STUDENT: forbidden (403)
 */
const updateTimetable = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Students are not authorized to update timetable slots"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid timetable ID parameter"
            });
        }

        let faculty = null;
        if (req.user.role === "FACULTY") {
            faculty = await facultyService.getFacultyByUserId(req.user.user_id);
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
        }

        const allowedKeys = ["day_of_week", "start_time", "end_time", "room_no", "status"];
        const providedKeys = Object.keys(req.body);

        // Check for forbidden, immutable, or unknown fields
        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { day_of_week, start_time, end_time, room_no, status } = req.body;

        if (day_of_week === undefined && start_time === undefined && end_time === undefined && room_no === undefined && status === undefined) {
            return res.status(400).json({
                success: false,
                message: "At least one mutable field (day_of_week, start_time, end_time, room_no, status) must be provided"
            });
        }

        const existingSlot = await timetableService.getTimetableById(id);
        if (!existingSlot) {
            return res.status(404).json({
                success: false,
                message: "Timetable slot not found"
            });
        }

        // Faculty ownership check on existing slot
        if (req.user.role === "FACULTY" && faculty) {
            if (existingSlot.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only manage timetable for your assigned subjects"
                });
            }
        }

        const updateData = {};

        const targetDay = day_of_week !== undefined ? day_of_week : existingSlot.day_of_week;
        const targetStart = start_time !== undefined ? start_time : existingSlot.start_time;
        const targetEnd = end_time !== undefined ? end_time : existingSlot.end_time;
        const targetRoom = room_no !== undefined ? room_no : existingSlot.room_no;
        const targetStatus = status !== undefined ? status : existingSlot.status;

        if (day_of_week !== undefined) {
            if (!isValidDayOfWeek(day_of_week)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid day_of_week: must be one of MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY"
                });
            }
            updateData.day_of_week = day_of_week.trim().toUpperCase();
        }

        if (start_time !== undefined) {
            if (!isValidTime(start_time)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid start_time: must be a valid 24-hour time format (HH:MM or HH:MM:SS)"
                });
            }
            updateData.start_time = normalizeTime(start_time);
        }

        if (end_time !== undefined) {
            if (!isValidTime(end_time)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid end_time: must be a valid 24-hour time format (HH:MM or HH:MM:SS)"
                });
            }
            updateData.end_time = normalizeTime(end_time);
        }

        const normalizedStart = normalizeTime(targetStart);
        const normalizedEnd = normalizeTime(targetEnd);

        if (normalizedEnd <= normalizedStart) {
            return res.status(400).json({
                success: false,
                message: "Invalid time range: end_time must be strictly greater than start_time"
            });
        }

        if (room_no !== undefined) {
            if (!isValidRoom(room_no)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid room_no: must be a string up to 30 characters"
                });
            }
            updateData.room_no = room_no;
        }

        if (status !== undefined) {
            if (!isValidStatus(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid status: must be ACTIVE or INACTIVE"
                });
            }
            updateData.status = status.trim().toUpperCase();
        }

        // Conflict checks if the resulting slot is ACTIVE
        if (targetStatus === "ACTIVE") {
            if (targetRoom && String(targetRoom).trim() !== "") {
                const roomClash = await timetableService.checkRoomConflict({
                    room_no: targetRoom,
                    day_of_week: targetDay,
                    start_time: normalizedStart,
                    end_time: normalizedEnd,
                    excludeTimetableId: id
                });
                if (roomClash) {
                    return res.status(409).json({
                        success: false,
                        message: `Room conflict: room '${String(targetRoom).trim()}' is already booked for another class during this time slot`
                    });
                }
            }

            const facultyClash = await timetableService.checkFacultyConflict({
                faculty_id: existingSlot.faculty_id,
                day_of_week: targetDay,
                start_time: normalizedStart,
                end_time: normalizedEnd,
                excludeTimetableId: id
            });
            if (facultyClash) {
                return res.status(409).json({
                    success: false,
                    message: "Faculty conflict: faculty already has a class scheduled during this time slot"
                });
            }

            const sectionClash = await timetableService.checkSectionConflict({
                academic_year: existingSlot.academic_year,
                section: existingSlot.section,
                day_of_week: targetDay,
                start_time: normalizedStart,
                end_time: normalizedEnd,
                excludeTimetableId: id
            });
            if (sectionClash) {
                return res.status(409).json({
                    success: false,
                    message: `Section conflict: section '${existingSlot.section}' already has a class scheduled during this time slot`
                });
            }
        }

        const updatedSlot = await timetableService.updateTimetable(id, updateData);

        return res.status(200).json({
            success: true,
            message: "Timetable slot updated successfully",
            timetable: updatedSlot
        });
    } catch (error) {
        console.error("Error in updateTimetable:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

/**
 * Toggle timetable slot status (ACTIVE / INACTIVE)
 * PATCH /api/timetable/:id/status
 *
 * - ADMIN: allowed
 * - FACULTY: allowed only for their own assigned subjects
 * - STUDENT: forbidden (403)
 */
const updateTimetableStatus = async (req, res) => {
    try {
        if (req.user.role === "STUDENT") {
            return res.status(403).json({
                success: false,
                message: "Students are not authorized to update timetable status"
            });
        }

        const { id } = req.params;
        if (!isValidId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid timetable ID parameter"
            });
        }

        let faculty = null;
        if (req.user.role === "FACULTY") {
            faculty = await facultyService.getFacultyByUserId(req.user.user_id);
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
        }

        const allowedKeys = ["status"];
        const providedKeys = Object.keys(req.body);

        const forbiddenOrUnknown = providedKeys.filter((k) => !allowedKeys.includes(k));
        if (forbiddenOrUnknown.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Unrecognized, sensitive, or immutable fields not allowed: ${forbiddenOrUnknown.join(", ")}`
            });
        }

        const { status } = req.body;
        if (status === undefined) {
            return res.status(400).json({
                success: false,
                message: "Missing required field: status is required"
            });
        }

        if (!isValidStatus(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid status: must be ACTIVE or INACTIVE"
            });
        }

        const existingSlot = await timetableService.getTimetableById(id);
        if (!existingSlot) {
            return res.status(404).json({
                success: false,
                message: "Timetable slot not found"
            });
        }

        // Faculty ownership check
        if (req.user.role === "FACULTY" && faculty) {
            if (existingSlot.faculty_id !== faculty.faculty_id) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied: you can only manage timetable for your assigned subjects"
                });
            }
        }

        const newStatus = status.trim().toUpperCase();

        // If activating, verify no conflicts exist
        if (newStatus === "ACTIVE" && existingSlot.status !== "ACTIVE") {
            if (existingSlot.room_no && String(existingSlot.room_no).trim() !== "") {
                const roomClash = await timetableService.checkRoomConflict({
                    room_no: existingSlot.room_no,
                    day_of_week: existingSlot.day_of_week,
                    start_time: existingSlot.start_time,
                    end_time: existingSlot.end_time,
                    excludeTimetableId: id
                });
                if (roomClash) {
                    return res.status(409).json({
                        success: false,
                        message: `Room conflict: room '${existingSlot.room_no.trim()}' is already booked for another class during this time slot`
                    });
                }
            }

            const facultyClash = await timetableService.checkFacultyConflict({
                faculty_id: existingSlot.faculty_id,
                day_of_week: existingSlot.day_of_week,
                start_time: existingSlot.start_time,
                end_time: existingSlot.end_time,
                excludeTimetableId: id
            });
            if (facultyClash) {
                return res.status(409).json({
                    success: false,
                    message: "Faculty conflict: faculty already has a class scheduled during this time slot"
                });
            }

            const sectionClash = await timetableService.checkSectionConflict({
                academic_year: existingSlot.academic_year,
                section: existingSlot.section,
                day_of_week: existingSlot.day_of_week,
                start_time: existingSlot.start_time,
                end_time: existingSlot.end_time,
                excludeTimetableId: id
            });
            if (sectionClash) {
                return res.status(409).json({
                    success: false,
                    message: `Section conflict: section '${existingSlot.section}' already has a class scheduled during this time slot`
                });
            }
        }

        const updatedSlot = await timetableService.updateTimetableStatus(id, newStatus);

        return res.status(200).json({
            success: true,
            message: "Timetable status updated successfully",
            timetable: updatedSlot
        });
    } catch (error) {
        console.error("Error in updateTimetableStatus:", error.message);
        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};

module.exports = {
    listTimetable,
    getTimetableById,
    createTimetable,
    updateTimetable,
    updateTimetableStatus
};
