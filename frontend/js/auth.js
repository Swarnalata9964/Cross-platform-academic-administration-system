/**
 * Academic Administration System
 * Authentication Service
 *
 * Manages login, logout, session state, page guards, and role-based redirects.
 * Token is stored in localStorage under "ams_token".
 * User object is stored in localStorage under "ams_user".
 *
 * Security note: localStorage is accessible to JS on the same origin.
 * The backend remains the authoritative authorization layer.
 * Frontend guards are UX helpers, not security boundaries.
 */

const AUTH_TOKEN_KEY = "ams_token";
const AUTH_USER_KEY  = "ams_user";

// Maps role strings to their dashboard paths (relative to frontend root)
const ROLE_DASHBOARDS = {
    ADMIN:   "admin/dashboard.html",
    FACULTY: "faculty/dashboard.html",
    STUDENT: "student/dashboard.html"
};

/**
 * Determine how many directory levels deep the current page is
 * (e.g. admin/dashboard.html is 1 level deep → prefix = "../")
 * @returns {string} relative prefix to reach frontend root
 */
function _rootPrefix() {
    const parts = window.location.pathname.split("/").filter(Boolean);
    // Count path segments after the project root (admin/, faculty/, student/)
    // We check if the second-to-last segment is a role folder
    const roleFolders = ["admin", "faculty", "student"];
    const depth = roleFolders.some(f => parts.includes(f)) ? 1 : 0;
    return depth > 0 ? "../" : "";
}

const auth = {
    _loggingOut: false,

    /**
     * Store token and user after a successful login.
     * @param {string} token
     * @param {Object} user  - { user_id, email, role, status }
     */
    setSession(token, user) {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    },

    /**
     * Retrieve the stored JWT token string, or null if not present.
     * @returns {string|null}
     */
    getToken() {
        return localStorage.getItem(AUTH_TOKEN_KEY);
    },

    /**
     * Retrieve the stored user object, or null if not present.
     * @returns {Object|null}  { user_id, email, role, status }
     */
    getUser() {
        try {
            const raw = localStorage.getItem(AUTH_USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },

    /**
     * Clear session and redirect to login page.
     * Calls backend POST /api/auth/logout to invalidate the JWT server-side,
     * then clears local session storage and redirects to login.
     * Unconditionally clears local data and redirects even if server revocation fails.
     */
    async logout() {
        // Prevent concurrent duplicate logout invocations and race conditions
        if (this._loggingOut) {
            return;
        }
        this._loggingOut = true;

        // Provide immediate visual feedback and prevent repeated clicks
        if (typeof document !== "undefined") {
            const logoutBtns = document.querySelectorAll("#logout-btn, .logout-btn");
            logoutBtns.forEach((btn) => {
                btn.disabled = true;
                btn.textContent = "Signing out...";
            });
        }

        try {
            const token = this.getToken();
            if (token && typeof api !== "undefined" && typeof api.post === "function") {
                // Call backend logout endpoint using currently authenticated token
                const result = await api.post("/auth/logout", {});
                if (!result.ok) {
                    // Safe error logging: never display token, token hash, or credentials
                    console.warn(
                        "Server-side token revocation failed (local session will still be cleared):",
                        result.data?.message || "Status " + result.status
                    );
                }
            }
        } catch (error) {
            // Network failure or unexpected exception during revocation call
            console.warn(
                "Network error during server-side logout (local session will still be cleared):",
                error.message
            );
        } finally {
            // Ensure local token and user data are cleared even if server request fails
            localStorage.removeItem(AUTH_TOKEN_KEY);
            localStorage.removeItem(AUTH_USER_KEY);
            this._loggingOut = false;

            // Redirect to login page
            const prefix = _rootPrefix();
            window.location.href = prefix + "login.html";
        }
    },

    /**
     * Submit login credentials to the backend.
     * On success: stores token + user and redirects to role dashboard.
     * On failure: returns an error message string.
     *
     * @param {string} email
     * @param {string} password
     * @returns {Promise<{success: boolean, message?: string}>}
     */
    async login(email, password) {
        const result = await api.post("/auth/login", { email, password }, true /* skipAuth */);

        if (!result.ok) {
            return { success: false, message: api.getErrorMessage(result) };
        }

        const { token, user } = result.data;
        if (!token || !user || !user.role) {
            return { success: false, message: "Unexpected login response. Please try again." };
        }

        this.setSession(token, user);

        // Redirect to role dashboard
        const dashboard = ROLE_DASHBOARDS[user.role];
        if (!dashboard) {
            return { success: false, message: "Unrecognized account role: " + user.role };
        }

        window.location.href = dashboard;
        return { success: true };
    },

    /**
     * Protect a page: verify the stored token is still valid with the backend
     * and that the user's role is permitted.
     *
     * Usage at the top of each protected page script:
     *   const user = await auth.guardPage(["ADMIN"]);
     *   // user is null if redirect happened
     *
     * @param {string[]} allowedRoles  - e.g. ["ADMIN"] or ["FACULTY"] or ["STUDENT"]
     * @returns {Promise<Object|null>}  - user object if allowed, null if redirected
     */
    async guardPage(allowedRoles = []) {
        const token = this.getToken();
        const prefix = _rootPrefix();

        if (!token) {
            window.location.href = prefix + "login.html";
            return null;
        }

        // Verify token is still valid with backend
        const result = await api.get("/auth/me");

        if (!result.ok || !result.data || !result.data.user) {
            // Token invalid or expired
            localStorage.removeItem(AUTH_TOKEN_KEY);
            localStorage.removeItem(AUTH_USER_KEY);
            window.location.href = prefix + "login.html";
            return null;
        }

        const user = result.data.user;

        // Update stored user with fresh data from server
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));

        // Check role
        if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
            // Wrong role — redirect to the correct dashboard for this user
            const correctDashboard = ROLE_DASHBOARDS[user.role];
            if (correctDashboard) {
                window.location.href = prefix + correctDashboard;
            } else {
                window.location.href = prefix + "login.html";
            }
            return null;
        }

        return user;
    },

    /**
     * If a user is already authenticated, redirect them away from public pages
     * (index.html, login.html) to their role dashboard.
     * Call this on public pages only.
     */
    redirectIfAuthenticated() {
        const token = this.getToken();
        const user  = this.getUser();
        if (token && user && user.role) {
            const dashboard = ROLE_DASHBOARDS[user.role];
            if (dashboard) {
                window.location.href = dashboard;
            }
        }
    }
};
