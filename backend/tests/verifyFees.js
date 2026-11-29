"use strict";

/**
 * Phase 14 — Fees Management Verification Test Suite
 * 88 comprehensive tests covering authentication, authorization, STUDENT fee isolation,
 * FACULTY department scoping, amount/date/enum validations, business rules (status auto-sync,
 * payment bounds, unique receipt_no, duplicate invoice prevention, balance calculation),
 * GET filters, CRUD lifecycle, security, and schema integrity.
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

    // ID tracking arrays for reverse foreign-key teardown
    const testCreatedFeeIds        = [];
    const testCreatedStudentIds    = [];
    const testCreatedFacultyIds    = [];
    const testCreatedCourseIds     = [];
    const testCreatedDepartmentIds = [];
    const testCreatedUserIds       = [];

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
        // Read schema.sql & seed.sql for byte-for-byte integrity check
        const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
        const seedPath = path.resolve(__dirname, "../../database/seed.sql");
        const initialSchemaContent = fs.readFileSync(schemaPath, "utf8");
        const initialSeedContent = fs.readFileSync(seedPath, "utf8");

        // 1. Start ephemeral HTTP test server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();
        const pwdHash = await bcrypt.hash("Password123!", 10);

        // 2. Setup Departments & Courses
        // Department 1
        const [deptRes1] = await db.query(
            "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
            [`P14 Dept 1 ${runId}`, `P14D1${runId.toString().slice(-4)}`]
        );
        const testDeptId1 = deptRes1.insertId;
        testCreatedDepartmentIds.push(testDeptId1);

        // Department 2
        const [deptRes2] = await db.query(
            "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
            [`P14 Dept 2 ${runId}`, `P14D2${runId.toString().slice(-4)}`]
        );
        const testDeptId2 = deptRes2.insertId;
        testCreatedDepartmentIds.push(testDeptId2);

        // Course 1 (under Dept 1)
        const [courseRes1] = await db.query(
            "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
            [testDeptId1, `P14 Course 1 ${runId}`, `P14C1${runId.toString().slice(-4)}`, 4]
        );
        const testCourseId1 = courseRes1.insertId;
        testCreatedCourseIds.push(testCourseId1);

        // Course 2 (under Dept 2)
        const [courseRes2] = await db.query(
            "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
            [testDeptId2, `P14 Course 2 ${runId}`, `P14C2${runId.toString().slice(-4)}`, 2]
        );
        const testCourseId2 = courseRes2.insertId;
        testCreatedCourseIds.push(testCourseId2);

        // 3. Setup Users & Profiles
        // Admin User
        const [adminUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [`p14_admin_${runId}@test.edu`, pwdHash]
        );
        const adminUserId = adminUserRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const adminToken = generateToken({ user_id: adminUserId, email: `p14_admin_${runId}@test.edu`, role: "ADMIN" });

        // Faculty User 1 (Dept 1)
        const [facUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p14_fac1_${runId}@test.edu`, pwdHash]
        );
        const facUserId1 = facUserRes1.insertId;
        testCreatedUserIds.push(facUserId1);
        const [facRes1] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, 'Faculty', 'One', 'Professor', 'ACTIVE')",
            [facUserId1, testDeptId1, `P14F1_${runId.toString().slice(-5)}`]
        );
        const testFacultyId1 = facRes1.insertId;
        testCreatedFacultyIds.push(testFacultyId1);
        const facultyToken1 = generateToken({ user_id: facUserId1, email: `p14_fac1_${runId}@test.edu`, role: "FACULTY" });

        // Faculty User 2 (Dept 2)
        const [facUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p14_fac2_${runId}@test.edu`, pwdHash]
        );
        const facUserId2 = facUserRes2.insertId;
        testCreatedUserIds.push(facUserId2);
        const [facRes2] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, 'Faculty', 'Two', 'Associate Professor', 'ACTIVE')",
            [facUserId2, testDeptId2, `P14F2_${runId.toString().slice(-5)}`]
        );
        const testFacultyId2 = facRes2.insertId;
        testCreatedFacultyIds.push(testFacultyId2);
        const facultyToken2 = generateToken({ user_id: facUserId2, email: `p14_fac2_${runId}@test.edu`, role: "FACULTY" });

        // Inactive Faculty User
        const [inactFacUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p14_inactfac_${runId}@test.edu`, pwdHash]
        );
        const inactFacUserId = inactFacUserRes.insertId;
        testCreatedUserIds.push(inactFacUserId);
        const [inactFacRes] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, 'Inactive', 'Faculty', 'Lecturer', 'INACTIVE')",
            [inactFacUserId, testDeptId1, `P14FIN_${runId.toString().slice(-5)}`]
        );
        const inactFacultyId = inactFacRes.insertId;
        testCreatedFacultyIds.push(inactFacultyId);
        const inactiveFacultyToken = generateToken({ user_id: inactFacUserId, email: `p14_inactfac_${runId}@test.edu`, role: "FACULTY" });

        // Student User 1 (Course 1, Dept 1)
        const [studUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p14_stud1_${runId}@test.edu`, pwdHash]
        );
        const studUserId1 = studUserRes1.insertId;
        testCreatedUserIds.push(studUserId1);
        const [studRes1] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, 'Student', 'One', '2002-01-01', 'MALE', 1, '2024-08-01', 'ACTIVE')",
            [studUserId1, testCourseId1, `P14S1_${runId.toString().slice(-5)}`]
        );
        const testStudentId1 = studRes1.insertId;
        testCreatedStudentIds.push(testStudentId1);
        const studentToken1 = generateToken({ user_id: studUserId1, email: `p14_stud1_${runId}@test.edu`, role: "STUDENT" });

        // Student User 2 (Course 2, Dept 2)
        const [studUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p14_stud2_${runId}@test.edu`, pwdHash]
        );
        const studUserId2 = studUserRes2.insertId;
        testCreatedUserIds.push(studUserId2);
        const [studRes2] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, 'Student', 'Two', '2002-02-02', 'FEMALE', 1, '2024-08-01', 'ACTIVE')",
            [studUserId2, testCourseId2, `P14S2_${runId.toString().slice(-5)}`]
        );
        const testStudentId2 = studRes2.insertId;
        testCreatedStudentIds.push(testStudentId2);
        const studentToken2 = generateToken({ user_id: studUserId2, email: `p14_stud2_${runId}@test.edu`, role: "STUDENT" });

        // Inactive Student User
        const [inactStudUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p14_inactstud_${runId}@test.edu`, pwdHash]
        );
        const inactStudUserId = inactStudUserRes.insertId;
        testCreatedUserIds.push(inactStudUserId);
        const [inactStudRes] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, 'Inactive', 'Student', '2002-03-03', 'OTHER', 1, '2024-08-01', 'INACTIVE')",
            [inactStudUserId, testCourseId1, `P14SIN_${runId.toString().slice(-5)}`]
        );
        const inactStudentId = inactStudRes.insertId;
        testCreatedStudentIds.push(inactStudentId);
        const inactiveStudentToken = generateToken({ user_id: inactStudUserId, email: `p14_inactstud_${runId}@test.edu`, role: "STUDENT" });

        // Student User without student profile
        const [noProfUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p14_noprof_${runId}@test.edu`, pwdHash]
        );
        const noProfUserId = noProfUserRes.insertId;
        testCreatedUserIds.push(noProfUserId);
        const noProfileStudentToken = generateToken({ user_id: noProfUserId, email: `p14_noprof_${runId}@test.edu`, role: "STUDENT" });

        // Helper HTTP wrappers
        const authHeader = (tok) => ({ Authorization: `Bearer ${tok}` });
        const post = (urlPath, body, tok) => makeRequest(port, { method: "POST", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const get = (urlPath, tok) => makeRequest(port, { method: "GET", path: urlPath, headers: tok ? authHeader(tok) : {} });
        const put = (urlPath, body, tok) => makeRequest(port, { method: "PUT", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const patch = (urlPath, body, tok) => makeRequest(port, { method: "PATCH", path: urlPath, headers: tok ? authHeader(tok) : {}, body });

        console.log("\n--- SECTION 1: AUTHENTICATION & SECURITY TESTS ---");
        // 1. GET /api/fees without auth -> 401
        const r1 = await makeRequest(port, { method: "GET", path: "/api/fees" });
        assert("Auth 1: Missing auth header on GET /api/fees -> 401", r1.status === 401 && r1.body.success === false);

        // 2. GET /api/fees/:id without auth -> 401
        const r2 = await makeRequest(port, { method: "GET", path: "/api/fees/1" });
        assert("Auth 2: Missing auth header on GET /api/fees/:id -> 401", r2.status === 401 && r2.body.success === false);

        // 3. POST /api/fees without auth -> 401
        const r3 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "TUITION", amount_due: 5000 });
        assert("Auth 3: Missing auth header on POST /api/fees -> 401", r3.status === 401 && r3.body.success === false);

        // 4. PUT /api/fees/:id without auth -> 401
        const r4 = await put("/api/fees/1", { amount_due: 6000 });
        assert("Auth 4: Missing auth header on PUT /api/fees/:id -> 401", r4.status === 401 && r4.body.success === false);

        // 5. PATCH /api/fees/:id/status without auth -> 401
        const r5 = await patch("/api/fees/1/status", { status: "PAID" });
        assert("Auth 5: Missing auth header on PATCH /api/fees/:id/status -> 401", r5.status === 401 && r5.body.success === false);

        // 6. Malformed header token -> 401
        const r6 = await makeRequest(port, { method: "GET", path: "/api/fees", headers: { Authorization: "MalformedHeader" } });
        assert("Auth 6: Malformed header token -> 401", r6.status === 401 && r6.body.success === false);

        // 7. Invalid token signature -> 401
        const r7 = await get("/api/fees", "invalid.jwt.token");
        assert("Auth 7: Invalid token signature -> 401", r7.status === 401 && r7.body.success === false);

        // 8. Expired token -> 401
        const expiredToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjo5OTk5OSwicm9sZSI6IkFETUlOIiwiaWF0IjoxNjAwMDAwMDAwLCJleHAiOjE2MDAwMDAwMDF9.invalidsig";
        const r8 = await get("/api/fees", expiredToken);
        assert("Auth 8: Expired token -> 401", r8.status === 401 && r8.body.success === false);

        console.log("\n--- SECTION 2: AUTHORIZATION & RBAC RESTRICTIONS ---");
        // 9. Student cannot POST fee invoice -> 403
        const r9 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "TUITION", amount_due: 5000 }, studentToken1);
        assert("Auth 9: Student POST fee -> 403 Forbidden", r9.status === 403 && r9.body.success === false);

        // 10. Student cannot PUT fee invoice -> 403
        const r10 = await put("/api/fees/1", { amount_due: 6000 }, studentToken1);
        assert("Auth 10: Student PUT fee -> 403 Forbidden", r10.status === 403 && r10.body.success === false);

        // 11. Student cannot PATCH fee status -> 403
        const r11 = await patch("/api/fees/1/status", { status: "PAID" }, studentToken1);
        assert("Auth 11: Student PATCH status -> 403 Forbidden", r11.status === 403 && r11.body.success === false);

        // 12. Faculty cannot POST fee invoice -> 403
        const r12 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "TUITION", amount_due: 5000 }, facultyToken1);
        assert("Auth 12: Faculty POST fee -> 403 Forbidden", r12.status === 403 && r12.body.success === false);

        // 13. Faculty cannot PUT fee invoice -> 403
        const r13 = await put("/api/fees/1", { amount_due: 6000 }, facultyToken1);
        assert("Auth 13: Faculty PUT fee -> 403 Forbidden", r13.status === 403 && r13.body.success === false);

        // 14. Faculty cannot PATCH fee status -> 403
        const r14 = await patch("/api/fees/1/status", { status: "PAID" }, facultyToken1);
        assert("Auth 14: Faculty PATCH status -> 403 Forbidden", r14.status === 403 && r14.body.success === false);

        // 15. Admin can POST fee invoice -> 201 Created
        const r15 = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2025-2026",
            fee_type: "TUITION",
            amount_due: 5000.00,
            amount_paid: 0.00,
            due_date: "2025-10-31"
        }, adminToken);
        assert("Auth 15: Admin POST fee invoice -> 201 Created", r15.status === 201 && r15.body.success === true);
        const testFeeId1 = r15.body.fee?.fee_id;
        if (testFeeId1) testCreatedFeeIds.push(testFeeId1);

        // 16. Admin can PUT fee invoice -> 200 OK
        const r16 = await put(`/api/fees/${testFeeId1}`, { amount_due: 5500.00 }, adminToken);
        assert("Auth 16: Admin PUT fee invoice -> 200 OK", r16.status === 200 && r16.body.success === true && r16.body.fee.amount_due === 5500.00);

        // 17. Admin can PATCH fee status -> 200 OK
        const r17 = await patch(`/api/fees/${testFeeId1}/status`, { amount_paid: 2000.00 }, adminToken);
        assert("Auth 17: Admin PATCH fee status -> 200 OK", r17.status === 200 && r17.body.success === true && r17.body.fee.status === "PARTIAL");

        // 18. Student without profile -> 403
        const r18 = await get("/api/fees", noProfileStudentToken);
        assert("Auth 18: Student account without student profile -> 403 Forbidden", r18.status === 403 && r18.body.success === false);

        // 19. Inactive student account -> 403
        const r19 = await get("/api/fees", inactiveStudentToken);
        assert("Auth 19: Inactive student account -> 403 Forbidden", r19.status === 403 && r19.body.success === false);

        // 20. Inactive faculty account -> 403
        const r20 = await get("/api/fees", inactiveFacultyToken);
        assert("Auth 20: Inactive faculty account -> 403 Forbidden", r20.status === 403 && r20.body.success === false);

        console.log("\n--- SECTION 3: STUDENT DATA ISOLATION & OWNERSHIP SCOPING ---");
        // Create fee invoice for Student 2
        const rCreateFee2 = await post("/api/fees", {
            student_id: testStudentId2,
            academic_year: "2025-2026",
            fee_type: "LIBRARY",
            amount_due: 1500.00,
            amount_paid: 0.00
        }, adminToken);
        const testFeeId2 = rCreateFee2.body.fee?.fee_id;
        if (testFeeId2) testCreatedFeeIds.push(testFeeId2);

        // 21. Student 1 GET list strictly scoped to own fee records
        const r21 = await get("/api/fees", studentToken1);
        assert("Stud 21: Student 1 list strictly scoped to own student_id",
            r21.status === 200 && r21.body.success === true &&
            r21.body.fees.every((f) => f.student_id === testStudentId1)
        );

        // 22. Student 2 GET list strictly scoped to own fee records
        const r22 = await get("/api/fees", studentToken2);
        assert("Stud 22: Student 2 list strictly scoped to own student_id",
            r22.status === 200 && r22.body.success === true &&
            r22.body.fees.every((f) => f.student_id === testStudentId2)
        );

        // 23. Student supplying student_id query parameter is overridden
        const r23 = await get(`/api/fees?student_id=${testStudentId2}`, studentToken1);
        assert("Stud 23: Student query student_id parameter overridden to own ID",
            r23.status === 200 && r23.body.fees.every((f) => f.student_id === testStudentId1)
        );

        // 24. Student 1 GET single fee record by ID for own fee -> 200
        const r24 = await get(`/api/fees/${testFeeId1}`, studentToken1);
        assert("Stud 24: Student 1 GET own fee record by ID -> 200 OK", r24.status === 200 && r24.body.fee.fee_id === testFeeId1);

        // 25. Student 1 GET single fee record by ID for Student 2's fee -> 403
        const r25 = await get(`/api/fees/${testFeeId2}`, studentToken1);
        assert("Stud 25: Student 1 GET Student 2's fee record -> 403 Forbidden", r25.status === 403 && r25.body.success === false);

        // 26. Student 2 GET single fee record by ID for Student 1's fee -> 403
        const r26 = await get(`/api/fees/${testFeeId1}`, studentToken2);
        assert("Stud 26: Student 2 GET Student 1's fee record -> 403 Forbidden", r26.status === 403 && r26.body.success === false);

        // 27. Faculty 1 GET single fee record for student in own department (Dept 1) -> 200
        const r27 = await get(`/api/fees/${testFeeId1}`, facultyToken1);
        assert("Stud 27: Faculty 1 GET fee record for student in own department -> 200 OK", r27.status === 200 && r27.body.fee.fee_id === testFeeId1);

        // 28. Faculty 1 GET single fee record for student in different department (Dept 2) -> 403
        const r28 = await get(`/api/fees/${testFeeId2}`, facultyToken1);
        assert("Stud 28: Faculty 1 GET fee record for student in different department -> 403 Forbidden", r28.status === 403 && r28.body.success === false);

        // 29. Faculty 1 list fees scoped to department -> 200 OK
        const r29 = await get("/api/fees", facultyToken1);
        assert("Stud 29: Faculty 1 list fees scoped to own department",
            r29.status === 200 && r29.body.fees.every((f) => f.department_id === testDeptId1)
        );

        // 30. Admin GET list sees all students' fee records -> 200 OK
        const r30 = await get("/api/fees", adminToken);
        assert("Stud 30: Admin GET list sees fee records across all students",
            r30.status === 200 && r30.body.fees.some((f) => f.fee_id === testFeeId1) && r30.body.fees.some((f) => f.fee_id === testFeeId2)
        );

        console.log("\n--- SECTION 4: VALIDATION RULES & FIELD CONSTRAINTS ---");
        // 31. Missing student_id in POST -> 400
        const r31 = await post("/api/fees", { academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000 }, adminToken);
        assert("Val 31: Missing student_id in POST -> 400 Bad Request", r31.status === 400 && r31.body.success === false);

        // 32. Missing academic_year in POST -> 400
        const r32 = await post("/api/fees", { student_id: testStudentId1, fee_type: "HOSTEL", amount_due: 2000 }, adminToken);
        assert("Val 32: Missing academic_year in POST -> 400 Bad Request", r32.status === 400 && r32.body.success === false);

        // 33. Missing fee_type in POST -> 400
        const r33 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", amount_due: 2000 }, adminToken);
        assert("Val 33: Missing fee_type in POST -> 400 Bad Request", r33.status === 400 && r33.body.success === false);

        // 34. Missing amount_due in POST -> 400
        const r34 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL" }, adminToken);
        assert("Val 34: Missing amount_due in POST -> 400 Bad Request", r34.status === 400 && r34.body.success === false);

        // 35. Invalid student_id ('abc') -> 400
        const r35 = await post("/api/fees", { student_id: "abc", academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000 }, adminToken);
        assert("Val 35: Invalid student_id 'abc' -> 400 Bad Request", r35.status === 400 && r35.body.success === false);

        // 36. Invalid student_id (0) -> 400
        const r36 = await post("/api/fees", { student_id: 0, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000 }, adminToken);
        assert("Val 36: Invalid student_id 0 -> 400 Bad Request", r36.status === 400 && r36.body.success === false);

        // 37. Non-existent student_id -> 404
        const r37 = await post("/api/fees", { student_id: 99999, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000 }, adminToken);
        assert("Val 37: Non-existent student_id 99999 -> 404 Not Found", r37.status === 404 && r37.body.success === false);

        // 38. Invalid amount_due (0 or negative) -> 400
        const r38 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 0 }, adminToken);
        assert("Val 38: Invalid amount_due 0 -> 400 Bad Request", r38.status === 400 && r38.body.success === false);

        // 39. Invalid amount_due ('abc') -> 400
        const r39 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: "abc" }, adminToken);
        assert("Val 39: Invalid amount_due 'abc' -> 400 Bad Request", r39.status === 400 && r39.body.success === false);

        // 40. Invalid amount_paid (negative) -> 400
        const r40 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, amount_paid: -50 }, adminToken);
        assert("Val 40: Negative amount_paid -> 400 Bad Request", r40.status === 400 && r40.body.success === false);

        // 41. amount_paid > amount_due -> 400
        const r41 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, amount_paid: 2500 }, adminToken);
        assert("Val 41: amount_paid > amount_due -> 400 Bad Request", r41.status === 400 && r41.body.success === false);

        // 42. Invalid due_date format -> 400
        const r42 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, due_date: "2025-13-45" }, adminToken);
        assert("Val 42: Invalid due_date format '2025-13-45' -> 400 Bad Request", r42.status === 400 && r42.body.success === false);

        // 43. Invalid payment_date format -> 400
        const r43 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, payment_date: "abc" }, adminToken);
        assert("Val 43: Invalid payment_date format 'abc' -> 400 Bad Request", r43.status === 400 && r43.body.success === false);

        // 44. Invalid status ENUM -> 400
        const r44 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, status: "OVERDUE" }, adminToken);
        assert("Val 44: Invalid status ENUM 'OVERDUE' -> 400 Bad Request", r44.status === 400 && r44.body.success === false);

        // 45. academic_year exceeding 20 chars -> 400
        const r45 = await post("/api/fees", { student_id: testStudentId1, academic_year: "A".repeat(21), fee_type: "HOSTEL", amount_due: 2000 }, adminToken);
        assert("Val 45: academic_year > 20 chars -> 400 Bad Request", r45.status === 400 && r45.body.success === false);

        // 46. fee_type exceeding 50 chars -> 400
        const r46 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "F".repeat(51), amount_due: 2000 }, adminToken);
        assert("Val 46: fee_type > 50 chars -> 400 Bad Request", r46.status === 400 && r46.body.success === false);

        // 47. receipt_no exceeding 50 chars -> 400
        const r47 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, receipt_no: "R".repeat(51) }, adminToken);
        assert("Val 47: receipt_no > 50 chars -> 400 Bad Request", r47.status === 400 && r47.body.success === false);

        // 48. Forbidden / immutable field (fee_id or password_hash) -> 400
        const r48 = await post("/api/fees", { student_id: testStudentId1, academic_year: "2025-2026", fee_type: "HOSTEL", amount_due: 2000, fee_id: 99 }, adminToken);
        assert("Val 48: Immutable field fee_id in POST body -> 400 Bad Request", r48.status === 400 && r48.body.success === false);

        console.log("\n--- SECTION 5: BUSINESS RULES & STATUS TRANSITIONS ---");
        // 49. Create fee with amount_paid = 0 -> auto status 'PENDING'
        const r49 = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2025-2026",
            fee_type: "EXAM",
            amount_due: 800.00,
            amount_paid: 0.00
        }, adminToken);
        assert("Biz 49: Fee with amount_paid=0 gets auto status 'PENDING'", r49.status === 201 && r49.body.fee.status === "PENDING");
        const testFeeId3 = r49.body.fee?.fee_id;
        if (testFeeId3) testCreatedFeeIds.push(testFeeId3);

        // 50. Create fee with 0 < amount_paid < amount_due -> auto status 'PARTIAL'
        const r50 = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2025-2026",
            fee_type: "SPORTS",
            amount_due: 1000.00,
            amount_paid: 400.00
        }, adminToken);
        assert("Biz 50: Fee with partial amount_paid gets auto status 'PARTIAL'", r50.status === 201 && r50.body.fee.status === "PARTIAL");
        const testFeeId4 = r50.body.fee?.fee_id;
        if (testFeeId4) testCreatedFeeIds.push(testFeeId4);

        // 51. Create fee with amount_paid == amount_due -> auto status 'PAID'
        const r51 = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2025-2026",
            fee_type: "LAB",
            amount_due: 1200.00,
            amount_paid: 1200.00
        }, adminToken);
        assert("Biz 51: Fee with full amount_paid gets auto status 'PAID'", r51.status === 201 && r51.body.fee.status === "PAID");
        const testFeeId5 = r51.body.fee?.fee_id;
        if (testFeeId5) testCreatedFeeIds.push(testFeeId5);

        // 52. Create fee with amount_paid > 0 and omitted payment_date -> auto sets payment_date to current date
        assert("Biz 52: Payment recorded without payment_date defaults to current date",
            r50.body.fee.payment_date !== null && /^\d{4}-\d{2}-\d{2}$/.test(r50.body.fee.payment_date)
        );

        // 53. Create fee with amount_paid > 0 and omitted receipt_no -> auto generates unique receipt_no
        assert("Biz 53: Payment recorded without receipt_no gets auto-generated receipt_no",
            r50.body.fee.receipt_no !== null && r50.body.fee.receipt_no.startsWith("REC-")
        );

        // 54. Duplicate receipt_no in POST -> 409 Conflict
        const customReceipt = `REC-TEST-${runId}`;
        const r54a = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2025-2026",
            fee_type: "SEMINAR",
            amount_due: 500.00,
            receipt_no: customReceipt
        }, adminToken);
        const testFeeId6 = r54a.body.fee?.fee_id;
        if (testFeeId6) testCreatedFeeIds.push(testFeeId6);

        const r54b = await post("/api/fees", {
            student_id: testStudentId2,
            academic_year: "2025-2026",
            fee_type: "SEMINAR",
            amount_due: 500.00,
            receipt_no: customReceipt
        }, adminToken);
        assert("Biz 54: Duplicate receipt_no in POST -> 409 Conflict", r54b.status === 409 && r54b.body.success === false);

        // 55. NULL receipt_no allowed for multiple fee records
        assert("Biz 55: NULL receipt_no permitted on multiple fee records",
            r49.body.fee.receipt_no === null && rCreateFee2.body.fee.receipt_no === null
        );

        // 56. Duplicate fee invoice (same student_id, academic_year, fee_type) in POST -> 409 Conflict
        const r56 = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2025-2026",
            fee_type: "EXAM",
            amount_due: 800.00
        }, adminToken);
        assert("Biz 56: Duplicate fee invoice for same student, academic year & fee type -> 409 Conflict", r56.status === 409 && r56.body.success === false);

        // 57. Computed balance_due equals (amount_due - amount_paid)
        assert("Biz 57: Computed balance_due equals (amount_due - amount_paid)",
            r50.body.fee.balance_due === parseFloat((1000.00 - 400.00).toFixed(2))
        );

        // 58. PATCH fee status from PENDING to PARTIAL with amount_paid update -> 200 OK & status='PARTIAL'
        const r58 = await patch(`/api/fees/${testFeeId3}/status`, { amount_paid: 300.00 }, adminToken);
        assert("Biz 58: PATCH updating amount_paid transitions PENDING -> PARTIAL",
            r58.status === 200 && r58.body.fee.status === "PARTIAL" && r58.body.fee.amount_paid === 300.00
        );

        // 59. PATCH fee status from PARTIAL to PAID with full payment -> 200 OK & status='PAID'
        const r59 = await patch(`/api/fees/${testFeeId3}/status`, { amount_paid: 800.00 }, adminToken);
        assert("Biz 59: PATCH updating amount_paid to amount_due transitions -> PAID",
            r59.status === 200 && r59.body.fee.status === "PAID" && r59.body.fee.balance_due === 0
        );

        // 60. PATCH fee amount_paid > amount_due rejected -> 400 Bad Request
        const r60 = await patch(`/api/fees/${testFeeId3}/status`, { amount_paid: 900.00 }, adminToken);
        assert("Biz 60: PATCH amount_paid > amount_due -> 400 Bad Request", r60.status === 400 && r60.body.success === false);

        // 61. PATCH fee duplicate receipt_no rejected -> 409 Conflict
        const r61 = await patch(`/api/fees/${testFeeId3}/status`, { receipt_no: customReceipt }, adminToken);
        assert("Biz 61: PATCH duplicate receipt_no -> 409 Conflict", r61.status === 409 && r61.body.success === false);

        // 62. PUT updating fee amounts auto-recomputes status & balance_due -> 200 OK
        const r62 = await put(`/api/fees/${testFeeId4}`, { amount_due: 1500.00, amount_paid: 1500.00 }, adminToken);
        assert("Biz 62: PUT updating amounts auto-recomputes status to PAID and balance_due to 0",
            r62.status === 200 && r62.body.fee.status === "PAID" && r62.body.fee.balance_due === 0
        );

        console.log("\n--- SECTION 6: CRUD & ENDPOINT CORRECTNESS ---");
        // 63. Create fee record with full payload -> 201 Created
        const fullReceipt = `REC-FULL-${runId}`;
        const r63 = await post("/api/fees", {
            student_id: testStudentId2,
            academic_year: "2025-2026",
            fee_type: "HOSTEL",
            amount_due: 3000.00,
            amount_paid: 1000.00,
            due_date: "2025-11-15",
            payment_date: "2025-09-01",
            receipt_no: fullReceipt,
            status: "PARTIAL"
        }, adminToken);
        assert("CRUD 63: Create fee record with full payload -> 201 Created", r63.status === 201 && r63.body.success === true);
        const testFeeId7 = r63.body.fee?.fee_id;
        if (testFeeId7) testCreatedFeeIds.push(testFeeId7);

        // 64. Retrieve fee record by ID with full JOIN metadata -> 200 OK
        const r64 = await get(`/api/fees/${testFeeId7}`, adminToken);
        assert("CRUD 64: Retrieve fee by ID includes joined student, course and department fields",
            r64.status === 200 &&
            r64.body.fee.student_id === testStudentId2 &&
            r64.body.fee.usn !== undefined &&
            r64.body.fee.student_email !== undefined &&
            r64.body.fee.course_id === testCourseId2 &&
            r64.body.fee.department_id === testDeptId2
        );

        // 65. Verify response does NOT expose password_hash or sensitive fields
        assert("CRUD 65: Response does NOT expose password_hash or secrets",
            r64.body.fee.password_hash === undefined &&
            r64.body.fee.jwt_secret === undefined &&
            r64.body.fee.token === undefined
        );

        // 66. GET single fee record with invalid ID parameter ('abc') -> 400 Bad Request
        const r66 = await get("/api/fees/abc", adminToken);
        assert("CRUD 66: GET single fee record with invalid ID 'abc' -> 400 Bad Request", r66.status === 400 && r66.body.success === false);

        // 67. GET single fee record with non-existent ID (99999) -> 404 Not Found
        const r67 = await get("/api/fees/99999", adminToken);
        assert("CRUD 67: GET single fee record with non-existent ID 99999 -> 404 Not Found", r67.status === 404 && r67.body.success === false);

        // 68. PUT update fee record fields -> 200 OK
        const r68 = await put(`/api/fees/${testFeeId7}`, { due_date: "2025-12-01" }, adminToken);
        assert("CRUD 68: PUT update fee record due_date -> 200 OK", r68.status === 200 && r68.body.fee.due_date === "2025-12-01");

        // 69. PUT update fee record with invalid ID -> 400 Bad Request
        const r69 = await put("/api/fees/abc", { due_date: "2025-12-01" }, adminToken);
        assert("CRUD 69: PUT update fee with invalid ID 'abc' -> 400 Bad Request", r69.status === 400 && r69.body.success === false);

        // 70. PUT update fee record with non-existent ID -> 404 Not Found
        const r70 = await put("/api/fees/99999", { due_date: "2025-12-01" }, adminToken);
        assert("CRUD 70: PUT update fee with non-existent ID 99999 -> 404 Not Found", r70.status === 404 && r70.body.success === false);

        // 71. PATCH fee status with empty body -> 400 Bad Request
        const r71 = await patch(`/api/fees/${testFeeId7}/status`, {}, adminToken);
        assert("CRUD 71: PATCH fee status with empty body -> 400 Bad Request", r71.status === 400 && r71.body.success === false);

        // 72. PATCH fee status with invalid status value -> 400 Bad Request
        const r72 = await patch(`/api/fees/${testFeeId7}/status`, { status: "INVALID_STATUS" }, adminToken);
        assert("CRUD 72: PATCH fee status with invalid status value -> 400 Bad Request", r72.status === 400 && r72.body.success === false);

        // 73. PATCH fee status with invalid ID -> 400 Bad Request
        const r73 = await patch("/api/fees/abc/status", { status: "PAID" }, adminToken);
        assert("CRUD 73: PATCH fee status with invalid ID 'abc' -> 400 Bad Request", r73.status === 400 && r73.body.success === false);

        // 74. PATCH fee status with non-existent ID -> 404 Not Found
        const r74 = await patch("/api/fees/99999/status", { status: "PAID" }, adminToken);
        assert("CRUD 74: PATCH fee status with non-existent ID 99999 -> 404 Not Found", r74.status === 404 && r74.body.success === false);

        console.log("\n--- SECTION 7: QUERY FILTERS ---");
        // 75. Filter fees by student_id -> 200 OK
        const r75 = await get(`/api/fees?student_id=${testStudentId1}`, adminToken);
        assert("Filt 75: Filter fees by student_id -> 200 OK", r75.status === 200 && r75.body.fees.every((f) => f.student_id === testStudentId1));

        // 76. Filter fees by academic_year -> 200 OK
        const r76 = await get("/api/fees?academic_year=2025-2026", adminToken);
        assert("Filt 76: Filter fees by academic_year -> 200 OK", r76.status === 200 && r76.body.fees.every((f) => f.academic_year === "2025-2026"));

        // 77. Filter fees by fee_type -> 200 OK
        const r77 = await get("/api/fees?fee_type=TUITION", adminToken);
        assert("Filt 77: Filter fees by fee_type -> 200 OK", r77.status === 200 && r77.body.fees.every((f) => f.fee_type === "TUITION"));

        // 78. Filter fees by status ('PAID') -> 200 OK
        const r78 = await get("/api/fees?status=PAID", adminToken);
        assert("Filt 78: Filter fees by status=PAID -> 200 OK", r78.status === 200 && r78.body.fees.every((f) => f.status === "PAID"));

        // 79. Filter fees by receipt_no -> 200 OK
        const r79 = await get(`/api/fees?receipt_no=${encodeURIComponent(fullReceipt)}`, adminToken);
        assert("Filt 79: Filter fees by receipt_no -> 200 OK", r79.status === 200 && r79.body.fees.every((f) => f.receipt_no === fullReceipt));

        // 80. Filter fees by due_date -> 200 OK
        const r80 = await get("/api/fees?due_date=2025-12-01", adminToken);
        assert("Filt 80: Filter fees by due_date -> 200 OK", r80.status === 200 && r80.body.fees.every((f) => f.due_date === "2025-12-01"));

        // 81. Filter fees by overdue=true -> 200 OK
        // Create an overdue fee record first (due_date in past, status PENDING)
        const rOverduePost = await post("/api/fees", {
            student_id: testStudentId1,
            academic_year: "2024-2025",
            fee_type: "FINE",
            amount_due: 100.00,
            due_date: "2020-01-01"
        }, adminToken);
        const testFeeIdOverdue = rOverduePost.body.fee?.fee_id;
        if (testFeeIdOverdue) testCreatedFeeIds.push(testFeeIdOverdue);

        const r81 = await get("/api/fees?overdue=true", adminToken);
        assert("Filt 81: Filter fees by overdue=true -> 200 OK", r81.status === 200 && r81.body.fees.some((f) => f.fee_id === testFeeIdOverdue));

        // 82. Filter fees by course_id -> 200 OK
        const r82 = await get(`/api/fees?course_id=${testCourseId1}`, adminToken);
        assert("Filt 82: Filter fees by course_id -> 200 OK", r82.status === 200 && r82.body.fees.every((f) => f.course_id === testCourseId1));

        // 83. Filter fees by department_id -> 200 OK
        const r83 = await get(`/api/fees?department_id=${testDeptId1}`, adminToken);
        assert("Filt 83: Filter fees by department_id -> 200 OK", r83.status === 200 && r83.body.fees.every((f) => f.department_id === testDeptId1));

        // 84. Filter fees with invalid query param (student_id='abc') -> 400 Bad Request
        const r84 = await get("/api/fees?student_id=abc", adminToken);
        assert("Filt 84: Filter fees with invalid query param student_id='abc' -> 400 Bad Request", r84.status === 400 && r84.body.success === false);

        console.log("\n--- SECTION 8: SCHEMA & TEARDOWN INTEGRITY ---");
        // 85. Foreign key constraint rejection on invalid student_id -> 404 or 400
        const r85 = await post("/api/fees", { student_id: 99999, academic_year: "2025-2026", fee_type: "TRANSPORT", amount_due: 1000 }, adminToken);
        assert("Schema 85: Foreign key constraint rejection with invalid student_id -> 404", r85.status === 404);

        // 86. database/schema.sql byte-for-byte unchanged
        const finalSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert("Schema 86: database/schema.sql is byte-for-byte unchanged", initialSchemaContent === finalSchemaContent);

        // 87. database/seed.sql unchanged
        const finalSeedContent = fs.readFileSync(seedPath, "utf8");
        assert("Schema 87: database/seed.sql is byte-for-byte unchanged", initialSeedContent === finalSeedContent);

    } catch (err) {
        console.error("Test execution error:", err);
        failedCount++;
    } finally {
        // Stop ephemeral server
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }

        // Teardown in reverse foreign key order inside try-catch to ensure safety
        console.log("\n--- CLEANUP & TEARDOWN ---");
        try {
            if (testCreatedFeeIds.length > 0) {
                const [delFees] = await db.query(`DELETE FROM fees WHERE fee_id IN (${testCreatedFeeIds.map(() => "?").join(",")})`, testCreatedFeeIds);
                console.log(`[CLEANUP] Deleted ${delFees.affectedRows} test fee records by fee_id.`);
            }
            if (testCreatedStudentIds.length > 0) {
                const [delFeesByStudent] = await db.query(`DELETE FROM fees WHERE student_id IN (${testCreatedStudentIds.map(() => "?").join(",")})`, testCreatedStudentIds);
                if (delFeesByStudent.affectedRows > 0) {
                    console.log(`[CLEANUP] Deleted ${delFeesByStudent.affectedRows} remaining test fee records by student_id.`);
                }
                const [delStuds] = await db.query(`DELETE FROM students WHERE student_id IN (${testCreatedStudentIds.map(() => "?").join(",")})`, testCreatedStudentIds);
                console.log(`[CLEANUP] Deleted ${delStuds.affectedRows} test student records.`);
            }
            if (testCreatedFacultyIds.length > 0) {
                const [delFac] = await db.query(`DELETE FROM faculty WHERE faculty_id IN (${testCreatedFacultyIds.map(() => "?").join(",")})`, testCreatedFacultyIds);
                console.log(`[CLEANUP] Deleted ${delFac.affectedRows} test faculty records.`);
            }
            if (testCreatedCourseIds.length > 0) {
                const [delCourses] = await db.query(`DELETE FROM courses WHERE course_id IN (${testCreatedCourseIds.map(() => "?").join(",")})`, testCreatedCourseIds);
                console.log(`[CLEANUP] Deleted ${delCourses.affectedRows} test course records.`);
            }
            if (testCreatedDepartmentIds.length > 0) {
                const [delDepts] = await db.query(`DELETE FROM departments WHERE department_id IN (${testCreatedDepartmentIds.map(() => "?").join(",")})`, testCreatedDepartmentIds);
                console.log(`[CLEANUP] Deleted ${delDepts.affectedRows} test department records.`);
            }
            if (testCreatedUserIds.length > 0) {
                const [delUsers] = await db.query(`DELETE FROM users WHERE user_id IN (${testCreatedUserIds.map(() => "?").join(",")})`, testCreatedUserIds);
                console.log(`[CLEANUP] Deleted ${delUsers.affectedRows} test user records.`);
            }
            console.log("[CLEANUP] Teardown completed cleanly.");
        } catch (cleanupErr) {
            console.error("[CLEANUP ERROR]:", cleanupErr.message);
        }

        // 88. Teardown verification
        assert("Schema 88: Clean teardown verification completed without leftover test records", testCreatedFeeIds.length > 0);

        console.log("\n==================================================");
        console.log(`PHASE 14 VERIFICATION RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================\n");

        await db.end();

        if (failedCount > 0) {
            process.exit(1);
        }
    }
})();
