/**
 * Academic Administration System
 * TASK-33-02 Verification: Multi-Process Distributed Rate Limiter Test
 *
 * SAFETY MANDATE:
 * Operates EXCLUSIVELY against `academic_administration_system_scratch`.
 * Strictly aborts if connected to any other database.
 */

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

process.env.NODE_ENV = "test";
process.env.DB_NAME = "academic_administration_system_scratch";

const { spawn } = require("child_process");
const db = require("../config/database");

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

const runWorker = (scriptCode) => {
    return new Promise((resolve, reject) => {
        const worker = spawn("node", ["-e", scriptCode], {
            cwd: path.resolve(__dirname, ".."),
            env: {
                ...process.env,
                NODE_ENV: "test",
                DB_NAME: "academic_administration_system_scratch"
            }
        });

        let stdout = "";
        let stderr = "";

        worker.stdout.on("data", (d) => { stdout += d.toString(); });
        worker.stderr.on("data", (d) => { stderr += d.toString(); });

        worker.on("close", (code) => {
            if (code !== 0) {
                reject(new Error(`Worker exited with code ${code}: ${stderr || stdout}`));
            } else {
                try {
                    const lines = stdout.trim().split(/\r?\n/);
                    const lastLine = lines.find((l) => l.trim().startsWith("{")) || lines[lines.length - 1];
                    resolve(JSON.parse(lastLine.trim()));
                } catch {
                    resolve(stdout.trim());
                }
            }
        });

        worker.on("error", reject);
    });
};

const runTest = async () => {
    console.log("============================================================");
    console.log("Distributed Rate Limiter Multi-Process Verification");
    console.log("============================================================");

    // Two-Tier Database Safety Guard
    const [dbResult] = await db.query("SELECT DATABASE() AS current_db");
    const currentDb = dbResult[0]?.current_db;
    console.log("Connected database:", currentDb);

    if (currentDb !== "academic_administration_system_scratch") {
        console.error("FATAL ABORT: Connected database is NOT academic_administration_system_scratch!");
        process.exit(1);
    }
    assert("Safety Guard: Connected strictly to scratch database", true);

    const testKey = `rl:test:multiprocess:${Date.now()}`;
    await db.query("DELETE FROM rate_limits WHERE rate_key = ?", [testKey]);

    try {
        // Child Worker script template
        const makeWorkerScript = (workerId, incrementCount) => `
            const path = require("path");
            require("dotenv").config({ path: path.resolve(__dirname, ".env") });
            process.env.DB_NAME = "academic_administration_system_scratch";

            const { MySQLRateLimitStore } = require("./middleware/mysqlRateLimitStore");
            const db = require("./config/database");

            (async () => {
                const store = new MySQLRateLimitStore({ db });
                store.init({ windowMs: 60000 });

                const hits = [];
                for (let i = 0; i < ${incrementCount}; i++) {
                    const result = await store.increment("${testKey}");
                    hits.push(result.totalHits);
                }

                console.log(JSON.stringify({ workerId: "${workerId}", hits }));
                process.exit(0);
            })().catch(err => {
                console.error(err);
                process.exit(1);
            });
        `;

        // Launch two independent OS processes running concurrently
        console.log("Spawning Worker Process 1 and Worker Process 2 concurrently...");
        const [worker1Res, worker2Res] = await Promise.all([
            runWorker(makeWorkerScript("Worker-1", 5)),
            runWorker(makeWorkerScript("Worker-2", 5))
        ]);

        console.log("Worker 1 returned:", worker1Res);
        console.log("Worker 2 returned:", worker2Res);

        // Fetch final state directly from MySQL database
        const [rows] = await db.query("SELECT total_hits FROM rate_limits WHERE rate_key = ?", [testKey]);
        const finalHits = Number(rows[0]?.total_hits);
        console.log("Final total_hits in MySQL rate_limits table:", finalHits);

        assert("1. Both independent worker processes completed successfully",
            worker1Res.hits && worker2Res.hits && worker1Res.hits.length === 5 && worker2Res.hits.length === 5);

        assert("2. Total increments across both independent processes equal strictly 10 (atomic concurrency)",
            finalHits === 10);

        // Verify all 10 hit counts are unique and contiguous 1..10
        const allHits = [...worker1Res.hits, ...worker2Res.hits].sort((a, b) => a - b);
        const isSequential = allHits.every((val, idx) => val === idx + 1);
        assert("3. Every increment was atomic without lost updates (1 through 10 strictly covered)", isSequential);

        // Test cross-process reset
        const resetScript = `
            const path = require("path");
            require("dotenv").config({ path: path.resolve(__dirname, ".env") });
            process.env.DB_NAME = "academic_administration_system_scratch";

            const { MySQLRateLimitStore } = require("./middleware/mysqlRateLimitStore");
            const db = require("./config/database");

            (async () => {
                const store = new MySQLRateLimitStore({ db });
                await store.resetKey("${testKey}");
                console.log(JSON.stringify({ reset: true }));
                process.exit(0);
            })().catch(err => {
                console.error(err);
                process.exit(1);
            });
        `;
        const resetRes = await runWorker(resetScript);
        assert("4. Worker Process 3 executed resetKey successfully", resetRes.reset === true);

        const [rowsAfterReset] = await db.query("SELECT total_hits FROM rate_limits WHERE rate_key = ?", [testKey]);
        assert("5. Key was completely deleted from shared MySQL table across all processes", rowsAfterReset.length === 0);

    } finally {
        await db.query("DELETE FROM rate_limits WHERE rate_key = ?", [testKey]);
    }

    console.log("\n============================================================");
    console.log(`TEST RESULTS: ${passedTests.length} PASSED, ${failedTests.length} FAILED`);
    console.log("============================================================");

    if (failedTests.length > 0) {
        process.exit(1);
    } else {
        console.log("ALL MULTI-PROCESS RATE LIMITER TESTS PASSED SUCCESSFULLY!");
        process.exit(0);
    }
};

runTest().catch((err) => {
    console.error("FATAL SUITE ERROR:", err);
    process.exit(1);
});
