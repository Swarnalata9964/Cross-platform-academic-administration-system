"use strict";

/**
 * Phase 24 — verifyAuthMe.js
 * GET /api/auth/me — Field Completeness & Role Coverage Test Suite
 *
 * Tests NOT already covered by Phase 22 verifyAuth.js (Tests 7–10):
 *   1.  No token → 401 (already covered; included here as environment sanity check)
 *   2.  Malformed Authorization header → 401 (sanity)
 *   3.  Invalid / tampered token → 401 (sanity)
 *   4.  ADMIN token → 200; all four required fields present; no password_hash
 *   5.  FACULTY token → 200; role field = "FACULTY"; no password_hash
 *   6.  STUDENT token → 200; role field = "STUDENT"; no password_hash
 *   7.  user_id in response matches the DB user_id used to generate the token
 *   8.  email in response matches the exact email inserted in setup
 *   9.  status in response = "ACTIVE" for active test users
 *  10.  INACTIVE user token → 403 "Account is inactive"
 *  11.  Token referencing a non-existent user_id → 404 "User not found"
 *  12.  Schema byte-for-byte unchanged after all tests
 *
 * Safety:
 *   - Ephemeral server on port 0 (OS-assigned); never touches port 5000
 *   - Creates 3 dedicated test users (ADMIN, FACULTY, STUDENT) + 1 INACTIVE
 *   - All four users tracked in testCreatedUserIds array
 *   - finally block deletes all test users by user_id IN (...) then closes
 *   - No writes to any table other than users
 *   - No modifications to schema.sql, seed.sql, .env, or application code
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
// HTTP helper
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
// Main test runner
// ---------------------------------------------------------------------------
(async () => {
    let server;
    let port;

    // Track every user_id created so teardown can DELETE them safely
    const testCreatedUserIds = [];

    let passedCount = 0;
    let failedCount = 0;

    const assert = (testName, condition, details = "") => {
        if (condition) {
            console.log(`  [PASS] ${testName}`);
            passedCount++;
        } else {
            console.error(`  [FAIL] ${testName}: ${details}`);
            failedCount++;
        }
    };

    // Read schema for byte-for-byte integrity check at end
    const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
    const seedPath   = path.resolve(__dirname, "../../database/seed.sql");
    const initialSchema = fs.readFileSync(schemaPath, "utf8");
    const initialSeed   = fs.readFileSync(seedPath,   "utf8");

    console.log("==================================================");
    console.log("PHASE 24 — verifyAuthMe.js: GET /api/auth/me Tests");
    console.log("==================================================");

    try {
        // ------------------------------------------------------------------
        // SETUP: ephemeral server + 4 dedicated test users
        // ------------------------------------------------------------------
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
        console.log(`\n  [INFO] Ephemeral server listening on port ${port}`);

        const runId  = Date.now();
        const pwHash = await bcrypt.hash(`TestPass_${runId}!`, 10);

        // 1. ADMIN user (ACTIVE)
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p24_admin_${runId}@academic.test`, pwHash]
        );
        const adminUserId = adminRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const adminToken = generateToken({ user_id: adminUserId, role: "ADMIN" });

        // 2. FACULTY user (ACTIVE)
        const [facultyRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'FACULTY', 'ACTIVE', NOW())",
            [`p24_faculty_${runId}@academic.test`, pwHash]
        );
        const facultyUserId = facultyRes.insertId;
        testCreatedUserIds.push(facultyUserId);
        const facultyToken = generateToken({ user_id: facultyUserId, role: "FACULTY" });

        // 3. STUDENT user (ACTIVE)
        const [studentRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'ACTIVE', NOW())",
            [`p24_student_${runId}@academic.test`, pwHash]
        );
        const studentUserId = studentRes.insertId;
        testCreatedUserIds.push(studentUserId);
        const studentToken = generateToken({ user_id: studentUserId, role: "STUDENT" });

        // 4. INACTIVE user (to test 403 on /auth/me)
        const [inactiveRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'INACTIVE', NOW())",
            [`p24_inactive_${runId}@academic.test`, pwHash]
        );
        const inactiveUserId = inactiveRes.insertId;
        testCreatedUserIds.push(inactiveUserId);
        // Token for an INACTIVE user — valid JWT signature but account is inactive
        const inactiveToken = generateToken({ user_id: inactiveUserId, role: "STUDENT" });

        // Token pointing to a user_id that does not exist in DB
        const phantomToken = generateToken({ user_id: 999999999, role: "ADMIN" });

        console.log(`  [INFO] Created 4 test users (IDs: ${testCreatedUserIds.join(", ")})\n`);

        // ------------------------------------------------------------------
        // SECTION 1: Unauthenticated / Malformed Token Guards (Tests 1–3)
        // ------------------------------------------------------------------
        console.log("-- Section 1: Token Guard Sanity Checks --");

        // Test 1: No Authorization header
        {
            const r = await makeRequest(port, { method: "GET", path: "/api/auth/me" });
            assert(
                "Test 1: No token → 401",
                r.status === 401 && r.body?.success === false,
                `status=${r.status} body=${JSON.stringify(r.body)}`
            );
        }

        // Test 2: Malformed Authorization header (not "Bearer <token>")
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: "Token abc123" }
            });
            assert(
                "Test 2: Malformed Authorization header (not Bearer) → 401",
                r.status === 401 && r.body?.success === false,
                `status=${r.status} body=${JSON.stringify(r.body)}`
            );
        }

        // Test 3: Tampered / invalid token signature
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.fake.signature" }
            });
            assert(
                "Test 3: Invalid/tampered token signature → 401",
                r.status === 401 && r.body?.success === false,
                `status=${r.status} body=${JSON.stringify(r.body)}`
            );
        }

        // ------------------------------------------------------------------
        // SECTION 2: Per-Role Field Completeness (Tests 4–9)
        // ------------------------------------------------------------------
        console.log("\n-- Section 2: Per-Role Field Completeness --");

        // Test 4: ADMIN — all required fields present, no password_hash
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: `Bearer ${adminToken}` }
            });
            const u = r.body?.user;
            assert(
                "Test 4: ADMIN token → 200 with success=true",
                r.status === 200 && r.body?.success === true,
                `status=${r.status} body=${JSON.stringify(r.body)}`
            );
            assert(
                "Test 5: ADMIN response contains user_id, email, role, status",
                u && u.user_id !== undefined && u.email !== undefined &&
                u.role !== undefined && u.status !== undefined,
                `user=${JSON.stringify(u)}`
            );
            assert(
                "Test 6: ADMIN response user_id matches DB user_id used for token",
                u?.user_id === adminUserId,
                `expected=${adminUserId} got=${u?.user_id}`
            );
            assert(
                "Test 7: ADMIN response role = 'ADMIN'",
                u?.role === "ADMIN",
                `got role=${u?.role}`
            );
            assert(
                "Test 8: ADMIN response status = 'ACTIVE'",
                u?.status === "ACTIVE",
                `got status=${u?.status}`
            );
            assert(
                "Test 9: ADMIN response does NOT contain password_hash",
                u?.password_hash === undefined,
                `password_hash was present: ${u?.password_hash}`
            );
        }

        // Test 10: FACULTY — role field correct
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: `Bearer ${facultyToken}` }
            });
            const u = r.body?.user;
            assert(
                "Test 10: FACULTY token → 200, role = 'FACULTY', no password_hash",
                r.status === 200 &&
                r.body?.success === true &&
                u?.role === "FACULTY" &&
                u?.user_id === facultyUserId &&
                u?.password_hash === undefined,
                `status=${r.status} user=${JSON.stringify(u)}`
            );
        }

        // Test 11: STUDENT — role field correct
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: `Bearer ${studentToken}` }
            });
            const u = r.body?.user;
            assert(
                "Test 11: STUDENT token → 200, role = 'STUDENT', no password_hash",
                r.status === 200 &&
                r.body?.success === true &&
                u?.role === "STUDENT" &&
                u?.user_id === studentUserId &&
                u?.password_hash === undefined,
                `status=${r.status} user=${JSON.stringify(u)}`
            );
        }

        // Test 12: email in response matches the exact email from setup
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: `Bearer ${adminToken}` }
            });
            assert(
                "Test 12: Response email matches the email inserted in setup",
                r.body?.user?.email === `p24_admin_${runId}@academic.test`,
                `expected=p24_admin_${runId}@academic.test got=${r.body?.user?.email}`
            );
        }

        // ------------------------------------------------------------------
        // SECTION 3: Edge Cases — Inactive Account & Phantom User (Tests 13–14)
        // ------------------------------------------------------------------
        console.log("\n-- Section 3: Edge Cases --");

        // Test 13: INACTIVE user — valid token but account is INACTIVE → 403
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: `Bearer ${inactiveToken}` }
            });
            assert(
                "Test 13: Valid token for INACTIVE user → 403 'Account is inactive'",
                r.status === 403 &&
                r.body?.success === false &&
                r.body?.message === "Account is inactive",
                `status=${r.status} body=${JSON.stringify(r.body)}`
            );
        }

        // Test 14: Token with non-existent user_id → 404
        {
            const r = await makeRequest(port, {
                method: "GET",
                path: "/api/auth/me",
                headers: { Authorization: `Bearer ${phantomToken}` }
            });
            assert(
                "Test 14: Token with non-existent user_id → 404 'User not found'",
                r.status === 404 &&
                r.body?.success === false,
                `status=${r.status} body=${JSON.stringify(r.body)}`
            );
        }

        // ------------------------------------------------------------------
        // SECTION 4: Schema & Seed Integrity (Tests 15–16)
        // ------------------------------------------------------------------
        console.log("\n-- Section 4: Schema & Seed Integrity --");

        {
            const currentSchema = fs.readFileSync(schemaPath, "utf8");
            assert(
                "Test 15: database/schema.sql is byte-for-byte unchanged",
                currentSchema === initialSchema,
                "schema.sql was modified during test run"
            );
        }
        {
            const currentSeed = fs.readFileSync(seedPath, "utf8");
            assert(
                "Test 16: database/seed.sql is byte-for-byte unchanged",
                currentSeed === initialSeed,
                "seed.sql was modified during test run"
            );
        }

    } catch (err) {
        console.error("\n  [ERROR] Unexpected test execution exception:", err.message);
        failedCount++;
    } finally {
        // ------------------------------------------------------------------
        // TEARDOWN — always runs, even on exception
        // ------------------------------------------------------------------
        console.log("\n-- Teardown --");
        if (testCreatedUserIds.length > 0) {
            try {
                const placeholders = testCreatedUserIds.map(() => "?").join(",");
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                console.log(`  [INFO] Deleted ${testCreatedUserIds.length} test user(s): IDs ${testCreatedUserIds.join(", ")}`);

                // Verify zero leftover test users
                const [leftover] = await db.query(
                    `SELECT user_id FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                assert(
                    "Test 17: Teardown verified — all test user records removed from DB",
                    leftover.length === 0,
                    `Found ${leftover.length} leftover row(s)`
                );
            } catch (cleanupErr) {
                console.error("  [ERROR] Teardown error:", cleanupErr.message);
                failedCount++;
            }
        } else {
            assert("Test 17: Teardown verified — no test records were created", true);
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
            console.log("  [INFO] Ephemeral server closed.");
        }

        await db.end();

        console.log("\n==================================================");
        console.log(`PHASE 24 verifyAuthMe.js RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
