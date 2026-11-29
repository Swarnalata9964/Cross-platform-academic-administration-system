/**
 * QA Login Investigation Script — READ-ONLY
 * Database: academic_administration_system_qa (forced via DB_NAME env)
 * Safety: does NOT print passwords, hashes, or tokens.
 * Does NOT modify any record.
 */
if (process.env.SKIP_DOTENV !== "1") { require("dotenv").config(); }
const db = require("./config/database");
const bcrypt = require("bcrypt");
const http = require("http");
const path = require("path");
const fs = require("fs");

// Load qa_accounts.json (credentials stay in memory, never printed)
const qaPath = path.join(__dirname, "../scratch/qa_accounts.json");
const qaAccounts = JSON.parse(fs.readFileSync(qaPath, "utf8"));

// Accounts to investigate (the three reported as failing)
const TARGETS = [
    "admin.qa@example.test",
    "faculty.alan@example.test",
    "student.alice@example.test"
];

function maskHash(hash) {
    if (!hash) return "[MISSING]";
    if (typeof hash !== "string") return "[INVALID TYPE]";
    if (!hash.startsWith("$2b$") && !hash.startsWith("$2a$")) return "[UNRECOGNIZED FORMAT: " + hash.substring(0, 4) + "...]";
    return hash.substring(0, 7) + "..." + hash.slice(-4) + " [bcrypt, rounds=" + hash.split("$")[2] + "]";
}

async function loginRequest(email, password) {
    return new Promise((resolve) => {
        const body = JSON.stringify({ email, password });
        const req = http.request({
            hostname: "127.0.0.1",
            port: 5000,
            path: "/api/auth/login",
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body)
            }
        }, (res) => {
            let data = "";
            res.on("data", chunk => { data += chunk; });
            res.on("end", () => {
                try {
                    const parsed = JSON.parse(data);
                    // Redact token from response before returning
                    const safe = { ...parsed };
                    if (safe.token) safe.token = "[REDACTED]";
                    resolve({ statusCode: res.statusCode, body: safe });
                } catch {
                    resolve({ statusCode: res.statusCode, body: data.substring(0, 200) });
                }
            });
        });
        req.on("error", e => resolve({ statusCode: null, error: e.message }));
        req.write(body);
        req.end();
    });
}

async function run() {
    try {
        // 1. Confirm database in use
        const [dbRows] = await db.query("SELECT DATABASE() AS current_db");
        const currentDb = dbRows[0]?.current_db;
        console.log("=== DATABASE CONFIRMATION ===");
        console.log("Connected database:", currentDb);
        if (currentDb !== "academic_administration_system_qa") {
            console.error("SAFETY ABORT: Not connected to QA database! Actual DB:", currentDb);
            process.exit(1);
        }

        // 2. Check if users table has password_hash_version column
        const [cols] = await db.query("SHOW COLUMNS FROM users");
        const colNames = cols.map(c => c.Field);
        console.log("\n=== USERS TABLE COLUMNS ===");
        console.log(colNames.join(", "));
        const hasHashVersion = colNames.includes("password_hash_version");
        console.log("Has password_hash_version column:", hasHashVersion);

        // 3. Query all three accounts
        console.log("\n=== ACCOUNT STATUS IN QA DATABASE ===");
        const emails = TARGETS.map(e => `'${e}'`).join(", ");
        const [users] = await db.query(
            `SELECT user_id, email, role, status, token_version,
                    ${hasHashVersion ? "password_hash_version," : "NULL AS password_hash_version,"}
                    CASE WHEN password_hash IS NULL THEN 'MISSING'
                         WHEN password_hash = '' THEN 'EMPTY'
                         WHEN password_hash LIKE '$2b$%' THEN 'bcrypt-v2b'
                         WHEN password_hash LIKE '$2a$%' THEN 'bcrypt-v2a'
                         ELSE 'UNKNOWN_FORMAT' END AS hash_format,
                    LEFT(password_hash, 7) AS hash_prefix
             FROM users
             WHERE email IN (${emails})`
        );

        for (const target of TARGETS) {
            const u = users.find(r => r.email === target);
            if (!u) {
                console.log(`\n[${target}]`);
                console.log("  EXISTS: NO — account not found in users table");
            } else {
                console.log(`\n[${target}]`);
                console.log("  EXISTS:               YES");
                console.log("  user_id:              " + u.user_id);
                console.log("  role:                 " + u.role);
                console.log("  status:               " + u.status);
                console.log("  token_version:        " + u.token_version);
                console.log("  password_hash_version:" + (u.password_hash_version ?? "COLUMN_MISSING"));
                console.log("  hash_format:          " + u.hash_format);
                console.log("  hash_prefix:          " + u.hash_prefix + "... [not full hash]");
            }
        }

        // 4. Compare expected hash from qa_accounts.json vs DB
        console.log("\n=== HASH COMPARISON (qa_accounts.json vs DB) ===");
        const [dbHashes] = await db.query(
            `SELECT user_id, email, password_hash, ${hasHashVersion ? "password_hash_version" : "NULL AS password_hash_version"}
             FROM users WHERE email IN (${emails})`
        );
        for (const target of TARGETS) {
            const dbUser = dbHashes.find(r => r.email === target);
            const qaEntry = qaAccounts.find(a => a.email === target);
            if (!dbUser || !qaEntry) continue;
            const hashesMatch = dbUser.password_hash === qaEntry.passwordHash;
            console.log(`\n[${target}]`);
            console.log("  DB hash format:        " + maskHash(dbUser.password_hash));
            console.log("  QA file hash format:   " + maskHash(qaEntry.passwordHash));
            console.log("  Hashes match:          " + hashesMatch);
            console.log("  DB hash_version:       " + (dbUser.password_hash_version ?? "COLUMN_MISSING"));
        }

        // 5. Direct bcrypt comparison (plaintext from qa_accounts.json vs DB hash)
        console.log("\n=== BCRYPT VERIFICATION (plaintext from QA file vs DB hash) ===");
        for (const target of TARGETS) {
            const dbUser = dbHashes.find(r => r.email === target);
            const qaEntry = qaAccounts.find(a => a.email === target);
            if (!dbUser || !qaEntry || !dbUser.password_hash || !qaEntry.plainPassword) {
                console.log(`[${target}] SKIP — missing data`);
                continue;
            }
            const isMatch = await bcrypt.compare(qaEntry.plainPassword, dbUser.password_hash);
            console.log(`[${target}] bcrypt.compare(plainPassword, DB hash): ${isMatch ? "MATCH ✓" : "MISMATCH ✗"}`);
        }

        // 6. Live login request tests
        console.log("\n=== LIVE LOGIN REQUEST TESTS (via http://127.0.0.1:5000) ===");
        for (const target of TARGETS) {
            const qaEntry = qaAccounts.find(a => a.email === target);
            if (!qaEntry || !qaEntry.plainPassword) {
                console.log(`[${target}] SKIP — no plainPassword in qa_accounts.json`);
                continue;
            }
            const result = await loginRequest(target, qaEntry.plainPassword);
            console.log(`\n[${target}]`);
            console.log("  HTTP status:  " + (result.statusCode ?? "ERROR: " + result.error));
            console.log("  success:      " + result.body?.success);
            console.log("  message:      " + result.body?.message);
            if (result.body?.user) {
                const u = result.body.user;
                console.log("  user.role:    " + u.role);
                console.log("  user.status:  " + u.status);
            }
        }

    } catch (e) {
        console.error("Fatal error:", e.message);
    } finally {
        process.exit(0);
    }
}

run();
