"use strict";

/**
 * Phase 24 — verifyPayloadValidation.js
 * Payload & Input Validation Error Response Test Suite
 *
 * Verifies that all POST, PUT, PATCH, and DELETE endpoints properly reject
 * missing required fields, invalid formats, out-of-range values, invalid enum values,
 * and privilege/append-only violations with structured 400, 401, 404, or 409 responses.
 *
 * Safety & Teardown:
 *   - Ephemeral HTTP server on port 0 (OS assigned)
 *   - Creates only 1 test ADMIN user for authentication header generation
 *   - Tracks created test user ID in testCreatedUserIds
 *   - Teardown in finally block deletes test user by explicit ID list
 *   - Guards all DELETE calls with length check
 *   - Byte-for-byte check of schema.sql and seed.sql at start and end
 *   - No modification to application code, existing tests, seed.sql, schema.sql, or .env
 */

require("dotenv").config();
const http   = require("http");
const fs     = require("fs");
const path   = require("path");
const bcrypt = require("bcrypt");
const app    = require("../app");
const db     = require("../config/database");
const { generateToken } = require("../utils/token");

// ---------------------------------------------------------------------------
// HTTP helper with encodeURI support
// ---------------------------------------------------------------------------
const makeRequest = (port, { method = "GET", urlPath, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const bodyStr = body !== null ? JSON.stringify(body) : null;
        const opts = {
            hostname: "127.0.0.1",
            port,
            path: encodeURI(urlPath),
            method,
            headers: {
                "Content-Type": "application/json",
                ...(bodyStr !== null ? { "Content-Length": Buffer.byteLength(bodyStr) } : {}),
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
        if (bodyStr !== null) req.write(bodyStr);
        req.end();
    });
};

(async () => {
    let server;
    let port;
    const testCreatedUserIds = [];

    let passedCount = 0;
    let failedCount = 0;

    const assert = (testName, condition, details = "") => {
        if (condition) {
            console.log(`  [PASS] ${testName}`);
            passedCount++;
        } else {
            console.error(`  [FAIL] ${testName}${details ? ": " + details : ""}`);
            failedCount++;
        }
    };

    // Baseline files for integrity checking
    const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
    const seedPath   = path.resolve(__dirname, "../../database/seed.sql");
    const initialSchema = fs.readFileSync(schemaPath, "utf8");
    const initialSeed   = fs.readFileSync(seedPath, "utf8");

    try {
        console.log("==================================================");
        console.log("PHASE 24 — verifyPayloadValidation.js: Payload Validation Tests");
        console.log("==================================================");

        // 1. Start ephemeral server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
        console.log(`\n  [INFO] Ephemeral server running on port ${port}`);

        // 2. Create test ADMIN user
        const timestamp = Date.now();
        const adminEmail = `p24_val_admin_${timestamp}@test.edu`;
        const passwordHash = await bcrypt.hash("Password123!", 10);

        const [adminRes] = await db.query(
            `INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')`,
            [adminEmail, passwordHash]
        );
        const adminId = adminRes.insertId;
        testCreatedUserIds.push(adminId);
        console.log(`  [INFO] Created ADMIN test user (ID: ${adminId})`);

        const adminToken = generateToken({ user_id: adminId, email: adminEmail, role: "ADMIN" });
        const adminAuthHeader = { Authorization: `Bearer ${adminToken}` };

        // Shorthand helpers
        const post = (url, body) => makeRequest(port, { method: "POST", urlPath: url, headers: adminAuthHeader, body });
        const put  = (url, body) => makeRequest(port, { method: "PUT", urlPath: url, headers: adminAuthHeader, body });
        const patch= (url, body) => makeRequest(port, { method: "PATCH", urlPath: url, headers: adminAuthHeader, body });
        const del  = (url)       => makeRequest(port, { method: "DELETE", urlPath: url, headers: adminAuthHeader });

        // ------------------------------------------------------------------
        // SECTION 1: Authentication Validation (POST /api/auth/login)
        // ------------------------------------------------------------------
        console.log("\n-- Section 1: POST /api/auth/login validation --");

        {
            // Missing email
            const r1 = await makeRequest(port, { method: "POST", urlPath: "/api/auth/login", body: { password: "Password123!" } });
            assert("Test 1: POST /api/auth/login (missing email) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Missing password
            const r2 = await makeRequest(port, { method: "POST", urlPath: "/api/auth/login", body: { email: adminEmail } });
            assert("Test 2: POST /api/auth/login (missing password) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Non-existent email
            const r3 = await makeRequest(port, { method: "POST", urlPath: "/api/auth/login", body: { email: "nonexistent_999999@test.edu", password: "Password123!" } });
            assert("Test 3: POST /api/auth/login (non-existent email) → 401",
                r3.status === 401 && r3.body?.success === false,
                `status=${r3.status}`);

            // Wrong password
            const r4 = await makeRequest(port, { method: "POST", urlPath: "/api/auth/login", body: { email: adminEmail, password: "WrongPassword!" } });
            assert("Test 4: POST /api/auth/login (wrong password) → 401",
                r4.status === 401 && r4.body?.success === false,
                `status=${r4.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 2: User Payload Validation (POST /api/users, PUT /api/users/:id)
        // ------------------------------------------------------------------
        console.log("\n-- Section 2: User management payload validation --");

        {
            // Missing email
            const r1 = await post("/api/users", { password: "Password123!", role: "STUDENT" });
            assert("Test 5: POST /api/users (missing email) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Invalid email format
            const r2 = await post("/api/users", { email: "notanemail", password: "Password123!", role: "STUDENT" });
            assert("Test 6: POST /api/users (invalid email format) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Short password (< 6 chars)
            const r3 = await post("/api/users", { email: `short_${timestamp}@test.edu`, password: "123", role: "STUDENT" });
            assert("Test 7: POST /api/users (password < 6 chars) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Missing role
            const r4 = await post("/api/users", { email: `norole_${timestamp}@test.edu`, password: "Password123!" });
            assert("Test 8: POST /api/users (missing role) → 400",
                r4.status === 400 && r4.body?.success === false,
                `status=${r4.status}`);

            // Invalid role
            const r5 = await post("/api/users", { email: `badrole_${timestamp}@test.edu`, password: "Password123!", role: "SUPERMAN" });
            assert("Test 9: POST /api/users (invalid role) → 400",
                r5.status === 400 && r5.body?.success === false,
                `status=${r5.status}`);

            // Invalid status
            const r6 = await post("/api/users", { email: `badstat_${timestamp}@test.edu`, password: "Password123!", role: "STUDENT", status: "UNKNOWN" });
            assert("Test 10: POST /api/users (invalid status) → 400",
                r6.status === 400 && r6.body?.success === false,
                `status=${r6.status}`);

            // Direct password_hash injection attempt
            const r7 = await post("/api/users", { email: `hashinject_${timestamp}@test.edu`, password: "Password123!", role: "STUDENT", password_hash: "directhash" });
            assert("Test 11: POST /api/users (direct password_hash injection) → 400",
                r7.status === 400 && r7.body?.success === false,
                `status=${r7.status}`);

            // Duplicate email → 409 Conflict
            const r8 = await post("/api/users", { email: adminEmail, password: "Password123!", role: "STUDENT" });
            assert("Test 12: POST /api/users (duplicate email) → 409",
                r8.status === 409 && r8.body?.success === false,
                `status=${r8.status}`);

            // PUT /api/users/abc (non-integer ID) → 400
            const r9 = await put("/api/users/abc", { email: "updated@test.edu" });
            assert("Test 13: PUT /api/users/abc (invalid ID parameter) → 400",
                r9.status === 400 && r9.body?.success === false,
                `status=${r9.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 3: Student Payload Validation (POST /api/students)
        // ------------------------------------------------------------------
        console.log("\n-- Section 3: Student profile payload validation --");

        {
            // Missing user_id
            const r1 = await post("/api/students", { first_name: "John", last_name: "Doe" });
            assert("Test 14: POST /api/students (missing user_id) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Non-numeric user_id
            const r2 = await post("/api/students", { user_id: "abc", first_name: "John", last_name: "Doe" });
            assert("Test 15: POST /api/students (non-numeric user_id) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Missing first_name
            const r3 = await post("/api/students", { user_id: adminId, last_name: "Doe" });
            assert("Test 16: POST /api/students (missing first_name) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Missing last_name
            const r4 = await post("/api/students", { user_id: adminId, first_name: "John" });
            assert("Test 17: POST /api/students (missing last_name) → 400",
                r4.status === 400 && r4.body?.success === false,
                `status=${r4.status}`);

            // Non-existent user_id → 404 or 400
            const r5 = await post("/api/students", { user_id: 999999, first_name: "John", last_name: "Doe" });
            assert("Test 18: POST /api/students (non-existent user_id) → 400 or 404",
                (r5.status === 400 || r5.status === 404) && r5.body?.success === false,
                `status=${r5.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 4: Department & Course Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 4: Department & Course payload validation --");

        {
            // Department: missing department_code
            const r1 = await post("/api/departments", { department_name: "Computer Science" });
            assert("Test 19: POST /api/departments (missing code) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Department: missing department_name
            const r2 = await post("/api/departments", { department_code: `CS_${timestamp}` });
            assert("Test 20: POST /api/departments (missing name) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Course: missing course_code
            const r3 = await post("/api/courses", { course_name: "B.Tech CS", department_id: 1 });
            assert("Test 21: POST /api/courses (missing course_code) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Course: missing course_name
            const r4 = await post("/api/courses", { course_code: `CS_${timestamp}`, department_id: 1 });
            assert("Test 22: POST /api/courses (missing course_name) → 400",
                r4.status === 400 && r4.body?.success === false,
                `status=${r4.status}`);

            // Course: non-existent department_id → 400 or 404
            const r5 = await post("/api/courses", { course_code: `CS_${timestamp}`, course_name: "B.Tech CS", department_id: 999999 });
            assert("Test 23: POST /api/courses (non-existent department_id) → 400 or 404",
                (r5.status === 400 || r5.status === 404) && r5.body?.success === false,
                `status=${r5.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 5: Subject Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 5: Subject payload validation --");

        {
            // Missing subject_code
            const r1 = await post("/api/subjects", { subject_name: "Data Structures", course_id: 1, credits: 4 });
            assert("Test 24: POST /api/subjects (missing subject_code) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Missing course_id
            const r2 = await post("/api/subjects", { subject_code: `DS_${timestamp}`, subject_name: "Data Structures", credits: 4 });
            assert("Test 25: POST /api/subjects (missing course_id) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Invalid credits (non-positive or string)
            const r3 = await post("/api/subjects", { subject_code: `DS_${timestamp}`, subject_name: "Data Structures", course_id: 1, credits: -2 });
            assert("Test 26: POST /api/subjects (invalid credits -2) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 6: Enrollment Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 6: Enrollment payload validation --");

        {
            // Missing student_id
            const r1 = await post("/api/enrollments", { course_id: 1, academic_year: "2025-2026" });
            assert("Test 27: POST /api/enrollments (missing student_id) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Missing course_id
            const r2 = await post("/api/enrollments", { student_id: 1, academic_year: "2025-2026" });
            assert("Test 28: POST /api/enrollments (missing course_id) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Invalid status
            const r3 = await post("/api/enrollments", { student_id: 1, course_id: 1, academic_year: "2025-2026", status: "INVALID_STATUS" });
            assert("Test 29: POST /api/enrollments (invalid status) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Non-existent student_id → 400 or 404
            const r4 = await post("/api/enrollments", { student_id: 999999, course_id: 1, academic_year: "2025-2026" });
            assert("Test 30: POST /api/enrollments (non-existent student_id) → 400 or 404",
                (r4.status === 400 || r4.status === 404) && r4.body?.success === false,
                `status=${r4.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 7: Attendance Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 7: Attendance payload validation --");

        {
            // Missing enrollment_id
            const r1 = await post("/api/attendance", { attendance_date: "2025-10-10", status: "PRESENT" });
            assert("Test 31: POST /api/attendance (missing enrollment_id) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Invalid status (e.g. MAYBE)
            const r2 = await post("/api/attendance", { enrollment_id: 1, attendance_date: "2025-10-10", status: "MAYBE" });
            assert("Test 32: POST /api/attendance (invalid status 'MAYBE') → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Invalid date format
            const r3 = await post("/api/attendance", { enrollment_id: 1, attendance_date: "not-a-date", status: "PRESENT" });
            assert("Test 33: POST /api/attendance (invalid attendance_date format) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 8: Examination & Results Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 8: Examination & Results payload validation --");

        {
            // Examination: missing exam_name
            const r1 = await post("/api/examinations", { course_id: 1, subject_id: 1, exam_date: "2025-11-15", max_marks: 100 });
            assert("Test 34: POST /api/examinations (missing exam_name) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Examination: invalid exam_type
            const r2 = await post("/api/examinations", { course_id: 1, subject_id: 1, exam_name: "Midterm", exam_type: "SURPRISE_QUIZ", exam_date: "2025-11-15", max_marks: 100 });
            assert("Test 35: POST /api/examinations (invalid exam_type) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Examination: invalid exam_date format
            const r3 = await post("/api/examinations", { course_id: 1, subject_id: 1, exam_name: "Midterm", exam_date: "2025-13-45", max_marks: 100 });
            assert("Test 36: POST /api/examinations (invalid exam_date) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Result: missing exam_id
            const r4 = await post("/api/results", { enrollment_id: 1, marks_obtained: 85 });
            assert("Test 37: POST /api/results (missing exam_id) → 400",
                r4.status === 400 && r4.body?.success === false,
                `status=${r4.status}`);

            // Result: negative marks_obtained
            const r5 = await post("/api/results", { exam_id: 1, enrollment_id: 1, marks_obtained: -10 });
            assert("Test 38: POST /api/results (negative marks_obtained) → 400",
                r5.status === 400 && r5.body?.success === false,
                `status=${r5.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 9: Fee Payload Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 9: Fee payload validation --");

        {
            // Missing student_id
            const r1 = await post("/api/fees", { amount: 5000, fee_type: "TUITION", due_date: "2025-12-31" });
            assert("Test 39: POST /api/fees (missing student_id) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Missing amount
            const r2 = await post("/api/fees", { student_id: 1, fee_type: "TUITION", due_date: "2025-12-31" });
            assert("Test 40: POST /api/fees (missing amount) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Negative amount
            const r3 = await post("/api/fees", { student_id: 1, amount: -500, fee_type: "TUITION", due_date: "2025-12-31" });
            assert("Test 41: POST /api/fees (negative amount) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Invalid fee_type
            const r4 = await post("/api/fees", { student_id: 1, amount: 5000, fee_type: "DONATION", due_date: "2025-12-31" });
            assert("Test 42: POST /api/fees (invalid fee_type) → 400",
                r4.status === 400 && r4.body?.success === false,
                `status=${r4.status}`);

            // Invalid status patch value
            const r5 = await patch("/api/fees/1/status", { status: "FORGIVEN" });
            assert("Test 43: PATCH /api/fees/1/status (invalid status 'FORGIVEN') → 400",
                r5.status === 400 && r5.body?.success === false,
                `status=${r5.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 10: Notification Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 10: Notification payload validation --");

        {
            // Missing title
            const r1 = await post("/api/notifications", { message: "Class postponed", target_role: "STUDENT" });
            assert("Test 44: POST /api/notifications (missing title) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Missing message
            const r2 = await post("/api/notifications", { title: "Urgent", target_role: "STUDENT" });
            assert("Test 45: POST /api/notifications (missing message) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Invalid target_role
            const r3 = await post("/api/notifications", { title: "Urgent", message: "Class postponed", target_role: "SUPERUSER" });
            assert("Test 46: POST /api/notifications (invalid target_role) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 11: Audit Log Append-Only Protection (PUT/PATCH/DELETE)
        // ------------------------------------------------------------------
        console.log("\n-- Section 11: Audit Log append-only protection --");

        {
            // PUT /api/audit-logs/1 → 404 (Route not defined/disabled)
            const r1 = await put("/api/audit-logs/1", { action: "MUTATED" });
            assert("Test 47: PUT /api/audit-logs/1 → 404 (append-only enforcement)",
                r1.status === 404,
                `status=${r1.status}`);

            // PATCH /api/audit-logs/1/status → 404
            const r2 = await patch("/api/audit-logs/1/status", { status: "MODIFIED" });
            assert("Test 48: PATCH /api/audit-logs/1/status → 404 (append-only enforcement)",
                r2.status === 404,
                `status=${r2.status}`);

            // DELETE /api/audit-logs/1 → 404
            const r3 = await del("/api/audit-logs/1");
            assert("Test 49: DELETE /api/audit-logs/1 → 404 (append-only enforcement)",
                r3.status === 404,
                `status=${r3.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 12: Schema & Seed Integrity Verification
        // ------------------------------------------------------------------
        console.log("\n-- Section 12: Schema & Seed Integrity --");

        assert("Test 50: database/schema.sql is byte-for-byte unchanged",
            fs.readFileSync(schemaPath, "utf8") === initialSchema);
        assert("Test 51: database/seed.sql is byte-for-byte unchanged",
            fs.readFileSync(seedPath, "utf8") === initialSeed);

    } catch (err) {
        console.error("\n  [ERROR] Unexpected exception:", err.message);
        failedCount++;
    } finally {
        // ------------------------------------------------------------------
        // TEARDOWN
        // ------------------------------------------------------------------
        console.log("\n-- Teardown --");
        if (testCreatedUserIds.length > 0) {
            try {
                const placeholders = testCreatedUserIds.map(() => "?").join(",");
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                const [leftover] = await db.query(
                    `SELECT user_id FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                console.log(`  [INFO] Deleted ${testCreatedUserIds.length} test user(s).`);
                assert("Test 52: Teardown verified — all test users removed from DB",
                    leftover.length === 0,
                    `Found ${leftover.length} leftover row(s)`);
            } catch (e) {
                console.error("  [ERROR] Teardown error:", e.message);
                failedCount++;
            }
        } else {
            assert("Test 52: Teardown verified — no test records were created", true);
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
            console.log("  [INFO] Ephemeral server closed.");
        }
        await db.end();

        console.log("\n==================================================");
        console.log(`PHASE 24 verifyPayloadValidation.js RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
