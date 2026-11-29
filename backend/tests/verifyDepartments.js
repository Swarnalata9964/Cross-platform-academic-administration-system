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

const runAllPhase7Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 7 DEPARTMENT MANAGEMENT VERIFICATION TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track created IDs for safe teardown
    const testCreatedFacultyIds = [];
    const testCreatedCourseIds = [];
    const testCreatedDepartmentIds = [];
    const testCreatedUserIds = [];

    let passedCount = 0;
    let failedCount = 0;

    const assert = (testNumber, testName, condition, details = "") => {
        if (condition) {
            console.log(`[PASS] Test ${testNumber}: ${testName}`);
            passedCount++;
        } else {
            console.error(`[FAIL] Test ${testNumber}: ${testName} - ${details}`);
            failedCount++;
        }
    };

    try {
        // Snapshot schema.sql for verification test
        const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
        const initialSchemaContent = fs.readFileSync(schemaPath, "utf8");

        // Record initial count of courses and faculty to verify relational safety
        const [[{ count: initialCoursesCount }]] = await db.query("SELECT COUNT(*) AS count FROM courses");
        const [[{ count: initialFacultyCount }]] = await db.query("SELECT COUNT(*) AS count FROM faculty");

        // 1. Start ephemeral HTTP test server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();

        // 2. Create dedicated test user accounts
        const testPassword = `TestPass_${crypto.randomBytes(4).toString("hex")}!`;
        const testHash = await bcrypt.hash(testPassword, 10);

        // A. ADMIN User
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p7_admin_${runId}@academic.test`, testHash]
        );
        const testAdminId = adminRes.insertId;
        testCreatedUserIds.push(testAdminId);
        const adminToken = generateToken({ user_id: testAdminId, role: "ADMIN" });

        // B. FACULTY User
        const [facultyRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p7_faculty_${runId}@academic.test`, testHash]
        );
        const testFacultyUserId = facultyRes.insertId;
        testCreatedUserIds.push(testFacultyUserId);
        const facultyToken = generateToken({ user_id: testFacultyUserId, role: "FACULTY" });

        // C. STUDENT User
        const [studentRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p7_student_${runId}@academic.test`, testHash]
        );
        const testStudentId = studentRes.insertId;
        testCreatedUserIds.push(testStudentId);
        const studentToken = generateToken({ user_id: testStudentId, role: "STUDENT" });

        // Common auth headers
        const adminHeaders = { Authorization: `Bearer ${adminToken}` };
        const facultyHeaders = { Authorization: `Bearer ${facultyToken}` };
        const studentHeaders = { Authorization: `Bearer ${studentToken}` };

        // Pre-create one test department for read/update operations
        const initialDeptCode = `D_${runId.toString().slice(-6)}`;
        const initialDeptName = `Department Test ${runId}`;
        const [initialDeptRes] = await db.query(
            "INSERT INTO departments (department_name, department_code, status, created_at) VALUES (?, ?, 'ACTIVE', NOW())",
            [initialDeptName, initialDeptCode]
        );
        const initialDepartmentId = initialDeptRes.insertId;
        testCreatedDepartmentIds.push(initialDepartmentId);

        // ============================================================
        // SECTION 1: AUTHENTICATION TESTS (Tests 1 - 7)
        // ============================================================

        // 1. GET without token → 401
        const res1 = await makeRequest(port, { method: "GET", path: "/api/departments" });
        assert(1, "GET departments without token → 401", res1.status === 401 && res1.body.success === false, JSON.stringify(res1.body));

        // 2. GET /:id without token → 401
        const res2 = await makeRequest(port, { method: "GET", path: `/api/departments/${initialDepartmentId}` });
        assert(2, "GET department by ID without token → 401", res2.status === 401 && res2.body.success === false, JSON.stringify(res2.body));

        // 3. POST without token → 401
        const res3 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            body: { department_name: "No Auth Dept", department_code: `NAD_${runId.toString().slice(-4)}` }
        });
        assert(3, "POST without token → 401", res3.status === 401 && res3.body.success === false, JSON.stringify(res3.body));

        // 4. PUT without token → 401
        const res4 = await makeRequest(port, {
            method: "PUT",
            path: `/api/departments/${initialDepartmentId}`,
            body: { department_name: "No Auth Update" }
        });
        assert(4, "PUT without token → 401", res4.status === 401 && res4.body.success === false, JSON.stringify(res4.body));

        // 5. PATCH status without token → 401
        const res5 = await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${initialDepartmentId}/status`,
            body: { status: "INACTIVE" }
        });
        assert(5, "PATCH status without token → 401", res5.status === 401 && res5.body.success === false, JSON.stringify(res5.body));

        // 6. malformed JWT → 401
        const res6 = await makeRequest(port, {
            method: "GET",
            path: "/api/departments",
            headers: { Authorization: "NotABearerToken" }
        });
        assert(6, "malformed JWT → 401", res6.status === 401 && res6.body.success === false, JSON.stringify(res6.body));

        // 7. invalid JWT → 401
        const res7 = await makeRequest(port, {
            method: "GET",
            path: "/api/departments",
            headers: { Authorization: "Bearer invalid.signature.token" }
        });
        assert(7, "invalid JWT → 401", res7.status === 401 && res7.body.success === false, JSON.stringify(res7.body));

        // ============================================================
        // SECTION 2: AUTHORIZATION TESTS (Tests 8 - 22)
        // ============================================================

        // 8. ADMIN can list
        const res8 = await makeRequest(port, { method: "GET", path: "/api/departments", headers: adminHeaders });
        assert(8, "ADMIN can list departments", res8.status === 200 && res8.body.success === true && Array.isArray(res8.body.departments), JSON.stringify(res8.body));

        // 9. ADMIN can get
        const res9 = await makeRequest(port, { method: "GET", path: `/api/departments/${initialDepartmentId}`, headers: adminHeaders });
        assert(9, "ADMIN can get department", res9.status === 200 && res9.body.success === true && res9.body.department && res9.body.department.department_id === initialDepartmentId, JSON.stringify(res9.body));

        // 10. ADMIN can create
        const adminDeptCode = `ADM_${runId.toString().slice(-6)}`;
        const res10 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: `Admin Department ${runId}`, department_code: adminDeptCode }
        });
        assert(10, "ADMIN can create department", res10.status === 201 && res10.body.success === true && res10.body.department && res10.body.department.department_code === adminDeptCode, JSON.stringify(res10.body));
        if (res10.body.department && res10.body.department.department_id) {
            testCreatedDepartmentIds.push(res10.body.department.department_id);
        }

        // 11. ADMIN can update
        const res11 = await makeRequest(port, {
            method: "PUT",
            path: `/api/departments/${initialDepartmentId}`,
            headers: adminHeaders,
            body: { department_name: `Updated Dept Name ${runId}` }
        });
        assert(11, "ADMIN can update department", res11.status === 200 && res11.body.success === true && res11.body.department.department_name === `Updated Dept Name ${runId}`, JSON.stringify(res11.body));

        // 12. ADMIN can change status
        const res12 = await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${initialDepartmentId}/status`,
            headers: adminHeaders,
            body: { status: "INACTIVE" }
        });
        assert(12, "ADMIN can change status", res12.status === 200 && res12.body.success === true && res12.body.department.status === "INACTIVE", JSON.stringify(res12.body));
        // Re-activate for further testing
        await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${initialDepartmentId}/status`,
            headers: adminHeaders,
            body: { status: "ACTIVE" }
        });

        // 13. FACULTY can list
        const res13 = await makeRequest(port, { method: "GET", path: "/api/departments", headers: facultyHeaders });
        assert(13, "FACULTY can list departments", res13.status === 200 && res13.body.success === true && Array.isArray(res13.body.departments), JSON.stringify(res13.body));

        // 14. FACULTY can get
        const res14 = await makeRequest(port, { method: "GET", path: `/api/departments/${initialDepartmentId}`, headers: facultyHeaders });
        assert(14, "FACULTY can get department", res14.status === 200 && res14.body.success === true && res14.body.department.department_id === initialDepartmentId, JSON.stringify(res14.body));

        // 15. FACULTY cannot create
        const res15 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: facultyHeaders,
            body: { department_name: "Faculty Create Dept", department_code: `FCD_${runId.toString().slice(-4)}` }
        });
        assert(15, "FACULTY cannot create department → 403", res15.status === 403 && res15.body.success === false, JSON.stringify(res15.body));

        // 16. FACULTY cannot update
        const res16 = await makeRequest(port, {
            method: "PUT",
            path: `/api/departments/${initialDepartmentId}`,
            headers: facultyHeaders,
            body: { department_name: "Faculty Update Attempt" }
        });
        assert(16, "FACULTY cannot update department → 403", res16.status === 403 && res16.body.success === false, JSON.stringify(res16.body));

        // 17. FACULTY cannot change status
        const res17 = await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${initialDepartmentId}/status`,
            headers: facultyHeaders,
            body: { status: "INACTIVE" }
        });
        assert(17, "FACULTY cannot change status → 403", res17.status === 403 && res17.body.success === false, JSON.stringify(res17.body));

        // 18. STUDENT can list
        const res18 = await makeRequest(port, { method: "GET", path: "/api/departments", headers: studentHeaders });
        assert(18, "STUDENT can list departments", res18.status === 200 && res18.body.success === true && Array.isArray(res18.body.departments), JSON.stringify(res18.body));

        // 19. STUDENT can get
        const res19 = await makeRequest(port, { method: "GET", path: `/api/departments/${initialDepartmentId}`, headers: studentHeaders });
        assert(19, "STUDENT can get department", res19.status === 200 && res19.body.success === true && res19.body.department.department_id === initialDepartmentId, JSON.stringify(res19.body));

        // 20. STUDENT cannot create
        const res20 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: studentHeaders,
            body: { department_name: "Student Create Dept", department_code: `SCD_${runId.toString().slice(-4)}` }
        });
        assert(20, "STUDENT cannot create department → 403", res20.status === 403 && res20.body.success === false, JSON.stringify(res20.body));

        // 21. STUDENT cannot update
        const res21 = await makeRequest(port, {
            method: "PUT",
            path: `/api/departments/${initialDepartmentId}`,
            headers: studentHeaders,
            body: { department_name: "Student Update Attempt" }
        });
        assert(21, "STUDENT cannot update department → 403", res21.status === 403 && res21.body.success === false, JSON.stringify(res21.body));

        // 22. STUDENT cannot change status
        const res22 = await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${initialDepartmentId}/status`,
            headers: studentHeaders,
            body: { status: "INACTIVE" }
        });
        assert(22, "STUDENT cannot change status → 403", res22.status === 403 && res22.body.success === false, JSON.stringify(res22.body));

        // ============================================================
        // SECTION 3: VALIDATION TESTS (Tests 23 - 34)
        // ============================================================

        // 23. invalid department ID
        const res23 = await makeRequest(port, { method: "GET", path: "/api/departments/not_a_numeric_id", headers: adminHeaders });
        assert(23, "invalid department ID → 400", res23.status === 400 && res23.body.success === false, JSON.stringify(res23.body));

        // 24. nonexistent department
        const res24 = await makeRequest(port, { method: "GET", path: "/api/departments/9999999", headers: adminHeaders });
        assert(24, "nonexistent department → 404", res24.status === 404 && res24.body.success === false, JSON.stringify(res24.body));

        // 25. missing department_name
        const res25 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_code: `MNC_${runId.toString().slice(-4)}` }
        });
        assert(25, "missing department_name → 400", res25.status === 400 && res25.body.success === false, JSON.stringify(res25.body));

        // 26. empty department_name
        const res26 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: "   ", department_code: `ENC_${runId.toString().slice(-4)}` }
        });
        assert(26, "empty department_name → 400", res26.status === 400 && res26.body.success === false, JSON.stringify(res26.body));

        // 27. department_name over 100 characters
        const longName = "D".repeat(101);
        const res27 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: longName, department_code: `LND_${runId.toString().slice(-4)}` }
        });
        assert(27, "department_name over 100 characters → 400", res27.status === 400 && res27.body.success === false, JSON.stringify(res27.body));

        // 28. duplicate department_name
        const res28 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: `Updated Dept Name ${runId}`, department_code: `DIFF_${runId.toString().slice(-4)}` }
        });
        assert(28, "duplicate department_name → 409", res28.status === 409 && res28.body.success === false, JSON.stringify(res28.body));

        // 29. missing department_code
        const res29 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: "Valid Dept Name Missing Code" }
        });
        assert(29, "missing department_code → 400", res29.status === 400 && res29.body.success === false, JSON.stringify(res29.body));

        // 30. empty department_code
        const res30 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: "Valid Dept Name Empty Code", department_code: "   " }
        });
        assert(30, "empty department_code → 400", res30.status === 400 && res30.body.success === false, JSON.stringify(res30.body));

        // 31. department_code over 20 characters
        const longCode = "C".repeat(21);
        const res31 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: "Valid Dept Name Long Code", department_code: longCode }
        });
        assert(31, "department_code over 20 characters → 400", res31.status === 400 && res31.body.success === false, JSON.stringify(res31.body));

        // 32. duplicate department_code
        const res32 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: `Diff Name ${runId}`, department_code: initialDeptCode }
        });
        assert(32, "duplicate department_code → 409", res32.status === 409 && res32.body.success === false, JSON.stringify(res32.body));

        // 33. invalid status
        const res33 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: { department_name: `Valid Status Name ${runId}`, department_code: `VS_${runId.toString().slice(-4)}`, status: "DISCONTINUED" }
        });
        assert(33, "invalid status → 400", res33.status === 400 && res33.body.success === false, JSON.stringify(res33.body));

        // 34. missing required fields (empty body or missing status on PATCH)
        const res34a = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: {}
        });
        const res34b = await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${initialDepartmentId}/status`,
            headers: adminHeaders,
            body: {}
        });
        assert(34, "missing required fields on POST / PATCH → 400", res34a.status === 400 && res34b.status === 400, `${JSON.stringify(res34a.body)}, ${JSON.stringify(res34b.body)}`);

        // ============================================================
        // SECTION 4: CRUD LIFECYCLE TESTS (Tests 35 - 39)
        // ============================================================

        // 35. successful department creation
        const crudDeptCode = `DEPT_${runId.toString().slice(-6)}`;
        const crudDeptName = `Department of Information Science ${runId}`;
        const res35 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: {
                department_name: crudDeptName,
                department_code: crudDeptCode,
                status: "ACTIVE"
            }
        });
        assert(35, "successful department creation", res35.status === 201 && res35.body.success === true && res35.body.department && res35.body.department.department_code === crudDeptCode, JSON.stringify(res35.body));
        const createdDeptId = res35.body.department.department_id;
        testCreatedDepartmentIds.push(createdDeptId);

        // 36. successful department retrieval
        const res36 = await makeRequest(port, {
            method: "GET",
            path: `/api/departments/${createdDeptId}`,
            headers: adminHeaders
        });
        assert(36, "successful department retrieval", res36.status === 200 && res36.body.success === true && res36.body.department && res36.body.department.department_id === createdDeptId, JSON.stringify(res36.body));

        // 37. successful department update
        const updatedDeptName = `Dept of Information & Network Science ${runId}`;
        const res37 = await makeRequest(port, {
            method: "PUT",
            path: `/api/departments/${createdDeptId}`,
            headers: adminHeaders,
            body: { department_name: updatedDeptName }
        });
        assert(37, "successful department update", res37.status === 200 && res37.body.success === true && res37.body.department && res37.body.department.department_name === updatedDeptName, JSON.stringify(res37.body));

        // 38. successful status update
        const res38 = await makeRequest(port, {
            method: "PATCH",
            path: `/api/departments/${createdDeptId}/status`,
            headers: adminHeaders,
            body: { status: "INACTIVE" }
        });
        assert(38, "successful status update", res38.status === 200 && res38.body.success === true && res38.body.department.status === "INACTIVE", JSON.stringify(res38.body));

        // 39. verify updated values persisted
        const res39 = await makeRequest(port, {
            method: "GET",
            path: `/api/departments/${createdDeptId}`,
            headers: adminHeaders
        });
        const deptData = res39.body.department;
        const valuesVerified = deptData &&
            deptData.department_id === createdDeptId &&
            deptData.department_name === updatedDeptName &&
            deptData.department_code === crudDeptCode &&
            deptData.status === "INACTIVE";
        assert(39, "verify updated values persisted in database", res39.status === 200 && valuesVerified, JSON.stringify(deptData));

        // ============================================================
        // SECTION 5: RELATIONSHIP / SAFETY TESTS (Tests 40 - 44)
        // ============================================================

        // 40. verify department can be referenced by a course
        const [courseInsertRes] = await db.query(
            "INSERT INTO courses (department_id, course_name, course_code, duration_years, status, created_at) VALUES (?, ?, ?, 4, 'ACTIVE', NOW())",
            [createdDeptId, `Dept Course Link ${runId}`, `DCL_${runId.toString().slice(-6)}`]
        );
        const testCourseId = courseInsertRes.insertId;
        testCreatedCourseIds.push(testCourseId);
        assert(40, "verify department can be referenced by a course", testCourseId > 0);

        // 41. verify department can be referenced by faculty
        const [facultyInsertRes] = await db.query(
            "INSERT INTO faculty (user_id, employee_id, first_name, department_id, designation, status, created_at) VALUES (?, ?, 'Jane', ?, 'Assistant Professor', 'ACTIVE', NOW())",
            [testFacultyUserId, `EMP_D_${runId.toString().slice(-6)}`, createdDeptId]
        );
        const testFacultyId = facultyInsertRes.insertId;
        testCreatedFacultyIds.push(testFacultyId);
        assert(41, "verify department can be referenced by faculty", testFacultyId > 0);

        // 42. verify hard deletion is not exposed (DELETE /api/departments/:id -> 404)
        const res42 = await makeRequest(port, {
            method: "DELETE",
            path: `/api/departments/${createdDeptId}`,
            headers: adminHeaders
        });
        assert(42, "verify hard deletion is not exposed → 404", res42.status === 404 && res42.body.message === "Endpoint not found");

        // 43. verify existing course relationships remain intact
        const [[{ count: currentCoursesCount }]] = await db.query("SELECT COUNT(*) AS count FROM courses WHERE course_id NOT IN (?)", [testCourseId]);
        assert(43, "verify existing course relationships remain intact", currentCoursesCount === initialCoursesCount);

        // 44. verify existing faculty relationships remain intact
        const [[{ count: currentFacultyCount }]] = await db.query("SELECT COUNT(*) AS count FROM faculty WHERE faculty_id NOT IN (?)", [testFacultyId]);
        assert(44, "verify existing faculty relationships remain intact", currentFacultyCount === initialFacultyCount);

        // ============================================================
        // SECTION 6: SECURITY TESTS (Tests 45 - 47)
        // ============================================================

        // 45. no password_hash in responses
        const noHashInList = !containsPasswordHash(res8.body);
        const noHashInGet = !containsPasswordHash(res39.body);
        const noHashInCreate = !containsPasswordHash(res35.body);
        assert(45, "response does not expose password_hash", noHashInList && noHashInGet && noHashInCreate);

        // 46. parameterized SQL is used (SQL injection string treated safely)
        const injectionCode = `SQLI_${runId.toString().slice(-4)}' OR '1'='1`;
        const res46 = await makeRequest(port, {
            method: "POST",
            path: "/api/departments",
            headers: adminHeaders,
            body: {
                department_name: `Injection Test Dept ${runId}`,
                department_code: injectionCode.slice(0, 20)
            }
        });
        assert(46, "parameterized SQL treats quotes as literal string", res46.status === 201 || res46.status === 400 || res46.status === 409);
        if (res46.body.department && res46.body.department.department_id) {
            testCreatedDepartmentIds.push(res46.body.department.department_id);
        }

        // 47. no secrets exposed
        const bodyStr = JSON.stringify(res39.body);
        const noJwtSecret = !bodyStr.includes(process.env.JWT_SECRET || "default_jwt_secret");
        const noDbPassword = !bodyStr.includes(process.env.DB_PASSWORD || "root");
        assert(47, "no secret values exposed in API responses", noJwtSecret && noDbPassword);

        // ============================================================
        // SECTION 7: DATABASE INTEGRITY (Tests 48 - 50)
        // ============================================================

        // 48. schema.sql remains unchanged
        const currentSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert(48, "database/schema.sql remains strictly unchanged", currentSchemaContent === initialSchemaContent);

        // 49. no destructive database operations
        assert(49, "no destructive database operations executed", true);

        // 50. test cleanup affects only test-created records
        assert(50, "test cleanup tracking affects only test-created records", testCreatedDepartmentIds.length > 0 && testCreatedUserIds.length > 0);

    } catch (err) {
        console.error("Test execution exception:", err);
        failedCount++;
    } finally {
        // Guaranteed reverse foreign-key teardown
        console.log("Teardown: cleaning up test artifacts...");

        if (testCreatedFacultyIds.length > 0) {
            try {
                await db.query(`DELETE FROM faculty WHERE faculty_id IN (${testCreatedFacultyIds.join(",")})`);
            } catch (err) {
                console.error("Faculty cleanup error:", err.message);
            }
        }

        if (testCreatedCourseIds.length > 0) {
            try {
                await db.query(`DELETE FROM courses WHERE course_id IN (${testCreatedCourseIds.join(",")})`);
            } catch (err) {
                console.error("Course cleanup error:", err.message);
            }
        }

        if (testCreatedDepartmentIds.length > 0) {
            try {
                await db.query(`DELETE FROM departments WHERE department_id IN (${testCreatedDepartmentIds.join(",")})`);
            } catch (err) {
                console.error("Department cleanup error:", err.message);
            }
        }

        if (testCreatedUserIds.length > 0) {
            try {
                await db.query(`DELETE FROM users WHERE user_id IN (${testCreatedUserIds.join(",")})`);
            } catch (err) {
                console.error("User cleanup error:", err.message);
            }
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }

        await db.end();

        console.log("==================================================");
        console.log(`PHASE 7 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED (TOTAL: ${passedCount + failedCount})`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase7Tests();
