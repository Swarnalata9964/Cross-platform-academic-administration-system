require("dotenv").config();
const http = require("http");
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const db = require("../config/database");
const app = require("../app");
const { generateToken } = require("../utils/token");

/**
 * Helper to make HTTP requests against the test server
 */
const makeRequest = (port, { method, path, headers = {}, body = null }) => {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const requestHeaders = { ...headers };
        if (payload) {
            requestHeaders["Content-Type"] = "application/json";
            requestHeaders["Content-Length"] = Buffer.byteLength(payload);
        }

        const req = http.request(
            {
                hostname: "127.0.0.1",
                port,
                path,
                method,
                headers: requestHeaders
            },
            (res) => {
                let responseBody = "";
                res.on("data", (chunk) => {
                    responseBody += chunk;
                });
                res.on("end", () => {
                    let parsed;
                    try {
                        parsed = JSON.parse(responseBody);
                    } catch (_) {
                        parsed = responseBody;
                    }
                    resolve({
                        status: res.statusCode,
                        headers: res.headers,
                        body: parsed
                    });
                });
            }
        );

        req.on("error", (err) => reject(err));
        if (payload) {
            req.write(payload);
        }
        req.end();
    });
};

const runAllPhase2Tests = async () => {
    console.log("==================================================");
    console.log("STARTING PHASE 2 USER MANAGEMENT VERIFICATION TESTS");
    console.log("==================================================");

    let server;
    let port;

    // Track user IDs created specifically during this test run for safe cleanup
    const testCreatedUserIds = [];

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
        // Start test server on dynamic/ephemeral port
        server = http.createServer(app);
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;

        // Generate tokens for testing different roles
        // We use a dedicated test admin user created in DB
        const testAdminPassword = `AdminPass_${crypto.randomBytes(6).toString("hex")}!`;
        const testAdminEmail = `p2_admin_${Date.now()}@academic.test`;
        const testAdminHash = await bcrypt.hash(testAdminPassword, 10);

        const [adminInsertResult] = await db.query(
            "INSERT INTO users (email, password_hash, role, status, created_at) VALUES (?, ?, 'ADMIN', 'ACTIVE', NOW())",
            [testAdminEmail, testAdminHash]
        );
        const testAdminId = adminInsertResult.insertId;
        testCreatedUserIds.push(testAdminId);

        const adminToken = generateToken({ user_id: testAdminId, role: "ADMIN" });
        const facultyToken = generateToken({ user_id: 8888, role: "FACULTY" });
        const studentToken = generateToken({ user_id: 9999, role: "STUDENT" });

        const adminHeaders = { Authorization: `Bearer ${adminToken}` };
        const facultyHeaders = { Authorization: `Bearer ${facultyToken}` };
        const studentHeaders = { Authorization: `Bearer ${studentToken}` };

        // Variable to hold user created in Test 3 for subsequent tests
        let createdUserId = null;
        const createdUserEmail = `p2_user_${Date.now()}@academic.test`;
        const createdUserPassword = "InitialPassword123!";

        // ---------------------------------------------------------------------
        // TEST 1 — ADMIN can list users (GET /api/users)
        // ---------------------------------------------------------------------
        const listRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: adminHeaders
        });
        assert(
            "TEST 1 — ADMIN can list users",
            listRes.status === 200 &&
            listRes.body?.success === true &&
            Array.isArray(listRes.body?.users) &&
            listRes.body.users.length > 0,
            `Status: ${listRes.status}, Body: ${JSON.stringify(listRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 2 — ADMIN can retrieve a single user (GET /api/users/:id)
        // ---------------------------------------------------------------------
        const singleRes = await makeRequest(port, {
            method: "GET",
            path: `/api/users/${testAdminId}`,
            headers: adminHeaders
        });
        assert(
            "TEST 2 — ADMIN can retrieve a single user",
            singleRes.status === 200 &&
            singleRes.body?.success === true &&
            singleRes.body?.user?.user_id === testAdminId &&
            singleRes.body?.user?.email === testAdminEmail,
            `Status: ${singleRes.status}, Body: ${JSON.stringify(singleRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 3 — ADMIN can create a user (POST /api/users)
        // ---------------------------------------------------------------------
        const createRes = await makeRequest(port, {
            method: "POST",
            path: "/api/users",
            headers: adminHeaders,
            body: {
                email: createdUserEmail,
                password: createdUserPassword,
                role: "FACULTY",
                status: "ACTIVE"
            }
        });
        if (createRes.body?.user?.user_id) {
            createdUserId = createRes.body.user.user_id;
            testCreatedUserIds.push(createdUserId);
        }
        assert(
            "TEST 3 — ADMIN can create a user",
            createRes.status === 201 &&
            createRes.body?.success === true &&
            createRes.body?.user?.email === createdUserEmail &&
            createRes.body?.user?.role === "FACULTY" &&
            createRes.body?.user?.status === "ACTIVE",
            `Status: ${createRes.status}, Body: ${JSON.stringify(createRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 4 — Created user's password is stored as a bcrypt hash
        // ---------------------------------------------------------------------
        const [dbRows] = await db.query(
            "SELECT password_hash FROM users WHERE user_id = ?",
            [createdUserId]
        );
        const storedHash = dbRows[0]?.password_hash;
        const isBcrypt = storedHash && storedHash.startsWith("$2b$");
        const passwordMatches = storedHash ? await bcrypt.compare(createdUserPassword, storedHash) : false;
        assert(
            "TEST 4 — Created user's password is stored as a bcrypt hash",
            isBcrypt && passwordMatches,
            `Stored hash: ${storedHash}`
        );

        // ---------------------------------------------------------------------
        // TEST 5 — password_hash is never returned in any response
        // ---------------------------------------------------------------------
        const hasHashInList = listRes.body?.users?.some((u) => u.password_hash !== undefined);
        const hasHashInSingle = singleRes.body?.user?.password_hash !== undefined;
        const hasHashInCreate = createRes.body?.user?.password_hash !== undefined;
        assert(
            "TEST 5 — password_hash is never returned in API responses",
            !hasHashInList && !hasHashInSingle && !hasHashInCreate,
            `hasHashInList: ${hasHashInList}, hasHashInSingle: ${hasHashInSingle}, hasHashInCreate: ${hasHashInCreate}`
        );

        // ---------------------------------------------------------------------
        // TEST 6 — ADMIN can update user information (PUT /api/users/:id)
        // ---------------------------------------------------------------------
        const updatedEmail = `updated_${Date.now()}@academic.test`;
        const updateInfoRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/users/${createdUserId}`,
            headers: adminHeaders,
            body: {
                email: updatedEmail,
                role: "STUDENT"
            }
        });
        assert(
            "TEST 6 — ADMIN can update user information",
            updateInfoRes.status === 200 &&
            updateInfoRes.body?.success === true &&
            updateInfoRes.body?.user?.email === updatedEmail &&
            updateInfoRes.body?.user?.role === "STUDENT" &&
            updateInfoRes.body?.user?.password_hash === undefined,
            `Status: ${updateInfoRes.status}, Body: ${JSON.stringify(updateInfoRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 7 — ADMIN can update a password (PUT /api/users/:id)
        // ---------------------------------------------------------------------
        const newPassword = "NewSecretPassword456!";
        const updatePassRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/users/${createdUserId}`,
            headers: adminHeaders,
            body: {
                password: newPassword
            }
        });
        const [updatedDbRows] = await db.query(
            "SELECT password_hash FROM users WHERE user_id = ?",
            [createdUserId]
        );
        const newStoredHash = updatedDbRows[0]?.password_hash;
        const newPasswordMatches = newStoredHash ? await bcrypt.compare(newPassword, newStoredHash) : false;
        assert(
            "TEST 7 — ADMIN can update a password",
            updatePassRes.status === 200 &&
            updatePassRes.body?.success === true &&
            newPasswordMatches &&
            updatePassRes.body?.user?.password_hash === undefined,
            `Status: ${updatePassRes.status}, password verified: ${newPasswordMatches}`
        );

        // ---------------------------------------------------------------------
        // TEST 8 — ADMIN can change ACTIVE/INACTIVE status (PATCH /api/users/:id/status)
        // ---------------------------------------------------------------------
        const patchStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/users/${createdUserId}/status`,
            headers: adminHeaders,
            body: {
                status: "INACTIVE"
            }
        });
        assert(
            "TEST 8 — ADMIN can change ACTIVE/INACTIVE status",
            patchStatusRes.status === 200 &&
            patchStatusRes.body?.success === true &&
            patchStatusRes.body?.user?.status === "INACTIVE" &&
            patchStatusRes.body?.user?.password_hash === undefined,
            `Status: ${patchStatusRes.status}, Body: ${JSON.stringify(patchStatusRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 9 — Duplicate email is rejected
        // ---------------------------------------------------------------------
        const dupRes = await makeRequest(port, {
            method: "POST",
            path: "/api/users",
            headers: adminHeaders,
            body: {
                email: testAdminEmail, // already in use
                password: "Password123!",
                role: "FACULTY",
                status: "ACTIVE"
            }
        });
        assert(
            "TEST 9 — Duplicate email is rejected",
            (dupRes.status === 409 || dupRes.status === 400) && dupRes.body?.success === false,
            `Status: ${dupRes.status}, Body: ${JSON.stringify(dupRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 10 — Invalid role is rejected
        // ---------------------------------------------------------------------
        const invalidRoleRes = await makeRequest(port, {
            method: "POST",
            path: "/api/users",
            headers: adminHeaders,
            body: {
                email: `invalid_role_${Date.now()}@academic.test`,
                password: "Password123!",
                role: "SUPERUSER",
                status: "ACTIVE"
            }
        });
        assert(
            "TEST 10 — Invalid role is rejected",
            invalidRoleRes.status === 400 && invalidRoleRes.body?.success === false,
            `Status: ${invalidRoleRes.status}, Body: ${JSON.stringify(invalidRoleRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 11 — Invalid status is rejected
        // ---------------------------------------------------------------------
        const invalidStatusRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/users/${createdUserId}/status`,
            headers: adminHeaders,
            body: {
                status: "SUSPENDED"
            }
        });
        assert(
            "TEST 11 — Invalid status is rejected",
            invalidStatusRes.status === 400 && invalidStatusRes.body?.success === false,
            `Status: ${invalidStatusRes.status}, Body: ${JSON.stringify(invalidStatusRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 12 — Invalid user ID is rejected
        // ---------------------------------------------------------------------
        const invalidIdRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users/not-a-number",
            headers: adminHeaders
        });
        assert(
            "TEST 12 — Invalid user ID is rejected",
            invalidIdRes.status === 400 && invalidIdRes.body?.success === false,
            `Status: ${invalidIdRes.status}, Body: ${JSON.stringify(invalidIdRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 13 — Nonexistent user returns appropriate error (404)
        // ---------------------------------------------------------------------
        const notFoundRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users/999999999",
            headers: adminHeaders
        });
        assert(
            "TEST 13 — Nonexistent user returns appropriate error (404)",
            notFoundRes.status === 404 && notFoundRes.body?.success === false,
            `Status: ${notFoundRes.status}, Body: ${JSON.stringify(notFoundRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 14 — Missing JWT returns 401
        // ---------------------------------------------------------------------
        const missingTokenRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users"
        });
        assert(
            "TEST 14 — Missing JWT returns 401 Unauthorized",
            missingTokenRes.status === 401 && missingTokenRes.body?.success === false,
            `Status: ${missingTokenRes.status}, Body: ${JSON.stringify(missingTokenRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 15 — Invalid JWT returns 401
        // ---------------------------------------------------------------------
        const invalidTokenRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: { Authorization: "Bearer this.is.an.invalid.token" }
        });
        assert(
            "TEST 15 — Invalid JWT returns 401 Unauthorized",
            invalidTokenRes.status === 401 && invalidTokenRes.body?.success === false,
            `Status: ${invalidTokenRes.status}, Body: ${JSON.stringify(invalidTokenRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 16 — FACULTY receives 403 Forbidden
        // ---------------------------------------------------------------------
        const facultyRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: facultyHeaders
        });
        assert(
            "TEST 16 — FACULTY receives 403 Forbidden",
            facultyRes.status === 403 && facultyRes.body?.success === false,
            `Status: ${facultyRes.status}, Body: ${JSON.stringify(facultyRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 17 — STUDENT receives 403 Forbidden
        // ---------------------------------------------------------------------
        const studentRes = await makeRequest(port, {
            method: "GET",
            path: "/api/users",
            headers: studentHeaders
        });
        assert(
            "TEST 17 — STUDENT receives 403 Forbidden",
            studentRes.status === 403 && studentRes.body?.success === false,
            `Status: ${studentRes.status}, Body: ${JSON.stringify(studentRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 18 — Last ACTIVE ADMIN cannot be disabled
        // ---------------------------------------------------------------------
        // Determine how many active admins exist
        const [activeAdminsBefore] = await db.query(
            "SELECT COUNT(*) AS count FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'"
        );
        const currentActiveAdminCount = activeAdminsBefore[0].count;

        // Ensure we test the exact scenario where only 1 active admin exists:
        // Temporarily set all other active admins to INACTIVE except one
        const [allActiveAdmins] = await db.query(
            "SELECT user_id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY user_id ASC"
        );

        // Keep the first active admin as the solitary active admin for this test
        const solitaryAdminId = allActiveAdmins[0].user_id;
        const otherActiveAdminIds = allActiveAdmins.slice(1).map((a) => a.user_id);

        if (otherActiveAdminIds.length > 0) {
            await db.query(
                `UPDATE users SET status = 'INACTIVE' WHERE user_id IN (${otherActiveAdminIds.join(",")})`
            );
        }

        // Now attempt to disable the solitary active admin via status patch
        const disableRes = await makeRequest(port, {
            method: "PATCH",
            path: `/api/users/${solitaryAdminId}/status`,
            headers: adminHeaders,
            body: { status: "INACTIVE" }
        });

        // Also attempt to demote via PUT
        const demoteRes = await makeRequest(port, {
            method: "PUT",
            path: `/api/users/${solitaryAdminId}`,
            headers: adminHeaders,
            body: { role: "STUDENT" }
        });

        // Restore other active admins to ACTIVE
        if (otherActiveAdminIds.length > 0) {
            await db.query(
                `UPDATE users SET status = 'ACTIVE' WHERE user_id IN (${otherActiveAdminIds.join(",")})`
            );
        }

        assert(
            "TEST 18 — Last ACTIVE ADMIN cannot be disabled or demoted",
            (disableRes.status === 409 || disableRes.status === 400) &&
            disableRes.body?.success === false &&
            (demoteRes.status === 409 || demoteRes.status === 400) &&
            demoteRes.body?.success === false,
            `Disable status: ${disableRes.status}, Demote status: ${demoteRes.status}`
        );

        // ---------------------------------------------------------------------
        // TEST 19 — Existing /api/auth/login still works
        // ---------------------------------------------------------------------
        const loginRes = await makeRequest(port, {
            method: "POST",
            path: "/api/auth/login",
            body: {
                email: testAdminEmail,
                password: testAdminPassword
            }
        });
        assert(
            "TEST 19 — Existing /api/auth/login still works",
            loginRes.status === 200 &&
            loginRes.body?.success === true &&
            typeof loginRes.body?.token === "string" &&
            loginRes.body?.user?.email === testAdminEmail,
            `Status: ${loginRes.status}, Body: ${JSON.stringify(loginRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 20 — Existing /api/auth/me still works
        // ---------------------------------------------------------------------
        const meRes = await makeRequest(port, {
            method: "GET",
            path: "/api/auth/me",
            headers: adminHeaders
        });
        assert(
            "TEST 20 — Existing /api/auth/me still works",
            meRes.status === 200 &&
            meRes.body?.success === true &&
            meRes.body?.user?.user_id === testAdminId &&
            meRes.body?.user?.role === "ADMIN",
            `Status: ${meRes.status}, Body: ${JSON.stringify(meRes.body)}`
        );

        // ---------------------------------------------------------------------
        // TEST 21 — Existing /api/test-db still works
        // ---------------------------------------------------------------------
        const dbTestRes = await makeRequest(port, {
            method: "GET",
            path: "/api/test-db"
        });
        assert(
            "TEST 21 — Existing /api/test-db still works",
            dbTestRes.status === 200 &&
            dbTestRes.body?.success === true &&
            dbTestRes.body?.data?.length > 0,
            `Status: ${dbTestRes.status}, Body: ${JSON.stringify(dbTestRes.body)}`
        );

    } catch (err) {
        console.error("[CRITICAL ERROR] Test suite encountered an exception:", err);
        failedCount++;
    } finally {
        // Safe Cleanup: Clean up only test records created by this test run
        if (testCreatedUserIds.length > 0) {
            try {
                await db.query(
                    `DELETE FROM users WHERE user_id IN (${testCreatedUserIds.join(",")})`
                );
            } catch (cleanupErr) {
                console.error("Cleanup error:", cleanupErr.message);
            }
        }

        // Close server and database pool
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        await db.end();

        console.log("==================================================");
        console.log(`PHASE 2 TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED`);
        console.log("==================================================");

        if (failedCount > 0) {
            process.exit(1);
        } else {
            process.exit(0);
        }
    }
};

runAllPhase2Tests();
