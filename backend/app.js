if (process.env.SKIP_DOTENV !== "1") { require("dotenv").config(); }
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const db = require("./config/database");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const studentRoutes = require("./routes/studentRoutes");
const facultyRoutes = require("./routes/facultyRoutes");
const subjectRoutes = require("./routes/subjectRoutes");
const courseRoutes = require("./routes/courseRoutes");
const departmentRoutes = require("./routes/departmentRoutes");
const facultySubjectRoutes = require("./routes/facultySubjectRoutes");
const enrollmentRoutes = require("./routes/enrollmentRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const examinationRoutes = require("./routes/examinationRoutes");
const resultRoutes = require("./routes/resultRoutes");
const timetableRoutes = require("./routes/timetableRoutes");
const feeRoutes = require("./routes/feeRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const auditLogRoutes = require("./routes/auditLogRoutes");
const chatbotRoutes = require("./routes/chatbotRoutes");

const app = express();

// 1. HTTP Security Headers
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// 2. Explicit CORS Origin Allowlist Configuration
const APPROVED_CORS_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:5501",
    "http://127.0.0.1:5501"
];

const getAllowedOrigins = () => {
    if (process.env.ALLOWED_ORIGINS && process.env.ALLOWED_ORIGINS.trim() !== "") {
        return process.env.ALLOWED_ORIGINS
            .split(",")
            .map((origin) => origin.trim())
            .filter(Boolean);
    }
    // In production, never fall back to localhost development origins
    if (process.env.NODE_ENV === "production") {
        return [];
    }
    return APPROVED_CORS_ORIGINS;
};

const corsOptions = {
    origin: (origin, callback) => {
        // Requests without an Origin header (e.g. server-to-server, curl, local test scripts, Postman) are allowed
        if (!origin) {
            return callback(null, true);
        }

        const allowed = getAllowedOrigins();
        if (allowed.includes(origin)) {
            return callback(null, true);
        }

        return callback(new Error("CORS policy does not allow access from this origin."));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
};

app.use(cors(corsOptions));
app.use(express.json());

// Home route
app.get("/", (req, res) => {
    res.send("Academic Administration System Backend is Running!");
});

// Health check endpoint (for load balancers and uptime monitoring)
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        status: "UP",
        timestamp: new Date().toISOString()
    });
});

// Database test route
app.get("/api/test-db", async (req, res) => {
    try {
        const [rows] = await db.query("SELECT 1 AS result");

        res.json({
            success: true,
            message: "MySQL connection successful",
            data: rows
        });
    } catch (error) {
        console.error("Database connection error:", error.message);

        res.status(500).json({
            success: false,
            message: "Database connection failed"
        });
    }
});

// Authentication routes
app.use("/api/auth", authRoutes);

// User management routes (ADMIN only)
app.use("/api/users", userRoutes);

// Student management routes
app.use("/api/students", studentRoutes);

// Faculty management routes
app.use("/api/faculty", facultyRoutes);

// Subject management routes
app.use("/api/subjects", subjectRoutes);

// Course management routes
app.use("/api/courses", courseRoutes);

// Department management routes
app.use("/api/departments", departmentRoutes);

// Faculty subject assignment routes
app.use("/api/faculty-subjects", facultySubjectRoutes);

// Enrollment management routes
app.use("/api/enrollments", enrollmentRoutes);

// Attendance management routes
app.use("/api/attendance", attendanceRoutes);

// Examination management routes
app.use("/api/examinations", examinationRoutes);

// Results management routes
app.use("/api/results", resultRoutes);

// Timetable management routes
app.use("/api/timetable", timetableRoutes);

// Fees management routes
app.use("/api/fees", feeRoutes);

// Notifications management routes
app.use("/api/notifications", notificationRoutes);

// Audit logs management routes (ADMIN only)
app.use("/api/audit-logs", auditLogRoutes);

// AI Academic Assistant Chatbot routes (Authenticated)
app.use("/api/chatbot", chatbotRoutes);

// Global 404 handler for undefined routes
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Endpoint not found"
    });
});

// Global error handler
app.use((err, req, res, next) => {
    if (err.message && err.message.includes("CORS policy")) {
        return res.status(403).json({
            success: false,
            message: err.message
        });
    }

    console.error("Unhandled error:", err.message);
    res.status(500).json({
        success: false,
        message: "Internal server error"
    });
});

module.exports = app;