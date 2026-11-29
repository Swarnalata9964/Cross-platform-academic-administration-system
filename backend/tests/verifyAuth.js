require("dotenv").config();
const http = require("http");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const express = require("express");
const db = require("../config/database");
const app = require("../app");
const { generateToken } = require("../utils/token");
const { authenticateToken } = require("../middleware/authMiddleware");
const { requireRole } = require("../middleware/roleMiddleware");

// Helper function to make HTTP requests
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

const runAllTests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 1 AUTHENTICATION & AUTHORIZATION TESTS");
    console.log("==================================================");

    let server;
    let port;
    let roleServer;
    let rolePort;

    const testAdminEmail = `testadmin_${Date.now()}@academic.test`;
    const testInactiveEmail = `testinactive_${Date.now()}@academic.test`;
    const testPassword = `P@ss_${crypto.randomBytes(8).toString("hex")}`;
    const wrongPassword = "WrongPassword_987!";

    let passedCount = 0;
    let failedCount = 0;
    let adminUserId = null;
    let inactiveUserId = null;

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
        // Setup temporary test users in DB
        const passwordHash = await bcrypt.hash(testPassword, 10);

        // 1. Insert test active ADMIN user
        const [adminResult] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [testAdminEmail, passwordHash]
        );
        adminUserId = adminResult?.insertId || null;

        // 2. Insert test INACTIVE user
        const [inactiveResult] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'STUDENT', 'INACTIVE', NOW())",
            [testInactiveEmail, passwordHash]
        );
        inactiveUserId = inactiveResult?.insertId || null;

        // Start main application server on an ephemeral port
        server = await new Promise((resolve) => {
            const s = app.listen(0, "127.0.0.1", () => resolve(s));
        });
        port = server.address().port;

        // Create dedicated Express instance to test role middleware integration
        const roleApp = express();
        roleApp.use(express.json());
        roleApp.get(
            "/api/admin-only",
            authenticateToken,
            requireRole("ADMIN"),
            (req, res) => {
                res.status(200).json({
                    success: true,
                    message: "ADMIN access allowed"
                });
            }
        );

        roleServer = await new Promise((resolve) => {
            const s = roleApp.listen(0, "127.0.0.1", () => resolve(s));
        });
        rolePort = roleServer.address().port;

        let validAdminToken = null;

        // ---------------------------------------------------------------------
        // TEST 1: Valid ADMIN login
        // ---------------------------------------------------------------------
        const res1 = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: testAdminEmail,
                password: testPassword
            }
        });
        validAdminToken = res1.body?.token;
        assert(
            "TEST 1 — Valid ADMIN login returns 200, JWT token, and safe user data without password_hash",
            res1.status === 200 &&
            res1.body?.success === true &&
            typeof res1.body?.token === "string" &&
            res1.body?.user?.email === testAdminEmail &&
            res1.body?.user?.role === "ADMIN" &&
            res1.body?.user?.password_hash === undefined,
            `Status: ${res1.status}, Body: ${JSON.stringify(res1.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 2: Wrong password
        // ---------------------------------------------------------------------
        const res2 = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: testAdminEmail,
                password: wrongPassword
            }
        });
        assert(
            "TEST 2 — Wrong password returns 401 with generic error message",
            res2.status === 401 &&
            res2.body?.success === false &&
            res2.body?.message === "Invalid email or password",
            `Status: ${res2.status}, Body: ${JSON.stringify(res2.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 3: Unknown email
        // ---------------------------------------------------------------------
        const res3 = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: "nonexistent_user_999@academic.test",
                password: testPassword
            }
        });
        assert(
            "TEST 3 — Unknown email returns 401 with generic credential error",
            res3.status === 401 &&
            res3.body?.success === false &&
            res3.body?.message === "Invalid email or password",
            `Status: ${res3.status}, Body: ${JSON.stringify(res3.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 4: Missing email
        // ---------------------------------------------------------------------
        const res4 = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                password: testPassword
            }
        });
        assert(
            "TEST 4 — Missing email returns 400 Bad Request",
            res4.status === 400 && res4.body?.success === false,
            `Status: ${res4.status}, Body: ${JSON.stringify(res4.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 5: Missing password
        // ---------------------------------------------------------------------
        const res5 = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: testAdminEmail
            }
        });
        assert(
            "TEST 5 — Missing password returns 400 Bad Request",
            res5.status === 400 && res5.body?.success === false,
            `Status: ${res5.status}, Body: ${JSON.stringify(res5.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 6: Inactive account
        // ---------------------------------------------------------------------
        const res6 = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: testInactiveEmail,
                password: testPassword
            }
        });
        assert(
            "TEST 6 — Inactive account returns 403 Forbidden",
            res6.status === 403 &&
            res6.body?.success === false &&
            res6.body?.message === "Account is inactive",
            `Status: ${res6.status}, Body: ${JSON.stringify(res6.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 7: GET /api/auth/me without token
        // ---------------------------------------------------------------------
        const res7 = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me"
        });
        assert(
            "TEST 7 — GET /api/auth/me without token returns 401 Unauthorized",
            res7.status === 401 && res7.body?.success === false,
            `Status: ${res7.status}, Body: ${JSON.stringify(res7.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 8: GET /api/auth/me with malformed token
        // ---------------------------------------------------------------------
        const res8 = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: {
                Authorization: "NotBearer abcdef"
            }
        });
        assert(
            "TEST 8 — GET /api/auth/me with malformed token returns 401 Unauthorized",
            res8.status === 401 && res8.body?.success === false,
            `Status: ${res8.status}, Body: ${JSON.stringify(res8.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 9: GET /api/auth/me with invalid token
        // ---------------------------------------------------------------------
        const res9 = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: {
                Authorization: "Bearer invalid.signature.token"
            }
        });
        assert(
            "TEST 9 — GET /api/auth/me with invalid token returns 401 Unauthorized",
            res9.status === 401 && res9.body?.success === false,
            `Status: ${res9.status}, Body: ${JSON.stringify(res9.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 10: GET /api/auth/me with valid token
        // ---------------------------------------------------------------------
        const res10 = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: {
                Authorization: `Bearer ${validAdminToken}`
            }
        });
        assert(
            "TEST 10 — GET /api/auth/me with valid token returns 200 and safe profile without password_hash",
            res10.status === 200 &&
            res10.body?.success === true &&
            res10.body?.user?.email === testAdminEmail &&
            res10.body?.user?.role === "ADMIN" &&
            res10.body?.user?.status === "ACTIVE" &&
            res10.body?.user?.password_hash === undefined,
            `Status: ${res10.status}, Body: ${JSON.stringify(res10.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 11: Role middleware using ADMIN (access allowed)
        // ---------------------------------------------------------------------
        const res11 = await makeRequest(rolePort, {
            method: "GET",
            path: "/api/admin-only",
            headers: {
                Authorization: `Bearer ${validAdminToken}`
            }
        });
        assert(
            "TEST 11 — Role middleware with ADMIN role grants access (200 OK)",
            res11.status === 200 &&
            res11.body?.success === true &&
            res11.body?.message === "ADMIN access allowed",
            `Status: ${res11.status}, Body: ${JSON.stringify(res11.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 12: Role middleware rejects incorrect role (403 Forbidden)
        // ---------------------------------------------------------------------
        // Generate a token for STUDENT role
        const studentToken = generateToken({ user_id: 9999, role: "STUDENT" });
        const res12 = await makeRequest(rolePort, {
            method: "GET",
            path: "/api/admin-only",
            headers: {
                Authorization: `Bearer ${studentToken}`
            }
        });
        assert(
            "TEST 12 — Role middleware rejects non-ADMIN role with 403 Forbidden",
            res12.status === 403 &&
            res12.body?.success === false &&
            res12.body?.message === "Access forbidden: insufficient permissions",
            `Status: ${res12.status}, Body: ${JSON.stringify(res12.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 13: Existing database connection remains functional
        // ---------------------------------------------------------------------
        const res13 = await makeRequest(port, {
            method: "GET",
            path: "/api/test-db"
        });
        assert(
            "TEST 13 — Existing database test route (/api/test-db) returns 200 and successful DB query",
            res13.status === 200 &&
            res13.body?.success === true &&
            res13.body?.message === "MySQL connection successful",
            `Status: ${res13.status}, Body: ${JSON.stringify(res13.body)}`
        );

    } catch (err) {
        console.error("Test execution error:", err);
        failedCount++;
    } finally {
        // Clean up temporary test accounts from DB in correct dependency order
        try {
            const createdUserIds = [adminUserId, inactiveUserId].filter(
                (id) => typeof id === "number" && id > 0
            );

            // Step 1: Delete dependent audit log entries referencing only these exact test user IDs
            if (createdUserIds.length > 0) {
                const idPlaceholders = createdUserIds.map(() => "?").join(", ");
                await db.query(
                    `DELETE FROM audit_logs WHERE user_id IN (${idPlaceholders})`,
                    createdUserIds
                );
            }

            // Step 2: Delete only the exact temporary test user accounts created by this run
            const createdEmails = [testAdminEmail, testInactiveEmail].filter(Boolean);
            if (createdEmails.length > 0) {
                const emailPlaceholders = createdEmails.map(() => "?").join(", ");
                await db.query(
                    `DELETE FROM users WHERE email IN (${emailPlaceholders})`,
                    createdEmails
                );
            }
        } catch (cleanupErr) {
            console.error("[WARNING] Test cleanup error (non-fatal):", cleanupErr.message);
        }

        if (server) {
            server.close();
        }
        if (roleServer) {
            roleServer.close();
        }
        await db.end();

        console.log("==================================================");
        console.log(`TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllTests();
