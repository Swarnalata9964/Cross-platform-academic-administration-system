/**
 * Academic Administration System
 * API Client — Shared Fetch Wrapper
 *
 * Provides GET/POST/PUT/PATCH/DELETE helpers with:
 *   - Automatic Authorization: Bearer <token> injection
 *   - Uniform JSON response parsing
 *   - Consistent error objects returned to callers
 *   - 401 auto-redirect to login
 */

// API Base URL resolution:
// 1. Explicit global override configured before api.js loads (e.g. window.__AMS_API_BASE_URL__)
// 2. Local development on approved dev ports (3000, 5500, 5501) on localhost / 127.0.0.1
// 3. Relative /api default for production behind reverse proxy (e.g. Nginx)
const API_BASE_URL = (() => {
    if (typeof window !== "undefined" && window.__AMS_API_BASE_URL__) {
        return String(window.__AMS_API_BASE_URL__).replace(/\/+$/, "");
    }
    if (typeof window !== "undefined" && window.location) {
        const hostname = window.location.hostname;
        const port = window.location.port;
        const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";
        const isDevPort = port === "3000" || port === "5500" || port === "5501";
        if (isLocalHost && isDevPort) {
            return "http://localhost:5000/api";
        }
    }
    return "/api";
})();

/**
 * Core fetch wrapper.
 * Returns: { ok: boolean, status: number, data: object }
 * On network failure returns: { ok: false, status: 0, data: { success: false, message: "..." } }
 *
 * @param {string} endpoint  - API path, e.g. "/auth/login"
 * @param {Object} options
 * @param {string} [options.method="GET"]
 * @param {Object|null} [options.body=null]
 * @param {boolean} [options.skipAuth=false]  - Skip token injection (e.g. public login endpoint)
 * @returns {Promise<{ok: boolean, status: number, data: object}>}
 */
async function apiRequest(endpoint, { method = "GET", body = null, skipAuth = false } = {}) {
    const headers = { "Content-Type": "application/json" };

    if (!skipAuth) {
        const token = localStorage.getItem("ams_token");
        if (token) {
            headers["Authorization"] = "Bearer " + token;
        }
    }

    const fetchOptions = { method, headers };
    if (body !== null && body !== undefined) {
        fetchOptions.body = JSON.stringify(body);
    }

    let response;
    try {
        response = await fetch(API_BASE_URL + endpoint, fetchOptions);
    } catch (networkError) {
        // Network failure — server unreachable
        return {
            ok: false,
            status: 0,
            data: {
                success: false,
                message: "Cannot connect to server. Please check your connection and ensure the backend is running."
            }
        };
    }

    let data;
    try {
        data = await response.json();
    } catch {
        data = { success: false, message: "Unexpected server response. Please try again." };
    }

    // 401 — token expired or invalid; clear session and redirect to login (skip for unauthenticated requests like login)
    if (!skipAuth && response.status === 401) {
        localStorage.removeItem("ams_token");
        localStorage.removeItem("ams_user");
        // Determine path to login relative to current page depth
        const parts = window.location.pathname.split("/").filter(Boolean);
        const roleFolders = ["admin", "faculty", "student"];
        const prefix = roleFolders.some(f => parts.includes(f)) ? "../" : "";
        window.location.href = prefix + "login.html";
        return { ok: false, status: 401, data };
    }

    return { ok: response.ok, status: response.status, data };
}

/**
 * Interpret API result into a user-friendly message for non-success statuses.
 * @param {Object} result - Result from apiRequest
 * @returns {string}
 */
function getErrorMessage(result) {
    if (result.status === 0) return result.data.message;
    if (result.data && result.data.message) return result.data.message;
    switch (result.status) {
        case 400: return "Invalid request. Please check your input.";
        case 401: return "Session expired. Please sign in again.";
        case 403: return "You do not have permission to perform this action.";
        case 404: return "The requested record was not found.";
        case 409: return "A conflict occurred. The record may already exist.";
        case 500: return "An internal server error occurred. Please try again later.";
        default:  return "An unexpected error occurred.";
    }
}

// Convenience methods
const api = {
    get:    (endpoint)       => apiRequest(endpoint, { method: "GET" }),
    post:   (endpoint, body = {}, skipAuth = false) => apiRequest(endpoint, { method: "POST", body, skipAuth }),
    put:    (endpoint, body) => apiRequest(endpoint, { method: "PUT", body }),
    patch:  (endpoint, body) => apiRequest(endpoint, { method: "PATCH", body }),
    delete: (endpoint)       => apiRequest(endpoint, { method: "DELETE" }),
    getErrorMessage
};
