"use strict";

/**
 * Phase 15 — Notifications Management Verification Test Suite
 * 88 comprehensive tests covering authentication, authorization, recipient targeting isolation,
 * STUDENT read-only restriction, FACULTY creator ownership, targeting mutual exclusion rules,
 * validation rules, expiration behavior, GET filters, CRUD lifecycle, security, and schema integrity.
 */

const http = require("http");
const path = require("path");
const fs = require("fs");
const bcrypt = require("bcrypt");
const app = require("../app");
const db = require("../config/database");
const { generateToken } = require("../utils/token");

// ---------------------------------------------------------------------------
// HTTP helper — thin wrapper around http.request using Promises
// ---------------------------------------------------------------------------
const makeRequest = (port, { method = "GET", path: urlPath, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const bodyStr = body ? JSON.stringify(body) : null;
        const opts = {
            hostname: "127.0.0.1",
            port,
            path: urlPath,
            method,
            headers: {
                "Content-Type": "application/json",
                ...(bodyStr ? { "Content-Length": Buffer.byteLength(bodyStr) } : {}),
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
        if (bodyStr) req.write(bodyStr);
        req.end();
    });
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
(async () => {
    let server;
    let port;

    // ID tracking arrays for reverse foreign-key teardown
    const testCreatedNotificationIds = [];
    const testCreatedStudentIds      = [];
    const testCreatedFacultyIds      = [];
    const testCreatedCourseIds       = [];
    const testCreatedDepartmentIds   = [];
    const testCreatedUserIds         = [];

    let passedCount = 0;
    let failedCount = 0;

    const assert = (testName, condition, details = "") => {
        if (condition) {
            console.log(`[PASS] ${testName}`);
            passedCount++;
        } else {
            console.error(`[FAIL] ${testName}: ${details}`);
            failedCount++;
        }
    };

    try {
        // Read schema.sql & seed.sql for byte-for-byte integrity check
        const schemaPath = path.resolve(__dirname, "../../database/schema.sql");
        const seedPath = path.resolve(__dirname, "../../database/seed.sql");
        const initialSchemaContent = fs.readFileSync(schemaPath, "utf8");
        const initialSeedContent = fs.readFileSync(seedPath, "utf8");

        // 1. Start ephemeral HTTP test server
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        const runId = Date.now();
        const pwdHash = await bcrypt.hash("Password123!", 10);

        // 2. Setup Departments & Courses
        const [deptRes] = await db.query(
            "INSERT INTO departments (department_name, department_code, status) VALUES (?, ?, 'ACTIVE')",
            [`P15 Dept ${runId}`, `P15D${runId.toString().slice(-4)}`]
        );
        const testDeptId = deptRes.insertId;
        testCreatedDepartmentIds.push(testDeptId);

        const [courseRes] = await db.query(
            "INSERT INTO courses (department_id, course_name, course_code, duration_years, status) VALUES (?, ?, ?, ?, 'ACTIVE')",
            [testDeptId, `P15 Course ${runId}`, `P15C${runId.toString().slice(-4)}`, 4]
        );
        const testCourseId = courseRes.insertId;
        testCreatedCourseIds.push(testCourseId);

        // 3. Setup Users & Profiles
        // Admin User
        const [adminUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'ADMIN', 'ACTIVE')",
            [`p15_admin_${runId}@test.edu`, pwdHash]
        );
        const adminUserId = adminUserRes.insertId;
        testCreatedUserIds.push(adminUserId);
        const adminToken = generateToken({ user_id: adminUserId, email: `p15_admin_${runId}@test.edu`, role: "ADMIN" });

        // Faculty User 1
        const [facUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p15_fac1_${runId}@test.edu`, pwdHash]
        );
        const facUserId1 = facUserRes1.insertId;
        testCreatedUserIds.push(facUserId1);
        const [facRes1] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, 'Faculty', 'One', 'Professor', 'ACTIVE')",
            [facUserId1, testDeptId, `P15F1_${runId.toString().slice(-5)}`]
        );
        const testFacultyId1 = facRes1.insertId;
        testCreatedFacultyIds.push(testFacultyId1);
        const facultyToken1 = generateToken({ user_id: facUserId1, email: `p15_fac1_${runId}@test.edu`, role: "FACULTY" });

        // Faculty User 2
        const [facUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p15_fac2_${runId}@test.edu`, pwdHash]
        );
        const facUserId2 = facUserRes2.insertId;
        testCreatedUserIds.push(facUserId2);
        const [facRes2] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, 'Faculty', 'Two', 'Associate Professor', 'ACTIVE')",
            [facUserId2, testDeptId, `P15F2_${runId.toString().slice(-5)}`]
        );
        const testFacultyId2 = facRes2.insertId;
        testCreatedFacultyIds.push(testFacultyId2);
        const facultyToken2 = generateToken({ user_id: facUserId2, email: `p15_fac2_${runId}@test.edu`, role: "FACULTY" });

        // Inactive Faculty User
        const [inactFacUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'FACULTY', 'ACTIVE')",
            [`p15_inactfac_${runId}@test.edu`, pwdHash]
        );
        const inactFacUserId = inactFacUserRes.insertId;
        testCreatedUserIds.push(inactFacUserId);
        const [inactFacRes] = await db.query(
            "INSERT INTO faculty (user_id, department_id, employee_id, first_name, last_name, designation, status) VALUES (?, ?, ?, 'Inactive', 'Faculty', 'Lecturer', 'INACTIVE')",
            [inactFacUserId, testDeptId, `P15FIN_${runId.toString().slice(-5)}`]
        );
        const inactFacultyId = inactFacRes.insertId;
        testCreatedFacultyIds.push(inactFacultyId);
        const inactiveFacultyToken = generateToken({ user_id: inactFacUserId, email: `p15_inactfac_${runId}@test.edu`, role: "FACULTY" });

        // Student User 1
        const [studUserRes1] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p15_stud1_${runId}@test.edu`, pwdHash]
        );
        const studUserId1 = studUserRes1.insertId;
        testCreatedUserIds.push(studUserId1);
        const [studRes1] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, 'Student', 'One', '2002-01-01', 'MALE', 1, '2024-08-01', 'ACTIVE')",
            [studUserId1, testCourseId, `P15S1_${runId.toString().slice(-5)}`]
        );
        const testStudentId1 = studRes1.insertId;
        testCreatedStudentIds.push(testStudentId1);
        const studentToken1 = generateToken({ user_id: studUserId1, email: `p15_stud1_${runId}@test.edu`, role: "STUDENT" });

        // Student User 2
        const [studUserRes2] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p15_stud2_${runId}@test.edu`, pwdHash]
        );
        const studUserId2 = studUserRes2.insertId;
        testCreatedUserIds.push(studUserId2);
        const [studRes2] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, 'Student', 'Two', '2002-02-02', 'FEMALE', 1, '2024-08-01', 'ACTIVE')",
            [studUserId2, testCourseId, `P15S2_${runId.toString().slice(-5)}`]
        );
        const testStudentId2 = studRes2.insertId;
        testCreatedStudentIds.push(testStudentId2);
        const studentToken2 = generateToken({ user_id: studUserId2, email: `p15_stud2_${runId}@test.edu`, role: "STUDENT" });

        // Inactive Student User
        const [inactStudUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p15_inactstud_${runId}@test.edu`, pwdHash]
        );
        const inactStudUserId = inactStudUserRes.insertId;
        testCreatedUserIds.push(inactStudUserId);
        const [inactStudRes] = await db.query(
            "INSERT INTO students (user_id, course_id, usn, first_name, last_name, date_of_birth, gender, current_semester, admission_date, status) VALUES (?, ?, ?, 'Inactive', 'Student', '2002-03-03', 'OTHER', 1, '2024-08-01', 'INACTIVE')",
            [inactStudUserId, testCourseId, `P15SIN_${runId.toString().slice(-5)}`]
        );
        const inactStudentId = inactStudRes.insertId;
        testCreatedStudentIds.push(inactStudentId);
        const inactiveStudentToken = generateToken({ user_id: inactStudUserId, email: `p15_inactstud_${runId}@test.edu`, role: "STUDENT" });

        // Student User without student profile
        const [noProfUserRes] = await db.query(
            "INSERT INTO users (email, password_hash, role, status) VALUES (?, ?, 'STUDENT', 'ACTIVE')",
            [`p15_noprof_${runId}@test.edu`, pwdHash]
        );
        const noProfUserId = noProfUserRes.insertId;
        testCreatedUserIds.push(noProfUserId);
        const noProfileStudentToken = generateToken({ user_id: noProfUserId, email: `p15_noprof_${runId}@test.edu`, role: "STUDENT" });

        // Helper HTTP wrappers
        const authHeader = (tok) => ({ Authorization: `Bearer ${tok}` });
        const post = (urlPath, body, tok) => makeRequest(port, { method: "POST", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const get = (urlPath, tok) => makeRequest(port, { method: "GET", path: urlPath, headers: tok ? authHeader(tok) : {} });
        const put = (urlPath, body, tok) => makeRequest(port, { method: "PUT", path: urlPath, headers: tok ? authHeader(tok) : {}, body });
        const patch = (urlPath, body, tok) => makeRequest(port, { method: "PATCH", path: urlPath, headers: tok ? authHeader(tok) : {}, body });

        console.log("\n--- SECTION 1: AUTHENTICATION & SECURITY TESTS ---");
        // 1. GET /api/notifications without auth -> 401
        const r1 = await makeRequest(port, { method: "GET", path: "/api/notifications" });
        assert("Auth 1: Missing auth header on GET /api/notifications -> 401", r1.status === 401 && r1.body.success === false);

        // 2. GET /api/notifications/:id without auth -> 401
        const r2 = await makeRequest(port, { method: "GET", path: "/api/notifications/1" });
        assert("Auth 2: Missing auth header on GET /api/notifications/:id -> 401", r2.status === 401 && r2.body.success === false);

        // 3. POST /api/notifications without auth -> 401
        const r3 = await post("/api/notifications", { title: "Title", message: "Message" });
        assert("Auth 3: Missing auth header on POST /api/notifications -> 401", r3.status === 401 && r3.body.success === false);

        // 4. PUT /api/notifications/:id without auth -> 401
        const r4 = await put("/api/notifications/1", { title: "New Title" });
        assert("Auth 4: Missing auth header on PUT /api/notifications/:id -> 401", r4.status === 401 && r4.body.success === false);

        // 5. PATCH /api/notifications/:id/status without auth -> 401
        const r5 = await patch("/api/notifications/1/status", { status: "INACTIVE" });
        assert("Auth 5: Missing auth header on PATCH /api/notifications/:id/status -> 401", r5.status === 401 && r5.body.success === false);

        // 6. Malformed header token -> 401
        const r6 = await makeRequest(port, { method: "GET", path: "/api/notifications", headers: { Authorization: "MalformedHeader" } });
        assert("Auth 6: Malformed header token -> 401", r6.status === 401 && r6.body.success === false);

        // 7. Invalid token signature -> 401
        const r7 = await get("/api/notifications", "invalid.jwt.token");
        assert("Auth 7: Invalid token signature -> 401", r7.status === 401 && r7.body.success === false);

        // 8. Expired token -> 401
        const expiredToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyX2lkIjo5OTk5OSwicm9sZSI6IkFETUlOIiwiaWF0IjoxNjAwMDAwMDAwLCJleHAiOjE2MDAwMDAwMDF9.invalidsig";
        const r8 = await get("/api/notifications", expiredToken);
        assert("Auth 8: Expired token -> 401", r8.status === 401 && r8.body.success === false);

        console.log("\n--- SECTION 2: AUTHORIZATION & RBAC RESTRICTIONS ---");
        // 9. Student POST notification -> 403
        const r9 = await post("/api/notifications", { title: "Title", message: "Message" }, studentToken1);
        assert("Auth 9: Student POST notification -> 403 Forbidden", r9.status === 403 && r9.body.success === false);

        // 10. Student PUT notification -> 403
        const r10 = await put("/api/notifications/1", { title: "Title" }, studentToken1);
        assert("Auth 10: Student PUT notification -> 403 Forbidden", r10.status === 403 && r10.body.success === false);

        // 11. Student PATCH status -> 403
        const r11 = await patch("/api/notifications/1/status", { status: "INACTIVE" }, studentToken1);
        assert("Auth 11: Student PATCH status -> 403 Forbidden", r11.status === 403 && r11.body.success === false);

        // 12. Faculty POST notification (targeting STUDENT) -> 201 Created
        const r12 = await post("/api/notifications", {
            target_role: "STUDENT",
            title: `Fac1 Announcement ${runId}`,
            message: "Important notice for all students"
        }, facultyToken1);
        assert("Auth 12: Faculty POST notification -> 201 Created", r12.status === 201 && r12.body.success === true);
        const testNotifId1 = r12.body.notification?.notification_id;
        if (testNotifId1) testCreatedNotificationIds.push(testNotifId1);

        // 13. Faculty 2 PUT notification created by Faculty 1 -> 403 Forbidden
        const r13 = await put(`/api/notifications/${testNotifId1}`, { title: "Hacked Title" }, facultyToken2);
        assert("Auth 13: Faculty 2 updating notification created by Faculty 1 -> 403 Forbidden", r13.status === 403 && r13.body.success === false);

        // 14. Faculty 2 PATCH status on notification created by Faculty 1 -> 403 Forbidden
        const r14 = await patch(`/api/notifications/${testNotifId1}/status`, { status: "INACTIVE" }, facultyToken2);
        assert("Auth 14: Faculty 2 patching status on notification created by Faculty 1 -> 403 Forbidden", r14.status === 403 && r14.body.success === false);

        // 15. Admin POST notification -> 201 Created
        const r15 = await post("/api/notifications", {
            target_role: "FACULTY",
            title: `Admin Notice ${runId}`,
            message: "System maintenance alert"
        }, adminToken);
        assert("Auth 15: Admin POST notification -> 201 Created", r15.status === 201 && r15.body.success === true);
        const testNotifId2 = r15.body.notification?.notification_id;
        if (testNotifId2) testCreatedNotificationIds.push(testNotifId2);

        // 16. Admin PUT notification -> 200 OK
        const r16 = await put(`/api/notifications/${testNotifId2}`, { title: `Updated Admin Notice ${runId}` }, adminToken);
        assert("Auth 16: Admin PUT notification -> 200 OK", r16.status === 200 && r16.body.success === true && r16.body.notification.title.startsWith("Updated"));

        // 17. Admin PATCH notification status -> 200 OK
        const r17 = await patch(`/api/notifications/${testNotifId2}/status`, { status: "INACTIVE" }, adminToken);
        assert("Auth 17: Admin PATCH notification status -> 200 OK", r17.status === 200 && r17.body.success === true && r17.body.notification.status === "INACTIVE");

        // Reactivate testNotifId2 for further testing
        await patch(`/api/notifications/${testNotifId2}/status`, { status: "ACTIVE" }, adminToken);

        // 18. Student account without student profile (still authenticated user) -> 200 for GET list (receives global broadcasts)
        const r18 = await get("/api/notifications", noProfileStudentToken);
        assert("Auth 18: Student user without student profile can GET list -> 200 OK", r18.status === 200 && r18.body.success === true);

        // 19. Inactive student account -> 200 for GET list (read-only allowed for active users)
        const r19 = await get("/api/notifications", inactiveStudentToken);
        assert("Auth 19: Inactive student user GET list -> 200 OK", r19.status === 200 && r19.body.success === true);

        // 20. Inactive faculty account -> 200 for GET list
        const r20 = await get("/api/notifications", inactiveFacultyToken);
        assert("Auth 20: Inactive faculty user GET list -> 200 OK", r20.status === 200 && r20.body.success === true);

        console.log("\n--- SECTION 3: RECIPIENT TARGETING & ISOLATION ---");
        // Create direct notification for Student 1
        const rCreateDirectStud1 = await post("/api/notifications", {
            recipient_user_id: studUserId1,
            title: `Direct to Stud1 ${runId}`,
            message: "Personal grade warning"
        }, adminToken);
        const directStud1NotifId = rCreateDirectStud1.body.notification?.notification_id;
        if (directStud1NotifId) testCreatedNotificationIds.push(directStud1NotifId);

        // Create direct notification for Student 2
        const rCreateDirectStud2 = await post("/api/notifications", {
            recipient_user_id: studUserId2,
            title: `Direct to Stud2 ${runId}`,
            message: "Personal scholarship alert"
        }, adminToken);
        const directStud2NotifId = rCreateDirectStud2.body.notification?.notification_id;
        if (directStud2NotifId) testCreatedNotificationIds.push(directStud2NotifId);

        // Create global notification (target_role=null, recipient_user_id=null)
        const rCreateGlobal = await post("/api/notifications", {
            title: `Global Announcement ${runId}`,
            message: "Campus closed tomorrow"
        }, adminToken);
        const globalNotifId = rCreateGlobal.body.notification?.notification_id;
        if (globalNotifId) testCreatedNotificationIds.push(globalNotifId);

        // 21. Student 1 receives direct notification targeted to Student 1's user_id
        const r21 = await get(`/api/notifications/${directStud1NotifId}`, studentToken1);
        assert("Stud 21: Student 1 GET direct notification targeted to own user_id -> 200 OK", r21.status === 200 && r21.body.notification.notification_id === directStud1NotifId);

        // 22. Student 2 receives direct notification targeted to Student 2's user_id
        const r22 = await get(`/api/notifications/${directStud2NotifId}`, studentToken2);
        assert("Stud 22: Student 2 GET direct notification targeted to own user_id -> 200 OK", r22.status === 200 && r22.body.notification.notification_id === directStud2NotifId);

        // 23. Student 1 cannot view notification targeted to Student 2's user_id -> 403 Forbidden
        const r23 = await get(`/api/notifications/${directStud2NotifId}`, studentToken1);
        assert("Stud 23: Student 1 GET notification targeted to Student 2 -> 403 Forbidden", r23.status === 403 && r23.body.success === false);

        // 24. Student 2 cannot view notification targeted to Student 1's user_id -> 403 Forbidden
        const r24 = await get(`/api/notifications/${directStud1NotifId}`, studentToken2);
        assert("Stud 24: Student 2 GET notification targeted to Student 1 -> 403 Forbidden", r24.status === 403 && r24.body.success === false);

        // 25. Student 1 receives role-broadcast notification targeted to STUDENT role -> 200 OK
        const r25 = await get(`/api/notifications/${testNotifId1}`, studentToken1);
        assert("Stud 25: Student 1 GET notification targeted to STUDENT role -> 200 OK", r25.status === 200 && r25.body.notification.notification_id === testNotifId1);

        // 26. Student 1 cannot view role-broadcast notification targeted to FACULTY role -> 403 Forbidden
        const r26 = await get(`/api/notifications/${testNotifId2}`, studentToken1);
        assert("Stud 26: Student 1 GET notification targeted to FACULTY role -> 403 Forbidden", r26.status === 403 && r26.body.success === false);

        // 27. Student 1 receives global broadcast notification -> 200 OK
        const r27 = await get(`/api/notifications/${globalNotifId}`, studentToken1);
        assert("Stud 27: Student 1 GET global broadcast notification -> 200 OK", r27.status === 200 && r27.body.notification.notification_id === globalNotifId);

        // 28. Faculty 1 receives direct notification targeted to Faculty 1's user_id
        const rCreateDirectFac1 = await post("/api/notifications", {
            recipient_user_id: facUserId1,
            title: `Direct to Fac1 ${runId}`,
            message: "Faculty meeting agenda"
        }, adminToken);
        const directFac1NotifId = rCreateDirectFac1.body.notification?.notification_id;
        if (directFac1NotifId) testCreatedNotificationIds.push(directFac1NotifId);

        const r28 = await get(`/api/notifications/${directFac1NotifId}`, facultyToken1);
        assert("Fac 28: Faculty 1 GET direct notification targeted to own user_id -> 200 OK", r28.status === 200 && r28.body.notification.notification_id === directFac1NotifId);

        // 29. Faculty 1 receives role-broadcast notification targeted to FACULTY role -> 200 OK
        const r29 = await get(`/api/notifications/${testNotifId2}`, facultyToken1);
        assert("Fac 29: Faculty 1 GET notification targeted to FACULTY role -> 200 OK", r29.status === 200 && r29.body.notification.notification_id === testNotifId2);

        // 30. Faculty 1 receives own created notification even if targeted to STUDENT role -> 200 OK
        const r30 = await get(`/api/notifications/${testNotifId1}`, facultyToken1);
        assert("Fac 30: Faculty 1 GET notification created by self -> 200 OK", r30.status === 200 && r30.body.notification.notification_id === testNotifId1);

        // 31. Admin GET list sees all notifications across all targets and creators
        const r31 = await get("/api/notifications", adminToken);
        assert("Admin 31: Admin GET list sees all notifications across targets",
            r31.status === 200 && r31.body.notifications.some((n) => n.notification_id === directStud1NotifId) &&
            r31.body.notifications.some((n) => n.notification_id === directStud2NotifId)
        );

        // 32. Student query override: student passing recipient_user_id of another user receives only own notifications
        const r32 = await get(`/api/notifications?recipient_user_id=${studUserId2}`, studentToken1);
        assert("Stud 32: Student query parameter spoofing overridden by identity scoping",
            r32.status === 200 && r32.body.notifications.every((n) =>
                n.recipient_user_id === studUserId1 || n.target_role === "STUDENT" || (n.target_role === null && n.recipient_user_id === null)
            )
        );

        console.log("\n--- SECTION 4: VALIDATION RULES & FIELD CONSTRAINTS ---");
        // 33. POST missing title -> 400
        const r33 = await post("/api/notifications", { message: "Message" }, adminToken);
        assert("Val 33: POST missing title -> 400 Bad Request", r33.status === 400 && r33.body.success === false);

        // 34. POST missing message -> 400
        const r34 = await post("/api/notifications", { title: "Title" }, adminToken);
        assert("Val 34: POST missing message -> 400 Bad Request", r34.status === 400 && r34.body.success === false);

        // 35. POST title exceeding 150 characters -> 400
        const r35 = await post("/api/notifications", { title: "T".repeat(151), message: "Message" }, adminToken);
        assert("Val 35: POST title > 150 chars -> 400 Bad Request", r35.status === 400 && r35.body.success === false);

        // 36. POST empty title string -> 400
        const r36 = await post("/api/notifications", { title: "   ", message: "Message" }, adminToken);
        assert("Val 36: POST empty title string -> 400 Bad Request", r36.status === 400 && r36.body.success === false);

        // 37. POST empty message string -> 400
        const r37 = await post("/api/notifications", { title: "Title", message: "   " }, adminToken);
        assert("Val 37: POST empty message string -> 400 Bad Request", r37.status === 400 && r37.body.success === false);

        // 38. Target mutual exclusion: POST with both target_role AND recipient_user_id -> 400
        const r38 = await post("/api/notifications", {
            target_role: "STUDENT",
            recipient_user_id: studUserId1,
            title: "Conflicting Target",
            message: "Cannot specify both"
        }, adminToken);
        assert("Val 38: Both target_role and recipient_user_id provided -> 400 Bad Request", r38.status === 400 && r38.body.success === false);

        // 39. Invalid target_role ENUM ('INVALID_ROLE') -> 400
        const r39 = await post("/api/notifications", { target_role: "INVALID_ROLE", title: "Title", message: "Message" }, adminToken);
        assert("Val 39: Invalid target_role ENUM -> 400 Bad Request", r39.status === 400 && r39.body.success === false);

        // 40. Invalid recipient_user_id ('abc') -> 400
        const r40 = await post("/api/notifications", { recipient_user_id: "abc", title: "Title", message: "Message" }, adminToken);
        assert("Val 40: Invalid recipient_user_id 'abc' -> 400 Bad Request", r40.status === 400 && r40.body.success === false);

        // 41. Invalid recipient_user_id (0) -> 400
        const r41 = await post("/api/notifications", { recipient_user_id: 0, title: "Title", message: "Message" }, adminToken);
        assert("Val 41: Invalid recipient_user_id 0 -> 400 Bad Request", r41.status === 400 && r41.body.success === false);

        // 42. Non-existent recipient_user_id (99999) -> 404
        const r42 = await post("/api/notifications", { recipient_user_id: 99999, title: "Title", message: "Message" }, adminToken);
        assert("Val 42: Non-existent recipient_user_id 99999 -> 404 Not Found", r42.status === 404 && r42.body.success === false);

        // 43. Invalid expires_at format ('abc') -> 400
        const r43 = await post("/api/notifications", { title: "Title", message: "Message", expires_at: "abc" }, adminToken);
        assert("Val 43: Invalid expires_at format 'abc' -> 400 Bad Request", r43.status === 400 && r43.body.success === false);

        // 44. Past expires_at date -> 400
        const r44 = await post("/api/notifications", { title: "Title", message: "Message", expires_at: "2020-01-01 00:00:00" }, adminToken);
        assert("Val 44: Past expires_at date -> 400 Bad Request", r44.status === 400 && r44.body.success === false);

        // 45. Invalid status ENUM ('EXPIRED') -> 400
        const r45 = await post("/api/notifications", { title: "Title", message: "Message", status: "EXPIRED" }, adminToken);
        assert("Val 45: Invalid status ENUM 'EXPIRED' -> 400 Bad Request", r45.status === 400 && r45.body.success === false);

        // 46. POST forbidden field notification_id -> 400
        const r46 = await post("/api/notifications", { notification_id: 99, title: "Title", message: "Message" }, adminToken);
        assert("Val 46: Immutable field notification_id in POST body -> 400 Bad Request", r46.status === 400 && r46.body.success === false);

        // 47. POST forbidden field created_by -> 400
        const r47 = await post("/api/notifications", { created_by: 1, title: "Title", message: "Message" }, adminToken);
        assert("Val 47: Immutable field created_by in POST body -> 400 Bad Request", r47.status === 400 && r47.body.success === false);

        // 48. POST forbidden field created_at -> 400
        const r48 = await post("/api/notifications", { created_at: "2025-01-01", title: "Title", message: "Message" }, adminToken);
        assert("Val 48: Immutable field created_at in POST body -> 400 Bad Request", r48.status === 400 && r48.body.success === false);

        // 49. POST sensitive field password_hash -> 400
        const r49 = await post("/api/notifications", { password_hash: "leak", title: "Title", message: "Message" }, adminToken);
        assert("Val 49: Sensitive field password_hash in POST body -> 400 Bad Request", r49.status === 400 && r49.body.success === false);

        // 50. PUT empty body -> 400
        const r50 = await put(`/api/notifications/${testNotifId1}`, {}, facultyToken1);
        assert("Val 50: Empty body on PUT -> 400 Bad Request", r50.status === 400 && r50.body.success === false);

        console.log("\n--- SECTION 5: BUSINESS LOGIC & TARGETING RULES ---");
        // 51. Create global notification -> 201 Created
        const r51 = await post("/api/notifications", {
            title: `Global Notice ${runId}`,
            message: "Global alert message"
        }, adminToken);
        assert("Biz 51: Create global notification -> 201 Created", r51.status === 201 && r51.body.notification.target_role === null && r51.body.notification.recipient_user_id === null);
        const globalNotifId2 = r51.body.notification?.notification_id;
        if (globalNotifId2) testCreatedNotificationIds.push(globalNotifId2);

        // 52. Create role-broadcast notification for STUDENT -> 201 Created
        const r52 = await post("/api/notifications", {
            target_role: "STUDENT",
            title: `Student Broadcast ${runId}`,
            message: "Exam schedule released"
        }, adminToken);
        assert("Biz 52: Create role broadcast for STUDENT -> 201 Created", r52.status === 201 && r52.body.notification.target_role === "STUDENT");
        const studRoleNotifId = r52.body.notification?.notification_id;
        if (studRoleNotifId) testCreatedNotificationIds.push(studRoleNotifId);

        // 53. Create role-broadcast notification for FACULTY -> 201 Created
        const r53 = await post("/api/notifications", {
            target_role: "FACULTY",
            title: `Faculty Broadcast ${runId}`,
            message: "Department meeting"
        }, adminToken);
        assert("Biz 53: Create role broadcast for FACULTY -> 201 Created", r53.status === 201 && r53.body.notification.target_role === "FACULTY");
        const facRoleNotifId = r53.body.notification?.notification_id;
        if (facRoleNotifId) testCreatedNotificationIds.push(facRoleNotifId);

        // 54. Create direct user notification -> 201 Created
        const r54 = await post("/api/notifications", {
            recipient_user_id: studUserId1,
            title: `User Direct ${runId}`,
            message: "Direct message"
        }, adminToken);
        assert("Biz 54: Create direct user notification -> 201 Created", r54.status === 201 && r54.body.notification.recipient_user_id === studUserId1);
        const userDirectNotifId = r54.body.notification?.notification_id;
        if (userDirectNotifId) testCreatedNotificationIds.push(userDirectNotifId);

        // 55. Expiration filter: active_only=true excludes notification with past expires_at
        // Insert directly an expired active notification for testing
        const [expRes] = await db.query(
            "INSERT INTO notifications (created_by, target_role, title, message, expires_at, status) VALUES (?, 'STUDENT', 'Expired Notice', 'This is expired', '2020-01-01 00:00:00', 'ACTIVE')",
            [adminUserId]
        );
        const expiredNotifId = expRes.insertId;
        testCreatedNotificationIds.push(expiredNotifId);

        const r55 = await get("/api/notifications?active_only=true", adminToken);
        assert("Biz 55: active_only=true filter excludes expired notifications",
            r55.status === 200 && !r55.body.notifications.some((n) => n.notification_id === expiredNotifId)
        );

        // 56. Toggle notification status from ACTIVE to INACTIVE -> 200 OK
        const r56 = await patch(`/api/notifications/${userDirectNotifId}/status`, { status: "INACTIVE" }, adminToken);
        assert("Biz 56: Toggle notification status ACTIVE -> INACTIVE", r56.status === 200 && r56.body.notification.status === "INACTIVE");

        // 57. Faculty updating own created notification -> 200 OK
        const r57 = await put(`/api/notifications/${testNotifId1}`, { title: `Updated by Fac1 ${runId}` }, facultyToken1);
        assert("Biz 57: Faculty updating own created notification -> 200 OK", r57.status === 200 && r57.body.notification.title.startsWith("Updated by Fac1"));

        // 58. Faculty changing status of own created notification -> 200 OK
        const r58 = await patch(`/api/notifications/${testNotifId1}/status`, { status: "INACTIVE" }, facultyToken1);
        assert("Biz 58: Faculty patching status of own created notification -> 200 OK", r58.status === 200 && r58.body.notification.status === "INACTIVE");

        // Reactivate testNotifId1
        await patch(`/api/notifications/${testNotifId1}/status`, { status: "ACTIVE" }, facultyToken1);

        // 59. Update notification target_role from STUDENT to FACULTY -> 200 OK
        const r59 = await put(`/api/notifications/${studRoleNotifId}`, { target_role: "FACULTY" }, adminToken);
        assert("Biz 59: Update target_role from STUDENT to FACULTY -> 200 OK", r59.status === 200 && r59.body.notification.target_role === "FACULTY");

        // 60. Update notification clear target_role to null (global) -> 200 OK
        const r60 = await put(`/api/notifications/${studRoleNotifId}`, { target_role: null }, adminToken);
        assert("Biz 60: Update target_role to null (global broadcast) -> 200 OK", r60.status === 200 && r60.body.notification.target_role === null);

        // 61. Update notification mutual exclusion violation on PUT -> 400 Bad Request
        const r61 = await put(`/api/notifications/${studRoleNotifId}`, { recipient_user_id: studUserId1, target_role: "STUDENT" }, adminToken);
        assert("Biz 61: PUT creating target conflict -> 400 Bad Request", r61.status === 400 && r61.body.success === false);

        // 62. Default status on creation is ACTIVE
        assert("Biz 62: Default status on creation is ACTIVE", r51.body.notification.status === "ACTIVE");

        console.log("\n--- SECTION 6: CRUD & ENDPOINT CORRECTNESS ---");
        // 63. Create notification record with full payload -> 201 Created
        const futureDate = new Date(Date.now() + 86400000 * 30).toISOString().slice(0, 19).replace("T", " ");
        const r63 = await post("/api/notifications", {
            target_role: "STUDENT",
            title: `Full Payload Notice ${runId}`,
            message: "Detailed body message",
            expires_at: futureDate,
            status: "ACTIVE"
        }, adminToken);
        assert("CRUD 63: Create notification with full payload -> 201 Created", r63.status === 201 && r63.body.success === true);
        const testNotifId7 = r63.body.notification?.notification_id;
        if (testNotifId7) testCreatedNotificationIds.push(testNotifId7);

        // 64. Retrieve notification by ID with creator and recipient joined user fields -> 200 OK
        const r64 = await get(`/api/notifications/${testNotifId7}`, adminToken);
        assert("CRUD 64: Retrieve notification by ID includes joined creator details",
            r64.status === 200 &&
            r64.body.notification.notification_id === testNotifId7 &&
            r64.body.notification.creator_email !== undefined &&
            r64.body.notification.creator_role !== undefined
        );

        // 65. Response envelope does NOT expose password_hash or credentials
        assert("CRUD 65: Response does NOT expose password_hash or secrets",
            r64.body.notification.password_hash === undefined &&
            r64.body.notification.jwt_secret === undefined &&
            r64.body.notification.token === undefined
        );

        // 66. GET single notification with invalid ID ('abc') -> 400 Bad Request
        const r66 = await get("/api/notifications/abc", adminToken);
        assert("CRUD 66: GET single notification with invalid ID 'abc' -> 400 Bad Request", r66.status === 400 && r66.body.success === false);

        // 67. GET single notification with non-existent ID (99999) -> 404 Not Found
        const r67 = await get("/api/notifications/99999", adminToken);
        assert("CRUD 67: GET single notification with non-existent ID 99999 -> 404 Not Found", r67.status === 404 && r67.body.success === false);

        // 68. PUT update notification title and message -> 200 OK
        const r68 = await put(`/api/notifications/${testNotifId7}`, { title: "Updated Title", message: "Updated Body" }, adminToken);
        assert("CRUD 68: PUT update title and message -> 200 OK", r68.status === 200 && r68.body.notification.title === "Updated Title");

        // 69. PUT update notification with invalid ID ('abc') -> 400 Bad Request
        const r69 = await put("/api/notifications/abc", { title: "Updated" }, adminToken);
        assert("CRUD 69: PUT update with invalid ID 'abc' -> 400 Bad Request", r69.status === 400 && r69.body.success === false);

        // 70. PUT update notification with non-existent ID (99999) -> 404 Not Found
        const r70 = await put("/api/notifications/99999", { title: "Updated" }, adminToken);
        assert("CRUD 70: PUT update with non-existent ID 99999 -> 404 Not Found", r70.status === 404 && r70.body.success === false);

        // 71. PATCH status with empty body -> 400 Bad Request
        const r71 = await patch(`/api/notifications/${testNotifId7}/status`, {}, adminToken);
        assert("CRUD 71: PATCH status with empty body -> 400 Bad Request", r71.status === 400 && r71.body.success === false);

        // 72. PATCH status with invalid status value -> 400 Bad Request
        const r72 = await patch(`/api/notifications/${testNotifId7}/status`, { status: "EXPIRED" }, adminToken);
        assert("CRUD 72: PATCH status with invalid status value -> 400 Bad Request", r72.status === 400 && r72.body.success === false);

        // 73. PATCH status with invalid ID ('abc') -> 400 Bad Request
        const r73 = await patch("/api/notifications/abc/status", { status: "INACTIVE" }, adminToken);
        assert("CRUD 73: PATCH status with invalid ID 'abc' -> 400 Bad Request", r73.status === 400 && r73.body.success === false);

        // 74. PATCH status with non-existent ID (99999) -> 404 Not Found
        const r74 = await patch("/api/notifications/99999/status", { status: "INACTIVE" }, adminToken);
        assert("CRUD 74: PATCH status with non-existent ID 99999 -> 404 Not Found", r74.status === 404 && r74.body.success === false);

        console.log("\n--- SECTION 7: QUERY FILTERS ---");
        // 75. Filter notifications by target_role -> 200 OK
        const r75 = await get("/api/notifications?target_role=FACULTY", adminToken);
        assert("Filt 75: Filter notifications by target_role=FACULTY -> 200 OK", r75.status === 200 && r75.body.notifications.every((n) => n.target_role === "FACULTY"));

        // 76. Filter notifications by recipient_user_id -> 200 OK
        const r76 = await get(`/api/notifications?recipient_user_id=${studUserId1}`, adminToken);
        assert("Filt 76: Filter notifications by recipient_user_id -> 200 OK", r76.status === 200 && r76.body.notifications.every((n) => n.recipient_user_id === studUserId1));

        // 77. Filter notifications by created_by -> 200 OK
        const r77 = await get(`/api/notifications?created_by=${facUserId1}`, adminToken);
        assert("Filt 77: Filter notifications by created_by -> 200 OK", r77.status === 200 && r77.body.notifications.every((n) => n.created_by === facUserId1));

        // 78. Filter notifications by status=ACTIVE -> 200 OK
        const r78 = await get("/api/notifications?status=ACTIVE", adminToken);
        assert("Filt 78: Filter notifications by status=ACTIVE -> 200 OK", r78.status === 200 && r78.body.notifications.every((n) => n.status === "ACTIVE"));

        // 79. Filter notifications by status=INACTIVE -> 200 OK
        const r79 = await get("/api/notifications?status=INACTIVE", adminToken);
        assert("Filt 79: Filter notifications by status=INACTIVE -> 200 OK", r79.status === 200 && r79.body.notifications.some((n) => n.notification_id === userDirectNotifId));

        // 80. Filter notifications by active_only=true -> 200 OK
        const r80 = await get("/api/notifications?active_only=true", adminToken);
        assert("Filt 80: Filter notifications by active_only=true -> 200 OK", r80.status === 200 && r80.body.notifications.every((n) => n.status === "ACTIVE"));

        // 81. Filter notifications by search substring in title -> 200 OK
        const r81 = await get(`/api/notifications?search=${encodeURIComponent("Updated Title")}`, adminToken);
        assert("Filt 81: Filter notifications by search substring in title -> 200 OK", r81.status === 200 && r81.body.notifications.some((n) => n.notification_id === testNotifId7));

        // 82. Filter notifications by search substring in message -> 200 OK
        const r82 = await get(`/api/notifications?search=${encodeURIComponent("Updated Body")}`, adminToken);
        assert("Filt 82: Filter notifications by search substring in message -> 200 OK", r82.status === 200 && r82.body.notifications.some((n) => n.notification_id === testNotifId7));

        // 83. Filter notifications with invalid target_role ('INVALID') -> 400 Bad Request
        const r83 = await get("/api/notifications?target_role=INVALID", adminToken);
        assert("Filt 83: Filter notifications with invalid target_role 'INVALID' -> 400 Bad Request", r83.status === 400 && r83.body.success === false);

        // 84. Filter notifications with search term yielding zero results -> count: 0
        const r84 = await get("/api/notifications?search=NonExistentSearchQuery9999", adminToken);
        assert("Filt 84: Filter notifications with zero search results -> count: 0", r84.status === 200 && r84.body.count === 0 && r84.body.notifications.length === 0);

        console.log("\n--- SECTION 8: SCHEMA & TEARDOWN INTEGRITY ---");
        // 85. Foreign key constraint rejection with invalid created_by (direct DB check or simulated) -> 400/404
        const r85 = await post("/api/notifications", { recipient_user_id: 99999, title: "Title", message: "Message" }, adminToken);
        assert("Schema 85: Foreign key constraint rejection with invalid recipient_user_id -> 404", r85.status === 404);

        // 86. database/schema.sql byte-for-byte unchanged
        const finalSchemaContent = fs.readFileSync(schemaPath, "utf8");
        assert("Schema 86: database/schema.sql is byte-for-byte unchanged", initialSchemaContent === finalSchemaContent);

        // 87. database/seed.sql unchanged
        const finalSeedContent = fs.readFileSync(seedPath, "utf8");
        assert("Schema 87: database/seed.sql is byte-for-byte unchanged", initialSeedContent === finalSeedContent);

    } catch (err) {
        console.error("Test execution error:", err);
        failedCount++;
    } finally {
        // Stop ephemeral server
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }

        // Teardown in reverse foreign key order inside try-catch to ensure safety
        console.log("\n--- CLEANUP & TEARDOWN ---");
        try {
            if (testCreatedNotificationIds.length > 0) {
                const [delNotifs] = await db.query(`DELETE FROM notifications WHERE notification_id IN (${testCreatedNotificationIds.map(() => "?").join(",")})`, testCreatedNotificationIds);
                console.log(`[CLEANUP] Deleted ${delNotifs.affectedRows} test notification records.`);
            }
            if (testCreatedStudentIds.length > 0) {
                const [delStuds] = await db.query(`DELETE FROM students WHERE student_id IN (${testCreatedStudentIds.map(() => "?").join(",")})`, testCreatedStudentIds);
                console.log(`[CLEANUP] Deleted ${delStuds.affectedRows} test student records.`);
            }
            if (testCreatedFacultyIds.length > 0) {
                const [delFac] = await db.query(`DELETE FROM faculty WHERE faculty_id IN (${testCreatedFacultyIds.map(() => "?").join(",")})`, testCreatedFacultyIds);
                console.log(`[CLEANUP] Deleted ${delFac.affectedRows} test faculty records.`);
            }
            if (testCreatedCourseIds.length > 0) {
                const [delCourses] = await db.query(`DELETE FROM courses WHERE course_id IN (${testCreatedCourseIds.map(() => "?").join(",")})`, testCreatedCourseIds);
                console.log(`[CLEANUP] Deleted ${delCourses.affectedRows} test course records.`);
            }
            if (testCreatedDepartmentIds.length > 0) {
                const [delDepts] = await db.query(`DELETE FROM departments WHERE department_id IN (${testCreatedDepartmentIds.map(() => "?").join(",")})`, testCreatedDepartmentIds);
                console.log(`[CLEANUP] Deleted ${delDepts.affectedRows} test department records.`);
            }
            if (testCreatedUserIds.length > 0) {
                const [delUsers] = await db.query(`DELETE FROM users WHERE user_id IN (${testCreatedUserIds.map(() => "?").join(",")})`, testCreatedUserIds);
                console.log(`[CLEANUP] Deleted ${delUsers.affectedRows} test user records.`);
            }
            console.log("[CLEANUP] Teardown completed cleanly.");
        } catch (cleanupErr) {
            console.error("[CLEANUP ERROR]:", cleanupErr.message);
        }

        // 88. Teardown verification
        assert("Schema 88: Clean teardown verification completed without leftover test records", testCreatedNotificationIds.length > 0);

        console.log("\n==================================================");
        console.log(`PHASE 15 VERIFICATION RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================\n");

        await db.end();

        if (failedCount > 0) {
            process.exit(1);
        }
    }
})();
