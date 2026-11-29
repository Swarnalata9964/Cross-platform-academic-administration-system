require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const db = require("../config/database");
const app = require("../app");
const { generateToken } = require("../utils/token");

/**
 * Helper to execute HTTP requests against the test server
 */
const makeRequest = (port, { method, path: reqPath, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const requestHeaders = { ...headers };
        if (payload) {
            requestHeaders["Content-Type"] = "application/json";
            requestHeaders["Content-Length"] = Buffer.byteLength(payload);
        }

        const req = http.request(
            {
                hostname: "127.0.0.1",
                port,
                path: encodeURI(reqPath),
                method,
                headers: requestHeaders
            },
            (res) => {
                let responseBody = "";
                res.on("data", (chunk) => {
                    responseBody += chunk;
                });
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

/**
 * Deep scan an object to ensure password_hash is never present
 */
const containsPasswordHash = (obj) => {
    if (!obj || typeof obj !== "object") return false;
    if (Object.prototype.hasOwnProperty.call(obj, "password_hash")) return true;
    for (const key of Object.keys(obj)) {
        if (containsPasswordHash(obj[key])) return true;
    }
    return false;
};

const runAllPhase9Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 9 ENROLLMENT MANAGEMENT TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track all created IDs in the correct teardown order
    const testCreatedEnrollmentIds = [];
    const testCreatedFacultySubjectIds = [];
    const testCreatedStudentIds = [];
    const testCreatedFacultyIds = [];
    const testCreatedSubjectIds = [];
    const testCreatedCourseIds = [];
    const testCreatedDepartmentIds = [];
    const testCreatedUserIds = [];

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
        // -------------------------------------------------------
        // Read schema.sql for integrity check (must be unchanged)
        // -------------------------------------------------------
        const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
        const initialSchemaContent = fs.readFileSync(schemaPath, "utf8");

        // -------------------------------------------------------
        // 1. Start ephemeral HTTP test server
        // -------------------------------------------------------
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();

        // -------------------------------------------------------
        // 2. Setup prerequisite department
        // -------------------------------------------------------
        const [existingDepts] = await db.query(
            "SELECT department_id FROM departments WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testDeptId;
        if (existingDepts.length > 0) {
            testDeptId = existingDepts[0].department_id;
        } else {
            const [deptRes] = await db.query(
                "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
                [`P9 Dept ${runId}`, `P9D${runId.toString().slice(-5)}`]
            );
            testDeptId = deptRes.insertId;
            testCreatedDepartmentIds.push(testDeptId);
        }

        // -------------------------------------------------------
        // 3. Setup prerequisite course
        // -------------------------------------------------------
        const [existingCourses] = await db.query(
            "SELECT course_id FROM courses WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testCourseId;
        if (existingCourses.length > 0) {
            testCourseId = existingCourses[0].course_id;
        } else {
            const [courseRes] = await db.query(
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, 2, 'ACTIVE')",
                [testDeptId, `P9 Course ${runId}`, `P9C${runId.toString().slice(-5)}`]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // -------------------------------------------------------
        // 4. Create dedicated test users
        // -------------------------------------------------------
        const testPassword = `TestPass_${crypto.randomBytes(4).toString("hex")}!`;
        const testHash = await bcrypt.hash(testPassword, 10);

        // A. ADMIN user
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p9_admin_${runId}@academic.test`, testHash]
        );
        const testAdminUserId = adminRes.insertId;
        testCreatedUserIds.push(testAdminUserId);
        const adminToken = generateToken({ user_id: testAdminUserId, role: "ADMIN" });

        // B. FACULTY user (auth checks)
        const [facultyAuthRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p9_faculty_auth_${runId}@academic.test`, testHash]
        );
        const testFacultyAuthUserId = facultyAuthRes.insertId;
        testCreatedUserIds.push(testFacultyAuthUserId);
        const facultyToken = generateToken({ user_id: testFacultyAuthUserId, role: "FACULTY" });

        // C. STUDENT user 1 (primary test student)
        const [student1UserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p9_student1_${runId}@academic.test`, testHash]
        );
        const testStudent1UserId = student1UserRes.insertId;
        testCreatedUserIds.push(testStudent1UserId);
        const studentToken = generateToken({ user_id: testStudent1UserId, role: "STUDENT" });

        // D. STUDENT user 2 (cross-student access checks)
        const [student2UserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p9_student2_${runId}@academic.test`, testHash]
        );
        const testStudent2UserId = student2UserRes.insertId;
        testCreatedUserIds.push(testStudent2UserId);
        const student2Token = generateToken({ user_id: testStudent2UserId, role: "STUDENT" });

        // -------------------------------------------------------
        // 5. Create test faculty profile
        // -------------------------------------------------------
        const [facUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p9_prof_${runId}@academic.test`, testHash]
        );
        testCreatedUserIds.push(facUserRes.insertId);

        const empId = `EMP-P9-${runId.toString().slice(-6)}`;
        const [facRes] = await db.query(
            `INSERT INTO faculty (user_id, employee_id, first_name, last_name, phone, department_id, designation, status)
             VALUES (?, ?, 'TestFaculty', 'P9', '9000000000', ?, 'Lecturer', 'ACTIVE')`,
            [facUserRes.insertId, empId, testDeptId]
        );
        const testFacultyId = facRes.insertId;
        testCreatedFacultyIds.push(testFacultyId);

        // -------------------------------------------------------
        // 6. Create test subject
        // -------------------------------------------------------
        const subCode = `P9SUB${runId.toString().slice(-5)}`;
        const [subRes] = await db.query(
            "INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status) VALUES (?, ?, ?, 1, 3, 'ACTIVE')",
            [testCourseId, subCode, `P9 Subject ${runId}`]
        );
        const testSubjectId = subRes.insertId;
        testCreatedSubjectIds.push(testSubjectId);

        // -------------------------------------------------------
        // 7. Create test faculty_subjects assignment
        // -------------------------------------------------------
        const [fsRes] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'A', 'ACTIVE')",
            [testFacultyId, testSubjectId]
        );
        const testAssignmentId = fsRes.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId);

        // Second assignment for conflict / filter tests
        const [fsRes2] = await db.query(
            "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2025-2026', 'B', 'ACTIVE')",
            [testFacultyId, testSubjectId]
        );
        const testAssignmentId2 = fsRes2.insertId;
        testCreatedFacultySubjectIds.push(testAssignmentId2);

        // -------------------------------------------------------
        // 8. Create test student profiles
        // -------------------------------------------------------
        const usn1 = `P9USN${runId.toString().slice(-6)}A`;
        const [stu1Res] = await db.query(
            `INSERT INTO students (user_id, usn, first_name, last_name, course_id, current_semester, status, created_at)
             VALUES (?, ?, 'Alice', 'P9', ?, 1, 'ACTIVE', NOW())`,
            [testStudent1UserId, usn1, testCourseId]
        );
        const testStudent1Id = stu1Res.insertId;
        testCreatedStudentIds.push(testStudent1Id);

        const usn2 = `P9USN${runId.toString().slice(-6)}B`;
        const [stu2Res] = await db.query(
            `INSERT INTO students (user_id, usn, first_name, last_name, course_id, current_semester, status, created_at)
             VALUES (?, ?, 'Bob', 'P9', ?, 1, 'ACTIVE', NOW())`,
            [testStudent2UserId, usn2, testCourseId]
        );
        const testStudent2Id = stu2Res.insertId;
        testCreatedStudentIds.push(testStudent2Id);

        // -------------------------------------------------------
        // Test helpers
        // -------------------------------------------------------
        const authHeader = (token) => ({ Authorization: `Bearer ${token}` });
        const expiredToken = generateToken({ user_id: 999999, role: "ADMIN" });
        // Manually craft an expired-looking token (we test with an invalid one)
        const invalidToken = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalid.signature";

        // -------------------------------------------------------
        // Helper: create an enrollment for testing
        // -------------------------------------------------------
        const createTestEnrollment = async (studentId, assignmentId, enrolledOn = "2025-08-01", status = "ACTIVE") => {
            const [res] = await db.query(
                "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, ?, ?)",
                [studentId, assignmentId, enrolledOn, status]
            );
            testCreatedEnrollmentIds.push(res.insertId);
            return res.insertId;
        };

        // Create a primary enrollment for student 1
        const primaryEnrollmentId = await createTestEnrollment(testStudent1Id, testAssignmentId, "2025-08-01");

        // Create an enrollment for student 2 (cross-student access tests)
        const student2EnrollmentId = await createTestEnrollment(testStudent2Id, testAssignmentId, "2025-08-01");

        // =======================================================
        // AUTHORIZATION TESTS (Tests 1–12)
        // =======================================================

        // Test 1: No token → 401
        {
            const res = await makeRequest(port, { method: "GET", path: "/api/enrollments" });
            assert("1. No token → 401", res.status === 401, `Got ${res.status}`);
        }

        // Test 2: Malformed token → 401
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: { Authorization: "NotBearer abc" }
            });
            assert("2. Malformed token → 401", res.status === 401, `Got ${res.status}`);
        }

        // Test 3: Invalid/expired token → 401
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: { Authorization: invalidToken }
            });
            assert("3. Invalid token → 401", res.status === 401, `Got ${res.status}`);
        }

        // Test 4: FACULTY POST → 403
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(facultyToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-08-01" }
            });
            assert("4. FACULTY POST → 403", res.status === 403, `Got ${res.status}`);
        }

        // Test 5: STUDENT POST → 403
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(studentToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-08-01" }
            });
            assert("5. STUDENT POST → 403", res.status === 403, `Got ${res.status}`);
        }

        // Test 6: FACULTY PUT → 403
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(facultyToken),
                body: { enrolled_on: "2025-09-01" }
            });
            assert("6. FACULTY PUT → 403", res.status === 403, `Got ${res.status}`);
        }

        // Test 7: STUDENT PUT → 403
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(studentToken),
                body: { enrolled_on: "2025-09-01" }
            });
            assert("7. STUDENT PUT → 403", res.status === 403, `Got ${res.status}`);
        }

        // Test 8: FACULTY PATCH → 403
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(facultyToken),
                body: { status: "INACTIVE" }
            });
            assert("8. FACULTY PATCH status → 403", res.status === 403, `Got ${res.status}`);
        }

        // Test 9: STUDENT PATCH → 403
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(studentToken),
                body: { status: "INACTIVE" }
            });
            assert("9. STUDENT PATCH status → 403", res.status === 403, `Got ${res.status}`);
        }

        // Test 10: STUDENT own GET → 200
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(studentToken)
            });
            assert(
                "10. STUDENT own GET by ID → 200",
                res.status === 200 && res.body.success === true && res.body.enrollment && res.body.enrollment.enrollment_id === primaryEnrollmentId,
                `Got ${res.status} body=${JSON.stringify(res.body).slice(0, 120)}`
            );
        }

        // Test 11: STUDENT other student's enrollment → 403
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${student2EnrollmentId}`,
                headers: authHeader(studentToken)
            });
            assert(
                "11. STUDENT requests other student enrollment → 403",
                res.status === 403,
                `Got ${res.status}`
            );
        }

        // Test 12: FACULTY GET by ID → 200
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(facultyToken)
            });
            assert(
                "12. FACULTY GET by ID → 200",
                res.status === 200 && res.body.success === true && res.body.enrollment,
                `Got ${res.status}`
            );
        }

        // =======================================================
        // LIST TESTS (Tests 13–18)
        // =======================================================

        // Test 13: ADMIN full list → 200
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: authHeader(adminToken)
            });
            assert(
                "13. ADMIN full list → 200",
                res.status === 200 && res.body.success === true && Array.isArray(res.body.enrollments) && typeof res.body.count === "number",
                `Got ${res.status} count=${res.body.count}`
            );
        }

        // Test 14: FACULTY full list → 200
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: authHeader(facultyToken)
            });
            assert(
                "14. FACULTY full list → 200",
                res.status === 200 && res.body.success === true && Array.isArray(res.body.enrollments),
                `Got ${res.status}`
            );
        }

        // Test 15: STUDENT list returns only own enrollments
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: authHeader(studentToken)
            });
            const allOwnedByStudent1 = res.body.enrollments
                ? res.body.enrollments.every((e) => e.student_id === testStudent1Id)
                : false;
            assert(
                "15. STUDENT list returns only own enrollments",
                res.status === 200 && res.body.success === true && allOwnedByStudent1,
                `Got ${res.status} enrollments=${JSON.stringify(res.body.enrollments)}`
            );
        }

        // Test 16: No password_hash in list response
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: authHeader(adminToken)
            });
            assert(
                "16. No password_hash in list response",
                res.status === 200 && !containsPasswordHash(res.body),
                `password_hash found in response`
            );
        }

        // Test 17: student_id filter
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments?student_id=${testStudent1Id}`,
                headers: authHeader(adminToken)
            });
            const allMatch = res.body.enrollments
                ? res.body.enrollments.every((e) => e.student_id === testStudent1Id)
                : false;
            assert(
                "17. student_id filter returns correct records",
                res.status === 200 && allMatch,
                `Got ${res.status} count=${res.body.count}`
            );
        }

        // Test 18: assignment_id filter
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments?assignment_id=${testAssignmentId}`,
                headers: authHeader(adminToken)
            });
            const allMatch = res.body.enrollments
                ? res.body.enrollments.every((e) => e.assignment_id === testAssignmentId)
                : false;
            assert(
                "18. assignment_id filter returns correct records",
                res.status === 200 && allMatch,
                `Got ${res.status} count=${res.body.count}`
            );
        }

        // =======================================================
        // GET BY ID TESTS (Tests 19–23)
        // =======================================================

        // Test 19: ADMIN valid ID → 200 with all expected joined fields
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken)
            });
            const e = res.body.enrollment;
            const hasRequiredFields =
                e &&
                e.enrollment_id !== undefined &&
                e.student_id !== undefined &&
                e.student_usn !== undefined &&
                e.student_first_name !== undefined &&
                e.student_email !== undefined &&
                e.assignment_id !== undefined &&
                e.subject_id !== undefined &&
                e.subject_code !== undefined &&
                e.faculty_id !== undefined &&
                e.faculty_name !== undefined &&
                e.enrolled_on !== undefined &&
                e.status !== undefined;
            assert(
                "19. ADMIN GET by valid ID → 200 with all joined fields",
                res.status === 200 && res.body.success === true && hasRequiredFields,
                `Got ${res.status} fields=${JSON.stringify(Object.keys(e || {}))}`
            );
        }

        // Test 20: Non-existent ID → 404
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments/9999999",
                headers: authHeader(adminToken)
            });
            assert("20. Non-existent enrollment ID → 404", res.status === 404, `Got ${res.status}`);
        }

        // Test 21: Non-numeric ID → 400
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments/abc",
                headers: authHeader(adminToken)
            });
            assert("21. Non-numeric enrollment ID → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 22: STUDENT own record → 200
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(studentToken)
            });
            assert(
                "22. STUDENT own record GET → 200",
                res.status === 200 && res.body.enrollment && res.body.enrollment.student_id === testStudent1Id,
                `Got ${res.status}`
            );
        }

        // Test 23: STUDENT requests other student's record → 403
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${student2EnrollmentId}`,
                headers: authHeader(studentToken)
            });
            assert("23. STUDENT other student GET → 403", res.status === 403, `Got ${res.status}`);
        }

        // =======================================================
        // CREATE TESTS (Tests 24–41)
        // =======================================================

        // Test 24: Valid minimum payload → 201
        let createdEnrollmentId;
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: {
                    student_id: testStudent1Id,
                    assignment_id: testAssignmentId2,
                    enrolled_on: "2025-09-01"
                }
            });
            if (res.body.enrollment && res.body.enrollment.enrollment_id) {
                createdEnrollmentId = res.body.enrollment.enrollment_id;
                testCreatedEnrollmentIds.push(createdEnrollmentId);
            }
            assert(
                "24. Valid POST creates enrollment → 201",
                res.status === 201 && res.body.success === true && res.body.enrollment,
                `Got ${res.status} body=${JSON.stringify(res.body).slice(0, 150)}`
            );
        }

        // Test 25: Missing student_id → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { assignment_id: testAssignmentId2, enrolled_on: "2025-09-01" }
            });
            assert("25. Missing student_id → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 26: Invalid student_id (string) → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: "abc", assignment_id: testAssignmentId2, enrolled_on: "2025-09-01" }
            });
            assert("26. Invalid student_id → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 27: Missing assignment_id → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, enrolled_on: "2025-09-01" }
            });
            assert("27. Missing assignment_id → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 28: Invalid assignment_id (zero) → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: 0, enrolled_on: "2025-09-01" }
            });
            assert("28. Invalid assignment_id (0) → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 29: Missing enrolled_on → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId2 }
            });
            assert("29. Missing enrolled_on → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 30: Invalid date format enrolled_on → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025/09/01" }
            });
            assert("30. Invalid date format enrolled_on → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 31: Logically invalid calendar date → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-02-30" }
            });
            assert("31. Logically invalid date 2025-02-30 → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 32: Non-existent student_id → 404
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: 9999999, assignment_id: testAssignmentId2, enrolled_on: "2025-09-01" }
            });
            assert("32. Non-existent student_id → 404", res.status === 404, `Got ${res.status}`);
        }

        // Test 33: Non-existent assignment_id → 404
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: 9999999, enrolled_on: "2025-09-01" }
            });
            assert("33. Non-existent assignment_id → 404", res.status === 404, `Got ${res.status}`);
        }

        // Test 34: Duplicate (student_id, assignment_id) → 409
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: {
                    student_id: testStudent1Id,
                    assignment_id: testAssignmentId,
                    enrolled_on: "2025-09-01"
                }
            });
            assert("34. Duplicate enrollment → 409", res.status === 409, `Got ${res.status}`);
        }

        // Test 35: enrollment_id in body → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { enrollment_id: 1, student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-09-01" }
            });
            assert("35. enrollment_id in body → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 36: password_hash in body → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { password_hash: "xxx", student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-09-01" }
            });
            assert("36. password_hash in body → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 37: created_at in body → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { created_at: "2025-01-01", student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-09-01" }
            });
            assert("37. created_at in body → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 38: Explicit status ACTIVE → 201
        {
            // Use student2 + assignment2 to avoid duplicate
            const [tmpEnr] = await db.query(
                "INSERT INTO enrollments (student_id, assignment_id, enrolled_on, status) VALUES (?, ?, '2025-10-01', 'INACTIVE')",
                [testStudent2Id, testAssignmentId2]
            );
            testCreatedEnrollmentIds.push(tmpEnr.insertId);
            // Now test explicit ACTIVE with a fresh unique pair
            // Use student1 already enrolled in assignment1 and assignment2, so create a 3rd assignment
            const [fsRes3] = await db.query(
                "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2024-2025', 'C', 'ACTIVE')",
                [testFacultyId, testSubjectId]
            );
            const testAssignmentId3 = fsRes3.insertId;
            testCreatedFacultySubjectIds.push(testAssignmentId3);

            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId3, enrolled_on: "2025-10-01", status: "ACTIVE" }
            });
            if (res.body.enrollment && res.body.enrollment.enrollment_id) {
                testCreatedEnrollmentIds.push(res.body.enrollment.enrollment_id);
            }
            assert(
                "38. Explicit status ACTIVE → 201",
                res.status === 201 && res.body.enrollment && res.body.enrollment.status === "ACTIVE",
                `Got ${res.status} status=${res.body.enrollment && res.body.enrollment.status}`
            );
        }

        // Test 39: Explicit status INACTIVE → 201
        {
            const [fsRes4] = await db.query(
                "INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year, section, status) VALUES (?, ?, '2024-2025', 'D', 'ACTIVE')",
                [testFacultyId, testSubjectId]
            );
            const testAssignmentId4 = fsRes4.insertId;
            testCreatedFacultySubjectIds.push(testAssignmentId4);

            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId4, enrolled_on: "2025-10-01", status: "INACTIVE" }
            });
            if (res.body.enrollment && res.body.enrollment.enrollment_id) {
                testCreatedEnrollmentIds.push(res.body.enrollment.enrollment_id);
            }
            assert(
                "39. Explicit status INACTIVE → 201",
                res.status === 201 && res.body.enrollment && res.body.enrollment.status === "INACTIVE",
                `Got ${res.status} status=${res.body.enrollment && res.body.enrollment.status}`
            );
        }

        // Test 40: Invalid status value → 400
        {
            const res = await makeRequest(port, {
                method: "POST",
                path: "/api/enrollments",
                headers: authHeader(adminToken),
                body: { student_id: testStudent1Id, assignment_id: testAssignmentId2, enrolled_on: "2025-09-01", status: "PENDING" }
            });
            assert("40. Invalid status value → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 41: No password_hash in create response
        {
            // Use the enrollment created in test 24
            const res = await makeRequest(port, {
                method: "GET",
                path: createdEnrollmentId ? `/api/enrollments/${createdEnrollmentId}` : `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken)
            });
            assert(
                "41. No password_hash in create/get response",
                res.status === 200 && !containsPasswordHash(res.body),
                "password_hash found"
            );
        }

        // =======================================================
        // UPDATE TESTS (Tests 42–51)
        // =======================================================

        // Test 42: Valid enrolled_on update → 200
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { enrolled_on: "2025-08-15" }
            });
            assert(
                "42. Valid PUT enrolled_on update → 200",
                res.status === 200 && res.body.success === true && res.body.enrollment && res.body.enrollment.enrolled_on === "2025-08-15",
                `Got ${res.status} enrolled_on=${res.body.enrollment && res.body.enrollment.enrolled_on}`
            );
        }

        // Test 43: Empty/no recognised fields → 400
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: {}
            });
            assert("43. PUT empty body → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 44: Non-existent enrollment ID → 404
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: "/api/enrollments/9999999",
                headers: authHeader(adminToken),
                body: { enrolled_on: "2025-08-01" }
            });
            assert("44. PUT non-existent ID → 404", res.status === 404, `Got ${res.status}`);
        }

        // Test 45: Invalid enrolled_on in PUT → 400
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { enrolled_on: "not-a-date" }
            });
            assert("45. PUT invalid enrolled_on → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 46: Change assignment_id to non-existent → 404
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { assignment_id: 9999999 }
            });
            assert("46. PUT non-existent assignment_id → 404", res.status === 404, `Got ${res.status}`);
        }

        // Test 47: Unique collision on PUT → 409
        // student1 is already enrolled in assignment1 (primary) and assignment2 (created in test 24)
        // Trying to change the primary enrollment to assignment2 should collide
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { assignment_id: testAssignmentId2 }
            });
            assert("47. PUT unique collision → 409", res.status === 409, `Got ${res.status}`);
        }

        // Test 48: Identical values → 200 (no-op)
        {
            // Get current values
            const current = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken)
            });
            const currentStatus = current.body.enrollment && current.body.enrollment.status;
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { status: currentStatus }
            });
            assert(
                "48. PUT identical values (no-op) → 200",
                res.status === 200 && res.body.success === true,
                `Got ${res.status}`
            );
        }

        // Test 49: enrollment_id in PUT body → 400
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { enrollment_id: 99, enrolled_on: "2025-08-01" }
            });
            assert("49. PUT enrollment_id in body → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 50: password_hash in PUT body → 400
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { password_hash: "xxx", enrolled_on: "2025-08-01" }
            });
            assert("50. PUT password_hash in body → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 51: No password_hash in update response
        {
            const res = await makeRequest(port, {
                method: "PUT",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken),
                body: { enrolled_on: "2025-08-20" }
            });
            assert(
                "51. No password_hash in PUT response",
                res.status === 200 && !containsPasswordHash(res.body),
                "password_hash found"
            );
        }

        // =======================================================
        // STATUS PATCH TESTS (Tests 52–57)
        // =======================================================

        // Test 52: PATCH status INACTIVE → 200
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: { status: "INACTIVE" }
            });
            assert(
                "52. PATCH status INACTIVE → 200",
                res.status === 200 && res.body.enrollment && res.body.enrollment.status === "INACTIVE",
                `Got ${res.status} status=${res.body.enrollment && res.body.enrollment.status}`
            );
        }

        // Test 53: PATCH status ACTIVE → 200
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: { status: "ACTIVE" }
            });
            assert(
                "53. PATCH status ACTIVE → 200",
                res.status === 200 && res.body.enrollment && res.body.enrollment.status === "ACTIVE",
                `Got ${res.status} status=${res.body.enrollment && res.body.enrollment.status}`
            );
        }

        // Test 54: PATCH missing status → 400
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: {}
            });
            assert("54. PATCH missing status → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 55: PATCH invalid status → 400
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: { status: "ENROLLED" }
            });
            assert("55. PATCH invalid status → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 56: PATCH non-existent enrollment ID → 404
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: "/api/enrollments/9999999/status",
                headers: authHeader(adminToken),
                body: { status: "INACTIVE" }
            });
            assert("56. PATCH non-existent ID → 404", res.status === 404, `Got ${res.status}`);
        }

        // Test 57: No password_hash in PATCH response
        {
            const res = await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: { status: "ACTIVE" }
            });
            assert(
                "57. No password_hash in PATCH response",
                res.status === 200 && !containsPasswordHash(res.body),
                "password_hash found"
            );
        }

        // =======================================================
        // SCHEMA / RESPONSE INTEGRITY (Tests 58–60)
        // =======================================================

        // Test 58: schema.sql unchanged byte-for-byte
        {
            const currentSchemaContent = fs.readFileSync(schemaPath, "utf8");
            assert(
                "58. database/schema.sql unchanged byte-for-byte",
                currentSchemaContent === initialSchemaContent,
                "schema.sql content changed!"
            );
        }

        // Test 59: password_hash not present in any response (full list scan)
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: authHeader(adminToken)
            });
            assert(
                "59. password_hash not present in any list response",
                !containsPasswordHash(res.body),
                "password_hash found in response"
            );
        }

        // Test 60: Response envelopes are consistent
        {
            const listRes = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments",
                headers: authHeader(adminToken)
            });
            const singleRes = await makeRequest(port, {
                method: "GET",
                path: `/api/enrollments/${primaryEnrollmentId}`,
                headers: authHeader(adminToken)
            });
            const listOk =
                listRes.body.success === true &&
                Array.isArray(listRes.body.enrollments) &&
                typeof listRes.body.count === "number";
            const singleOk =
                singleRes.body.success === true &&
                singleRes.body.enrollment &&
                typeof singleRes.body.enrollment === "object";
            assert(
                "60. Response envelopes are consistent",
                listOk && singleOk,
                `list OK=${listOk}, single OK=${singleOk}`
            );
        }

        // =======================================================
        // FILTER QUERY PARAM TESTS (Tests 61–65)
        // =======================================================

        // Test 61: ?status=ACTIVE filter
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments?status=ACTIVE",
                headers: authHeader(adminToken)
            });
            const allActive = res.body.enrollments
                ? res.body.enrollments.every((e) => e.status === "ACTIVE")
                : false;
            assert(
                "61. ?status=ACTIVE returns only ACTIVE records",
                res.status === 200 && allActive,
                `Got ${res.status} count=${res.body.count}`
            );
        }

        // Test 62: ?status=INACTIVE filter
        {
            // Deactivate primary enrollment first
            await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: { status: "INACTIVE" }
            });
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments?status=INACTIVE",
                headers: authHeader(adminToken)
            });
            const allInactive = res.body.enrollments
                ? res.body.enrollments.every((e) => e.status === "INACTIVE")
                : false;
            assert(
                "62. ?status=INACTIVE returns only INACTIVE records",
                res.status === 200 && allInactive,
                `Got ${res.status} count=${res.body.count}`
            );
            // Restore to ACTIVE
            await makeRequest(port, {
                method: "PATCH",
                path: `/api/enrollments/${primaryEnrollmentId}/status`,
                headers: authHeader(adminToken),
                body: { status: "ACTIVE" }
            });
        }

        // Test 63: ?status=INVALID → 400
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments?status=INVALID",
                headers: authHeader(adminToken)
            });
            assert("63. ?status=INVALID filter → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 64: ?student_id=abc → 400
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments?student_id=abc",
                headers: authHeader(adminToken)
            });
            assert("64. ?student_id=abc filter → 400", res.status === 400, `Got ${res.status}`);
        }

        // Test 65: ?assignment_id=abc → 400
        {
            const res = await makeRequest(port, {
                method: "GET",
                path: "/api/enrollments?assignment_id=abc",
                headers: authHeader(adminToken)
            });
            assert("65. ?assignment_id=abc filter → 400", res.status === 400, `Got ${res.status}`);
        }

    } finally {
        // -------------------------------------------------------
        // TEARDOWN — reverse FK order:
        // enrollments → faculty_subjects → students → faculty
        // → subjects → courses → departments → users
        // -------------------------------------------------------
        console.log("\nCleaning up test data...");

        if (testCreatedEnrollmentIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM enrollments WHERE enrollment_id IN (${testCreatedEnrollmentIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup enrollments error:", err.message);
            }
        }

        if (testCreatedFacultySubjectIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM faculty_subjects WHERE assignment_id IN (${testCreatedFacultySubjectIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup faculty_subjects error:", err.message);
            }
        }

        if (testCreatedStudentIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM students WHERE student_id IN (${testCreatedStudentIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup students error:", err.message);
            }
        }

        if (testCreatedFacultyIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM faculty WHERE faculty_id IN (${testCreatedFacultyIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup faculty error:", err.message);
            }
        }

        if (testCreatedSubjectIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM subjects WHERE subject_id IN (${testCreatedSubjectIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup subjects error:", err.message);
            }
        }

        if (testCreatedCourseIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM courses WHERE course_id IN (${testCreatedCourseIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup courses error:", err.message);
            }
        }

        if (testCreatedDepartmentIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM departments WHERE department_id IN (${testCreatedDepartmentIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup departments error:", err.message);
            }
        }

        if (testCreatedUserIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${testCreatedUserIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup users error:", err.message);
            }
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        await db.end();

        console.log("==================================================");
        console.log(`PHASE 9 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase9Tests();
