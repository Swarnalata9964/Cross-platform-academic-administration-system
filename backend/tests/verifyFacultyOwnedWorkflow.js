/**
 * Academic Administration System
 * Verification Suite: Faculty-Owned Academic Workflow
 *
 * SAFETY GUARD:
 * - Runs ONLY against `academic_administration_system_qa`.
 * - Aborts immediately if connected to any other database.
 * - Cleans up all created test records in the QA database.
 */

require("dotenv").config({ path: "backend/.env" });
process.env.DB_NAME = "academic_administration_system_qa";

const http = require("http");
const db = require("../config/database");
const app = require("../app");
const { generateToken } = require("../utils/token");

// Track created test records for guaranteed cleanup
const cleanup = {
    enrollmentIds: [],
    attendanceIds: [],
    sessionIds: [],
    resultIds: []
};

let server = null;
let serverPort = null;

// Helper to make HTTP requests
const makeRequest = (options) => {
    return new Promise((resolve, reject) => {
        const payload = options.body ? JSON.stringify(options.body) : null;
        const headers = { ...options.headers };

        if (payload) {
            headers["Content-Type"] = "application/json";
            headers["Content-Length"] = Buffer.byteLength(payload);
        }

        const req = http.request(
            {
                hostname: "127.0.0.1",
                port: serverPort,
                path: options.path,
                method: options.method || "GET",
                headers
            },
            (res) => {
                let responseBody = "";
                res.on("data", (chunk) => { responseBody += chunk; });
                res.on("end", () => {
                    let parsed;
                    try {
                        parsed = JSON.parse(responseBody);
                    } catch (_) {
                        parsed = responseBody;
                    }
                    resolve({
                        status: res.statusCode,
                        headers: res.headers,
                        body: parsed
                    });
                });
            }
        );

        req.on("error", (err) => reject(err));
        if (payload) {
            req.write(payload);
        }
        req.end();
    });
};

const runSuite = async () => {
    console.log("==================================================================");
    console.log("QA SUITE: FACULTY-OWNED ACADEMIC WORKFLOW VERIFICATION");
    console.log("==================================================================");

    // ── DATABASE SAFETY CHECK ────────────────────────────────────────────────
    const [dbRow] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbRow[0].current_db;
    console.log(`[SAFETY CHECK] Connected Database: ${currentDb}`);

    if (currentDb !== "academic_administration_system_qa") {
        throw new Error(`CRITICAL DATABASE SAFETY ABORT: Expected 'academic_administration_system_qa', got '${currentDb}'!`);
    }
    console.log("[SAFETY CHECK] Verified: Running strictly against QA database.\n");

    // ── START HTTP SERVER ────────────────────────────────────────────────────
    await new Promise((resolve) => {
        server = http.createServer(app);
        server.listen(0, "127.0.0.1", () => {
            serverPort = server.address().port;
            console.log(`[TEST SERVER] Listening on http://127.0.0.1:${serverPort}\n`);
            resolve();
        });
    });

    // ── GENERATE TEST TOKENS ────────────────────────────────────────────────
    const [users] = await db.query("SELECT user_id, email, role, token_version FROM users");
    const userMap = {};
    users.forEach(u => { userMap[u.email] = u; });

    const adminUser = userMap["admin.qa@example.test"];
    const faculty1User = userMap["faculty.alan@example.test"];  // faculty_id: 1, assignments: 1, 3
    const faculty2User = userMap["faculty.grace@example.test"]; // faculty_id: 2, assignment: 2
    const student1User = userMap["student.alice@example.test"];  // student_id: 1
    const student2User = userMap["student.bob@example.test"];    // student_id: 2

    const adminToken = generateToken({ user_id: adminUser.user_id, role: adminUser.role, token_version: adminUser.token_version });
    const faculty1Token = generateToken({ user_id: faculty1User.user_id, role: faculty1User.role, token_version: faculty1User.token_version });
    const faculty2Token = generateToken({ user_id: faculty2User.user_id, role: faculty2User.role, token_version: faculty2User.token_version });
    const student1Token = generateToken({ user_id: student1User.user_id, role: student1User.role, token_version: student1User.token_version });
    const student2Token = generateToken({ user_id: student2User.user_id, role: student2User.role, token_version: student2User.token_version });

    let passedTests = 0;
    let failedTests = 0;

    const assert = (scenarioNum, description, condition, actualInfo) => {
        if (condition) {
            console.log(`  [PASS] Scenario ${scenarioNum}: ${description}`);
            passedTests++;
        } else {
            console.error(`  [FAIL] Scenario ${scenarioNum}: ${description}`);
            if (actualInfo) console.error(`         Actual:`, actualInfo);
            failedTests++;
        }
    };

    try {
        // ======================================================================
        // GROUP 1: STUDENT ENROLLMENT OWNERSHIP
        // ======================================================================
        console.log("--- Group 1: Student Enrollment Ownership ---");

        // 1.1 Faculty 1 enrolls student 5 into assigned subject (assignment 1) -> 201 Created
        const res1_1 = await makeRequest({
            method: "POST",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                student_id: 5,
                assignment_id: 1,
                enrolled_on: "2025-08-01",
                status: "ACTIVE"
            }
        });
        const createdEnrollmentId = res1_1.body?.enrollment?.enrollment_id;
        if (createdEnrollmentId) cleanup.enrollmentIds.push(createdEnrollmentId);
        assert("1.1", "Faculty 1 enrolls student into assigned subject (assignment 1) -> 201 Created",
            res1_1.status === 201 && res1_1.body?.success === true && createdEnrollmentId, res1_1.body);

        // 1.2 Faculty 1 attempts to enroll student 6 into UNASSIGNED subject (assignment 2, owned by Faculty 2) -> 403 Forbidden
        const res1_2 = await makeRequest({
            method: "POST",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                student_id: 6,
                assignment_id: 2,
                enrolled_on: "2025-08-01",
                status: "ACTIVE"
            }
        });
        assert("1.2", "Faculty 1 attempts to enroll student into UNASSIGNED subject (assignment 2) -> 403 Forbidden",
            res1_2.status === 403 && res1_2.body?.success === false, res1_2.body);

        // 1.3 Faculty 1 updates status of owned enrollment (deactivate) -> 200 OK
        const res1_3 = await makeRequest({
            method: "PATCH",
            path: `/api/enrollments/${createdEnrollmentId}/status`,
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: { status: "INACTIVE" }
        });
        assert("1.3", "Faculty 1 deactivates owned enrollment -> 200 OK",
            res1_3.status === 200 && res1_3.body?.success === true && res1_3.body?.enrollment?.status === "INACTIVE", res1_3.body);

        // Reactivate for subsequent tests
        await makeRequest({
            method: "PATCH",
            path: `/api/enrollments/${createdEnrollmentId}/status`,
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: { status: "ACTIVE" }
        });

        // 1.4 Faculty 1 attempts to update enrollment owned by Faculty 2 (enrollment 5, on assignment 2) -> 403 Forbidden
        const res1_4 = await makeRequest({
            method: "PATCH",
            path: `/api/enrollments/5/status`,
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: { status: "INACTIVE" }
        });
        assert("1.4", "Faculty 1 attempts to modify enrollment owned by Faculty 2 (enrollment 5) -> 403 Forbidden",
            res1_4.status === 403 && res1_4.body?.success === false, res1_4.body);

        // 1.5 Admin attempts direct enrollment creation -> 403 Forbidden
        const res1_5 = await makeRequest({
            method: "POST",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                student_id: 6,
                assignment_id: 1,
                enrolled_on: "2025-08-01",
                status: "ACTIVE"
            }
        });
        assert("1.5", "Admin attempts direct enrollment creation -> 403 Forbidden",
            res1_5.status === 403 && res1_5.body?.success === false, res1_5.body);

        // 1.6 Student attempts direct enrollment creation -> 403 Forbidden
        const res1_6 = await makeRequest({
            method: "POST",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${student1Token}` },
            body: {
                student_id: 1,
                assignment_id: 1,
                enrolled_on: "2025-08-01",
                status: "ACTIVE"
            }
        });
        assert("1.6", "Student attempts direct enrollment creation -> 403 Forbidden",
            res1_6.status === 403 && res1_6.body?.success === false, res1_6.body);

        // ======================================================================
        // GROUP 2: ATTENDANCE MARKING OWNERSHIP
        // ======================================================================
        console.log("\n--- Group 2: Attendance Marking Ownership ---");

        // 2.1 Faculty 1 marks attendance for student in assigned subject (enrollment 1, assignment 1) within time window -> 201 Created
        const res2_1 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:30:00"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-01",
                status: "PRESENT",
                remarks: "Regular attendance"
            }
        });
        const createdAttendanceId = res2_1.body?.attendance?.attendance_id;
        if (createdAttendanceId) cleanup.attendanceIds.push(createdAttendanceId);
        if (res2_1.body?.attendance?.session_id) cleanup.sessionIds.push(res2_1.body.attendance.session_id);
        assert("2.1", "Faculty 1 marks attendance for student in assigned subject (within hours) -> 201 Created",
            res2_1.status === 201 && res2_1.body?.success === true && createdAttendanceId, res2_1.body);

        // 2.2 Faculty 1 attempts to mark attendance for student in UNASSIGNED subject (enrollment 5, assignment 2) -> 403 Forbidden
        const res2_2 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:30:00"
            },
            body: {
                enrollment_id: 5,
                attendance_date: "2025-09-01",
                status: "PRESENT"
            }
        });
        assert("2.2", "Faculty 1 attempts to mark attendance for student in UNASSIGNED subject (enrollment 5) -> 403 Forbidden",
            res2_2.status === 403 && res2_2.body?.success === false, res2_2.body);

        // 2.3 Faculty 1 updates remarks/status of owned attendance record -> 200 OK
        const res2_3 = await makeRequest({
            method: "PUT",
            path: `/api/attendance/${createdAttendanceId}`,
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "11:00:00"
            },
            body: {
                status: "LATE",
                remarks: "Arrived 10 mins late"
            }
        });
        assert("2.3", "Faculty 1 updates status and remarks of owned attendance record -> 200 OK",
            res2_3.status === 200 && res2_3.body?.success === true && res2_3.body?.attendance?.status === "LATE", res2_3.body);

        // 2.4 Faculty 1 attempts to update attendance record belonging to Faculty 2 (e.g. attendance for enrollment 5) -> 403 Forbidden
        // First create attendance as Faculty 2 for enrollment 5
        const fac2Att = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty2Token}`,
                "x-test-time": "10:30:00"
            },
            body: {
                enrollment_id: 5,
                attendance_date: "2025-09-02",
                status: "PRESENT"
            }
        });
        const fac2AttId = fac2Att.body?.attendance?.attendance_id;
        if (fac2AttId) cleanup.attendanceIds.push(fac2AttId);
        if (fac2Att.body?.attendance?.session_id) cleanup.sessionIds.push(fac2Att.body.attendance.session_id);

        const res2_4 = await makeRequest({
            method: "PUT",
            path: `/api/attendance/${fac2AttId}`,
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "11:00:00"
            },
            body: {
                status: "ABSENT"
            }
        });
        assert("2.4", "Faculty 1 attempts to update attendance owned by Faculty 2 -> 403 Forbidden",
            res2_4.status === 403 && res2_4.body?.success === false, res2_4.body);

        // 2.5 Admin attempts direct attendance creation -> 403 Forbidden
        const res2_5 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${adminToken}`,
                "x-test-time": "10:30:00"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-03",
                status: "PRESENT"
            }
        });
        assert("2.5", "Admin attempts direct attendance creation -> 403 Forbidden",
            res2_5.status === 403 && res2_5.body?.success === false, res2_5.body);

        // 2.6 Student attempts direct attendance creation -> 403 Forbidden
        const res2_6 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${student1Token}`,
                "x-test-time": "10:30:00"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-03",
                status: "PRESENT"
            }
        });
        assert("2.6", "Student attempts direct attendance creation -> 403 Forbidden",
            res2_6.status === 403 && res2_6.body?.success === false, res2_6.body);

        // ======================================================================
        // GROUP 3: ATTENDANCE TIME WINDOW BOUNDARIES (Asia/Kolkata)
        // ======================================================================
        console.log("\n--- Group 3: Attendance Time Window Boundaries (09:00 - 17:00) ---");

        // 3.1 Boundary 1: 08:59:59 (1 second before window start) -> 403 Forbidden
        const res3_1 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "08:59:59"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-04",
                status: "PRESENT"
            }
        });
        assert("3.1", "Time 08:59:59 (before window) -> 403 Forbidden",
            res3_1.status === 403 && res3_1.body?.message?.includes("09:00 AM and 05:00 PM"), res3_1.body);

        // 3.2 Boundary 2: 09:00:00 (exact window start, inclusive) -> 201 Created
        const res3_2 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "09:00:00"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-04",
                status: "PRESENT"
            }
        });
        if (res3_2.body?.attendance?.attendance_id) cleanup.attendanceIds.push(res3_2.body.attendance.attendance_id);
        if (res3_2.body?.attendance?.session_id) cleanup.sessionIds.push(res3_2.body.attendance.session_id);
        assert("3.2", "Time 09:00:00 (exact window start) -> 201 Created",
            res3_2.status === 201 && res3_2.body?.success === true, res3_2.body);

        // 3.3 Boundary 3: 16:59:59 (1 second before window end, inclusive) -> 201 Created
        const res3_3 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "16:59:59"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-05",
                status: "PRESENT"
            }
        });
        if (res3_3.body?.attendance?.attendance_id) cleanup.attendanceIds.push(res3_3.body.attendance.attendance_id);
        if (res3_3.body?.attendance?.session_id) cleanup.sessionIds.push(res3_3.body.attendance.session_id);
        assert("3.3", "Time 16:59:59 (1 second before window end) -> 201 Created",
            res3_3.status === 201 && res3_3.body?.success === true, res3_3.body);

        // 3.4 Boundary 4: 17:00:00 (exact window end, exclusive) -> 403 Forbidden
        const res3_4 = await makeRequest({
            method: "POST",
            path: "/api/attendance",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "17:00:00"
            },
            body: {
                enrollment_id: 1,
                attendance_date: "2025-09-06",
                status: "PRESENT"
            }
        });
        assert("3.4", "Time 17:00:00 (exact window end) -> 403 Forbidden",
            res3_4.status === 403 && res3_4.body?.message?.includes("09:00 AM and 05:00 PM"), res3_4.body);

        // ======================================================================
        // GROUP 4: RESULTS MANAGEMENT OWNERSHIP
        // ======================================================================
        console.log("\n--- Group 4: Results Management Ownership ---");

        // 4.1 Faculty 1 records result for exam 2 (on assignment 1, enrollment 2) -> 201 Created
        const res4_1 = await makeRequest({
            method: "POST",
            path: "/api/results",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: 2,
                enrollment_id: 2,
                marks: 88.5,
                grade: "A",
                remarks: "Excellent work"
            }
        });
        const createdResultId = res4_1.body?.result?.result_id;
        if (createdResultId) cleanup.resultIds.push(createdResultId);
        assert("4.1", "Faculty 1 records result for exam belonging to assigned subject (exam 2) -> 201 Created",
            res4_1.status === 201 && res4_1.body?.success === true && createdResultId, res4_1.body);

        // 4.2 Faculty 1 attempts to record result for exam belonging to UNASSIGNED subject (exam 3, on assignment 2 owned by Faculty 2) -> 403 Forbidden
        const res4_2 = await makeRequest({
            method: "POST",
            path: "/api/results",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: 3,
                enrollment_id: 5,
                marks: 40,
                grade: "B"
            }
        });
        assert("4.2", "Faculty 1 attempts to record result for exam on UNASSIGNED subject (exam 3) -> 403 Forbidden",
            res4_2.status === 403 && res4_2.body?.success === false, res4_2.body);

        // 4.3 Faculty 1 updates marks/grade of owned result -> 200 OK
        const res4_3 = await makeRequest({
            method: "PUT",
            path: `/api/results/${createdResultId}`,
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                marks: 92.0,
                grade: "A+"
            }
        });
        assert("4.3", "Faculty 1 updates marks and grade of owned result -> 200 OK",
            res4_3.status === 200 && res4_3.body?.success === true && res4_3.body?.result?.grade === "A+", res4_3.body);

        // 4.4 Faculty 1 attempts to update result belonging to Faculty 2 (result 5, on exam 3 / assignment 2) -> 403 Forbidden
        const res4_4 = await makeRequest({
            method: "PUT",
            path: "/api/results/5",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: { marks: 50 }
        });
        assert("4.4", "Faculty 1 attempts to update result belonging to Faculty 2 (result 5) -> 403 Forbidden",
            res4_4.status === 403 && res4_4.body?.success === false, res4_4.body);

        // 4.5 Admin attempts direct result creation -> 403 Forbidden
        const res4_5 = await makeRequest({
            method: "POST",
            path: "/api/results",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                exam_id: 2,
                enrollment_id: 3,
                marks: 75,
                grade: "B"
            }
        });
        assert("4.5", "Admin attempts direct result creation -> 403 Forbidden",
            res4_5.status === 403 && res4_5.body?.success === false, res4_5.body);

        // 4.6 Admin attempts direct result update -> 403 Forbidden
        const res4_6 = await makeRequest({
            method: "PUT",
            path: `/api/results/${createdResultId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { marks: 95 }
        });
        assert("4.6", "Admin attempts direct result update -> 403 Forbidden",
            res4_6.status === 403 && res4_6.body?.success === false, res4_6.body);

        // 4.7 Student attempts direct result creation -> 403 Forbidden
        const res4_7 = await makeRequest({
            method: "POST",
            path: "/api/results",
            headers: { Authorization: `Bearer ${student1Token}` },
            body: {
                exam_id: 2,
                enrollment_id: 1,
                marks: 100,
                grade: "A+"
            }
        });
        assert("4.7", "Student attempts direct result creation -> 403 Forbidden",
            res4_7.status === 403 && res4_7.body?.success === false, res4_7.body);

        // ======================================================================
        // GROUP 5: STUDENT RECORD ISOLATION
        // ======================================================================
        console.log("\n--- Group 5: Student Record Isolation ---");

        // 5.1 Student 1 requests GET /api/enrollments -> only Student 1 records
        const res5_1 = await makeRequest({
            method: "GET",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        const st1Enrollments = res5_1.body?.enrollments || [];
        const st1AllMatch = st1Enrollments.length > 0 && st1Enrollments.every(e => Number(e.student_id) === 1);
        assert("5.1", "Student 1 GET /api/enrollments returns strictly own enrollments",
            res5_1.status === 200 && st1AllMatch, { count: st1Enrollments.length, st1AllMatch });

        // 5.2 Student 1 requests GET /api/enrollments?student_id=2 -> forced to Student 1
        const res5_2 = await makeRequest({
            method: "GET",
            path: "/api/enrollments?student_id=2",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        const st1Forced = res5_2.body?.enrollments || [];
        const st1ForcedMatch = st1Forced.length > 0 && st1Forced.every(e => Number(e.student_id) === 1);
        assert("5.2", "Student 1 passing ?student_id=2 is forced to own records",
            res5_2.status === 200 && st1ForcedMatch, { count: st1Forced.length });

        // 5.3 Student 1 requests GET /api/attendance -> only Student 1 records
        const res5_3 = await makeRequest({
            method: "GET",
            path: "/api/attendance",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        const st1Attendance = res5_3.body?.attendance || [];
        const st1AttMatch = st1Attendance.every(a => Number(a.student_id) === 1);
        assert("5.3", "Student 1 GET /api/attendance returns strictly own attendance records",
            res5_3.status === 200 && st1AttMatch, { count: st1Attendance.length, st1AttMatch });

        // 5.4 Student 1 requests GET /api/results -> only Student 1 records
        const res5_4 = await makeRequest({
            method: "GET",
            path: "/api/results",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        const st1Results = res5_4.body?.results || [];
        const st1ResMatch = st1Results.every(r => Number(r.student_id) === 1);
        assert("5.4", "Student 1 GET /api/results returns strictly own results",
            res5_4.status === 200 && st1ResMatch, { count: st1Results.length, st1ResMatch });

        // ======================================================================
        // GROUP 6: FACULTY VIEWING ISOLATION
        // ======================================================================
        console.log("\n--- Group 6: Faculty Viewing Isolation ---");

        // 6.1 Faculty 1 requests GET /api/enrollments -> only assignments 1 & 3
        const res6_1 = await makeRequest({
            method: "GET",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${faculty1Token}` }
        });
        const fac1Enrollments = res6_1.body?.enrollments || [];
        const fac1AllMatch = fac1Enrollments.length > 0 && fac1Enrollments.every(e => Number(e.faculty_id) === 1);
        assert("6.1", "Faculty 1 GET /api/enrollments returns strictly assigned subjects (assignments 1 & 3)",
            res6_1.status === 200 && fac1AllMatch, { count: fac1Enrollments.length, fac1AllMatch });

        // 6.2 Faculty 1 requests GET /api/attendance?assignment_id=2 (unassigned) -> 403 Forbidden
        const res6_2 = await makeRequest({
            method: "GET",
            path: "/api/attendance?assignment_id=2",
            headers: { Authorization: `Bearer ${faculty1Token}` }
        });
        assert("6.2", "Faculty 1 requests GET /api/attendance for UNASSIGNED subject (assignment 2) -> 403 Forbidden",
            res6_2.status === 403 && res6_2.body?.success === false, res6_2.body);

        // 6.3 Faculty 1 requests GET /api/results?assignment_id=2 (unassigned) -> 403 Forbidden
        const res6_3 = await makeRequest({
            method: "GET",
            path: "/api/results?assignment_id=2",
            headers: { Authorization: `Bearer ${faculty1Token}` }
        });
        assert("6.3", "Faculty 1 requests GET /api/results for UNASSIGNED subject (assignment 2) -> 403 Forbidden",
            res6_3.status === 403 && res6_3.body?.success === false, res6_3.body);

        // ======================================================================
        // GROUP 7: ADMINISTRATIVE READ-ONLY OVERSIGHT
        // ======================================================================
        console.log("\n--- Group 7: Administrative Read-Only Oversight ---");

        // 7.1 Admin requests GET /api/enrollments -> 200 OK with all records
        const res7_1 = await makeRequest({
            method: "GET",
            path: "/api/enrollments",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert("7.1", "Admin GET /api/enrollments returns all records for oversight -> 200 OK",
            res7_1.status === 200 && res7_1.body?.success === true && res7_1.body?.enrollments?.length >= 16,
            { count: res7_1.body?.enrollments?.length });

        // 7.2 Admin requests GET /api/attendance -> 200 OK with all records
        const res7_2 = await makeRequest({
            method: "GET",
            path: "/api/attendance",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert("7.2", "Admin GET /api/attendance returns all records for oversight -> 200 OK",
            res7_2.status === 200 && res7_2.body?.success === true && res7_2.body?.attendance?.length >= 40,
            { count: res7_2.body?.attendance?.length });

        // 7.3 Admin requests GET /api/results -> 200 OK with all records
        const res7_3 = await makeRequest({
            method: "GET",
            path: "/api/results",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert("7.3", "Admin GET /api/results returns all records for oversight -> 200 OK",
            res7_3.status === 200 && res7_3.body?.success === true && res7_3.body?.results?.length >= 10,
            { count: res7_3.body?.results?.length });

        // ======================================================================
        // GROUP 8: UNRELATED CORE FUNCTIONALITY PRESERVATION
        // ======================================================================
        console.log("\n--- Group 8: Unrelated Core Functionality Preservation ---");

        // 8.1 GET /api/subjects -> 200 OK
        const res8_1 = await makeRequest({
            method: "GET",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${faculty1Token}` }
        });
        assert("8.1", "Core route GET /api/subjects remains intact -> 200 OK",
            res8_1.status === 200 && res8_1.body?.success === true, { count: res8_1.body?.subjects?.length });

        // 8.2 GET /api/departments -> 200 OK
        const res8_2 = await makeRequest({
            method: "GET",
            path: "/api/departments",
            headers: { Authorization: `Bearer ${faculty1Token}` }
        });
        assert("8.2", "Core route GET /api/departments remains intact -> 200 OK",
            res8_2.status === 200 && res8_2.body?.success === true, { count: res8_2.body?.departments?.length });

        // 8.3 GET /api/courses -> 200 OK
        const res8_3 = await makeRequest({
            method: "GET",
            path: "/api/courses",
            headers: { Authorization: `Bearer ${faculty1Token}` }
        });
        assert("8.3", "Core route GET /api/courses remains intact -> 200 OK",
            res8_3.status === 200 && res8_3.body?.success === true, { count: res8_3.body?.courses?.length });

    } finally {
        // ── GUARANTEED CLEANUP OF TEST RECORDS ────────────────────────────────
        console.log("\n--- Cleaning up temporary test records from QA database ---");
        try {
            if (cleanup.resultIds.length > 0) {
                await db.query("DELETE FROM results WHERE result_id IN (?)", [cleanup.resultIds]);
                console.log(`Cleaned up ${cleanup.resultIds.length} test result records.`);
            }
            if (cleanup.attendanceIds.length > 0) {
                await db.query("DELETE FROM attendance WHERE attendance_id IN (?)", [cleanup.attendanceIds]);
                console.log(`Cleaned up ${cleanup.attendanceIds.length} test attendance records.`);
            }
            if (cleanup.sessionIds.length > 0) {
                await db.query("DELETE FROM attendance_sessions WHERE session_id IN (?)", [cleanup.sessionIds]);
                console.log(`Cleaned up ${cleanup.sessionIds.length} test attendance sessions.`);
            }
            if (cleanup.enrollmentIds.length > 0) {
                await db.query("DELETE FROM enrollments WHERE enrollment_id IN (?)", [cleanup.enrollmentIds]);
                console.log(`Cleaned up ${cleanup.enrollmentIds.length} test enrollment records.`);
            }
        } catch (cleanupErr) {
            console.error("Cleanup error:", cleanupErr.message);
        }

        if (server) {
            server.close();
            console.log("[TEST SERVER] Stopped.");
        }
        await db.end();
    }

    console.log("\n==================================================================");
    console.log(`TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED out of ${passedTests + failedTests} tests`);
    console.log("==================================================================");

    if (failedTests > 0) {
        process.exit(1);
    }
};

runSuite().catch((err) => {
    console.error("Fatal test error:", err);
    process.exit(1);
});
