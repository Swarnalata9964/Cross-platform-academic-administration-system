/**
 * Academic Administration System
 * TASK-33-03: Frontend Password Reset Verification Suite
 */

const fs = require("fs");
const path = require("path");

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

const run = () => {
    console.log("============================================================");
    console.log("TASK-33-03: Password Reset Frontend Verification");
    console.log("============================================================");

    const loginHtml = fs.readFileSync(path.resolve(__dirname, "../../frontend/login.html"), "utf8");
    const forgotHtml = fs.readFileSync(path.resolve(__dirname, "../../frontend/forgot-password.html"), "utf8");
    const resetHtml = fs.readFileSync(path.resolve(__dirname, "../../frontend/reset-password.html"), "utf8");

    // 1. login.html checks
    assert("1.1 login.html contains link to forgot-password.html",
        loginHtml.includes('href="forgot-password.html"'));
    assert("1.2 login.html contains Forgot password? label",
        loginHtml.includes("Forgot password?"));

    // 2. forgot-password.html checks
    assert("2.1 forgot-password.html has institutional branding and title",
        forgotHtml.includes("Reset Password") && forgotHtml.includes("Academic Administration System"));
    assert("2.2 forgot-password.html contains email input with required and autocomplete",
        forgotHtml.includes('type="email"') && forgotHtml.includes('name="email"') && forgotHtml.includes('autocomplete="email"'));
    assert("2.3 forgot-password.html includes generic anti-enumeration success message",
        forgotHtml.includes("If an account with that email address exists, a password reset link has been sent to it."));
    assert("2.4 forgot-password.html mentions 15-minute link expiration",
        forgotHtml.includes("15 minutes"));
    assert("2.5 forgot-password.html submits to /auth/forgot-password via api.post",
        forgotHtml.includes('/auth/forgot-password'));
    assert("2.6 forgot-password.html links back to login.html",
        forgotHtml.includes('href="login.html"'));

    // 3. reset-password.html security & functionality checks
    assert("3.1 reset-password.html contains meta referrer no-referrer",
        resetHtml.includes('<meta name="referrer" content="no-referrer">'));
    assert("3.2 reset-password.html extracts token from window.location.hash (#token=...)",
        resetHtml.includes("location.hash") && resetHtml.includes("params.get(\"token\")"));
    assert("3.3 reset-password.html immediately strips token via window.history.replaceState",
        resetHtml.includes("history.replaceState"));
    assert("3.4 reset-password.html validates token format (64-char hex)",
        resetHtml.includes("[0-9a-f]{64}"));
    assert("3.5 reset-password.html calls /auth/verify-reset-token to pre-validate link",
        resetHtml.includes("/auth/verify-reset-token"));
    assert("3.6 reset-password.html has invalid/expired state linking to forgot-password.html",
        resetHtml.includes('href="forgot-password.html"'));
    assert("3.7 reset-password.html enforces minimum 10 characters policy",
        resetHtml.includes("Minimum 10 characters") && resetHtml.includes("codePoints < 10"));
    assert("3.8 reset-password.html checks 72-byte bcrypt limit",
        resetHtml.includes("72 bytes") && resetHtml.includes("bytes > 72"));
    assert("3.9 reset-password.html checks passwords match",
        resetHtml.includes("passwords do not match") || resetHtml.includes("Passwords do not match"));
    assert("3.10 reset-password.html submits to /auth/reset-password",
        resetHtml.includes("/auth/reset-password"));
    assert("3.11 reset-password.html never saves token to localStorage or sessionStorage",
        !resetHtml.includes('localStorage.setItem("token"') &&
        !resetHtml.includes('localStorage.setItem("ams_reset_token"') &&
        !resetHtml.includes('sessionStorage.setItem'));
    assert("3.12 reset-password.html has success state with link to login.html",
        resetHtml.includes('href="login.html"') && resetHtml.includes("Password Reset Complete"));

    console.log("\n============================================================");
    console.log(`TEST RESULTS: ${passedTests.length} PASSED, ${failedTests.length} FAILED`);
    console.log("============================================================");

    if (failedTests.length > 0) {
        process.exit(1);
    } else {
        console.log("ALL TASK-33-03 FRONTEND VERIFICATIONS PASSED!");
        process.exit(0);
    }
};

run();

