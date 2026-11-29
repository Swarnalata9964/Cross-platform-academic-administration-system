"use strict";

/**
 * Phase 24 — verifyAuditTrail.js
 * Audit Trail Creation, Actor Context & Immutability Test Suite
 *
 * Verifies audit log functionality:
 *   1. Access control (ADMIN permission checks for audit log reads)
 *   2. POST /api/audit-logs creation & payload validation
 *   3. Actor context binding (user_id from JWT token, actor_email & actor_role resolution)
 *   4. Query parameter filtering & search on audit logs
 *   5. Strict immutability enforcement (PUT, PATCH, DELETE on /api/audit-logs return 404)
 *   6. FK-safe reverse teardown (delete audit_logs FIRST, users SECOND)
 *
 * Safety & Teardown:
 *   - Ephemeral server on port 0 (OS assigned)
 *   - Tracks created log IDs (testCreatedLogIds) and user IDs (testCreatedUserIds)
 *   - finally block runs teardown in reverse FK order: audit_logs → users
 *   - All DELETE operations guarded against empty ID arrays
 *   - Byte-for-byte schema.sql and seed.sql integrity checks
 *   - No modification to application code, seed.sql, schema.sql, or .env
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
    const testCreatedLogIds  = [];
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

    // Integrity baseline
    const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
    const seedPath   = path.resolve(__dirname, "../../database/seed.sql");
    const initialSchema = fs.readFileSync(schemaPath, "utf8");
    const initialSeed   = fs.readFileSync(seedPath, "utf8");

    try {
        console.log("==================================================");
        console.log("PHASE 24 — verifyAuditTrail.js: Audit Log Coverage & Safety Suite");
        console.log("==================================================");

        // 1. Start ephemeral server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
        console.log(`\n  [INFO] Ephemeral server running on port ${port}`);

        // 2. Setup Test Users
        const timestamp = Date.now();
        const pwdHash = await bcrypt.hash("Password123!", 10);

        // Admin User
        const adminEmail = `p24_audit_admin_${timestamp}@test.edu`;
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [adminEmail, pwdHash]
        );
        const adminId = adminRes.insertId;
        testCreatedUserIds.push(adminId);
        const adminToken = generateToken({ user_id: adminId, email: adminEmail, role: "ADMIN" });
        const adminAuthHeader = { Authorization: `Bearer ${adminToken}` };

        // Faculty User
        const facultyEmail = `p24_audit_fac_${timestamp}@test.edu`;
        const [facRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [facultyEmail, pwdHash]
        );
        const facultyId = facRes.insertId;
        testCreatedUserIds.push(facultyId);
        const facultyToken = generateToken({ user_id: facultyId, email: facultyEmail, role: "FACULTY" });
        const facultyAuthHeader = { Authorization: `Bearer ${facultyToken}` };

        // Student User
        const studentEmail = `p24_audit_stu_${timestamp}@test.edu`;
        const [stuRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [studentEmail, pwdHash]
        );
        const studentId = stuRes.insertId;
        testCreatedUserIds.push(studentId);
        const studentToken = generateToken({ user_id: studentId, email: studentEmail, role: "STUDENT" });
        const studentAuthHeader = { Authorization: `Bearer ${studentToken}` };

        console.log(`  [INFO] Created Test Users — Admin: ${adminId}, Faculty: ${facultyId}, Student: ${studentId}`);

        // Shorthands
        const get   = (url, headers = adminAuthHeader) => makeRequest(port, { method: "GET", urlPath: url, headers });
        const post  = (url, body, headers = adminAuthHeader) => makeRequest(port, { method: "POST", urlPath: url, headers, body });
        const put   = (url, body, headers = adminAuthHeader) => makeRequest(port, { method: "PUT", urlPath: url, headers, body });
        const patch = (url, body, headers = adminAuthHeader) => makeRequest(port, { method: "PATCH", urlPath: url, headers, body });
        const del   = (url, headers = adminAuthHeader)       => makeRequest(port, { method: "DELETE", urlPath: url, headers });

        // ------------------------------------------------------------------
        // SECTION 1: Authentication & Authorization for GET /api/audit-logs
        // ------------------------------------------------------------------
        console.log("\n-- Section 1: Auth & RBAC for GET /api/audit-logs --");

        {
            // Unauthenticated request -> 401
            const rUnauth = await makeRequest(port, { method: "GET", urlPath: "/api/audit-logs" });
            assert("Test 1: GET /api/audit-logs (unauthenticated) → 401",
                rUnauth.status === 401 && rUnauth.body?.success === false,
                `status=${rUnauth.status}`);

            // Student user -> 403 Forbidden
            const rStu = await get("/api/audit-logs", studentAuthHeader);
            assert("Test 2: GET /api/audit-logs (STUDENT role) → 403 Forbidden",
                rStu.status === 403 && rStu.body?.success === false,
                `status=${rStu.status}`);

            // Faculty user -> 403 Forbidden
            const rFac = await get("/api/audit-logs", facultyAuthHeader);
            assert("Test 3: GET /api/audit-logs (FACULTY role) → 403 Forbidden",
                rFac.status === 403 && rFac.body?.success === false,
                `status=${rFac.status}`);

            // Admin user -> 200 OK
            const rAdmin = await get("/api/audit-logs", adminAuthHeader);
            assert("Test 4: GET /api/audit-logs (ADMIN role) → 200 OK",
                rAdmin.status === 200 && rAdmin.body?.success === true && Array.isArray(rAdmin.body?.audit_logs),
                `status=${rAdmin.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 2: POST /api/audit-logs Creation & Validation
        // ------------------------------------------------------------------
        console.log("\n-- Section 2: POST /api/audit-logs creation & validation --");

        {
            // Missing action
            const r1 = await post("/api/audit-logs", { entity_type: "COURSE", entity_id: 10 });
            assert("Test 5: POST /api/audit-logs (missing action) → 400",
                r1.status === 400 && r1.body?.success === false,
                `status=${r1.status}`);

            // Missing entity_type
            const r2 = await post("/api/audit-logs", { action: "CREATE", entity_id: 10 });
            assert("Test 6: POST /api/audit-logs (missing entity_type) → 400",
                r2.status === 400 && r2.body?.success === false,
                `status=${r2.status}`);

            // Missing entity_id
            const r3 = await post("/api/audit-logs", { action: "CREATE", entity_type: "COURSE" });
            assert("Test 7: POST /api/audit-logs (missing entity_id) → 400",
                r3.status === 400 && r3.body?.success === false,
                `status=${r3.status}`);

            // Invalid entity_id format (non-integer)
            const r4 = await post("/api/audit-logs", { action: "CREATE", entity_type: "COURSE", entity_id: "abc" });
            assert("Test 8: POST /api/audit-logs (non-integer entity_id) → 400",
                r4.status === 400 && r4.body?.success === false,
                `status=${r4.status}`);

            // Attempt to forge user_id in body → rejected or overridden with token's user_id
            const r5 = await post("/api/audit-logs", { action: "CREATE", entity_type: "COURSE", entity_id: 10, user_id: 99999 });
            assert("Test 9: POST /api/audit-logs (user_id in body) → 400 (forbidden field)",
                r5.status === 400 && r5.body?.success === false,
                `status=${r5.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 3: Actor Context & Audit Log Record Verification
        // ------------------------------------------------------------------
        console.log("\n-- Section 3: Actor Context & Entry Binding --");

        let logId1, logId2;

        {
            // 1. Admin creates audit log #1
            const rAdminLog = await post("/api/audit-logs", {
                action: "CREATE_TEST_COURSE",
                entity_type: "COURSES",
                entity_id: 501,
                details: { test: "admin_action_logged" }
            }, adminAuthHeader);

            assert("Test 10: Admin POST /api/audit-logs → 201 Created",
                rAdminLog.status === 201 && rAdminLog.body?.success === true && rAdminLog.body?.audit_log?.log_id > 0,
                `status=${rAdminLog.status}`);

            if (rAdminLog.body?.audit_log?.log_id) {
                logId1 = rAdminLog.body.audit_log.log_id;
                testCreatedLogIds.push(logId1);
            }

            // 2. Faculty attempts to create audit log -> 403 Forbidden (ADMIN-only route)
            const rFacLog = await post("/api/audit-logs", {
                action: "SUBMIT_GRADES",
                entity_type: "RESULTS",
                entity_id: 702,
                details: { test: "faculty_action_logged" }
            }, facultyAuthHeader);

            assert("Test 11: Faculty POST /api/audit-logs → 403 Forbidden (ADMIN-only policy)",
                rFacLog.status === 403 && rFacLog.body?.success === false,
                `status=${rFacLog.status}`);

            // 3. Admin creates audit log #2 (with RESULTS entity_type and 702 entity_id for filtering)
            const rAdminLog2 = await post("/api/audit-logs", {
                action: "SUBMIT_GRADES",
                entity_type: "RESULTS",
                entity_id: 702,
                details: { test: "admin_second_action" }
            }, adminAuthHeader);

            assert("Test 17: Admin POST second audit log → 201 Created",
                rAdminLog2.status === 201 && rAdminLog2.body?.success === true && rAdminLog2.body?.audit_log?.log_id > 0,
                `status=${rAdminLog2.status}`);

            if (rAdminLog2.body?.audit_log?.log_id) {
                logId2 = rAdminLog2.body.audit_log.log_id;
                testCreatedLogIds.push(logId2);
            }

            // 4. Fetch created log #1 by ID (Admin token)
            const rGet1 = await get(`/api/audit-logs/${logId1}`, adminAuthHeader);
            assert("Test 12: GET /api/audit-logs/:id (Entry 1) → 200 OK",
                rGet1.status === 200 && rGet1.body?.success === true,
                `status=${rGet1.status}`);

            const entry1 = rGet1.body?.audit_log;
            assert("Test 13: Entry 1 user_id matches Admin user_id",
                entry1?.user_id === adminId,
                `expected ${adminId}, got ${entry1?.user_id}`);
            assert("Test 14: Entry 1 actor_email matches Admin email",
                entry1?.actor_email === adminEmail,
                `expected ${adminEmail}, got ${entry1?.actor_email}`);
            assert("Test 15: Entry 1 actor_role matches 'ADMIN'",
                entry1?.actor_role === "ADMIN",
                `expected ADMIN, got ${entry1?.actor_role}`);
            assert("Test 16: Entry 1 action matches 'CREATE_TEST_COURSE'",
                entry1?.action === "CREATE_TEST_COURSE",
                `action=${entry1?.action}`);

            // 5. Fetch created log #2 by ID (Admin token)
            const rGet2 = await get(`/api/audit-logs/${logId2}`, adminAuthHeader);
            assert("Test 18: GET /api/audit-logs/:id (Entry 2) → 200 OK",
                rGet2.status === 200 && rGet2.body?.success === true,
                `status=${rGet2.status}`);

            const entry2 = rGet2.body?.audit_log;
            assert("Test 19: Entry 2 user_id matches Admin user_id",
                entry2?.user_id === adminId,
                `expected ${adminId}, got ${entry2?.user_id}`);
            assert("Test 20: Entry 2 actor_email matches Admin email",
                entry2?.actor_email === adminEmail,
                `expected ${adminEmail}, got ${entry2?.actor_email}`);
        }

        // ------------------------------------------------------------------
        // SECTION 4: Filtering & Searching Audit Logs
        // ------------------------------------------------------------------
        console.log("\n-- Section 4: Query Filtering & Search --");

        {
            // Filter by user_id
            const rUserFilter = await get(`/api/audit-logs?user_id=${facultyId}`);
            assert("Test 21: GET /api/audit-logs?user_id=<facultyId> → 200 OK",
                rUserFilter.status === 200 && rUserFilter.body?.success === true,
                `status=${rUserFilter.status}`);
            assert("Test 22: All returned logs match requested user_id",
                Array.isArray(rUserFilter.body?.audit_logs) &&
                rUserFilter.body.audit_logs.every(l => l.user_id === facultyId),
                `found non-matching user_id`);

            // Filter by action
            const rActionFilter = await get("/api/audit-logs?action=SUBMIT_GRADES");
            assert("Test 23: GET /api/audit-logs?action=SUBMIT_GRADES → 200 OK",
                rActionFilter.status === 200 && rActionFilter.body?.success === true,
                `status=${rActionFilter.status}`);
            assert("Test 24: All returned logs have action=SUBMIT_GRADES",
                Array.isArray(rActionFilter.body?.audit_logs) &&
                rActionFilter.body.audit_logs.every(l => l.action === "SUBMIT_GRADES"),
                `found non-matching action`);

            // Filter by entity_type
            const rEntityFilter = await get("/api/audit-logs?entity_type=RESULTS");
            assert("Test 25: GET /api/audit-logs?entity_type=RESULTS → 200 OK",
                rEntityFilter.status === 200 && rEntityFilter.body?.success === true,
                `status=${rEntityFilter.status}`);
            assert("Test 26: All returned logs have entity_type=RESULTS",
                Array.isArray(rEntityFilter.body?.audit_logs) &&
                rEntityFilter.body.audit_logs.every(l => l.entity_type === "RESULTS"),
                `found non-matching entity_type`);

            // Filter by entity_id
            const rIdFilter = await get("/api/audit-logs?entity_id=702");
            assert("Test 27: GET /api/audit-logs?entity_id=702 → 200 OK",
                rIdFilter.status === 200 && rIdFilter.body?.success === true,
                `status=${rIdFilter.status}`);
            assert("Test 28: All returned logs have entity_id=702",
                Array.isArray(rIdFilter.body?.audit_logs) &&
                rIdFilter.body.audit_logs.every(l => Number(l.entity_id) === 702),
                `found non-matching entity_id`);

            // Search filter
            const rSearch = await get("/api/audit-logs?search=CREATE_TEST_COURSE");
            assert("Test 29: GET /api/audit-logs?search=CREATE_TEST_COURSE → 200 OK",
                rSearch.status === 200 && rSearch.body?.success === true,
                `status=${rSearch.status}`);
            assert("Test 30: Search results contain at least 1 log",
                Array.isArray(rSearch.body?.audit_logs) && rSearch.body.audit_logs.length >= 1,
                `count=${rSearch.body?.audit_logs?.length}`);
        }

        // ------------------------------------------------------------------
        // SECTION 5: Immutability Enforcement
        // ------------------------------------------------------------------
        console.log("\n-- Section 5: Immutability & Forbidden Mutations --");

        {
            // PUT /api/audit-logs/:id -> 404
            const rPut = await put(`/api/audit-logs/${logId1}`, { action: "ALTERED" });
            assert("Test 31: PUT /api/audit-logs/:id → 404 Not Found (immutable)",
                rPut.status === 404,
                `status=${rPut.status}`);

            // PATCH /api/audit-logs/:id -> 404
            const rPatch = await patch(`/api/audit-logs/${logId1}`, { details: "tampered" });
            assert("Test 32: PATCH /api/audit-logs/:id → 404 Not Found (immutable)",
                rPatch.status === 404,
                `status=${rPatch.status}`);

            // DELETE /api/audit-logs/:id -> 404
            const rDel = await del(`/api/audit-logs/${logId1}`);
            assert("Test 33: DELETE /api/audit-logs/:id → 404 Not Found (immutable via API)",
                rDel.status === 404,
                `status=${rDel.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 6: Schema & Seed Integrity
        // ------------------------------------------------------------------
        console.log("\n-- Section 6: Schema & Seed Integrity --");

        assert("Test 34: database/schema.sql is byte-for-byte unchanged",
            fs.readFileSync(schemaPath, "utf8") === initialSchema);
        assert("Test 35: database/seed.sql is byte-for-byte unchanged",
            fs.readFileSync(seedPath, "utf8") === initialSeed);

    } catch (err) {
        console.error("\n  [ERROR] Unexpected exception:", err.message);
        failedCount++;
    } finally {
        // ------------------------------------------------------------------
        // TEARDOWN — Foreign Key Order: audit_logs FIRST, users SECOND
        // ------------------------------------------------------------------
        console.log("\n-- Teardown (Foreign-Key Safe Order) --");

        // 1. Delete created audit logs FIRST
        if (testCreatedLogIds.length > 0) {
            try {
                const placeholders = testCreatedLogIds.map(() => "?").join(",");
                await db.query(
                    `DELETE FROM audit_logs WHERE log_id IN (${placeholders})`,
                    testCreatedLogIds
                );
                const [leftoverLogs] = await db.query(
                    `SELECT log_id FROM audit_logs WHERE log_id IN (${placeholders})`,
                    testCreatedLogIds
                );
                console.log(`  [INFO] Deleted ${testCreatedLogIds.length} test audit log(s).`);
                assert("Test 36: Teardown step 1 — test audit logs deleted from DB",
                    leftoverLogs.length === 0,
                    `Found ${leftoverLogs.length} leftover log(s)`);
            } catch (e) {
                console.error("  [ERROR] Audit log teardown error:", e.message);
                failedCount++;
            }
        } else {
            assert("Test 36: Teardown step 1 — no test audit logs were created", true);
        }

        // 2. Delete created test users SECOND
        if (testCreatedUserIds.length > 0) {
            try {
                const placeholders = testCreatedUserIds.map(() => "?").join(",");
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                const [leftoverUsers] = await db.query(
                    `SELECT user_id FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                console.log(`  [INFO] Deleted ${testCreatedUserIds.length} test user(s).`);
                assert("Test 37: Teardown step 2 — test users deleted from DB",
                    leftoverUsers.length === 0,
                    `Found ${leftoverUsers.length} leftover user(s)`);
            } catch (e) {
                console.error("  [ERROR] User teardown error:", e.message);
                failedCount++;
            }
        } else {
            assert("Test 37: Teardown step 2 — no test users were created", true);
        }

        // Close server and database pool
        if (server) {
            await new Promise((resolve) => server.close(resolve));
            console.log("  [INFO] Ephemeral server closed.");
        }
        await db.end();

        console.log("\n==================================================");
        console.log(`PHASE 24 verifyAuditTrail.js RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
