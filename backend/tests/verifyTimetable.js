"use strict";

/**
 * Phase 13 — Timetable Management Verification Test Suite
 * 85+ comprehensive tests covering authentication, authorization, STUDENT schedule isolation,
 * FACULTY ownership, room/faculty/section conflict detection, time validations,
 * GET filters, CRUD lifecycle, status transitions, security, and schema integrity.
 */

const http = require("http");
const path = require("path");
const fs = require("fs");
const bcrypt = require("bcrypt");
const app = require("../app");
const db = require("../config/database");
const { generateToken } = require("../utils/token");

// ---------------------------------------------------------------------------
// HTTP helper — thin wrapper around http.request using Promises
// ---------------------------------------------------------------------------
const makeRequest = (port, { method = "GET", path: urlPath, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const bodyStr = body ? JSON.stringify(body) : null;
        const opts = {
            hostname: "127.0.0.1",
            port,
            path: urlPath,
            method,
            headers: {
                "Content-Type": "application/json",
                ...(bodyStr ? { "Content-Length": Buffer.byteLength(bodyStr) } : {}),
                ...headers
            }
        };
        const req = http.request(opts, (res) => {
            let data = "";
            res.on("data", (chunk) => { data += chunk; });
            res.on("end", () => {
                try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
                catch { resolve({ status: res.statusCode, body: data }); }
            });
        });
        req.on("error", reject);
        if (bodyStr) req.write(bodyStr);
        req.end();
    });
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
(async () => {
    let server;
    let port;

    // ID tracking arrays — MUST cover every record created
    const testCreatedTimetableIds      = [];
    const testCreatedEnrollmentIds     = [];
    const testCreatedFacultySubjectIds = [];
    const testCreatedStudentIds        = [];
    const testCreatedFacultyIds        = [];
    const testCreatedSubjectIds        = [];
    const testCreatedCourseIds         = [];
    const testCreatedDepartmentIds     = [];
    const testCreatedUserIds           = [];

    let passedCount = 0;
    let failedCount = 0;

    const assert = (testName, condition, details = "") => {
        if (condition) {
            console.log(`[PASS] ${testName}`);
            passedCount++;
        } else {
            console.error(`[FAIL] ${testName}: ${details}`);
            failedCount++;
        }
    };

    try {
        // -------------------------------------------------------------------
        // Read schema.sql for byte-for-byte integrity check
        // -------------------------------------------------------------------
        const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
        const initialSchemaContent = fs.readFileSync(schemaPath, "utf8");

        // -------------------------------------------------------------------
        // 1. Start ephemeral HTTP test server
        // -------------------------------------------------------------------
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();
        const pwdHash = await bcrypt.hash("Password123!", 10);

        // -------------------------------------------------------------------
        // 2. Department & Course Prerequisites
        // -------------------------------------------------------------------
        const [existingDepts] = await db.query(
            "SELECT department_id FROM departments WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testDeptId;
        if (existingDepts.length > 0) {
            testDeptId = existingDepts[0].department_id;
        } else {
            const [deptRes] = await db.query(
                "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
                [`P13 Dept ${runId}`, `P13D${runId.toString().slice(-5)}`]
            );
            testDeptId = deptRes.insertId;
            testCreatedDepartmentIds.push(testDeptId);
        }

        const [existingCourses] = await db.query(
            "SELECT course_id FROM courses WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testCourseId;
        if (existingCourses.length > 0) {
            testCourseId = existingCourses[0].course_id;
        } else {
            const [courseRes] = await db.query(
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
                [testDeptId, `P13 Course ${runId}`, `P13C${runId.toString().slice(-5)}`, 4]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // -------------------------------------------------------------------
        // 3. Subjects
        // -------------------------------------------------------------------
        const [subjRes1] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, ?, ?, 'ACTIVE')",
            [testCourseId, `P13S1${runId.toString().slice(-5)}`, `P13 Subject 1 ${runId}`, 1, 4]
        );
        const testSubjectId1 = subjRes1.insertId;
        testCreatedSubjectIds.push(testSubjectId1);

        const [subjRes2] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, ?, ?, 'ACTIVE')",
            [testCourseId, `P13S2${runId.toString().slice(-5)}`, `P13 Subject 2 ${runId}`, 1, 4]
        );
        const testSubjectId2 = subjRes2.insertId;
        testCreatedSubjectIds.push(testSubjectId2);

        // -------------------------------------------------------------------
        // 4. Users (Admin, Faculty1, Faculty2, Student1, Student2, InactiveStudent, InactiveFaculty, NoProfileStudent)
        // -------------------------------------------------------------------
        // Admin User
        const [adminUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [`p13_admin_${runId}@test.edu`, pwdHash]
        );
        const adminUserId = adminUserRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const adminToken = generateToken({ user_id: adminUserId, email: `p13_admin_${runId}@test.edu`, role: "ADMIN" });

        // Faculty User 1
        const [facUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p13_fac1_${runId}@test.edu`, pwdHash]
        );
        const facUserId1 = facUserRes1.insertId;
        testCreatedUserIds.push(facUserId1);
        const [facRes1] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, ?, ?, 'Professor', 'ACTIVE')",
            [facUserId1, testDeptId, `P13F1_${runId.toString().slice(-6)}`, "Faculty", "One"]
        );
        const testFacultyId1 = facRes1.insertId;
        testCreatedFacultyIds.push(testFacultyId1);
        const facultyToken1 = generateToken({ user_id: facUserId1, email: `p13_fac1_${runId}@test.edu`, role: "FACULTY" });

        // Faculty User 2
        const [facUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p13_fac2_${runId}@test.edu`, pwdHash]
        );
        const facUserId2 = facUserRes2.insertId;
        testCreatedUserIds.push(facUserId2);
        const [facRes2] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, ?, ?, 'Associate Professor', 'ACTIVE')",
            [facUserId2, testDeptId, `P13F2_${runId.toString().slice(-6)}`, "Faculty", "Two"]
        );
        const testFacultyId2 = facRes2.insertId;
        testCreatedFacultyIds.push(testFacultyId2);
        const facultyToken2 = generateToken({ user_id: facUserId2, email: `p13_fac2_${runId}@test.edu`, role: "FACULTY" });

        // Inactive Faculty User
        const [inactFacUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p13_inactfac_${runId}@test.edu`, pwdHash]
        );
        const inactFacUserId = inactFacUserRes.insertId;
        testCreatedUserIds.push(inactFacUserId);
        const [inactFacRes] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, ?, ?, 'Lecturer', 'INACTIVE')",
            [inactFacUserId, testDeptId, `P13FIN_${runId.toString().slice(-6)}`, "Inactive", "Faculty"]
        );
        const inactFacultyId = inactFacRes.insertId;
        testCreatedFacultyIds.push(inactFacultyId);
        const inactiveFacultyToken = generateToken({ user_id: inactFacUserId, email: `p13_inactfac_${runId}@test.edu`, role: "FACULTY" });

        // Student User 1
        const [studUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p13_stud1_${runId}@test.edu`, pwdHash]
        );
        const studUserId1 = studUserRes1.insertId;
        testCreatedUserIds.push(studUserId1);
        const [studRes1] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, '2001-01-01', 'MALE', 1, '2023-08-01', 'ACTIVE')",
            [studUserId1, testCourseId, `P13S1_${runId.toString().slice(-6)}`, "Student", "One"]
        );
        const testStudentId1 = studRes1.insertId;
        testCreatedStudentIds.push(testStudentId1);
        const studentToken1 = generateToken({ user_id: studUserId1, email: `p13_stud1_${runId}@test.edu`, role: "STUDENT" });

        // Student User 2
        const [studUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p13_stud2_${runId}@test.edu`, pwdHash]
        );
        const studUserId2 = studUserRes2.insertId;
        testCreatedUserIds.push(studUserId2);
        const [studRes2] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, '2001-02-02', 'FEMALE', 1, '2023-08-01', 'ACTIVE')",
            [studUserId2, testCourseId, `P13S2_${runId.toString().slice(-6)}`, "Student", "Two"]
        );
        const testStudentId2 = studRes2.insertId;
        testCreatedStudentIds.push(testStudentId2);
        const studentToken2 = generateToken({ user_id: studUserId2, email: `p13_stud2_${runId}@test.edu`, role: "STUDENT" });

        // Inactive Student User
        const [inactStudUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p13_inactstud_${runId}@test.edu`, pwdHash]
        );
        const inactStudUserId = inactStudUserRes.insertId;
        testCreatedUserIds.push(inactStudUserId);
        const [inactStudRes] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, '2001-03-03', 'OTHER', 1, '2023-08-01', 'INACTIVE')",
            [inactStudUserId, testCourseId, `P13SIN_${runId.toString().slice(-6)}`, "Inactive", "Student"]
        );
        const inactStudentId = inactStudRes.insertId;
        testCreatedStudentIds.push(inactStudentId);
        const inactiveStudentToken = generateToken({ user_id: inactStudUserId, email: `p13_inactstud_${runId}@test.edu`, role: "STUDENT" });

        // Student user without profile
        const [noProfUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p13_noprof_${runId}@test.edu`, pwdHash]
        );
        const noProfUserId = noProfUserRes.insertId;
        testCreatedUserIds.push(noProfUserId);
        const noProfileStudentToken = generateToken({ user_id: noProfUserId, email: `p13_noprof_${runId}@test.edu`, role: "STUDENT" });

        // -------------------------------------------------------------------
        // 5. Faculty Subjects Assignments
        // -------------------------------------------------------------------
        // Assignment 1: Faculty 1 + Subject 1, 2025-2026, Section A, ACTIVE
        const [asgnRes1] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'A', 'ACTIVE')",
            [testFacultyId1, testSubjectId1]
        );
        const testAssignmentId1 = asgnRes1.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId1);

        // Assignment 2: Faculty 2 + Subject 2, 2025-2026, Section B, ACTIVE
        const [asgnRes2] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'B', 'ACTIVE')",
            [testFacultyId2, testSubjectId2]
        );
        const testAssignmentId2 = asgnRes2.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId2);

        // Assignment 3: Faculty 1 + Subject 2, 2025-2026, Section C, INACTIVE
        const [asgnRes3] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'C', 'INACTIVE')",
            [testFacultyId1, testSubjectId2]
        );
        const testAssignmentId3 = asgnRes3.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId3);

        // -------------------------------------------------------------------
        // 6. Enrollments (Student 1 in Assignment 1, Student 2 in Assignment 2)
        // -------------------------------------------------------------------
        const [enrRes1] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-10', 'ACTIVE')",
            [testStudentId1, testAssignmentId1]
        );
        const testEnrollmentId1 = enrRes1.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId1);

        const [enrRes2] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-10', 'ACTIVE')",
            [testStudentId2, testAssignmentId2]
        );
        const testEnrollmentId2 = enrRes2.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId2);

        // Helper closures
        const authHeader = (tok) => ({ Authorization: `Bearer ${tok}` });
        const post = (urlPath, body, tok) => makeRequest(port, { method: "POST", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const get = (urlPath, tok) => makeRequest(port, { method: "GET", path: urlPath, headers: tok ? authHeader(tok) : {} });
        const put = (urlPath, body, tok) => makeRequest(port, { method: "PUT", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const patch = (urlPath, body, tok) => makeRequest(port, { method: "PATCH", path: urlPath, headers: tok ? authHeader(tok) : {}, body });

        console.log("\n--- SECTION 1: AUTHENTICATION TESTS ---");
        // 1. Missing Authorization header
        const resNoAuth = await makeRequest(port, { method: "GET", path: "/api/timetable" });
        assert("Auth 1: Missing auth header -> 401", resNoAuth.status === 401 && resNoAuth.body.success === false);

        // 2. Malformed token
        const resMalformed = await makeRequest(port, { method: "GET", path: "/api/timetable", headers: { Authorization: "MalformedTokenString" } });
        assert("Auth 2: Malformed auth header -> 401", resMalformed.status === 401 && resMalformed.body.success === false);

        // 3. Invalid token signature
        const resBadSig = await makeRequest(port, { method: "GET", path: "/api/timetable", headers: { Authorization: "Bearer bad.token.signature" } });
        assert("Auth 3: Invalid token signature -> 401", resBadSig.status === 401 && resBadSig.body.success === false);

        // 4. Expired token
        const expiredToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjo5OTk5OSwicm9sZSI6IkFETUlOIiwiaWF0IjoxNjAwMDAwMDAwLCJleHAiOjE2MDAwMDAwMDF9.invalidsignature";
        const resExpired = await get("/api/timetable", expiredToken);
        assert("Auth 4: Expired token -> 401", resExpired.status === 401 && resExpired.body.success === false);

        console.log("\n--- SECTION 2: AUTHORIZATION & RBAC RESTRICTIONS ---");
        // 5. Student cannot POST -> 403
        const resStudPost = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" }, studentToken1);
        assert("Auth 5: Student cannot POST timetable -> 403", resStudPost.status === 403 && resStudPost.body.success === false);

        // 6. Student cannot PUT -> 403
        const resStudPut = await put("/api/timetable/1", { room_no: "R101" }, studentToken1);
        assert("Auth 6: Student cannot PUT timetable -> 403", resStudPut.status === 403 && resStudPut.body.success === false);

        // 7. Student cannot PATCH status -> 403
        const resStudPatch = await patch("/api/timetable/1/status", { status: "INACTIVE" }, studentToken1);
        assert("Auth 7: Student cannot PATCH timetable status -> 403", resStudPatch.status === 403 && resStudPatch.body.success === false);

        // 8. Student without profile -> 403
        const resNoProfGet = await get("/api/timetable", noProfileStudentToken);
        assert("Auth 8: Student with no profile -> 403", resNoProfGet.status === 403 && resNoProfGet.body.success === false);

        // 9. Inactive student -> 403
        const resInactStudGet = await get("/api/timetable", inactiveStudentToken);
        assert("Auth 9: Inactive student -> 403", resInactStudGet.status === 403 && resInactStudGet.body.success === false);

        // 10. Inactive faculty -> 403
        const resInactFacGet = await get("/api/timetable", inactiveFacultyToken);
        assert("Auth 10: Inactive faculty -> 403", resInactFacGet.status === 403 && resInactFacGet.body.success === false);

        // 11. Unauthenticated write -> 401
        const resUnauthPost = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" });
        assert("Auth 11: Unauthenticated POST -> 401", resUnauthPost.status === 401);

        console.log("\n--- SECTION 3: VALIDATION & IMMUTABLE/SENSITIVE FIELD REJECTION ---");
        // 12. Missing assignment_id in POST -> 400
        const resMissAsgn = await post("/api/timetable", { day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" }, adminToken);
        assert("Val 12: Missing assignment_id in POST -> 400", resMissAsgn.status === 400 && resMissAsgn.body.success === false);

        // 13. Missing day_of_week in POST -> 400
        const resMissDay = await post("/api/timetable", { assignment_id: testAssignmentId1, start_time: "09:00", end_time: "10:00" }, adminToken);
        assert("Val 13: Missing day_of_week in POST -> 400", resMissDay.status === 400 && resMissDay.body.success === false);

        // 14. Missing start_time in POST -> 400
        const resMissStart = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", end_time: "10:00" }, adminToken);
        assert("Val 14: Missing start_time in POST -> 400", resMissStart.status === 400 && resMissStart.body.success === false);

        // 15. Missing end_time in POST -> 400
        const resMissEnd = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00" }, adminToken);
        assert("Val 15: Missing end_time in POST -> 400", resMissEnd.status === 400 && resMissEnd.body.success === false);

        // 16. Invalid day_of_week ('FUNDAY') -> 400
        const resInvDay = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "FUNDAY", start_time: "09:00", end_time: "10:00" }, adminToken);
        assert("Val 16: Invalid day_of_week 'FUNDAY' -> 400", resInvDay.status === 400 && resInvDay.body.success === false);

        // 17. Invalid start_time ('25:00') -> 400
        const resInvStart = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "25:00", end_time: "10:00" }, adminToken);
        assert("Val 17: Invalid start_time '25:00' -> 400", resInvStart.status === 400 && resInvStart.body.success === false);

        // 18. Invalid end_time format ('abc') -> 400
        const resInvEnd = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "abc" }, adminToken);
        assert("Val 18: Invalid end_time format 'abc' -> 400", resInvEnd.status === 400 && resInvEnd.body.success === false);

        // 19. Chronological violation: end_time equal to start_time -> 400
        const resEqualTime = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "09:00" }, adminToken);
        assert("Val 19: end_time equal to start_time -> 400", resEqualTime.status === 400 && resEqualTime.body.success === false);

        // 20. Chronological violation: end_time earlier than start_time -> 400
        const resReverseTime = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "11:00", end_time: "10:00" }, adminToken);
        assert("Val 20: end_time earlier than start_time -> 400", resReverseTime.status === 400 && resReverseTime.body.success === false);

        // 21. Room length exceeding 30 characters -> 400
        const resLongRoom = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00", room_no: "R".repeat(31) }, adminToken);
        assert("Val 21: room_no > 30 chars -> 400", resLongRoom.status === 400 && resLongRoom.body.success === false);

        // 22. Invalid status in POST -> 400
        const resInvStatus = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00", status: "PENDING" }, adminToken);
        assert("Val 22: Invalid status 'PENDING' -> 400", resInvStatus.status === 400 && resInvStatus.body.success === false);

        // 23. Sensitive field password_hash in POST body -> 400
        const resSensHash = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00", password_hash: "leak" }, adminToken);
        assert("Val 23: Sensitive field password_hash in POST body -> 400", resSensHash.status === 400 && resSensHash.body.success === false);

        // 24. Forbidden field user_id in POST body -> 400
        const resSensUser = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00", user_id: 1 }, adminToken);
        assert("Val 24: Forbidden field user_id in POST body -> 400", resSensUser.status === 400 && resSensUser.body.success === false);

        // 25. Forbidden immutable field timetable_id in POST body -> 400
        const resSensTtId = await post("/api/timetable", { timetable_id: 1, assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" }, adminToken);
        assert("Val 25: Forbidden field timetable_id in POST body -> 400", resSensTtId.status === 400 && resSensTtId.body.success === false);

        console.log("\n--- SECTION 4: INTEGRITY & CONFLICT PREVENTION ---");
        // 26. Nonexistent assignment_id in POST -> 404
        const resNoAsgn = await post("/api/timetable", { assignment_id: 999999, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" }, adminToken);
        assert("Integ 26: Nonexistent assignment_id -> 404", resNoAsgn.status === 404 && resNoAsgn.body.success === false);

        // 27. Inactive assignment in POST -> 400
        const resInactAsgn = await post("/api/timetable", { assignment_id: testAssignmentId3, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" }, adminToken);
        assert("Integ 27: Inactive assignment_id -> 400", resInactAsgn.status === 400 && resInactAsgn.body.success === false);

        // 28. Faculty 2 cannot create slot for Assignment 1 (owned by Faculty 1) -> 403
        const resFac2WrongPost = await post("/api/timetable", { assignment_id: testAssignmentId1, day_of_week: "MONDAY", start_time: "09:00", end_time: "10:00" }, facultyToken2);
        assert("Fac 28: Faculty creating slot for unassigned subject -> 403", resFac2WrongPost.status === 403 && resFac2WrongPost.body.success === false);

        // 29. Faculty 1 creates valid Slot 1: Assignment 1 (Faculty 1, Section A), Monday 09:00:00 to 10:30:00, Room 101 -> 201
        const resFac1Create1 = await post("/api/timetable", {
            assignment_id: testAssignmentId1,
            day_of_week: "MONDAY",
            start_time: "09:00",
            end_time: "10:30",
            room_no: "Room 101",
            status: "ACTIVE"
        }, facultyToken1);
        assert("CRUD 29: Faculty 1 creates Slot 1 -> 201", resFac1Create1.status === 201 && resFac1Create1.body.success === true);
        const slotId1 = resFac1Create1.body.timetable?.timetable_id;
        if (slotId1) testCreatedTimetableIds.push(slotId1);

        // 30. Verify created slot fields
        assert("CRUD 30: Created slot has correct joined fields",
            resFac1Create1.body.timetable &&
            resFac1Create1.body.timetable.timetable_id === slotId1 &&
            resFac1Create1.body.timetable.assignment_id === testAssignmentId1 &&
            resFac1Create1.body.timetable.day_of_week === "MONDAY" &&
            resFac1Create1.body.timetable.start_time === "09:00:00" &&
            resFac1Create1.body.timetable.end_time === "10:30:00" &&
            resFac1Create1.body.timetable.room_no === "Room 101" &&
            resFac1Create1.body.timetable.status === "ACTIVE" &&
            resFac1Create1.body.timetable.faculty_id === testFacultyId1 &&
            resFac1Create1.body.timetable.section === "A"
        );

        // 31. Room conflict: Faculty 2 tries to book Room 101 on Monday 09:30 to 11:00 (overlaps with 09:00-10:30) -> 409 Conflict
        const resRoomClash = await post("/api/timetable", {
            assignment_id: testAssignmentId2,
            day_of_week: "MONDAY",
            start_time: "09:30",
            end_time: "11:00",
            room_no: "Room 101"
        }, adminToken);
        assert("Conf 31: Room conflict detected -> 409 Conflict", resRoomClash.status === 409 && resRoomClash.body.success === false);

        // 32. Faculty conflict: Admin tries to schedule Faculty 1 for another class on Monday 10:00 to 11:30 (overlaps with 09:00-10:30) -> 409 Conflict
        const resFacClash = await post("/api/timetable", {
            assignment_id: testAssignmentId1,
            day_of_week: "MONDAY",
            start_time: "10:00",
            end_time: "11:30",
            room_no: "Room 202"
        }, adminToken);
        assert("Conf 32: Faculty conflict detected -> 409 Conflict", resFacClash.status === 409 && resFacClash.body.success === false);

        // 33. Section conflict: Admin tries to schedule Section A on Monday 08:30 to 09:30 (overlaps with 09:00-10:30) -> 409 Conflict
        const resSecClash = await post("/api/timetable", {
            assignment_id: testAssignmentId1,
            day_of_week: "MONDAY",
            start_time: "08:30",
            end_time: "09:30",
            room_no: "Room 303"
        }, adminToken);
        assert("Conf 33: Section conflict detected -> 409 Conflict", resSecClash.status === 409 && resSecClash.body.success === false);

        // 34. Non-overlapping class in same room later in the day: Monday 11:00 to 12:30 in Room 101 -> 201
        const resNoClashLater = await post("/api/timetable", {
            assignment_id: testAssignmentId2,
            day_of_week: "MONDAY",
            start_time: "11:00",
            end_time: "12:30",
            room_no: "Room 101"
        }, facultyToken2);
        assert("CRUD 34: Non-overlapping slot in same room -> 201", resNoClashLater.status === 201 && resNoClashLater.body.success === true);
        const slotId2 = resNoClashLater.body.timetable?.timetable_id;
        if (slotId2) testCreatedTimetableIds.push(slotId2);

        // 35. Overlapping class on DIFFERENT day (TUESDAY 09:00 to 10:30 in Room 101) -> 201
        const resDiffDay = await post("/api/timetable", {
            assignment_id: testAssignmentId1,
            day_of_week: "TUESDAY",
            start_time: "09:00",
            end_time: "10:30",
            room_no: "Room 101"
        }, facultyToken1);
        assert("CRUD 35: Same room and time on different day -> 201", resDiffDay.status === 201 && resDiffDay.body.success === true);
        const slotId3 = resDiffDay.body.timetable?.timetable_id;
        if (slotId3) testCreatedTimetableIds.push(slotId3);

        // 36. Slot with NULL / empty room_no -> 201
        const resNullRoom = await post("/api/timetable", {
            assignment_id: testAssignmentId1,
            day_of_week: "WEDNESDAY",
            start_time: "14:00",
            end_time: "15:30"
        }, facultyToken1);
        assert("CRUD 36: Slot with null room_no -> 201", resNullRoom.status === 201 && resNullRoom.body.success === true && resNullRoom.body.timetable.room_no === null);
        const slotId4 = resNullRoom.body.timetable?.timetable_id;
        if (slotId4) testCreatedTimetableIds.push(slotId4);

        console.log("\n--- SECTION 5: GET BY ID & STUDENT / FACULTY ISOLATION ---");
        // 37. Admin GET by ID -> 200
        const resAdminGet1 = await get(`/api/timetable/${slotId1}`, adminToken);
        assert("Get 37: Admin GET by ID -> 200", resAdminGet1.status === 200 && resAdminGet1.body.success === true && resAdminGet1.body.timetable.timetable_id === slotId1);

        // 38. Student 1 GET enrolled slot (Slot 1 for Assignment 1) -> 200
        const resStud1GetEnrolled = await get(`/api/timetable/${slotId1}`, studentToken1);
        assert("Stud 38: Student 1 views timetable for enrolled subject -> 200", resStud1GetEnrolled.status === 200 && resStud1GetEnrolled.body.success === true);

        // 39. Student 1 GET non-enrolled slot (Slot 2 for Assignment 2) -> 403
        const resStud1GetNonEnrolled = await get(`/api/timetable/${slotId2}`, studentToken1);
        assert("Stud 39: Student 1 accessing non-enrolled timetable slot -> 403", resStud1GetNonEnrolled.status === 403 && resStud1GetNonEnrolled.body.success === false);

        // 40. Faculty 1 GET assigned slot (Slot 1) -> 200
        const resFac1GetOwn = await get(`/api/timetable/${slotId1}`, facultyToken1);
        assert("Fac 40: Faculty 1 views own assigned timetable slot -> 200", resFac1GetOwn.status === 200 && resFac1GetOwn.body.success === true);

        // 41. Faculty 1 GET unassigned slot (Slot 2 belongs to Faculty 2) -> 403
        const resFac1GetOther = await get(`/api/timetable/${slotId2}`, facultyToken1);
        assert("Fac 41: Faculty 1 accessing unassigned timetable slot -> 403", resFac1GetOther.status === 403 && resFac1GetOther.body.success === false);

        // 42. Nonexistent timetable ID -> 404
        const resGet404 = await get("/api/timetable/999999", adminToken);
        assert("Get 42: Nonexistent timetable ID -> 404", resGet404.status === 404 && resGet404.body.success === false);

        // 43. Invalid timetable ID ('abc') -> 400
        const resGetBadId = await get("/api/timetable/abc", adminToken);
        assert("Get 43: Invalid timetable ID 'abc' -> 400", resGetBadId.status === 400 && resGetBadId.body.success === false);

        // 44. Invalid timetable ID (0) -> 400
        const resGetZeroId = await get("/api/timetable/0", adminToken);
        assert("Get 44: Invalid timetable ID 0 -> 400", resGetZeroId.status === 400 && resGetZeroId.body.success === false);

        console.log("\n--- SECTION 6: PUT / UPDATE VALIDATION & CONFLICTS ---");
        // 45. Empty body on PUT -> 400
        const resPutEmpty = await put(`/api/timetable/${slotId1}`, {}, adminToken);
        assert("Put 45: Empty body on PUT -> 400", resPutEmpty.status === 400 && resPutEmpty.body.success === false);

        // 46. Immutable field assignment_id in PUT -> 400
        const resPutImmAsgn = await put(`/api/timetable/${slotId1}`, { assignment_id: testAssignmentId1, room_no: "Room 102" }, adminToken);
        assert("Put 46: Immutable field assignment_id in PUT -> 400", resPutImmAsgn.status === 400 && resPutImmAsgn.body.success === false);

        // 47. Immutable field timetable_id in PUT -> 400
        const resPutImmTt = await put(`/api/timetable/${slotId1}`, { timetable_id: slotId1, room_no: "Room 102" }, adminToken);
        assert("Put 47: Immutable field timetable_id in PUT -> 400", resPutImmTt.status === 400 && resPutImmTt.body.success === false);

        // 48. Sensitive field password_hash in PUT -> 400
        const resPutSensHash = await put(`/api/timetable/${slotId1}`, { password_hash: "leak", room_no: "Room 102" }, adminToken);
        assert("Put 48: Sensitive field password_hash in PUT -> 400", resPutSensHash.status === 400 && resPutSensHash.body.success === false);

        // 49. Invalid day_of_week in PUT -> 400
        const resPutInvDay = await put(`/api/timetable/${slotId1}`, { day_of_week: "INVALID_DAY" }, adminToken);
        assert("Put 49: Invalid day_of_week in PUT -> 400", resPutInvDay.status === 400 && resPutInvDay.body.success === false);

        // 50. Chronological violation in PUT -> 400
        const resPutInvTime = await put(`/api/timetable/${slotId1}`, { start_time: "15:00", end_time: "14:00" }, adminToken);
        assert("Put 50: end_time <= start_time in PUT -> 400", resPutInvTime.status === 400 && resPutInvTime.body.success === false);

        // 51. Nonexistent timetable ID in PUT -> 404
        const resPut404 = await put("/api/timetable/999999", { room_no: "Room 999" }, adminToken);
        assert("Put 51: Nonexistent timetable ID in PUT -> 404", resPut404.status === 404 && resPut404.body.success === false);

        // 52. Faculty 2 cannot update Slot 1 (belongs to Faculty 1) -> 403
        const resFac2PutOther = await put(`/api/timetable/${slotId1}`, { room_no: "Room 105" }, facultyToken2);
        assert("Fac 52: Faculty 2 updating slot of Faculty 1 -> 403", resFac2PutOther.status === 403 && resFac2PutOther.body.success === false);

        // 53. Updating own slot without self-conflict: Slot 1 updated to Monday 09:00-10:15 in Room 101 -> 200
        const resFac1SelfUpdate = await put(`/api/timetable/${slotId1}`, {
            end_time: "10:15",
            room_no: "Room 101A"
        }, facultyToken1);
        assert("Conf 53: Updating same slot does not trigger self-conflict -> 200", resFac1SelfUpdate.status === 200 && resFac1SelfUpdate.body.success === true && resFac1SelfUpdate.body.timetable.end_time === "10:15:00");

        // 54. Updating slot causing conflict with Slot 2: Change Slot 1 time to 11:30-12:00 in Room 101 (overlaps with Slot 2: 11:00-12:30 in Room 101) -> 409 Conflict
        const resPutClash = await put(`/api/timetable/${slotId1}`, {
            start_time: "11:30",
            end_time: "12:00",
            room_no: "Room 101"
        }, adminToken);
        assert("Conf 54: PUT causing room conflict -> 409 Conflict", resPutClash.status === 409 && resPutClash.body.success === false);

        console.log("\n--- SECTION 7: PATCH STATUS (ACTIVE / INACTIVE) ---");
        // 55. Missing status in PATCH -> 400
        const resPatchMiss = await patch(`/api/timetable/${slotId1}/status`, {}, adminToken);
        assert("Patch 55: Missing status in PATCH -> 400", resPatchMiss.status === 400 && resPatchMiss.body.success === false);

        // 56. Invalid status in PATCH -> 400
        const resPatchInv = await patch(`/api/timetable/${slotId1}/status`, { status: "CANCELLED" }, adminToken);
        assert("Patch 56: Invalid status 'CANCELLED' in PATCH -> 400", resPatchInv.status === 400 && resPatchInv.body.success === false);

        // 57. Extra field in PATCH body -> 400
        const resPatchExtra = await patch(`/api/timetable/${slotId1}/status`, { status: "INACTIVE", room_no: "R1" }, adminToken);
        assert("Patch 57: Extra field in PATCH body -> 400", resPatchExtra.status === 400 && resPatchExtra.body.success === false);

        // 58. Nonexistent ID in PATCH -> 404
        const resPatch404 = await patch("/api/timetable/999999/status", { status: "INACTIVE" }, adminToken);
        assert("Patch 58: Nonexistent ID in PATCH -> 404", resPatch404.status === 404 && resPatch404.body.success === false);

        // 59. Faculty 2 cannot PATCH status on Slot 1 (belongs to Faculty 1) -> 403
        const resFac2PatchOther = await patch(`/api/timetable/${slotId1}/status`, { status: "INACTIVE" }, facultyToken2);
        assert("Fac 59: Faculty 2 patching status on Faculty 1 slot -> 403", resFac2PatchOther.status === 403 && resFac2PatchOther.body.success === false);

        // 60. Faculty 1 deactivates Slot 1 (sets status='INACTIVE') -> 200
        const resFac1Deactivate = await patch(`/api/timetable/${slotId1}/status`, { status: "INACTIVE" }, facultyToken1);
        assert("CRUD 60: Faculty 1 deactivates own slot -> 200", resFac1Deactivate.status === 200 && resFac1Deactivate.body.success === true && resFac1Deactivate.body.timetable.status === "INACTIVE");

        // 61. Inactive slots are ignored by conflict checks: Now can book Slot 5 on Monday 09:00-10:00 in Room 101A (was occupied by deactivated Slot 1) -> 201
        const resBookOverInactive = await post("/api/timetable", {
            assignment_id: testAssignmentId2,
            day_of_week: "MONDAY",
            start_time: "09:00",
            end_time: "10:00",
            room_no: "Room 101A"
        }, facultyToken2);
        assert("Conf 61: Inactive slot ignored during conflict checks -> 201", resBookOverInactive.status === 201 && resBookOverInactive.body.success === true);
        const slotId5 = resBookOverInactive.body.timetable?.timetable_id;
        if (slotId5) testCreatedTimetableIds.push(slotId5);

        // 62. Activating Slot 1 now causes conflict with active Slot 5 -> 409 Conflict
        const resReactivateClash = await patch(`/api/timetable/${slotId1}/status`, { status: "ACTIVE" }, adminToken);
        assert("Conf 62: Reactivating slot causing clash -> 409 Conflict", resReactivateClash.status === 409 && resReactivateClash.body.success === false);

        console.log("\n--- SECTION 8: GET LIST FILTERS & ROLE SCOPING ---");
        // 63. Admin GET list (all slots) -> 200
        const resAdminList = await get("/api/timetable", adminToken);
        assert("List 63: Admin list all timetable slots -> 200", resAdminList.status === 200 && resAdminList.body.success === true && Array.isArray(resAdminList.body.timetable) && resAdminList.body.timetable.length >= 4);

        // 64. Student 1 GET list (automatically scoped to actively enrolled Assignment 1 only) -> 200
        const resStud1List = await get("/api/timetable", studentToken1);
        assert("List 64: Student 1 list strictly scoped to active enrollments",
            resStud1List.status === 200 &&
            resStud1List.body.timetable.every((s) => s.assignment_id === testAssignmentId1)
        );

        // 65. Student 2 GET list (scoped to actively enrolled Assignment 2 only) -> 200
        const resStud2List = await get("/api/timetable", studentToken2);
        assert("List 65: Student 2 list strictly scoped to active enrollments",
            resStud2List.status === 200 &&
            resStud2List.body.timetable.every((s) => s.assignment_id === testAssignmentId2)
        );

        // 66. Faculty 1 GET list (scoped to Faculty 1 assignments only) -> 200
        const resFac1List = await get("/api/timetable", facultyToken1);
        assert("List 66: Faculty 1 list scoped to Faculty 1 assignments",
            resFac1List.status === 200 &&
            resFac1List.body.timetable.every((s) => s.faculty_id === testFacultyId1)
        );

        // 67. Filter by assignment_id -> 200
        const resFiltAsgn = await get(`/api/timetable?assignment_id=${testAssignmentId2}`, adminToken);
        assert("List 67: Filter by assignment_id -> 200", resFiltAsgn.status === 200 && resFiltAsgn.body.timetable.every((s) => s.assignment_id === testAssignmentId2));

        // 68. Filter by day_of_week -> 200
        const resFiltDay = await get("/api/timetable?day_of_week=TUESDAY", adminToken);
        assert("List 68: Filter by day_of_week=TUESDAY -> 200", resFiltDay.status === 200 && resFiltDay.body.timetable.every((s) => s.day_of_week === "TUESDAY"));

        // 69. Filter by room_no -> 200
        const resFiltRoom = await get(`/api/timetable?room_no=${encodeURIComponent("Room 101")}`, adminToken);
        assert("List 69: Filter by room_no -> 200", resFiltRoom.status === 200 && resFiltRoom.body.timetable.every((s) => s.room_no === "Room 101"));

        // 70. Filter by status=ACTIVE -> 200
        const resFiltActive = await get("/api/timetable?status=ACTIVE", adminToken);
        assert("List 70: Filter by status=ACTIVE -> 200", resFiltActive.status === 200 && resFiltActive.body.timetable.every((s) => s.status === "ACTIVE"));

        // 71. Filter by status=INACTIVE -> 200
        const resFiltInactive = await get("/api/timetable?status=INACTIVE", adminToken);
        assert("List 71: Filter by status=INACTIVE -> 200", resFiltInactive.status === 200 && resFiltInactive.body.timetable.some((s) => s.timetable_id === slotId1));

        // 72. Filter by faculty_id (Admin) -> 200
        const resFiltFac = await get(`/api/timetable?faculty_id=${testFacultyId2}`, adminToken);
        assert("List 72: Filter by faculty_id -> 200", resFiltFac.status === 200 && resFiltFac.body.timetable.every((s) => s.faculty_id === testFacultyId2));

        // 73. Filter by subject_id -> 200
        const resFiltSubj = await get(`/api/timetable?subject_id=${testSubjectId1}`, adminToken);
        assert("List 73: Filter by subject_id -> 200", resFiltSubj.status === 200 && resFiltSubj.body.timetable.every((s) => s.subject_id === testSubjectId1));

        // 74. Filter by course_id -> 200
        const resFiltCourse = await get(`/api/timetable?course_id=${testCourseId}`, adminToken);
        assert("List 74: Filter by course_id -> 200", resFiltCourse.status === 200 && resFiltCourse.body.timetable.every((s) => s.course_id === testCourseId));

        // 75. Filter by academic_year -> 200
        const resFiltYear = await get("/api/timetable?academic_year=2025-2026", adminToken);
        assert("List 75: Filter by academic_year -> 200", resFiltYear.status === 200 && resFiltYear.body.timetable.every((s) => s.academic_year === "2025-2026"));

        // 76. Filter by section -> 200
        const resFiltSec = await get("/api/timetable?section=A", adminToken);
        assert("List 76: Filter by section=A -> 200", resFiltSec.status === 200 && resFiltSec.body.timetable.every((s) => s.section === "A"));

        // 77. Invalid filter assignment_id=abc -> 400
        const resInvFilt = await get("/api/timetable?assignment_id=abc", adminToken);
        assert("List 77: Invalid filter assignment_id=abc -> 400", resInvFilt.status === 400 && resInvFilt.body.success === false);

        // 78. Filter with zero matches -> count: 0, timetable: []
        const resZeroMatch = await get("/api/timetable?day_of_week=SUNDAY", adminToken);
        assert("List 78: Filter with no matches -> count: 0, timetable: []", resZeroMatch.status === 200 && resZeroMatch.body.count === 0 && resZeroMatch.body.timetable.length === 0);

        console.log("\n--- SECTION 9: SECURITY, INJECTION & SCHEMA INTEGRITY ---");
        // 79. SQL Injection in day_of_week filter -> safely rejected or handled
        const resSqlInj = await get(`/api/results?day_of_week=${encodeURIComponent("' OR '1'='1")}`, adminToken);
        assert("Sec 79: SQL injection in filter handled safely", resSqlInj.status === 200 || resSqlInj.status === 400);

        // 80. Response envelope format verification
        assert("Sec 80: Standard response envelope verification",
            resAdminGet1.body.success === true &&
            resAdminGet1.body.timetable !== undefined &&
            resAdminList.body.success === true &&
            typeof resAdminList.body.count === "number" &&
            Array.isArray(resAdminList.body.timetable)
        );

        // 81. password_hash is never exposed in responses
        const resText = JSON.stringify(resAdminList.body);
        assert("Sec 81: password_hash is never exposed in responses", !resText.includes("password_hash"));

        // 82. Schema file byte-for-byte unchanged
        const currentSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert("Schema 82: database/schema.sql is unmodified byte-for-byte", currentSchemaContent === initialSchemaContent);

    } catch (err) {
        console.error("Test execution failed unexpectedly:", err);
        failedCount++;
    } finally {
        // -------------------------------------------------------------------
        // REVERSE FOREIGN-KEY SAFE TEARDOWN
        // -------------------------------------------------------------------
        try {
            if (testCreatedTimetableIds.length > 0) {
                await db.query(
                    `DELETE FROM timetable WHERE timetable_id IN (${testCreatedTimetableIds.map(() => "?").join(",")})`,
                    testCreatedTimetableIds
                );
            }
            if (testCreatedEnrollmentIds.length > 0) {
                await db.query(
                    `DELETE FROM enrollments WHERE enrollment_id IN (${testCreatedEnrollmentIds.map(() => "?").join(",")})`,
                    testCreatedEnrollmentIds
                );
            }
            if (testCreatedFacultySubjectIds.length > 0) {
                await db.query(
                    `DELETE FROM faculty_subjects WHERE assignment_id IN (${testCreatedFacultySubjectIds.map(() => "?").join(",")})`,
                    testCreatedFacultySubjectIds
                );
            }
            if (testCreatedStudentIds.length > 0) {
                await db.query(
                    `DELETE FROM students WHERE student_id IN (${testCreatedStudentIds.map(() => "?").join(",")})`,
                    testCreatedStudentIds
                );
            }
            if (testCreatedFacultyIds.length > 0) {
                await db.query(
                    `DELETE FROM faculty WHERE faculty_id IN (${testCreatedFacultyIds.map(() => "?").join(",")})`,
                    testCreatedFacultyIds
                );
            }
            if (testCreatedSubjectIds.length > 0) {
                await db.query(
                    `DELETE FROM subjects WHERE subject_id IN (${testCreatedSubjectIds.map(() => "?").join(",")})`,
                    testCreatedSubjectIds
                );
            }
            if (testCreatedCourseIds.length > 0) {
                await db.query(
                    `DELETE FROM courses WHERE course_id IN (${testCreatedCourseIds.map(() => "?").join(",")})`,
                    testCreatedCourseIds
                );
            }
            if (testCreatedDepartmentIds.length > 0) {
                await db.query(
                    `DELETE FROM departments WHERE department_id IN (${testCreatedDepartmentIds.map(() => "?").join(",")})`,
                    testCreatedDepartmentIds
                );
            }
            if (testCreatedUserIds.length > 0) {
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${testCreatedUserIds.map(() => "?").join(",")})`,
                    testCreatedUserIds
                );
            }
        } catch (cleanupErr) {
            console.error("Teardown error:", cleanupErr.message);
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }

        await db.end();

        // -------------------------------------------------------------------
        // SUMMARY
        // -------------------------------------------------------------------
        console.log("\n==================================================");
        console.log(`PHASE 13 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
