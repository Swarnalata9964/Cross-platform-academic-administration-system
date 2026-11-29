/**
 * Academic Administration System
 * Student Portal - Fee Payments Module (Phase 19.6)
 *
 * READ-ONLY interface for authenticated STUDENT users to view their fee ledger & payment receipts.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce Student Role Access
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Set User Email in Sidebar Footer
    const userEmailEl = document.getElementById("user-display-email");
    if (userEmailEl) userEmailEl.textContent = currentUser.email;

    let allFeeRecords = [];

    // DOM Elements
    const statusSelect = document.getElementById("filter-status");
    const yearInput = document.getElementById("filter-year");
    const typeInput = document.getElementById("filter-type");
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("btn-clear-filters");
    const countBadge = document.getElementById("fees-count-badge");
    const tableContainerId = "fees-table-container";

    // Summary Metric Elements
    const statTotalDueEl = document.getElementById("stat-total-due");
    const statTotalPaidEl = document.getElementById("stat-total-paid");
    const statTotalBalanceEl = document.getElementById("stat-total-balance");
    const statBalanceDescEl = document.getElementById("stat-balance-desc");
    const statPendingCountEl = document.getElementById("stat-pending-count");
    const statPendingDescEl = document.getElementById("stat-pending-desc");

    /**
     * Format currency amount
     */
    function formatCurrency(val) {
        const num = parseFloat(val);
        if (isNaN(num)) return "₹0.00";
        return `₹${num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }

    /**
     * Fetch fee records from backend
     * GET /api/fees?status=...&academic_year=...&fee_type=...
     */
    async function fetchFees() {
        showLoading(tableContainerId);

        try {
            const params = new URLSearchParams();

            const statusFilter = statusSelect ? statusSelect.value.trim() : "";
            const yearFilter = yearInput ? yearInput.value.trim() : "";
            const typeFilter = typeInput ? typeInput.value.trim() : "";

            if (statusFilter) params.append("status", statusFilter);
            if (yearFilter) params.append("academic_year", yearFilter);
            if (typeFilter) params.append("fee_type", typeFilter);

            const queryString = params.toString();
            const queryPath = `/fees${queryString ? `?${queryString}` : ""}`;

            const response = await api.get(queryPath);

            if (response && response.ok && response.data?.success) {
                allFeeRecords = Array.isArray(response.data.fees) ? response.data.fees : [];
                updateSummaryMetrics(allFeeRecords);
                applyClientFilterAndRender();
            } else {
                hideLoading(tableContainerId);
                const msg = api.getErrorMessage(response) || "Failed to load fee records.";
                showAlert(msg, "error");
                showEmptyState(tableContainerId, msg);
            }
        } catch (error) {
            hideLoading(tableContainerId);
            console.error("fetchFees error:", error);
            const msg = error.message || "An error occurred while loading fee records.";
            showAlert(msg, "error");
            showEmptyState(tableContainerId, msg);
        }
    }

    /**
     * Update summary metric cards strictly using returned fee records
     */
    function updateSummaryMetrics(records) {
        let totalDue = 0;
        let totalPaid = 0;
        let totalBalance = 0;
        let pendingCount = 0;

        records.forEach(f => {
            const due = parseFloat(f.amount_due) || 0;
            const paid = parseFloat(f.amount_paid) || 0;
            const bal = parseFloat(f.balance_due) !== undefined && parseFloat(f.balance_due) !== null 
                ? parseFloat(f.balance_due) 
                : Math.max(0, due - paid);
            const st = String(f.status || "").toUpperCase();

            totalDue += due;
            totalPaid += paid;
            totalBalance += bal;

            if (st === "PENDING" || st === "PARTIAL") {
                pendingCount++;
            }
        });

        if (statTotalDueEl) statTotalDueEl.textContent = formatCurrency(totalDue);
        if (statTotalPaidEl) statTotalPaidEl.textContent = formatCurrency(totalPaid);
        if (statTotalBalanceEl) statTotalBalanceEl.textContent = formatCurrency(totalBalance);
        if (statBalanceDescEl) {
            statBalanceDescEl.textContent = totalBalance > 0 ? "Outstanding balance remaining" : "All current fees cleared";
        }
        if (statPendingCountEl) statPendingCountEl.textContent = pendingCount;
        if (statPendingDescEl) {
            statPendingDescEl.textContent = `${pendingCount} of ${records.length} invoices pending/partial`;
        }
    }

    /**
     * Apply client-side search query
     */
    function applyClientFilterAndRender() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

        let filtered = allFeeRecords;
        if (query) {
            filtered = allFeeRecords.filter(f => {
                const feeType = (f.fee_type || "").toLowerCase();
                const year = String(f.academic_year || "").toLowerCase();
                const receipt = (f.receipt_no || "").toLowerCase();
                const statusStr = (f.status || "").toLowerCase();
                const course = (f.course_name || f.course_code || "").toLowerCase();

                return feeType.includes(query) ||
                       year.includes(query) ||
                       receipt.includes(query) ||
                       statusStr.includes(query) ||
                       course.includes(query);
            });
        }

        renderFeesTable(filtered);
    }

    /**
     * Render fees data table
     */
    function renderFeesTable(data) {
        if (countBadge) {
            countBadge.textContent = `${data.length} ${data.length === 1 ? 'Record' : 'Records'}`;
        }

        if (!data || data.length === 0) {
            showEmptyState(tableContainerId, "No fee records found.");
            return;
        }

        const columns = [
            {
                key: "fee_id",
                label: "ID",
                render: (val) => `<span class="fw-semibold font-monospace small">#${val}</span>`
            },
            {
                key: "fee_type",
                label: "Fee Type",
                render: (val, row) => `<div><span class="fw-bold">${escapeHtml(val || '—')}</span>` +
                                     (row.academic_year ? `<br><small class="text-muted font-monospace">${escapeHtml(row.academic_year)}</small>` : '') +
                                     `</div>`
            },
            {
                key: "amount_due",
                label: "Amount Due",
                render: (val) => `<span class="fw-semibold font-monospace">${formatCurrency(val)}</span>`
            },
            {
                key: "amount_paid",
                label: "Amount Paid",
                render: (val) => `<span class="text-success font-monospace fw-semibold">${formatCurrency(val)}</span>`
            },
            {
                key: "balance_due",
                label: "Balance Due",
                render: (val) => {
                    const num = parseFloat(val);
                    const isZero = isNaN(num) || num <= 0;
                    return `<span class="font-monospace ${isZero ? 'text-muted' : 'text-danger fw-bold'}">${formatCurrency(val)}</span>`;
                }
            },
            {
                key: "due_date",
                label: "Due Date",
                render: (val) => val ? `<span class="small font-monospace">${escapeHtml(String(val).slice(0, 10))}</span>` : '—'
            },
            {
                key: "payment_date",
                label: "Payment Date",
                render: (val) => val ? `<span class="small font-monospace">${escapeHtml(String(val).slice(0, 10))}</span>` : '<span class="text-muted">—</span>'
            },
            {
                key: "receipt_no",
                label: "Receipt No",
                render: (val) => val ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(String(val))}</span>` : '<span class="text-muted">—</span>'
            },
            {
                key: "status",
                label: "Status",
                render: (val) => setBadge(val)
            }
        ];

        renderTable(tableContainerId, columns, data);
    }

    /**
     * Helper to escape HTML strings
     */
    function escapeHtml(str) {
        if (!str) return "";
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    // Event Listeners
    if (statusSelect) {
        statusSelect.addEventListener("change", () => {
            fetchFees();
        });
    }

    if (yearInput) {
        yearInput.addEventListener("change", () => {
            fetchFees();
        });
    }

    if (typeInput) {
        typeInput.addEventListener("change", () => {
            fetchFees();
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
            if (yearInput) yearInput.value = "";
            if (typeInput) typeInput.value = "";
            if (searchInput) searchInput.value = "";
            fetchFees();
        });
    }

    // Initial Load
    await fetchFees();
});
