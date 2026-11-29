/**
 * Academic Administration System
 * Admin Audit Logs Management Script (Phase 18.5.1)
 *
 * Backend Contract:
 *   GET   /api/audit-logs     - List audit records with query filters
 *   GET   /api/audit-logs/:id - Get single audit log record by ID
 *   POST  /api/audit-logs     - Create new audit log (ADMIN only, user_id derived from JWT token)
 *
 * Immutability Policy:
 *   Audit log records are strictly immutable. No PUT, PATCH, or DELETE operations exist or are exposed.
 */

let allLogs = [];
let auditViewBsModal = null;
let auditCreateBsModal = null;

/** Debounce helper for filter inputs */
function debounce(fn, delay = 400) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Authenticate Guard — Requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modals
    const viewModalEl = document.getElementById("audit-view-modal");
    if (viewModalEl) auditViewBsModal = new bootstrap.Modal(viewModalEl);

    const createModalEl = document.getElementById("audit-create-modal");
    if (createModalEl) auditCreateBsModal = new bootstrap.Modal(createModalEl);

    // Event Listeners — Filters
    const debouncedLoad = debounce(() => loadAuditLogs(), 400);

    document.getElementById("audit-search-input")?.addEventListener("input", debouncedLoad);
    document.getElementById("audit-action-filter")?.addEventListener("input", debouncedLoad);
    document.getElementById("audit-entity-type-filter")?.addEventListener("input", debouncedLoad);
    document.getElementById("audit-user-id-filter")?.addEventListener("change", () => loadAuditLogs());
    document.getElementById("audit-entity-id-filter")?.addEventListener("change", () => loadAuditLogs());
    document.getElementById("audit-start-date-filter")?.addEventListener("change", () => loadAuditLogs());
    document.getElementById("audit-end-date-filter")?.addEventListener("change", () => loadAuditLogs());

    // Clear Filters Button
    document.getElementById("audit-clear-filters-btn")?.addEventListener("click", clearFilters);

    // Export CSV Button (DEF-34-02 remediation)
    document.getElementById("export-audit-csv-btn")?.addEventListener("click", handleExportCsv);

    // Create Modal & Form
    document.getElementById("open-create-audit-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("audit-create-form")?.addEventListener("submit", handleCreateSubmit);

    // Initial Data Fetch
    await loadAuditLogs();
});

/**
 * Build query params and fetch audit logs from server
 */
async function loadAuditLogs() {
    showLoading("audit-table-container");

    const search = (document.getElementById("audit-search-input")?.value || "").trim();
    const action = (document.getElementById("audit-action-filter")?.value || "").trim();
    const entityType = (document.getElementById("audit-entity-type-filter")?.value || "").trim();
    const userId = (document.getElementById("audit-user-id-filter")?.value || "").trim();
    const entityId = (document.getElementById("audit-entity-id-filter")?.value || "").trim();
    const startDate = (document.getElementById("audit-start-date-filter")?.value || "").trim();
    const endDate = (document.getElementById("audit-end-date-filter")?.value || "").trim();

    const query = new URLSearchParams();
    if (search) query.append("search", search);
    if (action) query.append("action", action);
    if (entityType) query.append("entity_type", entityType);
    if (userId) query.append("user_id", userId);
    if (entityId) query.append("entity_id", entityId);
    if (startDate) query.append("start_date", startDate);
    if (endDate) query.append("end_date", endDate);

    const endpoint = "/audit-logs" + (query.toString() ? "?" + query.toString() : "");

    try {
        const res = await api.get(endpoint);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("audit-table-container", "Failed to load audit logs.");
            updateStatCards(0, 0, 0);
            return;
        }

        allLogs = res.data?.audit_logs || [];
        updateStatCards(res.data?.count || allLogs.length, allLogs.length, calculateUniqueActions(allLogs));
        renderAuditTable(allLogs);
    } catch (err) {
        console.error("Error loading audit logs:", err);
        showAlert("An unexpected error occurred while fetching audit logs.", "error");
        showEmptyState("audit-table-container", "Error loading audit records.");
        updateStatCards(0, 0, 0);
    }
}

/**
 * Reset all filter inputs and reload list
 */
function clearFilters() {
    document.getElementById("audit-search-input").value = "";
    document.getElementById("audit-action-filter").value = "";
    document.getElementById("audit-entity-type-filter").value = "";
    document.getElementById("audit-user-id-filter").value = "";
    document.getElementById("audit-entity-id-filter").value = "";
    document.getElementById("audit-start-date-filter").value = "";
    document.getElementById("audit-end-date-filter").value = "";
    loadAuditLogs();
}

/**
 * Calculate count of unique action names in loaded logs
 */
function calculateUniqueActions(logs) {
    const actions = new Set(logs.map(l => l.action).filter(Boolean));
    return actions.size;
}

/**
 * Update summary stat card numbers
 */
function updateStatCards(total, filtered, uniqueActions) {
    const totalEl = document.getElementById("stat-total-logs");
    const filteredEl = document.getElementById("stat-filtered-logs");
    const actionsEl = document.getElementById("stat-actions-count");

    if (totalEl) totalEl.textContent = total;
    if (filteredEl) filteredEl.textContent = filtered;
    if (actionsEl) actionsEl.textContent = uniqueActions;
}

/**
 * Render data table for audit log records
 */
function renderAuditTable(logsList) {
    const columns = [
        { key: "log_id", label: "Log ID" },
        {
            key: "created_at",
            label: "Timestamp",
            render: (val) => val ? `<span class="text-nowrap fw-semibold">${val}</span>` : "—"
        },
        {
            key: "actor_email",
            label: "Actor",
            render: (val, row) => `<span class="fw-semibold">${val || "User #" + row.user_id}</span>`
        },
        {
            key: "action",
            label: "Action",
            render: (val) => setBadge(val)
        },
        {
            key: "entity_type",
            label: "Entity Type",
            render: (val) => `<span class="badge bg-light text-dark border">${val || "—"}</span>`
        },
        {
            key: "entity_id",
            label: "Entity ID",
            render: (val) => `<span class="fw-bold">${val !== null && val !== undefined ? val : "—"}</span>`
        },
        {
            key: "details",
            label: "Details",
            render: (val) => {
                if (!val) return `<span class="text-muted">—</span>`;
                const text = String(val);
                const snippet = text.length > 35 ? text.substring(0, 35) + "…" : text;
                const safeAttr = text.replace(/"/g, '&quot;');
                return `<span class="text-secondary fs-7" title="${safeAttr}">${snippet}</span>`;
            }
        }
    ];

    const options = {
        rowActions: (row) => {
            // Escape dynamic text for aria-label attribute values
            const escHtml = (s) => s == null ? "" : String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
            const logId = escHtml(row.log_id || "");
            const action = escHtml(row.action || "event");
            const actor = escHtml(row.actor_email || (row.user_id ? "User #" + row.user_id : "unknown actor"));
            const datePart = row.created_at ? escHtml(String(row.created_at).slice(0, 10)) : "";
            const ariaLabel = `View details for audit log ${logId}, ${action} by ${actor}${datePart ? " on " + datePart : ""}`;

            return `
                <button type="button" class="btn btn-sm btn-outline-primary view-log-btn" data-id="${row.log_id}" aria-label="${ariaLabel}">
                    👁️ View Details
                </button>
            `;
        }
    };

    renderTable("audit-table-container", columns, logsList, options);

    // Attach click listeners for View Details buttons
    const container = document.getElementById("audit-table-container");
    container?.querySelectorAll(".view-log-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const logId = e.currentTarget.getAttribute("data-id");
            if (logId) openViewModal(logId);
        });
    });
}

/**
 * Open modal displaying details of a specific audit log record
 */
async function openViewModal(logId) {
    let log = allLogs.find(l => String(l.log_id) === String(logId));

    if (!log) {
        // Fetch single record from API if not in memory
        try {
            const res = await api.get(`/audit-logs/${logId}`);
            if (res.ok && res.data?.audit_log) {
                log = res.data.audit_log;
            }
        } catch (err) {
            console.error("Error fetching single log:", err);
        }
    }

    if (!log) {
        showAlert("Audit log record not found.", "error");
        return;
    }

    document.getElementById("view-log-id").textContent = `#${log.log_id}`;
    document.getElementById("view-created-at").textContent = log.created_at || "—";
    document.getElementById("view-action-badge").innerHTML = setBadge(log.action);
    document.getElementById("view-actor-email").textContent = log.actor_email || "N/A";
    document.getElementById("view-actor-role-badge").innerHTML = setBadge(log.actor_role);
    document.getElementById("view-actor-user-id").textContent = log.user_id ? `#${log.user_id}` : "—";
    document.getElementById("view-entity-type").textContent = log.entity_type || "—";
    document.getElementById("view-entity-id").textContent = log.entity_id ? `#${log.entity_id}` : "—";

    const detailsEl = document.getElementById("view-details-content");
    if (detailsEl) {
        if (!log.details) {
            detailsEl.textContent = "No additional details recorded.";
        } else {
            try {
                const parsed = typeof log.details === "string" ? JSON.parse(log.details) : log.details;
                detailsEl.textContent = JSON.stringify(parsed, null, 2);
            } catch {
                detailsEl.textContent = String(log.details);
            }
        }
    }

    auditViewBsModal?.show();
}

/**
 * Open form modal for creating manual audit event
 */
function openCreateModal() {
    const form = document.getElementById("audit-create-form");
    if (form) form.reset();
    auditCreateBsModal?.show();
}

/**
 * Handle submission of manual audit event creation
 */
async function handleCreateSubmit(e) {
    e.preventDefault();

    const submitBtn = document.getElementById("submit-audit-btn");
    const actionInput = document.getElementById("create-audit-action");
    const entityTypeInput = document.getElementById("create-audit-entity-type");
    const entityIdInput = document.getElementById("create-audit-entity-id");
    const detailsInput = document.getElementById("create-audit-details");

    const action = (actionInput?.value || "").trim();
    const entityType = (entityTypeInput?.value || "").trim();
    const entityIdStr = (entityIdInput?.value || "").trim();
    const details = (detailsInput?.value || "").trim();

    if (!action || action.length > 50) {
        showAlert("Action is required and must be up to 50 characters.", "warning", "alert-container", 0);
        return;
    }

    if (!entityType || entityType.length > 50) {
        showAlert("Entity Type is required and must be up to 50 characters.", "warning", "alert-container", 0);
        return;
    }

    const entityId = parseInt(entityIdStr, 10);
    if (isNaN(entityId) || entityId <= 0) {
        showAlert("Target Entity ID must be a positive integer.", "warning", "alert-container", 0);
        return;
    }

    setButtonLoading(submitBtn, "Recording Event…");

    try {
        const payload = {
            action,
            entity_type: entityType,
            entity_id: entityId
        };
        if (details) payload.details = details;

        const res = await api.post("/audit-logs", payload);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert("Audit log record created successfully.", "success");
        auditCreateBsModal?.hide();
        await loadAuditLogs();
    } catch (err) {
        console.error("Error creating audit log:", err);
        showAlert("An unexpected error occurred while creating audit log.", "error");
    } finally {
        resetButton(submitBtn);
    }
}

/**
 * Export filtered audit logs to CSV (DEF-34-02 remediation)
 * Calls GET /api/audit-logs/export-csv with active filters and initiates browser download
 */
async function handleExportCsv() {
    const exportBtn = document.getElementById("export-audit-csv-btn");
    const originalHtml = exportBtn ? exportBtn.innerHTML : "";

    const search = (document.getElementById("audit-search-input")?.value || "").trim();
    const action = (document.getElementById("audit-action-filter")?.value || "").trim();
    const entityType = (document.getElementById("audit-entity-type-filter")?.value || "").trim();
    const userId = (document.getElementById("audit-user-id-filter")?.value || "").trim();
    const entityId = (document.getElementById("audit-entity-id-filter")?.value || "").trim();
    const startDate = (document.getElementById("audit-start-date-filter")?.value || "").trim();
    const endDate = (document.getElementById("audit-end-date-filter")?.value || "").trim();

    const query = new URLSearchParams();
    if (search) query.append("search", search);
    if (action) query.append("action", action);
    if (entityType) query.append("entity_type", entityType);
    if (userId) query.append("user_id", userId);
    if (entityId) query.append("entity_id", entityId);
    if (startDate) query.append("start_date", startDate);
    if (endDate) query.append("end_date", endDate);

    const endpoint = "/audit-logs/export-csv" + (query.toString() ? "?" + query.toString() : "");
    const token = localStorage.getItem("ams_token");

    if (exportBtn) {
        exportBtn.disabled = true;
        exportBtn.innerHTML = "<span>⏳</span> Exporting...";
    }

    try {
        const response = await fetch(API_BASE_URL + endpoint, {
            method: "GET",
            headers: {
                "Authorization": "Bearer " + token
            }
        });

        if (!response.ok) {
            let errorMsg = "Failed to export CSV.";
            try {
                const errJson = await response.json();
                if (errJson && errJson.message) errorMsg = errJson.message;
            } catch (_) {}
            showAlert(errorMsg, "error");
            return;
        }

        // Extract filename from Content-Disposition header if available
        let filename = "audit-logs.csv";
        const disposition = response.headers.get("Content-Disposition");
        if (disposition && disposition.includes("filename=")) {
            const matches = /filename="?([^";]+)"?/i.exec(disposition);
            if (matches && matches[1]) {
                filename = matches[1];
            }
        }

        const blob = await response.blob();
        const downloadUrl = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = downloadUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(downloadUrl);

        showAlert("Audit logs exported to CSV successfully.", "success");
    } catch (err) {
        console.error("Export CSV error:", err);
        showAlert("An error occurred while downloading the CSV file.", "error");
    } finally {
        if (exportBtn) {
            exportBtn.disabled = false;
            exportBtn.innerHTML = originalHtml;
        }
    }
}

