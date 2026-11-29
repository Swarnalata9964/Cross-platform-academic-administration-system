/**
 * Academic Administration System
 * TASK-33-04: Security Audit Logging Comprehensive Integration Test Suite
 *
 * SAFETY MANDATE:
 * Operates EXCLUSIVELY against `academic_administration_system_scratch`.
 * Strictly aborts if connected to any other database.
 */

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

process.env.NODE_ENV = "test";
process.env.DB_NAME = "academic_administration_system_scratch";
process.env.JWT_SECRET = "test_jwt_secret_must_be_at_least_32_chars_long_for_security!";
process.env.DISABLE_RATE_LIMIT = "1";

const http = require("http");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const app = require("../app");
const db = require("../config/database");
const { generateToken } = require("../utils/token");
const emailService = require("../services/emailService");

let server;
let port;
let baseUrl;

const passedTests = [];
const failedTests = [];

const assert = (description, condition, details = "") => {
    if (condition) {
        passedTests.push(description);
        console.log(`  [PASS] ${description}`);
    } else {
        failedTests.push({ description, details });
        console.error(`  [FAIL] ${description} — ${details}`);
    }
};

const makeRequest = (options, postData = null) => {
    return new Promise((resolve, reject) => {
        const reqOptions = {
            hostname: "127.0.0.1",
            port,
            path: options.path,
            method: options.method || "GET",
            headers: options.headers || {}
        };

        if (postData) {
            const bodyStr = typeof postData === "string" ? postData : JSON.stringify(postData);
            reqOptions.headers["Content-Type"] = "application/json";
            reqOptions.headers["Content-Length"] = Buffer.byteLength(bodyStr);
        }

        const req = http.request(reqOptions, (res) => {
            let data = "";
            res.on("data", (chunk) => { data += chunk; });
            res.on("end", () => {
                let parsed = null;
                try {
                    parsed = JSON.parse(data);
                } catch {
                    parsed = data;
                }
                resolve({ status: res.statusCode, headers: res.headers, body: parsed });
            });
        });

        req.on("error", reject);
        if (postData) {
            req.write(typeof postData === "string" ? postData : JSON.stringify(postData));
        }
        req.end();
    });
};

const runAllTests = async () => {
    console.log("============================================================");
    console.log("TASK-33-04: Security Audit Logging Integration Tests");
    console.log("============================================================");

    // 1. Mandatory Two-Tier Database Safety Guard
    const [dbResult] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbResult[0]?.current_db;
    console.log("Connected database:", currentDb);

    if (currentDb !== "academic_administration_system_scratch") {
        console.error("FATAL ABORT: Connected database is NOT academic_administration_system_scratch!");
        process.exit(1);
    }
    assert("Safety Guard: Connected strictly to scratch database", true);

    await new Promise((resolve) => {
        server = http.createServer(app);
        server.listen(0, "127.0.0.1", () => {
            port = server.address().port;
            baseUrl = `http://127.0.0.1:${port}`;
            resolve();
        });
    });
    console.log(`Test server running at ${baseUrl}`);

    try {
        // Clean test users
        const [existingTestUsers] = await db.query("SELECT user_id FROM users WHERE email LIKE 'test_audit_%'");
        const existingIds = existingTestUsers.map((r) => r.user_id);
        if (existingIds.length > 0) {
            const idList = existingIds.join(",");
            await db.query(`DELETE FROM notifications WHERE recipient_user_id IN (${idList}) OR created_by IN (${idList})`);
            await db.query(`DELETE FROM audit_logs WHERE user_id IN (${idList})`);
            await db.query(`DELETE FROM password_reset_tokens WHERE user_id IN (${idList})`);
            await db.query(`DELETE FROM users WHERE user_id IN (${idList})`);
        }
        emailService.clearTestEmailStore();

        // Seed admin user
        const adminEmail = `test_audit_admin_${Date.now()}@academic.edu`;
        const adminPass = "AdminSecurePassphrase2026!";
        const adminHash = await bcrypt.hash(adminPass, 10);
        const [adminInsert] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'ADMIN', 'ACTIVE', NOW())",
            [adminEmail, adminHash]
        );
        const adminId = adminInsert.insertId;
        const adminJwt = generateToken({ user_id: adminId, role: "ADMIN", token_version: 0 });

        // Seed target user
        const targetEmail = `test_audit_target_${Date.now()}@academic.edu`;
        const targetPass = "TargetPassphrase2026!";
        const targetHash = await bcrypt.hash(targetPass, 10);
        const [targetInsert] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'STUDENT', 'ACTIVE', NOW())",
            [targetEmail, targetHash]
        );
        const targetId = targetInsert.insertId;

        // -------------------------------------------------------------
        // SCENARIO 1: PASSWORD_RESET_REQUEST Audit Logging
        // -------------------------------------------------------------
        console.log("\n--- SCENARIO 1: PASSWORD_RESET_REQUEST ---");
        await makeRequest({
            method: "POST",
            path: "/api/auth/forgot-password"
        }, { email: targetEmail });

        const [requestLogs] = await db.query(
            "SELECT * FROM audit_logs WHERE user_id = ? AND action = 'PASSWORD_RESET_REQUEST' ORDER BY log_id DESC LIMIT 1",
            [targetId]
        );
        assert("1.1 PASSWORD_RESET_REQUEST logged in audit_logs", requestLogs.length === 1);
        assert("1.2 Entity type is USER and entity_id matches user",
            requestLogs[0]?.entity_type === "USER" && requestLogs[0]?.entity_id === targetId);

        // -------------------------------------------------------------
        // SCENARIO 2: PASSWORD_RESET_VERIFIED Audit Logging
        // -------------------------------------------------------------
        console.log("\n--- SCENARIO 2: PASSWORD_RESET_VERIFIED ---");
        const sentEmails = emailService.getTestEmailStore();
        const rawToken = sentEmails[sentEmails.length - 1].rawToken;

        await makeRequest({
            method: "POST",
            path: "/api/auth/verify-reset-token"
        }, { token: rawToken });

        const [verifyLogs] = await db.query(
            "SELECT * FROM audit_logs WHERE user_id = ? AND action = 'PASSWORD_RESET_VERIFIED' ORDER BY log_id DESC LIMIT 1",
            [targetId]
        );
        assert("2.1 PASSWORD_RESET_VERIFIED logged in audit_logs", verifyLogs.length === 1);

        // -------------------------------------------------------------
        // SCENARIO 3: PASSWORD_RESET_SUCCESS Audit Logging
        // -------------------------------------------------------------
        console.log("\n--- SCENARIO 3: PASSWORD_RESET_SUCCESS ---");
        const newTargetPass = "NewSecureTargetPassphrase2026!";
        await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, { token: rawToken, password: newTargetPass, confirmPassword: newTargetPass });

        const [successLogs] = await db.query(
            "SELECT * FROM audit_logs WHERE user_id = ? AND action = 'PASSWORD_RESET_SUCCESS' ORDER BY log_id DESC LIMIT 1",
            [targetId]
        );
        assert("3.1 PASSWORD_RESET_SUCCESS logged in audit_logs", successLogs.length === 1);

        // -------------------------------------------------------------
        // SCENARIO 4: PASSWORD_HASH_UPGRADE Audit Logging (CAS Migration)
        // -------------------------------------------------------------
        console.log("\n--- SCENARIO 4: PASSWORD_HASH_UPGRADE ---");
        const legacyEmail = `test_audit_legacy_${Date.now()}@academic.edu`;
        const legacyShortPass = "legitshort8";
        const legacyHash = await bcrypt.hash(legacyShortPass, 10);
        const [legInsert] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 1, 0, 'FACULTY', 'ACTIVE', NOW())",
            [legacyEmail, legacyHash]
        );
        const legacyId = legInsert.insertId;

        // Login as legacy user
        await makeRequest({
            method: "POST",
            path: "/api/auth/login"
        }, { email: legacyEmail, password: legacyShortPass });

        // Allow brief async CAS execution
        await new Promise((r) => setTimeout(r, 250));

        const [upgradeLogs] = await db.query(
            "SELECT * FROM audit_logs WHERE user_id = ? AND action = 'PASSWORD_HASH_UPGRADE' ORDER BY log_id DESC LIMIT 1",
            [legacyId]
        );
        assert("4.1 PASSWORD_HASH_UPGRADE logged when legacy password was migrated", upgradeLogs.length === 1);

        // -------------------------------------------------------------
        // SCENARIO 5: USER_PASSWORD_CHANGE_ADMIN Audit Logging
        // -------------------------------------------------------------
        console.log("\n--- SCENARIO 5: USER_PASSWORD_CHANGE_ADMIN ---");
        const adminChangedPass = "AdminResetPassphrase2026!";
        const updateRes = await makeRequest({
            method: "PUT",
            path: `/api/users/${targetId}`,
            headers: { Authorization: `Bearer ${adminJwt}` }
        }, { password: adminChangedPass });

        assert("5.1 Admin password update API returned HTTP 200", updateRes.status === 200);

        const [adminChangeLogs] = await db.query(
            "SELECT * FROM audit_logs WHERE action = 'USER_PASSWORD_CHANGE_ADMIN' AND entity_id = ? ORDER BY log_id DESC LIMIT 1",
            [targetId]
        );
        assert("5.2 USER_PASSWORD_CHANGE_ADMIN logged in audit_logs", adminChangeLogs.length === 1);
        assert("5.3 Performed by admin user_id", adminChangeLogs[0]?.user_id === adminId);

        // -------------------------------------------------------------
        // SCENARIO 6: Credential Leakage Audit Verification
        // -------------------------------------------------------------
        console.log("\n--- SCENARIO 6: Credential Leakage Protection in Audit Logs ---");
        const [allRecentLogs] = await db.query(
            "SELECT details FROM audit_logs WHERE user_id IN (?, ?, ?) OR entity_id IN (?, ?, ?)",
            [adminId, targetId, legacyId, adminId, targetId, legacyId]
        );

        let leakedSecrets = false;
        for (const row of allRecentLogs) {
            const detStr = typeof row.details === "string" ? row.details : JSON.stringify(row.details || {});
            // Check for plain passwords
            if (detStr.includes(adminPass) ||
                detStr.includes(targetPass) ||
                detStr.includes(newTargetPass) ||
                detStr.includes(legacyShortPass) ||
                detStr.includes(adminChangedPass) ||
                detStr.includes(rawToken)) {
                leakedSecrets = true;
                break;
            }
        }
        assert("6.1 No passwords or raw tokens leaked in audit log details column", !leakedSecrets);

    } finally {
        // Cleanup test data
        try {
            const [cleanupUsers] = await db.query("SELECT user_id FROM users WHERE email LIKE 'test_audit_%'");
            const cleanupIds = cleanupUsers.map((r) => r.user_id);
            if (cleanupIds.length > 0) {
                const idList = cleanupIds.join(",");
                await db.query(`DELETE FROM notifications WHERE recipient_user_id IN (${idList}) OR created_by IN (${idList})`);
                await db.query(`DELETE FROM audit_logs WHERE user_id IN (${idList})`);
                await db.query(`DELETE FROM password_reset_tokens WHERE user_id IN (${idList})`);
                await db.query(`DELETE FROM users WHERE user_id IN (${idList})`);
            }
        } catch {}

        if (server) {
            server.close();
        }
    }

    console.log("\n============================================================");
    console.log(`TEST RESULTS: ${passedTests.length} PASSED, ${failedTests.length} FAILED`);
    console.log("============================================================");

    if (failedTests.length > 0) {
        process.exit(1);
    } else {
        console.log("ALL TASK-33-04 SECURITY AUDIT TESTS PASSED SUCCESSFULLY!");
        process.exit(0);
    }
};

runAllTests().catch((err) => {
    console.error("FATAL SUITE ERROR:", err);
    process.exit(1);
});

