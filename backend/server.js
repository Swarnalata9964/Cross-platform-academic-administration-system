if (process.env.SKIP_DOTENV !== "1") { require("dotenv").config(); }

// UAT safety guard and configuration validation
if (process.env.SKIP_DOTENV === "1") {
    if (process.env.DB_NAME !== "academic_administration_system_uat") {
        console.error(
            "[ABORT] SKIP_DOTENV=1 is set but DB_NAME is not " +
            "'academic_administration_system_uat'. Refusing to proceed to " +
            "prevent accidental development database access."
        );
        process.exit(1);
    }

    const requiredEnv = ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME", "JWT_SECRET"];
    const missingEnv = requiredEnv.filter((key) => !process.env[key] || process.env[key].trim() === "");

    if (missingEnv.length > 0) {
        console.error(
            `[ABORT] Missing required environment variable(s) for UAT mode: ${missingEnv.join(", ")}`
        );
        process.exit(1);
    }
}

// Universal JWT_SECRET validation (enforced across all startup modes)
const validateJwtSecret = () => {
    const secret = process.env.JWT_SECRET;
    if (!secret || typeof secret !== "string" || secret.trim() === "") {
        console.error(
            "[ABORT] JWT_SECRET environment variable is missing or empty. " +
            "A secure secret of at least 32 characters is required to start the server."
        );
        process.exit(1);
    }

    const trimmed = secret.trim();
    if (trimmed.length < 32) {
        console.error(
            `[ABORT] JWT_SECRET is insufficiently secure (${trimmed.length} characters). ` +
            "A minimum of 32 characters is required for secure operation. Server refused to start."
        );
        process.exit(1);
    }

    const lower = trimmed.toLowerCase();
    const rejectedPlaceholders = [
        "replace_with",
        "placeholder",
        "your_jwt_secret",
        "default_jwt_secret",
        "secret",
        "password",
        "changeme",
        "12345678"
    ];

    if (rejectedPlaceholders.some((ph) => lower.includes(ph))) {
        console.error(
            "[ABORT] JWT_SECRET contains an insecure placeholder or common pattern. " +
            "Please configure a strong, random production secret. Server refused to start."
        );
        process.exit(1);
    }
};

validateJwtSecret();

// Production CORS configuration validation
const validateCorsConfig = () => {
    if (process.env.NODE_ENV === "production") {
        const raw = process.env.ALLOWED_ORIGINS;
        if (!raw || typeof raw !== "string" || raw.trim() === "") {
            console.error(
                "[ABORT] ALLOWED_ORIGINS environment variable is missing or empty in production mode. " +
                "Explicit allowed CORS origins must be configured for production. Server refused to start."
            );
            process.exit(1);
        }

        const parsed = raw.split(",").map((o) => o.trim()).filter(Boolean);
        if (parsed.length === 0) {
            console.error(
                "[ABORT] ALLOWED_ORIGINS does not contain any valid origins in production mode. " +
                "At least one valid origin must be provided. Server refused to start."
            );
            process.exit(1);
        }
    }
};

validateCorsConfig();

const app = require("./app");

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running at http://localhost:${PORT}`);
    if (process.env.DB_NAME) {
        console.log(`Configured database: ${process.env.DB_NAME}`);
    }
});

server.on("close", () => {
    if (process.env.NODE_ENV !== "production") {
        console.log("[INFO] HTTP server connection closed");
    }
});

const gracefulShutdown = (signal) => {
    console.log(`[INFO] Received ${signal}. Closing HTTP server cleanly...`);
    server.close(() => {
        console.log("[INFO] HTTP server closed. Exiting process.");
        process.exit(0);
    });
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));