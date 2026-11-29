/**
 * Academic Administration System
 * Student Portal - Grades & Results Module (Phase 19.5)
 *
 * READ-ONLY interface for authenticated STUDENT users to view their assessment results.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce Student Role Access
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Set User Email in Sidebar Footer
    const userEmailEl = document.getElementById("user-display-email");
    if (userEmailEl) userEmailEl.textContent = currentUser.email;

    let allResults = [];

    // DOM Elements
    const gradeInput = document.getElementById("filter-grade");
    const yearInput = document.getElementById("filter-year");
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("btn-clear-filters");
    const countBadge = document.getElementById("results-count-badge");
    const tableContainerId = "results-table-container";

    // Summary Metric Elements
    const statTotalEl = document.getElementById("stat-total-results");
    const statAvgScoreEl = document.getElementById("stat-avg-score");
    const statPassedEl = document.getElementById("stat-passed-count");
    const statPassedDescEl = document.getElementById("stat-passed-desc");
    const statHighestMarksEl = document.getElementById("stat-highest-marks");

    /**
     * Fetch results from backend
     * GET /api/results?grade=...&academic_year=...
     */
    async function fetchResults() {
        showLoading(tableContainerId);

        try {
            const params = new URLSearchParams();

            const gradeFilter = gradeInput ? gradeInput.value.trim() : "";
            const yearFilter = yearInput ? yearInput.value.trim() : "";

            if (gradeFilter) params.append("grade", gradeFilter);
            if (yearFilter) params.append("academic_year", yearFilter);

            const queryString = params.toString();
            const queryPath = `/results${queryString ? `?${queryString}` : ""}`;

            const response = await api.get(queryPath);

            if (response && response.ok && response.data?.success) {
                allResults = Array.isArray(response.data.results) ? response.data.results : [];
                updateSummaryMetrics(allResults);
                applyClientFilterAndRender();
            } else {
                hideLoading(tableContainerId);
                const msg = api.getErrorMessage(response) || "Failed to load examination results.";
                showAlert(msg, "error");
                showEmptyState(tableContainerId, msg);
            }
        } catch (error) {
            hideLoading(tableContainerId);
            console.error("fetchResults error:", error);
            const msg = error.message || "An error occurred while loading examination results.";
            showAlert(msg, "error");
            showEmptyState(tableContainerId, msg);
        }
    }

    /**
     * Update summary metrics cards based on retrieved results
     */
    function updateSummaryMetrics(records) {
        const total = records.length;

        if (statTotalEl) statTotalEl.textContent = total;

        if (total === 0) {
            if (statAvgScoreEl) statAvgScoreEl.textContent = "—";
            if (statPassedEl) statPassedEl.textContent = "0";
            if (statPassedDescEl) statPassedDescEl.textContent = "Passing assessments";
            if (statHighestMarksEl) statHighestMarksEl.textContent = "—";
            return;
        }

        let totalPctSum = 0;
        let validPctCount = 0;
        let passedCount = 0;
        let highestMarksObtained = 0;

        records.forEach(r => {
            const marks = parseFloat(r.marks) || 0;
            const maxMarks = parseFloat(r.max_marks) || 0;
            const gradeStr = String(r.grade || "").trim().toUpperCase();

            if (marks > highestMarksObtained) {
                highestMarksObtained = marks;
            }

            if (maxMarks > 0) {
                totalPctSum += (marks / maxMarks) * 100;
                validPctCount++;
            }

            // Consider pass if grade is not F or FAIL or ABSENT
            if (gradeStr !== "F" && gradeStr !== "FAIL" && gradeStr !== "ABSENT") {
                passedCount++;
            }
        });

        if (statAvgScoreEl) {
            if (validPctCount > 0) {
                const avgPct = (totalPctSum / validPctCount).toFixed(1);
                statAvgScoreEl.textContent = `${avgPct}%`;
            } else {
                statAvgScoreEl.textContent = "—";
            }
        }

        if (statPassedEl) statPassedEl.textContent = passedCount;
        if (statPassedDescEl) statPassedDescEl.textContent = `${passedCount} of ${total} passed`;

        if (statHighestMarksEl) statHighestMarksEl.textContent = highestMarksObtained;
    }

    /**
     * Apply client-side search query
     */
    function applyClientFilterAndRender() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

        let filtered = allResults;
        if (query) {
            filtered = allResults.filter(r => {
                const subject = (r.subject_name || "").toLowerCase();
                const code = (r.subject_code || "").toLowerCase();
                const examType = (r.exam_type || "").toLowerCase();
                const gradeStr = (r.grade || "").toLowerCase();
                const faculty = (r.faculty_name || "").toLowerCase();
                const remarks = (r.remarks || "").toLowerCase();
                const year = String(r.academic_year || "").toLowerCase();
                const section = (r.section || "").toLowerCase();
                const course = (r.course_name || r.course_code || "").toLowerCase();

                return subject.includes(query) ||
                       code.includes(query) ||
                       examType.includes(query) ||
                       gradeStr.includes(query) ||
                       faculty.includes(query) ||
                       remarks.includes(query) ||
                       year.includes(query) ||
                       section.includes(query) ||
                       course.includes(query);
            });
        }

        renderResultsTable(filtered);
    }

    /**
     * Render results data table
     */
    function renderResultsTable(data) {
        if (countBadge) {
            countBadge.textContent = `${data.length} ${data.length === 1 ? 'Record' : 'Records'}`;
        }

        if (!data || data.length === 0) {
            showEmptyState(tableContainerId, "No results found.");
            return;
        }

        const columns = [
            {
                key: "result_id",
                label: "ID",
                render: (val) => `<span class="fw-semibold font-monospace small">#${val}</span>`
            },
            {
                key: "subject_name",
                label: "Subject",
                render: (val, row) => `<div><span class="fw-bold">${escapeHtml(val || '—')}</span>` +
                                     (row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : '') +
                                     `</div>`
            },
            {
                key: "exam_type",
                label: "Examination",
                render: (val, row) => `<div><span class="badge bg-light text-dark border">${escapeHtml(val || 'EXAM')}</span>` +
                                     (row.exam_date ? `<br><small class="text-muted font-monospace">${escapeHtml(String(row.exam_date).slice(0, 10))}</small>` : '') +
                                     `</div>`
            },
            {
                key: "marks",
                label: "Marks Obtained",
                render: (val, row) => {
                    const marksNum = parseFloat(val);
                    const maxNum = parseFloat(row.max_marks);
                    if (isNaN(marksNum)) return '—';

                    let pctStr = '';
                    if (!isNaN(maxNum) && maxNum > 0) {
                        const pct = ((marksNum / maxNum) * 100).toFixed(1);
                        pctStr = ` <span class="small text-muted">(${pct}%)</span>`;
                    }
                    return `<span class="fw-bold font-monospace">${marksNum}</span>${maxNum ? ` / <span class="font-monospace text-secondary">${maxNum}</span>` : ''}${pctStr}`;
                }
            },
            {
                key: "grade",
                label: "Grade",
                render: (val) => setBadge(val)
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
    if (gradeInput) {
        gradeInput.addEventListener("change", () => {
            fetchResults();
        });
    }

    if (yearInput) {
        yearInput.addEventListener("change", () => {
            fetchResults();
        });
    }

    if (searchInput) {
        searchInput.addEventListener("input", () => {
            applyClientFilterAndRender();
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            if (gradeInput) gradeInput.value = "";
            if (yearInput) yearInput.value = "";
            if (searchInput) searchInput.value = "";
            fetchResults();
        });
    }

    // Initial Load
    await fetchResults();
});
