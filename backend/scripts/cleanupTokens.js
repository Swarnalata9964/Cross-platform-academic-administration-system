/**
 * Academic Administration System
 * Token Revocation Cleanup CLI Script (Phase 33 — TASK-33-01)
 *
 * Purges expired JWT hashes from the `revoked_tokens` table using cross-process
 * MySQL advisory locking (GET_LOCK) to prevent multi-worker or concurrent overlap.
 *
 * MULTI-TIER EXECUTION SAFETY GATES:
 *   1. Dry-Run Default: When invoked without --execute, runs strictly read-only diagnostics.
 *   2. Environment Allowlist: Requires TOKEN_CLEANUP_ALLOWED_DB matching SELECT DATABASE().
 *   3. Explicit Confirmation: Requires --confirm-db=<exact-database-name>.
 *   4. Scratch Database Prohibition: Execution against 'academic_administration_system_scratch' is rejected.
 *
 * Usage:
 *   node scripts/cleanupTokens.js
 *     # Dry-run: inspects eligible expired records without deleting
 *
 *   node scripts/cleanupTokens.js --execute --confirm-db=<database-name>
 *     # Authorized execution: purges expired tokens when all safety gates pass
 */

const path = require("path");

if (process.env.SKIP_DOTENV !== "1") {
    require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
}

const db = require("../config/database");
const { cleanupExpiredTokensWithLock } = require("../services/tokenRevocationService");

const SCRATCH_DB_NAME = "academic_administration_system_scratch";

const run = async () => {
    const isExecuteRequested = process.argv.includes("--execute");

    // Extract --confirm-db=<database-name> argument
    const confirmArg = process.argv.find((arg) => arg.startsWith("--confirm-db="));
    const confirmDbName = confirmArg ? confirmArg.split("=")[1]?.trim() : null;

    try {
        // Query the actual selected database schema directly from the active connection
        const [dbCheck] = await db.query("SELECT DATABASE() AS connectedDb");
        const connectedDb = dbCheck && dbCheck[0] ? dbCheck[0].connectedDb : null;

        if (!connectedDb) {
            console.error("============================================================");
            console.error("[SAFETY REJECTION] Unable to determine active database schema via SELECT DATABASE().");
            console.error("Execution aborted to prevent targeting unverified database connections.");
            console.error("============================================================");
            process.exitCode = 1;
            return;
        }

        // Prohibit operational CLI execution against the scratch test database
        if (connectedDb === SCRATCH_DB_NAME) {
            console.error("============================================================");
            console.error("[SAFETY REJECTION] Operational cleanup CLI cannot target the scratch test database.");
            console.error(`Target '${SCRATCH_DB_NAME}' is reserved exclusively for automated testing.`);
            console.error("============================================================");
            process.exitCode = 1;
            return;
        }

        if (!isExecuteRequested) {
            // SAFE DRY-RUN MODE: Read-only count of eligible records; zero deletions
            const nowUtc = new Date().toISOString().slice(0, 19).replace("T", " ");
            const [rows] = await db.query(
                "SELECT COUNT(*) AS expiredCount FROM revoked_tokens WHERE expires_at < ?",
                [nowUtc]
            );

            const count = rows && rows[0] ? rows[0].expiredCount : 0;

            console.log("============================================================");
            console.log(" Academic Administration System — Token Cleanup (Dry-Run)");
            console.log("============================================================");
            console.log("[DATABASE IDENTIFICATION]");
            console.log(`  Connected MySQL Schema (SELECT DATABASE()): ${connectedDb}`);
            console.log(`  Environment Variable (DB_NAME):            ${process.env.DB_NAME || "UNSET"}`);
            console.log(`  Allowlisted DB (TOKEN_CLEANUP_ALLOWED_DB):  ${process.env.TOKEN_CLEANUP_ALLOWED_DB || "NOT CONFIGURED"}`);
            console.log("------------------------------------------------------------");
            console.log("[DRY-RUN STATUS]");
            console.log(`  Current UTC Timestamp:                      ${nowUtc}`);
            console.log(`  Expired Tokens Eligible for Cleanup:        ${count}`);
            console.log("  Action Performed:                           Zero records modified (Dry-Run Mode)");
            console.log("------------------------------------------------------------");
            console.log("[SAFETY AUTHORIZATION GATES REQUIRED FOR EXECUTION]");
            console.log("  To authorize cleanup, satisfy all three gates:");
            console.log(`  1. Environment: Set TOKEN_CLEANUP_ALLOWED_DB=${connectedDb}`);
            console.log("  2. CLI Flag:    Include --execute");
            console.log(`  3. Confirmation: Include --confirm-db=${connectedDb}`);
            console.log("============================================================");

            process.exitCode = 0;
            return;
        }

        // AUTHORIZED EXECUTION MODE: Validate all three safety authorization gates
        const allowedDb = (process.env.TOKEN_CLEANUP_ALLOWED_DB || "").trim();

        // Gate 1: TOKEN_CLEANUP_ALLOWED_DB must be configured
        if (!allowedDb) {
            console.error("============================================================");
            console.error("[AUTHORIZATION GATE 1 FAILED] Missing TOKEN_CLEANUP_ALLOWED_DB environment variable.");
            console.error("Operational cleanup requires an explicitly configured database allowlist.");
            console.error("Configure TOKEN_CLEANUP_ALLOWED_DB in environment before running --execute.");
            console.error("============================================================");
            process.exitCode = 1;
            return;
        }

        // Gate 2: Connected schema must match TOKEN_CLEANUP_ALLOWED_DB
        if (connectedDb !== allowedDb) {
            console.error("============================================================");
            console.error(`[AUTHORIZATION GATE 2 FAILED] Connected schema '${connectedDb}' does not match allowlist '${allowedDb}'.`);
            console.error("Execution rejected to prevent targeting unauthorized database schemas.");
            console.error("============================================================");
            process.exitCode = 1;
            return;
        }

        // Gate 3: CLI confirmation argument must be supplied and match connected schema
        if (!confirmDbName) {
            console.error("============================================================");
            console.error("[AUTHORIZATION GATE 3 FAILED] Missing required confirmation argument: --confirm-db=<database-name>");
            console.error(`To confirm execution on '${connectedDb}', append: --confirm-db=${connectedDb}`);
            console.error("============================================================");
            process.exitCode = 1;
            return;
        }

        if (confirmDbName !== connectedDb) {
            console.error("============================================================");
            console.error(`[AUTHORIZATION GATE 3 FAILED] Confirmation argument '--confirm-db=${confirmDbName}' does not match connected schema '${connectedDb}'.`);
            console.error("Execution rejected due to confirmation mismatch.");
            console.error("============================================================");
            process.exitCode = 1;
            return;
        }

        // All authorization gates satisfied: Proceed with lock acquisition and deletion
        console.log("============================================================");
        console.log(" Academic Administration System — Token Cleanup Execution");
        console.log("============================================================");
        console.log("[DATABASE IDENTIFICATION]");
        console.log(`  Connected MySQL Schema (SELECT DATABASE()): ${connectedDb}`);
        console.log(`  Allowlisted DB (TOKEN_CLEANUP_ALLOWED_DB):  ${allowedDb} [VERIFIED]`);
        console.log(`  CLI Confirmation Argument (--confirm-db):   ${confirmDbName} [VERIFIED]`);
        console.log("------------------------------------------------------------");
        console.log("[CLEANUP] Starting token revocation cleanup with cross-process advisory lock...");

        const startTime = Date.now();
        const result = await cleanupExpiredTokensWithLock(1000, connectedDb);
        const elapsedMs = Date.now() - startTime;

        if (result.skipped) {
            console.log(`[CLEANUP] SKIPPED: ${result.reason}`);
            console.log("[CLEANUP] Another cleanup process is active or holding the lock. Exiting cleanly.");
            process.exitCode = 0;
            return;
        }

        console.log(`[CLEANUP] SUCCESS: Purged ${result.deletedCount} expired token record(s) in ${elapsedMs}ms.`);
        console.log("============================================================");
        process.exitCode = 0;
    } catch (err) {
        console.error("============================================================");
        console.error("[CLEANUP ERROR] Failed to execute token cleanup:", err.message || err.code || err);
        console.error("============================================================");
        process.exitCode = 1;
    } finally {
        try {
            await db.end();
        } catch {
            // Ignore pool close errors on process exit
        }
    }
};

run();
