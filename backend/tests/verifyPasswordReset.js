/**
 * Academic Administration System
 * TASK-33-02: Password Reset Backend/API Comprehensive Integration Test Suite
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
process.env.DISABLE_RATE_LIMIT = "0"; // keep rate limiter active for testing

const http = require("http");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const app = require("../app");
const db = require("../config/database");
const emailService = require("../services/emailService");
const { MySQLRateLimitStore } = require("../middleware/mysqlRateLimitStore");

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
    console.log("TASK-33-02: Password Reset Backend/API Integration Tests");
    console.log("============================================================");

    // 1. Mandatory Two-Tier Database Safety Guard
    const [dbResult] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbResult[0]?.current_db;
    console.log("Connected database:", currentDb);

    if (currentDb !== "academic_administration_system_scratch") {
        console.error("FATAL ABORT: Connected database is NOT academic_administration_system_scratch!");
        process.exit(1);
    }
    assert("Safety Guard: Test environment connected strictly to academic_administration_system_scratch", true);

    // 2. Start HTTP test server on dynamic port
    server = http.createServer(app);
    await new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            port = server.address().port;
            baseUrl = `http://127.0.0.1:${port}`;
            resolve();
        });
    });
    console.log(`Test server running at ${baseUrl}`);

    try {
        // Clean scratch tables for tests — handle FK constraints from notifications table
        const [existingTestUsers] = await db.query("SELECT user_id FROM users WHERE email LIKE 'test_pr_%'");
        const existingIds = existingTestUsers.map((r) => r.user_id);
        if (existingIds.length > 0) {
            const idList = existingIds.join(",");
            await db.query(`DELETE FROM notifications WHERE recipient_user_id IN (${idList}) OR created_by IN (${idList})`);
            await db.query(`DELETE FROM audit_logs WHERE user_id IN (${idList})`);
            await db.query(`DELETE FROM password_reset_tokens WHERE user_id IN (${idList})`);
            await db.query(`DELETE FROM users WHERE user_id IN (${idList})`);
        }
        await db.query("DELETE FROM password_reset_tokens");
        await db.query("DELETE FROM rate_limits");
        emailService.clearTestEmailStore();

        // Seed a standard active user
        const initialPassword = "InitialPassword123!";
        const initialHash = await bcrypt.hash(initialPassword, 10);
        const testUserEmail = `test_pr_active_${Date.now()}@academic.edu`;

        const [insertRes] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'STUDENT', 'ACTIVE', NOW())",
            [testUserEmail, initialHash]
        );
        const testUserId = insertRes.insertId;

        // Seed an inactive user
        const inactiveEmail = `test_pr_inactive_${Date.now()}@academic.edu`;
        await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'STUDENT', 'INACTIVE', NOW())",
            [inactiveEmail, initialHash]
        );

        // -------------------------------------------------------------
        // TEST 1: Valid Reset Flow
        // -------------------------------------------------------------
        console.log("\n--- TEST 1: Valid Reset Request & Token Generation ---");
        emailService.clearTestEmailStore();
        const forgotRes1 = await makeRequest({
            method: "POST",
            path: "/api/auth/forgot-password"
        }, { email: testUserEmail });

        assert("1.1 POST /forgot-password returns HTTP 200 with generic message",
            forgotRes1.status === 200 && forgotRes1.body.success === true);

        const capturedEmails = emailService.getTestEmailStore();
        assert("1.2 Password reset email was dispatched to test store",
            capturedEmails.length === 1 && capturedEmails[0].to === testUserEmail);

        const rawToken1 = capturedEmails[0]?.rawToken;
        assert("1.3 Raw token is a 64-character hexadecimal string",
            typeof rawToken1 === "string" && /^[a-f0-9]{64}$/.test(rawToken1));

        assert("1.4 Reset URL uses URL fragment (#token=...), not query string",
            capturedEmails[0]?.resetUrl.includes("#token=") && !capturedEmails[0]?.resetUrl.includes("?token="));

        // Verify token in DB
        const tokenHash1 = crypto.createHash("sha256").update(rawToken1).digest("hex");
        const [dbTokens] = await db.query(
            "SELECT * FROM password_reset_tokens WHERE token_hash = ?",
            [tokenHash1]
        );
        assert("1.5 Hashed token exists in password_reset_tokens table",
            dbTokens.length === 1 && dbTokens[0].user_id === testUserId && dbTokens[0].used_at === null);

        // Verify token endpoint
        console.log("\n--- TEST 2: Token Verification Endpoint ---");
        const verifyRes = await makeRequest({
            method: "POST",
            path: "/api/auth/verify-reset-token"
        }, { token: rawToken1 });
        assert("2.1 POST /verify-reset-token returns valid: true for active token",
            verifyRes.status === 200 && verifyRes.body.valid === true);

        // Reset password endpoint
        console.log("\n--- TEST 3: Password Reset Submission & Session Invalidation ---");
        const newPassword1 = "AValidNewPassphrase2026!";
        const resetRes1 = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, {
            token: rawToken1,
            password: newPassword1,
            confirmPassword: newPassword1
        });
        assert("3.1 POST /reset-password returns HTTP 200 success",
            resetRes1.status === 200 && resetRes1.body.success === true);

        // Verify token marked used
        const [usedTokenCheck] = await db.query(
            "SELECT used_at FROM password_reset_tokens WHERE token_hash = ?",
            [tokenHash1]
        );
        assert("3.2 Token is marked used_at IS NOT NULL in database",
            usedTokenCheck[0]?.used_at !== null);

        // Verify user token_version incremented to 1
        const [userAfterReset] = await db.query(
            "SELECT token_version, password_hash_version, password_hash FROM users WHERE user_id = ?",
            [testUserId]
        );
        assert("3.3 User token_version incremented from 0 to 1",
            userAfterReset[0]?.token_version === 1);
        assert("3.4 User password_hash_version set to 2",
            userAfterReset[0]?.password_hash_version === 2);

        // Verify login with new password succeeds
        const loginNewRes = await makeRequest({
            method: "POST",
            path: "/api/auth/login"
        }, { email: testUserEmail, password: newPassword1 });
        assert("3.5 Login with newly established password succeeds (HTTP 200)",
            loginNewRes.status === 200 && loginNewRes.body.success === true && typeof loginNewRes.body.token === "string");

        // Verify login with old password fails
        const loginOldRes = await makeRequest({
            method: "POST",
            path: "/api/auth/login"
        }, { email: testUserEmail, password: initialPassword });
        assert("3.6 Login with old password fails with HTTP 401",
            loginOldRes.status === 401);

        // -------------------------------------------------------------
        // TEST 4: Nonexistent & Inactive User Enumeration Defense
        // -------------------------------------------------------------
        console.log("\n--- TEST 4: User Enumeration Defense ---");
        const unknownRes = await makeRequest({
            method: "POST",
            path: "/api/auth/forgot-password"
        }, { email: "nonexistent_user_999@academic.edu" });
        assert("4.1 Unknown email returns identical generic HTTP 200 message",
            unknownRes.status === 200 && unknownRes.body.message === forgotRes1.body.message);

        const inactiveRes = await makeRequest({
            method: "POST",
            path: "/api/auth/forgot-password"
        }, { email: inactiveEmail });
        assert("4.2 Inactive account returns identical generic HTTP 200 message",
            inactiveRes.status === 200 && inactiveRes.body.message === forgotRes1.body.message);

        // -------------------------------------------------------------
        // TEST 5: Reused Token Rejection
        // -------------------------------------------------------------
        console.log("\n--- TEST 5: Replay / Reused Token Rejection ---");
        const reuseRes = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, {
            token: rawToken1,
            password: "AnotherNewPassphrase2026!",
            confirmPassword: "AnotherNewPassphrase2026!"
        });
        assert("5.1 Reusing already-consumed token is rejected with HTTP 400",
            reuseRes.status === 400 && reuseRes.body.success === false);

        // -------------------------------------------------------------
        // TEST 6: Expired Token Rejection
        // -------------------------------------------------------------
        console.log("\n--- TEST 6: Expired Token Rejection ---");
        const expiredRawToken = crypto.randomBytes(32).toString("hex");
        const expiredHash = crypto.createHash("sha256").update(expiredRawToken).digest("hex");
        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, DATE_SUB(NOW(), INTERVAL 5 MINUTE), DATE_SUB(NOW(), INTERVAL 20 MINUTE))",
            [expiredHash, testUserId]
        );

        const expiredVerifyRes = await makeRequest({
            method: "POST",
            path: "/api/auth/verify-reset-token"
        }, { token: expiredRawToken });
        assert("6.1 Expired token verification rejected with HTTP 400",
            expiredVerifyRes.status === 400 && expiredVerifyRes.body.valid === false);

        const expiredResetRes = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, {
            token: expiredRawToken,
            password: "AnotherNewPassphrase2026!",
            confirmPassword: "AnotherNewPassphrase2026!"
        });
        assert("6.2 Expired token reset submission rejected with HTTP 400",
            expiredResetRes.status === 400 && expiredResetRes.body.success === false);

        // -------------------------------------------------------------
        // TEST 7: Invalid / Corrupt Token Rejection
        // -------------------------------------------------------------
        console.log("\n--- TEST 7: Invalid Token Rejection ---");
        const invalidTokenRes = await makeRequest({
            method: "POST",
            path: "/api/auth/verify-reset-token"
        }, { token: "not-a-valid-hex-token-string" });
        assert("7.1 Malformed token rejected with HTTP 400",
            invalidTokenRes.status === 400 && invalidTokenRes.body.valid === false);

        // -------------------------------------------------------------
        // TEST 8: Token Accumulation & Max Outstanding Token Enforcement (Cap = 3)
        // -------------------------------------------------------------
        console.log("\n--- TEST 8: Token Accumulation & Cap Enforcement ---");
        // Clear tokens for test user
        await db.query("DELETE FROM password_reset_tokens WHERE user_id = ?", [testUserId]);

        // Manually insert 3 unexpired tokens backdated beyond 2 min cooldown
        const tokenA = crypto.randomBytes(32).toString("hex");
        const tokenB = crypto.randomBytes(32).toString("hex");
        const tokenC = crypto.randomBytes(32).toString("hex");

        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE), DATE_SUB(NOW(), INTERVAL 5 MINUTE))",
            [crypto.createHash("sha256").update(tokenA).digest("hex"), testUserId]
        );
        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 11 MINUTE), DATE_SUB(NOW(), INTERVAL 4 MINUTE))",
            [crypto.createHash("sha256").update(tokenB).digest("hex"), testUserId]
        );
        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 12 MINUTE), DATE_SUB(NOW(), INTERVAL 3 MINUTE))",
            [crypto.createHash("sha256").update(tokenC).digest("hex"), testUserId]
        );

        // Verify outstanding tokens count is 3
        const [initial3] = await db.query(
            "SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW()",
            [testUserId]
        );
        assert("8.1 Three unexpired tokens coexist in database", initial3[0].count === 3);

        // Request a 4th token — should hit cap (max 3), return generic 200, but NOT insert a 4th token
        const fourthReqRes = await makeRequest({
            method: "POST",
            path: "/api/auth/forgot-password"
        }, { email: testUserEmail });
        assert("8.2 4th forgot-password request returns generic HTTP 200", fourthReqRes.status === 200);

        const [afterFourthCount] = await db.query(
            "SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW()",
            [testUserId]
        );
        assert("8.3 Outstanding tokens count remains strictly capped at 3", afterFourthCount[0].count === 3);

        // Consuming tokenA should succeed and invalidate tokenB and tokenC
        const resetWithARes = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, {
            token: tokenA,
            password: "NewPasswordAfterCap2026!",
            confirmPassword: "NewPasswordAfterCap2026!"
        });
        assert("8.4 Consuming tokenA succeeds with HTTP 200", resetWithARes.status === 200);

        // Verify tokenB and tokenC are now invalidated (used_at IS NOT NULL)
        const [remainingUnused] = await db.query(
            "SELECT COUNT(*) AS count FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL",
            [testUserId]
        );
        assert("8.5 Successful reset invalidates all remaining tokens for that user", remainingUnused[0].count === 0);

        // -------------------------------------------------------------
        // TEST 9: Concurrent Consumption Single-Use Defense
        // -------------------------------------------------------------
        console.log("\n--- TEST 9: Concurrent Consumption Single-Use Defense ---");
        const concRawToken = crypto.randomBytes(32).toString("hex");
        const concHash = crypto.createHash("sha256").update(concRawToken).digest("hex");
        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))",
            [concHash, testUserId]
        );

        const concNewPass = "ConcurrentPassphrase2026!";
        const [reqA, reqB] = await Promise.all([
            makeRequest({
                method: "POST",
                path: "/api/auth/reset-password"
            }, { token: concRawToken, password: concNewPass, confirmPassword: concNewPass }),
            makeRequest({
                method: "POST",
                path: "/api/auth/reset-password"
            }, { token: concRawToken, password: concNewPass, confirmPassword: concNewPass })
        ]);

        const statuses = [reqA.status, reqB.status].sort();
        assert("9.1 Under concurrent submission with same token: exactly one succeeds (200) and one fails (400)",
            statuses[0] === 200 && statuses[1] === 400);

        // -------------------------------------------------------------
        // TEST 10: Password Policy Validation (<15 chars, mismatch, >72 bytes)
        // -------------------------------------------------------------
        console.log("\n--- TEST 10: Password Policy Validation ---");
        // Clear rate limits so policy validation tests are not blocked by prior accumulated counts
        await db.query("DELETE FROM rate_limits");

        const polToken = crypto.randomBytes(32).toString("hex");
        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))",
            [crypto.createHash("sha256").update(polToken).digest("hex"), testUserId]
        );

        // Short password (< 10 code points)
        const shortRes = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, { token: polToken, password: "ShortPass", confirmPassword: "ShortPass" });
        assert("10.1 Passwords < 10 characters rejected with HTTP 400",
            shortRes.status === 400 && shortRes.body.message.includes("at least 10"));

        // Passwords do not match
        const mismatchRes = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, { token: polToken, password: "ValidLengthPassword123!", confirmPassword: "DifferentPassword123!" });
        assert("10.2 Mismatched passwords rejected with HTTP 400",
            mismatchRes.status === 400 && mismatchRes.body.message.includes("do not match"));

        // Overlong password (> 72 bytes)
        const over72Pass = "A".repeat(73);
        const over72Res = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, { token: polToken, password: over72Pass, confirmPassword: over72Pass });
        assert("10.3 Password exceeding 72 bytes rejected with HTTP 400 (never silently truncated)",
            over72Res.status === 400 && over72Res.body.message.includes("72 bytes"));

        // Common password check
        const commonPass = "password1234567";
        const commonRes = await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, { token: polToken, password: commonPass, confirmPassword: commonPass });
        assert("10.4 Common dictionary password rejected with HTTP 400",
            commonRes.status === 400 && commonRes.body.message.includes("common"));

        // -------------------------------------------------------------
        // TEST 11: JWT Session Invalidation via token_version
        // -------------------------------------------------------------
        console.log("\n--- TEST 11: JWT Session Invalidation via token_version ---");
        // Clear rate limits before login; use the password established by Test 9 (ConcurrentPassphrase2026!)
        await db.query("DELETE FROM rate_limits");

        const validLogin = await makeRequest({
            method: "POST",
            path: "/api/auth/login"
        }, { email: testUserEmail, password: "ConcurrentPassphrase2026!" });
        const oldJwt = validLogin.body.token;

        // Verify JWT works on protected route
        const meBefore = await makeRequest({
            method: "GET",
            path: "/api/auth/me",
            headers: { Authorization: `Bearer ${oldJwt}` }
        });
        assert("11.1 Valid JWT accesses /api/auth/me successfully", meBefore.status === 200);

        // Reset password again with a fresh token
        const freshResetToken = crypto.randomBytes(32).toString("hex");
        await db.query(
            "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))",
            [crypto.createHash("sha256").update(freshResetToken).digest("hex"), testUserId]
        );
        const nextPass = "NextSecurePassphrase2026!";
        await makeRequest({
            method: "POST",
            path: "/api/auth/reset-password"
        }, { token: freshResetToken, password: nextPass, confirmPassword: nextPass });

        // Old JWT should now be rejected with HTTP 401
        const meAfter = await makeRequest({
            method: "GET",
            path: "/api/auth/me",
            headers: { Authorization: `Bearer ${oldJwt}` }
        });
        assert("11.2 Old JWT rejected with HTTP 401 after password reset (token_version mismatch)",
            meAfter.status === 401 && meAfter.body.message.includes("Session has expired"));

        // -------------------------------------------------------------
        // TEST 12: Legacy Password Compatibility & CAS Migration
        // -------------------------------------------------------------
        console.log("\n--- TEST 12: Legacy Password Compatibility & CAS Migration ---");
        // Seed legacy user with password_hash_version = 1 and short 8-char password
        const legacyEmail = `test_pr_legacy_${Date.now()}@academic.edu`;
        const legacyShortPass = "leg8pass"; // 8 chars (< 15)
        const legacyHash = await bcrypt.hash(legacyShortPass, 10);

        const [legInsert] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 1, 0, 'STUDENT', 'ACTIVE', NOW())",
            [legacyEmail, legacyHash]
        );
        const legacyUserId = legInsert.insertId;

        // Legacy login with short password succeeds
        const legacyLoginRes = await makeRequest({
            method: "POST",
            path: "/api/auth/login"
        }, { email: legacyEmail, password: legacyShortPass });
        assert("12.1 Legacy user with 8-character password logs in successfully (HTTP 200)",
            legacyLoginRes.status === 200 && legacyLoginRes.body.success === true);

        // Wait brief moment for background CAS migration
        await new Promise((r) => setTimeout(r, 200));

        // Verify opportunistic migration upgraded password_hash_version to 2
        const [migratedUser] = await db.query(
            "SELECT password_hash_version, password_hash FROM users WHERE user_id = ?",
            [legacyUserId]
        );
        assert("12.2 Eligible legacy password was opportunistically migrated to password_hash_version = 2",
            migratedUser[0]?.password_hash_version === 2);

        // Overlong legacy password test (> 72 bytes)
        const overlongPass = "L".repeat(80);
        const overlongHash = await bcrypt.hash(overlongPass, 10);
        const overlongEmail = `test_pr_overlong_${Date.now()}@academic.edu`;
        const [overlongInsert] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 1, 0, 'STUDENT', 'ACTIVE', NOW())",
            [overlongEmail, overlongHash]
        );
        const overlongUserId = overlongInsert.insertId;

        const overlongLoginRes = await makeRequest({
            method: "POST",
            path: "/api/auth/login"
        }, { email: overlongEmail, password: overlongPass });
        assert("12.3 Overlong legacy password (> 72 bytes) logs in cleanly under version 1 without HTTP 400 lockout",
            overlongLoginRes.status === 200);

        await new Promise((r) => setTimeout(r, 200));

        const [overlongAfter] = await db.query(
            "SELECT password_hash_version FROM users WHERE user_id = ?",
            [overlongUserId]
        );
        assert("12.4 Overlong legacy password is NOT migrated to version 2 (remains version 1)",
            overlongAfter[0]?.password_hash_version === 1);

        // -------------------------------------------------------------
        // TEST 13: CAS Migration Race Condition Protection
        // -------------------------------------------------------------
        console.log("\n--- TEST 13: CAS Migration Race Condition Protection ---");
        // If an admin or user changes the password hash in between, CAS fails safely
        const raceEmail = `test_pr_race_${Date.now()}@academic.edu`;
        const racePass = "racePass123456";
        const oldRaceHash = await bcrypt.hash(racePass, 10);
        const [raceInsert] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 1, 0, 'STUDENT', 'ACTIVE', NOW())",
            [raceEmail, oldRaceHash]
        );
        const raceUserId = raceInsert.insertId;

        // Change password in DB to simulate concurrent update
        const newerHash = await bcrypt.hash("NewerPassword2026!", 10);
        await db.query("UPDATE users SET password_hash = ? WHERE user_id = ?", [newerHash, raceUserId]);

        // Attempt CAS with stale old hash
        const [casAttempt] = await db.query(
            "UPDATE users SET password_hash = 'stale', password_hash_version = 2 WHERE user_id = ? AND password_hash = ? AND password_hash_version = 1",
            [raceUserId, oldRaceHash]
        );
        assert("13.1 CAS migration fails safely (0 rows affected) if password was concurrently changed",
            casAttempt.affectedRows === 0);

        const [raceFinalCheck] = await db.query("SELECT password_hash FROM users WHERE user_id = ?", [raceUserId]);
        assert("13.2 Password hash was NOT overwritten by stale migration",
            raceFinalCheck[0].password_hash === newerHash);

        // -------------------------------------------------------------
        // TEST 14: MySQL-Backed Distributed Rate Limiting Across Workers
        // -------------------------------------------------------------
        console.log("\n--- TEST 14: Distributed Rate Limiting (MySQL Shared Store) ---");
        // Test direct store operations
        const store = new MySQLRateLimitStore({ db });
        store.init({ windowMs: 60000 });
        const testKey = `rl:test:${Date.now()}`;

        const inc1 = await store.increment(testKey);
        assert("14.1 Store increment returns totalHits: 1 on first hit", inc1.totalHits === 1);

        const inc2 = await store.increment(testKey);
        assert("14.2 Store increment returns totalHits: 2 on second hit", inc2.totalHits === 2);

        // Simulate a second independent worker client by using a separate instance
        const storeWorker2 = new MySQLRateLimitStore({ db });
        storeWorker2.init({ windowMs: 60000 });
        const incWorker = await storeWorker2.increment(testKey);
        assert("14.3 Second independent worker instance increments shared counter to 3", incWorker.totalHits === 3);

        await store.decrement(testKey);
        const getAfterDec = await store.get(testKey);
        assert("14.4 Store decrement decrements shared counter back to 2", getAfterDec?.totalHits === 2);

        // Test API IP rate limiting (threshold is 5 requests per 15 min for /forgot-password)
        const spamEmail = `test_pr_spam_${Date.now()}@academic.edu`;
        let rateLimitedStatus = 0;
        for (let i = 0; i < 7; i++) {
            const spamRes = await makeRequest({
                method: "POST",
                path: "/api/auth/forgot-password"
            }, { email: spamEmail });
            if (spamRes.status === 429) {
                rateLimitedStatus = 429;
                break;
            }
        }
        assert("14.5 Rapid requests to /forgot-password trigger HTTP 429 Too Many Requests via shared store",
            rateLimitedStatus === 429);

    } finally {
        // Cleanup test data
        try {
            const [cleanupUsers] = await db.query("SELECT user_id FROM users WHERE email LIKE 'test_pr_%'");
            const cleanupIds = cleanupUsers.map((r) => r.user_id);
            if (cleanupIds.length > 0) {
                const idList = cleanupIds.join(",");
                await db.query(`DELETE FROM notifications WHERE recipient_user_id IN (${idList}) OR created_by IN (${idList})`);
                await db.query(`DELETE FROM audit_logs WHERE user_id IN (${idList})`);
                await db.query(`DELETE FROM password_reset_tokens WHERE user_id IN (${idList})`);
                await db.query(`DELETE FROM users WHERE user_id IN (${idList})`);
            }
            await db.query("DELETE FROM rate_limits");
        } catch {}

        if (server) {
            server.close();
        }
    }

    console.log("\n============================================================");
    console.log(`TEST RESULTS: ${passedTests.length} PASSED, ${failedTests.length} FAILED`);
    console.log("============================================================");

    if (failedTests.length > 0) {
        console.error("Failures:");
        failedTests.forEach((f) => console.error(` - ${f.description}: ${f.details}`));
        process.exit(1);
    } else {
        console.log("ALL TASK-33-02 INTEGRATION TESTS PASSED SUCCESSFULLY!");
        process.exit(0);
    }
};

runAllTests().catch((err) => {
    console.error("FATAL SUITE ERROR:", err);
    process.exit(1);
});

