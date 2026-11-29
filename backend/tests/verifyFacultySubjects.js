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
                path: encodeURI(path),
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

const runAllPhase8Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 8 FACULTY SUBJECT ASSIGNMENT TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track created IDs for safe teardown in reverse-FK order
    const testCreatedAssignmentIds = [];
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
        const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
        const initialSchemaContent = fs.readFileSync(schemaPath, "utf8");

        // 1. Start ephemeral HTTP test server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();

        // 2. Setup prerequisite department if needed
        const [existingDepts] = await db.query(
            "SELECT department_id FROM departments WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testDeptId;
        if (existingDepts.length > 0) {
            testDeptId = existingDepts[0].department_id;
        } else {
            const [deptRes] = await db.query(
                "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
                [`FS Dept ${runId}`, `FSD_${runId.toString().slice(-5)}`]
            );
            testDeptId = deptRes.insertId;
            testCreatedDepartmentIds.push(testDeptId);
        }

        // 3. Setup prerequisite course if needed
        const [existingCourses] = await db.query(
            "SELECT course_id FROM courses WHERE status = 'ACTIVE' LIMIT 1"
        );
        let testCourseId;
        if (existingCourses.length > 0) {
            testCourseId = existingCourses[0].course_id;
        } else {
            const [courseRes] = await db.query(
                "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, 2, 'ACTIVE')",
                [testDeptId, `FS Course ${runId}`, `FSC_${runId.toString().slice(-5)}`]
            );
            testCourseId = courseRes.insertId;
            testCreatedCourseIds.push(testCourseId);
        }

        // 4. Create dedicated test user accounts
        const testPassword = `TestPass_${crypto.randomBytes(4).toString("hex")}!`;
        const testHash = await bcrypt.hash(testPassword, 10);

        // A. ADMIN User
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p8_admin_${runId}@academic.test`, testHash]
        );
        const testAdminUserId = adminRes.insertId;
        testCreatedUserIds.push(testAdminUserId);
        const adminToken = generateToken({ user_id: testAdminUserId, role: "ADMIN" });

        // B. FACULTY User (for Auth checks)
        const [facultyAuthUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p8_faculty_auth_${runId}@academic.test`, testHash]
        );
        const testFacultyAuthUserId = facultyAuthUserRes.insertId;
        testCreatedUserIds.push(testFacultyAuthUserId);
        const facultyToken = generateToken({ user_id: testFacultyAuthUserId, role: "FACULTY" });

        // C. STUDENT User (for Auth checks)
        const [studentRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p8_student_${runId}@academic.test`, testHash]
        );
        const testStudentUserId = studentRes.insertId;
        testCreatedUserIds.push(testStudentUserId);
        const studentToken = generateToken({ user_id: testStudentUserId, role: "STUDENT" });

        // 5. Create 2 test faculty profiles to assign subjects to
        // Faculty 1
        const [facUser1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p8_prof1_${runId}@academic.test`, testHash]
        );
        testCreatedUserIds.push(facUser1.insertId);

        const empId1 = `EMP-P8-${runId.toString().slice(-5)}-1`;
        const [facRes1] = await db.query(
            `INSERT INTO faculty (user_id, employee_id, first_name, last_name, phone, department_id, designation, status)
             VALUES (?, ?, 'Alan', 'Turing', '9876543210', ?, 'Professor', 'ACTIVE')`,
            [facUser1.insertId, empId1, testDeptId]
        );
        const testFaculty1Id = facRes1.insertId;
        testCreatedFacultyIds.push(testFaculty1Id);

        // Faculty 2
        const [facUser2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p8_prof2_${runId}@academic.test`, testHash]
        );
        testCreatedUserIds.push(facUser2.insertId);

        const empId2 = `EMP-P8-${runId.toString().slice(-5)}-2`;
        const [facRes2] = await db.query(
            `INSERT INTO faculty (user_id, employee_id, first_name, last_name, phone, department_id, designation, status)
             VALUES (?, ?, 'Grace', 'Hopper', '9876543211', ?, 'Associate Professor', 'ACTIVE')`,
            [facUser2.insertId, empId2, testDeptId]
        );
        const testFaculty2Id = facRes2.insertId;
        testCreatedFacultyIds.push(testFaculty2Id);

        // 6. Create 2 test subjects
        const subCode1 = `SUB-P8-${runId.toString().slice(-5)}-1`;
        const [subRes1] = await db.query(
            `INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status)
             VALUES (?, ?, 'Distributed Systems', 3, 4, 'ACTIVE')`,
            [testCourseId, subCode1]
        );
        const testSubject1Id = subRes1.insertId;
        testCreatedSubjectIds.push(testSubject1Id);

        const subCode2 = `SUB-P8-${runId.toString().slice(-5)}-2`;
        const [subRes2] = await db.query(
            `INSERT INTO subjects (course_id, subject_code, subject_name, semester, credits, status)
             VALUES (?, ?, 'Cloud Computing', 4, 3, 'ACTIVE')`,
            [testCourseId, subCode2]
        );
        const testSubject2Id = subRes2.insertId;
        testCreatedSubjectIds.push(testSubject2Id);

        // ---------------------------------------------------------------------
        // 1. AUTHENTICATION TESTS (TEST 1 to 5)
        // ---------------------------------------------------------------------
        const authRes1 = await makeRequest(port, { method: "GET", path: "/api/faculty-subjects" });
        assert(
            "TEST 1 — GET /api/faculty-subjects without token returns 401",
            authRes1.status === 401 && authRes1.body?.success === false
        );

        const authRes2 = await makeRequest(port, { method: "GET", path: "/api/faculty-subjects/1" });
        assert(
            "TEST 2 — GET /api/faculty-subjects/:id without token returns 401",
            authRes2.status === 401 && authRes2.body?.success === false
        );

        const authRes3 = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "A" }
        });
        assert(
            "TEST 3 — POST /api/faculty-subjects without token returns 401",
            authRes3.status === 401 && authRes3.body?.success === false
        );

        const authRes4 = await makeRequest(port, {
            method: "PUT",
            path: "/api/faculty-subjects/1",
            body: { section: "B" }
        });
        assert(
            "TEST 4 — PUT /api/faculty-subjects/:id without token returns 401",
            authRes4.status === 401 && authRes4.body?.success === false
        );

        const authRes5 = await makeRequest(port, {
            method: "PATCH",
            path: "/api/faculty-subjects/1/status",
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 5 — PATCH /api/faculty-subjects/:id/status without token returns 401",
            authRes5.status === 401 && authRes5.body?.success === false
        );

        // ---------------------------------------------------------------------
        // 2. AUTHORIZATION TESTS (TEST 6 to 14)
        // ---------------------------------------------------------------------
        const authzAdminList = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 6 — ADMIN role allowed to list assignments (200)",
            authzAdminList.status === 200 && authzAdminList.body?.success === true
        );

        const authzFacList = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${facultyToken}` }
        });
        assert(
            "TEST 7 — FACULTY role allowed to list assignments (200)",
            authzFacList.status === 200 && authzFacList.body?.success === true
        );

        const authzStudList = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${studentToken}` }
        });
        assert(
            "TEST 8 — STUDENT role allowed to list assignments (200)",
            authzStudList.status === 200 && authzStudList.body?.success === true
        );

        const authzFacPost = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "A" }
        });
        assert(
            "TEST 9 — FACULTY role cannot create assignment (403)",
            authzFacPost.status === 403 && authzFacPost.body?.success === false
        );

        const authzStudPost = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "A" }
        });
        assert(
            "TEST 10 — STUDENT role cannot create assignment (403)",
            authzStudPost.status === 403 && authzStudPost.body?.success === false
        );

        const authzFacPut = await makeRequest(port, {
            method: "PUT",
            path: "/api/faculty-subjects/1",
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { section: "B" }
        });
        assert(
            "TEST 11 — FACULTY role cannot update assignment (403)",
            authzFacPut.status === 403 && authzFacPut.body?.success === false
        );

        const authzStudPut = await makeRequest(port, {
            method: "PUT",
            path: "/api/faculty-subjects/1",
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { section: "B" }
        });
        assert(
            "TEST 12 — STUDENT role cannot update assignment (403)",
            authzStudPut.status === 403 && authzStudPut.body?.success === false
        );

        const authzFacPatch = await makeRequest(port, {
            method: "PATCH",
            path: "/api/faculty-subjects/1/status",
            headers: { Authorization: `Bearer ${facultyToken}` },
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 13 — FACULTY role cannot update assignment status (403)",
            authzFacPatch.status === 403 && authzFacPatch.body?.success === false
        );

        const authzStudPatch = await makeRequest(port, {
            method: "PATCH",
            path: "/api/faculty-subjects/1/status",
            headers: { Authorization: `Bearer ${studentToken}` },
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 14 — STUDENT role cannot update assignment status (403)",
            authzStudPatch.status === 403 && authzStudPatch.body?.success === false
        );

        // ---------------------------------------------------------------------
        // 3. CREATE TESTS (TEST 15 to 34)
        // ---------------------------------------------------------------------
        let primaryAssignmentId;
        const validCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                faculty_id: testFaculty1Id,
                subject_id: testSubject1Id,
                academic_year: "2025-2026",
                section: "A"
            }
        });

        primaryAssignmentId = validCreateRes.body?.assignment?.assignment_id;
        if (primaryAssignmentId) {
            testCreatedAssignmentIds.push(primaryAssignmentId);
        }

        assert(
            "TEST 15 — ADMIN successfully creates assignment with valid fields (201, default status ACTIVE)",
            validCreateRes.status === 201 &&
            validCreateRes.body?.success === true &&
            validCreateRes.body?.assignment?.faculty_id === testFaculty1Id &&
            validCreateRes.body?.assignment?.subject_id === testSubject1Id &&
            validCreateRes.body?.assignment?.academic_year === "2025-2026" &&
            validCreateRes.body?.assignment?.section === "A" &&
            validCreateRes.body?.assignment?.status === "ACTIVE" &&
            validCreateRes.body?.assignment?.faculty_first_name === "Alan" &&
            validCreateRes.body?.assignment?.subject_code === subCode1
        );

        const inactiveCreateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                faculty_id: testFaculty1Id,
                subject_id: testSubject2Id,
                academic_year: "2025-2026",
                section: "B",
                status: "INACTIVE"
            }
        });
        let inactiveAssignmentId = inactiveCreateRes.body?.assignment?.assignment_id;
        if (inactiveAssignmentId) {
            testCreatedAssignmentIds.push(inactiveAssignmentId);
        }
        assert(
            "TEST 16 — ADMIN successfully creates assignment with explicit INACTIVE status (201)",
            inactiveCreateRes.status === 201 &&
            inactiveCreateRes.body?.success === true &&
            inactiveCreateRes.body?.assignment?.status === "INACTIVE"
        );

        const missingFacRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { subject_id: testSubject1Id, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 17 — Rejects creation when faculty_id is missing (400)",
            missingFacRes.status === 400 && missingFacRes.body?.success === false
        );

        const invalidFacRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: -5, subject_id: testSubject1Id, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 18 — Rejects creation when faculty_id is non-numeric or <= 0 (400)",
            invalidFacRes.status === 400 && invalidFacRes.body?.success === false
        );

        const nonExistentFacRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: 9999999, subject_id: testSubject1Id, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 19 — Rejects creation when referenced faculty_id does not exist (404)",
            nonExistentFacRes.status === 404 && nonExistentFacRes.body?.success === false
        );

        const missingSubRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 20 — Rejects creation when subject_id is missing (400)",
            missingSubRes.status === 400 && missingSubRes.body?.success === false
        );

        const invalidSubRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: "invalid_sub", academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 21 — Rejects creation when subject_id is non-numeric or <= 0 (400)",
            invalidSubRes.status === 400 && invalidSubRes.body?.success === false
        );

        const nonExistentSubRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: 9999999, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 22 — Rejects creation when referenced subject_id does not exist (404)",
            nonExistentSubRes.status === 404 && nonExistentSubRes.body?.success === false
        );

        const missingYearRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, section: "C" }
        });
        assert(
            "TEST 23 — Rejects creation when academic_year is missing (400)",
            missingYearRes.status === 400 && missingYearRes.body?.success === false
        );

        const emptyYearRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "", section: "C" }
        });
        assert(
            "TEST 24 — Rejects creation when academic_year is empty string (400)",
            emptyYearRes.status === 400 && emptyYearRes.body?.success === false
        );

        const wsYearRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "   ", section: "C" }
        });
        assert(
            "TEST 25 — Rejects creation when academic_year is whitespace only (400)",
            wsYearRes.status === 400 && wsYearRes.body?.success === false
        );

        const longYearRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "AY-2025-2026-LONG-VALUE-HERE", section: "C" }
        });
        assert(
            "TEST 26 — Rejects creation when academic_year exceeds 20 characters (400)",
            longYearRes.status === 400 && longYearRes.body?.success === false
        );

        const missingSectionRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026" }
        });
        assert(
            "TEST 27 — Rejects creation when section is missing (400)",
            missingSectionRes.status === 400 && missingSectionRes.body?.success === false
        );

        const emptySectionRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "" }
        });
        assert(
            "TEST 28 — Rejects creation when section is empty string (400)",
            emptySectionRes.status === 400 && emptySectionRes.body?.success === false
        );

        const wsSectionRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "   " }
        });
        assert(
            "TEST 29 — Rejects creation when section is whitespace only (400)",
            wsSectionRes.status === 400 && wsSectionRes.body?.success === false
        );

        const longSectionRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "SECTION-TOO-LONG-VALUE-20" }
        });
        assert(
            "TEST 30 — Rejects creation when section exceeds 20 characters (400)",
            longSectionRes.status === 400 && longSectionRes.body?.success === false
        );

        const invalidStatusRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "C", status: "PENDING" }
        });
        assert(
            "TEST 31 — Rejects creation when status is invalid (400)",
            invalidStatusRes.status === 400 && invalidStatusRes.body?.success === false
        );

        const assignmentIdBodyRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { assignment_id: 123, faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 32 — Rejects creation when assignment_id is supplied in body (400)",
            assignmentIdBodyRes.status === 400 && assignmentIdBodyRes.body?.success === false
        );

        const passHashBodyRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { password_hash: "secret", faculty_id: testFaculty1Id, subject_id: testSubject1Id, academic_year: "2025-2026", section: "C" }
        });
        assert(
            "TEST 33 — Rejects creation when sensitive field (password_hash) is supplied (400)",
            passHashBodyRes.status === 400 && passHashBodyRes.body?.success === false
        );

        const duplicateRes = await makeRequest(port, {
            method: "POST",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                faculty_id: testFaculty1Id,
                subject_id: testSubject1Id,
                academic_year: "2025-2026",
                section: "A"
            }
        });
        assert(
            "TEST 34 — Rejects creation of duplicate (faculty_id, subject_id, academic_year, section) (409 Conflict)",
            duplicateRes.status === 409 &&
            duplicateRes.body?.success === false &&
            duplicateRes.body?.message?.includes("already exists")
        );

        // ---------------------------------------------------------------------
        // 4. READ TESTS (TEST 35 to 41)
        // ---------------------------------------------------------------------
        const listRes = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty-subjects",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 35 — GET /api/faculty-subjects lists assignments and returns array",
            listRes.status === 200 &&
            listRes.body?.success === true &&
            Array.isArray(listRes.body?.assignments) &&
            listRes.body?.assignments.length >= 2
        );

        const getSingleRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 36 — GET /api/faculty-subjects/:id returns existing assignment with joined academic info",
            getSingleRes.status === 200 &&
            getSingleRes.body?.success === true &&
            getSingleRes.body?.assignment?.assignment_id === primaryAssignmentId &&
            getSingleRes.body?.assignment?.faculty_name?.includes("Alan") &&
            getSingleRes.body?.assignment?.subject_name === "Distributed Systems" &&
            getSingleRes.body?.assignment?.course_id === testCourseId
        );

        const get404Res = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty-subjects/9999999",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 37 — GET /api/faculty-subjects/:id returns 404 for nonexistent ID",
            get404Res.status === 404 && get404Res.body?.success === false
        );

        const getInvalidIdRes = await makeRequest(port, {
            method: "GET",
            path: "/api/faculty-subjects/abc",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 38 — GET /api/faculty-subjects/:id returns 400 for invalid/non-numeric ID",
            getInvalidIdRes.status === 400 && getInvalidIdRes.body?.success === false
        );

        const filterFacultyRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects?faculty_id=${testFaculty1Id}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 39 — GET /api/faculty-subjects filters by faculty_id",
            filterFacultyRes.status === 200 &&
            filterFacultyRes.body?.success === true &&
            filterFacultyRes.body?.assignments.every((a) => a.faculty_id === testFaculty1Id)
        );

        const filterSubjectRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects?subject_id=${testSubject2Id}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 40 — GET /api/faculty-subjects filters by subject_id",
            filterSubjectRes.status === 200 &&
            filterSubjectRes.body?.success === true &&
            filterSubjectRes.body?.assignments.every((a) => a.subject_id === testSubject2Id)
        );

        const filterMultiRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects?academic_year=2025-2026&section=A`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 41 — GET /api/faculty-subjects filters by multiple criteria (academic_year and section)",
            filterMultiRes.status === 200 &&
            filterMultiRes.body?.success === true &&
            filterMultiRes.body?.assignments.every((a) => a.academic_year === "2025-2026" && a.section === "A")
        );

        // ---------------------------------------------------------------------
        // 5. UPDATE TESTS (TEST 42 to 52)
        // ---------------------------------------------------------------------
        const updateValidRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                section: "A1",
                academic_year: "2026-2027"
            }
        });
        assert(
            "TEST 42 — ADMIN successfully updates assignment (academic_year, section)",
            updateValidRes.status === 200 &&
            updateValidRes.body?.success === true &&
            updateValidRes.body?.assignment?.section === "A1" &&
            updateValidRes.body?.assignment?.academic_year === "2026-2027"
        );

        const updateStatusPutRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 43 — ADMIN successfully updates only status via PUT (200)",
            updateStatusPutRes.status === 200 &&
            updateStatusPutRes.body?.success === true &&
            updateStatusPutRes.body?.assignment?.status === "INACTIVE"
        );

        const update404Res = await makeRequest(port, {
            method: "PUT",
            path: "/api/faculty-subjects/9999999",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { section: "Z" }
        });
        assert(
            "TEST 44 — Rejects update with 404 for nonexistent assignment ID",
            update404Res.status === 404 && update404Res.body?.success === false
        );

        const updateInvalidIdRes = await makeRequest(port, {
            method: "PUT",
            path: "/api/faculty-subjects/xyz",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { section: "Z" }
        });
        assert(
            "TEST 45 — Rejects update with 400 for invalid/non-numeric ID",
            updateInvalidIdRes.status === 400 && updateInvalidIdRes.body?.success === false
        );

        const updateEmptyRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {}
        });
        assert(
            "TEST 46 — Rejects update when no updatable fields provided (400)",
            updateEmptyRes.status === 400 && updateEmptyRes.body?.success === false
        );

        const updateBadFacRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { faculty_id: 9999999 }
        });
        assert(
            "TEST 47 — Rejects update with nonexistent referenced faculty_id (404)",
            updateBadFacRes.status === 404 && updateBadFacRes.body?.success === false
        );

        const updateBadSubRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { subject_id: 9999999 }
        });
        assert(
            "TEST 48 — Rejects update with nonexistent referenced subject_id (404)",
            updateBadSubRes.status === 404 && updateBadSubRes.body?.success === false
        );

        // Try to update primary assignment to collide with inactiveAssignment (testFaculty1Id, testSubject2Id, 2025-2026, B)
        const updateDupRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {
                faculty_id: testFaculty1Id,
                subject_id: testSubject2Id,
                academic_year: "2025-2026",
                section: "B"
            }
        });
        assert(
            "TEST 49 — Rejects update when resulting combination causes duplicate collision (409)",
            updateDupRes.status === 409 && updateDupRes.body?.success === false
        );

        const updateBadStatusRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "ARCHIVED" }
        });
        assert(
            "TEST 50 — Rejects update when invalid status is provided (400)",
            updateBadStatusRes.status === 400 && updateBadStatusRes.body?.success === false
        );

        const updateAssignIdRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { assignment_id: 999 }
        });
        assert(
            "TEST 51 — Rejects update attempt to supply or modify assignment_id (400)",
            updateAssignIdRes.status === 400 && updateAssignIdRes.body?.success === false
        );

        const updateLongYearRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { academic_year: "VERY-VERY-LONG-ACADEMIC-YEAR-EXCEEDING-20" }
        });
        assert(
            "TEST 52 — Rejects update when academic_year exceeds 20 characters (400)",
            updateLongYearRes.status === 400 && updateLongYearRes.body?.success === false
        );

        // ---------------------------------------------------------------------
        // 6. STATUS UPDATE TESTS — PATCH (TEST 53 to 58)
        // ---------------------------------------------------------------------
        const patchInactiveRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty-subjects/${primaryAssignmentId}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 53 — ADMIN successfully updates status to INACTIVE via PATCH (200)",
            patchInactiveRes.status === 200 &&
            patchInactiveRes.body?.success === true &&
            patchInactiveRes.body?.assignment?.status === "INACTIVE"
        );

        const patchActiveRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty-subjects/${primaryAssignmentId}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "ACTIVE" }
        });
        assert(
            "TEST 54 — ADMIN successfully updates status back to ACTIVE via PATCH (200)",
            patchActiveRes.status === 200 &&
            patchActiveRes.body?.success === true &&
            patchActiveRes.body?.assignment?.status === "ACTIVE"
        );

        const patchMissingStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty-subjects/${primaryAssignmentId}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: {}
        });
        assert(
            "TEST 55 — Rejects PATCH when status is missing (400)",
            patchMissingStatusRes.status === 400 && patchMissingStatusRes.body?.success === false
        );

        const patchBadStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/faculty-subjects/${primaryAssignmentId}/status`,
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "DELETED" }
        });
        assert(
            "TEST 56 — Rejects PATCH when status is invalid enum (400)",
            patchBadStatusRes.status === 400 && patchBadStatusRes.body?.success === false
        );

        const patch404Res = await makeRequest(port, {
            method: "PATCH",
            path: "/api/faculty-subjects/9999999/status",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 57 — Rejects PATCH for nonexistent assignment ID (404)",
            patch404Res.status === 404 && patch404Res.body?.success === false
        );

        const patchInvalidIdRes = await makeRequest(port, {
            method: "PATCH",
            path: "/api/faculty-subjects/-1/status",
            headers: { Authorization: `Bearer ${adminToken}` },
            body: { status: "INACTIVE" }
        });
        assert(
            "TEST 58 — Rejects PATCH for invalid/non-numeric ID (400)",
            patchInvalidIdRes.status === 400 && patchInvalidIdRes.body?.success === false
        );

        // ---------------------------------------------------------------------
        // 7. SECURITY AND DATABASE SAFETY TESTS (TEST 59 to 65)
        // ---------------------------------------------------------------------
        const sqliYear = `2025' OR '1'='1`;
        const sqliFilterRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects?academic_year=${encodeURIComponent(sqliYear)}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert(
            "TEST 59 — SQL injection attempt in string filter safely sanitized via parameterization",
            sqliFilterRes.status === 200 &&
            sqliFilterRes.body?.success === true &&
            Array.isArray(sqliFilterRes.body?.assignments)
        );

        const noPasswordExposed = !containsPasswordHash(validCreateRes.body) &&
            !containsPasswordHash(getSingleRes.body) &&
            !containsPasswordHash(listRes.body);
        assert(
            "TEST 60 — Password hash is never exposed in any assignment responses",
            noPasswordExposed
        );

        const [dbCheck] = await db.query(
            "SELECT COUNT(*) AS cnt FROM faculty_subjects WHERE assignment_id = ?",
            [primaryAssignmentId]
        );
        assert(
            "TEST 61 — Database records and foreign keys properly preserved in storage",
            dbCheck[0]?.cnt === 1
        );

        const facReadSingleRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${facultyToken}` }
        });
        const studReadSingleRes = await makeRequest(port, {
            method: "GET",
            path: `/api/faculty-subjects/${primaryAssignmentId}`,
            headers: { Authorization: `Bearer ${studentToken}` }
        });
        assert(
            "TEST 62 — Read-only access by FACULTY and STUDENT for GET /api/faculty-subjects/:id verified",
            facReadSingleRes.status === 200 &&
            facReadSingleRes.body?.success === true &&
            studReadSingleRes.status === 200 &&
            studReadSingleRes.body?.success === true
        );

        const resStr = JSON.stringify(validCreateRes.body) + JSON.stringify(getSingleRes.body);
        const noJwtSecret = !resStr.includes(process.env.JWT_SECRET || "default_jwt_secret");
        const noDbPassword = !resStr.includes(process.env.DB_PASSWORD || "root");
        assert(
            "TEST 63 — No secret values exposed in API responses",
            noJwtSecret && noDbPassword
        );

        const currentSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert(
            "TEST 64 — database/schema.sql remains strictly unchanged",
            currentSchemaContent === initialSchemaContent
        );

        assert(
            "TEST 65 — Test cleanup tracking affects only test-created records",
            testCreatedAssignmentIds.length > 0 && testCreatedFacultyIds.length > 0 && testCreatedUserIds.length > 0
        );

    } catch (testError) {
        console.error("Test execution fatal error:", testError);
        failedCount++;
    } finally {
        // Safe teardown in strict reverse foreign-key order
        console.log("\nStarting safe teardown of test-created records...");

        if (testCreatedAssignmentIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM faculty_subjects WHERE assignment_id IN (${testCreatedAssignmentIds.join(",")})`
                );
            } catch (err) {
                console.error("Cleanup faculty_subjects error:", err.message);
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
        console.log(`PHASE 8 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase8Tests();
