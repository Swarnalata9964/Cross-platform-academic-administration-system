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

const runAllPhase5Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 5 SUBJECT MANAGEMENT VERIFICATION TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track created IDs for safe teardown
    const testCreatedSubjectIds = [];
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

        // 2. Setup prerequisite course if not already present
        const [existingCourses] = await db.query(
            "SELECT course_id FROM courses WHERE status = 'ACTIVE' LIMIT 1"
        );

        let testCourseId;
        if (existingCourses.length > 0) {
            testCourseId = existingCourses[0].course_id;
        } else {
            const [existingDepts] = await db.query(
                "SELECT department_id FROM departments WHERE status = 'ACTIVE' LIMIT 1"
            );
            let deptId;
            if (existingDepts.length > 0) {
                deptId = existingDepts[0].department_id;
            } else {
                const [deptRes] = await db.query(
                    "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
                    [`Subj Dept ${runId}`, `SD_${runId.toString().slice(-6)}`]
                );
                deptId = deptRes.insertId;
                testCreatedDepartmentIds.push(deptId);
            }

            const [courseRes] = await db.query(
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, 2, 'ACTIVE')",
                [deptId, `Subj Course ${runId}`, `SC_${runId.toString().slice(-6)}`]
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
            [`p5_admin_${runId}@academic.test`, testHash]
        );
        const testAdminId = adminRes.insertId;
        testCreatedUserIds.push(testAdminId);
        const adminToken = generateToken({ user_id: testAdminId, role: "ADMIN" });

        // B. FACULTY User
        const [facultyRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p5_faculty_${runId}@academic.test`, testHash]
        );
        const testFacultyUserId = facultyRes.insertId;
        testCreatedUserIds.push(testFacultyUserId);
        const facultyToken = generateToken({ user_id: testFacultyUserId, role: "FACULTY" });

        // C. STUDENT User
        const [studentRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p5_student_${runId}@academic.test`, testHash]
        );
        const testStudentUserId = studentRes.insertId;
        testCreatedUserIds.push(testStudentUserId);
        const studentToken = generateToken({ user_id: testStudentUserId, role: "STUDENT" });

        const testSubCode1 = `SUB-${runId.toString().slice(-6)}-1`;
        const testSubCode2 = `SUB-${runId.toString().slice(-6)}-2`;

        let createdSubject1Id;
        let createdSubject2Id;

        // ---------------------------------------------------------------------
        // TEST 3 — ADMIN can create a subject
        // (Created first so subsequent read/update tests have live test records)
        // ---------------------------------------------------------------------
        const createRes = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                course_id: testCourseId,
                subject_code: testSubCode1,
                subject_name: "Advanced Database Architecture",
                semester: 2,
                credits: 4,
                status: "ACTIVE"
            }
        });

        createdSubject1Id = createRes.body?.subject?.subject_id;
        if (createdSubject1Id) {
            testCreatedSubjectIds.push(createdSubject1Id);
        }

        assert(
            "TEST 3 — ADMIN can create a subject",
            createRes.status === 201 &&
            createRes.body?.success === true &&
            createdSubject1Id !== undefined &&
            createRes.body?.subject?.subject_code === testSubCode1 &&
            createRes.body?.subject?.subject_name === "Advanced Database Architecture" &&
            createRes.body?.subject?.semester === 2 &&
            createRes.body?.subject?.credits === 4 &&
            createRes.body?.subject?.status === "ACTIVE",
            `Status: ${createRes.status}, Body: ${JSON.stringify(createRes.body)}`
        );

        // Create second subject for multi-record checks
        const createRes2 = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                course_id: testCourseId,
                subject_code: testSubCode2,
                subject_name: "Distributed Systems",
                semester: 3,
                credits: 3,
                status: "ACTIVE"
            }
        });
        createdSubject2Id = createRes2.body?.subject?.subject_id;
        if (createdSubject2Id) {
            testCreatedSubjectIds.push(createdSubject2Id);
        }

        // ---------------------------------------------------------------------
        // TEST 1 — ADMIN can list subjects
        // ---------------------------------------------------------------------
        const listRes = await makeRequest(port, {
            method: "GET",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 1 — ADMIN can list subjects",
            listRes.status === 200 &&
            listRes.body?.success === true &&
            Array.isArray(listRes.body?.subjects) &&
            listRes.body?.count >= 2,
            `Status: ${listRes.status}, Body: ${JSON.stringify(listRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 2 — ADMIN can get a subject
        // ---------------------------------------------------------------------
        const getRes = await makeRequest(port, {
            method: "GET",
            path: `/api/subjects/${createdSubject1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 2 — ADMIN can get a subject",
            getRes.status === 200 &&
            getRes.body?.success === true &&
            getRes.body?.subject?.subject_id === createdSubject1Id &&
            getRes.body?.subject?.subject_code === testSubCode1 &&
            getRes.body?.subject?.subject_name === "Advanced Database Architecture",
            `Status: ${getRes.status}, Body: ${JSON.stringify(getRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 4 — ADMIN can update a subject
        // ---------------------------------------------------------------------
        const updateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/subjects/${createdSubject1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                subject_name: "Advanced Database Architecture & Design",
                credits: 5
            }
        });

        assert(
            "TEST 4 — ADMIN can update a subject",
            updateRes.status === 200 &&
            updateRes.body?.success === true &&
            updateRes.body?.subject?.subject_name === "Advanced Database Architecture & Design" &&
            updateRes.body?.subject?.credits === 5,
            `Status: ${updateRes.status}, Body: ${JSON.stringify(updateRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 5 — ADMIN can activate/deactivate a subject
        // ---------------------------------------------------------------------
        const deactivateRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/subjects/${createdSubject1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });

        const activateRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/subjects/${createdSubject1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "ACTIVE" }
        });

        assert(
            "TEST 5 — ADMIN can activate/deactivate a subject",
            deactivateRes.status === 200 &&
            deactivateRes.body?.subject?.status === "INACTIVE" &&
            activateRes.status === 200 &&
            activateRes.body?.subject?.status === "ACTIVE",
            `Deactivate: ${deactivateRes.status}, Activate: ${activateRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 6 — Invalid subject ID
        // ---------------------------------------------------------------------
        const invalidIdRes = await makeRequest(port, {
            method: "GET",
            path: "/api/subjects/not-a-number",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        const negativeIdRes = await makeRequest(port, {
            method: "PUT",
            path: "/api/subjects/-9",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { subject_name: "Negative ID" }
        });

        assert(
            "TEST 6 — Invalid subject ID",
            invalidIdRes.status === 400 &&
            invalidIdRes.body?.success === false &&
            negativeIdRes.status === 400,
            `GET /subjects/abc: ${invalidIdRes.status}, PUT /subjects/-9: ${negativeIdRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 7 — Nonexistent subject ID
        // ---------------------------------------------------------------------
        const nonExistentRes = await makeRequest(port, {
            method: "GET",
            path: "/api/subjects/999999",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 7 — Nonexistent subject ID",
            nonExistentRes.status === 404 &&
            nonExistentRes.body?.success === false,
            `Status: ${nonExistentRes.status}, Body: ${JSON.stringify(nonExistentRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 8 — Missing required field
        // ---------------------------------------------------------------------
        const missingFieldRes = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                course_id: testCourseId,
                // missing subject_code, subject_name, semester, credits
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
        // TEST 9 — Invalid course_id
        // ---------------------------------------------------------------------
        const invalidCourseRes = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                course_id: 9999999, // Course does not exist
                subject_code: `SUB-INV-CRS-${runId.toString().slice(-4)}`,
                subject_name: "No Course Subject",
                semester: 1,
                credits: 3
            }
        });

        assert(
            "TEST 9 — Invalid course_id",
            invalidCourseRes.status === 400 &&
            invalidCourseRes.body?.success === false,
            `Status: ${invalidCourseRes.status}, Body: ${JSON.stringify(invalidCourseRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 10 — Duplicate subject value according to schema constraints
        // ---------------------------------------------------------------------
        const duplicateCodeRes = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                course_id: testCourseId,
                subject_code: testSubCode1, // Already used by subject 1
                subject_name: "Duplicate Subject Code Test",
                semester: 1,
                credits: 3
            }
        });

        assert(
            "TEST 10 — Duplicate subject value according to schema constraints",
            duplicateCodeRes.status === 409 &&
            duplicateCodeRes.body?.success === false,
            `Status: ${duplicateCodeRes.status}, Body: ${JSON.stringify(duplicateCodeRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 11 — Invalid status
        // ---------------------------------------------------------------------
        const invalidStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/subjects/${createdSubject1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "DEPRECATED" } // Not in ACTIVE, INACTIVE
        });

        assert(
            "TEST 11 — Invalid status",
            invalidStatusRes.status === 400 &&
            invalidStatusRes.body?.success === false,
            `Status: ${invalidStatusRes.status}, Body: ${JSON.stringify(invalidStatusRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 12 — No authentication → 401
        // ---------------------------------------------------------------------
        const noAuthRes = await makeRequest(port, {
            method: "GET",
            path: "/api/subjects"
        });

        assert(
            "TEST 12 — No authentication → 401",
            noAuthRes.status === 401 &&
            noAuthRes.body?.success === false,
            `Status: ${noAuthRes.status}, Body: ${JSON.stringify(noAuthRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 13 — Malformed JWT → 401
        // ---------------------------------------------------------------------
        const malformedJwtRes = await makeRequest(port, {
            method: "GET",
            path: "/api/subjects",
            headers: { Authorization: "InvalidTokenFormatNoBearer" }
        });

        assert(
            "TEST 13 — Malformed JWT → 401",
            malformedJwtRes.status === 401 &&
            malformedJwtRes.body?.success === false,
            `Status: ${malformedJwtRes.status}, Body: ${JSON.stringify(malformedJwtRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 14 — Invalid JWT → 401
        // ---------------------------------------------------------------------
        const invalidJwtRes = await makeRequest(port, {
            method: "GET",
            path: "/api/subjects",
            headers: { Authorization: "Bearer this.is.an.invalid.token.signature" }
        });

        assert(
            "TEST 14 — Invalid JWT → 401",
            invalidJwtRes.status === 401 &&
            invalidJwtRes.body?.success === false,
            `Status: ${invalidJwtRes.status}, Body: ${JSON.stringify(invalidJwtRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 15 — FACULTY unauthorized administration → 403
        // (FACULTY cannot create, update, or change status of subjects)
        // ---------------------------------------------------------------------
        const facultyCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: {
                course_id: testCourseId,
                subject_code: `SUB-FAC-CRE-${runId.toString().slice(-4)}`,
                subject_name: "Fac Created",
                semester: 1,
                credits: 3
            }
        });

        const facultyUpdateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/subjects/${createdSubject1Id}`,
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { subject_name: "Fac Hacked Name" }
        });

        const facultyStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/subjects/${createdSubject1Id}/status`,
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { status: "INACTIVE" }
        });

        assert(
            "TEST 15 — FACULTY unauthorized administration → 403",
            facultyCreateRes.status === 403 &&
            facultyCreateRes.body?.success === false &&
            facultyUpdateRes.status === 403 &&
            facultyUpdateRes.body?.success === false &&
            facultyStatusRes.status === 403 &&
            facultyStatusRes.body?.success === false,
            `Create: ${facultyCreateRes.status}, Update: ${facultyUpdateRes.status}, Status: ${facultyStatusRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 16 — STUDENT unauthorized administration → 403
        // (STUDENT cannot create, update, or change status of subjects)
        // ---------------------------------------------------------------------
        const studentCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/subjects",
            headers: { Authorization: `Bearer ${studentToken}` },
            body: {
                course_id: testCourseId,
                subject_code: `SUB-STU-CRE-${runId.toString().slice(-4)}`,
                subject_name: "Stu Created",
                semester: 1,
                credits: 3
            }
        });

        const studentUpdateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/subjects/${createdSubject1Id}`,
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { subject_name: "Stu Hacked Name" }
        });

        const studentStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/subjects/${createdSubject1Id}/status`,
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { status: "INACTIVE" }
        });

        assert(
            "TEST 16 — STUDENT unauthorized administration → 403",
            studentCreateRes.status === 403 &&
            studentCreateRes.body?.success === false &&
            studentUpdateRes.status === 403 &&
            studentUpdateRes.body?.success === false &&
            studentStatusRes.status === 403 &&
            studentStatusRes.body?.success === false,
            `Create: ${studentCreateRes.status}, Update: ${studentUpdateRes.status}, Status: ${studentStatusRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 17 — Existing authentication tests still pass
        // ---------------------------------------------------------------------
        const loginRes = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: `p5_admin_${runId}@academic.test`,
                password: testPassword
            }
        });

        const meRes = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 17 — Existing authentication tests still pass",
            loginRes.status === 200 &&
            loginRes.body?.success === true &&
            loginRes.body?.token !== undefined &&
            meRes.status === 200 &&
            meRes.body?.user?.user_id === testAdminId,
            `Login: ${loginRes.status}, Me: ${meRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 18 — Existing User Management tests still pass
        // ---------------------------------------------------------------------
        const usersListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 18 — Existing User Management tests still pass",
            usersListRes.status === 200 &&
            usersListRes.body?.success === true &&
            Array.isArray(usersListRes.body?.users),
            `Status: ${usersListRes.status}, Body: ${JSON.stringify(usersListRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 19 — Existing Student Management tests still pass
        // ---------------------------------------------------------------------
        const studentsListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 19 — Existing Student Management tests still pass",
            studentsListRes.status === 200 &&
            studentsListRes.body?.success === true &&
            Array.isArray(studentsListRes.body?.students),
            `Status: ${studentsListRes.status}, Body: ${JSON.stringify(studentsListRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 20 — Existing Faculty Management tests still pass
        // ---------------------------------------------------------------------
        const facultyListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 20 — Existing Faculty Management tests still pass",
            facultyListRes.status === 200 &&
            facultyListRes.body?.success === true &&
            Array.isArray(facultyListRes.body?.faculty),
            `Status: ${facultyListRes.status}, Body: ${JSON.stringify(facultyListRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 21 — /api/test-db still works
        // ---------------------------------------------------------------------
        const dbTestRes = await makeRequest(port, {
            method: "GET",
            path: "/api/test-db"
        });

        assert(
            "TEST 21 — /api/test-db still works",
            dbTestRes.status === 200 &&
            dbTestRes.body?.success === true &&
            dbTestRes.body?.data?.length > 0,
            `Status: ${dbTestRes.status}, Body: ${JSON.stringify(dbTestRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 22 — Responses do not expose password_hash
        // ---------------------------------------------------------------------
        const collectedBodies = [
            listRes.body,
            getRes.body,
            createRes.body,
            updateRes.body,
            deactivateRes.body,
            activateRes.body
        ];

        const hasPasswordLeak = collectedBodies.some((b) => containsPasswordHash(b));

        assert(
            "TEST 22 — Responses do not expose password_hash",
            !hasPasswordLeak,
            "password_hash was found in one or more subject API responses"
        );

        // ---------------------------------------------------------------------
        // TEST 23 — Database remains intact after testing
        // ---------------------------------------------------------------------
        const [dbCheck] = await db.query("SELECT 1 AS health");

        assert(
            "TEST 23 — Database remains intact after testing",
            dbCheck && dbCheck[0]?.health === 1,
            "Database connectivity check failed"
        );

    } catch (err) {
        console.error("[CRITICAL ERROR] Test suite encountered an exception:", err);
        failedCount++;
    } finally {
        // Safe, non-destructive cleanup: only delete test records created during this run
        // Follow reverse foreign-key dependency order
        if (testCreatedSubjectIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM subjects WHERE subject_id IN (${testCreatedSubjectIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup subjects error:", err.message);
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
        console.log(`PHASE 5 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase5Tests();
