/**
 * Academic Administration System
 * Faculty Portal - Subject Assignments Controller (Phase 20.3)
 *
 * READ-ONLY page displaying subject assignments for the authenticated FACULTY member.
 *
 * Faculty identity resolution method:
 *   1. Authenticate user via auth.guardPage(["FACULTY"])
 *   2. Issue GET /api/faculty
 *   3. Match row where f.user_id === currentUser.user_id
 *   4. Request GET /api/faculty-subjects?faculty_id=${faculty_id}
 *   5. Render authenticated Faculty member's subject assignments only
 */

let state = {
    facultyId: null,
    assignments: [],
    statusFilter: "ACTIVE",
    searchQuery: ""
};

document.addEventListener("DOMContentLoaded", async () => {
    // ── 1. Guard — enforce FACULTY role ──────────────────────────────────────
    const currentUser = await auth.guardPage(["FACULTY"]);
    if (!currentUser) return; // Guard redirected

    // ── 2. Show user email in sidebar footer ─────────────────────────────────
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // ── 3. Resolve faculty identity internally ─────────────────────────────────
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
        showEmptyState("assignments-table-container", "Faculty profile could not be resolved. Please contact an Administrator.");
        setStatText("stat-total-count", "—");
        setStatText("stat-active-count", "—");
        setStatText("stat-inactive-count", "—");
        return;
    }

    // ── 4. Set up event listeners for filters & search ────────────────────────
    const statusSelect = document.getElementById("filter-status");
    if (statusSelect) {
        state.statusFilter = statusSelect.value;
        statusSelect.addEventListener("change", (e) => {
            state.statusFilter = e.target.value;
            renderFilteredAssignments();
        });
    }

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            state.searchQuery = (e.target.value || "").trim().toLowerCase();
            renderFilteredAssignments();
        });
    }

    // ── 5. Fetch assignments ──────────────────────────────────────────────────
    await loadFacultyAssignments();
});

/**
 * Fetch all subject assignments for the resolved faculty_id
 */
async function loadFacultyAssignments() {
    const containerId = "assignments-table-container";
    showLoading(containerId);

    try {
        const res = await api.get(`/faculty-subjects?faculty_id=${state.facultyId}`);

        if (!res.ok) {
            setStatText("stat-total-count", "—");
            setStatText("stat-active-count", "—");
            setStatText("stat-inactive-count", "—");
            showEmptyState(containerId, "Could not load subject assignments.");
            return;
        }

        state.assignments = res.data?.assignments || [];

        // Update summary stat cards
        const total = state.assignments.length;
        const active = state.assignments.filter(a => a.status === "ACTIVE").length;
        const inactive = state.assignments.filter(a => a.status === "INACTIVE").length;

        setStatText("stat-total-count", total);
        setStatText("stat-active-count", active);
        setStatText("stat-inactive-count", inactive);

        if (total === 0) {
            showEmptyState(containerId, "No subject assignments found.");
            updateRecordBadge(0);
            return;
        }

        renderFilteredAssignments();
    } catch (err) {
        console.error("loadFacultyAssignments error:", err);
        setStatText("stat-total-count", "—");
        setStatText("stat-active-count", "—");
        setStatText("stat-inactive-count", "—");
        showEmptyState(containerId, "An error occurred while loading subject assignments.");
    }
}

/**
 * Filter assignments by status & search query, then render table
 */
function renderFilteredAssignments() {
    const containerId = "assignments-table-container";

    let filtered = state.assignments.slice();

    // 1. Filter by status
    if (state.statusFilter) {
        filtered = filtered.filter(a => a.status === state.statusFilter);
    }

    // 2. Filter by search query
    if (state.searchQuery) {
        const q = state.searchQuery;
        filtered = filtered.filter(a => {
            const subjectName = (a.subject_name || "").toLowerCase();
            const subjectCode = (a.subject_code || "").toLowerCase();
            const courseName = (a.course_name || "").toLowerCase();
            const courseCode = (a.course_code || "").toLowerCase();
            const academicYear = (a.academic_year || "").toLowerCase();
            const section = (a.section || "").toLowerCase();
            return (
                subjectName.includes(q) ||
                subjectCode.includes(q) ||
                courseName.includes(q) ||
                courseCode.includes(q) ||
                academicYear.includes(q) ||
                section.includes(q)
            );
        });
    }

    updateRecordBadge(filtered.length);

    if (filtered.length === 0) {
        showEmptyState(containerId, "No subject assignments match your selected filters.");
        return;
    }

    const columns = [
        {
            key: "subject_code",
            label: "Subject Code",
            render: (val) =>
                val
                    ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(val)}</span>`
                    : `<span class="text-muted">—</span>`
        },
        {
            key: "subject_name",
            label: "Subject Name",
            render: (val) => `<span class="fw-bold">${escapeHtml(val || "—")}</span>`
        },
        {
            key: "course_name",
            label: "Course",
            render: (val, row) =>
                `<span class="small">${escapeHtml(val || "—")}` +
                (row.course_code ? ` <span class="badge bg-light text-dark border font-monospace">${escapeHtml(row.course_code)}</span>` : "") +
                `</span>`
        },
        {
            key: "subject_semester",
            label: "Semester",
            render: (val) =>
                val ? `<span class="badge bg-secondary font-monospace">Sem ${val}</span>` : `<span class="text-muted">—</span>`
        },
        {
            key: "subject_credits",
            label: "Credits",
            render: (val) =>
                val !== null && val !== undefined
                    ? `<span class="font-monospace fw-semibold">${val}</span>`
                    : `<span class="text-muted">—</span>`
        },
        {
            key: "academic_year",
            label: "Academic Year",
            render: (val) => `<span class="small font-monospace">${escapeHtml(val || "—")}</span>`
        },
        {
            key: "section",
            label: "Section",
            render: (val) => `<span class="badge bg-light text-dark border">${escapeHtml(val || "—")}</span>`
        },
        {
            key: "status",
            label: "Status",
            render: (val) => setBadge(val)
        }
    ];

    renderTable(containerId, columns, filtered);
}

/**
 * Helper: safely set textContent of a stat element
 */
function setStatText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}

/**
 * Helper: update total count badge
 */
function updateRecordBadge(count) {
    const badgeEl = document.getElementById("record-count-badge");
    if (badgeEl) badgeEl.textContent = `${count} record${count === 1 ? "" : "s"}`;
}

/**
 * Helper: escape HTML string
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
