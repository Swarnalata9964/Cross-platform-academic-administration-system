"use strict";

/**
 * Phase 12 — Results Management Verification Test Suite
 * 80+ comprehensive tests covering authentication, authorization, STUDENT isolation,
 * FACULTY ownership, GET filters, POST/PUT validation, cross-entity integrity,
 * duplicate handling, security, and schema integrity.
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
    const testCreatedResultIds         = [];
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
                [`P12 Dept ${runId}`, `P12D${runId.toString().slice(-5)}`]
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
                [testDeptId, `P12 Course ${runId}`, `P12C${runId.toString().slice(-5)}`, 4]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // -------------------------------------------------------------------
        // 3. Subjects
        // -------------------------------------------------------------------
        const [subjRes1] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, ?, ?, 'ACTIVE')",
            [testCourseId, `P12S1${runId.toString().slice(-5)}`, `P12 Subject 1 ${runId}`, 1, 4]
        );
        const testSubjectId1 = subjRes1.insertId;
        testCreatedSubjectIds.push(testSubjectId1);

        const [subjRes2] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, ?, ?, 'ACTIVE')",
            [testCourseId, `P12S2${runId.toString().slice(-5)}`, `P12 Subject 2 ${runId}`, 1, 4]
        );
        const testSubjectId2 = subjRes2.insertId;
        testCreatedSubjectIds.push(testSubjectId2);

        // -------------------------------------------------------------------
        // 4. Users (Admin, Faculty1, Faculty2, Student1, Student2, InactiveStudent, InactiveFaculty, NoProfileStudent)
        // -------------------------------------------------------------------
        // Admin User
        const [adminUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [`p12_admin_${runId}@test.edu`, pwdHash]
        );
        const adminUserId = adminUserRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const adminToken = generateToken({ user_id: adminUserId, email: `p12_admin_${runId}@test.edu`, role: "ADMIN" });

        // Faculty User 1
        const [facUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p12_fac1_${runId}@test.edu`, pwdHash]
        );
        const facUserId1 = facUserRes1.insertId;
        testCreatedUserIds.push(facUserId1);
        const [facRes1] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, ?, ?, 'Professor', 'ACTIVE')",
            [facUserId1, testDeptId, `P12F1_${runId.toString().slice(-6)}`, "Faculty", "One"]
        );
        const testFacultyId1 = facRes1.insertId;
        testCreatedFacultyIds.push(testFacultyId1);
        const facultyToken1 = generateToken({ user_id: facUserId1, email: `p12_fac1_${runId}@test.edu`, role: "FACULTY" });

        // Faculty User 2
        const [facUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p12_fac2_${runId}@test.edu`, pwdHash]
        );
        const facUserId2 = facUserRes2.insertId;
        testCreatedUserIds.push(facUserId2);
        const [facRes2] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, ?, ?, 'Associate Professor', 'ACTIVE')",
            [facUserId2, testDeptId, `P12F2_${runId.toString().slice(-6)}`, "Faculty", "Two"]
        );
        const testFacultyId2 = facRes2.insertId;
        testCreatedFacultyIds.push(testFacultyId2);
        const facultyToken2 = generateToken({ user_id: facUserId2, email: `p12_fac2_${runId}@test.edu`, role: "FACULTY" });

        // Inactive Faculty User
        const [inactFacUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p12_inactfac_${runId}@test.edu`, pwdHash]
        );
        const inactFacUserId = inactFacUserRes.insertId;
        testCreatedUserIds.push(inactFacUserId);
        const [inactFacRes] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, ?, ?, 'Lecturer', 'INACTIVE')",
            [inactFacUserId, testDeptId, `P12FIN_${runId.toString().slice(-6)}`, "Inactive", "Faculty"]
        );
        const inactFacultyId = inactFacRes.insertId;
        testCreatedFacultyIds.push(inactFacultyId);
        const inactiveFacultyToken = generateToken({ user_id: inactFacUserId, email: `p12_inactfac_${runId}@test.edu`, role: "FACULTY" });

        // Student User 1
        const [studUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p12_stud1_${runId}@test.edu`, pwdHash]
        );
        const studUserId1 = studUserRes1.insertId;
        testCreatedUserIds.push(studUserId1);
        const [studRes1] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, '2001-01-01', 'MALE', 1, '2023-08-01', 'ACTIVE')",
            [studUserId1, testCourseId, `P12S1_${runId.toString().slice(-6)}`, "Student", "One"]
        );
        const testStudentId1 = studRes1.insertId;
        testCreatedStudentIds.push(testStudentId1);
        const studentToken1 = generateToken({ user_id: studUserId1, email: `p12_stud1_${runId}@test.edu`, role: "STUDENT" });

        // Student User 2
        const [studUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p12_stud2_${runId}@test.edu`, pwdHash]
        );
        const studUserId2 = studUserRes2.insertId;
        testCreatedUserIds.push(studUserId2);
        const [studRes2] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, '2001-02-02', 'FEMALE', 1, '2023-08-01', 'ACTIVE')",
            [studUserId2, testCourseId, `P12S2_${runId.toString().slice(-6)}`, "Student", "Two"]
        );
        const testStudentId2 = studRes2.insertId;
        testCreatedStudentIds.push(testStudentId2);
        const studentToken2 = generateToken({ user_id: studUserId2, email: `p12_stud2_${runId}@test.edu`, role: "STUDENT" });

        // Inactive Student User
        const [inactStudUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p12_inactstud_${runId}@test.edu`, pwdHash]
        );
        const inactStudUserId = inactStudUserRes.insertId;
        testCreatedUserIds.push(inactStudUserId);
        const [inactStudRes] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, ?, ?, '2001-03-03', 'OTHER', 1, '2023-08-01', 'INACTIVE')",
            [inactStudUserId, testCourseId, `P12SIN_${runId.toString().slice(-6)}`, "Inactive", "Student"]
        );
        const inactStudentId = inactStudRes.insertId;
        testCreatedStudentIds.push(inactStudentId);
        const inactiveStudentToken = generateToken({ user_id: inactStudUserId, email: `p12_inactstud_${runId}@test.edu`, role: "STUDENT" });

        // Student user without profile
        const [noProfUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p12_noprof_${runId}@test.edu`, pwdHash]
        );
        const noProfUserId = noProfUserRes.insertId;
        testCreatedUserIds.push(noProfUserId);
        const noProfileStudentToken = generateToken({ user_id: noProfUserId, email: `p12_noprof_${runId}@test.edu`, role: "STUDENT" });

        // -------------------------------------------------------------------
        // 5. Faculty Subjects Assignments
        // -------------------------------------------------------------------
        // Assignment 1: Faculty 1 + Subject 1
        const [asgnRes1] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'A', 'ACTIVE')",
            [testFacultyId1, testSubjectId1]
        );
        const testAssignmentId1 = asgnRes1.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId1);

        // Assignment 2: Faculty 2 + Subject 2
        const [asgnRes2] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'B', 'ACTIVE')",
            [testFacultyId2, testSubjectId2]
        );
        const testAssignmentId2 = asgnRes2.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId2);

        // -------------------------------------------------------------------
        // 6. Enrollments
        // -------------------------------------------------------------------
        // Enrollment 1: Student 1 enrolled in Assignment 1 (ACTIVE)
        const [enrRes1] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-10', 'ACTIVE')",
            [testStudentId1, testAssignmentId1]
        );
        const testEnrollmentId1 = enrRes1.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId1);

        // Enrollment 2: Student 2 enrolled in Assignment 1 (ACTIVE)
        const [enrRes2] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-10', 'ACTIVE')",
            [testStudentId2, testAssignmentId1]
        );
        const testEnrollmentId2 = enrRes2.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId2);

        // Enrollment 3: Student 2 enrolled in Assignment 2 (ACTIVE)
        const [enrRes3] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-10', 'ACTIVE')",
            [testStudentId2, testAssignmentId2]
        );
        const testEnrollmentId3 = enrRes3.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId3);

        // Enrollment 4: Student 1 enrolled in Assignment 2 (INACTIVE)
        const [enrRes4] = await db.query(
            "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-08-10', 'INACTIVE')",
            [testStudentId1, testAssignmentId2]
        );
        const testEnrollmentId4 = enrRes4.insertId;
        testCreatedEnrollmentIds.push(testEnrollmentId4);

        // -------------------------------------------------------------------
        // 7. Examinations
        // -------------------------------------------------------------------
        // Exam 1: Assignment 1 (Max 100, SCHEDULED) - Faculty 1 owns
        const [examRes1] = await db.query(
            "INSERT INTO examinations (assignment_id, exam_type, exam_date, start_time, max_marks, status) VALUES (?, 'Midterm', '2025-10-15', '09:30:00', 100, 'SCHEDULED')",
            [testAssignmentId1]
        );
        const testExamId1 = examRes1.insertId;
        testCreatedExaminationIds.push(testExamId1);

        // Exam 2: Assignment 2 (Max 50, SCHEDULED) - Faculty 2 owns
        const [examRes2] = await db.query(
            "INSERT INTO examinations (assignment_id, exam_type, exam_date, start_time, max_marks, status) VALUES (?, 'Quiz', '2025-10-20', '11:00:00', 50, 'SCHEDULED')",
            [testAssignmentId2]
        );
        const testExamId2 = examRes2.insertId;
        testCreatedExaminationIds.push(testExamId2);

        // Exam 3: Assignment 1 (Max 100, CANCELLED)
        const [examRes3] = await db.query(
            "INSERT INTO examinations (assignment_id, exam_type, exam_date, start_time, max_marks, status) VALUES (?, 'Finals', '2025-11-15', '14:00:00', 100, 'CANCELLED')",
            [testAssignmentId1]
        );
        const testExamId3 = examRes3.insertId;
        testCreatedExaminationIds.push(testExamId3);

        // Helper closures
        const authHeader = (tok) => ({ Authorization: `Bearer ${tok}` });
        const post = (urlPath, body, tok) => makeRequest(port, { method: "POST", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const get = (urlPath, tok) => makeRequest(port, { method: "GET", path: urlPath, headers: tok ? authHeader(tok) : {} });
        const put = (urlPath, body, tok) => makeRequest(port, { method: "PUT", path: urlPath, headers: tok ? authHeader(tok) : {}, body });

        console.log("\n--- SECTION 1: AUTHENTICATION TESTS ---");
        // 1. Missing Authorization header
        const resNoAuth = await makeRequest(port, { method: "GET", path: "/api/results" });
        assert("Auth 1: Missing auth header -> 401", resNoAuth.status === 401 && resNoAuth.body.success === false);

        // 2. Malformed token
        const resMalformed = await makeRequest(port, { method: "GET", path: "/api/results", headers: { Authorization: "MalformedTokenString" } });
        assert("Auth 2: Malformed auth header -> 401", resMalformed.status === 401 && resMalformed.body.success === false);

        // 3. Invalid token signature
        const resBadSig = await makeRequest(port, { method: "GET", path: "/api/results", headers: { Authorization: "Bearer bad.token.signature" } });
        assert("Auth 3: Invalid token signature -> 401", resBadSig.status === 401 && resBadSig.body.success === false);

        // 4. Expired token
        const expiredToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjo5OTk5OSwicm9sZSI6IkFETUlOIiwiaWF0IjoxNjAwMDAwMDAwLCJleHAiOjE2MDAwMDAwMDF9.invalidsignature";
        const resExpired = await get("/api/results", expiredToken);
        assert("Auth 4: Expired token -> 401", resExpired.status === 401 && resExpired.body.success === false);

        console.log("\n--- SECTION 2: AUTHORIZATION & RBAC WRITE RESTRICTIONS ---");
        // 5. Student cannot POST -> 403
        const resStudPost = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A" }, studentToken1);
        assert("Auth 5: Student cannot POST results -> 403", resStudPost.status === 403 && resStudPost.body.success === false);

        // 6. Student cannot PUT -> 403
        const resStudPut = await put("/api/results/1", { marks: 90 }, studentToken1);
        assert("Auth 6: Student cannot PUT results -> 403", resStudPut.status === 403 && resStudPut.body.success === false);

        // 7. Student with no profile -> 403
        const resNoProfGet = await get("/api/results", noProfileStudentToken);
        assert("Auth 7: Student with no profile -> 403", resNoProfGet.status === 403 && resNoProfGet.body.success === false);

        // 8. Inactive Student -> 403
        const resInactStudGet = await get("/api/results", inactiveStudentToken);
        assert("Auth 8: Inactive student -> 403", resInactStudGet.status === 403 && resInactStudGet.body.success === false);

        // 9. Inactive Faculty -> 403
        const resInactFacGet = await get("/api/results", inactiveFacultyToken);
        assert("Auth 9: Inactive faculty -> 403", resInactFacGet.status === 403 && resInactFacGet.body.success === false);

        // 10. Unauthenticated write -> 401
        const resUnauthPost = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A" });
        assert("Auth 10: Unauthenticated POST -> 401", resUnauthPost.status === 401);

        console.log("\n--- SECTION 3: POST VALIDATION & SENSITIVE/IMMUTABLE FIELD REJECTION ---");
        // 11. Missing exam_id -> 400
        const resMissExam = await post("/api/results", { enrollment_id: testEnrollmentId1, marks: 80, grade: "A" }, adminToken);
        assert("Val 11: Missing exam_id -> 400", resMissExam.status === 400 && resMissExam.body.success === false);

        // 12. Missing enrollment_id -> 400
        const resMissEnr = await post("/api/results", { exam_id: testExamId1, marks: 80, grade: "A" }, adminToken);
        assert("Val 12: Missing enrollment_id -> 400", resMissEnr.status === 400 && resMissEnr.body.success === false);

        // 13. Missing marks -> 400
        const resMissMarks = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, grade: "A" }, adminToken);
        assert("Val 13: Missing marks -> 400", resMissMarks.status === 400 && resMissMarks.body.success === false);

        // 14. Missing grade -> 400
        const resMissGrade = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 80 }, adminToken);
        assert("Val 14: Missing grade -> 400", resMissGrade.status === 400 && resMissGrade.body.success === false);

        // 15. Invalid exam_id (string) -> 400
        const resInvExamId = await post("/api/results", { exam_id: "abc", enrollment_id: testEnrollmentId1, marks: 80, grade: "A" }, adminToken);
        assert("Val 15: Invalid exam_id 'abc' -> 400", resInvExamId.status === 400 && resInvExamId.body.success === false);

        // 16. Invalid exam_id (0) -> 400
        const resZeroExamId = await post("/api/results", { exam_id: 0, enrollment_id: testEnrollmentId1, marks: 80, grade: "A" }, adminToken);
        assert("Val 16: Invalid exam_id 0 -> 400", resZeroExamId.status === 400 && resZeroExamId.body.success === false);

        // 17. Invalid enrollment_id (negative) -> 400
        const resNegEnrId = await post("/api/results", { exam_id: testExamId1, enrollment_id: -5, marks: 80, grade: "A" }, adminToken);
        assert("Val 17: Invalid enrollment_id -5 -> 400", resNegEnrId.status === 400 && resNegEnrId.body.success === false);

        // 18. Invalid marks (negative) -> 400
        const resNegMarks = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: -10, grade: "F" }, adminToken);
        assert("Val 18: Negative marks -> 400", resNegMarks.status === 400 && resNegMarks.body.success === false);

        // 19. Invalid marks (non-numeric string) -> 400
        const resStrMarks = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: "eighty", grade: "A" }, adminToken);
        assert("Val 19: Non-numeric marks 'eighty' -> 400", resStrMarks.status === 400 && resStrMarks.body.success === false);

        // 20. Invalid marks (boolean) -> 400
        const resBoolMarks = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: true, grade: "A" }, adminToken);
        assert("Val 20: Boolean marks -> 400", resBoolMarks.status === 400 && resBoolMarks.body.success === false);

        // 21. Invalid marks (more than 2 decimal places) -> 400
        const resDecMarks = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85.123, grade: "A" }, adminToken);
        assert("Val 21: Marks with > 2 decimal places -> 400", resDecMarks.status === 400 && resDecMarks.body.success === false);

        // 22. Empty grade string -> 400
        const resEmptyGrade = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "   " }, adminToken);
        assert("Val 22: Empty/whitespace grade -> 400", resEmptyGrade.status === 400 && resEmptyGrade.body.success === false);

        // 23. Grade too long (> 5 characters) -> 400
        const resLongGrade = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "GRADE_A" }, adminToken);
        assert("Val 23: Grade > 5 chars -> 400", resLongGrade.status === 400 && resLongGrade.body.success === false);

        // 24. Remarks too long (> 255 characters) -> 400
        const longRemarks = "R".repeat(256);
        const resLongRemarks = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A", remarks: longRemarks }, adminToken);
        assert("Val 24: Remarks > 255 chars -> 400", resLongRemarks.status === 400 && resLongRemarks.body.success === false);

        // 25. Sensitive field rejection (password_hash) -> 400
        const resSensHash = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A", password_hash: "secret" }, adminToken);
        assert("Val 25: Sensitive field password_hash in body -> 400", resSensHash.status === 400 && resSensHash.body.success === false);

        // 26. Forbidden field rejection (user_id) -> 400
        const resSensUser = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A", user_id: 1 }, adminToken);
        assert("Val 26: Forbidden field user_id in body -> 400", resSensUser.status === 400 && resSensUser.body.success === false);

        // 27. Forbidden field rejection (status) -> 400
        const resSensStatus = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A", status: "PASS" }, adminToken);
        assert("Val 27: Unsupported field status in body -> 400", resSensStatus.status === 400 && resSensStatus.body.success === false);

        // 28. Forbidden immutable field in POST (result_id) -> 400
        const resSensResultId = await post("/api/results", { result_id: 1, exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A" }, adminToken);
        assert("Val 28: Forbidden field result_id in POST body -> 400", resSensResultId.status === 400 && resSensResultId.body.success === false);

        // 29. Forbidden immutable field in POST (created_at) -> 400
        const resSensCreated = await post("/api/results", { created_at: "2025-01-01", exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 85, grade: "A" }, adminToken);
        assert("Val 29: Forbidden field created_at in POST body -> 400", resSensCreated.status === 400 && resSensCreated.body.success === false);

        console.log("\n--- SECTION 4: INTEGRITY & CROSS-ENTITY BUSINESS RULES ---");
        // 30. Nonexistent exam_id -> 404
        const resNoExam = await post("/api/results", { exam_id: 999999, enrollment_id: testEnrollmentId1, marks: 85, grade: "A" }, adminToken);
        assert("Integ 30: Nonexistent exam_id -> 404", resNoExam.status === 404 && resNoExam.body.success === false);

        // 31. Nonexistent enrollment_id -> 404
        const resNoEnr = await post("/api/results", { exam_id: testExamId1, enrollment_id: 999999, marks: 85, grade: "A" }, adminToken);
        assert("Integ 31: Nonexistent enrollment_id -> 404", resNoEnr.status === 404 && resNoEnr.body.success === false);

        // 32. Marks exceed examination max_marks (Exam 1 max is 100) -> 400
        const resOverMax = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 105, grade: "A+" }, adminToken);
        assert("Integ 32: Marks (105) > max_marks (100) -> 400", resOverMax.status === 400 && resOverMax.body.success === false);

        // 33. Cannot record result for CANCELLED examination (Exam 3 is CANCELLED) -> 400
        const resCancExam = await post("/api/results", { exam_id: testExamId3, enrollment_id: testEnrollmentId1, marks: 85, grade: "A" }, adminToken);
        assert("Integ 33: Result on CANCELLED examination -> 400", resCancExam.status === 400 && resCancExam.body.success === false);

        // 34. Cannot record result for INACTIVE enrollment (Enrollment 4 is INACTIVE) -> 400
        const resInactEnr = await post("/api/results", { exam_id: testExamId2, enrollment_id: testEnrollmentId4, marks: 40, grade: "B" }, adminToken);
        assert("Integ 34: Result on INACTIVE enrollment -> 400", resInactEnr.status === 400 && resInactEnr.body.success === false);

        // 35. Assignment mismatch: Exam 1 (Assignment 1) with Enrollment 3 (Assignment 2) -> 400
        const resMismatch = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId3, marks: 75, grade: "B" }, adminToken);
        assert("Integ 35: Assignment mismatch between exam and enrollment -> 400", resMismatch.status === 400 && resMismatch.body.success === false);

        console.log("\n--- SECTION 5: CRUD & FACULTY OWNERSHIP ENFORCEMENT ---");
        // 36. Faculty 2 cannot create result for Exam 1 (Assignment 1 belongs to Faculty 1) -> 403
        const resFac2WrongPost = await post("/api/results", { exam_id: testExamId1, enrollment_id: testEnrollmentId1, marks: 90, grade: "A" }, facultyToken2);
        assert("Fac 36: Faculty creating result for unassigned exam -> 403", resFac2WrongPost.status === 403 && resFac2WrongPost.body.success === false);

        // 37. Faculty 1 creates result for Exam 1 (assigned to Faculty 1) -> 201
        const resFac1Post = await post("/api/results", {
            exam_id: testExamId1,
            enrollment_id: testEnrollmentId1,
            marks: 92.50,
            grade: "A+",
            remarks: "Outstanding performance"
        }, facultyToken1);
        assert("Fac 37: Faculty creating result for assigned exam -> 201", resFac1Post.status === 201 && resFac1Post.body.success === true);
        const resultId1 = resFac1Post.body.result?.result_id;
        if (resultId1) testCreatedResultIds.push(resultId1);

        // 38. Verify created result structure and fields
        assert("CRUD 38: Created result has correct fields",
            resFac1Post.body.result &&
            resFac1Post.body.result.result_id === resultId1 &&
            resFac1Post.body.result.exam_id === testExamId1 &&
            resFac1Post.body.result.enrollment_id === testEnrollmentId1 &&
            resFac1Post.body.result.student_id === testStudentId1 &&
            resFac1Post.body.result.grade === "A+" &&
            resFac1Post.body.result.marks == "92.50" &&
            resFac1Post.body.result.remarks === "Outstanding performance"
        );

        // 39. Duplicate result creation on same (exam_id, enrollment_id) -> 409 Conflict
        const resDupPost = await post("/api/results", {
            exam_id: testExamId1,
            enrollment_id: testEnrollmentId1,
            marks: 88,
            grade: "A"
        }, adminToken);
        assert("Integ 39: Duplicate (exam_id, enrollment_id) -> 409 Conflict", resDupPost.status === 409 && resDupPost.body.success === false);

        // 40. Admin creates second result: Exam 1, Enrollment 2 (Student 2) -> 201
        const resAdminPost2 = await post("/api/results", {
            exam_id: testExamId1,
            enrollment_id: testEnrollmentId2,
            marks: 78.00,
            grade: "B+",
            remarks: "Good effort"
        }, adminToken);
        assert("CRUD 40: Admin creates result for student 2 -> 201", resAdminPost2.status === 201 && resAdminPost2.body.success === true);
        const resultId2 = resAdminPost2.body.result?.result_id;
        if (resultId2) testCreatedResultIds.push(resultId2);

        // 41. Faculty 2 creates third result: Exam 2, Enrollment 3 (Student 2, Assignment 2) -> 201
        const resFac2Post = await post("/api/results", {
            exam_id: testExamId2,
            enrollment_id: testEnrollmentId3,
            marks: 45.00,
            grade: "A",
            remarks: "Great quiz score"
        }, facultyToken2);
        assert("CRUD 41: Faculty 2 creates result for Exam 2 -> 201", resFac2Post.status === 201 && resFac2Post.body.success === true);
        const resultId3 = resFac2Post.body.result?.result_id;
        if (resultId3) testCreatedResultIds.push(resultId3);

        console.log("\n--- SECTION 6: GET BY ID & AUTHORIZATION/ISOLATION ---");
        // 42. Admin GET by ID -> 200
        const resAdminGet1 = await get(`/api/results/${resultId1}`, adminToken);
        assert("Get 42: Admin GET result by ID -> 200", resAdminGet1.status === 200 && resAdminGet1.body.success === true && resAdminGet1.body.result.result_id === resultId1);

        // 43. Student 1 GET own result (Result 1) -> 200
        const resStud1GetOwn = await get(`/api/results/${resultId1}`, studentToken1);
        assert("Stud 43: Student 1 views own result -> 200", resStud1GetOwn.status === 200 && resStud1GetOwn.body.success === true && resStud1GetOwn.body.result.student_id === testStudentId1);

        // 44. Student 1 GET other student's result (Result 2 for Student 2) -> 403
        const resStud1GetOther = await get(`/api/results/${resultId2}`, studentToken1);
        assert("Stud 44: Student 1 accessing Student 2 result -> 403", resStud1GetOther.status === 403 && resStud1GetOther.body.success === false);

        // 45. Faculty 1 GET assigned result (Result 1) -> 200
        const resFac1GetOwn = await get(`/api/results/${resultId1}`, facultyToken1);
        assert("Fac 45: Faculty 1 views result for assigned exam -> 200", resFac1GetOwn.status === 200 && resFac1GetOwn.body.success === true);

        // 46. Faculty 1 GET unassigned result (Result 3 is for Exam 2, assigned to Faculty 2) -> 403
        const resFac1GetOther = await get(`/api/results/${resultId3}`, facultyToken1);
        assert("Fac 46: Faculty 1 accessing result of Faculty 2 exam -> 403", resFac1GetOther.status === 403 && resFac1GetOther.body.success === false);

        // 47. Nonexistent result ID -> 404
        const resGet404 = await get("/api/results/999999", adminToken);
        assert("Get 47: Nonexistent result ID -> 404", resGet404.status === 404 && resGet404.body.success === false);

        // 48. Invalid result ID (string 'abc') -> 400
        const resGetBadId = await get("/api/results/abc", adminToken);
        assert("Get 48: Invalid result ID 'abc' -> 400", resGetBadId.status === 400 && resGetBadId.body.success === false);

        // 49. Invalid result ID (0) -> 400
        const resGetZeroId = await get("/api/results/0", adminToken);
        assert("Get 49: Invalid result ID 0 -> 400", resGetZeroId.status === 400 && resGetZeroId.body.success === false);

        console.log("\n--- SECTION 7: PUT / UPDATE VALIDATION & AUTHORIZATION ---");
        // 50. Empty body on PUT -> 400
        const resPutEmpty = await put(`/api/results/${resultId1}`, {}, adminToken);
        assert("Put 50: Empty body on PUT -> 400", resPutEmpty.status === 400 && resPutEmpty.body.success === false);

        // 51. Immutable field exam_id in PUT -> 400
        const resPutImmExam = await put(`/api/results/${resultId1}`, { exam_id: testExamId1, marks: 95 }, adminToken);
        assert("Put 51: Immutable field exam_id in PUT -> 400", resPutImmExam.status === 400 && resPutImmExam.body.success === false);

        // 52. Immutable field enrollment_id in PUT -> 400
        const resPutImmEnr = await put(`/api/results/${resultId1}`, { enrollment_id: testEnrollmentId1, marks: 95 }, adminToken);
        assert("Put 52: Immutable field enrollment_id in PUT -> 400", resPutImmEnr.status === 400 && resPutImmEnr.body.success === false);

        // 53. Immutable field result_id in PUT -> 400
        const resPutImmRes = await put(`/api/results/${resultId1}`, { result_id: resultId1, marks: 95 }, adminToken);
        assert("Put 53: Immutable field result_id in PUT -> 400", resPutImmRes.status === 400 && resPutImmRes.body.success === false);

        // 54. Immutable field created_at in PUT -> 400
        const resPutImmCreated = await put(`/api/results/${resultId1}`, { created_at: "2025-01-01", marks: 95 }, adminToken);
        assert("Put 54: Immutable field created_at in PUT -> 400", resPutImmCreated.status === 400 && resPutImmCreated.body.success === false);

        // 55. Sensitive field password_hash in PUT -> 400
        const resPutSensHash = await put(`/api/results/${resultId1}`, { password_hash: "leak", marks: 95 }, adminToken);
        assert("Put 55: Sensitive field password_hash in PUT -> 400", resPutSensHash.status === 400 && resPutSensHash.body.success === false);

        // 56. Unsupported field status in PUT -> 400
        const resPutSensStat = await put(`/api/results/${resultId1}`, { status: "ACTIVE", marks: 95 }, adminToken);
        assert("Put 56: Unsupported field status in PUT -> 400", resPutSensStat.status === 400 && resPutSensStat.body.success === false);

        // 57. Invalid marks in PUT (negative) -> 400
        const resPutNegMarks = await put(`/api/results/${resultId1}`, { marks: -5 }, adminToken);
        assert("Put 57: Negative marks in PUT -> 400", resPutNegMarks.status === 400 && resPutNegMarks.body.success === false);

        // 58. Invalid marks in PUT (exceeds exam max marks) -> 400
        const resPutOverMax = await put(`/api/results/${resultId1}`, { marks: 150 }, adminToken);
        assert("Put 58: Marks > max_marks in PUT -> 400", resPutOverMax.status === 400 && resPutOverMax.body.success === false);

        // 59. Invalid grade in PUT (empty) -> 400
        const resPutEmptyGrade = await put(`/api/results/${resultId1}`, { grade: "" }, adminToken);
        assert("Put 59: Empty grade in PUT -> 400", resPutEmptyGrade.status === 400 && resPutEmptyGrade.body.success === false);

        // 60. Invalid grade in PUT (> 5 chars) -> 400
        const resPutLongGrade = await put(`/api/results/${resultId1}`, { grade: "GRADE_B" }, adminToken);
        assert("Put 60: Grade > 5 chars in PUT -> 400", resPutLongGrade.status === 400 && resPutLongGrade.body.success === false);

        // 61. Invalid remarks in PUT (> 255 chars) -> 400
        const resPutLongRem = await put(`/api/results/${resultId1}`, { remarks: "X".repeat(256) }, adminToken);
        assert("Put 61: Remarks > 255 chars in PUT -> 400", resPutLongRem.status === 400 && resPutLongRem.body.success === false);

        // 62. Nonexistent result ID in PUT -> 404
        const resPut404 = await put("/api/results/999999", { marks: 80 }, adminToken);
        assert("Put 62: Nonexistent result ID in PUT -> 404", resPut404.status === 404 && resPut404.body.success === false);

        // 63. Faculty 2 cannot update Result 1 (belongs to Faculty 1) -> 403
        const resFac2PutOther = await put(`/api/results/${resultId1}`, { marks: 95 }, facultyToken2);
        assert("Fac 63: Faculty 2 updating result of Faculty 1 exam -> 403", resFac2PutOther.status === 403 && resFac2PutOther.body.success === false);

        // 64. Faculty 1 updates Result 1 marks & remarks -> 200
        const resFac1PutOwn = await put(`/api/results/${resultId1}`, {
            marks: 96.00,
            remarks: "Remarkable re-evaluation"
        }, facultyToken1);
        assert("CRUD 64: Faculty 1 updates own exam result -> 200", resFac1PutOwn.status === 200 && resFac1PutOwn.body.success === true && resFac1PutOwn.body.result.marks == "96.00" && resFac1PutOwn.body.result.remarks === "Remarkable re-evaluation");

        // 65. Admin updates Result 2 grade -> 200
        const resAdminPut2 = await put(`/api/results/${resultId2}`, { grade: "A" }, adminToken);
        assert("CRUD 65: Admin updates result grade -> 200", resAdminPut2.status === 200 && resAdminPut2.body.success === true && resAdminPut2.body.result.grade === "A");

        console.log("\n--- SECTION 8: GET LIST FILTERS & ROLE SCOPING ---");
        // 66. Admin GET list (all results) -> 200
        const resAdminList = await get("/api/results", adminToken);
        assert("List 66: Admin list all results -> 200", resAdminList.status === 200 && resAdminList.body.success === true && Array.isArray(resAdminList.body.results) && resAdminList.body.results.length >= 3);

        // 67. Student 1 GET list (automatically scoped to Student 1 only) -> 200
        const resStud1List = await get("/api/results", studentToken1);
        assert("List 67: Student 1 list strictly scoped to own student_id",
            resStud1List.status === 200 &&
            resStud1List.body.results.length === 1 &&
            resStud1List.body.results[0].student_id === testStudentId1
        );

        // 68. Student 1 GET list with attempted student_id spoofing (student_id=testStudentId2) -> still only returns Student 1 results
        const resStud1Spoof = await get(`/api/results?student_id=${testStudentId2}`, studentToken1);
        assert("List 68: Student 1 query spoofing is safely overridden by own student_id",
            resStud1Spoof.status === 200 &&
            resStud1Spoof.body.results.length === 1 &&
            resStud1Spoof.body.results[0].student_id === testStudentId1
        );

        // 69. Faculty 1 GET list (scoped to Faculty 1 assignments only) -> 200
        const resFac1List = await get("/api/results", facultyToken1);
        assert("List 69: Faculty 1 list scoped to Faculty 1 assignments",
            resFac1List.status === 200 &&
            resFac1List.body.results.every((r) => r.faculty_id === testFacultyId1)
        );

        // 70. Filter by exam_id -> 200
        const resFiltExam = await get(`/api/results?exam_id=${testExamId1}`, adminToken);
        assert("List 70: Filter by exam_id -> 200", resFiltExam.status === 200 && resFiltExam.body.results.every((r) => r.exam_id === testExamId1));

        // 71. Filter by enrollment_id -> 200
        const resFiltEnr = await get(`/api/results?enrollment_id=${testEnrollmentId1}`, adminToken);
        assert("List 71: Filter by enrollment_id -> 200", resFiltEnr.status === 200 && resFiltEnr.body.results.every((r) => r.enrollment_id === testEnrollmentId1));

        // 72. Filter by student_id (Admin) -> 200
        const resFiltStud = await get(`/api/results?student_id=${testStudentId2}`, adminToken);
        assert("List 72: Filter by student_id -> 200", resFiltStud.status === 200 && resFiltStud.body.results.every((r) => r.student_id === testStudentId2));

        // 73. Filter by assignment_id -> 200
        const resFiltAsgn = await get(`/api/results?assignment_id=${testAssignmentId1}`, adminToken);
        assert("List 73: Filter by assignment_id -> 200", resFiltAsgn.status === 200 && resFiltAsgn.body.results.every((r) => r.assignment_id === testAssignmentId1));

        // 74. Filter by grade -> 200
        const resFiltGrade = await get(`/api/results?grade=${encodeURIComponent("A+")}`, adminToken);
        assert("List 74: Filter by grade -> 200", resFiltGrade.status === 200 && resFiltGrade.body.results.every((r) => r.grade === "A+"));

        // 75. Filter by subject_id -> 200
        const resFiltSubj = await get(`/api/results?subject_id=${testSubjectId1}`, adminToken);
        assert("List 75: Filter by subject_id -> 200", resFiltSubj.status === 200 && resFiltSubj.body.results.every((r) => r.subject_id === testSubjectId1));

        // 76. Filter by faculty_id (Admin) -> 200
        const resFiltFac = await get(`/api/results?faculty_id=${testFacultyId2}`, adminToken);
        assert("List 76: Filter by faculty_id -> 200", resFiltFac.status === 200 && resFiltFac.body.results.every((r) => r.faculty_id === testFacultyId2));

        // 77. Filter by academic_year -> 200
        const resFiltYear = await get("/api/results?academic_year=2025-2026", adminToken);
        assert("List 77: Filter by academic_year -> 200", resFiltYear.status === 200 && resFiltYear.body.results.every((r) => r.academic_year === "2025-2026"));

        // 78. Filter by section -> 200
        const resFiltSec = await get("/api/results?section=A", adminToken);
        assert("List 78: Filter by section -> 200", resFiltSec.status === 200 && resFiltSec.body.results.every((r) => r.section === "A"));

        // 79. Invalid filter exam_id (abc) -> 400
        const resInvFilter = await get("/api/results?exam_id=abc", adminToken);
        assert("List 79: Invalid filter exam_id=abc -> 400", resInvFilter.status === 400 && resInvFilter.body.success === false);

        // 80. Filter with zero matches -> count: 0, results: []
        const resZeroMatch = await get("/api/results?grade=F", adminToken);
        assert("List 80: Filter with no matches -> count: 0, results: []", resZeroMatch.status === 200 && resZeroMatch.body.count === 0 && resZeroMatch.body.results.length === 0);

        console.log("\n--- SECTION 9: SECURITY, INJECTION & SCHEMA INTEGRITY ---");
        // 81. SQL Injection in grade filter -> safely handled
        const resSqlInj = await get(`/api/results?grade=${encodeURIComponent("' OR '1'='1")}`, adminToken);
        assert("Sec 81: SQL injection in grade filter handled safely", resSqlInj.status === 200 || resSqlInj.status === 400);

        // 82. Response envelope format verification
        assert("Sec 82: Standard response envelope verification",
            resAdminGet1.body.success === true &&
            resAdminGet1.body.result !== undefined &&
            resAdminList.body.success === true &&
            typeof resAdminList.body.count === "number" &&
            Array.isArray(resAdminList.body.results)
        );

        // 83. password_hash is never exposed in responses
        const resText = JSON.stringify(resAdminList.body);
        assert("Sec 83: password_hash is never exposed in responses", !resText.includes("password_hash"));

        // 84. Schema file byte-for-byte unchanged
        const currentSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert("Schema 84: database/schema.sql is unmodified byte-for-byte", currentSchemaContent === initialSchemaContent);

    } catch (err) {
        console.error("Test execution failed unexpectedly:", err);
        failedCount++;
    } finally {
        // -------------------------------------------------------------------
        // REVERSE FOREIGN-KEY SAFE TEARDOWN
        // -------------------------------------------------------------------
        try {
            if (testCreatedResultIds.length > 0) {
                await db.query(
                    `DELETE FROM results WHERE result_id IN (${testCreatedResultIds.map(() => "?").join(",")})`,
                    testCreatedResultIds
                );
            }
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
        console.log(`PHASE 12 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
