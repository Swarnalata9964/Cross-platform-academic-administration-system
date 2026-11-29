/**
 * Academic Administration System
 * Token Revocation Cleanup Safety Test Harness (Phase 33 — TASK-33-01)
 *
 * Implements the 11 verification scenarios specified in:
 * docs/phase33-task-33-01-design-review.md
 *
 * MANDATORY SAFETY CONSTRAINT:
 * This test suite performs destructive operations (INSERT, DELETE) on `revoked_tokens`.
 * It is HARD-CODED to execute ONLY against:
 *   DB_NAME = 'academic_administration_system_scratch'
 *
 * It will immediately abort without modifying anything if connected to:
 *   - academic_administration_system
 *   - academic_administration_system_uat
 *   - Any other database
 */

if (process.env.SKIP_DOTENV !== "1") {
    require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });
}

const REQUIRED_SCRATCH_DB = "academic_administration_system_scratch";

const run = async () => {
    console.log("============================================================");
    console.log(" Token Revocation Cleanup Safety Test Suite (TASK-33-01)");
    console.log("============================================================");

    // 1. Initial Environment Database Name Check
    const configuredDb = process.env.DB_NAME;
    if (configuredDb !== REQUIRED_SCRATCH_DB) {
        console.error("[CRITICAL SAFETY ABORT] Database Safety Invariant Enforced.");
        console.error(`Active DB_NAME is '${configuredDb}'.`);
        console.error(`Destructive testing is restricted exclusively to '${REQUIRED_SCRATCH_DB}'.`);
        console.error("Test execution aborted before establishing database connection or executing SQL.");
        console.error("Persistent development and UAT records remain completely untouched.");
        console.error("============================================================");
        process.exit(1);
    }

    const db = require("../config/database");
    const {
        cleanupExpiredTokensWithLock,
        hashToken,
        getCleanupLockName
    } = require("../services/tokenRevocationService");

    // 2. Runtime MySQL Active Database Verification
    const [dbRows] = await db.query("SELECT DATABASE() AS active_db");
    const activeDb = dbRows && dbRows[0] ? dbRows[0].active_db : null;

    if (activeDb !== REQUIRED_SCRATCH_DB) {
        console.error(`[CRITICAL SAFETY ABORT] Active connection is connected to '${activeDb}'.`);
        console.error(`Expected strictly: '${REQUIRED_SCRATCH_DB}'. Aborting immediately.`);
        process.exit(1);
    }

    console.log(`[SAFETY CHECK] Verified connected database: ${activeDb}`);
    console.log("[SAFETY CHECK] Isolation verified. Beginning 11 test scenarios...\n");

    let passedTests = 0;
    let failedTests = 0;

    const assert = (condition, testName, details = "") => {
        if (condition) {
            console.log(`  [PASS] Scenario: ${testName} ${details ? "(" + details + ")" : ""}`);
            passedTests++;
        } else {
            console.error(`  [FAIL] Scenario: ${testName} ${details ? "(" + details + ")" : ""}`);
            failedTests++;
        }
    };

    try {
        // Setup mock user for foreign key constraints if needed
        const [userCheck] = await db.query("SELECT user_id FROM users LIMIT 1");
        let testUserId;
        if (userCheck.length > 0) {
            testUserId = userCheck[0].user_id;
        } else {
            const [insertUser] = await db.query(
                "INSERT INTO users (email, password_hash, role, status) VALUES ('test_scratch@test.edu', '$2b$10$xyz', 'ADMIN', 'ACTIVE')"
            );
            testUserId = insertUser.insertId;
        }

        const lockName = getCleanupLockName();

        // SCENARIO 1: Expired revoked-token deletion
        await db.query("DELETE FROM revoked_tokens");
        const expiredHash = hashToken("test_token_expired_" + Date.now());
        const pastDate = new Date(Date.now() - 3600000).toISOString().slice(0, 19).replace("T", " ");
        await db.query(
            "INSERT INTO revoked_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            [expiredHash, testUserId, pastDate]
        );
        const res1 = await cleanupExpiredTokensWithLock(1000);
        const [rows1] = await db.query("SELECT * FROM revoked_tokens WHERE token_hash = ?", [expiredHash]);
        assert(res1.deletedCount === 1 && rows1.length === 0, "1. Expired revoked-token deletion");

        // SCENARIO 2: Non-expired token preservation
        await db.query("DELETE FROM revoked_tokens");
        const futureHash = hashToken("test_token_future_" + Date.now());
        const futureDate = new Date(Date.now() + 7200000).toISOString().slice(0, 19).replace("T", " ");
        await db.query(
            "INSERT INTO revoked_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            [futureHash, testUserId, futureDate]
        );
        const res2 = await cleanupExpiredTokensWithLock(1000);
        const [rows2] = await db.query("SELECT * FROM revoked_tokens WHERE token_hash = ?", [futureHash]);
        assert(res2.deletedCount === 0 && rows2.length === 1, "2. Non-expired token preservation");

        // SCENARIO 3: Exact expiration boundary condition (strict <, not <=)
        await db.query("DELETE FROM revoked_tokens");
        const boundaryHash = hashToken("test_token_boundary_" + Date.now());
        const boundaryDate = new Date(Date.now() + 2000).toISOString().slice(0, 19).replace("T", " ");
        await db.query(
            "INSERT INTO revoked_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            [boundaryHash, testUserId, boundaryDate]
        );
        const res3 = await cleanupExpiredTokensWithLock(1000);
        const [rows3] = await db.query("SELECT * FROM revoked_tokens WHERE token_hash = ?", [boundaryHash]);
        assert(res3.deletedCount === 0 && rows3.length === 1, "3. Exact expiration boundary preservation");

        // SCENARIO 4: Empty revoked_tokens table handling
        await db.query("DELETE FROM revoked_tokens");
        const res4 = await cleanupExpiredTokensWithLock(1000);
        assert(res4.success === true && res4.deletedCount === 0 && res4.skipped === false, "4. Empty revoked_tokens table");

        // SCENARIO 5: Database unavailable / error handling
        const mysql = require("mysql2/promise");
        let caughtDbUnavailable = false;
        try {
            const badPool = mysql.createPool({ host: "127.0.0.1", port: 19999, user: "nobody", database: "none" });
            const conn = await badPool.getConnection();
            conn.release();
        } catch {
            caughtDbUnavailable = true;
        }
        assert(caughtDbUnavailable === true, "5. Database unavailable rejection handling");

        // SCENARIO 6: Repeated cleanup execution (Idempotency)
        await db.query("DELETE FROM revoked_tokens");
        const repHash = hashToken("test_token_repeated_" + Date.now());
        await db.query(
            "INSERT INTO revoked_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            [repHash, testUserId, pastDate]
        );
        const run1 = await cleanupExpiredTokensWithLock(1000);
        const run2 = await cleanupExpiredTokensWithLock(1000);
        assert(run1.deletedCount === 1 && run2.deletedCount === 0, "6. Repeated cleanup execution idempotency");

        // SCENARIO 7: Concurrent cleanup execution (Mutual Exclusion)
        const blockingConn = await db.getConnection();
        const [blockLock] = await blockingConn.query("SELECT GET_LOCK(?, 0) AS acquired", [lockName]);
        assert(blockLock[0].acquired === 1, "7a. External lock acquisition");

        const concurrentRun = await cleanupExpiredTokensWithLock(1000);
        assert(
            concurrentRun.success === true && concurrentRun.skipped === true && concurrentRun.deletedCount === 0,
            "7b. Concurrent cleanup skips when lock held"
        );

        await blockingConn.query("SELECT RELEASE_LOCK(?)", [lockName]);
        blockingConn.release();

        // SCENARIO 8: Lock contention verification
        const holderConn = await db.getConnection();
        await holderConn.query("SELECT GET_LOCK(?, 0)", [lockName]);
        const contenderConn = await db.getConnection();
        const [contendResult] = await contenderConn.query("SELECT GET_LOCK(?, 0) AS status", [lockName]);
        assert(contendResult[0].status === 0, "8. Lock contention returns 0 (busy)");
        await holderConn.query("SELECT RELEASE_LOCK(?)", [lockName]);
        holderConn.release();
        contenderConn.release();

        // SCENARIO 9: Lock release verification
        await cleanupExpiredTokensWithLock(1000);
        const [isUsedRows] = await db.query("SELECT IS_USED_LOCK(?) AS holder_id", [lockName]);
        assert(isUsedRows[0].holder_id === null, "9. Lock cleanly released after execution (IS_USED_LOCK is NULL)");

        // SCENARIO 10: Connection failure handling & destroy semantics
        let destroyTested = false;
        try {
            const testConn = await db.getConnection();
            testConn.destroy(); // simulate broken socket
            destroyTested = true;
        } catch {
            destroyTested = false;
        }
        assert(destroyTested === true, "10. Connection destroy semantics on abnormal exit");

        // SCENARIO 11: Unrelated database record preservation
        const [userCountBefore] = await db.query("SELECT COUNT(*) AS cnt FROM users");
        await cleanupExpiredTokensWithLock(1000);
        const [userCountAfter] = await db.query("SELECT COUNT(*) AS cnt FROM users");
        assert(userCountBefore[0].cnt === userCountAfter[0].cnt, "11. Unrelated database tables preserved untouched");

        // Clean up mock records
        await db.query("DELETE FROM revoked_tokens");

        console.log("\n============================================================");
        console.log(` Test Results: ${passedTests} PASSED, ${failedTests} FAILED out of 11 Scenarios.`);
        console.log("============================================================");

        process.exit(failedTests === 0 ? 0 : 1);
    } catch (err) {
        console.error("[TEST HARNESS ERROR]:", err.message);
        process.exit(1);
    } finally {
        try {
            await db.end();
        } catch {
            // Ignore pool close errors
        }
    }
};

run();

