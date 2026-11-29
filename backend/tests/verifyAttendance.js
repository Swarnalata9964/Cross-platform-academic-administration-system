"use strict";

/**
 * Phase 10 — Attendance Management Verification Test Suite
 * 81 tests covering authentication, authorization, STUDENT isolation,
 * GET filters, POST/PUT/PATCH validation, security, and schema integrity.
 */

const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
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
    const testCreatedAttendanceIds     = [];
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

        // -------------------------------------------------------------------
        // 2. Prerequisite: Department (reuse existing seed if available)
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
                [`P10 Dept ${runId}`, `P10D${runId.toString().slice(-5)}`]
            );
            testDeptId = deptRes.insertId;
            testCreatedDepartmentIds.push(testDeptId);
        }

        // -------------------------------------------------------------------
        // 3. Prerequisite: Course (reuse existing seed if available)
        // -------------------------------------------------------------------
        const [existingCourses] = await db.query(
            "SELECT course_id FROM courses WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testCourseId;
        if (existingCourses.length > 0) {
            testCourseId = existingCourses[0].course_id;
        } else {
            const [courseRes] = await db.query(
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, 2, 'ACTIVE')",
                [testDeptId, `P10 Course ${runId}`, `P10C${runId.toString().slice(-5)}`]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // -------------------------------------------------------------------
        // 4. Create dedicated test users
        // -------------------------------------------------------------------
        const testPassword = `TestPass_${crypto.randomBytes(4).toString("hex")}!`;
        const testHash = await bcrypt.hash(testPassword, 10);

        // ADMIN
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p10_admin_${runId}@academic.test`, testHash]
        );
        const testAdminUserId = adminRes.insertId;
        testCreatedUserIds.push(testAdminUserId);
        const adminToken = generateToken({ user_id: testAdminUserId, role: "ADMIN" });

        // FACULTY (auth-only user — no faculty profile)
        const [facultyAuthRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p10_faculty_auth_${runId}@academic.test`, testHash]
        );
        const testFacultyAuthUserId = facultyAuthRes.insertId;
        testCreatedUserIds.push(testFacultyAuthUserId);
        const facultyToken = generateToken({ user_id: testFacultyAuthUserId, role: "FACULTY" });

        // STUDENT user 1 (primary)
        const [stu1UserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p10_student1_${runId}@academic.test`, testHash]
        );
        const testStudent1UserId = stu1UserRes.insertId;
        testCreatedUserIds.push(testStudent1UserId);
        const studentToken = generateToken({ user_id: testStudent1UserId, role: "STUDENT" });

        // STUDENT user 2 (cross-student access checks)
        const [stu2UserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p10_student2_${runId}@academic.test`, testHash]
        );
        const testStudent2UserId = stu2UserRes.insertId;
        testCreatedUserIds.push(testStudent2UserId);
        const student2Token = generateToken({ user_id: testStudent2UserId, role: "STUDENT" });

        // STUDENT user 3 (no student profile — for 403 test)
        const [stu3UserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p10_student3_${runId}@academic.test`, testHash]
        );
        const testStudent3UserId = stu3UserRes.insertId;
        testCreatedUserIds.push(testStudent3UserId);
        const student3Token = generateToken({ user_id: testStudent3UserId, role: "STUDENT" });

        // -------------------------------------------------------------------
        // 5. Create test faculty profile user + faculty record
        // -------------------------------------------------------------------
        const [facUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p10_prof_${runId}@academic.test`, testHash]
        );
        testCreatedUserIds.push(facUserRes.insertId);

        const empId = `EMP-P10-${runId.toString().slice(-6)}`;
        const [facRes] = await db.query(
            `INSERT INTO faculty (user_id, employee_id, first_name, last_name, phone, department_id, designation, status)
             VALUES (?, ?, 'TestFaculty', 'P10', '9000000001', ?, 'Lecturer', 'ACTIVE')`,
            [facUserRes.insertId, empId, testDeptId]
        );
        const testFacultyId = facRes.insertId;
        testCreatedFacultyIds.push(testFacultyId);

        // -------------------------------------------------------------------
        // 6. Create test subject
        // -------------------------------------------------------------------
        const subCode = `P10SUB${runId.toString().slice(-5)}`;
        const [subRes] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, 1, 3, 'ACTIVE')",
            [testCourseId, subCode, `P10 Subject ${runId}`]
        );
        const testSubjectId = subRes.insertId;
        testCreatedSubjectIds.push(testSubjectId);

        // -------------------------------------------------------------------
        // 7. Create test faculty_subjects assignment
        // -------------------------------------------------------------------
        const [fsRes] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'A', 'ACTIVE')",
            [testFacultyId, testSubjectId]
        );
        const testAssignmentId = fsRes.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId);

        // Second assignment for filter tests
        const [fsRes2] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'B', 'ACTIVE')",
            [testFacultyId, testSubjectId]
        );
        const testAssignmentId2 = fsRes2.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId2);

        // -------------------------------------------------------------------
        // 8. Create test student profiles
        // -------------------------------------------------------------------
        const usn1 = `P10USN${runId.toString().slice(-6)}A`;
        const [stu1Res] = await db.query(
            `INSERT INTO students (user_id, usn, first_name, last_name, course_id, current_semester, status, created_at)
             VALUES (?, ?, 'Alice', 'P10', ?, 1, 'ACTIVE', NOW())`,
            [testStudent1UserId, usn1, testCourseId]
        );
        const testStudent1Id = stu1Res.insertId;
        testCreatedStudentIds.push(testStudent1Id);

        const usn2 = `P10USN${runId.toString().slice(-6)}B`;
        const [stu2Res] = await db.query(
            `INSERT INTO students (user_id, usn, first_name, last_name, course_id, current_semester, status, created_at)
             VALUES (?, ?, 'Bob', 'P10', ?, 1, 'ACTIVE', NOW())`,
            [testStudent2UserId, usn2, testCourseId]
        );
        const testStudent2Id = stu2Res.insertId;
        testCreatedStudentIds.push(testStudent2Id);

        // -------------------------------------------------------------------
        // 9. Create test enrollments
        // -------------------------------------------------------------------
        const [enr1Res] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-01', 'ACTIVE')",
            [testStudent1Id, testAssignmentId]
        );
        const testEnrollment1Id = enr1Res.insertId;
        testCreatedEnrollmentIds.push(testEnrollment1Id);

        const [enr2Res] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-01', 'ACTIVE')",
            [testStudent2Id, testAssignmentId]
        );
        const testEnrollment2Id = enr2Res.insertId;
        testCreatedEnrollmentIds.push(testEnrollment2Id);

        // Inactive enrollment (for business rule test)
        const [enr3Res] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-01', 'INACTIVE')",
            [testStudent1Id, testAssignmentId2]
        );
        const testInactiveEnrollmentId = enr3Res.insertId;
        testCreatedEnrollmentIds.push(testInactiveEnrollmentId);

        // -------------------------------------------------------------------
        // Helpers
        // -------------------------------------------------------------------
        const authHeader = (token) => ({ Authorization: `Bearer ${token}` });
        const invalidToken = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalid.signature";

        // Helper to create an attendance record via DB (for test setup)
        const createTestAttendance = async (enrollmentId, date, status = "PRESENT", remarks = null) => {
            const [res] = await db.query(
                "INSERT INTO attendance (enrollment_id, attendance_date, status, remarks) VALUES (?, ?, ?, ?)",
                [enrollmentId, date, status, remarks]
            );
            testCreatedAttendanceIds.push(res.insertId);
            return res.insertId;
        };

        // Create primary attendance records for list/filter/get tests
        const primaryAttendanceId = await createTestAttendance(testEnrollment1Id, "2025-09-01", "PRESENT");
        const absentAttendanceId  = await createTestAttendance(testEnrollment1Id, "2025-09-02", "ABSENT");
        const lateAttendanceId    = await createTestAttendance(testEnrollment1Id, "2025-09-03", "LATE");
        const student2AttnId      = await createTestAttendance(testEnrollment2Id, "2025-09-01", "PRESENT");

        // ==========================================================
        // GROUP A — AUTHENTICATION (Tests 1–3)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance" });
            assert("1. No token → 401", res.status === 401, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: "/api/attendance",
                headers: { Authorization: "NotBearer abc" }
            });
            assert("2. Malformed token → 401", res.status === 401, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: "/api/attendance",
                headers: { Authorization: invalidToken }
            });
            assert("3. Invalid token → 401", res.status === 401, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP B — AUTHORIZATION: Write Operations (Tests 4–9)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(studentToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-01", status: "PRESENT" }
            });
            assert("4. STUDENT POST → 403", res.status === 403, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(studentToken),
                body: { status: "ABSENT" }
            });
            assert("5. STUDENT PUT → 403", res.status === 403, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(studentToken),
                body: { status: "ABSENT" }
            });
            assert("6. STUDENT PATCH status → 403", res.status === 403, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-01", status: "PRESENT" }
            });
            assert("7. Unauthenticated POST → 401", res.status === 401, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                body: { status: "ABSENT" }
            });
            assert("8. Unauthenticated PUT → 401", res.status === 401, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                body: { status: "ABSENT" }
            });
            assert("9. Unauthenticated PATCH → 401", res.status === 401, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP C — ROLE: Read Operations (Tests 10–13)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(adminToken) });
            assert("10. ADMIN GET list → 200", res.status === 200 && res.body.success === true, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(facultyToken) });
            assert("11. FACULTY GET list → 200", res.status === 200 && res.body.success === true, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(studentToken) });
            assert("12. STUDENT GET list → 200", res.status === 200 && res.body.success === true, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: `/api/attendance/${primaryAttendanceId}`, headers: authHeader(adminToken) });
            assert("13. ADMIN GET by ID → 200", res.status === 200 && res.body.success === true, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP D — STUDENT Isolation: List (Tests 14–16)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(studentToken) });
            const records = res.body.attendance || [];
            const allOwn = records.every(r => r.student_id === testStudent1Id);
            const noneFromOther = records.every(r => r.student_id !== testStudent2Id);
            assert("14. STUDENT list returns only own attendance records",
                res.status === 200 && allOwn && noneFromOther,
                `Got ${res.status}, allOwn=${allOwn}, noneFromOther=${noneFromOther}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(student3Token) });
            assert("15. STUDENT with no profile → 403", res.status === 403, `Got ${res.status}`);
        }
        {
            // STUDENT supplies student_id of student2 — must be overridden to own records
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/attendance?student_id=${testStudent2Id}`,
                headers: authHeader(studentToken)
            });
            const records = res.body.attendance || [];
            const noneFromOther = records.every(r => r.student_id !== testStudent2Id);
            assert("16. STUDENT supplied other-student filter cannot bypass ownership",
                res.status === 200 && noneFromOther,
                `Got ${res.status}, noneFromOther=${noneFromOther}`);
        }

        // ==========================================================
        // GROUP E — STUDENT Isolation: Get by ID (Tests 17–19)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: `/api/attendance/${primaryAttendanceId}`, headers: authHeader(studentToken) });
            assert("17. STUDENT GET own attendance record → 200", res.status === 200, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: `/api/attendance/${student2AttnId}`, headers: authHeader(studentToken) });
            assert("18. STUDENT GET another student's attendance record → 403", res.status === 403, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: `/api/attendance/${student2AttnId}`, headers: authHeader(facultyToken) });
            assert("19. FACULTY GET any attendance record → 200", res.status === 200, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP F — GET Filters: Valid (Tests 20–26)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "GET", path: `/api/attendance?enrollment_id=${testEnrollment1Id}`,
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allMatch = records.every(r => r.enrollment_id === testEnrollment1Id);
            assert("20. Filter by enrollment_id returns correct records",
                res.status === 200 && records.length > 0 && allMatch,
                `Got ${res.status}, count=${records.length}, allMatch=${allMatch}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: "/api/attendance?status=PRESENT",
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allPresent = records.every(r => r.status === "PRESENT");
            assert("21. Filter status=PRESENT returns only PRESENT", res.status === 200 && allPresent, `Got ${res.status}, allPresent=${allPresent}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: "/api/attendance?status=ABSENT",
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allAbsent = records.every(r => r.status === "ABSENT");
            assert("22. Filter status=ABSENT returns only ABSENT", res.status === 200 && allAbsent, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: "/api/attendance?status=LATE",
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allLate = records.every(r => r.status === "LATE");
            assert("23. Filter status=LATE returns only LATE", res.status === 200 && allLate, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: "/api/attendance?attendance_date=2025-09-01",
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allMatch = records.every(r => r.attendance_date === "2025-09-01");
            assert("24. Filter by attendance_date returns correct records",
                res.status === 200 && records.length > 0 && allMatch,
                `Got ${res.status}, count=${records.length}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: `/api/attendance?student_id=${testStudent1Id}`,
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allMatch = records.every(r => r.student_id === testStudent1Id);
            assert("25. Filter by student_id returns correct records",
                res.status === 200 && records.length > 0 && allMatch,
                `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "GET", path: `/api/attendance?assignment_id=${testAssignmentId}`,
                headers: authHeader(adminToken)
            });
            const records = res.body.attendance || [];
            const allMatch = records.every(r => r.assignment_id === testAssignmentId);
            assert("26. Filter by assignment_id returns correct records",
                res.status === 200 && records.length > 0 && allMatch,
                `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP G — GET Filters: Validation (Tests 27–32)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance?status=HOLIDAY", headers: authHeader(adminToken) });
            assert("27. ?status=HOLIDAY → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance?enrollment_id=abc", headers: authHeader(adminToken) });
            assert("28. ?enrollment_id=abc → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance?student_id=abc", headers: authHeader(adminToken) });
            assert("29. ?student_id=abc → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance?assignment_id=abc", headers: authHeader(adminToken) });
            assert("30. ?assignment_id=abc → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance?attendance_date=not-a-date", headers: authHeader(adminToken) });
            assert("31. ?attendance_date=not-a-date → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance?attendance_date=2025-02-30", headers: authHeader(adminToken) });
            assert("32. ?attendance_date=2025-02-30 (invalid calendar) → 400", res.status === 400, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP H — GET by ID: Validation (Tests 33–35)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance/9999999", headers: authHeader(adminToken) });
            assert("33. Non-existent attendance_id → 404", res.status === 404, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance/abc", headers: authHeader(adminToken) });
            assert("34. Non-numeric attendance_id → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance/0", headers: authHeader(adminToken) });
            assert("35. Zero as attendance_id → 400", res.status === 400, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP I — GET Response: Field Checks (Tests 36–38)
        // ==========================================================
        {
            const res = await makeRequest(port, { method: "GET", path: `/api/attendance/${primaryAttendanceId}`, headers: authHeader(adminToken) });
            const a = res.body.attendance || {};
            const hasFields = (
                a.attendance_id !== undefined &&
                a.enrollment_id !== undefined &&
                a.attendance_date !== undefined &&
                a.status !== undefined &&
                a.student_id !== undefined &&
                a.student_usn !== undefined &&
                a.student_name !== undefined &&
                a.student_email !== undefined &&
                a.subject_name !== undefined &&
                a.faculty_name !== undefined &&
                a.academic_year !== undefined &&
                a.course_name !== undefined
            );
            assert("36. GET response includes all expected joined fields", res.status === 200 && hasFields, `Got ${res.status}, hasFields=${hasFields}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(adminToken) });
            const records = res.body.attendance || [];
            const noHash = records.every(r => r.password_hash === undefined);
            assert("37. password_hash not in list response", noHash, `Found password_hash in list`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: `/api/attendance/${primaryAttendanceId}`, headers: authHeader(adminToken) });
            const a = res.body.attendance || {};
            assert("38. password_hash not in GET by ID response", a.password_hash === undefined, `Found password_hash`);
        }

        // ==========================================================
        // GROUP J — POST: Valid Creates (Tests 39–43)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-01", status: "PRESENT" }
            });
            if (res.status === 201 && res.body.attendance) testCreatedAttendanceIds.push(res.body.attendance.attendance_id);
            assert("39. Valid POST status=PRESENT → 201", res.status === 201 && res.body.success === true, `Got ${res.status}: ${res.body.message}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-02", status: "ABSENT" }
            });
            if (res.status === 201 && res.body.attendance) testCreatedAttendanceIds.push(res.body.attendance.attendance_id);
            assert("40. Valid POST status=ABSENT → 201", res.status === 201, `Got ${res.status}: ${res.body.message}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-03", status: "LATE" }
            });
            if (res.status === 201 && res.body.attendance) testCreatedAttendanceIds.push(res.body.attendance.attendance_id);
            assert("41. Valid POST status=LATE → 201", res.status === 201, `Got ${res.status}: ${res.body.message}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-04", status: "PRESENT", remarks: "On time" }
            });
            if (res.status === 201 && res.body.attendance) testCreatedAttendanceIds.push(res.body.attendance.attendance_id);
            const remarksOk = res.body.attendance && res.body.attendance.remarks === "On time";
            assert("42. Valid POST with remarks → 201 and remarks preserved",
                res.status === 201 && remarksOk,
                `Got ${res.status}, remarks=${res.body.attendance ? res.body.attendance.remarks : "N/A"}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-05", status: "PRESENT" }
            });
            if (res.status === 201 && res.body.attendance) testCreatedAttendanceIds.push(res.body.attendance.attendance_id);
            const remarksNull = res.body.attendance && res.body.attendance.remarks === null;
            assert("43. Valid POST without remarks → 201 and remarks is null",
                res.status === 201 && remarksNull,
                `Got ${res.status}, remarks=${res.body.attendance ? res.body.attendance.remarks : "N/A"}`);
        }

        // ==========================================================
        // GROUP K — POST: Validation (Tests 44–53)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { attendance_date: "2025-10-06", status: "PRESENT" }
            });
            assert("44. POST missing enrollment_id → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: 0, attendance_date: "2025-10-06", status: "PRESENT" }
            });
            assert("45. POST enrollment_id=0 → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: "abc", attendance_date: "2025-10-06", status: "PRESENT" }
            });
            assert("46. POST enrollment_id=abc → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, status: "PRESENT" }
            });
            assert("47. POST missing attendance_date → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "08/01/2025", status: "PRESENT" }
            });
            assert("48. POST invalid date format → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-02-30", status: "PRESENT" }
            });
            assert("49. POST logically invalid date 2025-02-30 → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-06" }
            });
            assert("50. POST missing status → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-06", status: "HOLIDAY" }
            });
            assert("51. POST invalid status=HOLIDAY → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { attendance_id: 999, enrollment_id: testEnrollment1Id, attendance_date: "2025-10-06", status: "PRESENT" }
            });
            assert("52. POST attendance_id in body → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-10-06", status: "PRESENT", password_hash: "hacked" }
            });
            assert("53. POST password_hash in body → 400", res.status === 400, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP L — POST: Referential Integrity (Tests 54–56)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: 9999999, attendance_date: "2025-10-06", status: "PRESENT" }
            });
            assert("54. POST non-existent enrollment_id → 404", res.status === 404, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testInactiveEnrollmentId, attendance_date: "2025-10-06", status: "PRESENT" }
            });
            assert("55. POST INACTIVE enrollment → 400", res.status === 400, `Got ${res.status}: ${res.body.message}`);
        }
        {
            // primaryAttendanceId already exists for enrollment1 on 2025-09-01
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-09-01", status: "ABSENT" }
            });
            assert("56. POST duplicate (enrollment_id, date) → 409", res.status === 409, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP M — PUT: Valid Updates (Tests 57–59)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${absentAttendanceId}`,
                headers: authHeader(adminToken),
                body: { status: "LATE" }
            });
            const updated = res.body.attendance || {};
            assert("57. Valid PUT changes status → 200", res.status === 200 && updated.status === "LATE", `Got ${res.status}, status=${updated.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${lateAttendanceId}`,
                headers: authHeader(adminToken),
                body: { remarks: "Came in late due to traffic" }
            });
            const updated = res.body.attendance || {};
            assert("58. Valid PUT changes remarks → 200", res.status === 200 && updated.remarks === "Came in late due to traffic", `Got ${res.status}, remarks=${updated.remarks}`);
        }
        {
            // Fetch current state first then submit identical values
            const currentRes = await makeRequest(port, { method: "GET", path: `/api/attendance/${primaryAttendanceId}`, headers: authHeader(adminToken) });
            const current = currentRes.body.attendance || {};
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { status: current.status }
            });
            assert("59. PUT identical values (no-op) → 200", res.status === 200 && res.body.success === true, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP N — PUT: Validation (Tests 60–67)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: {}
            });
            assert("60. PUT empty body → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: "/api/attendance/9999999",
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            assert("61. PUT non-existent ID → 404", res.status === 404, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: "/api/attendance/abc",
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            assert("62. PUT non-numeric ID → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { attendance_id: 999, status: "PRESENT" }
            });
            assert("63. PUT attendance_id in body → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { enrollment_id: 1, status: "PRESENT" }
            });
            assert("64. PUT enrollment_id in body → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { attendance_date: "2025-11-01", status: "PRESENT" }
            });
            assert("65. PUT attendance_date in body → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { password_hash: "hacked", status: "PRESENT" }
            });
            assert("66. PUT password_hash in body → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { status: "TARDY" }
            });
            assert("67. PUT invalid status value → 400", res.status === 400, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP O — PATCH status: Valid (Tests 68–70)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(adminToken),
                body: { status: "ABSENT" }
            });
            const a = res.body.attendance || {};
            assert("68. PATCH status=ABSENT → 200", res.status === 200 && a.status === "ABSENT", `Got ${res.status}, status=${a.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            const a = res.body.attendance || {};
            assert("69. PATCH status=PRESENT → 200", res.status === 200 && a.status === "PRESENT", `Got ${res.status}, status=${a.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(adminToken),
                body: { status: "LATE" }
            });
            const a = res.body.attendance || {};
            assert("70. PATCH status=LATE → 200", res.status === 200 && a.status === "LATE", `Got ${res.status}, status=${a.status}`);
        }

        // ==========================================================
        // GROUP P — PATCH: Validation (Tests 71–74)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(adminToken),
                body: {}
            });
            assert("71. PATCH missing status → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(adminToken),
                body: { status: "UNKNOWN" }
            });
            assert("72. PATCH invalid status → 400", res.status === 400, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: "/api/attendance/9999999/status",
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            assert("73. PATCH non-existent attendance_id → 404", res.status === 404, `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, {
                method: "PATCH", path: "/api/attendance/abc/status",
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            assert("74. PATCH non-numeric attendance_id → 400", res.status === 400, `Got ${res.status}`);
        }

        // ==========================================================
        // GROUP Q — FACULTY Write Access (Tests 75–76)
        // ==========================================================
        {
            const res = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(facultyToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-11-01", status: "PRESENT" }
            });
            if (res.status === 201 && res.body.attendance) testCreatedAttendanceIds.push(res.body.attendance.attendance_id);
            assert("75. FACULTY POST → 201 (FACULTY can record attendance)", res.status === 201, `Got ${res.status}: ${res.body.message}`);
        }
        {
            // Find the attendance just created by faculty
            const facAttnRes = await makeRequest(port, {
                method: "GET", path: "/api/attendance?attendance_date=2025-11-01",
                headers: authHeader(adminToken)
            });
            const facAttn = (facAttnRes.body.attendance || []).find(r => r.attendance_date === "2025-11-01");
            let putStatus = 999;
            if (facAttn) {
                const res = await makeRequest(port, {
                    method: "PUT", path: `/api/attendance/${facAttn.attendance_id}`,
                    headers: authHeader(facultyToken),
                    body: { status: "ABSENT" }
                });
                putStatus = res.status;
            }
            assert("76. FACULTY PUT → 200 (FACULTY can update attendance)", putStatus === 200, `Got ${putStatus}`);
        }

        // ==========================================================
        // GROUP R — Security (Tests 77–79)
        // ==========================================================
        {
            const postRes = await makeRequest(port, {
                method: "POST", path: "/api/attendance",
                headers: authHeader(adminToken),
                body: { enrollment_id: testEnrollment1Id, attendance_date: "2025-11-10", status: "PRESENT" }
            });
            if (postRes.status === 201 && postRes.body.attendance) testCreatedAttendanceIds.push(postRes.body.attendance.attendance_id);
            const noHashPost = !postRes.body.attendance || postRes.body.attendance.password_hash === undefined;
            assert("77. password_hash absent from POST response", noHashPost, `Found password_hash in POST response`);
        }
        {
            const putRes = await makeRequest(port, {
                method: "PUT", path: `/api/attendance/${primaryAttendanceId}`,
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            const noHashPut = !putRes.body.attendance || putRes.body.attendance.password_hash === undefined;
            assert("78. password_hash absent from PUT response", noHashPut, `Found password_hash in PUT response`);
        }
        {
            const patchRes = await makeRequest(port, {
                method: "PATCH", path: `/api/attendance/${primaryAttendanceId}/status`,
                headers: authHeader(adminToken),
                body: { status: "PRESENT" }
            });
            const noHashPatch = !patchRes.body.attendance || patchRes.body.attendance.password_hash === undefined;
            assert("79. password_hash absent from PATCH response", noHashPatch, `Found password_hash in PATCH response`);
        }

        // ==========================================================
        // GROUP S — SQL Injection + Envelope (Tests 80–82)
        // ==========================================================
        {
            // URL-safe injection payload: percent-encoded single quote
            const injectionPath = "/api/attendance?status=PRESENT%27%3B%20DROP%20TABLE%20attendance%3B--";
            const res = await makeRequest(port, {
                method: "GET",
                path: injectionPath,
                headers: authHeader(adminToken)
            });
            // Must not crash (500); should be 400 (invalid status)
            // Then verify table is still accessible via a direct DB check
            const [tableCheck] = await db.query("SELECT COUNT(*) AS cnt FROM attendance");
            assert("80. SQL injection in filter safely handled (no 500, table intact)",
                (res.status === 400 || res.status === 200) && tableCheck[0].cnt >= 0,
                `Got ${res.status}`);
        }
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/attendance", headers: authHeader(adminToken) });
            const hasSuccess = typeof res.body.success === "boolean";
            const hasCount = typeof res.body.count === "number";
            const hasArray = Array.isArray(res.body.attendance);
            assert("81. Response envelope consistency (success, count, attendance[])",
                res.status === 200 && hasSuccess && hasCount && hasArray,
                `Got ${res.status}, hasSuccess=${hasSuccess}, hasCount=${hasCount}, hasArray=${hasArray}`);
        }

        // ==========================================================
        // SCHEMA INTEGRITY — Test 82
        // ==========================================================
        {
            const finalSchemaContent = fs.readFileSync(schemaPath, "utf8");
            const schemaUnchanged = initialSchemaContent === finalSchemaContent;
            assert("82. database/schema.sql unchanged byte-for-byte", schemaUnchanged, "schema.sql was modified!");
        }

    } finally {
        // -------------------------------------------------------------------
        // TEARDOWN — dependency-safe order, tracked IDs only
        // -------------------------------------------------------------------
        console.log("\nCleaning up test data...");
        try {
            if (testCreatedAttendanceIds.length > 0) {
                await db.query(
                    `DELETE FROM attendance WHERE attendance_id IN (${testCreatedAttendanceIds.map(() => "?").join(",")})`,
                    testCreatedAttendanceIds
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
        console.log(`PHASE 10 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
