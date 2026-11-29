/**
 * Academic Administration System
 * Faculty Portal - Notifications Controller (Phase 20.9)
 *
 * READ-ONLY page displaying system notifications and announcements accessible
 * to the authenticated FACULTY member.
 *
 * Security Architecture:
 *   The backend (notificationService.js, getAllNotifications) enforces server-side
 *   recipient scoping for FACULTY-authenticated requests:
 *     (n.recipient_user_id = user_id OR n.target_role = 'FACULTY'
 *      OR (n.target_role IS NULL AND n.recipient_user_id IS NULL)
 *      OR n.created_by = user_id)
 *
 * Features:
 *   1. Authenticate user via auth.guardPage(["FACULTY"])
 *   2. GET /api/notifications — retrieve scoped notifications
 *   3. Summary statistics calculation (Total, Active, Broadcasts, Direct, Sent)
 *   4. Client-side filtering by Scope (Direct, Faculty Broadcast, Global, Sent) & Status (Active, Inactive, Expired)
 *   5. Real-time search across Title, Message, and Sender
 *   6. Read-only: No POST, PUT, PATCH, or DELETE requests exist in this file
 */

"use strict";

let state = {
    currentUser: null,
    notifications: [],
    scopeFilter: "",
    statusFilter: "",
    searchQuery: ""
};

document.addEventListener("DOMContentLoaded", async () => {
    // ── 1. Guard — enforce FACULTY role ──────────────────────────────────────
    const currentUser = await auth.guardPage(["FACULTY"]);
    if (!currentUser) return; // Guard redirected
    state.currentUser = currentUser;

    // ── 2. Show user email in sidebar footer ─────────────────────────────────
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // ── 3. Event listeners for filters & search ───────────────────────────────
    const scopeSelect = document.getElementById("filter-scope");
    if (scopeSelect) {
        scopeSelect.addEventListener("change", (e) => {
            state.scopeFilter = e.target.value;
            renderFilteredNotifications();
        });
    }

    const statusSelect = document.getElementById("filter-status");
    if (statusSelect) {
        statusSelect.addEventListener("change", (e) => {
            state.statusFilter = e.target.value;
            renderFilteredNotifications();
        });
    }

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            state.searchQuery = (e.target.value || "").trim().toLowerCase();
            renderFilteredNotifications();
        });
    }

    // ── 4. Fetch notifications ───────────────────────────────────────────────
    await loadFacultyNotifications();
});

/**
 * Fetch notifications safely using backend recipient scoping
 */
async function loadFacultyNotifications() {
    const containerId = "notifications-table-container";
    showLoading(containerId);

    try {
        const response = await api.get("/notifications");

        if (!response.ok) {
            resetStats();
            showEmptyState(containerId, getErrorMessage(response));
            updateRecordBadge(0);
            return;
        }

        state.notifications = response.data?.notifications || [];

        // Calculate summary statistics
        const total = state.notifications.length;
        const now = new Date();

        const activeCount = state.notifications.filter(n => {
            const isAct = n.status === "ACTIVE";
            const notExp = !n.expires_at || new Date(n.expires_at) > now;
            return isAct && notExp;
        }).length;

        const facultyBroadcastCount = state.notifications.filter(n => n.target_role === "FACULTY").length;
        const directCount = state.notifications.filter(n => n.recipient_user_id === state.currentUser.user_id).length;
        const sentCount = state.notifications.filter(n => n.created_by === state.currentUser.user_id).length;

        setStatText("stat-total-count", total);
        setStatText("stat-active-count", activeCount);
        setStatText("stat-faculty-broadcast-count", facultyBroadcastCount);
        setStatText("stat-direct-count", directCount);
        setStatText("stat-sent-count", sentCount);

        if (total === 0) {
            showEmptyState(containerId, "No notifications found.");
            updateRecordBadge(0);
            return;
        }

        renderFilteredNotifications();
    } catch (err) {
        console.error("loadFacultyNotifications error:", err);
        resetStats();
        showEmptyState(containerId, "An error occurred while loading notifications.");
    }
}

/**
 * Filter notifications by scope, status, and search query, then render table.
 */
function renderFilteredNotifications() {
    const containerId = "notifications-table-container";
    const now = new Date();

    let filtered = state.notifications.slice();

    // 1. Filter by Scope
    if (state.scopeFilter) {
        switch (state.scopeFilter) {
            case "DIRECT":
                filtered = filtered.filter(n => n.recipient_user_id === state.currentUser.user_id);
                break;
            case "FACULTY":
                filtered = filtered.filter(n => n.target_role === "FACULTY");
                break;
            case "GLOBAL":
                filtered = filtered.filter(n => !n.target_role && !n.recipient_user_id);
                break;
            case "SENT":
                filtered = filtered.filter(n => n.created_by === state.currentUser.user_id);
                break;
        }
    }

    // 2. Filter by Status
    if (state.statusFilter) {
        switch (state.statusFilter) {
            case "ACTIVE":
                filtered = filtered.filter(n => n.status === "ACTIVE" && (!n.expires_at || new Date(n.expires_at) > now));
                break;
            case "INACTIVE":
                filtered = filtered.filter(n => n.status === "INACTIVE");
                break;
            case "EXPIRED":
                filtered = filtered.filter(n => n.expires_at && new Date(n.expires_at) <= now);
                break;
        }
    }

    // 3. Filter by Search Query
    if (state.searchQuery) {
        const q = state.searchQuery;
        filtered = filtered.filter(n => {
            const title   = (n.title || "").toLowerCase();
            const message = (n.message || "").toLowerCase();
            const sender  = (n.creator_email || "").toLowerCase();
            const role    = (n.creator_role || "").toLowerCase();
            return title.includes(q) || message.includes(q) || sender.includes(q) || role.includes(q);
        });
    }

    updateRecordBadge(filtered.length);

    if (filtered.length === 0) {
        showEmptyState(containerId, "No notifications match your selected filters.");
        return;
    }

    // Sort by notification_id DESC (newest first)
    filtered.sort((a, b) => (b.notification_id || 0) - (a.notification_id || 0));

    const columns = [
        {
            key: "title",
            label: "Title & Scope",
            render: (val, row) => {
                const titleStr = escapeHtml(val || "—");
                let scopeBadge = "";
                if (row.created_by === state.currentUser.user_id) {
                    scopeBadge = `<span class="badge bg-info text-dark ms-1">Sent by Me</span>`;
                } else if (row.recipient_user_id === state.currentUser.user_id) {
                    scopeBadge = `<span class="badge bg-primary ms-1">Direct Message</span>`;
                } else if (row.target_role === "FACULTY") {
                    scopeBadge = `<span class="badge bg-purple text-dark border ms-1" style="background-color:#e2d9f3;">Faculty Broadcast</span>`;
                } else {
                    scopeBadge = `<span class="badge bg-secondary ms-1">Global Broadcast</span>`;
                }
                return `<div><span class="fw-bold">${titleStr}</span> ${scopeBadge}</div>`;
            }
        },
        {
            key: "message",
            label: "Message",
            render: (val) => `<div class="small text-secondary" style="max-width: 380px; white-space: normal;">${escapeHtml(val || "—")}</div>`
        },
        {
            key: "creator_email",
            label: "Sender",
            render: (val, row) => {
                const email = escapeHtml(val || "System");
                const role  = row.creator_role ? `<br><small class="text-muted font-monospace">${escapeHtml(row.creator_role)}</small>` : "";
                return `<div><span class="fw-semibold small">${email}</span>${role}</div>`;
            }
        },
        {
            key: "created_at",
            label: "Created Date",
            render: (val) => `<span class="small font-monospace">${formatDateTime(val)}</span>`
        },
        {
            key: "expires_at",
            label: "Expires Date",
            render: (val) => {
                if (!val) return `<span class="small text-muted">No Expiry</span>`;
                const isExp = new Date(val) <= now;
                const cls = isExp ? "text-danger fw-bold" : "font-monospace";
                return `<span class="small ${cls}">${formatDateTime(val)}</span>`;
            }
        },
        {
            key: "status",
            label: "Status",
            render: (val, row) => {
                const isExp = row.expires_at && new Date(row.expires_at) <= now;
                if (isExp) {
                    return `<span class="badge bg-danger">EXPIRED</span>`;
                }
                const isAct = (val || "").toUpperCase() === "ACTIVE";
                const badgeClass = isAct ? "bg-success" : "bg-secondary";
                return `<span class="badge ${badgeClass}">${escapeHtml(val || "—")}</span>`;
            }
        }
    ];

    renderTable(containerId, columns, filtered);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Format YYYY-MM-DD HH:mm:ss to locale string
 * @param {string} dateStr
 * @returns {string}
 */
function formatDateTime(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    });
}

/**
 * Reset all summary stat cards to 0.
 */
function resetStats() {
    setStatText("stat-total-count", 0);
    setStatText("stat-active-count", 0);
    setStatText("stat-faculty-broadcast-count", 0);
    setStatText("stat-direct-count", 0);
    setStatText("stat-sent-count", 0);
}

/**
 * Safely set textContent of an element by ID.
 * @param {string} id
 * @param {string|number} value
 */
function setStatText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}

/**
 * Update record count badge.
 * @param {number} count
 */
function updateRecordBadge(count) {
    const badgeEl = document.getElementById("record-count-badge");
    if (badgeEl) badgeEl.textContent = `${count} record${count === 1 ? "" : "s"}`;
}

/**
 * Escape HTML special characters to prevent XSS.
 * @param {*} str
 * @returns {string}
 */
function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
