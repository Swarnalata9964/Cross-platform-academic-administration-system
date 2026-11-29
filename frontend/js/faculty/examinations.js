/**
 * Academic Administration System
 * Faculty Portal - Examinations Controller (Phase 20.6)
 *
 * READ-ONLY page displaying examination schedules for subjects assigned to the authenticated FACULTY member.
 *
 * Strict Security Scoping Workflow:
 *   1. Authenticate user via auth.guardPage(["FACULTY"])
 *   2. Issue GET /api/faculty and match row where f.user_id === currentUser.user_id to derive state.facultyId internally
 *   3. Issue GET /api/faculty-subjects?faculty_id=${state.facultyId} to retrieve only this Faculty's assigned subjects
 *   4. Extract assignment_id values
 *   5. If 0 assignments exist, do NOT call /api/examinations at all.
 *   6. For each assignment_id, issue GET /api/examinations?assignment_id=${id} (enforces server-side data isolation)
 *   7. Combine and deduplicate returned examination records by exam_id
 *   8. NEVER issue an unscoped GET /api/examinations call
 */

let state = {
    facultyId: null,
    examinations: [],
    statusFilter: "",
    typeFilter: "",
    dateFilter: "",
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
        showEmptyState("examinations-table-container", "Faculty profile could not be resolved. Please contact an Administrator.");
        resetStats();
        return;
    }

    // ── 4. Event listeners for filters & search ───────────────────────────────
    const statusSelect = document.getElementById("filter-status");
    if (statusSelect) {
        statusSelect.addEventListener("change", (e) => {
            state.statusFilter = e.target.value;
            renderFilteredExaminations();
        });
    }

    const typeSelect = document.getElementById("filter-type");
    if (typeSelect) {
        typeSelect.addEventListener("change", (e) => {
            state.typeFilter = e.target.value;
            renderFilteredExaminations();
        });
    }

    const dateInput = document.getElementById("filter-date");
    if (dateInput) {
        dateInput.addEventListener("change", (e) => {
            state.dateFilter = e.target.value;
            renderFilteredExaminations();
        });
    }

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            state.searchQuery = (e.target.value || "").trim().toLowerCase();
            renderFilteredExaminations();
        });
    }

    // ── 5. Fetch examinations safely ──────────────────────────────────────────
    await loadFacultyExaminations();
});

/**
 * Fetch examinations safely using server-side assignment_id filter:
 * 1. GET /api/faculty-subjects?faculty_id=${state.facultyId} to get this Faculty's subject assignments.
 * 2. If 0 assignments exist, do NOT call /api/examinations, show empty state immediately.
 * 3. Extract unique assignment_id values.
 * 4. For EACH assignment_id, call GET /api/examinations?assignment_id=${assignmentId}.
 * 5. Combine and deduplicate returned examination arrays by exam_id.
 */
async function loadFacultyExaminations() {
    const containerId = "examinations-table-container";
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

        // Step 2: Handle empty assignment case — do NOT call /api/examinations without assignment_id
        if (assignments.length === 0) {
            state.examinations = [];
            resetStats();
            showEmptyState(containerId, "No examinations found.");
            updateRecordBadge(0);
            return;
        }

        // Step 3: Extract unique assignment_id values
        const assignmentIds = [...new Set(
            assignments.map(a => a.assignment_id).filter(Boolean)
        )];

        // Step 4: Request GET /api/examinations?assignment_id=<assignmentId> for each assignment
        const examPromises = assignmentIds.map(
            id => api.get(`/examinations?assignment_id=${id}`)
        );

        const responses = await Promise.allSettled(examPromises);

        let combined = [];
        for (const res of responses) {
            if (res.status === "fulfilled" && res.value.ok && Array.isArray(res.value.data?.examinations)) {
                combined.push(...res.value.data.examinations);
            }
        }

        // Step 5: Deduplicate combined results by exam_id
        const seenIds = new Set();
        state.examinations = combined.filter(ex => {
            if (!ex || !ex.exam_id) return false;
            if (seenIds.has(ex.exam_id)) return false;
            seenIds.add(ex.exam_id);
            return true;
        });

        // Populate Exam Type dropdown dynamically
        populateTypeDropdown();

        // Calculate summary statistics
        const total = state.examinations.length;
        const scheduled = state.examinations.filter(e => e.status === "SCHEDULED").length;
        const completed = state.examinations.filter(e => e.status === "COMPLETED").length;
        const cancelled = state.examinations.filter(e => e.status === "CANCELLED").length;
        const distinctSubjects = new Set(
            state.examinations.map(e => e.subject_id).filter(Boolean)
        ).size;

        setStatText("stat-total-count", total);
        setStatText("stat-scheduled-count", scheduled);
        setStatText("stat-completed-count", completed);
        setStatText("stat-cancelled-count", cancelled);
        setStatText("stat-subjects-count", distinctSubjects);

        if (total === 0) {
            showEmptyState(containerId, "No examinations found.");
            updateRecordBadge(0);
            return;
        }

        renderFilteredExaminations();
    } catch (err) {
        console.error("loadFacultyExaminations error:", err);
        resetStats();
        showEmptyState(containerId, "An error occurred while loading examinations.");
    }
}

/**
 * Dynamically populate Exam Type dropdown based on returned examination records
 */
function populateTypeDropdown() {
    const typeSelect = document.getElementById("filter-type");
    if (!typeSelect) return;

    const types = [...new Set(
        state.examinations.map(e => e.exam_type).filter(Boolean)
    )].sort();

    typeSelect.innerHTML = '<option value="">All Exam Types</option>';
    types.forEach(t => {
        const opt = document.createElement("option");
        opt.value = t;
        opt.textContent = t;
        typeSelect.appendChild(opt);
    });
}

/**
 * Filter examinations by status, exam type, date & search query, then render table
 */
function renderFilteredExaminations() {
    const containerId = "examinations-table-container";

    let filtered = state.examinations.slice();

    // 1. Filter by status
    if (state.statusFilter) {
        filtered = filtered.filter(e => e.status === state.statusFilter);
    }

    // 2. Filter by exam type
    if (state.typeFilter) {
        filtered = filtered.filter(e => e.exam_type === state.typeFilter);
    }

    // 3. Filter by exam date
    if (state.dateFilter) {
        filtered = filtered.filter(e => e.exam_date === state.dateFilter);
    }

    // 4. Filter by search query
    if (state.searchQuery) {
        const q = state.searchQuery;
        filtered = filtered.filter(e => {
            const subjectName = (e.subject_name || "").toLowerCase();
            const subjectCode = (e.subject_code || "").toLowerCase();
            const examType = (e.exam_type || "").toLowerCase();
            const courseName = (e.course_name || "").toLowerCase();
            const courseCode = (e.course_code || "").toLowerCase();
            const section = (e.section || "").toLowerCase();
            const academicYear = (e.academic_year || "").toLowerCase();
            return (
                subjectName.includes(q) ||
                subjectCode.includes(q) ||
                examType.includes(q) ||
                courseName.includes(q) ||
                courseCode.includes(q) ||
                section.includes(q) ||
                academicYear.includes(q)
            );
        });
    }

    updateRecordBadge(filtered.length);

    if (filtered.length === 0) {
        showEmptyState(containerId, "No examinations match your selected filters.");
        return;
    }

    // Sort by exam date (upcoming first)
    filtered.sort((a, b) => new Date(a.exam_date) - new Date(b.exam_date));

    const columns = [
        {
            key: "exam_date",
            label: "Exam Date",
            render: (val) => `<span class="fw-bold font-monospace">${formatDate(val)}</span>`
        },
        {
            key: "start_time",
            label: "Start Time",
            render: (val) => `<span class="fw-bold font-monospace">${formatTime(val)}</span>`
        },
        {
            key: "exam_type",
            label: "Exam Type",
            render: (val) => `<span class="badge bg-secondary font-monospace">${escapeHtml(val || "—")}</span>`
        },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => {
                const title = escapeHtml(val || "—");
                const code = row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : "";
                return `<div><span class="fw-bold">${title}</span>${code}</div>`;
            }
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
            key: "section",
            label: "Section",
            render: (val) => `<span class="badge bg-light text-dark border">${escapeHtml(val || "—")}</span>`
        },
        {
            key: "academic_year",
            label: "Academic Year",
            render: (val) => `<span class="small font-monospace">${escapeHtml(val || "—")}</span>`
        },
        {
            key: "max_marks",
            label: "Max Marks",
            render: (val) =>
                val !== null && val !== undefined
                    ? `<span class="font-monospace fw-semibold">${val}</span>`
                    : `<span class="text-muted">—</span>`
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
 * Helper: reset summary stats to 0
 */
function resetStats() {
    setStatText("stat-total-count", 0);
    setStatText("stat-scheduled-count", 0);
    setStatText("stat-completed-count", 0);
    setStatText("stat-cancelled-count", 0);
    setStatText("stat-subjects-count", 0);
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
 * Helper: format time string HH:MM:SS -> HH:MM
 */
function formatTime(t) {
    if (!t) return "—";
    const parts = String(t).split(":");
    return parts.length >= 2 ? `${parts[0]}:${parts[1]}` : t;
}

/**
 * Helper: format date string YYYY-MM-DD -> short locale date
 */
function formatDate(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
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
