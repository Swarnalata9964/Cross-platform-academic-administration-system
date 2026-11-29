"use strict";

/**
 * Phase 16 — Audit Logs Management Verification Test Suite
 * 88 comprehensive tests covering authentication, authorization, immutability,
 * actor integrity, validation rules, creation & business logic, GET by ID,
 * list filters, search, security, schema integrity, and teardown.
 */

const http = require("http");
const path = require("path");
const fs = require("fs");
const bcrypt = require("bcrypt");
const app = require("../app");
const db = require("../config/database");
const { generateToken } = require("../utils/token");

// ---------------------------------------------------------------------------
// HTTP helper — wrapper around http.request using Promises
// ---------------------------------------------------------------------------
const makeRequest = (port, { method = "GET", path: urlPath, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const bodyStr = body !== null ? JSON.stringify(body) : null;
        const opts = {
            hostname: "127.0.0.1",
            port,
            path: urlPath,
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

// ---------------------------------------------------------------------------
// Main Test Runner
// ---------------------------------------------------------------------------
(async () => {
    let server;
    let port;

    // Tracking arrays for reverse FK teardown
    const testCreatedLogIds = [];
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

        // 2. Setup Test Users (ADMIN, FACULTY, STUDENT)
        const [adminUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [`admin_p16_${runId}@example.com`, pwdHash]
        );
        const adminUserId = adminUserRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const adminToken = generateToken({ user_id: adminUserId, email: `admin_p16_${runId}@example.com`, role: "ADMIN" });

        const [facultyUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`faculty_p16_${runId}@example.com`, pwdHash]
        );
        const facultyUserId = facultyUserRes.insertId;
        testCreatedUserIds.push(facultyUserId);
        const facultyToken = generateToken({ user_id: facultyUserId, email: `faculty_p16_${runId}@example.com`, role: "FACULTY" });

        const [studentUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`student_p16_${runId}@example.com`, pwdHash]
        );
        const studentUserId = studentUserRes.insertId;
        testCreatedUserIds.push(studentUserId);
        const studentToken = generateToken({ user_id: studentUserId, email: `student_p16_${runId}@example.com`, role: "STUDENT" });

        console.log("==================================================");
        console.log("PHASE 16 — AUDIT LOGS MANAGEMENT VERIFICATION TEST");
        console.log("==================================================");

        // -------------------------------------------------------------------
        // 1. AUTHENTICATION & SECURITY (Tests 1–8)
        // -------------------------------------------------------------------
        {
            const res1 = await makeRequest(port, { method: "GET", path: "/api/audit-logs" });
            assert("Test 1: GET /api/audit-logs without token returns 401", res1.status === 401);

            const res2 = await makeRequest(port, { method: "GET", path: "/api/audit-logs/1" });
            assert("Test 2: GET /api/audit-logs/:id without token returns 401", res2.status === 401);

            const res3 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", body: { action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 3: POST /api/audit-logs without token returns 401", res3.status === 401);

            const res4 = await makeRequest(port, { method: "GET", path: "/api/audit-logs", headers: { Authorization: "InvalidHeaderFormat" } });
            assert("Test 4: GET /api/audit-logs with malformed header returns 401", res4.status === 401);

            const res5 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: "Bearer bad.jwt.token" }, body: { action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 5: POST /api/audit-logs with invalid JWT returns 401", res5.status === 401);

            const expiredToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjoxLCJlbWFpbCI6InRlc3RAZXhhbXBsZS5jb20iLCJyb2xlIjoiQURNSU4iLCJpYXQiOjE2MDAwMDAwMDAsImV4cCI6MTYwMDAwMDAwMH0.signature";
            const res6 = await makeRequest(port, { method: "GET", path: "/api/audit-logs", headers: { Authorization: `Bearer ${expiredToken}` } });
            assert("Test 6: GET /api/audit-logs with expired JWT returns 401", res6.status === 401);

            const res7 = await makeRequest(port, { method: "PUT", path: "/api/audit-logs/1" });
            assert("Test 7: PUT /api/audit-logs/1 without token returns 401", res7.status === 401);

            const res8 = await makeRequest(port, { method: "DELETE", path: "/api/audit-logs/1" });
            assert("Test 8: DELETE /api/audit-logs/1 without token returns 401", res8.status === 401);
        }

        // -------------------------------------------------------------------
        // 2. AUTHORIZATION & RBAC RESTRICTIONS (Tests 9–20)
        // -------------------------------------------------------------------
        let seedLogId;
        {
            const res9 = await makeRequest(port, { method: "GET", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 9: ADMIN GET /api/audit-logs returns 200", res9.status === 200 && res9.body.success === true && Array.isArray(res9.body.audit_logs));

            // Create initial seed audit log as ADMIN
            const createRes = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { action: "CREATE", entity_type: "COURSE", entity_id: 101, details: "Created course CS101" }
            });
            assert("Test 11: ADMIN POST /api/audit-logs returns 201", createRes.status === 201 && createRes.body.success === true);
            if (createRes.body.audit_log && createRes.body.audit_log.log_id) {
                seedLogId = createRes.body.audit_log.log_id;
                testCreatedLogIds.push(seedLogId);
            }

            const res10 = await makeRequest(port, { method: "GET", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 10: ADMIN GET /api/audit-logs/:id returns 200", res10.status === 200 && res10.body.success === true && res10.body.audit_log.log_id === seedLogId);

            const res12 = await makeRequest(port, { method: "GET", path: "/api/audit-logs", headers: { Authorization: `Bearer ${facultyToken}` } });
            assert("Test 12: FACULTY GET /api/audit-logs rejected with 403", res12.status === 403);

            const res13 = await makeRequest(port, { method: "GET", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${facultyToken}` } });
            assert("Test 13: FACULTY GET /api/audit-logs/:id rejected with 403", res13.status === 403);

            const res14 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${facultyToken}` }, body: { action: "CREATE", entity_type: "COURSE", entity_id: 102 } });
            assert("Test 14: FACULTY POST /api/audit-logs rejected with 403", res14.status === 403);

            const res15 = await makeRequest(port, { method: "GET", path: "/api/audit-logs", headers: { Authorization: `Bearer ${studentToken}` } });
            assert("Test 15: STUDENT GET /api/audit-logs rejected with 403", res15.status === 403);

            const res16 = await makeRequest(port, { method: "GET", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${studentToken}` } });
            assert("Test 16: STUDENT GET /api/audit-logs/:id rejected with 403", res16.status === 403);

            const res17 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${studentToken}` }, body: { action: "CREATE", entity_type: "COURSE", entity_id: 103 } });
            assert("Test 17: STUDENT POST /api/audit-logs rejected with 403", res17.status === 403);

            const res18 = await makeRequest(port, { method: "PUT", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${facultyToken}` } });
            assert("Test 18: FACULTY PUT /api/audit-logs/:id rejected with 403", res18.status === 403);

            const res19 = await makeRequest(port, { method: "PATCH", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${studentToken}` } });
            assert("Test 19: STUDENT PATCH /api/audit-logs/:id rejected with 403", res19.status === 403);

            const res20 = await makeRequest(port, { method: "DELETE", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${facultyToken}` } });
            assert("Test 20: FACULTY DELETE /api/audit-logs/:id rejected with 403", res20.status === 403);
        }

        // -------------------------------------------------------------------
        // 3. IMMUTABILITY & WRITE SAFETY (Tests 21–30)
        // -------------------------------------------------------------------
        {
            const res21 = await makeRequest(port, { method: "PUT", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "MODIFIED" } });
            assert("Test 21: ADMIN PUT /api/audit-logs/:id returns 404 (route disabled)", res21.status === 404);

            const res22 = await makeRequest(port, { method: "PATCH", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "MODIFIED" } });
            assert("Test 22: ADMIN PATCH /api/audit-logs/:id returns 404 (route disabled)", res22.status === 404);

            const res23 = await makeRequest(port, { method: "DELETE", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 23: ADMIN DELETE /api/audit-logs/:id returns 404 (route disabled)", res23.status === 404);

            // Verify log content unchanged in DB
            const verifyLog = await makeRequest(port, { method: "GET", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 24: Audit log action remains unchanged after PUT/PATCH attempt", verifyLog.body.audit_log.action === "CREATE");
            assert("Test 25: Audit log record persists after DELETE attempt", verifyLog.status === 200 && verifyLog.body.audit_log.log_id === seedLogId);

            const res26 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { user_id: 9999, action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 26: POST with user_id in body rejected with 400", res26.status === 400 && res26.body.success === false);

            const res27 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { log_id: 9999, action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 27: POST with log_id in body rejected with 400", res27.status === 400 && res27.body.success === false);

            const res28 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { created_at: "2026-01-01 00:00:00", action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 28: POST with created_at in body rejected with 400", res28.status === 400 && res28.body.success === false);

            const res29 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { password_hash: "secret", action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 29: POST with password_hash in body rejected with 400", res29.status === 400 && res29.body.success === false);

            const res30 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { credentials: "secret", action: "TEST", entity_type: "USER", entity_id: 1 } });
            assert("Test 30: POST with credentials in body rejected with 400", res30.status === 400 && res30.body.success === false);
        }

        // -------------------------------------------------------------------
        // 4. ACTOR INTEGRITY (Tests 31–32)
        // -------------------------------------------------------------------
        {
            const res31 = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { action: "LOGIN", entity_type: "USER", entity_id: adminUserId }
            });
            assert("Test 31: Audit log user_id strictly equals JWT admin user_id", res31.status === 201 && res31.body.audit_log.user_id === adminUserId);
            if (res31.body.audit_log && res31.body.audit_log.log_id) {
                testCreatedLogIds.push(res31.body.audit_log.log_id);
            }

            const res32 = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { user_id: facultyUserId, action: "LOGIN", entity_type: "USER", entity_id: facultyUserId }
            });
            assert("Test 32: Client cannot forge actor user_id in payload (400 Bad Request)", res32.status === 400 && res32.body.success === false);
        }

        // -------------------------------------------------------------------
        // 5. VALIDATION RULES (Tests 33–50)
        // -------------------------------------------------------------------
        {
            const res33 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { entity_type: "USER", entity_id: 1 } });
            assert("Test 33: POST without action returns 400", res33.status === 400);

            const res34 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "   ", entity_type: "USER", entity_id: 1 } });
            assert("Test 34: POST with empty action returns 400", res34.status === 400);

            const res35 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "A".repeat(51), entity_type: "USER", entity_id: 1 } });
            assert("Test 35: POST with action > 50 chars returns 400", res35.status === 400);

            const res36 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_id: 1 } });
            assert("Test 36: POST without entity_type returns 400", res36.status === 400);

            const res37 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_type: "   ", entity_id: 1 } });
            assert("Test 37: POST with empty entity_type returns 400", res37.status === 400);

            const res38 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_type: "E".repeat(51), entity_id: 1 } });
            assert("Test 38: POST with entity_type > 50 chars returns 400", res38.status === 400);

            const res39 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_type: "USER" } });
            assert("Test 39: POST without entity_id returns 400", res39.status === 400);

            const res40 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_type: "USER", entity_id: 0 } });
            assert("Test 40: POST with entity_id = 0 returns 400", res40.status === 400);

            const res41 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_type: "USER", entity_id: -5 } });
            assert("Test 41: POST with negative entity_id returns 400", res41.status === 400);

            const res42 = await makeRequest(port, { method: "POST", path: "/api/audit-logs", headers: { Authorization: `Bearer ${adminToken}` }, body: { action: "CREATE", entity_type: "USER", entity_id: "abc" } });
            assert("Test 42: POST with non-numeric entity_id returns 400", res42.status === 400);

            const res43 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?user_id=abc", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 43: GET list with invalid user_id filter returns 400", res43.status === 400);

            const res44 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?entity_id=abc", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 44: GET list with invalid entity_id filter returns 400", res44.status === 400);

            const res45 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?action=${"A".repeat(51)}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 45: GET list with action filter > 50 chars returns 400", res45.status === 400);

            const res46 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?entity_type=${"E".repeat(51)}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 46: GET list with entity_type filter > 50 chars returns 400", res46.status === 400);

            const res47 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?start_date=2026-13-45", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 47: GET list with invalid start_date format returns 400", res47.status === 400);

            const res48 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?end_date=2026-02-31", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 48: GET list with invalid end_date format returns 400", res48.status === 400);

            const res49 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?search=${"S".repeat(101)}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 49: GET list with search filter > 100 chars returns 400", res49.status === 400);

            const res50 = await makeRequest(port, { method: "GET", path: "/api/audit-logs/xyz", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 50: GET by ID with invalid ID parameter returns 400", res50.status === 400);
        }

        // -------------------------------------------------------------------
        // 6. CREATION & BUSINESS LOGIC (Tests 51–62)
        // -------------------------------------------------------------------
        let logWithJsonId;
        let logWithNullDetailsId;
        {
            const res51 = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { action: "STATUS_CHANGE", entity_type: "STUDENT", entity_id: 10, details: "Student status updated to ACTIVE" }
            });
            assert("Test 51: ADMIN creates audit log with text details returns 201", res51.status === 201);
            assert("Test 52: Response contains success: true and audit_log object", res51.body.success === true && typeof res51.body.audit_log === "object");
            assert("Test 53: Returned audit log has default created_at timestamp", typeof res51.body.audit_log.created_at === "string" && res51.body.audit_log.created_at.length > 0);
            if (res51.body.audit_log && res51.body.audit_log.log_id) {
                testCreatedLogIds.push(res51.body.audit_log.log_id);
            }

            const jsonObjectDetails = { old_status: "PENDING", new_status: "PAID", amount: 500.00 };
            const res54 = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { action: "RECORD_PAYMENT", entity_type: "FEE", entity_id: 25, details: jsonObjectDetails }
            });
            assert("Test 54: ADMIN creates audit log with JSON object details returns 201", res54.status === 201);
            if (res54.body.audit_log && res54.body.audit_log.log_id) {
                logWithJsonId = res54.body.audit_log.log_id;
                testCreatedLogIds.push(logWithJsonId);
                const parsed = JSON.parse(res54.body.audit_log.details);
                assert("Test 55: JSON details object correctly serialized to string", parsed.old_status === "PENDING" && parsed.amount === 500.00);
            }

            const res56 = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { action: "DELETE", entity_type: "NOTIFICATION", entity_id: 40 }
            });
            assert("Test 56: ADMIN creates audit log with null details returns 201", res56.status === 201);
            if (res56.body.audit_log && res56.body.audit_log.log_id) {
                logWithNullDetailsId = res56.body.audit_log.log_id;
                testCreatedLogIds.push(logWithNullDetailsId);
                assert("Test 57: Details is null in returned audit log", res56.body.audit_log.details === null);
            }

            const res58 = await makeRequest(port, {
                method: "POST",
                path: "/api/audit-logs",
                headers: { Authorization: `Bearer ${adminToken}` },
                body: { action: "   PASSWORD_CHANGE   ", entity_type: "   USER   ", entity_id: 5 }
            });
            assert("Test 58: Action stored with trimmed whitespace", res58.status === 201 && res58.body.audit_log.action === "PASSWORD_CHANGE");
            assert("Test 59: Entity_type stored with trimmed whitespace", res58.body.audit_log.entity_type === "USER");
            if (res58.body.audit_log && res58.body.audit_log.log_id) {
                testCreatedLogIds.push(res58.body.audit_log.log_id);
            }

            // Test entity types support
            const entityTypes = ["DEPARTMENT", "FACULTY", "SUBJECT", "ENROLLMENT", "ATTENDANCE", "EXAMINATION", "RESULT", "TIMETABLE"];
            let entityTypesPassed = true;
            for (let i = 0; i < entityTypes.length; i++) {
                const eRes = await makeRequest(port, {
                    method: "POST",
                    path: "/api/audit-logs",
                    headers: { Authorization: `Bearer ${adminToken}` },
                    body: { action: "UPDATE", entity_type: entityTypes[i], entity_id: i + 1 }
                });
                if (eRes.status !== 201) entityTypesPassed = false;
                if (eRes.body.audit_log && eRes.body.audit_log.log_id) {
                    testCreatedLogIds.push(eRes.body.audit_log.log_id);
                }
            }
            assert("Test 60: System supports diverse entity_type values", entityTypesPassed);

            // Test actions support
            const actionsList = ["PUBLISH_NOTIFICATION", "STATUS_CHANGE"];
            let actionsPassed = true;
            for (let i = 0; i < actionsList.length; i++) {
                const aRes = await makeRequest(port, {
                    method: "POST",
                    path: "/api/audit-logs",
                    headers: { Authorization: `Bearer ${adminToken}` },
                    body: { action: actionsList[i], entity_type: "NOTIFICATION", entity_id: i + 50 }
                });
                if (aRes.status !== 201) actionsPassed = false;
                if (aRes.body.audit_log && aRes.body.audit_log.log_id) {
                    testCreatedLogIds.push(aRes.body.audit_log.log_id);
                }
            }
            assert("Test 61: System supports diverse free-form action values", actionsPassed);

            // Database persistence verification
            const [dbRows] = await db.query("SELECT log_id, action FROM audit_logs WHERE log_id = ?", [logWithJsonId]);
            assert("Test 62: Created audit log persisted correctly in database", dbRows.length === 1 && dbRows[0].action === "RECORD_PAYMENT");
        }

        // -------------------------------------------------------------------
        // 7. GET BY ID & CRUD CORRECTNESS (Tests 63–74)
        // -------------------------------------------------------------------
        {
            const res63 = await makeRequest(port, { method: "GET", path: `/api/audit-logs/${seedLogId}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 63: ADMIN GET /api/audit-logs/:id with valid ID returns 200", res63.status === 200);
            assert("Test 64: Response envelope contains success: true and audit_log", res63.body.success === true && typeof res63.body.audit_log === "object");
            assert("Test 65: Audit log contains actor_email joined from users", res63.body.audit_log.actor_email === `admin_p16_${runId}@example.com`);
            assert("Test 66: Audit log contains actor_role joined from users", res63.body.audit_log.actor_role === "ADMIN");
            assert("Test 67: Audit log contains log_id matching requested ID", res63.body.audit_log.log_id === seedLogId);
            assert("Test 68: Audit log contains user_id matching actor", res63.body.audit_log.user_id === adminUserId);
            assert("Test 69: Audit log response excludes password_hash", res63.body.audit_log.password_hash === undefined);
            assert("Test 70: Audit log created_at formatted as YYYY-MM-DD HH:mm:ss", /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(res63.body.audit_log.created_at));

            const res71 = await makeRequest(port, { method: "GET", path: "/api/audit-logs/999999", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 71: GET /api/audit-logs/:id with non-existent ID returns 404", res71.status === 404);
            assert("Test 72: Non-existent response contains success: false and message", res71.body.success === false && typeof res71.body.message === "string");

            const res73 = await makeRequest(port, { method: "GET", path: "/api/audit-logs/0", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 73: GET /api/audit-logs/0 returns 400", res73.status === 400);

            const res74 = await makeRequest(port, { method: "GET", path: "/api/audit-logs/-1", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 74: GET /api/audit-logs/-1 returns 400", res74.status === 400);
        }

        // -------------------------------------------------------------------
        // 8. LIST FILTERS & SEARCH (Tests 75–84)
        // -------------------------------------------------------------------
        {
            const res75 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?user_id=${adminUserId}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 75: Filter by user_id returns matching records", res75.status === 200 && res75.body.audit_logs.every((l) => l.user_id === adminUserId));

            const res76 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?action=RECORD_PAYMENT", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 76: Filter by action returns matching records", res76.status === 200 && res76.body.audit_logs.length >= 1 && res76.body.audit_logs.every((l) => l.action === "RECORD_PAYMENT"));

            const res77 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?entity_type=FEE", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 77: Filter by entity_type returns matching records", res77.status === 200 && res77.body.audit_logs.length >= 1 && res77.body.audit_logs.every((l) => l.entity_type === "FEE"));

            const res78 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?entity_id=25", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 78: Filter by entity_id returns matching records", res78.status === 200 && res78.body.audit_logs.length >= 1 && res78.body.audit_logs.every((l) => l.entity_id === 25));

            const todayStr = new Date().toISOString().slice(0, 10);
            const res79 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?start_date=${todayStr}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 79: Filter by start_date returns matching records", res79.status === 200 && res79.body.audit_logs.length >= 1);

            const res80 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?end_date=${todayStr}`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 80: Filter by end_date returns matching records", res80.status === 200 && res80.body.audit_logs.length >= 1);

            const res81 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?search=PAYMENT", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 81: Search substring matching action returns records", res81.status === 200 && res81.body.audit_logs.some((l) => l.action === "RECORD_PAYMENT"));

            const res82 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?search=STUDENT", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 82: Search substring matching entity_type returns records", res82.status === 200 && res82.body.audit_logs.some((l) => l.entity_type === "STUDENT"));

            const res83 = await makeRequest(port, { method: "GET", path: "/api/audit-logs?search=CS101", headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 83: Search substring matching details returns records", res83.status === 200 && res83.body.audit_logs.some((l) => l.details && l.details.includes("CS101")));

            const res84 = await makeRequest(port, { method: "GET", path: `/api/audit-logs?user_id=${adminUserId}&action=RECORD_PAYMENT&entity_type=FEE`, headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 84: Combined multi-criteria filters return matching records", res84.status === 200 && res84.body.audit_logs.length >= 1 && res84.body.audit_logs[0].action === "RECORD_PAYMENT");
        }

        // -------------------------------------------------------------------
        // 9. SECURITY, SCHEMA INTEGRITY & TEARDOWN (Tests 85–88)
        // -------------------------------------------------------------------
        {
            const res85 = await makeRequest(port, { method: "GET", path: encodeURI("/api/audit-logs?action=' OR '1'='1"), headers: { Authorization: `Bearer ${adminToken}` } });
            assert("Test 85: SQL injection attempt in action filter safely sanitized", res85.status === 200 && res85.body.audit_logs.length === 0);

            const currentSchemaContent = fs.readFileSync(schemaPath, "utf8");
            assert("Test 86: database/schema.sql byte-for-byte unchanged", currentSchemaContent === initialSchemaContent);

            const currentSeedContent = fs.readFileSync(seedPath, "utf8");
            assert("Test 87: database/seed.sql byte-for-byte unchanged", currentSeedContent === initialSeedContent);
        }

    } catch (err) {
        console.error("Test execution exception:", err);
        failedCount++;
    } finally {
        // Reverse Foreign-Key Teardown
        console.log("\nExecuting Teardown Cleanup...");
        try {
            if (testCreatedLogIds.length > 0) {
                const placeholders = testCreatedLogIds.map(() => "?").join(",");
                await db.query(`DELETE FROM audit_logs WHERE log_id IN (${placeholders})`, testCreatedLogIds);
                console.log(`Cleaned up ${testCreatedLogIds.length} test audit log records.`);
            }

            if (testCreatedUserIds.length > 0) {
                const placeholders = testCreatedUserIds.map(() => "?").join(",");
                await db.query(`DELETE FROM users WHERE user_id IN (${placeholders})`, testCreatedUserIds);
                console.log(`Cleaned up ${testCreatedUserIds.length} test user records.`);
            }

            // Verify zero leftover test records
            if (testCreatedLogIds.length > 0) {
                const placeholders = testCreatedLogIds.map(() => "?").join(",");
                const [leftoverLogs] = await db.query(`SELECT log_id FROM audit_logs WHERE log_id IN (${placeholders})`, testCreatedLogIds);
                assert("Test 88: Teardown verified — zero leftover test audit log records", leftoverLogs.length === 0, `Found ${leftoverLogs.length} leftover logs`);
            } else {
                assert("Test 88: Teardown verified — zero leftover test audit log records", true);
            }
        } catch (cleanupErr) {
            console.error("Teardown error:", cleanupErr.message);
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }

        console.log("\n==================================================");
        console.log(`PHASE 16 TEST RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
})();
