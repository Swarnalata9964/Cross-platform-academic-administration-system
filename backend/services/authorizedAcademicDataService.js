/**
 * Academic Administration System
 * Authorized Academic Data Service
 *
 * Resolves personal, role-authorized academic data for the authenticated user
 * strictly using the verified req.user.user_id from the JWT token.
 *
 * Guarantees:
 * - Zero raw SQL generation or execution by AI
 * - Strict tenant isolation: Students can ONLY access their own records
 * - Faculty can ONLY access their assigned subjects and teaching schedules
 * - Formats sanitized context strings to ground the AI Chatbot's responses
 */

const db = require("../config/database");
const studentService = require("./studentService");
const facultyService = require("./facultyService");

class AuthorizedAcademicDataService {
    /**
     * Resolve comprehensive, role-scoped academic data for a STUDENT
     * @param {number} userId - From verified JWT payload (req.user.user_id)
     * @returns {Promise<Object>} Formatted student academic context
     */
    async getStudentAcademicContext(userId) {
        try {
            // 1. Resolve student profile
            const student = await studentService.getStudentByUserId(userId);
            if (!student) {
                return {
                    found: false,
                    summary: "No student profile record found for this user account."
                };
            }

            const studentId = student.student_id;

            // 2. Fetch enrolled subjects
            const [enrollmentRows] = await db.query(
                `SELECT e.enrollment_id, s.subject_code, s.subject_name, s.credits,
                        CONCAT(f.first_name, ' ', f.last_name) AS faculty_name
                 FROM enrollments e
                 JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
                 JOIN subjects s ON fs.subject_id = s.subject_id
                 LEFT JOIN faculty f ON fs.faculty_id = f.faculty_id
                 WHERE e.student_id = ? AND e.status = 'ACTIVE'`,
                [studentId]
            );

            // 3. Fetch attendance records & calculate statistics
            const [attendanceRows] = await db.query(
                `SELECT a.status, s.subject_code, s.subject_name
                 FROM attendance a
                 JOIN enrollments e ON a.enrollment_id = e.enrollment_id
                 JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
                 JOIN subjects s ON fs.subject_id = s.subject_id
                 WHERE e.student_id = ?`,
                [studentId]
            );

            const totalSessions = attendanceRows.length;
            const attendedSessions = attendanceRows.filter(r => r.status === "PRESENT").length;
            const overallPercentage = totalSessions > 0
                ? ((attendedSessions / totalSessions) * 100).toFixed(1)
                : "100.0";

            // Subject-wise attendance calculation for all enrolled subjects
            const subjectAttendance = {};
            for (const att of attendanceRows) {
                if (!subjectAttendance[att.subject_code]) {
                    subjectAttendance[att.subject_code] = {
                        name: att.subject_name,
                        total: 0,
                        present: 0
                    };
                }
                subjectAttendance[att.subject_code].total++;
                if (att.status === "PRESENT") {
                    subjectAttendance[att.subject_code].present++;
                }
            }

            const subjectBreakdown = enrollmentRows.map(en => {
                const sub = subjectAttendance[en.subject_code];
                if (sub && sub.total > 0) {
                    const pct = ((sub.present / sub.total) * 100).toFixed(1);
                    return {
                        code: en.subject_code,
                        name: en.subject_name,
                        attended: sub.present,
                        total: sub.total,
                        percentage: pct,
                        hasRecords: true,
                        isShortage: parseFloat(pct) < 75.0
                    };
                }
                return {
                    code: en.subject_code,
                    name: en.subject_name,
                    attended: 0,
                    total: 0,
                    percentage: "N/A",
                    hasRecords: false,
                    isShortage: false
                };
            });

            // 4. Fetch examination results
            const [resultRows] = await db.query(
                `SELECT r.marks AS marks_obtained, ex.exam_type, ex.max_marks,
                        s.subject_code, s.subject_name, r.grade
                 FROM results r
                 JOIN enrollments e ON r.enrollment_id = e.enrollment_id
                 JOIN examinations ex ON r.exam_id = ex.exam_id
                 JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
                 JOIN subjects s ON fs.subject_id = s.subject_id
                 WHERE e.student_id = ?`,
                [studentId]
            );

            // 5. Fetch fee invoices
            const [feeRows] = await db.query(
                `SELECT receipt_no, fee_type, amount_due, amount_paid, status, due_date, payment_date
                 FROM fees
                 WHERE student_id = ?`,
                [studentId]
            );

            // 6. Fetch active timetable slots
            const [timetableRows] = await db.query(
                `SELECT t.day_of_week, t.start_time, t.end_time, t.room_no AS room_number,
                        s.subject_code, s.subject_name, CONCAT(f.first_name, ' ', f.last_name) AS instructor
                 FROM timetable t
                 JOIN faculty_subjects fs ON t.assignment_id = fs.assignment_id
                 JOIN subjects s ON fs.subject_id = s.subject_id
                 JOIN faculty f ON fs.faculty_id = f.faculty_id
                 JOIN enrollments e ON e.assignment_id = fs.assignment_id AND e.student_id = ?
                 WHERE t.status = 'ACTIVE'
                 ORDER BY FIELD(t.day_of_week, 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'), t.start_time`,
                [studentId]
            );

            // Build structured text summary for LLM context grounding
            let summaryText = `STUDENT ACADEMIC PROFILE:\n`;
            summaryText += `- Student Name: ${student.first_name} ${student.last_name}\n`;
            summaryText += `- USN / ID: ${student.usn}\n`;
            summaryText += `- Current Semester: Semester ${student.current_semester}\n`;
            summaryText += `- Enrollment Status: ${student.status}\n\n`;

            summaryText += `ENROLLED SUBJECTS (${enrollmentRows.length}):\n`;
            enrollmentRows.forEach(en => {
                summaryText += `* [${en.subject_code}] ${en.subject_name} (${en.credits} Credits) - Instructor: ${en.faculty_name || "TBA"}\n`;
            });
            summaryText += `\n`;

            summaryText += `ATTENDANCE SUMMARY:\n`;
            summaryText += `- Overall Attendance: ${overallPercentage}% (${attendedSessions}/${totalSessions} sessions attended)\n`;
            summaryText += `- Attendance Status: ${parseFloat(overallPercentage) < 75.0 ? "ATTENDANCE SHORTAGE (< 75.0% threshold)" : "Satisfactory (>= 75.0%)"}\n`;
            if (subjectBreakdown.length > 0) {
                summaryText += `- Subject Breakdown:\n`;
                subjectBreakdown.forEach(sb => {
                    if (sb.hasRecords) {
                        summaryText += `  * [${sb.code}] ${sb.name}: ${sb.percentage}% (${sb.attended}/${sb.total} sessions attended)${sb.isShortage ? " [SHORTAGE]" : ""}\n`;
                    } else {
                        summaryText += `  * [${sb.code}] ${sb.name}: No attendance sessions recorded yet (0 sessions conducted)\n`;
                    }
                });
            }
            summaryText += `\n`;

            summaryText += `EXAMINATION RESULTS (${resultRows.length}):\n`;
            if (resultRows.length === 0) {
                summaryText += `No published examination results available yet for this semester.\n`;
            } else {
                resultRows.forEach(res => {
                    summaryText += `* ${res.exam_type} - [${res.subject_code}] ${res.subject_name}: ${res.marks_obtained}/${res.max_marks} (Grade: ${res.grade || "N/A"})\n`;
                });
            }
            summaryText += `\n`;

            summaryText += `FEE INVOICE & PAYMENT STATUS:\n`;
            if (feeRows.length === 0) {
                summaryText += `No pending or billed fee invoices on record.\n`;
            } else {
                feeRows.forEach(f => {
                    const due = Number(f.amount_due);
                    const paid = Number(f.amount_paid);
                    const balance = Math.max(0, due - paid);
                    const payDate = f.payment_date ? new Date(f.payment_date).toISOString().split('T')[0] : "N/A";
                    summaryText += `* Fee Invoice Details:\n`;
                    summaryText += `  - Fee Type: ${f.fee_type}\n`;
                    summaryText += `  - Receipt Number: #${f.receipt_no}\n`;
                    summaryText += `  - Amount Due: ₹${due.toLocaleString()}\n`;
                    summaryText += `  - Amount Paid: ₹${paid.toLocaleString()}\n`;
                    summaryText += `  - Outstanding Balance: ₹${balance.toLocaleString()}\n`;
                    summaryText += `  - Payment Status: ${f.status}\n`;
                    summaryText += `  - Payment Date: ${payDate} (Personal transaction date)\n`;
                });
            }
            summaryText += `\n`;

            summaryText += `TIMETABLE SCHEDULE (${timetableRows.length} active slots):\n`;
            timetableRows.forEach(t => {
                summaryText += `* ${t.day_of_week} ${t.start_time.substring(0, 5)} - ${t.end_time.substring(0, 5)} | ${t.subject_code} (${t.subject_name}) | ${t.room_number} | Faculty: ${t.instructor}\n`;
            });

            return {
                found: true,
                role: "STUDENT",
                profile: student,
                enrollments: enrollmentRows,
                attendance: { overallPercentage, attendedSessions, totalSessions, subjectBreakdown },
                results: resultRows,
                fees: feeRows,
                timetable: timetableRows,
                summary: summaryText
            };
        } catch (err) {
            console.error("[AUTHORIZED DATA ERROR] Student context resolution failed:", err.message);
            return {
                found: false,
                summary: "Error resolving authenticated student records."
            };
        }
    }

    /**
     * Resolve academic context for a FACULTY member
     * @param {number} userId - From verified JWT payload (req.user.user_id)
     * @returns {Promise<Object>} Formatted faculty academic context
     */
    async getFacultyAcademicContext(userId) {
        try {
            const faculty = await facultyService.getFacultyByUserId(userId);
            if (!faculty) {
                return {
                    found: false,
                    summary: "No faculty member record found for this user account."
                };
            }

            const facultyId = faculty.faculty_id;

            // Assigned subjects
            const [assignments] = await db.query(
                `SELECT fs.assignment_id, fs.academic_year, fs.section,
                        s.subject_code, s.subject_name, s.credits
                 FROM faculty_subjects fs
                 JOIN subjects s ON fs.subject_id = s.subject_id
                 WHERE fs.faculty_id = ? AND fs.status = 'ACTIVE'`,
                [facultyId]
            );

            // Teaching timetable
            const [timetable] = await db.query(
                `SELECT t.day_of_week, t.start_time, t.end_time, t.room_no AS room_number,
                        s.subject_code, s.subject_name, fs.section
                 FROM timetable t
                 JOIN faculty_subjects fs ON t.assignment_id = fs.assignment_id
                 JOIN subjects s ON fs.subject_id = s.subject_id
                 WHERE fs.faculty_id = ? AND t.status = 'ACTIVE'
                 ORDER BY FIELD(t.day_of_week, 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'), t.start_time`,
                [facultyId]
            );

            let summaryText = `FACULTY ACADEMIC PROFILE:\n`;
            summaryText += `- Faculty Name: ${faculty.first_name} ${faculty.last_name}\n`;
            summaryText += `- Employee ID: ${faculty.employee_id}\n`;
            summaryText += `- Designation: ${faculty.designation}\n`;
            summaryText += `- Department ID: ${faculty.department_id}\n\n`;

            summaryText += `ASSIGNED TEACHING SUBJECTS (${assignments.length}):\n`;
            assignments.forEach(asgn => {
                summaryText += `* [${asgn.subject_code}] ${asgn.subject_name} (${asgn.credits} Credits) - Section ${asgn.section} (${asgn.academic_year})\n`;
            });
            summaryText += `\n`;

            summaryText += `TEACHING SCHEDULE (${timetable.length} weekly slots):\n`;
            timetable.forEach(t => {
                summaryText += `* ${t.day_of_week} ${t.start_time.substring(0, 5)} - ${t.end_time.substring(0, 5)} | ${t.subject_code} (${t.subject_name}) | Section ${t.section} | ${t.room_number}\n`;
            });

            return {
                found: true,
                role: "FACULTY",
                profile: faculty,
                assignments,
                timetable,
                summary: summaryText
            };
        } catch (err) {
            console.error("[AUTHORIZED DATA ERROR] Faculty context resolution failed:", err.message);
            return {
                found: false,
                summary: "Error resolving authenticated faculty records."
            };
        }
    }

    /**
     * Resolve academic context for an ADMINISTRATOR
     * @returns {Promise<Object>} Formatted administrator system context
     */
    async getAdminContext() {
        try {
            const [userCnt] = await db.query("SELECT COUNT(*) AS count FROM users WHERE status='ACTIVE'");
            const [studentCnt] = await db.query("SELECT COUNT(*) AS count FROM students WHERE status='ACTIVE'");
            const [facultyCnt] = await db.query("SELECT COUNT(*) AS count FROM faculty WHERE status='ACTIVE'");
            const [courseCnt] = await db.query("SELECT COUNT(*) AS count FROM courses WHERE status='ACTIVE'");
            const [subjectCnt] = await db.query("SELECT COUNT(*) AS count FROM subjects WHERE status='ACTIVE'");

            let summaryText = `ADMINISTRATOR SYSTEM OVERVIEW:\n`;
            summaryText += `- Active User Accounts: ${userCnt[0].count}\n`;
            summaryText += `- Enrolled Students: ${studentCnt[0].count}\n`;
            summaryText += `- Active Faculty Members: ${facultyCnt[0].count}\n`;
            summaryText += `- Active Academic Programs: ${courseCnt[0].count}\n`;
            summaryText += `- Active Course Subjects: ${subjectCnt[0].count}\n`;

            return {
                found: true,
                role: "ADMIN",
                summary: summaryText
            };
        } catch (err) {
            console.error("[AUTHORIZED DATA ERROR] Admin context resolution failed:", err.message);
            return {
                found: false,
                summary: "Error resolving system statistics."
            };
        }
    }
}

module.exports = new AuthorizedAcademicDataService();
