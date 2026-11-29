"use strict";

/**
 * Verify the audit log pipeline end-to-end.
 * Steps:
 *  1. Count existing audit_logs rows in UAT DB.
 *  2. Perform a real admin action (PATCH status) via the app.
 *  3. Confirm a new row appeared in audit_logs.
 *  4. Confirm GET /api/audit-logs returns it.
 *  5. Print result for frontend verification.
 */

const http = require("http");
const app = require("../app");
const db = require("../config/database");
const { generateToken } = require("../utils/token");

const server = http.createServer(app);

function apiReq(method, path, body, token) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const headers = { "Content-Type": "application/json" };
        if (token) headers["Authorization"] = "Bearer " + token;
        if (payload) headers["Content-Length"] = Buffer.byteLength(payload);
        const r = http.request(
            { hostname: "127.0.0.1", port: server.address().port, path, method, headers },
            (res) => {
                let d = "";
                res.on("data", (c) => (d += c));
                res.on("end", () => {
                    try { resolve({ status: res.statusCode, body: JSON.parse(d) }); }
                    catch { resolve({ status: res.statusCode, body: d }); }
                });
            }
        );
        r.on("error", reject);
        if (payload) r.write(payload);
        r.end();
    });
}

server.listen(0, "127.0.0.1", async () => {
    let passed = 0;
    let failed = 0;

    const pass = (msg) => { passed++; console.log("[PASS]", msg); };
    const fail = (msg) => { failed++; console.error("[FAIL]", msg); };

    try {
        // STEP 1 — Row count before
        const [[{ cnt: before }]] = await db.query("SELECT COUNT(*) AS cnt FROM audit_logs");
        pass("STEP 1 — audit_logs rows before action: " + before);

        const [admins] = await db.query(
            "SELECT user_id, email FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' LIMIT 1"
        );
        if (!admins.length) {
            fail("STEP 1 — No active ADMIN user found in DB");
            process.exit(1);
        }
        const admin = admins[0];
        pass("STEP 1 — Active admin found: " + admin.email + " (user_id=" + admin.user_id + ")");

        // STEP 2 — Perform a real administrative action
        const token = generateToken({ user_id: admin.user_id, role: "ADMIN" });
        pass("STEP 2 — Admin JWT generated");

        // Read current status so we apply the same value (no real data change, but a legitimate write)
        const userRes = await apiReq("GET", "/api/users/" + admin.user_id, null, token);
        if (userRes.status !== 200) {
            fail("STEP 2 — GET /api/users/:id failed: " + JSON.stringify(userRes.body));
            process.exit(1);
        }
        const currentStatus = userRes.body.user.status;

        const patchRes = await apiReq(
            "PATCH",
            "/api/users/" + admin.user_id + "/status",
            { status: currentStatus },
            token
        );
        if (patchRes.status === 200) {
            pass("STEP 2 — PATCH /api/users/" + admin.user_id + "/status (" + currentStatus + ") -> 200 OK");
        } else {
            fail("STEP 2 — PATCH failed HTTP " + patchRes.status + ": " + JSON.stringify(patchRes.body));
        }

        // STEP 3 — Verify DB row inserted
        await new Promise((r) => setTimeout(r, 300));
        const [[{ cnt: after }]] = await db.query("SELECT COUNT(*) AS cnt FROM audit_logs");
        const [latest] = await db.query(
            "SELECT log_id, user_id, action, entity_type, entity_id, details, created_at FROM audit_logs ORDER BY log_id DESC LIMIT 3"
        );

        if (after > before) {
            pass("STEP 3 — audit_logs grew from " + before + " -> " + after + " (inserted " + (after - before) + " row(s))");
        } else {
            fail("STEP 3 — No new row in audit_logs (still " + after + ")");
        }
        console.log("  Latest DB rows:", JSON.stringify(latest, null, 2));

        // STEP 4 — API returns the entry
        const auditRes = await apiReq("GET", "/api/audit-logs", null, token);
        if (auditRes.status === 200) {
            const count = auditRes.body.count;
            const firstEntry = (auditRes.body.audit_logs || [])[0];
            pass("STEP 4 — GET /api/audit-logs -> 200, count=" + count);
            console.log("  First entry from API:", JSON.stringify(firstEntry, null, 2));
        } else {
            fail("STEP 4 — GET /api/audit-logs failed: HTTP " + auditRes.status + " " + JSON.stringify(auditRes.body));
        }

        // STEP 5 — Summary for frontend
        console.log("\n=== STEP 5: Frontend check ===");
        console.log("Open: http://localhost:5500/admin/audit-logs.html");
        console.log("Expected: " + after + " record(s) shown. Most recent: entity_type=USER, action=STATUS_CHANGE.");

    } catch (err) {
        fail("Unexpected error: " + err.message);
        console.error(err);
    } finally {
        try { await db.end(); } catch (_) {}
        server.close();
        console.log("\n=== RESULTS:", passed, "passed,", failed, "failed ===");
        process.exit(failed > 0 ? 1 : 0);
    }
});
