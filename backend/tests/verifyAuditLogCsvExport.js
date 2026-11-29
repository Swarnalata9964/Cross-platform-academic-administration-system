/**
 * Academic Administration System
 * TASK-33-05: Audit Log CSV Export Comprehensive Integration Test Suite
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
const bcrypt = require("bcrypt");
const app = require("../app");
const db = require("../config/database");
const { generateToken } = require("../utils/token");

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
                resolve({ status: res.statusCode, headers: res.headers, body: parsed, rawText: data });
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
    console.log("TASK-33-05: Audit Log CSV Export Integration Tests");
    console.log("============================================================");

    // 1. Two-Tier Database Safety Guard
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
        // Clean test users & test logs
        const [existingTestUsers] = await db.query("SELECT user_id FROM users WHERE email LIKE 'test_csvexport_%'");
        const existingIds = existingTestUsers.map((r) => r.user_id);
        if (existingIds.length > 0) {
            const idList = existingIds.join(",");
            await db.query(`DELETE FROM notifications WHERE recipient_user_id IN (${idList}) OR created_by IN (${idList})`);
            await db.query(`DELETE FROM audit_logs WHERE user_id IN (${idList})`);
            await db.query(`DELETE FROM password_reset_tokens WHERE user_id IN (${idList})`);
            await db.query(`DELETE FROM users WHERE user_id IN (${idList})`);
        }

        // Seed users with various roles
        const dummyHash = await bcrypt.hash("SafePassphrase2026!", 10);

        // 1. ADMIN user
        const adminEmail = `test_csvexport_admin_${Date.now()}@academic.edu`;
        const [adminRes] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'ADMIN', 'ACTIVE', NOW())",
            [adminEmail, dummyHash]
        );
        const adminId = adminRes.insertId;
        const adminToken = generateToken({ user_id: adminId, role: "ADMIN", token_version: 0 });

        // 2. FACULTY user
        const facultyEmail = `test_csvexport_faculty_${Date.now()}@academic.edu`;
        const [facRes] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'FACULTY', 'ACTIVE', NOW())",
            [facultyEmail, dummyHash]
        );
        const facultyId = facRes.insertId;
        const facultyToken = generateToken({ user_id: facultyId, role: "FACULTY", token_version: 0 });

        // 3. STUDENT user
        const studentEmail = `test_csvexport_student_${Date.now()}@academic.edu`;
        const [stuRes] = await db.query(
            "INSERT INTO users (email, password_hash, password_hash_version, token_version, role, status, created_at) VALUES (?, ?, 2, 0, 'STUDENT', 'ACTIVE', NOW())",
            [studentEmail, dummyHash]
        );
        const studentId = stuRes.insertId;
        const studentToken = generateToken({ user_id: studentId, role: "STUDENT", token_version: 0 });

        // Seed diverse audit logs for testing (including formula injection characters, commas, quotes)
        await db.query(
            `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, created_at) VALUES
             (?, 'USER_LOGIN', 'USER', ?, '{"ip":"127.0.0.1"}', NOW()),
             (?, 'UPDATE', 'COURSE', 101, '{"name":"Algebra, Linear", "notes":"Updated \\"course\\" title"}', NOW()),
             (?, 'FORMULA_TEST_1', 'TEST', 1, '=1+2', NOW()),
             (?, 'FORMULA_TEST_2', 'TEST', 2, '+cmd|"/c calc"!A0', NOW()),
             (?, 'FORMULA_TEST_3', 'TEST', 3, '-5+10', NOW()),
             (?, 'FORMULA_TEST_4', 'TEST', 4, '@SUM(1,2)', NOW()),
             (?, 'FORMULA_TEST_5', 'TEST', 5, '   =HYPERLINK("http://evil.com")', NOW())`,
            [adminId, adminId, adminId, adminId, adminId, adminId, adminId, adminId]
        );

        // -------------------------------------------------------------
        // TEST 1: Authentication & Authorization Controls
        // -------------------------------------------------------------
        console.log("\n--- TEST 1: Authentication & Authorization Controls ---");
        // 1.1 Unauthenticated request is rejected (401)
        const unauthRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv"
        });
        assert("1.1 Unauthenticated request rejected with HTTP 401", unauthRes.status === 401);

        // 1.2 Student request is rejected (403)
        const studentRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv",
            headers: { Authorization: `Bearer ${studentToken}` }
        });
        assert("1.2 Student request rejected with HTTP 403 Forbidden", studentRes.status === 403);

        // 1.3 Faculty request is rejected (403)
        const facultyRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv",
            headers: { Authorization: `Bearer ${facultyToken}` }
        });
        assert("1.3 Faculty request rejected with HTTP 403 Forbidden", facultyRes.status === 403);

        // 1.4 Admin request succeeds (200)
        const adminResExport = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert("1.4 Administrator export succeeds with HTTP 200", adminResExport.status === 200);

        // -------------------------------------------------------------
        // TEST 2: Headers and Content-Type Verification
        // -------------------------------------------------------------
        console.log("\n--- TEST 2: Headers & Content-Type Verification ---");
        const contentType = adminResExport.headers["content-type"] || "";
        assert("2.1 Content-Type is text/csv; charset=utf-8",
            contentType.toLowerCase().includes("text/csv") && contentType.toLowerCase().includes("utf-8"));

        const contentDisp = adminResExport.headers["content-disposition"] || "";
        assert("2.2 Content-Disposition specifies attachment with timestamped filename",
            contentDisp.includes("attachment") && /audit-logs-\d{4}-\d{2}-\d{2}-\d{6}\.csv/.test(contentDisp));

        const cacheControl = adminResExport.headers["cache-control"] || "";
        assert("2.3 Cache-Control disables client/proxy caching",
            cacheControl.includes("no-cache") || cacheControl.includes("no-store"));

        // -------------------------------------------------------------
        // TEST 3: CSV Content, Columns & Quoting (RFC 4180)
        // -------------------------------------------------------------
        console.log("\n--- TEST 3: CSV Content & RFC 4180 Escaping ---");
        const rawCsv = adminResExport.rawText;
        const csvLines = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0);

        // Header check
        const expectedHeaders = "log_id,user_id,actor_email,actor_role,action,entity_type,entity_id,details,created_at";
        assert("3.1 CSV header row exactly matches approved schema", csvLines[0] === expectedHeaders);

        // Commas and quotes escaping check
        const algebraRow = csvLines.find((l) => l.includes("Algebra"));
        assert("3.2 Field with embedded comma is enclosed in double quotes",
            algebraRow && algebraRow.includes('"Algebra, Linear"'));
        assert("3.3 Field with embedded quotes escapes them with double quotes (\"\")",
            algebraRow && (algebraRow.includes('""course""') || algebraRow.includes('""course title""')));

        // -------------------------------------------------------------
        // TEST 4: CSV Formula Injection Defense
        // -------------------------------------------------------------
        console.log("\n--- TEST 4: CSV Formula Injection Defense ---");
        // Values starting with =, +, -, @ or whitespace then = must be prefixed with single-quote (')
        const formula1Row = csvLines.find((l) => l.includes("FORMULA_TEST_1"));
        assert("4.1 Value starting with '=' is prefixed with single-quote ('=1+2)",
            formula1Row && formula1Row.includes("'=1+2"));

        const formula2Row = csvLines.find((l) => l.includes("FORMULA_TEST_2"));
        assert("4.2 Value starting with '+' is prefixed with single-quote ('+cmd)",
            formula2Row && formula2Row.includes("'+cmd"));

        const formula3Row = csvLines.find((l) => l.includes("FORMULA_TEST_3"));
        assert("4.3 Value starting with '-' is prefixed with single-quote ('-5+10)",
            formula3Row && formula3Row.includes("'-5+10"));

        const formula4Row = csvLines.find((l) => l.includes("FORMULA_TEST_4"));
        assert("4.4 Value starting with '@' is prefixed with single-quote ('@SUM)",
            formula4Row && formula4Row.includes("'@SUM"));

        const formula5Row = csvLines.find((l) => l.includes("FORMULA_TEST_5"));
        assert("4.5 Value with leading whitespace before '=' is neutralized",
            formula5Row && formula5Row.includes("'   =HYPERLINK"));

        // -------------------------------------------------------------
        // TEST 5: Server-Side Filtering
        // -------------------------------------------------------------
        console.log("\n--- TEST 5: Server-Side Filtering ---");
        // Filter by action=FORMULA_TEST_1
        const filterActionRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv?action=FORMULA_TEST_1",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const filterActionLines = filterActionRes.rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
        // Header + exactly 1 match
        assert("5.1 Filtering by action returns only matching records",
            filterActionLines.length === 2 && filterActionLines[1].includes("FORMULA_TEST_1"));

        // Filter by user_id
        const filterUserRes = await makeRequest({
            method: "GET",
            path: `/api/audit-logs/export-csv?user_id=${adminId}`,
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const filterUserLines = filterUserRes.rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
        assert("5.2 Filtering by user_id returns records for that user",
            filterUserLines.length >= 8); // At least the 7 seeded logs + export event

        // Filter by search
        const filterSearchRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv?search=Algebra",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const filterSearchLines = filterSearchRes.rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
        assert("5.3 Search filter matches text within details",
            filterSearchLines.length === 2 && filterSearchLines[1].includes("Algebra"));

        // -------------------------------------------------------------
        // TEST 6: Empty Results Handling
        // -------------------------------------------------------------
        console.log("\n--- TEST 6: Empty Result Handling ---");
        const emptyRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv?action=NON_EXISTENT_ACTION_9999",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const emptyLines = emptyRes.rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
        assert("6.1 Empty result returns HTTP 200 with header row",
            emptyRes.status === 200 && emptyLines.length === 1 && emptyLines[0] === expectedHeaders);

        // -------------------------------------------------------------
        // TEST 7: Invalid Filter Input Validation
        // -------------------------------------------------------------
        console.log("\n--- TEST 7: Invalid Filter Rejection ---");
        const badUserRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv?user_id=invalid_not_number",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert("7.1 Non-integer user_id filter rejected with HTTP 400", badUserRes.status === 400);

        const badDateRes = await makeRequest({
            method: "GET",
            path: "/api/audit-logs/export-csv?start_date=not-a-date",
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        assert("7.2 Malformed start_date filter rejected with HTTP 400", badDateRes.status === 400);

        // -------------------------------------------------------------
        // TEST 8: Sensitive Data Exclusion
        // -------------------------------------------------------------
        console.log("\n--- TEST 8: Sensitive Data Exclusion ---");
        assert("8.1 No password_hash column or data in exported CSV",
            !rawCsv.includes("password_hash") && !rawCsv.includes("$2b$10$") && !rawCsv.includes("$2a$10$"));
        assert("8.2 No JWT secrets or tokens in exported CSV",
            !rawCsv.includes("test_jwt_secret") && !rawCsv.includes("ams_token"));

        // -------------------------------------------------------------
        // TEST 9: Audit of Export Event
        // -------------------------------------------------------------
        console.log("\n--- TEST 9: Audit Event Creation for Export ---");
        const [exportLogs] = await db.query(
            "SELECT * FROM audit_logs WHERE action = 'AUDIT_LOG_EXPORT_CSV' AND user_id = ? ORDER BY log_id DESC LIMIT 1",
            [adminId]
        );
        assert("9.1 AUDIT_LOG_EXPORT_CSV audit record created", exportLogs.length === 1);
        assert("9.2 Export audit record contains row_count metadata",
            exportLogs[0]?.details && String(exportLogs[0]?.details).includes("row_count"));

    } finally {
        // Cleanup test records
        try {
            const [cleanupUsers] = await db.query("SELECT user_id FROM users WHERE email LIKE 'test_csvexport_%'");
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
        console.log("ALL TASK-33-05 AUDIT LOG CSV EXPORT TESTS PASSED SUCCESSFULLY!");
        process.exit(0);
    }
};

runAllTests().catch((err) => {
    console.error("FATAL SUITE ERROR:", err);
    process.exit(1);
});

