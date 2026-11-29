/**
 * Academic Administration System
 * Student Portal - Attendance Module (Phase 19.4)
 *
 * READ-ONLY interface for authenticated STUDENT users to view their attendance history.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce Student Role Access
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Set User Email in Sidebar Footer
    const userEmailEl = document.getElementById("user-display-email");
    if (userEmailEl) userEmailEl.textContent = currentUser.email;

    let allAttendanceRecords = [];

    // DOM Elements
    const statusSelect = document.getElementById("filter-status");
    const dateInput = document.getElementById("filter-date");
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("btn-clear-filters");
    const countBadge = document.getElementById("attendance-count-badge");
    const tableContainerId = "attendance-table-container";

    // Summary Metric Elements
    const statTotalEl = document.getElementById("stat-total-records");
    const statPresentEl = document.getElementById("stat-present-count");
    const statLateAbsentEl = document.getElementById("stat-late-absent-count");
    const statLateAbsentDescEl = document.getElementById("stat-late-absent-desc");
    const statPctEl = document.getElementById("stat-attendance-pct");

    /**
     * Fetch attendance records from backend
     * GET /api/attendance?status=...&attendance_date=...
     */
    async function fetchAttendance() {
        showLoading(tableContainerId);

        try {
            const params = new URLSearchParams();

            const statusFilter = statusSelect ? statusSelect.value.trim() : "";
            const dateFilter = dateInput ? dateInput.value.trim() : "";

            if (statusFilter) params.append("status", statusFilter);
            if (dateFilter) params.append("attendance_date", dateFilter);

            const queryString = params.toString();
            const queryPath = `/attendance${queryString ? `?${queryString}` : ""}`;

            const response = await api.get(queryPath);

            if (response && response.ok && response.data?.success) {
                allAttendanceRecords = Array.isArray(response.data.attendance) ? response.data.attendance : [];
                updateSummaryMetrics(allAttendanceRecords);
                applyClientFilterAndRender();
            } else {
                hideLoading(tableContainerId);
                const msg = api.getErrorMessage(response) || "Failed to load attendance records.";
                showAlert(msg, "error");
                showEmptyState(tableContainerId, msg);
            }
        } catch (error) {
            hideLoading(tableContainerId);
            console.error("fetchAttendance error:", error);
            const msg = error.message || "An error occurred while loading attendance records.";
            showAlert(msg, "error");
            showEmptyState(tableContainerId, msg);
        }
    }

    /**
     * Update summary stats at the top of the page
     */
    function updateSummaryMetrics(records) {
        const total = records.length;
        let presentCount = 0;
        let lateCount = 0;
        let absentCount = 0;

        records.forEach(r => {
            const s = String(r.status || "").toUpperCase();
            if (s === "PRESENT") presentCount++;
            else if (s === "LATE") lateCount++;
            else if (s === "ABSENT") absentCount++;
        });

        if (statTotalEl) statTotalEl.textContent = total;
        if (statPresentEl) statPresentEl.textContent = presentCount;
        if (statLateAbsentEl) statLateAbsentEl.textContent = `${lateCount} L / ${absentCount} A`;
        if (statLateAbsentDescEl) statLateAbsentDescEl.textContent = `${lateCount} Late, ${absentCount} Absent`;

        if (statPctEl) {
            if (total === 0) {
                statPctEl.textContent = "—";
            } else {
                // Attendance percentage includes Present + Late as attended sessions
                const pct = (((presentCount + lateCount) / total) * 100).toFixed(1);
                statPctEl.textContent = `${pct}%`;
            }
        }
    }

    /**
     * Apply client-side search query
     */
    function applyClientFilterAndRender() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

        let filtered = allAttendanceRecords;
        if (query) {
            filtered = allAttendanceRecords.filter(r => {
                const subject = (r.subject_name || "").toLowerCase();
                const code = (r.subject_code || "").toLowerCase();
                const faculty = (r.faculty_name || "").toLowerCase();
                const remarks = (r.remarks || "").toLowerCase();
                const year = String(r.academic_year || "").toLowerCase();
                const section = (r.section || "").toLowerCase();
                const dateStr = (r.attendance_date || "").toLowerCase();
                const statusStr = (r.status || "").toLowerCase();

                return subject.includes(query) ||
                       code.includes(query) ||
                       faculty.includes(query) ||
                       remarks.includes(query) ||
                       year.includes(query) ||
                       section.includes(query) ||
                       dateStr.includes(query) ||
                       statusStr.includes(query);
            });
        }

        renderAttendanceTable(filtered);
    }

    /**
     * Render attendance records table
     */
    function renderAttendanceTable(data) {
        if (countBadge) {
            countBadge.textContent = `${data.length} ${data.length === 1 ? 'Record' : 'Records'}`;
        }

        if (!data || data.length === 0) {
            showEmptyState(tableContainerId, "No attendance records found.");
            return;
        }

        const columns = [
            {
                key: "attendance_id",
                label: "ID",
                render: (val) => `<span class="fw-semibold font-monospace small">#${val}</span>`
            },
            {
                key: "attendance_date",
                label: "Date",
                render: (val) => val ? `<span class="fw-semibold font-monospace">${escapeHtml(String(val).slice(0, 10))}</span>` : '—'
            },
            {
                key: "subject_name",
                label: "Subject",
                render: (val, row) => `<div><span class="fw-bold">${escapeHtml(val || '—')}</span>` +
                                     (row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : '') +
                                     `</div>`
            },
            {
                key: "faculty_name",
                label: "Faculty",
                render: (val) => val ? escapeHtml(val) : '<span class="text-muted">—</span>'
            },
            {
                key: "academic_year",
                label: "Academic Year / Sec",
                render: (val, row) => {
                    const yr = val ? escapeHtml(String(val)) : '—';
                    const sec = row.section ? escapeHtml(String(row.section)) : '';
                    return `<span class="small">${yr} ${sec ? `<span class="badge bg-light text-dark border ms-1">${sec}</span>` : ''}</span>`;
                }
            },
            {
                key: "status",
                label: "Status",
                render: (val) => setBadge(val)
            },
            {
                key: "remarks",
                label: "Remarks",
                render: (val) => val ? escapeHtml(String(val)) : '<span class="text-muted">—</span>'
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
            fetchAttendance();
        });
    }

    if (dateInput) {
        dateInput.addEventListener("change", () => {
            fetchAttendance();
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
            if (dateInput) dateInput.value = "";
            if (searchInput) searchInput.value = "";
            fetchAttendance();
        });
    }

    // Initial Load
    await fetchAttendance();
});
