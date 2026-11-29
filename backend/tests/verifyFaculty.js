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

const runAllPhase4Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 4 FACULTY MANAGEMENT VERIFICATION TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track created IDs for safe teardown
    const testCreatedFacultyIds = [];
    const testCreatedUserIds = [];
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

        // 2. Setup prerequisite department if not already present
        const [existingDepts] = await db.query(
            "SELECT department_id FROM departments WHERE status = 'ACTIVE' LIMIT 1"
        );

        let testDepartmentId;
        if (existingDepts.length > 0) {
            testDepartmentId = existingDepts[0].department_id;
        } else {
            const [deptRes] = await db.query(
                "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
                [`Test Dept ${runId}`, `FD_${runId.toString().slice(-6)}`]
            );
            testDepartmentId = deptRes.insertId;
            testCreatedDepartmentIds.push(testDepartmentId);
        }

        // 3. Create dedicated test user accounts
        const testPassword = `TestPass_${crypto.randomBytes(4).toString("hex")}!`;
        const testHash = await bcrypt.hash(testPassword, 10);

        // A. ADMIN User
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p4_admin_${runId}@academic.test`, testHash]
        );
        const testAdminId = adminRes.insertId;
        testCreatedUserIds.push(testAdminId);
        const adminToken = generateToken({ user_id: testAdminId, role: "ADMIN" });

        // B. FACULTY User 1
        const [faculty1Res] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p4_faculty1_${runId}@academic.test`, testHash]
        );
        const testFaculty1UserId = faculty1Res.insertId;
        testCreatedUserIds.push(testFaculty1UserId);
        const facultyToken = generateToken({ user_id: testFaculty1UserId, role: "FACULTY" });

        // C. FACULTY User 2
        const [faculty2Res] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p4_faculty2_${runId}@academic.test`, testHash]
        );
        const testFaculty2UserId = faculty2Res.insertId;
        testCreatedUserIds.push(testFaculty2UserId);

        // D. Candidate Faculty User 3 (for duplicate checks)
        const [faculty3Res] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p4_faculty3_${runId}@academic.test`, testHash]
        );
        const testFaculty3UserId = faculty3Res.insertId;
        testCreatedUserIds.push(testFaculty3UserId);

        // E. STUDENT User
        const [studentRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p4_student_${runId}@academic.test`, testHash]
        );
        const testStudentUserId = studentRes.insertId;
        testCreatedUserIds.push(testStudentUserId);
        const studentToken = generateToken({ user_id: testStudentUserId, role: "STUDENT" });

        const testEmpId1 = `EMP-${runId.toString().slice(-6)}-1`;
        const testEmpId2 = `EMP-${runId.toString().slice(-6)}-2`;

        let createdFaculty1Id;
        let createdFaculty2Id;

        // ---------------------------------------------------------------------
        // TEST 3 — ADMIN can create faculty
        // (Created first so subsequent read/update tests have live test records)
        // ---------------------------------------------------------------------
        const createRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testFaculty1UserId,
                employee_id: testEmpId1,
                first_name: "Eleanor",
                last_name: "Vance",
                phone: "9876543210",
                department_id: testDepartmentId,
                designation: "Associate Professor",
                date_of_joining: "2023-08-15",
                status: "ACTIVE"
            }
        });

        createdFaculty1Id = createRes.body?.faculty?.faculty_id;
        if (createdFaculty1Id) {
            testCreatedFacultyIds.push(createdFaculty1Id);
        }

        assert(
            "TEST 3 — ADMIN can create faculty",
            createRes.status === 201 &&
            createRes.body?.success === true &&
            createdFaculty1Id !== undefined &&
            createRes.body?.faculty?.first_name === "Eleanor" &&
            createRes.body?.faculty?.employee_id === testEmpId1 &&
            createRes.body?.faculty?.designation === "Associate Professor" &&
            createRes.body?.faculty?.status === "ACTIVE",
            `Status: ${createRes.status}, Body: ${JSON.stringify(createRes.body)}`
        );

        // Create second faculty record for cross-record tests
        const createRes2 = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testFaculty2UserId,
                employee_id: testEmpId2,
                first_name: "Theodora",
                last_name: "Crain",
                department_id: testDepartmentId,
                designation: "Assistant Professor",
                status: "ACTIVE"
            }
        });
        createdFaculty2Id = createRes2.body?.faculty?.faculty_id;
        if (createdFaculty2Id) {
            testCreatedFacultyIds.push(createdFaculty2Id);
        }

        // ---------------------------------------------------------------------
        // TEST 1 — ADMIN can list faculty
        // ---------------------------------------------------------------------
        const listRes = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 1 — ADMIN can list faculty",
            listRes.status === 200 &&
            listRes.body?.success === true &&
            Array.isArray(listRes.body?.faculty) &&
            listRes.body?.count >= 2,
            `Status: ${listRes.status}, Body: ${JSON.stringify(listRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 2 — ADMIN can get faculty
        // ---------------------------------------------------------------------
        const getRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty/${createdFaculty1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 2 — ADMIN can get faculty",
            getRes.status === 200 &&
            getRes.body?.success === true &&
            getRes.body?.faculty?.faculty_id === createdFaculty1Id &&
            getRes.body?.faculty?.employee_id === testEmpId1 &&
            getRes.body?.faculty?.first_name === "Eleanor",
            `Status: ${getRes.status}, Body: ${JSON.stringify(getRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 4 — ADMIN can update faculty
        // ---------------------------------------------------------------------
        const updateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty/${createdFaculty1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                first_name: "Eleanor Updated",
                designation: "Professor",
                phone: "9998887776"
            }
        });

        assert(
            "TEST 4 — ADMIN can update faculty",
            updateRes.status === 200 &&
            updateRes.body?.success === true &&
            updateRes.body?.faculty?.first_name === "Eleanor Updated" &&
            updateRes.body?.faculty?.designation === "Professor" &&
            updateRes.body?.faculty?.phone === "9998887776",
            `Status: ${updateRes.status}, Body: ${JSON.stringify(updateRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 5 — ADMIN can activate/deactivate faculty
        // ---------------------------------------------------------------------
        const deactivateRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty/${createdFaculty1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });

        const activateRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty/${createdFaculty1Id}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "ACTIVE" }
        });

        assert(
            "TEST 5 — ADMIN can activate/deactivate faculty",
            deactivateRes.status === 200 &&
            deactivateRes.body?.faculty?.status === "INACTIVE" &&
            activateRes.status === 200 &&
            activateRes.body?.faculty?.status === "ACTIVE",
            `Deactivate Status: ${deactivateRes.status}, Activate Status: ${activateRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 6 — Invalid faculty ID
        // ---------------------------------------------------------------------
        const invalidIdRes = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty/not-a-number",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        const negativeIdRes = await makeRequest(port, {
            method: "PUT",
            path: "/api/faculty/-5",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { first_name: "Negative" }
        });

        assert(
            "TEST 6 — Invalid faculty ID",
            invalidIdRes.status === 400 &&
            invalidIdRes.body?.success === false &&
            negativeIdRes.status === 400,
            `GET /faculty/abc: ${invalidIdRes.status}, PUT /faculty/-5: ${negativeIdRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 7 — Non-existent faculty ID
        // ---------------------------------------------------------------------
        const nonExistentRes = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty/999999",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 7 — Non-existent faculty ID",
            nonExistentRes.status === 404 &&
            nonExistentRes.body?.success === false,
            `Status: ${nonExistentRes.status}, Body: ${JSON.stringify(nonExistentRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 8 — Missing required field
        // ---------------------------------------------------------------------
        const missingFieldRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testFaculty3UserId,
                // missing employee_id, first_name, department_id, designation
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
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: 9999999, // User does not exist
                employee_id: `EMP-INV-USR-${runId.toString().slice(-4)}`,
                first_name: "NoUser",
                department_id: testDepartmentId,
                designation: "Assistant Professor"
            }
        });

        assert(
            "TEST 9 — Invalid user_id",
            invalidUserRes.status === 400 &&
            invalidUserRes.body?.success === false,
            `Status: ${invalidUserRes.status}, Body: ${JSON.stringify(invalidUserRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 10 — Invalid department_id
        // ---------------------------------------------------------------------
        const invalidDeptRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testFaculty3UserId,
                employee_id: `EMP-INV-DPT-${runId.toString().slice(-4)}`,
                first_name: "NoDept",
                department_id: 9999999, // Department does not exist
                designation: "Assistant Professor"
            }
        });

        assert(
            "TEST 10 — Invalid department_id",
            invalidDeptRes.status === 400 &&
            invalidDeptRes.body?.success === false,
            `Status: ${invalidDeptRes.status}, Body: ${JSON.stringify(invalidDeptRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 11 — Duplicate user_id
        // ---------------------------------------------------------------------
        const duplicateUserRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testFaculty1UserId, // Already used by faculty 1
                employee_id: `EMP-DUP-U-${runId.toString().slice(-4)}`,
                first_name: "DuplicateUser",
                department_id: testDepartmentId,
                designation: "Assistant Professor"
            }
        });

        assert(
            "TEST 11 — Duplicate user_id",
            duplicateUserRes.status === 409 &&
            duplicateUserRes.body?.success === false,
            `Status: ${duplicateUserRes.status}, Body: ${JSON.stringify(duplicateUserRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 12 — Duplicate employee_id
        // ---------------------------------------------------------------------
        const duplicateEmpIdRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                user_id: testFaculty3UserId,
                employee_id: testEmpId1, // Already used by faculty 1
                first_name: "DuplicateEmpId",
                department_id: testDepartmentId,
                designation: "Assistant Professor"
            }
        });

        assert(
            "TEST 12 — Duplicate employee_id",
            duplicateEmpIdRes.status === 409 &&
            duplicateEmpIdRes.body?.success === false,
            `Status: ${duplicateEmpIdRes.status}, Body: ${JSON.stringify(duplicateEmpIdRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 13 — Invalid status
        // ---------------------------------------------------------------------
        const invalidStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty/${createdFaculty1Id}/status`,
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
            path: "/api/faculty"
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
            path: "/api/faculty",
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
            path: "/api/faculty",
            headers: { Authorization: "Bearer this.is.an.invalid.token.signature" }
        });

        assert(
            "TEST 16 — Invalid JWT → 401",
            invalidJwtRes.status === 401 &&
            invalidJwtRes.body?.success === false,
            `Status: ${invalidJwtRes.status}, Body: ${JSON.stringify(invalidJwtRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 17 — FACULTY cannot perform admin-only create/update/status operations
        // ---------------------------------------------------------------------
        const facultyCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: {
                user_id: testFaculty3UserId,
                employee_id: `EMP-FAC-CRE-${runId.toString().slice(-4)}`,
                first_name: "FacCreated",
                department_id: testDepartmentId,
                designation: "Lecturer"
            }
        });

        const facultyUpdateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty/${createdFaculty1Id}`,
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { first_name: "FacHackedName" }
        });

        const facultyStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty/${createdFaculty1Id}/status`,
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { status: "INACTIVE" }
        });

        assert(
            "TEST 17 — FACULTY cannot perform admin-only create/update/status operations",
            facultyCreateRes.status === 403 &&
            facultyCreateRes.body?.success === false &&
            facultyUpdateRes.status === 403 &&
            facultyUpdateRes.body?.success === false &&
            facultyStatusRes.status === 403 &&
            facultyStatusRes.body?.success === false,
            `Create: ${facultyCreateRes.status}, Update: ${facultyUpdateRes.status}, Status: ${facultyStatusRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 18 — STUDENT cannot perform admin-only faculty operations
        // ---------------------------------------------------------------------
        const studentCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty",
            headers: { Authorization: `Bearer ${studentToken}` },
            body: {
                user_id: testFaculty3UserId,
                employee_id: `EMP-STU-CRE-${runId.toString().slice(-4)}`,
                first_name: "StuCreated",
                department_id: testDepartmentId,
                designation: "Lecturer"
            }
        });

        const studentUpdateRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty/${createdFaculty1Id}`,
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { first_name: "StuHackedName" }
        });

        const studentStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty/${createdFaculty1Id}/status`,
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { status: "INACTIVE" }
        });

        assert(
            "TEST 18 — STUDENT cannot perform admin-only faculty operations",
            studentCreateRes.status === 403 &&
            studentCreateRes.body?.success === false &&
            studentUpdateRes.status === 403 &&
            studentUpdateRes.body?.success === false &&
            studentStatusRes.status === 403 &&
            studentStatusRes.body?.success === false,
            `Create: ${studentCreateRes.status}, Update: ${studentUpdateRes.status}, Status: ${studentStatusRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 19 — Existing authentication tests still pass
        // ---------------------------------------------------------------------
        const loginRes = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: `p4_admin_${runId}@academic.test`,
                password: testPassword
            }
        });

        const meRes = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 19 — Existing authentication tests still pass",
            loginRes.status === 200 &&
            loginRes.body?.success === true &&
            loginRes.body?.token !== undefined &&
            meRes.status === 200 &&
            meRes.body?.user?.user_id === testAdminId,
            `Login: ${loginRes.status}, Me: ${meRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 20 — Existing User Management tests still pass
        // ---------------------------------------------------------------------
        const usersListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 20 — Existing User Management tests still pass",
            usersListRes.status === 200 &&
            usersListRes.body?.success === true &&
            Array.isArray(usersListRes.body?.users),
            `Status: ${usersListRes.status}, Body: ${JSON.stringify(usersListRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 21 — Existing Student Management tests still pass
        // ---------------------------------------------------------------------
        const studentsListRes = await makeRequest(port, {
            method: "GET",
            path: "/api/students",
            headers: { Authorization: `Bearer ${adminToken}` }
        });

        assert(
            "TEST 21 — Existing Student Management tests still pass",
            studentsListRes.status === 200 &&
            studentsListRes.body?.success === true &&
            Array.isArray(studentsListRes.body?.students),
            `Status: ${studentsListRes.status}, Body: ${JSON.stringify(studentsListRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 22 — /api/test-db still works
        // ---------------------------------------------------------------------
        const dbTestRes = await makeRequest(port, {
            method: "GET",
            path: "/api/test-db"
        });

        assert(
            "TEST 22 — /api/test-db still works",
            dbTestRes.status === 200 &&
            dbTestRes.body?.success === true &&
            dbTestRes.body?.data?.length > 0,
            `Status: ${dbTestRes.status}, Body: ${JSON.stringify(dbTestRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 23 — Responses never expose password_hash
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
            "TEST 23 — Responses never expose password_hash",
            !hasPasswordLeak,
            "password_hash was found in one or more faculty API responses"
        );

        // ---------------------------------------------------------------------
        // TEST 24 — Database remains intact after testing
        // ---------------------------------------------------------------------
        const [dbCheck] = await db.query("SELECT 1 AS health");

        assert(
            "TEST 24 — Database remains intact after testing",
            dbCheck && dbCheck[0]?.health === 1,
            "Database connectivity check failed"
        );

    } catch (err) {
        console.error("[CRITICAL ERROR] Test suite encountered an exception:", err);
        failedCount++;
    } finally {
        // Safe, non-destructive cleanup: only delete test records created during this run
        // Follow reverse foreign-key dependency order
        if (testCreatedFacultyIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM faculty WHERE faculty_id IN (${testCreatedFacultyIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup faculty error:", err.message);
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
        console.log(`PHASE 4 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase4Tests();
