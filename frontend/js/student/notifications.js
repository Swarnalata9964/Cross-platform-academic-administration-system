/**
 * Academic Administration System
 * Student Portal - Notifications Module (Phase 19.8)
 *
 * READ-ONLY interface for authenticated STUDENT users to view their notifications.
 * Uses GET /api/notifications — server-side scoped to the student's own identity,
 * student role-broadcasts, and global announcements.
 *
 * Confirmed response fields (from notificationService.js):
 *   notification_id, created_by, target_role, recipient_user_id,
 *   title, message, created_at, expires_at, status,
 *   creator_email, creator_role, recipient_email, recipient_role
 */

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce Student Role Access
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Set User Email in Sidebar Footer
    const userEmailEl = document.getElementById("user-display-email");
    if (userEmailEl) userEmailEl.textContent = currentUser.email;

    let allNotifications = [];

    // DOM Elements
    const statusSelect = document.getElementById("filter-status");
    const activeOnlyCheck = document.getElementById("filter-active-only");
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("btn-clear-filters");
    const countBadge = document.getElementById("notifications-count-badge");
    const tableContainerId = "notifications-table-container";

    /**
     * Format an ISO / MySQL date-time string to a readable local format.
     * Returns "—" if value is absent.
     * @param {string|null} dateStr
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
     * Escape HTML special characters.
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

    /**
     * Determine notification audience label for display.
     * Mirrors server-side logic: recipient > role-broadcast > global.
     * @param {Object} n
     * @returns {string} HTML string
     */
    function audienceLabel(n) {
        if (n.recipient_user_id) {
            const email = n.recipient_email ? escapeHtml(n.recipient_email) : `User #${n.recipient_user_id}`;
            return `<span class="badge bg-info text-dark border small">👤 Personal</span>`;
        }
        if (n.target_role === "STUDENT") {
            return `<span class="badge bg-primary border small">🎓 All Students</span>`;
        }
        if (n.target_role === "FACULTY") {
            return `<span class="badge bg-secondary border small">👩‍🏫 Faculty</span>`;
        }
        if (n.target_role === "ADMIN") {
            return `<span class="badge bg-danger border small">🔑 Admin</span>`;
        }
        // Both target_role and recipient_user_id are null → global broadcast
        return `<span class="badge bg-warning text-dark border small">🌐 Global</span>`;
    }

    /**
     * Fetch notifications from backend.
     * Only sends filters that are actually set — never overrides recipient_user_id.
     * Server automatically scopes results to the logged-in student.
     */
    async function fetchNotifications() {
        showLoading(tableContainerId);

        try {
            const params = new URLSearchParams();

            const statusFilter = statusSelect ? statusSelect.value.trim() : "";
            const activeOnly = activeOnlyCheck ? activeOnlyCheck.checked : false;

            if (statusFilter) params.append("status", statusFilter);
            if (activeOnly) params.append("active_only", "true");

            const queryString = params.toString();
            const queryPath = `/notifications${queryString ? `?${queryString}` : ""}`;

            const response = await api.get(queryPath);

            if (response && response.ok && response.data?.success) {
                allNotifications = Array.isArray(response.data.notifications) ? response.data.notifications : [];
                applyClientFilterAndRender();
            } else {
                hideLoading(tableContainerId);
                const msg = api.getErrorMessage(response) || "Failed to load notifications.";
                showAlert(msg, "error");
                showEmptyState(tableContainerId, msg);
            }
        } catch (error) {
            hideLoading(tableContainerId);
            console.error("fetchNotifications error:", error);
            const msg = error.message || "An error occurred while loading notifications.";
            showAlert(msg, "error");
            showEmptyState(tableContainerId, msg);
        }
    }

    /**
     * Apply client-side search across title, message, creator email.
     * Then sort newest first (created_at descending).
     */
    function applyClientFilterAndRender() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

        let filtered = allNotifications;

        if (query) {
            filtered = allNotifications.filter(n => {
                const title = (n.title || "").toLowerCase();
                const message = (n.message || "").toLowerCase();
                const creator = (n.creator_email || "").toLowerCase();
                const targetRole = (n.target_role || "").toLowerCase();

                return title.includes(query) ||
                       message.includes(query) ||
                       creator.includes(query) ||
                       targetRole.includes(query);
            });
        }

        // Sort newest first
        filtered = filtered.slice().sort((a, b) => {
            const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
            const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
            return dateB - dateA;
        });

        renderNotifications(filtered);
    }

    /**
     * Render notifications data table.
     */
    function renderNotifications(data) {
        if (countBadge) {
            countBadge.textContent = `${data.length} ${data.length === 1 ? "Notification" : "Notifications"}`;
        }

        if (!data || data.length === 0) {
            showEmptyState(tableContainerId, "No notifications found.");
            return;
        }

        const columns = [
            {
                key: "notification_id",
                label: "ID",
                render: (val) => `<span class="fw-semibold font-monospace small">#${val}</span>`
            },
            {
                key: "title",
                label: "Title",
                render: (val) => `<span class="fw-bold">${escapeHtml(val || "—")}</span>`
            },
            {
                key: "message",
                label: "Message",
                render: (val) => {
                    const escaped = escapeHtml(val || "—");
                    // Truncate long messages in table view
                    if (escaped.length > 120) {
                        return `<span title="${escaped}">${escaped.substring(0, 120)}&hellip;</span>`;
                    }
                    return `<span>${escaped}</span>`;
                }
            },
            {
                key: "target_role",
                label: "Audience",
                render: (val, row) => audienceLabel(row)
            },
            {
                key: "creator_email",
                label: "Sent By",
                render: (val, row) => {
                    const email = escapeHtml(val || "—");
                    const role = row.creator_role ? `<br><small class="text-muted font-monospace">${escapeHtml(row.creator_role)}</small>` : "";
                    return `<div>${email}${role}</div>`;
                }
            },
            {
                key: "created_at",
                label: "Sent On",
                render: (val) => `<span class="small text-secondary">${formatDateTime(val)}</span>`
            },
            {
                key: "expires_at",
                label: "Expires",
                render: (val) => {
                    if (!val) return `<span class="text-muted small">—</span>`;
                    const d = new Date(val);
                    const isExpired = !isNaN(d.getTime()) && d < new Date();
                    const formatted = formatDateTime(val);
                    if (isExpired) {
                        return `<span class="text-danger small" title="Expired">${formatted} ⚠️</span>`;
                    }
                    return `<span class="small text-secondary">${formatted}</span>`;
                }
            },
            {
                key: "status",
                label: "Status",
                render: (val) => setBadge(val)
            }
        ];

        renderTable(tableContainerId, columns, data);
    }

    // ─── Event Listeners ─────────────────────────────────────────────────────

    if (statusSelect) {
        statusSelect.addEventListener("change", () => {
            fetchNotifications();
        });
    }

    if (activeOnlyCheck) {
        activeOnlyCheck.addEventListener("change", () => {
            fetchNotifications();
        });
    }

    if (searchInput) {
        searchInput.addEventListener("input", () => {
            applyClientFilterAndRender();
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            if (statusSelect) statusSelect.value = "";
            if (activeOnlyCheck) activeOnlyCheck.checked = false;
            if (searchInput) searchInput.value = "";
            fetchNotifications();
        });
    }

    // ─── Initial Load ─────────────────────────────────────────────────────────
    await fetchNotifications();
});
