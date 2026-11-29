/**
 * Academic Administration System
 * Phase 1 Database Migration: Bulk Attendance & Results Approval Workflow
 *
 * Target Database: academic_administration_system_qa
 *
 * Safety Guards:
 * - Strictly verifies connected DB is academic_administration_system_qa.
 * - Supports --dry-run for pre-flight validation.
 * - Idempotency: checks table and column existence before altering.
 * - Preserves all 40 historical attendance rows and 10 results rows.
 * - Aborts immediately on any failure.
 */

if (process.env.SKIP_DOTENV !== "1") {
    require("dotenv").config({ path: "backend/.env" });
}
process.env.DB_NAME = "academic_administration_system_qa";

const db = require("../config/database");

const isDryRun = process.argv.includes("--dry-run");

async function runMigration() {
    console.log("==================================================================");
    console.log(`MIGRATION RUNNER: BULK ATTENDANCE & RESULTS APPROVAL (${isDryRun ? "DRY-RUN PREFLIGHT" : "EXECUTE"})`);
    console.log("==================================================================");

    // 1. Strict Database Verification
    const [dbRow] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbRow[0]?.current_db;
    console.log(`[SAFETY CHECK] Connected Database: ${currentDb}`);

    if (currentDb !== "academic_administration_system_qa") {
        throw new Error(`CRITICAL ABORT: Expected database 'academic_administration_system_qa', but connected to '${currentDb}'!`);
    }
    console.log("[SAFETY CHECK] Verified: Running strictly against QA database.\n");

    // 2. Pre-migration Baseline Verification
    console.log("--- Step 1: Pre-Migration Baseline Verification ---");
    const [attBaseline] = await db.query("SELECT COUNT(*) AS cnt FROM attendance");
    const [resBaseline] = await db.query("SELECT COUNT(*) AS cnt FROM results");
    const baselineAttCount = attBaseline[0].cnt;
    const baselineResCount = resBaseline[0].cnt;

    console.log(`Baseline Attendance Count: ${baselineAttCount} (Expected: 40)`);
    console.log(`Baseline Results Count:    ${baselineResCount} (Expected: 10)`);

    if (baselineAttCount !== 40) {
        throw new Error(`Baseline mismatch: expected 40 attendance records, found ${baselineAttCount}`);
    }
    if (baselineResCount !== 10) {
        throw new Error(`Baseline mismatch: expected 10 result records, found ${baselineResCount}`);
    }

    // Check for existing tables/columns
    const [existingTables] = await db.query("SHOW TABLES");
    const tableList = existingTables.map(t => Object.values(t)[0]);
    console.log("Existing tables in QA:", tableList.join(", "));

    if (tableList.includes("attendance_sessions")) {
        console.log("[IDEMPOTENCY] attendance_sessions table already exists. Checking state...");
    }

    if (isDryRun) {
        console.log("\n[DRY-RUN] Preflight checks passed successfully. No database modifications made.");
        process.exit(0);
    }

    // 3. Attendance Migration
    console.log("\n--- Step 2: Attendance Sessions Migration ---");

    // 3.1 Create attendance_sessions table
    console.log("Creating table `attendance_sessions`...");
    await db.query(`
        CREATE TABLE IF NOT EXISTS \`attendance_sessions\` (
            \`session_id\` int(11) NOT NULL AUTO_INCREMENT,
            \`assignment_id\` int(11) NOT NULL,
            \`attendance_date\` date NOT NULL,
            \`session_name\` varchar(50) NOT NULL DEFAULT 'LEGACY',
            \`is_locked\` tinyint(1) NOT NULL DEFAULT 1,
            \`created_by\` int(11) NOT NULL,
            \`submitted_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (\`session_id\`),
            UNIQUE KEY \`uq_assignment_date_session\` (\`assignment_id\`, \`attendance_date\`, \`session_name\`),
            KEY \`fk_att_sess_assignment\` (\`assignment_id\`),
            KEY \`fk_att_sess_created_by\` (\`created_by\`),
            CONSTRAINT \`fk_att_sess_assignment\` FOREIGN KEY (\`assignment_id\`) 
                REFERENCES \`faculty_subjects\` (\`assignment_id\`) ON UPDATE CASCADE,
            CONSTRAINT \`fk_att_sess_created_by\` FOREIGN KEY (\`created_by\`) 
                REFERENCES \`users\` (\`user_id\`) ON UPDATE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8;
    `);
    console.log("  [OK] `attendance_sessions` table created/verified.");

    // 3.2 Add nullable session_id to attendance if not already present
    const [attCols] = await db.query("SHOW COLUMNS FROM attendance LIKE 'session_id'");
    if (attCols.length === 0) {
        console.log("Adding nullable `session_id` column to `attendance`...");
        await db.query("ALTER TABLE `attendance` ADD COLUMN `session_id` int(11) NULL AFTER `enrollment_id`");
        console.log("  [OK] `session_id` column added to `attendance`.");
    } else {
        console.log("  [SKIP] `session_id` column already present on `attendance`.");
    }

    // 3.3 Backfill existing attendance records into LEGACY sessions
    console.log("Backfilling legacy attendance sessions...");
    // Group records by assignment_id and attendance_date
    const [legacyGroups] = await db.query(`
        SELECT 
            e.assignment_id,
            a.attendance_date,
            f.user_id AS faculty_user_id,
            COUNT(a.attendance_id) AS student_count,
            MIN(a.attendance_id) AS min_att_id
        FROM attendance a
        JOIN enrollments e ON a.enrollment_id = e.enrollment_id
        JOIN faculty_subjects fs ON e.assignment_id = fs.assignment_id
        JOIN faculty f ON fs.faculty_id = f.faculty_id
        GROUP BY e.assignment_id, a.attendance_date, f.user_id
        ORDER BY a.attendance_date, e.assignment_id
    `);

    console.log(`Found ${legacyGroups.length} distinct assignment/date groups for historical attendance.`);

    for (const group of legacyGroups) {
        // Format date string YYYY-MM-DD
        const dateObj = new Date(group.attendance_date);
        const yyyy = dateObj.getFullYear();
        const mm = String(dateObj.getMonth() + 1).padStart(2, "0");
        const dd = String(dateObj.getDate()).padStart(2, "0");
        const dateStr = `${yyyy}-${mm}-${dd}`;

        // Insert legacy session if not exists
        await db.query(`
            INSERT IGNORE INTO \`attendance_sessions\` 
                (\`assignment_id\`, \`attendance_date\`, \`session_name\`, \`is_locked\`, \`created_by\`, \`submitted_at\`)
            VALUES (?, ?, 'LEGACY', 1, ?, NOW())
        `, [group.assignment_id, dateStr, group.faculty_user_id]);

        // Get session_id
        const [sessRows] = await db.query(`
            SELECT session_id FROM \`attendance_sessions\`
            WHERE assignment_id = ? AND attendance_date = ? AND session_name = 'LEGACY'
        `, [group.assignment_id, dateStr]);

        const sessionId = sessRows[0].session_id;

        // Update attendance records for this assignment & date
        await db.query(`
            UPDATE attendance a
            JOIN enrollments e ON a.enrollment_id = e.enrollment_id
            SET a.session_id = ?
            WHERE e.assignment_id = ? AND a.attendance_date = ? AND a.session_id IS NULL
        `, [sessionId, group.assignment_id, dateStr]);
    }
    console.log("  [OK] Legacy attendance sessions backfilled and linked.");

    // 3.4 Verification: Check that every attendance row has a valid session_id
    const [unlinkedRows] = await db.query("SELECT COUNT(*) AS cnt FROM attendance WHERE session_id IS NULL");
    if (unlinkedRows[0].cnt > 0) {
        throw new Error(`CRITICAL: ${unlinkedRows[0].cnt} attendance records have NULL session_id! Aborting constraint replacement.`);
    }
    console.log("  [OK] Verified: 0 attendance records with NULL session_id.");

    // 3.5 Replace unique constraint on attendance
    console.log("Updating constraints on `attendance`...");
    const [attIndexes] = await db.query("SHOW INDEX FROM attendance");
    const indexNames = attIndexes.map(i => i.Key_name);

    // In InnoDB, foreign key `fk_attendance_enrollment` requires an index starting with `enrollment_id`.
    // Since `uq_attendance_date` previously satisfied this requirement, we must add a dedicated
    // index on `enrollment_id` first before `uq_attendance_date` can be safely dropped.
    if (!indexNames.includes("fk_attendance_enrollment") && !indexNames.includes("idx_attendance_enrollment")) {
        console.log("  Adding dedicated index on `enrollment_id` to satisfy foreign key requirement...");
        await db.query("ALTER TABLE `attendance` ADD KEY `fk_attendance_enrollment` (`enrollment_id`)");
        console.log("  [OK] `fk_attendance_enrollment` index added.");
    }

    if (!indexNames.includes("uq_session_enrollment")) {
        console.log("  Adding unique key `uq_session_enrollment (session_id, enrollment_id)`...");
        await db.query("ALTER TABLE `attendance` ADD UNIQUE KEY `uq_session_enrollment` (`session_id`, `enrollment_id`)");
        console.log("  [OK] `uq_session_enrollment` added.");
    }

    // Now `uq_attendance_date` can be dropped safely
    const [updatedIndexes] = await db.query("SHOW INDEX FROM attendance");
    const updatedIndexNames = updatedIndexes.map(i => i.Key_name);
    if (updatedIndexNames.includes("uq_attendance_date")) {
        console.log("  Dropping legacy unique key `uq_attendance_date`...");
        await db.query("ALTER TABLE `attendance` DROP KEY `uq_attendance_date`");
        console.log("  [OK] `uq_attendance_date` dropped.");
    }

    // Make session_id NOT NULL and add foreign key
    const [sessionFkCheck] = await db.query(`
        SELECT CONSTRAINT_NAME 
        FROM information_schema.KEY_COLUMN_USAGE 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_NAME = 'attendance' 
          AND COLUMN_NAME = 'session_id' 
          AND REFERENCED_TABLE_NAME = 'attendance_sessions'
    `);

    if (sessionFkCheck.length === 0) {
        console.log("  Modifying `session_id` to NOT NULL and adding foreign key constraint...");
        await db.query(`
            ALTER TABLE \`attendance\` 
            MODIFY COLUMN \`session_id\` int(11) NOT NULL,
            ADD CONSTRAINT \`fk_attendance_session\` FOREIGN KEY (\`session_id\`) 
                REFERENCES \`attendance_sessions\` (\`session_id\`) ON UPDATE CASCADE
        `);
        console.log("  [OK] `session_id` set to NOT NULL with foreign key `fk_attendance_session`.");
    } else {
        console.log("  [SKIP] Foreign key `fk_attendance_session` already present.");
    }

    // 4. Results Migration (Design B)
    console.log("\n--- Step 3: Results Workflow Migration (Design B) ---");

    // 4.1 Create result_submissions
    console.log("Creating table `result_submissions`...");
    await db.query(`
        CREATE TABLE IF NOT EXISTS \`result_submissions\` (
            \`submission_id\` int(11) NOT NULL AUTO_INCREMENT,
            \`exam_id\` int(11) NOT NULL,
            \`assignment_id\` int(11) NOT NULL,
            \`faculty_id\` int(11) NOT NULL,
            \`status\` enum('PENDING_APPROVAL','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING_APPROVAL',
            \`submitted_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            \`reviewed_by\` int(11) DEFAULT NULL,
            \`reviewed_at\` datetime DEFAULT NULL,
            \`rejection_reason\` varchar(500) DEFAULT NULL,
            \`previous_submission_id\` int(11) DEFAULT NULL,
            PRIMARY KEY (\`submission_id\`),
            KEY \`fk_res_sub_exam\` (\`exam_id\`),
            KEY \`fk_res_sub_assignment\` (\`assignment_id\`),
            KEY \`fk_res_sub_faculty\` (\`faculty_id\`),
            KEY \`fk_res_sub_reviewer\` (\`reviewed_by\`),
            KEY \`fk_res_sub_prev\` (\`previous_submission_id\`),
            CONSTRAINT \`fk_res_sub_exam\` FOREIGN KEY (\`exam_id\`) 
                REFERENCES \`examinations\` (\`exam_id\`) ON UPDATE CASCADE,
            CONSTRAINT \`fk_res_sub_assignment\` FOREIGN KEY (\`assignment_id\`) 
                REFERENCES \`faculty_subjects\` (\`assignment_id\`) ON UPDATE CASCADE,
            CONSTRAINT \`fk_res_sub_faculty\` FOREIGN KEY (\`faculty_id\`) 
                REFERENCES \`faculty\` (\`faculty_id\`) ON UPDATE CASCADE,
            CONSTRAINT \`fk_res_sub_reviewer\` FOREIGN KEY (\`reviewed_by\`) 
                REFERENCES \`users\` (\`user_id\`) ON UPDATE CASCADE,
            CONSTRAINT \`fk_res_sub_prev\` FOREIGN KEY (\`previous_submission_id\`) 
                REFERENCES \`result_submissions\` (\`submission_id\`) ON DELETE SET NULL ON UPDATE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8;
    `);
    console.log("  [OK] `result_submissions` table created/verified.");

    // 4.2 Create result_submission_items
    console.log("Creating table `result_submission_items`...");
    await db.query(`
        CREATE TABLE IF NOT EXISTS \`result_submission_items\` (
            \`submission_item_id\` int(11) NOT NULL AUTO_INCREMENT,
            \`submission_id\` int(11) NOT NULL,
            \`enrollment_id\` int(11) NOT NULL,
            \`marks\` decimal(5,2) NOT NULL DEFAULT '0.00',
            \`grade\` varchar(5) NOT NULL DEFAULT 'F',
            \`is_absent\` tinyint(1) NOT NULL DEFAULT 0,
            \`remarks\` varchar(255) DEFAULT NULL,
            \`created_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (\`submission_item_id\`),
            UNIQUE KEY \`uq_sub_item_enrollment\` (\`submission_id\`, \`enrollment_id\`),
            KEY \`fk_rsi_submission\` (\`submission_id\`),
            KEY \`fk_rsi_enrollment\` (\`enrollment_id\`),
            CONSTRAINT \`fk_rsi_submission\` FOREIGN KEY (\`submission_id\`) 
                REFERENCES \`result_submissions\` (\`submission_id\`) ON DELETE CASCADE ON UPDATE CASCADE,
            CONSTRAINT \`fk_rsi_enrollment\` FOREIGN KEY (\`enrollment_id\`) 
                REFERENCES \`enrollments\` (\`enrollment_id\`) ON UPDATE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8;
    `);
    console.log("  [OK] `result_submission_items` table created/verified.");

    // 4.3 Create result_submission_audit
    console.log("Creating table `result_submission_audit`...");
    await db.query(`
        CREATE TABLE IF NOT EXISTS \`result_submission_audit\` (
            \`audit_id\` int(11) NOT NULL AUTO_INCREMENT,
            \`submission_id\` int(11) NOT NULL,
            \`action\` enum('SUBMITTED','APPROVED','REJECTED','RESUBMITTED') NOT NULL,
            \`performed_by\` int(11) NOT NULL,
            \`timestamp\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
            \`remarks\` varchar(500) DEFAULT NULL,
            PRIMARY KEY (\`audit_id\`),
            KEY \`fk_rsa_submission\` (\`submission_id\`),
            KEY \`fk_rsa_user\` (\`performed_by\`),
            CONSTRAINT \`fk_rsa_submission\` FOREIGN KEY (\`submission_id\`) 
                REFERENCES \`result_submissions\` (\`submission_id\`) ON DELETE CASCADE ON UPDATE CASCADE,
            CONSTRAINT \`fk_rsa_user\` FOREIGN KEY (\`performed_by\`) 
                REFERENCES \`users\` (\`user_id\`) ON UPDATE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8;
    `);
    console.log("  [OK] `result_submission_audit` table created/verified.");

    // 4.4 Add nullable submission_id and is_absent to results table for historical continuity
    const [resSubCols] = await db.query("SHOW COLUMNS FROM results LIKE 'submission_id'");
    if (resSubCols.length === 0) {
        console.log("Adding nullable `submission_id` and `is_absent` to `results` table...");
        await db.query("ALTER TABLE `results` ADD COLUMN `submission_id` int(11) NULL AFTER `result_id`");
        await db.query("ALTER TABLE `results` ADD COLUMN `is_absent` tinyint(1) NOT NULL DEFAULT 0 AFTER `grade`");
        console.log("  [OK] `submission_id` and `is_absent` added to `results`.");
    } else {
        console.log("  [SKIP] `submission_id` column already present on `results`.");
    }

    // 4.5 Backfill legacy result_submissions for existing 10 results
    console.log("Backfilling legacy approved result submissions...");
    const [resExams] = await db.query(`
        SELECT 
            r.exam_id,
            ex.assignment_id,
            fs.faculty_id,
            MIN(r.created_at) AS min_created_at,
            COUNT(r.result_id) AS student_count
        FROM results r
        JOIN examinations ex ON r.exam_id = ex.exam_id
        JOIN faculty_subjects fs ON ex.assignment_id = fs.assignment_id
        GROUP BY r.exam_id, ex.assignment_id, fs.faculty_id
        ORDER BY r.exam_id
    `);

    for (const ex of resExams) {
        // Insert legacy approved submission
        await db.query(`
            INSERT IGNORE INTO \`result_submissions\`
                (\`exam_id\`, \`assignment_id\`, \`faculty_id\`, \`status\`, \`submitted_at\`, \`reviewed_by\`, \`reviewed_at\`, \`rejection_reason\`)
            VALUES (?, ?, ?, 'APPROVED', ?, 1, ?, 'Legacy published results migration')
        `, [ex.exam_id, ex.assignment_id, ex.faculty_id, ex.min_created_at, ex.min_created_at]);

        const [subRows] = await db.query(`
            SELECT submission_id FROM \`result_submissions\`
            WHERE exam_id = ? AND status = 'APPROVED'
            LIMIT 1
        `, [ex.exam_id]);

        const submissionId = subRows[0].submission_id;

        // Update results to link to this submission_id
        await db.query(`
            UPDATE results 
            SET submission_id = ?
            WHERE exam_id = ? AND submission_id IS NULL
        `, [submissionId, ex.exam_id]);

        // Backfill items into result_submission_items
        const [examResults] = await db.query("SELECT * FROM results WHERE exam_id = ?", [ex.exam_id]);
        for (const item of examResults) {
            await db.query(`
                INSERT IGNORE INTO \`result_submission_items\`
                    (\`submission_id\`, \`enrollment_id\`, \`marks\`, \`grade\`, \`is_absent\`, \`remarks\`, \`created_at\`)
                VALUES (?, ?, ?, ?, 0, ?, ?)
            `, [submissionId, item.enrollment_id, item.marks, item.grade, item.remarks, item.created_at]);
        }

        // Insert audit log
        await db.query(`
            INSERT IGNORE INTO \`result_submission_audit\`
                (\`submission_id\`, \`action\`, \`performed_by\`, \`timestamp\`, \`remarks\`)
            VALUES (?, 'APPROVED', 1, ?, 'Historical result approval migration')
        `, [submissionId, ex.min_created_at]);
    }
    console.log("  [OK] Legacy result submissions, items, and audit records backfilled.");

    // Add FK constraint on results.submission_id if not present
    const [resFkCheck] = await db.query(`
        SELECT CONSTRAINT_NAME 
        FROM information_schema.KEY_COLUMN_USAGE 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_NAME = 'results' 
          AND COLUMN_NAME = 'submission_id' 
          AND REFERENCED_TABLE_NAME = 'result_submissions'
    `);

    if (resFkCheck.length === 0) {
        console.log("Adding foreign key `fk_results_submission` to `results`...");
        await db.query(`
            ALTER TABLE \`results\` 
            ADD CONSTRAINT \`fk_results_submission\` FOREIGN KEY (\`submission_id\`) 
                REFERENCES \`result_submissions\` (\`submission_id\`) ON UPDATE CASCADE
        `);
        console.log("  [OK] Foreign key `fk_results_submission` added.");
    } else {
        console.log("  [SKIP] Foreign key `fk_results_submission` already exists.");
    }

    console.log("\n==================================================================");
    console.log("MIGRATION COMPLETED SUCCESSFULLY!");
    console.log("==================================================================");
    process.exit(0);
}

runMigration().catch(err => {
    console.error("\n[MIGRATION ERROR]:", err);
    process.exit(1);
});
