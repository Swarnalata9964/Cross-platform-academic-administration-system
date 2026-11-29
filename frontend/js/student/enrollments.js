/**
 * Academic Administration System
 * Student Portal - Enrollments Module (Phase 19.3)
 *
 * READ-ONLY interface for authenticated STUDENT users to view their enrolled subjects.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce Student Role Access
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Set User Email in Sidebar Footer
    const userEmailEl = document.getElementById("user-display-email");
    if (userEmailEl) userEmailEl.textContent = currentUser.email;

    let allEnrollments = [];

    // DOM Elements
    const statusSelect = document.getElementById("filter-status");
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("btn-clear-filters");
    const countBadge = document.getElementById("enrollment-count-badge");
    const tableContainerId = "enrollments-table-container";

    /**
     * Fetch enrollments from backend
     * GET /api/enrollments?status=...
     */
    async function fetchEnrollments() {
        showLoading(tableContainerId);

        try {
            const statusFilter = statusSelect ? statusSelect.value.trim() : "";
            let queryPath = "/enrollments";
            if (statusFilter) {
                queryPath += `?status=${encodeURIComponent(statusFilter)}`;
            }

            const response = await api.get(queryPath);

            if (response && response.ok && response.data?.success) {
                allEnrollments = Array.isArray(response.data.enrollments) ? response.data.enrollments : [];
                applyClientFilterAndRender();
            } else {
                hideLoading(tableContainerId);
                const msg = api.getErrorMessage(response) || "Failed to load enrollment records.";
                showAlert(msg, "error");
                showEmptyState(tableContainerId, msg);
            }
        } catch (error) {
            hideLoading(tableContainerId);
            console.error("fetchEnrollments error:", error);
            const msg = error.message || "An error occurred while loading enrollments.";
            showAlert(msg, "error");
            showEmptyState(tableContainerId, msg);
        }
    }

    /**
     * Apply client-side search query over subject_name, subject_code, faculty_name, academic_year, section
     */
    function applyClientFilterAndRender() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

        let filtered = allEnrollments;
        if (query) {
            filtered = allEnrollments.filter(e => {
                const subject = (e.subject_name || "").toLowerCase();
                const code = (e.subject_code || "").toLowerCase();
                const faculty = (e.faculty_name || "").toLowerCase();
                const year = String(e.academic_year || "").toLowerCase();
                const section = (e.section || "").toLowerCase();
                const course = (e.student_course_name || e.student_course_code || "").toLowerCase();

                return subject.includes(query) ||
                       code.includes(query) ||
                       faculty.includes(query) ||
                       year.includes(query) ||
                       section.includes(query) ||
                       course.includes(query);
            });
        }

        renderEnrollmentsTable(filtered);
    }

    /**
     * Render the filtered enrollments table
     */
    function renderEnrollmentsTable(data) {
        if (countBadge) {
            countBadge.textContent = `${data.length} ${data.length === 1 ? 'Record' : 'Records'}`;
        }

        if (!data || data.length === 0) {
            showEmptyState(tableContainerId, "No enrollments found.");
            return;
        }

        const columns = [
            {
                key: "enrollment_id",
                label: "Enrollment ID",
                render: (val) => `<span class="fw-semibold font-monospace small">#${val}</span>`
            },
            {
                key: "subject_name",
                label: "Subject Name",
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
                key: "student_course_name",
                label: "Course",
                render: (val, row) => escapeHtml(val || row.student_course_code || '—')
            },
            {
                key: "academic_year",
                label: "Academic Year",
                render: (val) => val ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(String(val))}</span>` : '—'
            },
            {
                key: "section",
                label: "Section",
                render: (val) => val ? `<span class="badge bg-secondary font-monospace">${escapeHtml(String(val))}</span>` : '—'
            },
            {
                key: "enrolled_on",
                label: "Enrolled On",
                render: (val) => val ? escapeHtml(String(val).slice(0, 10)) : '—'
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
     * Simple HTML escape helper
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
            fetchEnrollments();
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
            if (searchInput) searchInput.value = "";
            fetchEnrollments();
        });
    }

    // Initial Load
    await fetchEnrollments();
});
