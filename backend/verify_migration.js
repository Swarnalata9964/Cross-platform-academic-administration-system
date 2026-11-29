/**
 * Academic Administration System
 * Post-Migration Verification Script
 * Validates data integrity, foreign keys, row counts, and constraints.
 */

if (process.env.SKIP_DOTENV !== "1") {
    require("dotenv").config({ path: "backend/.env" });
}
process.env.DB_NAME = "academic_administration_system_qa";

const db = require("./config/database");

async function verify() {
    console.log("==================================================================");
    console.log("POST-MIGRATION DATA INTEGRITY & CONSTRAINT VERIFICATION");
    console.log("==================================================================");

    const [dbRow] = await db.query("SELECT DATABASE() AS current_db");
    console.log(`[SAFETY CHECK] Connected Database: ${dbRow[0].current_db}`);
    if (dbRow[0].current_db !== "academic_administration_system_qa") {
        throw new Error("ABORT: Not QA database!");
    }

    let allPassed = true;
    const assert = (condition, message) => {
        if (condition) {
            console.log(`  [PASS] ${message}`);
        } else {
            console.error(`  [FAIL] ${message}`);
            allPassed = false;
        }
    };

    // 1. Attendance Preservation & Integrity
    console.log("\n--- Verification 1: Attendance Table & Sessions ---");
    const [attCount] = await db.query("SELECT COUNT(*) AS cnt FROM attendance");
    assert(attCount[0].cnt === 40, `Attendance row count preserved: ${attCount[0].cnt} === 40`);

    const [nullSessions] = await db.query("SELECT COUNT(*) AS cnt FROM attendance WHERE session_id IS NULL");
    assert(nullSessions[0].cnt === 0, `Zero attendance rows have NULL session_id: ${nullSessions[0].cnt} === 0`);

    const [sessCount] = await db.query("SELECT COUNT(*) AS cnt FROM attendance_sessions");
    assert(sessCount[0].cnt === 10, `Attendance sessions created: ${sessCount[0].cnt} === 10`);

    const [unlockedSessions] = await db.query("SELECT COUNT(*) AS cnt FROM attendance_sessions WHERE is_locked != 1");
    assert(unlockedSessions[0].cnt === 0, `All legacy attendance sessions are locked: ${unlockedSessions[0].cnt} unlocked`);

    const [legacyNamedSessions] = await db.query("SELECT COUNT(*) AS cnt FROM attendance_sessions WHERE session_name = 'LEGACY'");
    assert(legacyNamedSessions[0].cnt === 10, `All legacy attendance sessions named 'LEGACY': ${legacyNamedSessions[0].cnt} === 10`);

    // Foreign key integrity: every session references a valid assignment
    const [invalidAssignments] = await db.query(`
        SELECT COUNT(*) AS cnt 
        FROM attendance_sessions s 
        LEFT JOIN faculty_subjects fs ON s.assignment_id = fs.assignment_id 
        WHERE fs.assignment_id IS NULL
    `);
    assert(invalidAssignments[0].cnt === 0, `Every attendance session references valid assignment: ${invalidAssignments[0].cnt} orphans`);

    // Foreign key integrity: every attendance row references valid session and enrollment
    const [orphanAttendance] = await db.query(`
        SELECT COUNT(*) AS cnt 
        FROM attendance a 
        LEFT JOIN attendance_sessions s ON a.session_id = s.session_id 
        LEFT JOIN enrollments e ON a.enrollment_id = e.enrollment_id 
        WHERE s.session_id IS NULL OR e.enrollment_id IS NULL
    `);
    assert(orphanAttendance[0].cnt === 0, `Every attendance record references valid session and enrollment: ${orphanAttendance[0].cnt} orphans`);

    // Unique constraint check: no duplicate (session_id, enrollment_id)
    const [dupSessions] = await db.query(`
        SELECT session_id, enrollment_id, COUNT(*) AS cnt 
        FROM attendance 
        GROUP BY session_id, enrollment_id 
        HAVING cnt > 1
    `);
    assert(dupSessions.length === 0, `No duplicate (session_id, enrollment_id) pairs exist: ${dupSessions.length} duplicates`);

    // Check indexes and foreign keys on attendance
    const [attIndexes] = await db.query("SHOW INDEX FROM attendance");
    const attIdxNames = attIndexes.map(i => i.Key_name);
    assert(attIdxNames.includes("uq_session_enrollment"), "Unique index `uq_session_enrollment` exists on `attendance`");
    assert(!attIdxNames.includes("uq_attendance_date"), "Legacy unique index `uq_attendance_date` removed from `attendance`");

    // Check foreign key constraint on session_id
    const [attFks] = await db.query(`
        SELECT CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME 
        FROM information_schema.KEY_COLUMN_USAGE 
        WHERE TABLE_SCHEMA = DATABASE() 
          AND TABLE_NAME = 'attendance' 
          AND COLUMN_NAME = 'session_id' 
          AND REFERENCED_TABLE_NAME = 'attendance_sessions'
    `);
    assert(attFks.length > 0 && attFks[0].CONSTRAINT_NAME === "fk_attendance_session", 
           "Foreign key constraint `fk_attendance_session` exists on `attendance.session_id` -> `attendance_sessions`");

    // 2. Results Preservation & Integrity (Design B)
    console.log("\n--- Verification 2: Results Table & Submissions (Design B) ---");
    const [resCount] = await db.query("SELECT COUNT(*) AS cnt FROM results");
    assert(resCount[0].cnt === 10, `Results row count preserved: ${resCount[0].cnt} === 10`);

    const [nullResSubmissions] = await db.query("SELECT COUNT(*) AS cnt FROM results WHERE submission_id IS NULL");
    assert(nullResSubmissions[0].cnt === 0, `All 10 results linked to submission_id: ${nullResSubmissions[0].cnt} unlinked`);

    const [subCount] = await db.query("SELECT COUNT(*) AS cnt FROM result_submissions");
    assert(subCount[0].cnt === 3, `Result submissions created: ${subCount[0].cnt} === 3 (Exams 1, 3, 4)`);

    const [approvedSubs] = await db.query("SELECT COUNT(*) AS cnt FROM result_submissions WHERE status = 'APPROVED'");
    assert(approvedSubs[0].cnt === 3, `All legacy result submissions marked APPROVED: ${approvedSubs[0].cnt} === 3`);

    const [subItemsCount] = await db.query("SELECT COUNT(*) AS cnt FROM result_submission_items");
    assert(subItemsCount[0].cnt === 10, `Result submission items backfilled: ${subItemsCount[0].cnt} === 10`);

    const [subAuditCount] = await db.query("SELECT COUNT(*) AS cnt FROM result_submission_audit");
    assert(subAuditCount[0].cnt === 3, `Result submission audit records created: ${subAuditCount[0].cnt} === 3`);

    // Foreign key integrity: every result references valid submission, exam, and enrollment
    const [orphanResults] = await db.query(`
        SELECT COUNT(*) AS cnt 
        FROM results r 
        LEFT JOIN result_submissions rs ON r.submission_id = rs.submission_id 
        LEFT JOIN examinations ex ON r.exam_id = ex.exam_id 
        LEFT JOIN enrollments e ON r.enrollment_id = e.enrollment_id 
        WHERE rs.submission_id IS NULL OR ex.exam_id IS NULL OR e.enrollment_id IS NULL
    `);
    assert(orphanResults[0].cnt === 0, `Every result record references valid submission, exam, and enrollment: ${orphanResults[0].cnt} orphans`);

    // Results unique key check: uq_exam_enrollment preserved
    const [resIndexes] = await db.query("SHOW INDEX FROM results");
    const resIdxNames = resIndexes.map(i => i.Key_name);
    assert(resIdxNames.includes("uq_exam_enrollment"), "Original unique index `uq_exam_enrollment` preserved on `results`");
    assert(resIdxNames.includes("fk_results_submission"), "Foreign key index `fk_results_submission` exists on `results`");

    console.log("\n==================================================================");
    if (allPassed) {
        console.log("ALL POST-MIGRATION INTEGRITY CHECKS PASSED (16/16)");
    } else {
        console.error("SOME INTEGRITY CHECKS FAILED!");
        process.exit(1);
    }
    console.log("==================================================================");
    process.exit(0);
}

verify().catch(err => {
    console.error(err);
    process.exit(1);
});
