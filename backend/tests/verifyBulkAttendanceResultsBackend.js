/**
 * Academic Administration System
 * Verification Suite: Bulk Attendance & Results Approval Workflow (Phase 2)
 *
 * SAFETY GUARD:
 * - Runs ONLY against `academic_administration_system_qa`.
 * - Aborts immediately if connected to any other database.
 * - Cleans up all created test records in the QA database.
 * - Preserves historical 40 attendance and 10 results records.
 */

require("dotenv").config({ path: "backend/.env" });
process.env.DB_NAME = "academic_administration_system_qa";

const http = require("http");
const db = require("../config/database");
const app = require("../app");
const { generateToken } = require("../utils/token");

// Track created test records for guaranteed cleanup
const cleanup = {
    sessionIds: [],
    attendanceIds: [],
    submissionIds: [],
    resultIds: [],
    examIds: []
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
    console.log("QA SUITE: BULK ATTENDANCE & RESULTS APPROVAL WORKFLOW (PHASE 2)");
    console.log("==================================================================");

    // ── DATABASE SAFETY CHECK ────────────────────────────────────────────────
    const [dbRow] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbRow[0].current_db;
    console.log(`[SAFETY CHECK] Connected Database: ${currentDb}`);

    if (currentDb !== "academic_administration_system_qa") {
        throw new Error(`CRITICAL DATABASE SAFETY ABORT: Expected 'academic_administration_system_qa', got '${currentDb}'!`);
    }
    console.log("[SAFETY CHECK] Verified: Running strictly against QA database.\n");

    // Baseline record counts
    const [attBaseline] = await db.query("SELECT COUNT(*) AS count FROM attendance");
    const [resBaseline] = await db.query("SELECT COUNT(*) AS count FROM results");
    console.log(`[BASELINE] Attendance records: ${attBaseline[0].count} (Expected: 40)`);
    console.log(`[BASELINE] Results records:    ${resBaseline[0].count} (Expected: 10)\n`);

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
    const student1User = userMap["student.alice@example.test"];  // student_id: 1, enrollment_id: 1
    const student2User = userMap["student.bob@example.test"];    // student_id: 2, enrollment_id: 2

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
        // SECTION 1: BULK ATTENDANCE WORKFLOW (Scenarios 1 - 9)
        // ======================================================================
        console.log("--- Section 1: Bulk Attendance Workflow ---");

        // Scenario 1: Complete bulk attendance submission (201 Created, is_locked = 1)
        // Assignment 1 has 4 active students (enrollments 1, 2, 3, 4)
        const res1 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-15",
                session_name: "LECTURE_01",
                records: [
                    { enrollment_id: 1, status: "PRESENT", remarks: "On time" },
                    { enrollment_id: 2, status: "PRESENT", remarks: "On time" },
                    { enrollment_id: 3, status: "PRESENT", remarks: "Present in class" },
                    { enrollment_id: 4, status: "ABSENT", remarks: "Unexcused" }
                ]
            }
        });
        const createdSessionId = res1.body?.session?.session_id;
        if (createdSessionId) {
            cleanup.sessionIds.push(createdSessionId);
            // Fetch created attendance IDs for cleanup
            const [attRows] = await db.query("SELECT attendance_id FROM attendance WHERE session_id = ?", [createdSessionId]);
            attRows.forEach(r => cleanup.attendanceIds.push(r.attendance_id));
        }

        assert("1", "Complete bulk attendance submission -> 201 Created (session locked, count = 4)",
            res1.status === 201 && res1.body?.success === true && res1.body?.session?.is_locked === 1 && res1.body?.count === 4,
            res1.body);

        // Scenario 2: Missing student rejection (400 Bad Request)
        const res2 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-16",
                session_name: "LECTURE_02",
                records: [
                    { enrollment_id: 1, status: "PRESENT" },
                    { enrollment_id: 2, status: "PRESENT" },
                    { enrollment_id: 3, status: "PRESENT" }
                    // missing enrollment 4
                ]
            }
        });
        assert("2", "Missing student in bulk attendance sheet -> 400 Bad Request",
            res2.status === 400 && res2.body?.message?.includes("Missing"),
            res2.body);

        // Scenario 3: Duplicate student rejection (400 Bad Request)
        const res3 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-16",
                session_name: "LECTURE_02",
                records: [
                    { enrollment_id: 1, status: "PRESENT" },
                    { enrollment_id: 2, status: "PRESENT" },
                    { enrollment_id: 3, status: "PRESENT" },
                    { enrollment_id: 4, status: "PRESENT" },
                    { enrollment_id: 1, status: "ABSENT" } // Duplicate
                ]
            }
        });
        assert("3", "Duplicate student in bulk attendance sheet -> 400 Bad Request",
            res3.status === 400 && res3.body?.message?.includes("Duplicate"),
            res3.body);

        // Scenario 4: Ineligible student rejection (400 Bad Request)
        const res4 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-16",
                session_name: "LECTURE_02",
                records: [
                    { enrollment_id: 1, status: "PRESENT" },
                    { enrollment_id: 2, status: "PRESENT" },
                    { enrollment_id: 3, status: "PRESENT" },
                    { enrollment_id: 5, status: "PRESENT" } // Enrollment 5 belongs to assignment 2
                ]
            }
        });
        assert("4", "Ineligible student from another subject -> 400 Bad Request",
            res4.status === 400 && res4.body?.message?.includes("not an active enrolled student"),
            res4.body);

        // Scenario 5: Unauthorized subject rejection (403 Forbidden)
        const res5 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 2, // Owned by Faculty 2
                attendance_date: "2025-09-16",
                session_name: "LECTURE_02",
                records: [
                    { enrollment_id: 5, status: "PRESENT" },
                    { enrollment_id: 6, status: "PRESENT" },
                    { enrollment_id: 7, status: "PRESENT" },
                    { enrollment_id: 8, status: "PRESENT" }
                ]
            }
        });
        assert("5", "Faculty attempts bulk attendance on UNASSIGNED subject -> 403 Forbidden",
            res5.status === 403 && res5.body?.success === false,
            res5.body);

        // Scenario 6: Duplicate attendance session rejection (409 Conflict)
        const res6 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-15",
                session_name: "LECTURE_01", // Duplicate tuple (assignment 1, 2025-09-15, LECTURE_01)
                records: [
                    { enrollment_id: 1, status: "PRESENT" },
                    { enrollment_id: 2, status: "PRESENT" },
                    { enrollment_id: 3, status: "PRESENT" },
                    { enrollment_id: 4, status: "PRESENT" }
                ]
            }
        });
        assert("6", "Duplicate attendance session (same assignment, date, name) -> 409 Conflict",
            res6.status === 409 && res6.body?.message?.includes("already exists"),
            res6.body);

        // Scenario 7: Attendance lock enforcement (409 Conflict on modify attempt)
        // Attempt to update record 1 belonging to the locked session created in Scenario 1
        const lockedRecordId = cleanup.attendanceIds[0];
        const res7_put = await makeRequest({
            method: "PUT",
            path: `/api/attendance/${lockedRecordId}`,
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "11:00:00"
            },
            body: {
                status: "ABSENT",
                remarks: "Attempt to change locked record"
            }
        });
        const res7_patch = await makeRequest({
            method: "PATCH",
            path: `/api/attendance/${lockedRecordId}/status`,
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "11:00:00"
            },
            body: {
                status: "ABSENT"
            }
        });
        assert("7", "Attendance lock enforcement on PUT & PATCH -> 409 Conflict",
            res7_put.status === 409 && res7_patch.status === 409 &&
            res7_put.body?.message?.includes("locked session") && res7_patch.body?.message?.includes("locked session"),
            { put: res7_put.body, patch: res7_patch.body });

        // Scenario 8: Transaction rollback on partial failure
        // Pass payload with 3 valid items and 1 item with an invalid status to trigger rollback
        const [preSessCount] = await db.query("SELECT COUNT(*) AS c FROM attendance_sessions");
        const [preAttCount] = await db.query("SELECT COUNT(*) AS c FROM attendance");

        const res8 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-17",
                session_name: "ROLLBACK_TEST",
                records: [
                    { enrollment_id: 1, status: "PRESENT" },
                    { enrollment_id: 2, status: "PRESENT" },
                    { enrollment_id: 3, status: "PRESENT" },
                    { enrollment_id: 4, status: "INVALID_STATUS" } // Triggers validation failure
                ]
            }
        });
        const [postSessCount] = await db.query("SELECT COUNT(*) AS c FROM attendance_sessions");
        const [postAttCount] = await db.query("SELECT COUNT(*) AS c FROM attendance");
        assert("8", "Transaction rollback: no partial session or attendance records committed on failure",
            res8.status === 400 && preSessCount[0].c === postSessCount[0].c && preAttCount[0].c === postAttCount[0].c,
            { status: res8.status, preSess: preSessCount[0].c, postSess: postSessCount[0].c });

        // Scenario 8b: Rejection of LATE status in bulk attendance (only PRESENT, ABSENT allowed)
        const res8b = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: {
                Authorization: `Bearer ${faculty1Token}`,
                "x-test-time": "10:00:00"
            },
            body: {
                assignment_id: 1,
                attendance_date: "2025-09-17",
                session_name: "LATE_REJECTION_TEST",
                records: [
                    { enrollment_id: 1, status: "PRESENT" },
                    { enrollment_id: 2, status: "PRESENT" },
                    { enrollment_id: 3, status: "LATE" },
                    { enrollment_id: 4, status: "ABSENT" }
                ]
            }
        });
        assert("8b", "Rejection of LATE status in bulk attendance -> 400 Bad Request",
            res8b.status === 400 && res8b.body?.message?.includes("Allowed: PRESENT, ABSENT"),
            res8b.body);

        // Scenario 9: Attendance time boundaries (09:00 - 17:00 Asia/Kolkata)
        // 9.1: 08:59:59 -> 403 Forbidden
        const res9_1 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}`, "x-test-time": "08:59:59" },
            body: {
                assignment_id: 1, attendance_date: "2025-09-18", session_name: "TIME_01",
                records: [{ enrollment_id: 1, status: "PRESENT" }, { enrollment_id: 2, status: "PRESENT" }, { enrollment_id: 3, status: "PRESENT" }, { enrollment_id: 4, status: "PRESENT" }]
            }
        });
        // 9.2: 09:00:00 -> 201 Created
        const res9_2 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}`, "x-test-time": "09:00:00" },
            body: {
                assignment_id: 1, attendance_date: "2025-09-18", session_name: "TIME_02",
                records: [{ enrollment_id: 1, status: "PRESENT" }, { enrollment_id: 2, status: "PRESENT" }, { enrollment_id: 3, status: "PRESENT" }, { enrollment_id: 4, status: "PRESENT" }]
            }
        });
        if (res9_2.body?.session?.session_id) {
            cleanup.sessionIds.push(res9_2.body.session.session_id);
            const [rows] = await db.query("SELECT attendance_id FROM attendance WHERE session_id = ?", [res9_2.body.session.session_id]);
            rows.forEach(r => cleanup.attendanceIds.push(r.attendance_id));
        }

        // 9.3: 16:59:59 -> 201 Created
        const res9_3 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}`, "x-test-time": "16:59:59" },
            body: {
                assignment_id: 1, attendance_date: "2025-09-18", session_name: "TIME_03",
                records: [{ enrollment_id: 1, status: "PRESENT" }, { enrollment_id: 2, status: "PRESENT" }, { enrollment_id: 3, status: "PRESENT" }, { enrollment_id: 4, status: "PRESENT" }]
            }
        });
        if (res9_3.body?.session?.session_id) {
            cleanup.sessionIds.push(res9_3.body.session.session_id);
            const [rows] = await db.query("SELECT attendance_id FROM attendance WHERE session_id = ?", [res9_3.body.session.session_id]);
            rows.forEach(r => cleanup.attendanceIds.push(r.attendance_id));
        }

        // 9.4: 17:00:00 -> 403 Forbidden
        const res9_4 = await makeRequest({
            method: "POST",
            path: "/api/attendance/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}`, "x-test-time": "17:00:00" },
            body: {
                assignment_id: 1, attendance_date: "2025-09-18", session_name: "TIME_04",
                records: [{ enrollment_id: 1, status: "PRESENT" }, { enrollment_id: 2, status: "PRESENT" }, { enrollment_id: 3, status: "PRESENT" }, { enrollment_id: 4, status: "PRESENT" }]
            }
        });

        assert("9", "Attendance time boundaries: 08:59:59 (403), 09:00:00 (201), 16:59:59 (201), 17:00:00 (403)",
            res9_1.status === 403 && res9_2.status === 201 && res9_3.status === 201 && res9_4.status === 403,
            { t1: res9_1.status, t2: res9_2.status, t3: res9_3.status, t4: res9_4.status });

        // ======================================================================
        // SECTION 2: RESULTS STAGING & APPROVAL WORKFLOW (Scenarios 10 - 18)
        // ======================================================================
        console.log("\n--- Section 2: Results Staging & Approval Workflow (Design B) ---");

        // Scenario 10: Complete result sheet submission (201 Created, status PENDING_APPROVAL)
        // Exam 2 on Assignment 1 (max_marks: 100, active students: 1, 2, 3, 4)
        const res10 = await makeRequest({
            method: "POST",
            path: "/api/results/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: 2,
                items: [
                    { enrollment_id: 1, marks: 88, grade: "A+", remarks: "Great performance" },
                    { enrollment_id: 2, marks: 92, grade: "O", remarks: "Outstanding" },
                    { enrollment_id: 3, marks: 74, grade: "A", remarks: "Good effort" },
                    { enrollment_id: 4, is_absent: true, grade: "F", remarks: "Absent with medical note" }
                ]
            }
        });
        const submission10Id = res10.body?.submission?.submission_id;
        if (submission10Id) cleanup.submissionIds.push(submission10Id);

        // Verify authoritative results table is UNTOUCHED
        const [res10DbCheck] = await db.query("SELECT COUNT(*) AS count FROM results WHERE exam_id = 2");

        assert("10", "Faculty bulk results submission -> 201 Created (PENDING_APPROVAL, results table untouched)",
            res10.status === 201 && res10.body?.submission?.status === "PENDING_APPROVAL" && res10DbCheck[0].count === 0,
            { response: res10.body, resultsCount: res10DbCheck[0].count });

        // Scenario 11: Marks validation (marks > max_marks -> 400 Bad Request)
        // Exam 2 has max_marks = 100
        // We temporarily create a test examination to test marks boundary without pending collision
        const [testExam] = await db.query(
            "INSERT INTO examinations (assignment_id, exam_type, exam_date, start_time, max_marks, status) VALUES (1, 'INTERNAL', '2025-10-01', '10:00:00', 50, 'SCHEDULED')"
        );
        cleanup.examIds.push(testExam.insertId);

        const res11 = await makeRequest({
            method: "POST",
            path: "/api/results/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: testExam.insertId,
                items: [
                    { enrollment_id: 1, marks: 55, grade: "A" }, // 55 > 50 max_marks!
                    { enrollment_id: 2, marks: 40, grade: "B" },
                    { enrollment_id: 3, marks: 35, grade: "C" },
                    { enrollment_id: 4, marks: 42, grade: "B" }
                ]
            }
        });
        assert("11", "Marks exceeding examination max_marks -> 400 Bad Request",
            res11.status === 400 && res11.body?.message?.includes("cannot exceed maximum marks"),
            res11.body);

        // Scenario 11b: Grade mismatch validation (submitted grade !== calculated grade)
        const res11b = await makeRequest({
            method: "POST",
            path: "/api/results/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: testExam.insertId,
                items: [
                    { enrollment_id: 1, marks: 45, grade: "F" }, // 45/50 (90%) should be O, not F!
                    { enrollment_id: 2, marks: 40, grade: "A+" },
                    { enrollment_id: 3, marks: 35, grade: "A" },
                    { enrollment_id: 4, marks: 30, grade: "B+" }
                ]
            }
        });
        assert("11b", "Inconsistent marks and grade rejection -> 400 Bad Request",
            res11b.status === 400 && res11b.body?.message?.includes("Grade mismatch"),
            res11b.body);

        // Scenario 12: Pending approval visibility restrictions (Student cannot see staged marks)
        // Student 1 (Alice, enrollment_id 1) requests results
        const res12_results = await makeRequest({
            method: "GET",
            path: "/api/results",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        const student1Exam2Result = res12_results.body?.results?.find(r => r.exam_id === 2);

        // Student attempts to view result submissions -> 403 Forbidden
        const res12_sub = await makeRequest({
            method: "GET",
            path: "/api/results/submissions",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        assert("12", "Student isolation: staged marks invisible in /api/results, /api/results/submissions returns 403",
            student1Exam2Result === undefined && res12_sub.status === 403,
            { hasExam2: !!student1Exam2Result, subStatus: res12_sub.status });

        // Scenario 13: Admin approval (transfers staged marks to authoritative results table)
        const res13 = await makeRequest({
            method: "PATCH",
            path: `/api/results/submissions/${submission10Id}/approve`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        // Verify authoritative results table now has the 4 published results
        const [res13DbCheck] = await db.query("SELECT result_id, exam_id, enrollment_id, marks, grade FROM results WHERE exam_id = 2");
        res13DbCheck.forEach(r => cleanup.resultIds.push(r.result_id));

        // Verify Student 1 can now see published result
        const res13_stuCheck = await makeRequest({
            method: "GET",
            path: "/api/results",
            headers: { Authorization: `Bearer ${student1Token}` }
        });
        const student1Published = res13_stuCheck.body?.results?.find(r => r.exam_id === 2);

        assert("13", "Admin approves submission -> status APPROVED, marks transferred to results table, visible to student",
            res13.status === 200 && res13.body?.submission?.status === "APPROVED" && res13DbCheck.length === 4 && parseFloat(student1Published?.marks) === 88,
            { response: res13.body, dbRows: res13DbCheck.length, studentResult: student1Published });

        // Scenario 14: Admin rejection (requires reason, status REJECTED)
        // Submit for testExam created earlier
        const res14_sub = await makeRequest({
            method: "POST",
            path: "/api/results/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: testExam.insertId,
                items: [
                    { enrollment_id: 1, marks: 45, grade: "O" },
                    { enrollment_id: 2, marks: 40, grade: "A+" },
                    { enrollment_id: 3, marks: 35, grade: "A" },
                    { enrollment_id: 4, marks: 30, grade: "B+" }
                ]
            }
        });
        const submission14Id = res14_sub.body?.submission?.submission_id;
        if (submission14Id) cleanup.submissionIds.push(submission14Id);

        // 14.1 Rejection without reason -> 400 Bad Request
        const res14_noReason = await makeRequest({
            method: "PATCH",
            path: `/api/results/submissions/${submission14Id}/reject`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {}
        });

        // 14.2 Rejection with reason -> 200 OK
        const res14_withReason = await makeRequest({
            method: "PATCH",
            path: `/api/results/submissions/${submission14Id}/reject`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { rejection_reason: "Marking curve requires moderation by department head" }
        });

        assert("14", "Admin rejection: requires mandatory reason (400 if missing), transitions to REJECTED (200)",
            res14_noReason.status === 400 && res14_withReason.status === 200 && res14_withReason.body?.submission?.status === "REJECTED",
            { noReason: res14_noReason.body, withReason: res14_withReason.body });

        // Scenario 15: Resubmission after rejection (links previous_submission_id)
        const res15 = await makeRequest({
            method: "PUT",
            path: `/api/results/resubmit/${submission14Id}`,
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                items: [
                    { enrollment_id: 1, marks: 46, grade: "O", remarks: "Moderated score" },
                    { enrollment_id: 2, marks: 41, grade: "A+", remarks: "Moderated score" },
                    { enrollment_id: 3, marks: 36, grade: "A", remarks: "Moderated score" },
                    { enrollment_id: 4, marks: 32, grade: "B+", remarks: "Moderated score" }
                ]
            }
        });
        const submission15Id = res15.body?.submission?.submission_id;
        if (submission15Id) cleanup.submissionIds.push(submission15Id);

        // Verify audit log has RESUBMITTED
        const [auditRows] = await db.query(
            "SELECT action, remarks FROM result_submission_audit WHERE submission_id = ?",
            [submission15Id]
        );

        assert("15", "Faculty resubmission: links previous_submission_id, status PENDING_APPROVAL, audit action RESUBMITTED",
            res15.status === 201 && res15.body?.submission?.previous_submission_id === submission14Id && auditRows.some(a => a.action === "RESUBMITTED"),
            { response: res15.body, audit: auditRows });

        // Scenario 16: Duplicate approval prevention (cannot approve already approved/rejected submission)
        const res16_alreadyApproved = await makeRequest({
            method: "PATCH",
            path: `/api/results/submissions/${submission10Id}/approve`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const res16_alreadyRejected = await makeRequest({
            method: "PATCH",
            path: `/api/results/submissions/${submission14Id}/reject`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { rejection_reason: "Duplicate rejection attempt" }
        });
        assert("16", "Duplicate approval/rejection prevention -> 409 Conflict",
            res16_alreadyApproved.status === 409 && res16_alreadyRejected.status === 409,
            { app: res16_alreadyApproved.body, rej: res16_alreadyRejected.body });

        // Scenario 17: Cross-faculty access rejection (403 Forbidden)
        // Faculty 2 attempts to view Faculty 1's submission details
        const res17_view = await makeRequest({
            method: "GET",
            path: `/api/results/submissions/${submission10Id}`,
            headers: { Authorization: `Bearer ${faculty2Token}` }
        });
        // Faculty 1 attempts to submit bulk results for Faculty 2's exam (Exam 3)
        const res17_submit = await makeRequest({
            method: "POST",
            path: "/api/results/bulk",
            headers: { Authorization: `Bearer ${faculty1Token}` },
            body: {
                exam_id: 3,
                items: [
                    { enrollment_id: 5, marks: 40, grade: "A+" },
                    { enrollment_id: 6, marks: 42, grade: "A+" },
                    { enrollment_id: 7, marks: 38, grade: "B+" },
                    { enrollment_id: 8, marks: 45, grade: "O" }
                ]
            }
        });
        assert("17", "Cross-faculty access rejection: view foreign submission (403), submit foreign exam (403)",
            res17_view.status === 403 && res17_submit.status === 403,
            { view: res17_view.body, submit: res17_submit.body });

        // Scenario 18: Admin direct marks-edit rejection (403 Forbidden)
        // Admin attempts direct marks write via POST /api/results and PUT /api/results/:id
        const res18_post = await makeRequest({
            method: "POST",
            path: "/api/results",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                exam_id: 2,
                enrollment_id: 1,
                marks: 99,
                grade: "S"
            }
        });
        const anyResultId = cleanup.resultIds[0] || 1;
        const res18_put = await makeRequest({
            method: "PUT",
            path: `/api/results/${anyResultId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                marks: 99
            }
        });
        assert("18", "Admin direct marks write/edit rejection -> 403 Forbidden on POST and PUT",
            res18_post.status === 403 && res18_put.status === 403,
            { post: res18_post.body, put: res18_put.body });

        // Scenario 19: Student isolation & historical data preservation
        // Student 2 queries results and confirms cannot see Student 1's results
        const res19_stu2 = await makeRequest({
            method: "GET",
            path: "/api/results?student_id=1", // Student 2 attempts to query Student 1's results
            headers: { Authorization: `Bearer ${student2Token}` }
        });
        const stu2OnlyOwnResults = res19_stu2.body?.results?.every(r => r.student_id === 2);

        assert("19", "Student isolation strictly enforced (forced to own records even when passing foreign student_id)",
            res19_stu2.status === 200 && stu2OnlyOwnResults === true,
            { count: res19_stu2.body?.results?.length, allOwn: stu2OnlyOwnResults });

    } finally {
        // ── GUARANTEED CLEANUP OF TEST RECORDS ────────────────────────────────
        console.log("\n--- Cleaning up temporary test records from QA database ---");
        try {
            if (cleanup.resultIds.length > 0) {
                await db.query("DELETE FROM results WHERE result_id IN (?)", [cleanup.resultIds]);
                console.log(`Cleaned up ${cleanup.resultIds.length} test result records.`);
            }
            if (cleanup.submissionIds.length > 0) {
                await db.query("DELETE FROM result_submission_audit WHERE submission_id IN (?)", [cleanup.submissionIds]);
                await db.query("DELETE FROM result_submission_items WHERE submission_id IN (?)", [cleanup.submissionIds]);
                await db.query("DELETE FROM result_submissions WHERE submission_id IN (?)", [cleanup.submissionIds]);
                console.log(`Cleaned up ${cleanup.submissionIds.length} test result submissions.`);
            }
            if (cleanup.examIds.length > 0) {
                await db.query("DELETE FROM examinations WHERE exam_id IN (?)", [cleanup.examIds]);
                console.log(`Cleaned up ${cleanup.examIds.length} test examination records.`);
            }
            if (cleanup.attendanceIds.length > 0) {
                await db.query("DELETE FROM attendance WHERE attendance_id IN (?)", [cleanup.attendanceIds]);
                console.log(`Cleaned up ${cleanup.attendanceIds.length} test attendance records.`);
            }
            if (cleanup.sessionIds.length > 0) {
                await db.query("DELETE FROM attendance_sessions WHERE session_id IN (?)", [cleanup.sessionIds]);
                console.log(`Cleaned up ${cleanup.sessionIds.length} test attendance sessions.`);
            }

            // Post-cleanup historical baseline verification
            const [postAtt] = await db.query("SELECT COUNT(*) AS count FROM attendance");
            const [postRes] = await db.query("SELECT COUNT(*) AS count FROM results");
            console.log(`[POST-CLEANUP] Attendance records: ${postAtt[0].count} (Expected: 40)`);
            console.log(`[POST-CLEANUP] Results records:    ${postRes[0].count} (Expected: 10)`);
            if (postAtt[0].count === 40 && postRes[0].count === 10) {
                console.log("[POST-CLEANUP] Historical data preservation verified (40/40 attendance, 10/10 results)!");
            } else {
                console.error("[POST-CLEANUP WARNING] Record counts do not match baseline!");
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
    console.log(`PHASE 2 TEST SUMMARY: ${passedTests} PASSED, ${failedTests} FAILED out of ${passedTests + failedTests} tests`);
    console.log("==================================================================");

    if (failedTests > 0) {
        process.exit(1);
    }
};

runSuite().catch((err) => {
    console.error("Fatal test error:", err);
    process.exit(1);
});
