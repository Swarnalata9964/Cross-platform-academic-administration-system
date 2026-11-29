const db = require("../config/database");

/**
 * Valid timetable status values (ENUM from schema)
 */
const VALID_STATUSES = ["ACTIVE", "INACTIVE"];

/**
 * Valid days of week
 */
const VALID_DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

/**
 * Check if a faculty_subjects assignment exists by assignment_id.
 * @param {number|string} assignmentId
 * @returns {Promise<Object|null>}
 */
const checkAssignmentExists = async (assignmentId) => {
    const [rows] = await db.query(
        "SELECT assignment_id, faculty_id, subject_id, academic_year, section, status FROM faculty_subjects WHERE assignment_id = ?",
        [assignmentId]
    );
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check if a student has an ACTIVE enrollment for an assignment.
 * @param {number} studentId
 * @param {number} assignmentId
 * @returns {Promise<boolean>}
 */
const checkStudentEnrollment = async (studentId, assignmentId) => {
    const [rows] = await db.query(
        "SELECT enrollment_id FROM enrollments WHERE student_id = ? AND assignment_id = ? AND status = 'ACTIVE'",
        [studentId, assignmentId]
    );
    return rows.length > 0;
};

/**
 * Base SELECT query with all required JOINs for rich timetable responses.
 * Never selects password_hash or sensitive system internals.
 */
const buildTimetableSelectSQL = () => `
    SELECT
        tt.timetable_id,
        tt.assignment_id,
        tt.day_of_week,
        TIME_FORMAT(tt.start_time, '%H:%i:%s')                   AS start_time,
        TIME_FORMAT(tt.end_time, '%H:%i:%s')                     AS end_time,
        tt.room_no,
        tt.status,
        fs.academic_year,
        fs.section,
        fs.status                                                AS assignment_status,
        sub.subject_id,
        sub.subject_code,
        sub.subject_name,
        sub.semester                                             AS subject_semester,
        sub.credits                                              AS subject_credits,
        c.course_id,
        c.course_name,
        c.course_code,
        f.faculty_id,
        f.employee_id,
        CONCAT(f.first_name, ' ', COALESCE(f.last_name, ''))     AS faculty_name,
        d.department_id,
        d.department_name,
        d.department_code
    FROM timetable tt
    JOIN faculty_subjects fs ON tt.assignment_id = fs.assignment_id
    JOIN subjects sub        ON fs.subject_id    = sub.subject_id
    JOIN courses c           ON sub.course_id    = c.course_id
    JOIN faculty f           ON fs.faculty_id    = f.faculty_id
    JOIN departments d       ON f.department_id  = d.department_id
`;

/**
 * Fetch a single timetable record by its primary key (timetable_id).
 * @param {number|string} timetableId
 * @returns {Promise<Object|null>}
 */
const getTimetableById = async (timetableId) => {
    const sql = `${buildTimetableSelectSQL()} WHERE tt.timetable_id = ?`;
    const [rows] = await db.query(sql, [timetableId]);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Fetch all timetable records with optional filters and role isolation.
 * Supported filters: assignment_id, day_of_week, room_no, status, faculty_id,
 *                    subject_id, course_id, academic_year, section.
 * @param {Object} filters
 * @param {number|null} [studentId] If provided, restricts to active enrollments
 * @returns {Promise<Array<Object>>}
 */
const getAllTimetable = async (filters = {}, studentId = null) => {
    const conditions = [];
    const params = [];

    let baseSQL = buildTimetableSelectSQL();

    // If student isolation is active, join active enrollments
    if (studentId !== null && studentId !== undefined) {
        baseSQL = `
            SELECT
                tt.timetable_id,
                tt.assignment_id,
                tt.day_of_week,
                TIME_FORMAT(tt.start_time, '%H:%i:%s')                   AS start_time,
                TIME_FORMAT(tt.end_time, '%H:%i:%s')                     AS end_time,
                tt.room_no,
                tt.status,
                fs.academic_year,
                fs.section,
                fs.status                                                AS assignment_status,
                sub.subject_id,
                sub.subject_code,
                sub.subject_name,
                sub.semester                                             AS subject_semester,
                sub.credits                                              AS subject_credits,
                c.course_id,
                c.course_name,
                c.course_code,
                f.faculty_id,
                f.employee_id,
                CONCAT(f.first_name, ' ', COALESCE(f.last_name, ''))     AS faculty_name,
                d.department_id,
                d.department_name,
                d.department_code
            FROM timetable tt
            JOIN faculty_subjects fs ON tt.assignment_id = fs.assignment_id
            JOIN enrollments en      ON fs.assignment_id = en.assignment_id AND en.student_id = ? AND en.status = 'ACTIVE'
            JOIN subjects sub        ON fs.subject_id    = sub.subject_id
            JOIN courses c           ON sub.course_id    = c.course_id
            JOIN faculty f           ON fs.faculty_id    = f.faculty_id
            JOIN departments d       ON f.department_id  = d.department_id
        `;
        params.push(studentId);
    }

    if (filters.assignment_id !== undefined && filters.assignment_id !== null && filters.assignment_id !== "") {
        conditions.push("tt.assignment_id = ?");
        params.push(parseInt(filters.assignment_id, 10));
    }

    if (filters.day_of_week !== undefined && filters.day_of_week !== null && filters.day_of_week !== "") {
        conditions.push("UPPER(TRIM(tt.day_of_week)) = UPPER(TRIM(?))");
        params.push(String(filters.day_of_week).trim().toUpperCase());
    }

    if (filters.room_no !== undefined && filters.room_no !== null && filters.room_no !== "") {
        conditions.push("LOWER(TRIM(tt.room_no)) = LOWER(TRIM(?))");
        params.push(String(filters.room_no).trim());
    }

    if (filters.status !== undefined && filters.status !== null && filters.status !== "") {
        conditions.push("tt.status = ?");
        params.push(String(filters.status).trim().toUpperCase());
    }

    if (filters.faculty_id !== undefined && filters.faculty_id !== null && filters.faculty_id !== "") {
        conditions.push("fs.faculty_id = ?");
        params.push(parseInt(filters.faculty_id, 10));
    }

    if (filters.subject_id !== undefined && filters.subject_id !== null && filters.subject_id !== "") {
        conditions.push("fs.subject_id = ?");
        params.push(parseInt(filters.subject_id, 10));
    }

    if (filters.course_id !== undefined && filters.course_id !== null && filters.course_id !== "") {
        conditions.push("sub.course_id = ?");
        params.push(parseInt(filters.course_id, 10));
    }

    if (filters.academic_year !== undefined && filters.academic_year !== null && filters.academic_year !== "") {
        conditions.push("fs.academic_year = ?");
        params.push(String(filters.academic_year).trim());
    }

    if (filters.section !== undefined && filters.section !== null && filters.section !== "") {
        conditions.push("fs.section = ?");
        params.push(String(filters.section).trim().toUpperCase());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sql = `${baseSQL} ${whereClause} ORDER BY tt.timetable_id ASC`;

    const [rows] = await db.query(sql, params);
    return rows;
};

/**
 * Check for Room Conflict:
 * Same room, same day of week, overlapping active timetable slots.
 * @param {Object} params
 * @param {string} params.room_no
 * @param {string} params.day_of_week
 * @param {string} params.start_time
 * @param {string} params.end_time
 * @param {number|null} [params.excludeTimetableId]
 * @returns {Promise<Object|null>}
 */
const checkRoomConflict = async ({ room_no, day_of_week, start_time, end_time, excludeTimetableId = null }) => {
    if (!room_no || String(room_no).trim() === "") return null;

    let sql = `
        SELECT tt.timetable_id, tt.assignment_id, tt.room_no, tt.day_of_week,
               TIME_FORMAT(tt.start_time, '%H:%i:%s') AS start_time,
               TIME_FORMAT(tt.end_time, '%H:%i:%s') AS end_time
        FROM timetable tt
        WHERE tt.status = 'ACTIVE'
          AND LOWER(TRIM(tt.room_no)) = LOWER(TRIM(?))
          AND UPPER(TRIM(tt.day_of_week)) = UPPER(TRIM(?))
          AND tt.start_time < ? AND tt.end_time > ?
    `;
    const params = [String(room_no).trim(), String(day_of_week).trim().toUpperCase(), end_time, start_time];

    if (excludeTimetableId) {
        sql += " AND tt.timetable_id != ?";
        params.push(excludeTimetableId);
    }

    const [rows] = await db.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check for Faculty Conflict:
 * Same faculty, same day of week, overlapping active timetable slots.
 * @param {Object} params
 * @param {number} params.faculty_id
 * @param {string} params.day_of_week
 * @param {string} params.start_time
 * @param {string} params.end_time
 * @param {number|null} [params.excludeTimetableId]
 * @returns {Promise<Object|null>}
 */
const checkFacultyConflict = async ({ faculty_id, day_of_week, start_time, end_time, excludeTimetableId = null }) => {
    let sql = `
        SELECT tt.timetable_id, tt.assignment_id, fs.faculty_id, tt.day_of_week,
               TIME_FORMAT(tt.start_time, '%H:%i:%s') AS start_time,
               TIME_FORMAT(tt.end_time, '%H:%i:%s') AS end_time
        FROM timetable tt
        JOIN faculty_subjects fs ON tt.assignment_id = fs.assignment_id
        WHERE tt.status = 'ACTIVE'
          AND fs.status = 'ACTIVE'
          AND fs.faculty_id = ?
          AND UPPER(TRIM(tt.day_of_week)) = UPPER(TRIM(?))
          AND tt.start_time < ? AND tt.end_time > ?
    `;
    const params = [faculty_id, String(day_of_week).trim().toUpperCase(), end_time, start_time];

    if (excludeTimetableId) {
        sql += " AND tt.timetable_id != ?";
        params.push(excludeTimetableId);
    }

    const [rows] = await db.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Check for Section Conflict:
 * Same academic_year, same section, same day of week, overlapping active timetable slots.
 * @param {Object} params
 * @param {string} params.academic_year
 * @param {string} params.section
 * @param {string} params.day_of_week
 * @param {string} params.start_time
 * @param {string} params.end_time
 * @param {number|null} [params.excludeTimetableId]
 * @returns {Promise<Object|null>}
 */
const checkSectionConflict = async ({ academic_year, section, day_of_week, start_time, end_time, excludeTimetableId = null }) => {
    let sql = `
        SELECT tt.timetable_id, tt.assignment_id, fs.academic_year, fs.section, tt.day_of_week,
               TIME_FORMAT(tt.start_time, '%H:%i:%s') AS start_time,
               TIME_FORMAT(tt.end_time, '%H:%i:%s') AS end_time
        FROM timetable tt
        JOIN faculty_subjects fs ON tt.assignment_id = fs.assignment_id
        WHERE tt.status = 'ACTIVE'
          AND fs.status = 'ACTIVE'
          AND LOWER(TRIM(fs.academic_year)) = LOWER(TRIM(?))
          AND UPPER(TRIM(fs.section)) = UPPER(TRIM(?))
          AND UPPER(TRIM(tt.day_of_week)) = UPPER(TRIM(?))
          AND tt.start_time < ? AND tt.end_time > ?
    `;
    const params = [String(academic_year).trim(), String(section).trim().toUpperCase(), String(day_of_week).trim().toUpperCase(), end_time, start_time];

    if (excludeTimetableId) {
        sql += " AND tt.timetable_id != ?";
        params.push(excludeTimetableId);
    }

    const [rows] = await db.query(sql, params);
    return rows.length > 0 ? rows[0] : null;
};

/**
 * Create a new timetable slot.
 * @param {Object} data
 * @param {number} data.assignment_id
 * @param {string} data.day_of_week
 * @param {string} data.start_time
 * @param {string} data.end_time
 * @param {string|null} [data.room_no]
 * @param {string} [data.status]
 * @returns {Promise<Object>}
 */
const createTimetable = async ({ assignment_id, day_of_week, start_time, end_time, room_no = null, status = "ACTIVE" }) => {
    const cleanRoom = room_no !== undefined && room_no !== null && String(room_no).trim() !== ""
        ? String(room_no).trim()
        : null;

    const [result] = await db.query(
        "INSERT INTO timetable (assignment_id, day_of_week, start_time, end_time, room_no, status) VALUES (?, ?, ?, ?, ?, ?)",
        [
            assignment_id,
            String(day_of_week).trim().toUpperCase(),
            start_time,
            end_time,
            cleanRoom,
            status ? String(status).trim().toUpperCase() : "ACTIVE"
        ]
    );

    return await getTimetableById(result.insertId);
};

/**
 * Update an existing timetable slot.
 * @param {number|string} timetableId
 * @param {Object} data
 * @returns {Promise<Object>}
 */
const updateTimetable = async (timetableId, data) => {
    const fields = [];
    const params = [];

    if (data.day_of_week !== undefined) {
        fields.push("day_of_week = ?");
        params.push(String(data.day_of_week).trim().toUpperCase());
    }

    if (data.start_time !== undefined) {
        fields.push("start_time = ?");
        params.push(data.start_time);
    }

    if (data.end_time !== undefined) {
        fields.push("end_time = ?");
        params.push(data.end_time);
    }

    if (data.room_no !== undefined) {
        const cleanRoom = data.room_no !== null && String(data.room_no).trim() !== ""
            ? String(data.room_no).trim()
            : null;
        fields.push("room_no = ?");
        params.push(cleanRoom);
    }

    if (data.status !== undefined) {
        fields.push("status = ?");
        params.push(String(data.status).trim().toUpperCase());
    }

    if (fields.length > 0) {
        params.push(timetableId);
        await db.query(
            `UPDATE timetable SET ${fields.join(", ")} WHERE timetable_id = ?`,
            params
        );
    }

    return await getTimetableById(timetableId);
};

/**
 * Update timetable status only (ACTIVE / INACTIVE).
 * @param {number|string} timetableId
 * @param {string} status
 * @returns {Promise<Object>}
 */
const updateTimetableStatus = async (timetableId, status) => {
    await db.query(
        "UPDATE timetable SET status = ? WHERE timetable_id = ?",
        [String(status).trim().toUpperCase(), timetableId]
    );
    return await getTimetableById(timetableId);
};

module.exports = {
    VALID_STATUSES,
    VALID_DAYS,
    checkAssignmentExists,
    checkStudentEnrollment,
    getTimetableById,
    getAllTimetable,
    checkRoomConflict,
    checkFacultyConflict,
    checkSectionConflict,
    createTimetable,
    updateTimetable,
    updateTimetableStatus
};
