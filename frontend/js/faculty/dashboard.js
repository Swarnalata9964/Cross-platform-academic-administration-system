/**
 * Academic Administration System
 * Faculty Portal - Dashboard Controller (Phase 20.1)
 *
 * READ-ONLY dashboard for authenticated FACULTY users.
 *
 * Verified API scoping behaviour:
 *  - GET /api/timetable      → server auto-scopes to faculty via getFacultyByUserId
 *  - GET /api/results        → server auto-scopes to faculty via getFacultyByUserId
 *  - GET /api/notifications  → server auto-scopes to faculty (creator/recipient/broadcast)
 *  - GET /api/faculty-subjects → NOT auto-scoped; requires faculty_id query param
 *  - GET /api/examinations   → NOT auto-scoped for FACULTY; requires faculty_id query param
 *  - GET /api/attendance     → NOT auto-scoped for FACULTY; returns all
 *  - GET /api/faculty        → returns all faculty; resolve own record by matching user_id
 *
 * Faculty identity (faculty_id) is resolved safely:
 *   1. Call GET /api/faculty (returns list; each row contains user_id)
 *   2. Find the row where row.user_id === currentUser.user_id
 *   3. Use that row's faculty_id for subsequent filtered queries
 *   No frontend faculty_id override is ever sent for auto-scoped endpoints.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // ── 1. Guard — enforce FACULTY role ──────────────────────────────────────
    const currentUser = await auth.guardPage(["FACULTY"]);
    if (!currentUser) return; // guard redirected

    // ── 2. Show user email in sidebar footer ─────────────────────────────────
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // ── 3. Resolve faculty profile (faculty_id, name, etc.) ──────────────────
    let facultyProfile = null;

    try {
        const res = await api.get("/faculty");
        if (res.ok && Array.isArray(res.data?.faculty)) {
            facultyProfile = res.data.faculty.find(
                f => f.user_id === currentUser.user_id
            ) || null;
        }
    } catch (err) {
        console.error("Could not resolve faculty profile:", err);
    }

    // Populate welcome card
    const welcomeEl = document.getElementById("welcome-message");
    if (welcomeEl) {
        if (facultyProfile) {
            const name = [facultyProfile.first_name, facultyProfile.last_name]
                .filter(Boolean).join(" ");
            welcomeEl.textContent = `Welcome back, ${name || currentUser.email}`;
        } else {
            welcomeEl.textContent = `Welcome back, ${currentUser.email}`;
        }
    }

    // Populate profile card details
    if (facultyProfile) {
        const fields = {
            "profile-employee-id": facultyProfile.employee_id || "—",
            "profile-designation": facultyProfile.designation || "—",
            "profile-department":  facultyProfile.department_name || "—",
            "profile-status":      facultyProfile.status || "—",
            "profile-email":       facultyProfile.email || currentUser.email
        };
        for (const [id, val] of Object.entries(fields)) {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        }
    }

    // ── 4. Load all dashboard widgets in parallel (resilient) ────────────────
    if (facultyProfile) {
        await Promise.allSettled([
            loadAssignmentsWidget(facultyProfile.faculty_id),
            loadTimetableWidget(),
            loadExaminationsWidget(facultyProfile.faculty_id),
            loadResultsWidget(),
            loadNotificationsWidget()
        ]);
    } else {
        // Faculty profile unresolvable — show fallback states
        setStatText("stat-assignments-count", "—");
        showEmptyState("timetable-widget-container", "Faculty profile could not be loaded.");
        showEmptyState("examinations-widget-container", "Faculty profile could not be loaded.");
        showEmptyState("results-widget-container", "Faculty profile could not be loaded.");
        showEmptyState("notifications-widget-container", "Faculty profile could not be loaded.");
    }
});

/**
 * Helper: safely set textContent of a stat element.
 */
function setStatText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}

/**
 * Helper: escape HTML for safe inline rendering.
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

/**
 * Helper: format a time string "HH:MM:SS" → "HH:MM".
 */
function formatTime(t) {
    if (!t) return "—";
    const parts = String(t).split(":");
    return parts.length >= 2 ? `${parts[0]}:${parts[1]}` : t;
}

/**
 * Helper: format an ISO/MySQL date-time string to a short readable form.
 */
function formatDate(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}

/* ============================================================
   WIDGET 1 — Subject Assignments (requires faculty_id filter)
   GET /api/faculty-subjects?faculty_id=<id>&status=ACTIVE
   Response: { success, count, assignments: [...] }
   Confirmed fields: assignment_id, faculty_id, subject_id, subject_name,
     subject_code, subject_semester, subject_credits, course_name, course_code,
     academic_year, section, status
   ============================================================ */
async function loadAssignmentsWidget(facultyId) {
    const containerId = "assignments-widget-container";
    showLoading(containerId);

    try {
        const res = await api.get(`/faculty-subjects?faculty_id=${facultyId}&status=ACTIVE`);

        if (!res.ok) {
            setStatText("stat-assignments-count", "—");
            showEmptyState(containerId, "Could not load subject assignments.");
            return;
        }

        const assignments = res.data?.assignments || [];
        setStatText("stat-assignments-count", assignments.length);

        if (assignments.length === 0) {
            showEmptyState(containerId, "No active subject assignments found.");
            return;
        }

        const columns = [
            {
                key: "subject_name",
                label: "Subject",
                render: (val, row) =>
                    `<div><span class="fw-bold">${escapeHtml(val || "—")}</span>` +
                    (row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : "") +
                    `</div>`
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
                key: "academic_year",
                label: "Year / Section",
                render: (val, row) =>
                    `<span class="small">${escapeHtml(val || "—")} / ` +
                    `<span class="badge bg-light text-dark border">${escapeHtml(row.section || "—")}</span></span>`
            },
            {
                key: "subject_semester",
                label: "Semester",
                render: (val) => val ? `<span class="badge bg-secondary font-monospace">Sem ${val}</span>` : "—"
            },
            {
                key: "status",
                label: "Status",
                render: (val) => setBadge(val)
            }
        ];

        renderTable(containerId, columns, assignments);
    } catch (err) {
        console.error("loadAssignmentsWidget error:", err);
        setStatText("stat-assignments-count", "—");
        showEmptyState(containerId, "An error occurred while loading subject assignments.");
    }
}

/* ============================================================
   WIDGET 2 — Timetable (server auto-scopes to faculty)
   GET /api/timetable?status=ACTIVE
   Response: { success, count, timetable: [...] }
   Confirmed fields: timetable_id, day_of_week, start_time, end_time,
     subject_name, subject_code, faculty_name, room_no, academic_year,
     section, status
   ============================================================ */
async function loadTimetableWidget() {
    const containerId = "timetable-widget-container";
    showLoading(containerId);

    // Day sort order
    const DAY_ORDER = {
        MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3,
        THURSDAY: 4, FRIDAY: 5, SATURDAY: 6, SUNDAY: 7
    };

    try {
        const res = await api.get("/timetable?status=ACTIVE");

        if (!res.ok) {
            setStatText("stat-timetable-count", "—");
            showEmptyState(containerId, "Could not load timetable.");
            return;
        }

        const slots = res.data?.timetable || [];
        setStatText("stat-timetable-count", slots.length);

        if (slots.length === 0) {
            showEmptyState(containerId, "No timetable slots found.");
            return;
        }

        // Sort by day, then start_time
        const sorted = slots.slice().sort((a, b) => {
            const dayA = DAY_ORDER[String(a.day_of_week || "").toUpperCase()] || 99;
            const dayB = DAY_ORDER[String(b.day_of_week || "").toUpperCase()] || 99;
            if (dayA !== dayB) return dayA - dayB;
            return String(a.start_time || "").localeCompare(String(b.start_time || ""));
        });

        // Show at most 7 upcoming slots on the dashboard
        const preview = sorted.slice(0, 7);

        const columns = [
            {
                key: "day_of_week",
                label: "Day",
                render: (val) =>
                    `<span class="badge bg-primary font-monospace">${escapeHtml(String(val || "").toUpperCase())}</span>`
            },
            {
                key: "start_time",
                label: "Time",
                render: (val, row) =>
                    `<span class="fw-bold font-monospace">${formatTime(val)} – ${formatTime(row.end_time)}</span>`
            },
            {
                key: "subject_name",
                label: "Subject",
                render: (val, row) =>
                    `<div><span class="fw-bold">${escapeHtml(val || "—")}</span>` +
                    (row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : "") +
                    `</div>`
            },
            {
                key: "room_no",
                label: "Room",
                render: (val) =>
                    val
                        ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(String(val))}</span>`
                        : `<span class="text-muted">—</span>`
            },
            {
                key: "academic_year",
                label: "Year / Sec",
                render: (val, row) =>
                    `<span class="small">${escapeHtml(val || "—")} / ${escapeHtml(row.section || "—")}</span>`
            }
        ];

        renderTable(containerId, columns, preview);
    } catch (err) {
        console.error("loadTimetableWidget error:", err);
        setStatText("stat-timetable-count", "—");
        showEmptyState(containerId, "An error occurred while loading timetable.");
    }
}

/* ============================================================
   WIDGET 3 — Examinations (filter by faculty_id; NOT auto-scoped)
   GET /api/examinations?faculty_id=<id>&status=SCHEDULED
   Response: { success, count, examinations: [...] }
   Confirmed fields: exam_id, assignment_id, exam_type, exam_date,
     start_time, max_marks, status, academic_year, section, subject_name,
     subject_code, course_name, course_code, faculty_name
   ============================================================ */
async function loadExaminationsWidget(facultyId) {
    const containerId = "examinations-widget-container";
    showLoading(containerId);

    try {
        const res = await api.get(`/examinations?faculty_id=${facultyId}&status=SCHEDULED`);

        if (!res.ok) {
            setStatText("stat-exams-count", "—");
            showEmptyState(containerId, "Could not load examinations.");
            return;
        }

        const exams = res.data?.examinations || [];
        setStatText("stat-exams-count", exams.length);

        if (exams.length === 0) {
            showEmptyState(containerId, "No scheduled examinations found.");
            return;
        }

        // Sort soonest first
        const sorted = exams.slice().sort(
            (a, b) => new Date(a.exam_date) - new Date(b.exam_date)
        );

        const preview = sorted.slice(0, 5);

        const columns = [
            {
                key: "exam_date",
                label: "Date",
                render: (val) =>
                    `<span class="fw-bold small">${formatDate(val)}</span>`
            },
            {
                key: "exam_type",
                label: "Type",
                render: (val) =>
                    `<span class="badge bg-secondary">${escapeHtml(val || "—")}</span>`
            },
            {
                key: "subject_name",
                label: "Subject",
                render: (val, row) =>
                    `<div><span class="fw-bold">${escapeHtml(val || "—")}</span>` +
                    (row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : "") +
                    `</div>`
            },
            {
                key: "academic_year",
                label: "Year / Sec",
                render: (val, row) =>
                    `<span class="small">${escapeHtml(val || "—")} / ${escapeHtml(row.section || "—")}</span>`
            },
            {
                key: "max_marks",
                label: "Max Marks",
                render: (val) => `<span class="font-monospace">${val !== null && val !== undefined ? val : "—"}</span>`
            },
            {
                key: "status",
                label: "Status",
                render: (val) => setBadge(val)
            }
        ];

        renderTable(containerId, columns, preview);
    } catch (err) {
        console.error("loadExaminationsWidget error:", err);
        setStatText("stat-exams-count", "—");
        showEmptyState(containerId, "An error occurred while loading examinations.");
    }
}

/* ============================================================
   WIDGET 4 — Results (server auto-scopes to faculty)
   GET /api/results
   Response: { success, count, results: [...] }
   ============================================================ */
async function loadResultsWidget() {
    const containerId = "results-widget-container";
    showLoading(containerId);

    try {
        const res = await api.get("/results");

        if (!res.ok) {
            setStatText("stat-results-count", "—");
            showEmptyState(containerId, "Could not load results.");
            return;
        }

        const results = res.data?.results || [];
        setStatText("stat-results-count", results.length);

        if (results.length === 0) {
            showEmptyState(containerId, "No results recorded for your assigned subjects yet.");
            return;
        }

        // Show most recent 5
        const preview = results.slice(0, 5);

        const columns = [
            {
                key: "student_first_name",
                label: "Student",
                render: (val, row) => {
                    const first = escapeHtml(row.student_first_name || val || "");
                    const last = escapeHtml(row.student_last_name || "");
                    const name = [first, last].filter(Boolean).join(" ") || "—";
                    const usn = row.usn ? `<br><small class="text-muted font-monospace">${escapeHtml(row.usn)}</small>` : "";
                    return `<div>${name}${usn}</div>`;
                }
            },
            {
                key: "subject_name",
                label: "Subject",
                render: (val, row) =>
                    `<div><span class="fw-bold">${escapeHtml(val || "—")}</span>` +
                    (row.subject_code ? `<br><small class="text-muted font-monospace">${escapeHtml(row.subject_code)}</small>` : "") +
                    `</div>`
            },
            {
                key: "exam_type",
                label: "Exam",
                render: (val) =>
                    `<span class="badge bg-secondary small">${escapeHtml(val || "—")}</span>`
            },
            {
                key: "marks",
                label: "Marks",
                render: (val, row) => {
                    const marksVal = (val !== null && val !== undefined) ? val : row.marks;
                    if (marksVal === null || marksVal === undefined) return "—";
                    const max = row.max_marks ? ` / ${row.max_marks}` : "";
                    return `<span class="font-monospace fw-bold">${marksVal}${max}</span>`;
                }
            },
            {
                key: "grade",
                label: "Grade",
                render: (val) =>
                    val ? `<span class="badge bg-light text-dark border fw-bold font-monospace">${escapeHtml(String(val))}</span>` : "—"
            },
            {
                key: "exam_status",
                label: "Status",
                render: (val, row) => setBadge(val || row.exam_status || row.status)
            }
        ];

        renderTable(containerId, columns, preview);
    } catch (err) {
        console.error("loadResultsWidget error:", err);
        setStatText("stat-results-count", "—");
        showEmptyState(containerId, "An error occurred while loading results.");
    }
}

/* ============================================================
   WIDGET 5 — Notifications (server auto-scopes to faculty)
   GET /api/notifications?active_only=true
   Response: { success, count, notifications: [...] }
   Confirmed fields: notification_id, title, message, target_role,
     recipient_user_id, created_at, expires_at, status,
     creator_email, creator_role
   ============================================================ */
async function loadNotificationsWidget() {
    const containerId = "notifications-widget-container";
    showLoading(containerId);

    try {
        const res = await api.get("/notifications?active_only=true");

        if (!res.ok) {
            setStatText("stat-notifications-count", "—");
            showEmptyState(containerId, "Could not load notifications.");
            return;
        }

        const notifications = res.data?.notifications || [];
        setStatText("stat-notifications-count", notifications.length);

        if (notifications.length === 0) {
            showEmptyState(containerId, "No active notifications.");
            return;
        }

        // Sort newest first
        const sorted = notifications.slice().sort(
            (a, b) => new Date(b.created_at) - new Date(a.created_at)
        );

        const preview = sorted.slice(0, 5);

        const columns = [
            {
                key: "title",
                label: "Title",
                render: (val) => `<span class="fw-bold">${escapeHtml(val || "—")}</span>`
            },
            {
                key: "message",
                label: "Message",
                render: (val) => {
                    const escaped = escapeHtml(val || "—");
                    if (escaped.length > 100) {
                        return `<span title="${escaped}">${escaped.substring(0, 100)}&hellip;</span>`;
                    }
                    return `<span>${escaped}</span>`;
                }
            },
            {
                key: "target_role",
                label: "Audience",
                render: (val, row) => {
                    if (row.recipient_user_id) return `<span class="badge bg-info text-dark">Personal</span>`;
                    if (val === "FACULTY") return `<span class="badge bg-secondary">All Faculty</span>`;
                    if (!val && !row.recipient_user_id) return `<span class="badge bg-warning text-dark">Global</span>`;
                    return `<span class="badge bg-light text-dark border">${escapeHtml(val)}</span>`;
                }
            },
            {
                key: "created_at",
                label: "Sent On",
                render: (val) => `<span class="small text-secondary">${formatDate(val)}</span>`
            },
            {
                key: "status",
                label: "Status",
                render: (val) => setBadge(val)
            }
        ];

        renderTable(containerId, columns, preview);
    } catch (err) {
        console.error("loadNotificationsWidget error:", err);
        setStatText("stat-notifications-count", "—");
        showEmptyState(containerId, "An error occurred while loading notifications.");
    }
}
