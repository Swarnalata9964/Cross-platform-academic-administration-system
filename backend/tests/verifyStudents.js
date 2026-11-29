require("dotenv").config();
const http = require("http");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const db = require("../config/database");
const app = require("../app");
const { generateToken } = require("../utils/token");

/**
 * Helper to execute HTTP requests against test server
 */
const makeRequest = (port, { method, path, headers = {}, body = null }) => {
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
                path,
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

const runAllPhase3Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 3 STUDENT MANAGEMENT VERIFICATION TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track created IDs for safe teardown
    const testCreatedStudentIds = [];
    const testCreatedUserIds = [];
    const testCreatedCourseIds = [];
    const testCreatedDepartmentIds = [];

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
        // 1. Start ephemeral HTTP test server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();

        // 2. Setup prerequisite department and course if not already present
        const [existingCourses] = await db.query(
            "SELECT course_id FROM courses WHERE status = 'ACTIVE' LIMIT 1"
        );

        let testCourseId;
        if (existingCourses.length > 0) {
            testCourseId = existingCourses[0].course_id;
        } else {
            const [existingDepts] = await db.query(
                "SELECT department_id FROM departments LIMIT 1"
            );
            let deptId;
            if (existingDepts.length > 0) {
                deptId = existingDepts[0].department_id;
            } else {
                const [deptRes] = await db.query(
                    "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
                    [`Test Dept ${runId}`, `TD_${runId.toString().slice(-6)}`]
                );
                deptId = deptRes.insertId;
                testCreatedDepartmentIds.push(deptId);
            }

            const [courseRes] = await db.query(
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, 2, 'ACTIVE')",
                [deptId, `Test Course ${runId}`, `TC_${runId.toString().slice(-6)}`]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // 3. Create dedicated test user accounts
        const testPassword = `TestPass_${crypto.randomBytes(4).toString("hex")}!`;
        const testHash = await bcrypt.hash(testPassword, 10);

        // A. ADMIN User
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p3_admin_${runId}@academic.test`, testHash]
        );
        const testAdminId = adminRes.insertId;
        testCreatedUserIds.push(testAdminId);
        const adminToken = generateToken({ user_id: testAdminId, role: "ADMIN" });

        // B. FACULTY User
        const [facultyRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p3_faculty_${runId}@academic.test`, testHash]
        );
        const testFacultyId = facultyRes.insertId;
        testCreatedUserIds.push(testFacultyId);
        const facultyToken = generateToken({ user_id: testFacultyId, role: "FACULTY" });

        // C. STUDENT User 1
        const [student1Res] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p3_student1_${runId}@academic.test`, testHash]
        );
        const testStudent1UserId = student1Res.insertId;
        testCreatedUserIds.push(testStudent1UserId);
        const student1Token = generateToken({ user_id: testStudent1UserId, role: "STUDENT" });

        // D. STUDENT User 2
        const [student2Res] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p3_student2_${runId}@academic.test`, testHash]
        );
        const testStudent2UserId = student2Res.insertId;
        testCreatedUserIds.push(testStudent2UserId);
        const student2Token = generateToken({ user_id: testStudent2UserId, role: "STUDENT" });

        // E. Candidate Student User 3 (for duplicate checks)
        const [student3Res] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p3_student3_${runId}@academic.test`, testHash]
        );
        const testStudent3UserId = student3Res.insertId;
        testCreatedUserIds.push(testStudent3UserId);

        const testUsn1 = `USN-${runId.toString().slice(-6)}-1`;
        const testUsn2 = `USN-${runId.toString().slice(-6)}-2`;

        let createdStudent1Id;
        let createdStudent2Id;

        // ---------------------------------------------------------------------
        // TEST 3 — ADMIN can create a student
        // (Created first so subsequent read/update tests have live test records)
        // ---------------------------------------------------------------------
        const createRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testStudent1UserId,
                usn: testUsn1,
                first_name: "Alice",
                last_name: "Smith",
                date_of_birth: "2002-05-15",
                gender: "Female",
                phone: "9876543210",
                address: "123 Academic Way",
                course_id: testCourseId,
                current_semester: 3,
                admission_date: "2024-08-01",
                status: "ACTIVE"
            }
        });

        createdStudent1Id = createRes.body?.student?.student_id;
        if (createdStudent1Id) {
            testCreatedStudentIds.push(createdStudent1Id);
        }

        assert(
            "TEST 3 — ADMIN can create a student",
            createRes.status === 201 &&
            createRes.body?.success === true &&
            createdStudent1Id !== undefined &&
            createRes.body?.student?.first_name === "Alice" &&
            createRes.body?.student?.usn === testUsn1 &&
            createRes.body?.student?.current_semester === 3 &&
            createRes.body?.student?.status === "ACTIVE",
            `Status: ${createRes.status}, Body: ${JSON.stringify(createRes.body)}`
        );

        // Also create a second student for cross-access tests
        const createRes2 = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testStudent2UserId,
                usn: testUsn2,
                first_name: "Bob",
                last_name: "Jones",
                course_id: testCourseId,
                current_semester: 1,
                status: "ACTIVE"
            }
        });
        createdStudent2Id = createRes2.body?.student?.student_id;
        if (createdStudent2Id) {
            testCreatedStudentIds.push(createdStudent2Id);
        }

        // ---------------------------------------------------------------------
        // TEST 1 — ADMIN can list students
        // ---------------------------------------------------------------------
        const listRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 1 — ADMIN can list students",
            listRes.status === 200 &&
            listRes.body?.success === true &&
            Array.isArray(listRes.body?.students) &&
            listRes.body?.count >= 2,
            `Status: ${listRes.status}, Body: ${JSON.stringify(listRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 2 — ADMIN can get a student
        // ---------------------------------------------------------------------
        const getRes = await makeRequest(port, {
            method: "GET",
            path: `/api/students/${createdStudent1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 2 — ADMIN can get a student",
            getRes.status === 200 &&
            getRes.body?.success === true &&
            getRes.body?.student?.student_id === createdStudent1Id &&
            getRes.body?.student?.usn === testUsn1 &&
            getRes.body?.student?.first_name === "Alice",
            `Status: ${getRes.status}, Body: ${JSON.stringify(getRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 4 — ADMIN can update a student
        // ---------------------------------------------------------------------
        const updateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/students/${createdStudent1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                first_name: "Alice Updated",
                current_semester: 4,
                phone: "9998887776",
                address: "456 University Boulevard"
            }
        });

        assert(
            "TEST 4 — ADMIN can update a student",
            updateRes.status === 200 &&
            updateRes.body?.success === true &&
            updateRes.body?.student?.first_name === "Alice Updated" &&
            updateRes.body?.student?.current_semester === 4 &&
            updateRes.body?.student?.phone === "9998887776",
            `Status: ${updateRes.status}, Body: ${JSON.stringify(updateRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 5 — ADMIN can activate/deactivate a student
        // ---------------------------------------------------------------------
        const deactivateRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/students/${createdStudent1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });

        const activateRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/students/${createdStudent1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "ACTIVE" }
        });

        assert(
            "TEST 5 — ADMIN can activate/deactivate a student",
            deactivateRes.status === 200 &&
            deactivateRes.body?.student?.status === "INACTIVE" &&
            activateRes.status === 200 &&
            activateRes.body?.student?.status === "ACTIVE",
            `Deactivate Status: ${deactivateRes.status}, Activate Status: ${activateRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 6 — Invalid student ID
        // ---------------------------------------------------------------------
        const invalidIdRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/not-a-number",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        const negativeIdRes = await makeRequest(port, {
            method: "PUT",
            path: "/api/students/-5",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { first_name: "Negative" }
        });

        assert(
            "TEST 6 — Invalid student ID",
            invalidIdRes.status === 400 &&
            invalidIdRes.body?.success === false &&
            negativeIdRes.status === 400,
            `GET /students/abc: ${invalidIdRes.status}, PUT /students/-5: ${negativeIdRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 7 — Non-existent student ID
        // ---------------------------------------------------------------------
        const nonExistentRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/999999",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 7 — Non-existent student ID",
            nonExistentRes.status === 404 &&
            nonExistentRes.body?.success === false,
            `Status: ${nonExistentRes.status}, Body: ${JSON.stringify(nonExistentRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 8 — Missing required field
        // ---------------------------------------------------------------------
        const missingFieldRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testStudent3UserId,
                // missing usn, first_name, course_id, current_semester
                status: "ACTIVE"
            }
        });

        assert(
            "TEST 8 — Missing required field",
            missingFieldRes.status === 400 &&
            missingFieldRes.body?.success === false,
            `Status: ${missingFieldRes.status}, Body: ${JSON.stringify(missingFieldRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 9 — Invalid user_id
        // ---------------------------------------------------------------------
        const invalidUserRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: 9999999, // User does not exist
                usn: `USN-INV-USR-${runId.toString().slice(-4)}`,
                first_name: "NoUser",
                course_id: testCourseId,
                current_semester: 1
            }
        });

        assert(
            "TEST 9 — Invalid user_id",
            invalidUserRes.status === 400 &&
            invalidUserRes.body?.success === false,
            `Status: ${invalidUserRes.status}, Body: ${JSON.stringify(invalidUserRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 10 — Invalid course_id
        // ---------------------------------------------------------------------
        const invalidCourseRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testStudent3UserId,
                usn: `USN-INV-CRS-${runId.toString().slice(-4)}`,
                first_name: "NoCourse",
                course_id: 9999999, // Course does not exist
                current_semester: 1
            }
        });

        assert(
            "TEST 10 — Invalid course_id",
            invalidCourseRes.status === 400 &&
            invalidCourseRes.body?.success === false,
            `Status: ${invalidCourseRes.status}, Body: ${JSON.stringify(invalidCourseRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 11 — Duplicate user_id
        // ---------------------------------------------------------------------
        const duplicateUserRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testStudent1UserId, // Already used by student 1
                usn: `USN-DUP-U-${runId.toString().slice(-4)}`,
                first_name: "DuplicateUser",
                course_id: testCourseId,
                current_semester: 1
            }
        });

        assert(
            "TEST 11 — Duplicate user_id",
            duplicateUserRes.status === 409 &&
            duplicateUserRes.body?.success === false,
            `Status: ${duplicateUserRes.status}, Body: ${JSON.stringify(duplicateUserRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 12 — Duplicate USN
        // ---------------------------------------------------------------------
        const duplicateUsnRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testStudent3UserId,
                usn: testUsn1, // Already used by student 1
                first_name: "DuplicateUsn",
                course_id: testCourseId,
                current_semester: 1
            }
        });

        assert(
            "TEST 12 — Duplicate USN",
            duplicateUsnRes.status === 409 &&
            duplicateUsnRes.body?.success === false,
            `Status: ${duplicateUsnRes.status}, Body: ${JSON.stringify(duplicateUsnRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 13 — Invalid status
        // ---------------------------------------------------------------------
        const invalidStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/students/${createdStudent1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "SUSPENDED" } // Not in ACTIVE, INACTIVE
        });

        assert(
            "TEST 13 — Invalid status",
            invalidStatusRes.status === 400 &&
            invalidStatusRes.body?.success === false,
            `Status: ${invalidStatusRes.status}, Body: ${JSON.stringify(invalidStatusRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 14 — No authentication → 401
        // ---------------------------------------------------------------------
        const noAuthRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students"
        });

        assert(
            "TEST 14 — No authentication → 401",
            noAuthRes.status === 401 &&
            noAuthRes.body?.success === false,
            `Status: ${noAuthRes.status}, Body: ${JSON.stringify(noAuthRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 15 — Malformed JWT → 401
        // ---------------------------------------------------------------------
        const malformedJwtRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students",
            headers: { Authorization: "InvalidTokenFormatNoBearer" }
        });

        assert(
            "TEST 15 — Malformed JWT → 401",
            malformedJwtRes.status === 401 &&
            malformedJwtRes.body?.success === false,
            `Status: ${malformedJwtRes.status}, Body: ${JSON.stringify(malformedJwtRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 16 — Invalid JWT → 401
        // ---------------------------------------------------------------------
        const invalidJwtRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students",
            headers: { Authorization: "Bearer this.is.an.invalid.token.signature" }
        });

        assert(
            "TEST 16 — Invalid JWT → 401",
            invalidJwtRes.status === 401 &&
            invalidJwtRes.body?.success === false,
            `Status: ${invalidJwtRes.status}, Body: ${JSON.stringify(invalidJwtRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 17 — Unauthorized role → 403
        // (FACULTY cannot create students; STUDENT cannot list students)
        // ---------------------------------------------------------------------
        const facultyCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/students",
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: {
                user_id: testStudent3UserId,
                usn: `USN-FAC-CRE-${runId.toString().slice(-4)}`,
                first_name: "FacCreated",
                course_id: testCourseId,
                current_semester: 1
            }
        });

        const studentListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students",
            headers: { Authorization: `Bearer ${student1Token}` }
        });

        assert(
            "TEST 17 — Unauthorized role → 403",
            facultyCreateRes.status === 403 &&
            studentListRes.status === 403,
            `Faculty Create: ${facultyCreateRes.status}, Student List: ${studentListRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 18 — STUDENT cannot access another student's record
        // (Student 1 accessing Student 2's record returns 403;
        //  Student 1 accessing their own record returns 200)
        // ---------------------------------------------------------------------
        const crossAccessRes = await makeRequest(port, {
            method: "GET",
            path: `/api/students/${createdStudent2Id}`,
            headers: { Authorization: `Bearer ${student1Token}` }
        });

        const ownAccessRes = await makeRequest(port, {
            method: "GET",
            path: `/api/students/${createdStudent1Id}`,
            headers: { Authorization: `Bearer ${student1Token}` }
        });

        assert(
            "TEST 18 — STUDENT cannot access another student's record",
            crossAccessRes.status === 403 &&
            crossAccessRes.body?.success === false &&
            ownAccessRes.status === 200 &&
            ownAccessRes.body?.student?.student_id === createdStudent1Id,
            `Cross Access Status: ${crossAccessRes.status}, Own Access Status: ${ownAccessRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 19 — STUDENT cannot modify a student
        // ---------------------------------------------------------------------
        const studentModifyRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/students/${createdStudent1Id}`,
            headers: { Authorization: `Bearer ${student1Token}` },
            body: { first_name: "HackedName" }
        });

        assert(
            "TEST 19 — STUDENT cannot modify a student",
            studentModifyRes.status === 403 &&
            studentModifyRes.body?.success === false,
            `Status: ${studentModifyRes.status}, Body: ${JSON.stringify(studentModifyRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 20 — STUDENT cannot change student status
        // ---------------------------------------------------------------------
        const studentStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/students/${createdStudent1Id}/status`,
            headers: { Authorization: `Bearer ${student1Token}` },
            body: { status: "INACTIVE" }
        });

        assert(
            "TEST 20 — STUDENT cannot change student status",
            studentStatusRes.status === 403 &&
            studentStatusRes.body?.success === false,
            `Status: ${studentStatusRes.status}, Body: ${JSON.stringify(studentStatusRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 21 — Existing authentication tests still pass
        // ---------------------------------------------------------------------
        const loginRes = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: `p3_admin_${runId}@academic.test`,
                password: testPassword
            }
        });

        const meRes = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 21 — Existing authentication tests still pass",
            loginRes.status === 200 &&
            loginRes.body?.success === true &&
            loginRes.body?.token !== undefined &&
            meRes.status === 200 &&
            meRes.body?.user?.user_id === testAdminId,
            `Login: ${loginRes.status}, Me: ${meRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 22 — Existing User Management tests still pass
        // ---------------------------------------------------------------------
        const usersListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 22 — Existing User Management tests still pass",
            usersListRes.status === 200 &&
            usersListRes.body?.success === true &&
            Array.isArray(usersListRes.body?.users),
            `Status: ${usersListRes.status}, Body: ${JSON.stringify(usersListRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 23 — /api/test-db still works
        // ---------------------------------------------------------------------
        const dbTestRes = await makeRequest(port, {
            method: "GET",
            path: "/api/test-db"
        });

        assert(
            "TEST 23 — /api/test-db still works",
            dbTestRes.status === 200 &&
            dbTestRes.body?.success === true &&
            dbTestRes.body?.data?.length > 0,
            `Status: ${dbTestRes.status}, Body: ${JSON.stringify(dbTestRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 24 — Responses never expose password_hash
        // ---------------------------------------------------------------------
        const collectedBodies = [
            listRes.body,
            getRes.body,
            createRes.body,
            updateRes.body,
            deactivateRes.body,
            activateRes.body,
            ownAccessRes.body
        ];

        const hasPasswordLeak = collectedBodies.some((b) => containsPasswordHash(b));

        assert(
            "TEST 24 — Responses never expose password_hash",
            !hasPasswordLeak,
            "password_hash was found in one or more student API responses"
        );

        // ---------------------------------------------------------------------
        // TEST 25 — Database remains intact after testing
        // ---------------------------------------------------------------------
        const [dbCheck] = await db.query("SELECT 1 AS health");

        assert(
            "TEST 25 — Database remains intact after testing",
            dbCheck && dbCheck[0]?.health === 1,
            "Database connectivity check failed"
        );

        // =====================================================================
        // GET /api/students/me — Self-Profile Endpoint Tests (Phase 19.2 Fix)
        // =====================================================================

        // ---------------------------------------------------------------------
        // TEST 26 — Unauthenticated GET /api/students/me → 401
        // ---------------------------------------------------------------------
        const meNoAuthRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/me"
        });

        assert(
            "TEST 26 — Unauthenticated GET /api/students/me → 401",
            meNoAuthRes.status === 401 &&
            meNoAuthRes.body?.success === false,
            `Status: ${meNoAuthRes.status}, Body: ${JSON.stringify(meNoAuthRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 27 — ADMIN attempting GET /api/students/me → 403 (STUDENT-only)
        // ---------------------------------------------------------------------
        const meAdminRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/me",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 27 — ADMIN attempting GET /api/students/me → 403 (STUDENT role only)",
            meAdminRes.status === 403 &&
            meAdminRes.body?.success === false,
            `Status: ${meAdminRes.status}, Body: ${JSON.stringify(meAdminRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 28 — FACULTY attempting GET /api/students/me → 403 (STUDENT-only)
        // ---------------------------------------------------------------------
        const meFacultyRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/me",
            headers: { Authorization: `Bearer ${facultyToken}` }
        });

        assert(
            "TEST 28 — FACULTY attempting GET /api/students/me → 403 (STUDENT role only)",
            meFacultyRes.status === 403 &&
            meFacultyRes.body?.success === false,
            `Status: ${meFacultyRes.status}, Body: ${JSON.stringify(meFacultyRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 29 — STUDENT with valid profile → 200, returns own profile
        // ---------------------------------------------------------------------
        const meSelfRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/me",
            headers: { Authorization: `Bearer ${student1Token}` }
        });

        assert(
            "TEST 29 — STUDENT with valid profile → 200, returns own profile",
            meSelfRes.status === 200 &&
            meSelfRes.body?.success === true &&
            meSelfRes.body?.student?.student_id === createdStudent1Id &&
            meSelfRes.body?.student?.usn === testUsn1 &&
            meSelfRes.body?.student?.first_name === "Alice Updated",
            `Status: ${meSelfRes.status}, Body: ${JSON.stringify(meSelfRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 30 — /me response belongs to JWT user_id (student1 → student1's data)
        // ---------------------------------------------------------------------
        assert(
            "TEST 30 — /me profile belongs to authenticated JWT user_id",
            meSelfRes.status === 200 &&
            meSelfRes.body?.student?.user_id === testStudent1UserId,
            `Expected user_id=${testStudent1UserId}, got user_id=${meSelfRes.body?.student?.user_id}`
        );

        // ---------------------------------------------------------------------
        // TEST 31 — /me response does not expose password_hash
        // ---------------------------------------------------------------------
        assert(
            "TEST 31 — GET /api/students/me does not expose password_hash",
            !containsPasswordHash(meSelfRes.body),
            "password_hash was found in /api/students/me response"
        );

        // ---------------------------------------------------------------------
        // TEST 32 — STUDENT without a linked student profile → 403
        // (student2Token user exists as STUDENT but has no students row)
        // We use student3 user which was created as STUDENT but never had a students record
        // ---------------------------------------------------------------------
        const student3Token = generateToken({ user_id: testStudent3UserId, role: "STUDENT" });
        const meNoProfileRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students/me",
            headers: { Authorization: `Bearer ${student3Token}` }
        });

        assert(
            "TEST 32 — STUDENT with no linked student profile → 403",
            meNoProfileRes.status === 403 &&
            meNoProfileRes.body?.success === false,
            `Status: ${meNoProfileRes.status}, Body: ${JSON.stringify(meNoProfileRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 33 — Existing GET /api/students/:id behaviour remains unchanged
        // (student1 accessing own record by ID still works alongside /me)
        // ---------------------------------------------------------------------
        const existingByIdRes = await makeRequest(port, {
            method: "GET",
            path: `/api/students/${createdStudent1Id}`,
            headers: { Authorization: `Bearer ${student1Token}` }
        });

        assert(
            "TEST 33 — Existing GET /api/students/:id unaffected by /me route",
            existingByIdRes.status === 200 &&
            existingByIdRes.body?.success === true &&
            existingByIdRes.body?.student?.student_id === createdStudent1Id,
            `Status: ${existingByIdRes.status}, Body: ${JSON.stringify(existingByIdRes.body)}`
        );

    } catch (err) {
        console.error("[CRITICAL ERROR] Test suite encountered an exception:", err);
        failedCount++;
    } finally {
        // Safe, non-destructive cleanup: only delete test records created during this run
        // Follow reverse foreign-key dependency order
        if (testCreatedStudentIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM students WHERE student_id IN (${testCreatedStudentIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup students error:", err.message);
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

        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        await db.end();

        console.log("==================================================");
        console.log(`PHASE 3 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase3Tests();
