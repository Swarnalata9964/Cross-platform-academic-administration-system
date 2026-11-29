/**
 * Academic Administration System
 * Student Portal - Class Timetable Module (Phase 19.7)
 *
 * READ-ONLY interface for authenticated STUDENT users to view their weekly class schedule.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // Enforce Student Role Access
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Set User Email in Sidebar Footer
    const userEmailEl = document.getElementById("user-display-email");
    if (userEmailEl) userEmailEl.textContent = currentUser.email;

    let allTimetableSlots = [];

    // DOM Elements
    const daySelect = document.getElementById("filter-day");
    const statusSelect = document.getElementById("filter-status");
    const yearInput = document.getElementById("filter-year");
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("btn-clear-filters");
    const countBadge = document.getElementById("timetable-count-badge");
    const tableContainerId = "timetable-table-container";

    // Day of week sorting order map
    const DAY_ORDER = {
        "MONDAY": 1,
        "TUESDAY": 2,
        "WEDNESDAY": 3,
        "THURSDAY": 4,
        "FRIDAY": 5,
        "SATURDAY": 6,
        "SUNDAY": 7
    };

    /**
     * Format time string (e.g. "09:00:00" -> "09:00")
     */
    function formatTime(timeStr) {
        if (!timeStr) return "—";
        const parts = String(timeStr).split(":");
        if (parts.length >= 2) {
            return `${parts[0]}:${parts[1]}`;
        }
        return timeStr;
    }

    /**
     * Fetch timetable records from backend
     * GET /api/timetable?day_of_week=...&status=...&academic_year=...
     */
    async function fetchTimetable() {
        showLoading(tableContainerId);

        try {
            const params = new URLSearchParams();

            const dayFilter = daySelect ? daySelect.value.trim() : "";
            const statusFilter = statusSelect ? statusSelect.value.trim() : "";
            const yearFilter = yearInput ? yearInput.value.trim() : "";

            if (dayFilter) params.append("day_of_week", dayFilter);
            if (statusFilter) params.append("status", statusFilter);
            if (yearFilter) params.append("academic_year", yearFilter);

            const queryString = params.toString();
            const queryPath = `/timetable${queryString ? `?${queryString}` : ""}`;

            const response = await api.get(queryPath);

            if (response && response.ok && response.data?.success) {
                allTimetableSlots = Array.isArray(response.data.timetable) ? response.data.timetable : [];
                applyClientFilterAndRender();
            } else {
                hideLoading(tableContainerId);
                const msg = api.getErrorMessage(response) || "Failed to load timetable records.";
                showAlert(msg, "error");
                showEmptyState(tableContainerId, msg);
            }
        } catch (error) {
            hideLoading(tableContainerId);
            console.error("fetchTimetable error:", error);
            const msg = error.message || "An error occurred while loading timetable records.";
            showAlert(msg, "error");
            showEmptyState(tableContainerId, msg);
        }
    }

    /**
     * Apply client-side search query & logical day/time sorting
     */
    function applyClientFilterAndRender() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

        let filtered = allTimetableSlots;
        if (query) {
            filtered = allTimetableSlots.filter(t => {
                const subject = (t.subject_name || "").toLowerCase();
                const code = (t.subject_code || "").toLowerCase();
                const faculty = (t.faculty_name || "").toLowerCase();
                const room = (t.room_no || "").toLowerCase();
                const day = (t.day_of_week || "").toLowerCase();
                const year = String(t.academic_year || "").toLowerCase();
                const section = (t.section || "").toLowerCase();
                const course = (t.course_name || t.course_code || "").toLowerCase();

                return subject.includes(query) ||
                       code.includes(query) ||
                       faculty.includes(query) ||
                       room.includes(query) ||
                       day.includes(query) ||
                       year.includes(query) ||
                       section.includes(query) ||
                       course.includes(query);
            });
        }

        // Sort logically by day of week, then by start_time
        filtered.sort((a, b) => {
            const dayA = DAY_ORDER[String(a.day_of_week || "").toUpperCase()] || 99;
            const dayB = DAY_ORDER[String(b.day_of_week || "").toUpperCase()] || 99;

            if (dayA !== dayB) return dayA - dayB;

            const timeA = String(a.start_time || "");
            const timeB = String(b.start_time || "");
            return timeA.localeCompare(timeB);
        });

        renderTimetable(filtered);
    }

    /**
     * Render timetable data table
     */
    function renderTimetable(data) {
        if (countBadge) {
            countBadge.textContent = `${data.length} ${data.length === 1 ? 'Slot' : 'Slots'}`;
        }

        if (!data || data.length === 0) {
            showEmptyState(tableContainerId, "No timetable records found.");
            return;
        }

        const columns = [
            {
                key: "timetable_id",
                label: "Slot ID",
                render: (val) => `<span class="fw-semibold font-monospace small">#${val}</span>`
            },
            {
                key: "day_of_week",
                label: "Day",
                render: (val) => {
                    const dayStr = String(val || '').toUpperCase();
                    return `<span class="badge bg-primary font-monospace">${escapeHtml(dayStr)}</span>`;
                }
            },
            {
                key: "start_time",
                label: "Time Slot",
                render: (val, row) => {
                    const startFormatted = formatTime(val);
                    const endFormatted = formatTime(row.end_time);
                    return `<span class="fw-bold font-monospace">${startFormatted} - ${endFormatted}</span>`;
                }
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
                label: "Faculty / Instructor",
                render: (val) => val ? escapeHtml(val) : '<span class="text-muted">—</span>'
            },
            {
                key: "room_no",
                label: "Room No.",
                render: (val) => val ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(String(val))}</span>` : '<span class="text-muted">—</span>'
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
    if (daySelect) {
        daySelect.addEventListener("change", () => {
            fetchTimetable();
        });
    }

    if (statusSelect) {
        statusSelect.addEventListener("change", () => {
            fetchTimetable();
        });
    }

    if (yearInput) {
        yearInput.addEventListener("change", () => {
            fetchTimetable();
        });
    }

    if (searchInput) {
        searchInput.addEventListener("input", () => {
            applyClientFilterAndRender();
        });
    }

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            if (daySelect) daySelect.value = "";
            if (statusSelect) statusSelect.value = "";
            if (yearInput) yearInput.value = "";
            if (searchInput) searchInput.value = "";
            fetchTimetable();
        });
    }

    // Initial Load
    await fetchTimetable();
});
