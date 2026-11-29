/**
 * Academic Administration System
 * Rollback Script: Bulk Attendance & Results Approval Workflow Migration
 *
 * Target Database: academic_administration_system_qa
 *
 * Safety Guards:
 * - Strictly verifies connected DB is academic_administration_system_qa.
 * - Reverts schema additions without deleting original attendance (40) or results (10) rows.
 */

if (process.env.SKIP_DOTENV !== "1") {
    require("dotenv").config({ path: "backend/.env" });
}
process.env.DB_NAME = "academic_administration_system_qa";

const db = require("../config/database");

async function runRollback() {
    console.log("==================================================================");
    console.log("ROLLBACK RUNNER: BULK ATTENDANCE & RESULTS APPROVAL");
    console.log("==================================================================");

    // 1. Strict Database Verification
    const [dbRow] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbRow[0]?.current_db;
    console.log(`[SAFETY CHECK] Connected Database: ${currentDb}`);

    if (currentDb !== "academic_administration_system_qa") {
        throw new Error(`CRITICAL ABORT: Expected database 'academic_administration_system_qa', but connected to '${currentDb}'!`);
    }
    console.log("[SAFETY CHECK] Verified: Running strictly against QA database.\n");

    // 2. Revert Results Schema
    console.log("--- Step 1: Reverting Results Workflow Schema ---");
    const [resFk] = await db.query(`
        SELECT CONSTRAINT_NAME 
        FROM information_schema.KEY_COLUMN_USAGE 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_NAME = 'results' 
          AND CONSTRAINT_NAME = 'fk_results_submission'
    `);
    if (resFk.length > 0) {
        console.log("Dropping foreign key `fk_results_submission` from `results`...");
        await db.query("ALTER TABLE `results` DROP FOREIGN KEY `fk_results_submission`");
    }

    const [resCols] = await db.query("SHOW COLUMNS FROM results LIKE 'submission_id'");
    if (resCols.length > 0) {
        console.log("Dropping column `submission_id` from `results`...");
        await db.query("ALTER TABLE `results` DROP COLUMN `submission_id`");
    }

    const [absCols] = await db.query("SHOW COLUMNS FROM results LIKE 'is_absent'");
    if (absCols.length > 0) {
        console.log("Dropping column `is_absent` from `results`...");
        await db.query("ALTER TABLE `results` DROP COLUMN `is_absent`");
    }

    console.log("Dropping table `result_submission_audit`...");
    await db.query("DROP TABLE IF EXISTS `result_submission_audit`");

    console.log("Dropping table `result_submission_items`...");
    await db.query("DROP TABLE IF EXISTS `result_submission_items`");

    console.log("Dropping table `result_submissions`...");
    await db.query("DROP TABLE IF EXISTS `result_submissions`");
    console.log("  [OK] Results schema reverted.");

    // 3. Revert Attendance Schema
    console.log("\n--- Step 2: Reverting Attendance Workflow Schema ---");
    const [attFk] = await db.query(`
        SELECT CONSTRAINT_NAME 
        FROM information_schema.KEY_COLUMN_USAGE 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_NAME = 'attendance' 
          AND CONSTRAINT_NAME = 'fk_attendance_session'
    `);
    if (attFk.length > 0) {
        console.log("Dropping foreign key `fk_attendance_session` from `attendance`...");
        await db.query("ALTER TABLE `attendance` DROP FOREIGN KEY `fk_attendance_session`");
    }

    const [attIdx] = await db.query("SHOW INDEX FROM attendance");
    const idxNames = attIdx.map(i => i.Key_name);

    if (idxNames.includes("uq_session_enrollment")) {
        console.log("Dropping unique key `uq_session_enrollment` from `attendance`...");
        await db.query("ALTER TABLE `attendance` DROP KEY `uq_session_enrollment`");
    }

    if (!idxNames.includes("uq_attendance_date")) {
        console.log("Restoring original unique key `uq_attendance_date (enrollment_id, attendance_date)`...");
        await db.query("ALTER TABLE `attendance` ADD UNIQUE KEY `uq_attendance_date` (`enrollment_id`, `attendance_date`)");
    }

    // Drop the dedicated enrollment_id index if it was added during migration
    const [currIdx] = await db.query("SHOW INDEX FROM attendance");
    const currIdxNames = currIdx.map(i => i.Key_name);
    if (currIdxNames.includes("fk_attendance_enrollment")) {
        console.log("Dropping index `fk_attendance_enrollment` on `attendance`...");
        await db.query("ALTER TABLE `attendance` DROP KEY `fk_attendance_enrollment`");
    }

    const [sessCols] = await db.query("SHOW COLUMNS FROM attendance LIKE 'session_id'");
    if (sessCols.length > 0) {
        console.log("Dropping column `session_id` from `attendance`...");
        await db.query("ALTER TABLE `attendance` DROP COLUMN `session_id`");
    }

    console.log("Dropping table `attendance_sessions`...");
    await db.query("DROP TABLE IF EXISTS `attendance_sessions`");
    console.log("  [OK] Attendance schema reverted.");

    // 4. Verify post-rollback counts
    const [attCount] = await db.query("SELECT COUNT(*) AS cnt FROM attendance");
    const [resCount] = await db.query("SELECT COUNT(*) AS cnt FROM results");
    console.log("\nPost-rollback Attendance count:", attCount[0].cnt);
    console.log("Post-rollback Results count:   ", resCount[0].cnt);

    console.log("\n==================================================================");
    console.log("ROLLBACK COMPLETED SUCCESSFULLY!");
    console.log("==================================================================");
    process.exit(0);
}

runRollback().catch(err => {
    console.error("\n[ROLLBACK ERROR]:", err);
    process.exit(1);
});
