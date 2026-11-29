"use strict";
// Hit the live running backend (npm run dev on port 5000) and verify audit logs endpoint
const http = require("http");
const app = require("../app"); // importing app triggers dotenvx env loading
const db = require("../config/database");
const { generateToken } = require("../utils/token");

(async () => {
    try {
        const [admins] = await db.query(
            "SELECT user_id, email FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' LIMIT 1"
        );
        if (!admins.length) { console.error("No active admin"); process.exit(1); }
        const admin = admins[0];
        console.log("Admin:", admin.email, "| user_id:", admin.user_id);

        const token = generateToken({ user_id: admin.user_id, role: "ADMIN" });
        await db.end();

        const result = await new Promise((resolve, reject) => {
            const r = http.request(
                {
                    hostname: "localhost",
                    port: 5000,
                    path: "/api/audit-logs",
                    method: "GET",
                    headers: { Authorization: "Bearer " + token }
                },
                (res) => {
                    let d = "";
                    res.on("data", (c) => (d += c));
                    res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(d) }));
                }
            );
            r.on("error", reject);
            r.end();
        });

        console.log("Live GET /api/audit-logs -> HTTP", result.status);
        console.log("count:", result.body.count);
        console.log("First record:", JSON.stringify(result.body.audit_logs?.[0], null, 2));

        if (result.status === 200 && result.body.count > 0) {
            console.log("\n✅ LIVE SERVER returns", result.body.count, "audit log record(s).");
            console.log("✅ Open http://localhost:5500/admin/audit-logs.html to see them in the UI.");
        } else {
            console.error("❌ Unexpected result. Status:", result.status, "count:", result.body.count);
            process.exit(1);
        }
    } catch (err) {
        console.error("Error:", err.message);
        try { await db.end(); } catch (_) {}
        process.exit(1);
    }
})();
