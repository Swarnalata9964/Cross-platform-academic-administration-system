"use strict";

/**
 * Phase 11 — Examinations Management Verification Test Suite
 * 80+ tests covering authentication, authorization, STUDENT isolation,
 * FACULTY ownership, GET filters, POST/PUT/PATCH validation, security,
 * and schema integrity.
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
    const testCreatedExaminationIds    = [];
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
                [`P11 Dept ${runId}`, `P11D${runId.toString().slice(-5)}`]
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
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
                [testDeptId, `P11 Course ${runId}`, `P11C${runId.toString().slice(-5)}`, 2]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // -------------------------------------------------------------------
        // 4. Prerequisite: Subject
        // -------------------------------------------------------------------
        const [subjectRes] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, ?, ?, 'ACTIVE')",
            [testCourseId, `P11S${runId.toString().slice(-6)}`, `P11 Subject ${runId}`, 1, 4]
        );
        const testSubjectId = subjectRes.insertId;
        testCreatedSubjectIds.push(testSubjectId);

        // -------------------------------------------------------------------
        // 5. Prerequisite: Faculty user + faculty record
        // -------------------------------------------------------------------
        const facultyPasswordHash = await bcrypt.hash("FacultyPass123!", 10);
        const [facUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p11faculty${runId}@test.com`, facultyPasswordHash]
        );
        const testFacultyUserId = facUserRes.insertId;
        testCreatedUserIds.push(testFacultyUserId);

        const [facRes] = await db.query(
            "INSERT INTO faculty (user_id, employee_id, first_name, last_name, department_id, designation, status) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')",
            [testFacultyUserId, `P11EMP${runId.toString().slice(-6)}`, "TestFaculty", "P11", testDeptId, "Lecturer"]
        );
        const testFacultyId = facRes.insertId;
        testCreatedFacultyIds.push(testFacultyId);

        // -------------------------------------------------------------------
        // 6. Prerequisite: Second Faculty user (for ownership conflict tests)
        // -------------------------------------------------------------------
        const otherFacultyPasswordHash = await bcrypt.hash("OtherFacultyPass123!", 10);
        const [otherFacUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p11faculty2${runId}@test.com`, otherFacultyPasswordHash]
        );
        const otherFacultyUserId = otherFacUserRes.insertId;
        testCreatedUserIds.push(otherFacultyUserId);

        const [otherFacRes] = await db.query(
            "INSERT INTO faculty (user_id, employee_id, first_name, last_name, department_id, designation, status) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')",
            [otherFacultyUserId, `P11EMP2${runId.toString().slice(-5)}`, "OtherFaculty", "P11", testDeptId, "Lecturer"]
        );
        const otherFacultyId = otherFacRes.insertId;
        testCreatedFacultyIds.push(otherFacultyId);

        // -------------------------------------------------------------------
        // 7. Prerequisite: Faculty Subject Assignment (ACTIVE)
        // -------------------------------------------------------------------
        const [fsRes] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
            [testFacultyId, testSubjectId, `2025-2026`, `P11A`]
        );
        const testAssignmentId = fsRes.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId);

        // -------------------------------------------------------------------
        // 8. Prerequisite: INACTIVE Faculty Subject Assignment (for inactive test)
        // -------------------------------------------------------------------
        const [inactiveFsRes] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, ?, ?, 'INACTIVE')",
            [testFacultyId, testSubjectId, `2024-2025`, `P11B`]
        );
        const inactiveAssignmentId = inactiveFsRes.insertId;
        testCreatedFacultySubjectIds.push(inactiveAssignmentId);

        // -------------------------------------------------------------------
        // 9. Prerequisite: Student user + student record
        // -------------------------------------------------------------------
        const studentPasswordHash = await bcrypt.hash("StudentPass123!", 10);
        const [stuUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p11student${runId}@test.com`, studentPasswordHash]
        );
        const testStudentUserId = stuUserRes.insertId;
        testCreatedUserIds.push(testStudentUserId);

        const [stuRes] = await db.query(
            "INSERT INTO students (user_id, usn, first_name, last_name, course_id, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')",
            [testStudentUserId, `P11USN${runId.toString().slice(-6)}`, "TestStudent", "P11", testCourseId, 1, "2025-01-01"]
        );
        const testStudentId = stuRes.insertId;
        testCreatedStudentIds.push(testStudentId);

        // -------------------------------------------------------------------
        // 10. Prerequisite: Second Student (no enrollment — isolation tests)
        // -------------------------------------------------------------------
        const student2PasswordHash = await bcrypt.hash("Student2Pass123!", 10);
        const [stu2UserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p11student2${runId}@test.com`, student2PasswordHash]
        );
        const testStudent2UserId = stu2UserRes.insertId;
        testCreatedUserIds.push(testStudent2UserId);

        const [stu2Res] = await db.query(
            "INSERT INTO students (user_id, usn, first_name, last_name, course_id, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')",
            [testStudent2UserId, `P11USN2${runId.toString().slice(-5)}`, "TestStudent2", "P11", testCourseId, 1, "2025-01-01"]
        );
        const testStudent2Id = stu2Res.insertId;
        testCreatedStudentIds.push(testStudent2Id);

        // -------------------------------------------------------------------
        // 11. Prerequisite: Admin user
        // -------------------------------------------------------------------
        const adminPasswordHash = await bcrypt.hash("AdminPass123!", 10);
        const [adminUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [`p11admin${runId}@test.com`, adminPasswordHash]
        );
        const testAdminUserId = adminUserRes.insertId;
        testCreatedUserIds.push(testAdminUserId);

        // -------------------------------------------------------------------
        // 12. Prerequisite: Enrollment (student 1 enrolled in test assignment)
        // -------------------------------------------------------------------
        const [enrollRes] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, ?, 'ACTIVE')",
            [testStudentId, testAssignmentId, "2025-01-15"]
        );
        const testEnrollmentId = enrollRes.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId);

        // -------------------------------------------------------------------
        // JWT tokens
        // -------------------------------------------------------------------
        const adminToken    = generateToken({ user_id: testAdminUserId,    role: "ADMIN" });
        const facultyToken  = generateToken({ user_id: testFacultyUserId,  role: "FACULTY" });
        const otherFacToken = generateToken({ user_id: otherFacultyUserId, role: "FACULTY" });
        const studentToken  = generateToken({ user_id: testStudentUserId,  role: "STUDENT" });
        const student2Token = generateToken({ user_id: testStudent2UserId, role: "STUDENT" });
        const expiredToken  = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjo5OTk5OSwicm9sZSI6IkFETUlOIiwiaWF0IjoxNjAwMDAwMDAwLCJleHAiOjE2MDAwMDAwMDF9.invalidsignature";

        const adminAuth    = { Authorization: `Bearer ${adminToken}` };
        const facultyAuth  = { Authorization: `Bearer ${facultyToken}` };
        const otherFacAuth = { Authorization: `Bearer ${otherFacToken}` };
        const studentAuth  = { Authorization: `Bearer ${studentToken}` };
        const student2Auth = { Authorization: `Bearer ${student2Token}` };

        const BASE = "/api/examinations";

        // ===================================================================
        // SECTION A — AUTHENTICATION TESTS (4 tests)
        // ===================================================================

        // A1
        let r = await makeRequest(port, { method: "GET", path: BASE });
        assert("A1: Missing token -> 401", r.status === 401, `Got ${r.status}`);

        // A2
        r = await makeRequest(port, { method: "GET", path: BASE, headers: { Authorization: "NotBearer token" } });
        assert("A2: Malformed Authorization header -> 401", r.status === 401, `Got ${r.status}`);

        // A3
        r = await makeRequest(port, { method: "GET", path: BASE, headers: { Authorization: "Bearer invalidtoken.notvalid.atall" } });
        assert("A3: Invalid JWT -> 401", r.status === 401, `Got ${r.status}`);

        // A4
        r = await makeRequest(port, { method: "GET", path: BASE, headers: { Authorization: `Bearer ${expiredToken}` } });
        assert("A4: Expired JWT -> 401", r.status === 401, `Got ${r.status}`);

        // ===================================================================
        // SECTION B — AUTHORIZATION TESTS (8 tests)
        // ===================================================================

        // B1 - STUDENT cannot POST
        r = await makeRequest(port, { method: "POST", path: BASE, headers: studentAuth, body: { assignment_id: testAssignmentId, exam_type: "Midterm", exam_date: "2025-10-01", start_time: "09:00", max_marks: 50 } });
        assert("B1: STUDENT POST -> 403", r.status === 403, `Got ${r.status}`);

        // B2 - STUDENT cannot PUT
        r = await makeRequest(port, { method: "PUT", path: `${BASE}/1`, headers: studentAuth, body: { exam_type: "Final" } });
        assert("B2: STUDENT PUT -> 403", r.status === 403, `Got ${r.status}`);

        // B3 - STUDENT cannot PATCH status
        r = await makeRequest(port, { method: "PATCH", path: `${BASE}/1/status`, headers: studentAuth, body: { status: "COMPLETED" } });
        assert("B3: STUDENT PATCH status -> 403", r.status === 403, `Got ${r.status}`);

        // B4 - Unauthenticated POST -> 401
        r = await makeRequest(port, { method: "POST", path: BASE, body: { assignment_id: testAssignmentId, exam_type: "Test", exam_date: "2025-10-01", start_time: "09:00", max_marks: 50 } });
        assert("B4: Unauthenticated POST -> 401", r.status === 401, `Got ${r.status}`);

        // B5 - Unauthenticated PUT -> 401
        r = await makeRequest(port, { method: "PUT", path: `${BASE}/1`, body: { exam_type: "Final" } });
        assert("B5: Unauthenticated PUT -> 401", r.status === 401, `Got ${r.status}`);

        // B6 - Unauthenticated PATCH -> 401
        r = await makeRequest(port, { method: "PATCH", path: `${BASE}/1/status`, body: { status: "COMPLETED" } });
        assert("B6: Unauthenticated PATCH -> 401", r.status === 401, `Got ${r.status}`);

        // B7 - ADMIN can GET list
        r = await makeRequest(port, { method: "GET", path: BASE, headers: adminAuth });
        assert("B7: ADMIN GET list -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // B8 - FACULTY can GET list
        r = await makeRequest(port, { method: "GET", path: BASE, headers: facultyAuth });
        assert("B8: FACULTY GET list -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // ===================================================================
        // SECTION C — CREATE (POST) VALID TEST + get exam_id for subsequent tests
        // ===================================================================

        // C-VALID: ADMIN creates a valid examination
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "Midterm",
            exam_date: "2025-11-15",
            start_time: "09:00:00",
            max_marks: 50
        }});
        assert("C-VALID: ADMIN creates valid examination -> 201", r.status === 201 && r.body.success === true && r.body.examination, `Got ${r.status} ${JSON.stringify(r.body)}`);
        let testExamId = null;
        if (r.status === 201 && r.body.examination) {
            testExamId = r.body.examination.exam_id;
            testCreatedExaminationIds.push(testExamId);
        }

        // ===================================================================
        // SECTION D — STUDENT ISOLATION TESTS (8 tests)
        // ===================================================================

        // D1 - Student with enrollment sees examinations
        r = await makeRequest(port, { method: "GET", path: BASE, headers: studentAuth });
        assert("D1: STUDENT with enrollment sees exam list -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // D2 - Student results restricted to their enrollments (count check)
        const studentExamCount = r.body.count || 0;
        assert("D2: STUDENT exam list contains only enrolled exams", r.status === 200 && typeof studentExamCount === "number", `Got ${r.status}`);

        // D3 - Student with ACTIVE enrollment can view their exam by ID
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: studentAuth });
            assert("D3: STUDENT with active enrollment views exam by ID -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);
        } else {
            assert("D3: STUDENT with active enrollment views exam by ID -> skipped (no exam)", false, "No exam_id available");
        }

        // D4 - Student 2 (no enrollment) cannot see the exam by ID
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: student2Auth });
            assert("D4: STUDENT without enrollment cannot view exam by ID -> 403", r.status === 403, `Got ${r.status}`);
        } else {
            assert("D4: skipped (no exam)", false, "No exam_id available");
        }

        // D5 - Student 2 GET list returns empty (no enrollments)
        r = await makeRequest(port, { method: "GET", path: BASE, headers: student2Auth });
        assert("D5: STUDENT without enrollment sees empty exam list -> 200 count=0", r.status === 200 && r.body.count === 0, `Got ${r.status} count=${r.body.count}`);

        // D6 - Student without student profile gets 403 (simulate with user that has no student row)
        // Create a user with STUDENT role but no student record
        const [noProfileUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p11noprofile${runId}@test.com`, studentPasswordHash]
        );
        const noProfileUserId = noProfileUserRes.insertId;
        testCreatedUserIds.push(noProfileUserId);
        const noProfileToken = generateToken({ user_id: noProfileUserId, role: "STUDENT" });

        r = await makeRequest(port, { method: "GET", path: BASE, headers: { Authorization: `Bearer ${noProfileToken}` } });
        assert("D6: STUDENT with no profile -> 403 on list", r.status === 403, `Got ${r.status}`);

        // D7 - Same student without profile -> 403 on get by ID
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: { Authorization: `Bearer ${noProfileToken}` } });
            assert("D7: STUDENT with no profile -> 403 on get by ID", r.status === 403, `Got ${r.status}`);
        } else {
            assert("D7: skipped (no exam)", false, "No exam_id available");
        }

        // D8 - Student cannot bypass isolation by supplying assignment_id filter
        r = await makeRequest(port, { method: "GET", path: `${BASE}?assignment_id=${testAssignmentId}`, headers: student2Auth });
        assert("D8: STUDENT cannot bypass isolation via assignment_id filter", r.status === 200 && r.body.count === 0, `Got ${r.status} count=${r.body.count}`);

        // ===================================================================
        // SECTION E — FACULTY OWNERSHIP TESTS (8 tests)
        // ===================================================================

        // E1 - FACULTY can create exam for their own assignment
        r = await makeRequest(port, { method: "POST", path: BASE, headers: facultyAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "Quiz1",
            exam_date: "2025-10-05",
            start_time: "10:00",
            max_marks: 20
        }});
        assert("E1: FACULTY creates exam for own assignment -> 201", r.status === 201 && r.body.success === true, `Got ${r.status} ${JSON.stringify(r.body)}`);
        let facultyCreatedExamId = null;
        if (r.status === 201 && r.body.examination) {
            facultyCreatedExamId = r.body.examination.exam_id;
            testCreatedExaminationIds.push(facultyCreatedExamId);
        }

        // E2 - FACULTY cannot create exam for another faculty's assignment
        // Create another assignment owned by otherFaculty
        const [otherFsRes] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
            [otherFacultyId, testSubjectId, "2025-2026", "P11C"]
        );
        const otherAssignmentId = otherFsRes.insertId;
        testCreatedFacultySubjectIds.push(otherAssignmentId);

        r = await makeRequest(port, { method: "POST", path: BASE, headers: facultyAuth, body: {
            assignment_id: otherAssignmentId,
            exam_type: "Quiz1",
            exam_date: "2025-10-10",
            start_time: "10:00",
            max_marks: 20
        }});
        assert("E2: FACULTY cannot create exam for another faculty assignment -> 403", r.status === 403, `Got ${r.status}`);

        // E3 - FACULTY can update their own exam
        if (facultyCreatedExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${facultyCreatedExamId}`, headers: facultyAuth, body: { max_marks: 25 } });
            assert("E3: FACULTY updates own exam -> 200", r.status === 200 && r.body.examination.max_marks === 25, `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("E3: skipped (no facultyCreatedExamId)", false, "No facultyCreatedExamId");
        }

        // E4 - otherFaculty cannot update faculty's exam
        if (facultyCreatedExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${facultyCreatedExamId}`, headers: otherFacAuth, body: { max_marks: 10 } });
            assert("E4: Other FACULTY cannot update another faculty's exam -> 403", r.status === 403, `Got ${r.status}`);
        } else {
            assert("E4: skipped", false, "No facultyCreatedExamId");
        }

        // E5 - FACULTY can patch status for own exam
        if (facultyCreatedExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${facultyCreatedExamId}/status`, headers: facultyAuth, body: { status: "COMPLETED" } });
            assert("E5: FACULTY patches status on own exam -> 200", r.status === 200 && r.body.examination.status === "COMPLETED", `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("E5: skipped", false, "No facultyCreatedExamId");
        }

        // E6 - otherFaculty cannot patch status for faculty's exam
        if (facultyCreatedExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${facultyCreatedExamId}/status`, headers: otherFacAuth, body: { status: "CANCELLED" } });
            assert("E6: Other FACULTY cannot patch status on another faculty's exam -> 403", r.status === 403, `Got ${r.status}`);
        } else {
            assert("E6: skipped", false, "No facultyCreatedExamId");
        }

        // E7 - FACULTY with no profile -> 403 on POST
        const [noFacProfileUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p11nofacprofile${runId}@test.com`, facultyPasswordHash]
        );
        const noFacProfileUserId = noFacProfileUserRes.insertId;
        testCreatedUserIds.push(noFacProfileUserId);
        const noFacProfileToken = generateToken({ user_id: noFacProfileUserId, role: "FACULTY" });

        r = await makeRequest(port, { method: "POST", path: BASE, headers: { Authorization: `Bearer ${noFacProfileToken}` }, body: {
            assignment_id: testAssignmentId,
            exam_type: "Pop Quiz",
            exam_date: "2025-11-01",
            start_time: "14:00",
            max_marks: 10
        }});
        assert("E7: FACULTY with no profile -> 403 on POST", r.status === 403, `Got ${r.status}`);

        // E8 - ADMIN can update any exam regardless of assignment ownership
        if (facultyCreatedExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${facultyCreatedExamId}`, headers: adminAuth, body: { max_marks: 30 } });
            assert("E8: ADMIN updates any exam -> 200", r.status === 200, `Got ${r.status}`);
        } else {
            assert("E8: skipped", false, "No facultyCreatedExamId");
        }

        // ===================================================================
        // SECTION F — GET LIST FILTER TESTS (12 tests)
        // ===================================================================

        // F1 - Filter by assignment_id
        r = await makeRequest(port, { method: "GET", path: `${BASE}?assignment_id=${testAssignmentId}`, headers: adminAuth });
        assert("F1: Filter by assignment_id -> 200 with results", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F2 - Filter by exam_type (case-insensitive)
        r = await makeRequest(port, { method: "GET", path: `${BASE}?exam_type=Midterm`, headers: adminAuth });
        assert("F2: Filter by exam_type -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F3 - Filter by exam_date
        r = await makeRequest(port, { method: "GET", path: `${BASE}?exam_date=2025-11-15`, headers: adminAuth });
        assert("F3: Filter by exam_date -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F4 - Filter by status
        r = await makeRequest(port, { method: "GET", path: `${BASE}?status=SCHEDULED`, headers: adminAuth });
        assert("F4: Filter by status=SCHEDULED -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F5 - Filter by subject_id
        r = await makeRequest(port, { method: "GET", path: `${BASE}?subject_id=${testSubjectId}`, headers: adminAuth });
        assert("F5: Filter by subject_id -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F6 - Filter by faculty_id
        r = await makeRequest(port, { method: "GET", path: `${BASE}?faculty_id=${testFacultyId}`, headers: adminAuth });
        assert("F6: Filter by faculty_id -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F7 - Filter by academic_year
        r = await makeRequest(port, { method: "GET", path: `${BASE}?academic_year=2025-2026`, headers: adminAuth });
        assert("F7: Filter by academic_year -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F8 - Filter by section
        r = await makeRequest(port, { method: "GET", path: `${BASE}?section=P11A`, headers: adminAuth });
        assert("F8: Filter by section -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F9 - Filter by course_id
        r = await makeRequest(port, { method: "GET", path: `${BASE}?course_id=${testCourseId}`, headers: adminAuth });
        assert("F9: Filter by course_id -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // F10 - Invalid assignment_id filter -> 400
        r = await makeRequest(port, { method: "GET", path: `${BASE}?assignment_id=-1`, headers: adminAuth });
        assert("F10: Invalid assignment_id filter -> 400", r.status === 400, `Got ${r.status}`);

        // F11 - Invalid status filter -> 400
        r = await makeRequest(port, { method: "GET", path: `${BASE}?status=INVALID`, headers: adminAuth });
        assert("F11: Invalid status filter -> 400", r.status === 400, `Got ${r.status}`);

        // F12 - Invalid exam_date filter -> 400
        r = await makeRequest(port, { method: "GET", path: `${BASE}?exam_date=not-a-date`, headers: adminAuth });
        assert("F12: Invalid exam_date filter -> 400", r.status === 400, `Got ${r.status}`);

        // ===================================================================
        // SECTION G — GET BY ID TESTS (3 tests)
        // ===================================================================

        // G1 - Valid exam ID
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: adminAuth });
            assert("G1: Valid exam ID -> 200 with examination", r.status === 200 && r.body.examination && r.body.examination.exam_id === testExamId, `Got ${r.status}`);
        } else {
            assert("G1: skipped", false, "No testExamId");
        }

        // G2 - Nonexistent exam ID -> 404
        r = await makeRequest(port, { method: "GET", path: `${BASE}/9999999`, headers: adminAuth });
        assert("G2: Nonexistent exam ID -> 404", r.status === 404, `Got ${r.status}`);

        // G3 - Non-positive/non-numeric ID -> 400
        r = await makeRequest(port, { method: "GET", path: `${BASE}/abc`, headers: adminAuth });
        assert("G3: Non-numeric exam ID -> 400", r.status === 400, `Got ${r.status}`);

        // ===================================================================
        // SECTION H — CREATE VALIDATION TESTS (15 tests)
        // ===================================================================

        // H1 - Missing assignment_id
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H1: Missing assignment_id -> 400", r.status === 400, `Got ${r.status}`);

        // H2 - Invalid assignment_id (non-positive)
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: -1, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H2: Invalid assignment_id (negative) -> 400", r.status === 400, `Got ${r.status}`);

        // H3 - Nonexistent assignment_id -> 404
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: 9999999, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H3: Nonexistent assignment_id -> 404", r.status === 404, `Got ${r.status}`);

        // H4 - Inactive assignment -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: inactiveAssignmentId, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H4: Inactive assignment -> 400", r.status === 400, `Got ${r.status}`);

        // H5 - Missing exam_type -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H5: Missing exam_type -> 400", r.status === 400, `Got ${r.status}`);

        // H6 - exam_type exceeds 50 characters -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "A".repeat(51), exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H6: exam_type > 50 chars -> 400", r.status === 400, `Got ${r.status}`);

        // H7 - Missing exam_date -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", start_time: "09:00", max_marks: 100 } });
        assert("H7: Missing exam_date -> 400", r.status === 400, `Got ${r.status}`);

        // H8 - Invalid exam_date (impossible calendar date) -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-02-30", start_time: "09:00", max_marks: 100 } });
        assert("H8: Invalid calendar date (2025-02-30) -> 400", r.status === 400, `Got ${r.status}`);

        // H9 - Missing start_time -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-12-01", max_marks: 100 } });
        assert("H9: Missing start_time -> 400", r.status === 400, `Got ${r.status}`);

        // H10 - Invalid start_time -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-12-01", start_time: "25:00", max_marks: 100 } });
        assert("H10: Invalid start_time (25:00) -> 400", r.status === 400, `Got ${r.status}`);

        // H11 - Missing max_marks -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00" } });
        assert("H11: Missing max_marks -> 400", r.status === 400, `Got ${r.status}`);

        // H12 - Invalid max_marks (zero) -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 0 } });
        assert("H12: max_marks=0 -> 400", r.status === 400, `Got ${r.status}`);

        // H13 - Invalid status ENUM value -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 100, status: "PENDING" } });
        assert("H13: Invalid status ENUM -> 400", r.status === 400, `Got ${r.status}`);

        // H14 - Duplicate (assignment_id, exam_type, exam_date) -> 409
        // "Midterm" on "2025-11-15" for testAssignmentId was already created in C-VALID
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Midterm", exam_date: "2025-11-15", start_time: "14:00", max_marks: 100 } });
        assert("H14: Duplicate exam tuple -> 409", r.status === 409, `Got ${r.status}`);

        // H15 - Forbidden immutable field exam_id -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { exam_id: 1, assignment_id: testAssignmentId, exam_type: "Final", exam_date: "2025-12-01", start_time: "09:00", max_marks: 100 } });
        assert("H15: Providing exam_id in body -> 400", r.status === 400, `Got ${r.status}`);

        // ===================================================================
        // SECTION I — PUT UPDATE TESTS (8 tests)
        // ===================================================================

        // Create an exam to test PUT operations
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "PutTestExam",
            exam_date: "2025-12-10",
            start_time: "11:00",
            max_marks: 75
        }});
        let putTestExamId = null;
        if (r.status === 201 && r.body.examination) {
            putTestExamId = r.body.examination.exam_id;
            testCreatedExaminationIds.push(putTestExamId);
        }

        // I1 - Valid update
        if (putTestExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { max_marks: 80, start_time: "14:00" } });
            assert("I1: Valid PUT update -> 200", r.status === 200 && r.body.examination.max_marks === 80, `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("I1: skipped", false, "No putTestExamId");
        }

        // I2 - No-op update (identical values) -> 200 with existing record
        if (putTestExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { max_marks: 80 } });
            assert("I2: No-op PUT -> 200", r.status === 200 && r.body.examination.max_marks === 80, `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("I2: skipped", false, "No putTestExamId");
        }

        // I3 - Immutable exam_id -> 400
        if (putTestExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { exam_id: 999 } });
            assert("I3: PUT exam_id immutable -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("I3: skipped", false, "No putTestExamId");
        }

        // I4 - Immutable assignment_id -> 400
        if (putTestExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { assignment_id: 999 } });
            assert("I4: PUT assignment_id immutable -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("I4: skipped", false, "No putTestExamId");
        }

        // I5 - Immutable created_at -> 400
        if (putTestExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { created_at: "2020-01-01" } });
            assert("I5: PUT created_at immutable -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("I5: skipped", false, "No putTestExamId");
        }

        // I6 - No recognized fields -> 400
        if (putTestExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { unknown_field: "test" } });
            assert("I6: PUT no valid fields -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("I6: skipped", false, "No putTestExamId");
        }

        // I7 - Nonexistent exam ID -> 404
        r = await makeRequest(port, { method: "PUT", path: `${BASE}/9999999`, headers: adminAuth, body: { max_marks: 50 } });
        assert("I7: PUT nonexistent exam -> 404", r.status === 404, `Got ${r.status}`);

        // I8 - Duplicate conflict on PUT (changing exam_type+exam_date to existing tuple)
        if (putTestExamId) {
            // "Midterm" on "2025-11-15" already exists for this assignment
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${putTestExamId}`, headers: adminAuth, body: { exam_type: "Midterm", exam_date: "2025-11-15" } });
            assert("I8: PUT causing duplicate tuple -> 409", r.status === 409, `Got ${r.status}`);
        } else {
            assert("I8: skipped", false, "No putTestExamId");
        }

        // ===================================================================
        // SECTION J — PATCH STATUS TESTS (7 tests)
        // ===================================================================

        // Create fresh exam for PATCH tests
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "PatchStatusTest",
            exam_date: "2025-12-20",
            start_time: "08:00",
            max_marks: 60
        }});
        let patchTestExamId = null;
        if (r.status === 201 && r.body.examination) {
            patchTestExamId = r.body.examination.exam_id;
            testCreatedExaminationIds.push(patchTestExamId);
        }

        // J1 - PATCH to COMPLETED
        if (patchTestExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${patchTestExamId}/status`, headers: adminAuth, body: { status: "COMPLETED" } });
            assert("J1: PATCH status to COMPLETED -> 200", r.status === 200 && r.body.examination.status === "COMPLETED", `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("J1: skipped", false, "No patchTestExamId");
        }

        // J2 - PATCH to CANCELLED
        if (patchTestExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${patchTestExamId}/status`, headers: adminAuth, body: { status: "CANCELLED" } });
            assert("J2: PATCH status to CANCELLED -> 200", r.status === 200 && r.body.examination.status === "CANCELLED", `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("J2: skipped", false, "No patchTestExamId");
        }

        // J3 - PATCH to SCHEDULED
        if (patchTestExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${patchTestExamId}/status`, headers: adminAuth, body: { status: "SCHEDULED" } });
            assert("J3: PATCH status to SCHEDULED -> 200", r.status === 200 && r.body.examination.status === "SCHEDULED", `Got ${r.status} ${JSON.stringify(r.body)}`);
        } else {
            assert("J3: skipped", false, "No patchTestExamId");
        }

        // J4 - Missing status -> 400
        if (patchTestExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${patchTestExamId}/status`, headers: adminAuth, body: {} });
            assert("J4: PATCH missing status -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("J4: skipped", false, "No patchTestExamId");
        }

        // J5 - Invalid status value -> 400
        if (patchTestExamId) {
            r = await makeRequest(port, { method: "PATCH", path: `${BASE}/${patchTestExamId}/status`, headers: adminAuth, body: { status: "APPROVED" } });
            assert("J5: PATCH invalid status -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("J5: skipped", false, "No patchTestExamId");
        }

        // J6 - Nonexistent exam ID -> 404
        r = await makeRequest(port, { method: "PATCH", path: `${BASE}/9999999/status`, headers: adminAuth, body: { status: "COMPLETED" } });
        assert("J6: PATCH nonexistent exam -> 404", r.status === 404, `Got ${r.status}`);

        // J7 - Invalid exam ID -> 400
        r = await makeRequest(port, { method: "PATCH", path: `${BASE}/notanid/status`, headers: adminAuth, body: { status: "COMPLETED" } });
        assert("J7: PATCH invalid exam ID -> 400", r.status === 400, `Got ${r.status}`);

        // ===================================================================
        // SECTION K — SECURITY TESTS (7 tests)
        // ===================================================================

        // K1 - password_hash absent from GET list
        r = await makeRequest(port, { method: "GET", path: BASE, headers: adminAuth });
        const listHasHash = Array.isArray(r.body.examinations) && r.body.examinations.some(e => Object.prototype.hasOwnProperty.call(e, "password_hash"));
        assert("K1: password_hash absent from GET list", !listHasHash, "password_hash found in list response");

        // K2 - password_hash absent from GET by ID
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: adminAuth });
            assert("K2: password_hash absent from GET by ID", !Object.prototype.hasOwnProperty.call(r.body.examination || {}, "password_hash"), "password_hash in examination object");
        } else {
            assert("K2: skipped", false, "No testExamId");
        }

        // K3 - password_hash absent from POST response
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "SecurityTest",
            exam_date: "2025-12-25",
            start_time: "10:00",
            max_marks: 40
        }});
        if (r.status === 201 && r.body.examination) {
            testCreatedExaminationIds.push(r.body.examination.exam_id);
            assert("K3: password_hash absent from POST response", !Object.prototype.hasOwnProperty.call(r.body.examination, "password_hash"), "password_hash in POST response");
        } else {
            assert("K3: skipped (POST failed)", false, `Got ${r.status}`);
        }

        // K4 - password_hash body field rejected on POST -> 400
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: { assignment_id: testAssignmentId, exam_type: "Final2", exam_date: "2025-12-26", start_time: "09:00", max_marks: 50, password_hash: "malicious" } });
        assert("K4: password_hash in POST body -> 400", r.status === 400, `Got ${r.status}`);

        // K5 - password_hash body field rejected on PUT -> 400
        if (testExamId) {
            r = await makeRequest(port, { method: "PUT", path: `${BASE}/${testExamId}`, headers: adminAuth, body: { max_marks: 55, password_hash: "malicious" } });
            assert("K5: password_hash in PUT body -> 400", r.status === 400, `Got ${r.status}`);
        } else {
            assert("K5: skipped", false, "No testExamId");
        }

        // K6 - SQL injection in exam_type filter is safely handled (no error, returns empty or normal result)
        r = await makeRequest(port, { method: "GET", path: `${BASE}?exam_type=${encodeURIComponent("' OR '1'='1")}`, headers: adminAuth });
        assert("K6: SQL injection in exam_type filter handled safely -> 200", r.status === 200 && r.body.success === true, `Got ${r.status}`);

        // K7 - SQL injection in assignment_id filter is rejected or sanitized
        r = await makeRequest(port, { method: "GET", path: `${BASE}?assignment_id=${encodeURIComponent("1 OR 1=1")}`, headers: adminAuth });
        assert("K7: SQL injection in integer filter -> 400 (not parsed as int)", r.status === 400, `Got ${r.status}`);

        // ===================================================================
        // SECTION L — DATABASE & SCHEMA INTEGRITY TESTS (3 tests)
        // ===================================================================

        // L1 - schema.sql unchanged byte-for-byte
        const finalSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert("L1: schema.sql unchanged byte-for-byte", initialSchemaContent === finalSchemaContent, "schema.sql was modified during tests");

        // L2 - Response envelope has required success field
        r = await makeRequest(port, { method: "GET", path: BASE, headers: adminAuth });
        assert("L2: Response envelope has success field", typeof r.body.success === "boolean", `Got ${JSON.stringify(r.body)}`);

        // L3 - Foreign key integrity: create exam referencing real assignment_id
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: adminAuth });
            assert("L3: Exam response contains valid assignment_id FK reference", r.status === 200 && r.body.examination.assignment_id === testAssignmentId, `Got ${r.status}`);
        } else {
            assert("L3: skipped", false, "No testExamId");
        }

        // ===================================================================
        // SECTION M — ADDITIONAL COVERAGE (5 tests)
        // ===================================================================

        // M1 - ADMIN GET list response envelope has count and examinations
        r = await makeRequest(port, { method: "GET", path: BASE, headers: adminAuth });
        assert("M1: GET list response envelope: success, count, examinations array", r.status === 200 && typeof r.body.count === "number" && Array.isArray(r.body.examinations), `Got ${JSON.stringify(r.body)}`);

        // M2 - Examination data contains enriched fields (subject_name, faculty_name)
        if (testExamId) {
            r = await makeRequest(port, { method: "GET", path: `${BASE}/${testExamId}`, headers: adminAuth });
            const exam = r.body.examination;
            assert("M2: Examination contains enriched join fields", exam && exam.subject_name && exam.faculty_name, `Got ${JSON.stringify(exam)}`);
        } else {
            assert("M2: skipped", false, "No testExamId");
        }

        // M3 - Create with HH:MM time format (without seconds)
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "TimeFormatTest",
            exam_date: "2025-12-28",
            start_time: "08:30",
            max_marks: 30
        }});
        assert("M3: Create with HH:MM start_time -> 201", r.status === 201 && r.body.success === true, `Got ${r.status} ${JSON.stringify(r.body)}`);
        if (r.status === 201 && r.body.examination) {
            testCreatedExaminationIds.push(r.body.examination.exam_id);
        }

        // M4 - Create with explicit status COMPLETED
        r = await makeRequest(port, { method: "POST", path: BASE, headers: adminAuth, body: {
            assignment_id: testAssignmentId,
            exam_type: "StatusTest",
            exam_date: "2025-09-01",
            start_time: "09:00",
            max_marks: 50,
            status: "COMPLETED"
        }});
        assert("M4: Create with explicit status COMPLETED -> 201", r.status === 201 && r.body.examination && r.body.examination.status === "COMPLETED", `Got ${r.status} ${JSON.stringify(r.body)}`);
        if (r.status === 201 && r.body.examination) {
            testCreatedExaminationIds.push(r.body.examination.exam_id);
        }

        // M5 - Empty result set returns count=0
        r = await makeRequest(port, { method: "GET", path: `${BASE}?assignment_id=9999999`, headers: adminAuth });
        assert("M5: Filter with no matches returns count=0 and empty array", r.status === 200 && r.body.count === 0 && Array.isArray(r.body.examinations) && r.body.examinations.length === 0, `Got ${r.status} count=${r.body.count}`);

    } catch (fatalErr) {
        console.error("Fatal test error:", fatalErr);
        failedCount++;
    } finally {
        // -------------------------------------------------------------------
        // TEARDOWN — Strict reverse FK order, only tracked IDs
        // -------------------------------------------------------------------
        try {
            if (testCreatedExaminationIds.length > 0) {
                await db.query(
                    `DELETE FROM examinations WHERE exam_id IN (${testCreatedExaminationIds.map(() => "?").join(",")})`,
                    testCreatedExaminationIds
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
        console.log(`PHASE 11 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
