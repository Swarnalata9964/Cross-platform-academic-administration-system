/**
 * Academic Administration System
 * Admin Notifications Management Script (Phase 18.4.2)
 *
 * API contract (verified from backend):
 *   GET   /api/notifications            - list with 6 supported filters
 *   GET   /api/notifications/:id        - single record
 *   POST  /api/notifications            - create notification
 *   PUT   /api/notifications/:id        - update notification
 *   PATCH /api/notifications/:id/status - toggle status (ACTIVE / INACTIVE)
 *
 * Supported GET query params:
 *   target_role, recipient_user_id, created_by, status, active_only, search
 *
 * Valid target roles:
 *   ADMIN, FACULTY, STUDENT (or null for Global / User Direct)
 *
 * Valid statuses:
 *   ACTIVE, INACTIVE
 *
 * Returned fields (from notificationService buildNotificationSelectSQL):
 *   notification_id, created_by, target_role, recipient_user_id, title, message,
 *   created_at, expires_at, status, creator_email, creator_role, recipient_email, recipient_role
 */

let allNotifications = [];
let allUsers = [];
let notifBsModal = null;

/** Debounce helper for text search input */
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("notif-modal");
    if (modalEl) notifBsModal = new bootstrap.Modal(modalEl);

    // Event Listeners: Target type radio toggles
    document.querySelectorAll("input[name='target-type']").forEach(radio => {
        radio.addEventListener("change", handleTargetTypeChange);
    });

    // Event Listeners: Buttons & Form
    document.getElementById("open-create-notif-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("notif-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("notif-search-input")?.addEventListener("input", debounce(() => loadNotifications(), 500));

    // Event Listeners: Filters
    document.getElementById("notif-target-role-filter")?.addEventListener("change", () => loadNotifications());
    document.getElementById("notif-recipient-filter")?.addEventListener("change", () => loadNotifications());
    document.getElementById("notif-creator-filter")?.addEventListener("change", () => loadNotifications());
    document.getElementById("notif-status-filter")?.addEventListener("change", () => loadNotifications());
    document.getElementById("notif-active-only-filter")?.addEventListener("change", () => loadNotifications());

    // Clear filters button
    document.getElementById("notif-clear-filters-btn")?.addEventListener("click", clearFilters);

    // Load master data dropdowns and then load table
    await loadUsersDropdown();
    await loadNotifications();
});

/**
 * Handle Target Audience Type Radio change in Modal Form.
 * Guarantees mutual exclusivity of target_role and recipient_user_id.
 */
function handleTargetTypeChange() {
    const selectedType = document.querySelector("input[name='target-type']:checked")?.value || "GLOBAL";
    const roleGroup = document.getElementById("notif-role-group");
    const userGroup = document.getElementById("notif-user-group");

    const roleSelect = document.getElementById("notif-target-role-input");
    const userSelect = document.getElementById("notif-recipient-input");

    if (selectedType === "ROLE") {
        if (roleGroup) roleGroup.classList.remove("d-none");
        if (userGroup) userGroup.classList.add("d-none");
        if (userSelect) userSelect.value = "";
    } else if (selectedType === "USER") {
        if (userGroup) userGroup.classList.remove("d-none");
        if (roleGroup) roleGroup.classList.add("d-none");
        if (roleSelect) roleSelect.value = "";
    } else { // GLOBAL
        if (roleGroup) roleGroup.classList.add("d-none");
        if (userGroup) userGroup.classList.add("d-none");
        if (roleSelect) roleSelect.value = "";
        if (userSelect) userSelect.value = "";
    }
}

/**
 * Fetch users list for recipient and creator dropdowns.
 * Uses GET /api/users
 */
async function loadUsersDropdown() {
    try {
        const res = await api.get("/users");
        if (res.ok && res.data) {
            allUsers = res.data.users || res.data.data || [];

            // Filter dropdown: Recipient
            const recipientFilter = document.getElementById("notif-recipient-filter");
            if (recipientFilter) {
                recipientFilter.innerHTML = '<option value="">All Recipients</option>';
                allUsers.forEach(u => {
                    const opt = document.createElement("option");
                    opt.value = u.user_id;
                    opt.textContent = `${u.email} [${u.role}]`;
                    recipientFilter.appendChild(opt);
                });
            }

            // Filter dropdown: Creator
            const creatorFilter = document.getElementById("notif-creator-filter");
            if (creatorFilter) {
                creatorFilter.innerHTML = '<option value="">All Creators</option>';
                allUsers.forEach(u => {
                    const opt = document.createElement("option");
                    opt.value = u.user_id;
                    opt.textContent = `${u.email} [${u.role}]`;
                    creatorFilter.appendChild(opt);
                });
            }

            // Form dropdown: Recipient
            const recipientFormSelect = document.getElementById("notif-recipient-input");
            if (recipientFormSelect) {
                recipientFormSelect.innerHTML = '<option value="">Select User...</option>';
                allUsers.forEach(u => {
                    const opt = document.createElement("option");
                    opt.value = u.user_id;
                    opt.textContent = `${u.email} (${u.role})`;
                    recipientFormSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load users dropdown");
    }
}

/**
 * Fetch all notifications using all 6 backend-supported GET filters.
 */
async function loadNotifications() {
    showLoading("notifications-table-container");
    try {
        const queryParams = new URLSearchParams();

        const search          = (document.getElementById("notif-search-input")?.value || "").trim();
        const targetRole      = document.getElementById("notif-target-role-filter")?.value;
        const recipientUserId = document.getElementById("notif-recipient-filter")?.value;
        const createdBy       = document.getElementById("notif-creator-filter")?.value;
        const status          = document.getElementById("notif-status-filter")?.value;
        const activeOnly      = document.getElementById("notif-active-only-filter")?.checked;

        if (search)          queryParams.append("search",            search);
        if (targetRole)      queryParams.append("target_role",      targetRole);
        if (recipientUserId) queryParams.append("recipient_user_id", recipientUserId);
        if (createdBy)       queryParams.append("created_by",       createdBy);
        if (status)          queryParams.append("status",           status);
        if (activeOnly)      queryParams.append("active_only",      "true");

        const queryString = queryParams.toString() ? `?${queryParams.toString()}` : "";
        const res = await api.get(`/notifications${queryString}`);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("notifications-table-container", "Failed to load notification records.");
            return;
        }

        allNotifications = res.data?.notifications || res.data?.data || [];
        renderNotificationsTable(allNotifications);
    } catch {
        showAlert("An unexpected error occurred while fetching notifications.", "error");
        showEmptyState("notifications-table-container", "Error loading notifications.");
    }
}

/**
 * Reset all 6 server-side filters and reload notification table.
 */
function clearFilters() {
    const el = id => document.getElementById(id);

    const searchInput = el("notif-search-input");          if (searchInput) searchInput.value = "";
    const roleFlt     = el("notif-target-role-filter");    if (roleFlt)     roleFlt.value     = "";
    const recFlt      = el("notif-recipient-filter");      if (recFlt)      recFlt.value      = "";
    const creatorFlt  = el("notif-creator-filter");        if (creatorFlt)  creatorFlt.value  = "";
    const statusFlt   = el("notif-status-filter");         if (statusFlt)   statusFlt.value   = "";
    const activeFlt   = el("notif-active-only-filter");    if (activeFlt)   activeFlt.checked = false;

    loadNotifications();
}

/**
 * Render Notifications Table
 */
function renderNotificationsTable(notifList) {
    const columns = [
        { key: "notification_id", label: "ID" },
        { key: "title", label: "Title" },
        {
            key: "message",
            label: "Message",
            render: (val) => {
                if (!val) return "—";
                const raw = String(val);
                const rawSnippet = raw.length > 60
                    ? `${raw.substring(0, 60)}...`
                    : raw;

                return `<span title="${escapeHtml(raw)}">${escapeHtml(rawSnippet)}</span>`;
            }
        },
        {
            key: "target_role",
            label: "Target Audience",
            render: (val, row) => {
                if (row.recipient_user_id) {
                    const recEmail = escapeHtml(row.recipient_email || `User #${row.recipient_user_id}`);
                    return `<span class="badge bg-info text-dark">👤 ${recEmail}</span>`;
                }
                if (val) {
                    return `<span class="badge bg-primary">📢 Role: ${escapeHtml(val)}</span>`;
                }
                return `<span class="badge bg-secondary">🌐 Global Broadcast</span>`;
            }
        },
        {
            key: "creator_email",
            label: "Created By",
            render: (val, row) => val ? escapeHtml(val) : `User #${escapeHtml(String(row.created_by || "?"))}`
        },
        { key: "created_at", label: "Created At", render: (val) => val || "—" },
        {
            key: "expires_at",
            label: "Expires At",
            render: (val) => {
                if (!val) return '<span class="text-muted">Permanent</span>';
                const isExpired = new Date(val) <= new Date();
                const textClass = isExpired ? "text-danger fw-bold" : "text-dark";
                return `<span class="${textClass}">${val}${isExpired ? " (Expired)" : ""}</span>`;
            }
        },
        {
            key: "status",
            label: "Status",
            render: (val) => {
                if (val === "ACTIVE")   return setBadge("ACTIVE",   "ACTIVE");
                if (val === "INACTIVE") return setBadge("INACTIVE", "INACTIVE");
                return setBadge(val);
            }
        }
    ];

    const options = {
        rowActions: (row) => {
            const toggleLabel   = row.status === "ACTIVE" ? "Deactivate" : "Activate";
            const toggleVariant = row.status === "ACTIVE" ? "btn-outline-warning" : "btn-outline-success";
            const safeTitle     = escapeHtml(row.title || `notification #${row.notification_id}`);
            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.notification_id})" aria-label="Edit notification ${safeTitle}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.notification_id}, '${row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}')" aria-label="${toggleLabel} notification ${safeTitle}">
                    ${toggleLabel}
                </button>
            `;
        }
    };

    renderTable("notifications-table-container", columns, notifList, options);
}

/**
 * Open Modal for Creating a Notification (Create Mode).
 */
function openCreateModal() {
    document.getElementById("notif-modal-title").textContent = "Add Notification";
    document.getElementById("notif-id-input").value = "";

    // Reset target type to GLOBAL
    const globalRadio = document.getElementById("target-type-global");
    if (globalRadio) globalRadio.checked = true;
    handleTargetTypeChange();

    document.getElementById("notif-title-input").value      = "";
    document.getElementById("notif-message-input").value    = "";
    document.getElementById("notif-expires-at-input").value = "";
    document.getElementById("notif-status-input").value     = "ACTIVE";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (notifBsModal) notifBsModal.show();
}

/**
 * Format ISO / DB timestamp to datetime-local input string format (YYYY-MM-DDTHH:mm).
 */
function formatForDateTimeInput(dtStr) {
    if (!dtStr) return "";
    const d = new Date(dtStr);
    if (isNaN(d.getTime())) return "";
    const year  = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day   = String(d.getDate()).padStart(2, "0");
    const hours = String(d.getHours()).padStart(2, "0");
    const mins  = String(d.getMinutes()).padStart(2, "0");
    return `${year}-${month}-${day}T${hours}:${mins}`;
}

/**
 * Open Modal for Editing a Notification (Edit Mode).
 */
function openEditModal(notifId) {
    const notif = allNotifications.find(n => n.notification_id === notifId);
    if (!notif) return;

    document.getElementById("notif-modal-title").textContent = `Edit Notification (ID: ${notif.notification_id})`;
    document.getElementById("notif-id-input").value = notif.notification_id;

    // Set Target Type radio and fields
    if (notif.recipient_user_id) {
        const userRadio = document.getElementById("target-type-user");
        if (userRadio) userRadio.checked = true;
        handleTargetTypeChange();
        document.getElementById("notif-recipient-input").value = notif.recipient_user_id;
    } else if (notif.target_role) {
        const roleRadio = document.getElementById("target-type-role");
        if (roleRadio) roleRadio.checked = true;
        handleTargetTypeChange();
        document.getElementById("notif-target-role-input").value = notif.target_role;
    } else {
        const globalRadio = document.getElementById("target-type-global");
        if (globalRadio) globalRadio.checked = true;
        handleTargetTypeChange();
    }

    document.getElementById("notif-title-input").value      = notif.title || "";
    document.getElementById("notif-message-input").value    = notif.message || "";
    document.getElementById("notif-expires-at-input").value = formatForDateTimeInput(notif.expires_at);
    document.getElementById("notif-status-input").value     = notif.status || "ACTIVE";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (notifBsModal) notifBsModal.show();
}

/**
 * Form Submit Handler for Create (POST) and Edit (PUT).
 * Strictly enforces mutual exclusivity and future expiration date.
 * Excludes system-managed fields (notification_id, created_by, created_at).
 */
async function handleFormSubmit(e) {
    e.preventDefault();

    const notifId        = document.getElementById("notif-id-input").value;
    const targetType     = document.querySelector("input[name='target-type']:checked")?.value || "GLOBAL";
    const targetRole     = document.getElementById("notif-target-role-input")?.value;
    const recipientUserId = document.getElementById("notif-recipient-input")?.value;
    const title          = (document.getElementById("notif-title-input")?.value || "").trim();
    const message        = (document.getElementById("notif-message-input")?.value || "").trim();
    const expiresAtRaw   = document.getElementById("notif-expires-at-input")?.value;
    const status         = document.getElementById("notif-status-input")?.value;

    const isEdit = Boolean(notifId);
    const submitBtn = document.getElementById("notif-submit-btn");

    // Client-side validations
    if (targetType === "ROLE" && !targetRole) {
        showAlert("Please select a target role.", "error", "modal-alert-container", 0);
        return;
    }

    if (targetType === "USER" && !recipientUserId) {
        showAlert("Please select a recipient user.", "error", "modal-alert-container", 0);
        return;
    }

    if (!title) {
        showAlert("Please enter a title for the notification.", "error", "modal-alert-container", 0);
        return;
    }

    if (title.length > 150) {
        showAlert("Title must not exceed 150 characters.", "error", "modal-alert-container", 0);
        return;
    }

    if (!message) {
        showAlert("Please enter a message for the notification.", "error", "modal-alert-container", 0);
        return;
    }

    let formattedExpiresAt = null;
    if (expiresAtRaw) {
        const expDate = new Date(expiresAtRaw);
        if (isNaN(expDate.getTime())) {
            showAlert("Please enter a valid expiration date and time.", "error", "modal-alert-container", 0);
            return;
        }
        if (expDate <= new Date()) {
            showAlert("Expiration date/time must be strictly in the future.", "error", "modal-alert-container", 0);
            return;
        }
        // Format to YYYY-MM-DD HH:mm:ss for backend Date validation
        formattedExpiresAt = expDate.toISOString().slice(0, 19).replace("T", " ");
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Saving...");

    try {
        const body = {
            title,
            message,
            status: status || "ACTIVE"
        };

        // Guarantee mutual exclusivity
        if (targetType === "ROLE") {
            body.target_role = targetRole;
            body.recipient_user_id = null;
        } else if (targetType === "USER") {
            body.recipient_user_id = parseInt(recipientUserId, 10);
            body.target_role = null;
        } else {
            body.target_role = null;
            body.recipient_user_id = null;
        }

        if (formattedExpiresAt) {
            body.expires_at = formattedExpiresAt;
        } else {
            body.expires_at = null;
        }

        let res;
        if (isEdit) {
            res = await api.put(`/notifications/${notifId}`, body);
        } else {
            res = await api.post("/notifications", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(
            res.data?.message || (isEdit ? "Notification updated successfully!" : "Notification created successfully!"),
            "success"
        );
        resetButton(submitBtn);

        if (notifBsModal) notifBsModal.hide();
        await loadNotifications();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Handle Notification Status Toggle (ACTIVE / INACTIVE) via PATCH /api/notifications/:id/status
 */
async function handleStatusToggle(notifId, targetStatus) {
    const confirmed = await showConfirmModal({
        title:          "Confirm Status Change",
        message:        `Are you sure you want to set notification #${notifId} status to ${targetStatus}?`,
        confirmText:    `Set ${targetStatus}`,
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/notifications/${notifId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(
            res.data?.message || `Notification status updated to ${targetStatus}.`,
            "success"
        );
        await loadNotifications();
    } catch {
        showAlert("An unexpected error occurred while updating notification status.", "error");
    }
}

/**
 * Escape special HTML characters in a string to prevent XSS.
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
