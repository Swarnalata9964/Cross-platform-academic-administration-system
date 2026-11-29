if (process.env.SKIP_DOTENV !== "1") { require("dotenv").config(); }
const readline = require("readline");
const { Writable } = require("stream");
const bcrypt = require("bcrypt");
const db = require("../config/database");

/**
 * Prompt user for visible input via terminal
 * @param {string} query
 * @returns {Promise<string>}
 */
const promptInput = (query) => {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    return new Promise((resolve) => {
        rl.question(query, (answer) => {
            rl.close();
            resolve(answer.trim());
        });
    });
};

/**
 * Prompt user for hidden/masked password input via terminal
 * @param {string} query
 * @returns {Promise<string>}
 */
const promptPassword = (query) => {
    return new Promise((resolve) => {
        let isMuted = false;
        const mutableStdout = new Writable({
            write: function(chunk, encoding, callback) {
                if (!isMuted) {
                    process.stdout.write(chunk, encoding);
                }
                callback();
            }
        });

        const rl = readline.createInterface({
            input: process.stdin,
            output: mutableStdout,
            terminal: true
        });

        process.stdout.write(query);
        isMuted = true;

        rl.question("", (answer) => {
            rl.close();
            process.stdout.write("\n");
            resolve(answer.trim());
        });
    });
};

/**
 * Setup local admin user securely.
 * Credentials can be supplied via:
 * 1. Environment variables: ADMIN_EMAIL, ADMIN_PASSWORD
 * 2. Interactive hidden terminal input
 *
 * Plaintext passwords are NEVER accepted via command-line arguments.
 */
const setupAdmin = async () => {
    try {
        // UAT safety guard: when bypassing dotenv, enforce UAT-only database targeting
        if (process.env.SKIP_DOTENV === "1") {
            if (process.env.DB_NAME !== "academic_administration_system_uat") {
                console.error(
                    "[ABORT] SKIP_DOTENV=1 is set but DB_NAME is not " +
                    "'academic_administration_system_uat'. Refusing to proceed to " +
                    "prevent accidental development database access."
                );
                process.exit(1);
            }
        }

        // Prevent passing passwords via command-line arguments
        if (process.argv.length > 2) {
            console.error("[SECURITY ERROR] Command-line arguments for credentials are not permitted.");
            console.error("Please provide credentials interactively or via environment variables:");
            console.error("  ADMIN_EMAIL and ADMIN_PASSWORD");
            console.error("Usage: node scripts/setupAdmin.js");
            process.exit(1);
        }

        let email = process.env.ADMIN_EMAIL;
        let password = process.env.ADMIN_PASSWORD;

        // If credentials are not provided via environment, prompt interactively
        if (!email && process.stdin.isTTY) {
            email = await promptInput("Enter Admin Email: ");
        }

        if (!password && process.stdin.isTTY) {
            password = await promptPassword("Enter Admin Password (hidden): ");
        }

        if (!email || !password) {
            console.error("[ERROR] Both admin email and password are required.");
            console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in your .env or run interactively in a terminal.");
            process.exit(1);
        }

        email = email.trim().toLowerCase();

        // Basic email format validation
        if (!email.includes("@") || !email.includes(".")) {
            console.error("[ERROR] Invalid email format.");
            process.exit(1);
        }

        if (password.length < 6) {
            console.error("[ERROR] Password must be at least 6 characters.");
            process.exit(1);
        }

        // Check if admin user already exists
        const [existing] = await db.query(
            "SELECT user_id, email, role, status FROM users WHERE email = ?",
            [email]
        );

        if (existing.length > 0) {
            const user = existing[0];
            console.log(`[INFO] User with email '${email}' already exists.`);
            console.log(`       User ID: ${user.user_id}, Role: ${user.role}, Status: ${user.status}`);
            console.log("[INFO] Skipping creation. No duplicate or overwrite performed.");
            await db.end();
            process.exit(0);
        }

        // Hash password securely with bcrypt (10 salt rounds)
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(password, saltRounds);

        // Insert new ADMIN user
        const [result] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [email, passwordHash]
        );

        console.log("[SUCCESS] Local Admin account created successfully.");
        console.log(`          User ID: ${result.insertId}`);
        console.log(`          Email: ${email}`);
        console.log("          Role: ADMIN");
        console.log("          Status: ACTIVE");

        await db.end();
        process.exit(0);
    } catch (error) {
        console.error("[ERROR] Failed to setup admin account:", error.message);
        try {
            await db.end();
        } catch (_) {}
        process.exit(1);
    }
};

setupAdmin();
