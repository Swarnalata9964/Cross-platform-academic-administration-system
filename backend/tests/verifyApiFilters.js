"use strict";

/**
 * Phase 24 — verifyApiFilters.js
 * Query-Parameter Filter Coverage Test Suite
 *
 * Tests ONLY filters that are explicitly implemented in the application controllers.
 *
 * Key finding from controller inspection:
 *   - GET /api/users     → NO query-param filters (listUsers calls getAllUsers() directly)
 *   - GET /api/enrollments  → status (ACTIVE|INACTIVE), assignment_id, student_id
 *   - GET /api/attendance   → status (PRESENT|ABSENT|LATE), attendance_date, enrollment_id, student_id, assignment_id
 *   - GET /api/examinations → status (SCHEDULED|COMPLETED|CANCELLED), exam_type, exam_date, academic_year, section, assignment_id, faculty_id, subject_id, course_id
 *   - GET /api/results      → grade, academic_year, section, exam_id, enrollment_id, student_id, assignment_id, subject_id, faculty_id
 *   - GET /api/timetable    → status (ACTIVE|INACTIVE), day_of_week, room_no, assignment_id, faculty_id, subject_id, course_id, academic_year, section
 *   - GET /api/fees         → status (PENDING|PARTIAL|PAID), academic_year, fee_type, student_id, receipt_no, due_date, overdue, course_id, department_id
 *   - GET /api/notifications → status (ACTIVE|INACTIVE), target_role (ADMIN|FACULTY|STUDENT), created_by, recipient_user_id, active_only, search
 *   - GET /api/audit-logs   → entity_type, entity_id, action, user_id, start_date, end_date, search (confirmed in verifyAuditLogs.js Tests 77–84)
 *
 * Strategy:
 *   - Use existing seed data (read-only) for all filter checks.
 *   - Create only 1 ADMIN test user for authentication — tracked and deleted in finally.
 *   - No writes to any domain table (no new enrollments, fees, etc.).
 *   - All tests are GET requests only, except token generation.
 *   - Filter assertions: every record in filtered response matches the filter value.
 *   - Invalid filter value assertions: expect 400 with success=false.
 *   - Unfiltered baseline used to confirm filtered count <= total count.
 *
 * Safety:
 *   - Ephemeral server on port 0 (OS-assigned)
 *   - 1 ADMIN user created and tracked in testCreatedUserIds
 *   - finally block always runs: DELETE by user_id IN (...), server.close(), db.end()
 *   - No changes to schema.sql, seed.sql, .env, or application code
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
const makeRequest = (port, { method = "GET", urlPath, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const bodyStr = body !== null ? JSON.stringify(body) : null;
        const opts = {
            hostname: "127.0.0.1",
            port,
            path: encodeURI(urlPath),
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
    const testCreatedUserIds = [];

    let passedCount = 0;
    let failedCount = 0;

    const assert = (testName, condition, details = "") => {
        if (condition) {
            console.log(`  [PASS] ${testName}`);
            passedCount++;
        } else {
            console.error(`  [FAIL] ${testName}${details ? ": " + details : ""}`);
            failedCount++;
        }
    };

    // Schema/seed integrity baseline
    const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
    const seedPath   = path.resolve(__dirname, "../../database/seed.sql");
    const initialSchema = fs.readFileSync(schemaPath, "utf8");
    const initialSeed   = fs.readFileSync(seedPath,   "utf8");

    console.log("==================================================");
    console.log("PHASE 24 — verifyApiFilters.js: Query-Parameter Filter Tests");
    console.log("==================================================");

    try {
        // ------------------------------------------------------------------
        // SETUP: ephemeral server + 1 ADMIN token
        // ------------------------------------------------------------------
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
        console.log(`\n  [INFO] Ephemeral server on port ${port}`);

        const runId  = Date.now();
        const pwHash = await bcrypt.hash(`TestPass_${runId}!`, 10);

        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [`p24f_admin_${runId}@academic.test`, pwHash]
        );
        const adminUserId = adminRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const auth = { Authorization: `Bearer ${generateToken({ user_id: adminUserId, role: "ADMIN" })}` };
        console.log(`  [INFO] Test ADMIN user created (ID: ${adminUserId})\n`);

        // Helper: GET with query string
        const get = (urlPath) => makeRequest(port, { method: "GET", urlPath, headers: auth });

        // ------------------------------------------------------------------
        // SECTION 1: GET /api/enrollments — status filter
        // ------------------------------------------------------------------
        console.log("-- Section 1: GET /api/enrollments filters --");

        {
            // Baseline: unfiltered
            const base = await get("/api/enrollments");
            assert("Test 1: GET /api/enrollments (no filter) → 200 with enrollments array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.enrollments),
                `status=${base.status}`);

            // Filter: status=ACTIVE
            const r = await get("/api/enrollments?status=ACTIVE");
            assert("Test 2: GET /api/enrollments?status=ACTIVE → 200",
                r.status === 200 && r.body?.success === true,
                `status=${r.status}`);
            assert("Test 3: All returned enrollments have status=ACTIVE",
                Array.isArray(r.body?.enrollments) &&
                r.body.enrollments.every(e => e.status === "ACTIVE"),
                `found non-ACTIVE: ${JSON.stringify(r.body?.enrollments?.find(e => e.status !== "ACTIVE"))}`);
            assert("Test 4: Filtered count <= unfiltered count",
                (r.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${r.body?.count} base=${base.body?.count}`);

            // Filter: status=INACTIVE
            const r2 = await get("/api/enrollments?status=INACTIVE");
            assert("Test 5: GET /api/enrollments?status=INACTIVE → 200",
                r2.status === 200 && r2.body?.success === true,
                `status=${r2.status}`);
            assert("Test 6: All returned enrollments have status=INACTIVE",
                Array.isArray(r2.body?.enrollments) &&
                r2.body.enrollments.every(e => e.status === "INACTIVE"),
                `found non-INACTIVE: ${JSON.stringify(r2.body?.enrollments?.find(e => e.status !== "INACTIVE"))}`);

            // Invalid status value → 400
            const bad = await get("/api/enrollments?status=DELETED");
            assert("Test 7: GET /api/enrollments?status=DELETED → 400 with success=false",
                bad.status === 400 && bad.body?.success === false,
                `status=${bad.status} body=${JSON.stringify(bad.body)}`);
        }

        // ------------------------------------------------------------------
        // SECTION 2: GET /api/attendance — status filter (PRESENT/ABSENT/LATE)
        // ------------------------------------------------------------------
        console.log("\n-- Section 2: GET /api/attendance filters --");

        {
            const base = await get("/api/attendance");
            assert("Test 8: GET /api/attendance (no filter) → 200 with attendance array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.attendance),
                `status=${base.status}`);

            // status=PRESENT
            const rPresent = await get("/api/attendance?status=PRESENT");
            assert("Test 9: GET /api/attendance?status=PRESENT → 200",
                rPresent.status === 200 && rPresent.body?.success === true,
                `status=${rPresent.status}`);
            assert("Test 10: All returned attendance records have status=PRESENT",
                Array.isArray(rPresent.body?.attendance) &&
                rPresent.body.attendance.every(a => a.status === "PRESENT"),
                `found non-PRESENT: ${JSON.stringify(rPresent.body?.attendance?.find(a => a.status !== "PRESENT"))}`);
            assert("Test 11: PRESENT filtered count <= unfiltered count",
                (rPresent.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rPresent.body?.count} base=${base.body?.count}`);

            // status=ABSENT
            const rAbsent = await get("/api/attendance?status=ABSENT");
            assert("Test 12: GET /api/attendance?status=ABSENT → 200, all records ABSENT",
                rAbsent.status === 200 &&
                rAbsent.body?.success === true &&
                Array.isArray(rAbsent.body?.attendance) &&
                rAbsent.body.attendance.every(a => a.status === "ABSENT"),
                `status=${rAbsent.status} sample=${JSON.stringify(rAbsent.body?.attendance?.find(a => a.status !== "ABSENT"))}`);

            // status=LATE
            const rLate = await get("/api/attendance?status=LATE");
            assert("Test 13: GET /api/attendance?status=LATE → 200",
                rLate.status === 200 && rLate.body?.success === true,
                `status=${rLate.status}`);

            // Invalid status → 400
            const bad = await get("/api/attendance?status=MAYBE");
            assert("Test 14: GET /api/attendance?status=MAYBE → 400 with success=false",
                bad.status === 400 && bad.body?.success === false,
                `status=${bad.status}`);

            // Invalid attendance_date → 400
            const badDate = await get("/api/attendance?attendance_date=notadate");
            assert("Test 15: GET /api/attendance?attendance_date=notadate → 400",
                badDate.status === 400 && badDate.body?.success === false,
                `status=${badDate.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 3: GET /api/examinations — status filter
        // ------------------------------------------------------------------
        console.log("\n-- Section 3: GET /api/examinations filters --");

        {
            const base = await get("/api/examinations");
            assert("Test 16: GET /api/examinations (no filter) → 200 with examinations array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.examinations),
                `status=${base.status}`);

            // status=SCHEDULED
            const rSched = await get("/api/examinations?status=SCHEDULED");
            assert("Test 17: GET /api/examinations?status=SCHEDULED → 200",
                rSched.status === 200 && rSched.body?.success === true,
                `status=${rSched.status}`);
            assert("Test 18: All returned examinations have status=SCHEDULED",
                Array.isArray(rSched.body?.examinations) &&
                rSched.body.examinations.every(e => e.status === "SCHEDULED"),
                `found non-SCHEDULED: ${JSON.stringify(rSched.body?.examinations?.find(e => e.status !== "SCHEDULED"))}`);
            assert("Test 19: SCHEDULED filtered count <= unfiltered count",
                (rSched.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rSched.body?.count} base=${base.body?.count}`);

            // status=COMPLETED
            const rComp = await get("/api/examinations?status=COMPLETED");
            assert("Test 20: GET /api/examinations?status=COMPLETED → 200, all COMPLETED",
                rComp.status === 200 &&
                rComp.body?.success === true &&
                Array.isArray(rComp.body?.examinations) &&
                rComp.body.examinations.every(e => e.status === "COMPLETED"),
                `status=${rComp.status}`);

            // Invalid status → 400
            const bad = await get("/api/examinations?status=PENDING");
            assert("Test 21: GET /api/examinations?status=PENDING → 400 (not a valid exam status)",
                bad.status === 400 && bad.body?.success === false,
                `status=${bad.status}`);

            // Invalid exam_date → 400
            const badDate = await get("/api/examinations?exam_date=2025-13-01");
            assert("Test 22: GET /api/examinations?exam_date=2025-13-01 → 400",
                badDate.status === 400 && badDate.body?.success === false,
                `status=${badDate.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 4: GET /api/timetable — status and day_of_week filters
        // ------------------------------------------------------------------
        console.log("\n-- Section 4: GET /api/timetable filters --");

        {
            const base = await get("/api/timetable");
            assert("Test 23: GET /api/timetable (no filter) → 200 with timetable array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.timetable),
                `status=${base.status}`);

            // status=ACTIVE
            const rActive = await get("/api/timetable?status=ACTIVE");
            assert("Test 24: GET /api/timetable?status=ACTIVE → 200",
                rActive.status === 200 && rActive.body?.success === true,
                `status=${rActive.status}`);
            assert("Test 25: All returned timetable slots have status=ACTIVE",
                Array.isArray(rActive.body?.timetable) &&
                rActive.body.timetable.every(t => t.status === "ACTIVE"),
                `found non-ACTIVE: ${JSON.stringify(rActive.body?.timetable?.find(t => t.status !== "ACTIVE"))}`);
            assert("Test 26: ACTIVE filtered count <= unfiltered count",
                (rActive.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rActive.body?.count} base=${base.body?.count}`);

            // day_of_week=MONDAY
            const rMon = await get("/api/timetable?day_of_week=MONDAY");
            assert("Test 27: GET /api/timetable?day_of_week=MONDAY → 200",
                rMon.status === 200 && rMon.body?.success === true,
                `status=${rMon.status}`);
            assert("Test 28: All returned timetable slots have day_of_week=MONDAY",
                Array.isArray(rMon.body?.timetable) &&
                rMon.body.timetable.every(t => t.day_of_week === "MONDAY"),
                `found non-MONDAY: ${JSON.stringify(rMon.body?.timetable?.find(t => t.day_of_week !== "MONDAY"))}`);

            // Invalid status → 400
            const bad = await get("/api/timetable?status=CANCELLED");
            assert("Test 29: GET /api/timetable?status=CANCELLED → 400 (not a valid timetable status)",
                bad.status === 400 && bad.body?.success === false,
                `status=${bad.status}`);

            // Invalid day_of_week → 400
            const badDay = await get("/api/timetable?day_of_week=FUNDAY");
            assert("Test 30: GET /api/timetable?day_of_week=FUNDAY → 400",
                badDay.status === 400 && badDay.body?.success === false,
                `status=${badDay.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 5: GET /api/fees — status filter (PENDING/PARTIAL/PAID)
        // ------------------------------------------------------------------
        console.log("\n-- Section 5: GET /api/fees filters --");

        {
            const base = await get("/api/fees");
            assert("Test 31: GET /api/fees (no filter) → 200 with fees array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.fees),
                `status=${base.status}`);

            // status=PENDING
            const rPend = await get("/api/fees?status=PENDING");
            assert("Test 32: GET /api/fees?status=PENDING → 200",
                rPend.status === 200 && rPend.body?.success === true,
                `status=${rPend.status}`);
            assert("Test 33: All returned fees have status=PENDING",
                Array.isArray(rPend.body?.fees) &&
                rPend.body.fees.every(f => f.status === "PENDING"),
                `found non-PENDING: ${JSON.stringify(rPend.body?.fees?.find(f => f.status !== "PENDING"))}`);
            assert("Test 34: PENDING filtered count <= unfiltered count",
                (rPend.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rPend.body?.count} base=${base.body?.count}`);

            // status=PAID
            const rPaid = await get("/api/fees?status=PAID");
            assert("Test 35: GET /api/fees?status=PAID → 200, all PAID",
                rPaid.status === 200 &&
                rPaid.body?.success === true &&
                Array.isArray(rPaid.body?.fees) &&
                rPaid.body.fees.every(f => f.status === "PAID"),
                `status=${rPaid.status}`);

            // Invalid status → 400
            const bad = await get("/api/fees?status=OVERDUE");
            assert("Test 36: GET /api/fees?status=OVERDUE → 400 (not a valid fee status)",
                bad.status === 400 && bad.body?.success === false,
                `status=${bad.status}`);

            // Invalid student_id → 400
            const badStu = await get("/api/fees?student_id=abc");
            assert("Test 37: GET /api/fees?student_id=abc → 400",
                badStu.status === 400 && badStu.body?.success === false,
                `status=${badStu.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 6: GET /api/notifications — status and target_role filters
        // ------------------------------------------------------------------
        console.log("\n-- Section 6: GET /api/notifications filters --");

        {
            const base = await get("/api/notifications");
            assert("Test 38: GET /api/notifications (no filter) → 200 with notifications array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.notifications),
                `status=${base.status}`);

            // status=ACTIVE
            const rActive = await get("/api/notifications?status=ACTIVE");
            assert("Test 39: GET /api/notifications?status=ACTIVE → 200",
                rActive.status === 200 && rActive.body?.success === true,
                `status=${rActive.status}`);
            assert("Test 40: All returned notifications have status=ACTIVE",
                Array.isArray(rActive.body?.notifications) &&
                rActive.body.notifications.every(n => n.status === "ACTIVE"),
                `found non-ACTIVE: ${JSON.stringify(rActive.body?.notifications?.find(n => n.status !== "ACTIVE"))}`);
            assert("Test 41: ACTIVE filtered count <= unfiltered count",
                (rActive.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rActive.body?.count} base=${base.body?.count}`);

            // target_role=STUDENT
            const rStu = await get("/api/notifications?target_role=STUDENT");
            assert("Test 42: GET /api/notifications?target_role=STUDENT → 200",
                rStu.status === 200 && rStu.body?.success === true,
                `status=${rStu.status}`);
            assert("Test 43: All returned notifications have target_role=STUDENT",
                Array.isArray(rStu.body?.notifications) &&
                rStu.body.notifications.every(n => n.target_role === "STUDENT"),
                `found non-STUDENT target_role: ${JSON.stringify(rStu.body?.notifications?.find(n => n.target_role !== "STUDENT"))}`);

            // Invalid status → 400
            const bad = await get("/api/notifications?status=PENDING");
            assert("Test 44: GET /api/notifications?status=PENDING → 400 (not a valid notification status)",
                bad.status === 400 && bad.body?.success === false,
                `status=${bad.status}`);

            // Invalid target_role → 400
            const badRole = await get("/api/notifications?target_role=SUPERUSER");
            assert("Test 45: GET /api/notifications?target_role=SUPERUSER → 400",
                badRole.status === 400 && badRole.body?.success === false,
                `status=${badRole.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 7: GET /api/results — grade filter (read-only on seed data)
        // ------------------------------------------------------------------
        console.log("\n-- Section 7: GET /api/results filters --");

        {
            const base = await get("/api/results");
            assert("Test 46: GET /api/results (no filter) → 200 with results array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.results),
                `status=${base.status}`);

            // Invalid grade filter (too long → > 5 chars) → 400
            const badGrade = await get("/api/results?grade=TOOLONG");
            assert("Test 47: GET /api/results?grade=TOOLONG (>5 chars) → 400",
                badGrade.status === 400 && badGrade.body?.success === false,
                `status=${badGrade.status} body=${JSON.stringify(badGrade.body)}`);

            // Valid grade filter (short string) → 200 (may return 0 records if no match)
            const rGrade = await get("/api/results?grade=A");
            assert("Test 48: GET /api/results?grade=A → 200",
                rGrade.status === 200 && rGrade.body?.success === true,
                `status=${rGrade.status}`);
            assert("Test 49: All returned results have grade=A when filter applied",
                Array.isArray(rGrade.body?.results) &&
                rGrade.body.results.every(r => r.grade === "A"),
                `found non-A grade: ${JSON.stringify(rGrade.body?.results?.find(r => r.grade !== "A"))}`);

            // Invalid exam_id filter (non-integer) → 400
            const badId = await get("/api/results?exam_id=notanumber");
            assert("Test 50: GET /api/results?exam_id=notanumber → 400",
                badId.status === 400 && badId.body?.success === false,
                `status=${badId.status}`);
        }

        // ------------------------------------------------------------------
        // SECTION 8: GET /api/audit-logs — entity_type, search, date filters
        // ------------------------------------------------------------------
        console.log("\n-- Section 8: GET /api/audit-logs filters --");

        {
            const base = await get("/api/audit-logs");
            assert("Test 51: GET /api/audit-logs (no filter) → 200 with audit_logs array",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.audit_logs),
                `status=${base.status}`);

            // entity_type filter — use a value likely in seed data
            const rType = await get("/api/audit-logs?entity_type=USER");
            assert("Test 52: GET /api/audit-logs?entity_type=USER → 200",
                rType.status === 200 && rType.body?.success === true,
                `status=${rType.status}`);
            assert("Test 53: All returned audit logs have entity_type=USER when filtered",
                Array.isArray(rType.body?.audit_logs) &&
                rType.body.audit_logs.every(l => l.entity_type === "USER"),
                `found wrong entity_type: ${JSON.stringify(rType.body?.audit_logs?.find(l => l.entity_type !== "USER"))}`);
            assert("Test 54: entity_type filtered count <= unfiltered count",
                (rType.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rType.body?.count} base=${base.body?.count}`);

            // search filter
            const rSearch = await get("/api/audit-logs?search=CREATE");
            assert("Test 55: GET /api/audit-logs?search=CREATE → 200",
                rSearch.status === 200 && rSearch.body?.success === true,
                `status=${rSearch.status}`);
            assert("Test 56: search filtered count <= unfiltered count",
                (rSearch.body?.count ?? 0) <= (base.body?.count ?? 0),
                `filtered=${rSearch.body?.count} base=${base.body?.count}`);

            // start_date filter (today)
            const today = new Date().toISOString().slice(0, 10);
            const rDate = await get(`/api/audit-logs?start_date=${today}`);
            assert("Test 57: GET /api/audit-logs?start_date=<today> → 200",
                rDate.status === 200 && rDate.body?.success === true,
                `status=${rDate.status}`);

            // SQL injection attempt safely handled
            const rInject = await get("/api/audit-logs?entity_type=' OR '1'='1");
            assert("Test 58: SQL injection in entity_type filter → 200 with 0 results (safely sanitized)",
                rInject.status === 200 &&
                rInject.body?.success === true &&
                rInject.body?.audit_logs?.length === 0,
                `status=${rInject.status} count=${rInject.body?.audit_logs?.length}`);
        }

        // ------------------------------------------------------------------
        // SECTION 9: GET /api/users — no-filter confirmation
        // ------------------------------------------------------------------
        console.log("\n-- Section 9: GET /api/users — no filter parameters supported --");

        {
            // Confirmed from source: listUsers calls getAllUsers() with no query params.
            // The controller does not read req.query at all.
            const base = await get("/api/users");
            assert("Test 59: GET /api/users → 200 with users array (no filters; all users returned)",
                base.status === 200 && base.body?.success === true && Array.isArray(base.body?.users),
                `status=${base.status}`);
            // Verify that passing an unknown query param does NOT cause an error (just ignored)
            const withIgnored = await get("/api/users?role=ADMIN");
            assert("Test 60: GET /api/users?role=ADMIN → 200 (filter ignored; all users returned, not narrowed)",
                withIgnored.status === 200 && withIgnored.body?.success === true,
                `status=${withIgnored.status}`);
            // Since the filter is silently ignored, the count should equal the unfiltered count
            assert("Test 61: Count with ignored ?role=ADMIN equals unfiltered count",
                withIgnored.body?.count === base.body?.count,
                `withParam=${withIgnored.body?.count} base=${base.body?.count}`);
        }

        // ------------------------------------------------------------------
        // SECTION 10: Schema & Seed Integrity
        // ------------------------------------------------------------------
        console.log("\n-- Section 10: Schema & Seed Integrity --");

        assert("Test 62: database/schema.sql is byte-for-byte unchanged",
            fs.readFileSync(schemaPath, "utf8") === initialSchema);
        assert("Test 63: database/seed.sql is byte-for-byte unchanged",
            fs.readFileSync(seedPath, "utf8") === initialSeed);

    } catch (err) {
        console.error("\n  [ERROR] Unexpected exception:", err.message);
        failedCount++;
    } finally {
        // ------------------------------------------------------------------
        // TEARDOWN
        // ------------------------------------------------------------------
        console.log("\n-- Teardown --");
        if (testCreatedUserIds.length > 0) {
            try {
                const placeholders = testCreatedUserIds.map(() => "?").join(",");
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                const [leftover] = await db.query(
                    `SELECT user_id FROM users WHERE user_id IN (${placeholders})`,
                    testCreatedUserIds
                );
                console.log(`  [INFO] Deleted ${testCreatedUserIds.length} test user(s).`);
                assert("Test 64: Teardown verified — all test users removed from DB",
                    leftover.length === 0,
                    `Found ${leftover.length} leftover row(s)`);
            } catch (e) {
                console.error("  [ERROR] Teardown error:", e.message);
                failedCount++;
            }
        } else {
            assert("Test 64: Teardown verified — no test records were created", true);
        }

        if (server) {
            await new Promise((resolve) => server.close(resolve));
            console.log("  [INFO] Ephemeral server closed.");
        }
        await db.end();

        console.log("\n==================================================");
        console.log(`PHASE 24 verifyApiFilters.js RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        process.exit(failedCount > 0 ? 1 : 0);
    }
})();
