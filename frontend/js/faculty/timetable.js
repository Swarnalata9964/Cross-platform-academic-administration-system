/**
 * Academic Administration System
 * Faculty Portal - Timetable Controller (Phase 20.8)
 *
 * READ-ONLY page displaying weekly class timetable slots for subjects assigned
 * to the authenticated FACULTY member.
 *
 * Security Architecture:
 *   The backend (timetableController.js, listTimetable) enforces server-side faculty
 *   scoping: for any FACULTY-authenticated request to GET /api/timetable, the
 *   backend overwrites filters.faculty_id with the authenticated faculty's own
 *   faculty_id (derived from the JWT via req.user.user_id), regardless of any
 *   client-supplied query parameter.
 *
 *   In addition, this frontend uses assignment-scoped loading defense-in-depth:
 *   1. Authenticate user via auth.guardPage(["FACULTY"])
 *   2. GET /api/faculty — resolve state.facultyId dynamically (no hardcoded ID)
 *   3. GET /api/faculty-subjects?faculty_id=${state.facultyId} — retrieve assignment IDs
 *   4. If 0 assignments: do NOT call /api/timetable — show empty state immediately
 *   5. For each assignment_id, issue: GET /api/timetable?assignment_id=${assignmentId}
 *   6. Combine responses using Promise.allSettled for resilience
 *   7. Deduplicate combined records by timetable_id
 *   8. Sort by Day of Week (Monday -> Sunday) and then start_time
 *   9. Read-only: No POST, PUT, PATCH, or DELETE requests exist in this file
 */

"use strict";

let state = {
    facultyId: null,
    timetable: [],
    dayFilter: "",
    statusFilter: "",
    academicYearFilter: "",
    searchQuery: ""
};

const DAY_ORDER = {
    "MONDAY": 1,
    "TUESDAY": 2,
    "WEDNESDAY": 3,
    "THURSDAY": 4,
    "FRIDAY": 5,
    "SATURDAY": 6,
    "SUNDAY": 7
};

document.addEventListener("DOMContentLoaded", async () => {
    // ── 1. Guard — enforce FACULTY role ──────────────────────────────────────
    const currentUser = await auth.guardPage(["FACULTY"]);
    if (!currentUser) return; // Guard redirected

    // ── 2. Show user email in sidebar footer ─────────────────────────────────
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // ── 3. Resolve faculty identity dynamically ──────────────────────────────
    try {
        const facRes = await api.get("/faculty");
        if (facRes.ok && Array.isArray(facRes.data?.faculty)) {
            const facultyProfile = facRes.data.faculty.find(
                f => f.user_id === currentUser.user_id
            );
            if (facultyProfile) {
                state.facultyId = facultyProfile.faculty_id;
            }
        }
    } catch (err) {
        console.error("Could not resolve faculty profile:", err);
    }

    if (!state.facultyId) {
        showEmptyState("timetable-table-container", "Faculty profile could not be resolved. Please contact an Administrator.");
        resetStats();
        return;
    }

    // ── 4. Event listeners for filters & search ───────────────────────────────
    const daySelect = document.getElementById("filter-day");
    if (daySelect) {
        daySelect.addEventListener("change", (e) => {
            state.dayFilter = e.target.value;
            renderFilteredTimetable();
        });
    }

    const statusSelect = document.getElementById("filter-status");
    if (statusSelect) {
        statusSelect.addEventListener("change", (e) => {
            state.statusFilter = e.target.value;
            renderFilteredTimetable();
        });
    }

    const aySelect = document.getElementById("filter-academic-year");
    if (aySelect) {
        aySelect.addEventListener("change", (e) => {
            state.academicYearFilter = e.target.value;
            renderFilteredTimetable();
        });
    }

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            state.searchQuery = (e.target.value || "").trim().toLowerCase();
            renderFilteredTimetable();
        });
    }

    // ── 5. Fetch timetable records ───────────────────────────────────────────
    await loadFacultyTimetable();
});

/**
 * Fetch timetable records safely using assignment-scoped queries & faculty scoping
 */
async function loadFacultyTimetable() {
    const containerId = "timetable-table-container";
    showLoading(containerId);

    try {
        // Step 1: Retrieve subject assignments for the resolved faculty_id
        const subjectsRes = await api.get(`/faculty-subjects?faculty_id=${state.facultyId}`);

        if (!subjectsRes.ok) {
            resetStats();
            showEmptyState(containerId, "Could not load faculty subject assignments.");
            return;
        }

        const assignments = subjectsRes.data?.assignments || [];

        // Step 2: If no assignments, do NOT call /api/timetable
        if (assignments.length === 0) {
            state.timetable = [];
            resetStats();
            showEmptyState(containerId, "No timetable slots found. No subject assignments are currently associated with your faculty account.");
            updateRecordBadge(0);
            return;
        }

        // Step 3: Extract unique assignment_id values
        const assignmentIds = [...new Set(
            assignments.map(a => a.assignment_id).filter(Boolean)
        )];

        // Step 4: Request GET /api/timetable?assignment_id=<id> for each assignment
        const timetablePromises = assignmentIds.map(
            id => api.get(`/timetable?assignment_id=${id}`)
        );

        // Also query GET /api/timetable?faculty_id=<state.facultyId> for completeness
        timetablePromises.push(api.get(`/timetable?faculty_id=${state.facultyId}`));

        // Step 5: Use Promise.allSettled for resilience
        const responses = await Promise.allSettled(timetablePromises);

        let combined = [];
        for (const res of responses) {
            if (res.status === "fulfilled" && res.value.ok && Array.isArray(res.value.data?.timetable)) {
                combined.push(...res.value.data.timetable);
            }
        }

        // Step 6: Deduplicate combined records by timetable_id
        const seenIds = new Set();
        state.timetable = combined.filter(t => {
            if (!t || !t.timetable_id) return false;
            if (seenIds.has(t.timetable_id)) return false;
            seenIds.add(t.timetable_id);
            return true;
        });

        // Populate Academic Year dropdown dynamically
        populateAcademicYearDropdown();

        // Calculate summary statistics from actual returned fields
        const totalSlots = state.timetable.length;

        const activeSlots = state.timetable.filter(t => t.status === "ACTIVE").length;

        const distinctSubjects = new Set(
            state.timetable.map(t => t.subject_id).filter(Boolean)
        ).size;

        const distinctRooms = new Set(
            state.timetable.map(t => t.room_no).filter(r => r && String(r).trim() !== "")
        ).size;

        const distinctSections = new Set(
            state.timetable.map(t => t.section).filter(s => s && String(s).trim() !== "")
        ).size;

        setStatText("stat-total-count", totalSlots);
        setStatText("stat-active-count", activeSlots);
        setStatText("stat-subjects-count", distinctSubjects);
        setStatText("stat-rooms-count", distinctRooms);
        setStatText("stat-sections-count", distinctSections);

        if (totalSlots === 0) {
            showEmptyState(containerId, "No timetable slots found for your assigned subjects.");
            updateRecordBadge(0);
            return;
        }

        renderFilteredTimetable();
    } catch (err) {
        console.error("loadFacultyTimetable error:", err);
        resetStats();
        showEmptyState(containerId, "An error occurred while loading timetable schedule.");
    }
}

/**
 * Populate the Academic Year dropdown dynamically from actual response records.
 */
function populateAcademicYearDropdown() {
    const aySelect = document.getElementById("filter-academic-year");
    if (!aySelect) return;

    const years = [...new Set(
        state.timetable.map(t => t.academic_year).filter(Boolean)
    )].sort();

    aySelect.innerHTML = '<option value="">All Academic Years</option>';
    years.forEach(y => {
        const opt = document.createElement("option");
        opt.value = y;
        opt.textContent = y;
        aySelect.appendChild(opt);
    });
}

/**
 * Filter timetable records by day, status, academic year, and search query,
 * sort by Day of Week order and start_time, then render table.
 */
function renderFilteredTimetable() {
    const containerId = "timetable-table-container";

    let filtered = state.timetable.slice();

    // 1. Filter by day of week
    if (state.dayFilter) {
        filtered = filtered.filter(t => (t.day_of_week || "").toUpperCase() === state.dayFilter.toUpperCase());
    }

    // 2. Filter by status
    if (state.statusFilter) {
        filtered = filtered.filter(t => (t.status || "").toUpperCase() === state.statusFilter.toUpperCase());
    }

    // 3. Filter by academic year
    if (state.academicYearFilter) {
        filtered = filtered.filter(t => t.academic_year === state.academicYearFilter);
    }

    // 4. Filter by search query (subject name, code, room, section, academic year, day)
    if (state.searchQuery) {
        const q = state.searchQuery;
        filtered = filtered.filter(t => {
            const subjectName = (t.subject_name || "").toLowerCase();
            const subjectCode = (t.subject_code || "").toLowerCase();
            const room        = (t.room_no || "").toLowerCase();
            const section     = (t.section || "").toLowerCase();
            const academicYear= (t.academic_year || "").toLowerCase();
            const day         = (t.day_of_week || "").toLowerCase();
            const status      = (t.status || "").toLowerCase();
            return (
                subjectName.includes(q) ||
                subjectCode.includes(q) ||
                room.includes(q) ||
                section.includes(q) ||
                academicYear.includes(q) ||
                day.includes(q) ||
                status.includes(q)
            );
        });
    }

    updateRecordBadge(filtered.length);

    if (filtered.length === 0) {
        showEmptyState(containerId, "No timetable slots match your selected filters.");
        return;
    }

    // Sort by Day of Week order (MONDAY=1 ... SUNDAY=7) and then start_time
    filtered.sort((a, b) => {
        const dayA = DAY_ORDER[(a.day_of_week || "").toUpperCase()] || 99;
        const dayB = DAY_ORDER[(b.day_of_week || "").toUpperCase()] || 99;
        if (dayA !== dayB) return dayA - dayB;
        return (a.start_time || "").localeCompare(b.start_time || "");
    });

    const columns = [
        {
            key: "day_of_week",
            label: "Day",
            render: (val) => {
                const day = escapeHtml((val || "—").toUpperCase());
                return `<span class="badge bg-dark font-monospace">${day}</span>`;
            }
        },
        {
            key: "start_time",
            label: "Time Slot",
            render: (val, row) => {
                const start = formatTime(val);
                const end   = formatTime(row.end_time);
                return `<span class="font-monospace fw-semibold">${start} – ${end}</span>`;
            }
        },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => {
                const title = escapeHtml(val || "—");
                const code  = row.subject_code
                    ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>`
                    : "";
                return `<div><span class="fw-bold">${title}</span>${code}</div>`;
            }
        },
        {
            key: "section",
            label: "Section & Year",
            render: (val, row) => {
                const secStr = val ? `<span class="badge bg-light text-dark border me-1">Sec ${escapeHtml(val)}</span>` : "";
                const ayStr  = row.academic_year ? `<span class="small text-muted font-monospace">${escapeHtml(row.academic_year)}</span>` : "";
                return `<div>${secStr}${ayStr}</div>`;
            }
        },
        {
            key: "room_no",
            label: "Room",
            render: (val) =>
                val && String(val).trim() !== ""
                    ? `<span class="fw-semibold font-monospace">${escapeHtml(val)}</span>`
                    : `<span class="text-muted">—</span>`
        },
        {
            key: "status",
            label: "Status",
            render: (val) => {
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
 * Format HH:MM:SS or HH:MM time string to 12-hour AM/PM format (e.g. 09:00 AM)
 * @param {string} timeStr
 * @returns {string}
 */
function formatTime(timeStr) {
    if (!timeStr) return "—";
    const parts = String(timeStr).split(":");
    if (parts.length < 2) return String(timeStr);
    let hours = parseInt(parts[0], 10);
    const minutes = parts[1].padStart(2, "0");
    if (isNaN(hours)) return String(timeStr);
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12;
    if (hours === 0) hours = 12;
    const hoursStr = String(hours).padStart(2, "0");
    return `${hoursStr}:${minutes} ${ampm}`;
}

/**
 * Reset all summary stat cards to 0.
 */
function resetStats() {
    setStatText("stat-total-count", 0);
    setStatText("stat-active-count", 0);
    setStatText("stat-subjects-count", 0);
    setStatText("stat-rooms-count", 0);
    setStatText("stat-sections-count", 0);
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
    if (badgeEl) badgeEl.textContent = `${count} slot${count === 1 ? "" : "s"}`;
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
