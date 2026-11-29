/**
 * Academic Administration System
 * Faculty Ownership & Assignment Verification Utilities
 *
 * Verifies the ownership chain:
 * authenticated user -> active faculty record -> subject assignment -> requested academic operation
 */

const db = require("../config/database");
const facultyService = require("../services/facultyService");

/**
 * Resolve and verify authenticated faculty profile from user_id
 * @param {number|string} userId
 * @returns {Promise<{ faculty: Object|null, error: string|null }>}
 */
const getAuthenticatedFaculty = async (userId) => {
    const faculty = await facultyService.getFacultyByUserId(userId);
    if (!faculty) {
        return {
            faculty: null,
            error: "Faculty profile not found for this account"
        };
    }
    if (faculty.status !== "ACTIVE") {
        return {
            faculty: null,
            error: "Faculty account is inactive"
        };
    }
    return { faculty, error: null };
};

/**
 * Check if a faculty_subjects assignment exists and belongs to the given faculty_id
 * @param {number} facultyId
 * @param {number} assignmentId
 * @returns {Promise<{ isOwner: boolean, assignment: Object|null }>}
 */
const verifyAssignmentOwnership = async (facultyId, assignmentId) => {
    const [rows] = await db.query(
        `SELECT assignment_id, faculty_id, subject_id, academic_year, section, status
         FROM faculty_subjects
         WHERE assignment_id = ?`,
        [assignmentId]
    );

    if (rows.length === 0) {
        return { isOwner: false, assignment: null };
    }

    const assignment = rows[0];
    const isOwner = Number(assignment.faculty_id) === Number(facultyId);
    return { isOwner, assignment };
};

/**
 * Check if a subject is assigned to the given faculty_id
 * @param {number} facultyId
 * @param {number} subjectId
 * @returns {Promise<{ isOwner: boolean, assignments: Array<Object> }>}
 */
const verifySubjectOwnership = async (facultyId, subjectId) => {
    const [rows] = await db.query(
        `SELECT assignment_id, faculty_id, subject_id, academic_year, section, status
         FROM faculty_subjects
         WHERE faculty_id = ? AND subject_id = ?`,
        [facultyId, subjectId]
    );

    return {
        isOwner: rows.length > 0,
        assignments: rows
    };
};

/**
 * Check if an enrollment belongs to an assignment assigned to the given faculty_id
 * @param {number} facultyId
 * @param {number} enrollmentId
 * @returns {Promise<{ isOwner: boolean, enrollment: Object|null }>}
 */
const verifyEnrollmentOwnership = async (facultyId, enrollmentId) => {
    const [rows] = await db.query(
        `SELECT e.enrollment_id, e.student_id, e.assignment_id, e.status,
                fs.faculty_id, fs.subject_id
         FROM enrollments e
         JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
         WHERE e.enrollment_id = ?`,
        [enrollmentId]
    );

    if (rows.length === 0) {
        return { isOwner: false, enrollment: null };
    }

    const enrollment = rows[0];
    const isOwner = Number(enrollment.faculty_id) === Number(facultyId);
    return { isOwner, enrollment };
};

/**
 * Check if an attendance record belongs to an assignment assigned to the given faculty_id
 * @param {number} facultyId
 * @param {number} attendanceId
 * @returns {Promise<{ isOwner: boolean, attendance: Object|null }>}
 */
const verifyAttendanceOwnership = async (facultyId, attendanceId) => {
    const [rows] = await db.query(
        `SELECT a.attendance_id, a.enrollment_id, a.status,
                e.assignment_id, fs.faculty_id, fs.subject_id
         FROM attendance a
         JOIN enrollments e ON a.enrollment_id = e.enrollment_id
         JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
         WHERE a.attendance_id = ?`,
        [attendanceId]
    );

    if (rows.length === 0) {
        return { isOwner: false, attendance: null };
    }

    const attendance = rows[0];
    const isOwner = Number(attendance.faculty_id) === Number(facultyId);
    return { isOwner, attendance };
};

/**
 * Check if an examination belongs to an assignment assigned to the given faculty_id
 * @param {number} facultyId
 * @param {number} examId
 * @returns {Promise<{ isOwner: boolean, exam: Object|null }>}
 */
const verifyExamOwnership = async (facultyId, examId) => {
    const [rows] = await db.query(
        `SELECT ex.exam_id, ex.assignment_id, ex.status, fs.faculty_id, fs.subject_id
         FROM examinations ex
         JOIN faculty_subjects fs ON ex.assignment_id = fs.assignment_id
         WHERE ex.exam_id = ?`,
        [examId]
    );

    if (rows.length === 0) {
        return { isOwner: false, exam: null };
    }

    const exam = rows[0];
    const isOwner = Number(exam.faculty_id) === Number(facultyId);
    return { isOwner, exam };
};

module.exports = {
    getAuthenticatedFaculty,
    verifyAssignmentOwnership,
    verifySubjectOwnership,
    verifyEnrollmentOwnership,
    verifyAttendanceOwnership,
    verifyExamOwnership
};
