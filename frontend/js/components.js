/**
 * Academic Administration System
 * Shared UI Component Helpers
 *
 * Provides reusable rendering utilities for all dashboard pages:
 *   - showAlert()        — success / error / warning / info toasts
 *   - showLoading()      — spinner overlay on a container
 *   - hideLoading()      — remove spinner
 *   - setButtonLoading() — disable button with spinner during API call
 *   - resetButton()      — restore button after API call
 *   - renderTable()      — safely render a data table
 *   - showEmptyState()   — empty data placeholder
 *   - showConfirmModal() — Bootstrap confirm dialog
 *   - setBadge()         — status color badge text
 */

/* ============================================================
   ALERT / TOAST
   ============================================================ */

/**
 * Display an auto-dismissing alert inside a container element.
 *
 * @param {string} message       - Text to display (safely set via textContent)
 * @param {"success"|"error"|"warning"|"info"} type
 * @param {string} [containerId="alert-container"] - ID of the container element
 * @param {number} [autoDismissMs=5000]            - 0 to disable auto-dismiss
 */
function showAlert(message, type = "success", containerId = "alert-container", autoDismissMs = 5000) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const typeMap = {
        success: { bsClass: "alert-success",  icon: "✓" },
        error:   { bsClass: "alert-danger",   icon: "✕" },
        warning: { bsClass: "alert-warning",  icon: "⚠" },
        info:    { bsClass: "alert-info",      icon: "ℹ" }
    };
    const { bsClass, icon } = typeMap[type] || typeMap.info;

    const alertEl = document.createElement("div");
    alertEl.className = `alert ${bsClass} alert-dismissible d-flex align-items-center gap-2 shadow-sm`;
    alertEl.setAttribute("role", "alert");

    const iconSpan = document.createElement("span");
    iconSpan.className = "alert-icon-badge";
    iconSpan.textContent = icon;

    const msgSpan = document.createElement("span");
    msgSpan.className = "flex-grow-1";
    msgSpan.textContent = message; // textContent — no XSS risk

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn-close";
    closeBtn.setAttribute("data-bs-dismiss", "alert");
    closeBtn.setAttribute("aria-label", "Close");

    alertEl.appendChild(iconSpan);
    alertEl.appendChild(msgSpan);
    alertEl.appendChild(closeBtn);
    container.appendChild(alertEl);

    if (autoDismissMs > 0) {
        setTimeout(() => {
            if (alertEl.parentNode) {
                alertEl.classList.add("fade-out-alert");
                setTimeout(() => alertEl.remove(), 400);
            }
        }, autoDismissMs);
    }
}

/* ============================================================
   LOADING STATES
   ============================================================ */

/**
 * Show a centered spinner inside a container element.
 * @param {string} containerId
 */
function showLoading(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    // Remove any existing spinner
    const existing = container.querySelector(".ams-spinner-wrap");
    if (existing) existing.remove();

    const wrap = document.createElement("div");
    wrap.className = "ams-spinner-wrap text-center py-5";

    const spinner = document.createElement("div");
    spinner.className = "spinner-border text-primary";
    spinner.setAttribute("role", "status");

    const srOnly = document.createElement("span");
    srOnly.className = "visually-hidden";
    srOnly.textContent = "Loading...";
    spinner.appendChild(srOnly);

    wrap.appendChild(spinner);
    container.appendChild(wrap);
}

/**
 * Remove spinner from a container.
 * @param {string} containerId
 */
function hideLoading(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const spinner = container.querySelector(".ams-spinner-wrap");
    if (spinner) spinner.remove();
}

/**
 * Put a button into a loading / disabled state.
 * @param {HTMLButtonElement} btn
 * @param {string} [loadingText="Loading…"]
 */
function setButtonLoading(btn, loadingText = "Loading…") {
    if (!btn) return;
    btn.disabled = true;
    btn._originalHTML = btn.innerHTML;
    btn.innerHTML =
        `<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>` +
        `<span>${loadingText}</span>`;
}

/**
 * Restore a button to its original state.
 * @param {HTMLButtonElement} btn
 */
function resetButton(btn) {
    if (!btn) return;
    btn.disabled = false;
    if (btn._originalHTML !== undefined) {
        btn.innerHTML = btn._originalHTML;
    }
}

/* ============================================================
   TABLE RENDERING
   ============================================================ */

/**
 * Safely render a data table inside a container.
 *
 * @param {string} containerId     - ID of the element to render into
 * @param {Array<{key:string, label:string}>} columns  - Column definitions
 * @param {Array<Object>} rows     - Data rows
 * @param {Object} [options]
 * @param {Function} [options.rowActions]  - (row) => HTML string for action buttons
 *   NOTE: rowActions output IS inserted as innerHTML; callers are responsible
 *         for ensuring it contains only safe, trusted button markup.
 */
function renderTable(containerId, columns, rows, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = "";

    if (!rows || rows.length === 0) {
        showEmptyState(containerId, "No records found.");
        return;
    }

    const tableResponsive = document.createElement("div");
    tableResponsive.className = "table-responsive";

    const table = document.createElement("table");
    table.className = "table table-hover ams-data-table mb-0";

    // Header
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    columns.forEach(col => {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = col.label;
        headerRow.appendChild(th);
    });
    if (options.rowActions) {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = "Actions";
        headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Body
    const tbody = document.createElement("tbody");
    rows.forEach(row => {
        const tr = document.createElement("tr");
        columns.forEach(col => {
            const td = document.createElement("td");
            const value = row[col.key];
            if (col.render) {
                // Custom render — caller is responsible for XSS safety
                td.innerHTML = col.render(value, row);
            } else {
                // Safe text render
                td.textContent = value !== null && value !== undefined ? String(value) : "—";
            }
            tr.appendChild(td);
        });
        if (options.rowActions) {
            const td = document.createElement("td");
            td.className = "table-actions";
            td.innerHTML = options.rowActions(row); // Caller must provide safe markup
            tr.appendChild(td);
        }
        tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    tableResponsive.appendChild(table);
    container.appendChild(tableResponsive);
}

/**
 * Show an empty-state placeholder inside a container.
 * @param {string} containerId
 * @param {string} [message="No data available."]
 */
function showEmptyState(containerId, message = "No data available.") {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = "";

    const wrap = document.createElement("div");
    wrap.className = "ams-empty-state text-center py-5";

    const icon = document.createElement("div");
    icon.className = "empty-icon mb-3";
    icon.textContent = "📭";

    const msg = document.createElement("p");
    msg.className = "text-muted mb-0";
    msg.textContent = message;

    wrap.appendChild(icon);
    wrap.appendChild(msg);
    container.appendChild(wrap);
}

/* ============================================================
   STATUS BADGE
   ============================================================ */

/**
 * Return an HTML string for a colored status badge.
 * Safe to use in col.render() callbacks inside renderTable().
 * @param {string} status  - e.g. "ACTIVE", "INACTIVE", "PENDING", "PAID"
 * @returns {string}
 */
function setBadge(status) {
    if (!status) return '<span class="ams-badge ams-badge-secondary">—</span>';
    const s = String(status).toUpperCase();
    const map = {
        ACTIVE:   "ams-badge-active",
        INACTIVE: "ams-badge-inactive",
        PENDING:  "ams-badge-pending",
        PAID:     "ams-badge-paid",
        PARTIAL:  "ams-badge-partial",
        PASS:     "ams-badge-active",
        FAIL:     "ams-badge-inactive",
        ADMIN:    "ams-badge-admin",
        FACULTY:  "ams-badge-faculty",
        STUDENT:  "ams-badge-student"
    };
    const cls = map[s] || "ams-badge-secondary";
    // status string is from backend — alphanumeric/underscore only; safe to embed
    return `<span class="ams-badge ${cls}">${s}</span>`;
}

/* ============================================================
   CONFIRM MODAL
   ============================================================ */

/**
 * Show a Bootstrap confirmation modal.
 * Dynamically creates the modal if it doesn't exist, then removes on close.
 *
 * @param {Object} options
 * @param {string} options.title         - Modal title
 * @param {string} options.message       - Confirmation message body
 * @param {string} [options.confirmText="Confirm"]
 * @param {string} [options.cancelText="Cancel"]
 * @param {"danger"|"primary"|"warning"} [options.confirmVariant="danger"]
 * @returns {Promise<boolean>}  - Resolves true if confirmed, false if cancelled
 */
function showConfirmModal({ title, message, confirmText = "Confirm", cancelText = "Cancel", confirmVariant = "danger" } = {}) {
    return new Promise((resolve) => {
        // Capture active element for focus restoration on close
        const triggerElement = document.activeElement;
        let confirmed = false;
        let isResolved = false;

        // Remove any stale modal
        const stale = document.getElementById("ams-confirm-modal");
        if (stale) stale.remove();

        const modal = document.createElement("div");
        modal.className = "modal fade";
        modal.id = "ams-confirm-modal";
        modal.tabIndex = -1;
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-labelledby", "ams-confirm-title");

        // Build inner HTML safely — title/message are set via textContent after creation
        modal.innerHTML = `
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title" id="ams-confirm-title"></h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                    </div>
                    <div class="modal-body">
                        <p id="ams-confirm-msg" class="mb-0"></p>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" id="ams-confirm-cancel"></button>
                        <button type="button" class="btn btn-${confirmVariant}" id="ams-confirm-ok"></button>
                    </div>
                </div>
            </div>`;

        // Set text content safely
        modal.querySelector("#ams-confirm-title").textContent = title || "Confirm";
        modal.querySelector("#ams-confirm-msg").textContent = message || "Are you sure?";
        modal.querySelector("#ams-confirm-cancel").textContent = cancelText;
        modal.querySelector("#ams-confirm-ok").textContent = confirmText;

        document.body.appendChild(modal);
        const bsModal = new bootstrap.Modal(modal, { backdrop: "static", keyboard: true });

        modal.querySelector("#ams-confirm-ok").addEventListener("click", () => {
            confirmed = true;
            bsModal.hide();
        });

        modal.querySelector("#ams-confirm-cancel").addEventListener("click", () => {
            confirmed = false;
            bsModal.hide();
        });

        modal.addEventListener("hidden.bs.modal", () => {
            modal.remove();
            if (!isResolved) {
                isResolved = true;
                resolve(confirmed);
                if (triggerElement && typeof triggerElement.focus === "function") {
                    triggerElement.focus();
                }
            }
        });

        bsModal.show();
    });
}
