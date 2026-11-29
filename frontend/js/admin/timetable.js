/**
 * Academic Administration System
 * Admin Timetable Management Script (Phase 18.3.6)
 *
 * API contract (verified from backend):
 *   GET   /api/timetable            - list with filters
 *   GET   /api/timetable/:id        - single record
 *   POST  /api/timetable            - create
 *   PUT   /api/timetable/:id        - update (day_of_week, start_time, end_time, room_no, status)
 *   PATCH /api/timetable/:id/status - toggle ACTIVE / INACTIVE
 *
 * Supported GET query params (from timetableController.js + timetableService.js):
 *   assignment_id, day_of_week, room_no, status,
 *   faculty_id, subject_id, course_id, academic_year, section
 *
 * Valid days (from timetableService VALID_DAYS):
 *   MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY, SATURDAY, SUNDAY
 *
 * Valid statuses (from timetableService VALID_STATUSES):
 *   ACTIVE, INACTIVE
 *
 * Timetable response fields (from timetableService buildTimetableSelectSQL):
 *   timetable_id, assignment_id, day_of_week, start_time, end_time,
 *   room_no, status, academic_year, section, assignment_status,
 *   subject_id, subject_code, subject_name, subject_semester, subject_credits,
 *   course_id, course_name, course_code,
 *   faculty_id, employee_id, faculty_name,
 *   department_id, department_name, department_code
 *
 * POST body fields (from createTimetable): assignment_id, day_of_week, start_time, end_time, room_no, status
 * PUT  body fields (from updateTimetable): day_of_week, start_time, end_time, room_no, status (assignment_id immutable)
 * PATCH body:  { status: "ACTIVE" | "INACTIVE" }
 *
 * HTTP 409 conflicts:
 *   Room conflict, Faculty conflict, Section conflict
 */

let allTimetableSlots = [];
let allAssignments = [];
let ttBsModal = null;

/** Debounce helper for text inputs that trigger server-side fetches */
function debounce(fn, delay) {
    let timer;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("tt-modal");
    if (modalEl) {
        ttBsModal = new bootstrap.Modal(modalEl);
    }

    // ---- Event Listeners: Row 1 filters ----
    document.getElementById("open-create-tt-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("tt-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("tt-search-input")?.addEventListener("input", applyClientSearch);
    document.getElementById("tt-assignment-filter")?.addEventListener("change", () => loadTimetable());
    document.getElementById("tt-day-filter")?.addEventListener("change", () => loadTimetable());
    document.getElementById("tt-status-filter")?.addEventListener("change", () => loadTimetable());

    // ---- Event Listeners: Row 2 filters ----
    document.getElementById("tt-faculty-filter")?.addEventListener("change", () => loadTimetable());
    document.getElementById("tt-subject-filter")?.addEventListener("change", () => loadTimetable());
    document.getElementById("tt-course-filter")?.addEventListener("change", () => loadTimetable());
    document.getElementById("tt-academic-year-filter")?.addEventListener(
        "input", debounce(() => loadTimetable(), 500)
    );
    document.getElementById("tt-section-filter")?.addEventListener(
        "input", debounce(() => loadTimetable(), 500)
    );
    document.getElementById("tt-room-filter")?.addEventListener(
        "input", debounce(() => loadTimetable(), 500)
    );

    // Clear filters button
    document.getElementById("tt-clear-filters-btn")?.addEventListener("click", clearFilters);

    // Load all master data dropdowns in parallel, then load table
    await Promise.all([
        loadAssignmentsDropdown(),
        loadFacultyDropdown(),
        loadSubjectsDropdown(),
        loadCoursesDropdown()
    ]);
    await loadTimetable();
});

/**
 * Fetch all faculty-subject assignments and populate:
 * - #tt-assignment-filter  (server-side filter dropdown)
 * - #tt-assignment-input   (form dropdown)
 *
 * Assignment response fields used: assignment_id, subject_name, subject_code,
 *   faculty_name (via CONCAT), section, academic_year, status
 */
async function loadAssignmentsDropdown() {
    try {
        const res = await api.get("/faculty-subjects");
        if (res.ok && res.data) {
            allAssignments = res.data.assignments || res.data.data || [];

            // Filter dropdown
            const filterSelect = document.getElementById("tt-assignment-filter");
            if (filterSelect) {
                filterSelect.innerHTML = '<option value="">All Assignments</option>';
                allAssignments.forEach(a => {
                    const subLabel = a.subject_code
                        ? `${a.subject_name} (${a.subject_code})`
                        : (a.subject_name || `Assignment #${a.assignment_id}`);
                    const opt = document.createElement("option");
                    opt.value = a.assignment_id;
                    opt.textContent = `${subLabel} — Sec ${a.section || "A"} [${a.academic_year || "N/A"}]`;
                    filterSelect.appendChild(opt);
                });
            }

            // Form dropdown
            const formSelect = document.getElementById("tt-assignment-input");
            if (formSelect) {
                formSelect.innerHTML = '<option value="">Select Assignment...</option>';
                allAssignments.forEach(a => {
                    const subLabel = a.subject_code
                        ? `${a.subject_name} (${a.subject_code})`
                        : (a.subject_name || `Assignment #${a.assignment_id}`);
                    const isActive = a.status === "ACTIVE";
                    const opt = document.createElement("option");
                    opt.value = a.assignment_id;
                    opt.textContent = `${subLabel} — Sec ${a.section || "A"} [${a.academic_year || "N/A"}]${isActive ? "" : " [INACTIVE]"}`;
                    if (!isActive) opt.classList.add("text-muted");
                    formSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load assignments dropdown");
    }
}

/**
 * Fetch all faculty and populate #tt-faculty-filter.
 * Faculty response fields: faculty_id, first_name, last_name, employee_id
 */
async function loadFacultyDropdown() {
    try {
        const res = await api.get("/faculty");
        if (res.ok && res.data) {
            const facultyList = res.data.faculty || [];
            const select = document.getElementById("tt-faculty-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Faculty</option>';
            facultyList.forEach(f => {
                const fullName = `${f.first_name || ""} ${f.last_name || ""}`.trim();
                const label = f.employee_id ? `${fullName} (${f.employee_id})` : fullName;
                const opt = document.createElement("option");
                opt.value = f.faculty_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load faculty filter dropdown");
    }
}

/**
 * Fetch all subjects and populate #tt-subject-filter.
 * Subject response fields: subject_id, subject_name, subject_code
 */
async function loadSubjectsDropdown() {
    try {
        const res = await api.get("/subjects");
        if (res.ok && res.data) {
            const subjects = res.data.subjects || [];
            const select = document.getElementById("tt-subject-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Subjects</option>';
            subjects.forEach(s => {
                const label = s.subject_code
                    ? `${s.subject_name} (${s.subject_code})`
                    : s.subject_name;
                const opt = document.createElement("option");
                opt.value = s.subject_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load subject filter dropdown");
    }
}

/**
 * Fetch all courses and populate #tt-course-filter.
 * Course response fields: course_id, course_name, course_code
 */
async function loadCoursesDropdown() {
    try {
        const res = await api.get("/courses");
        if (res.ok && res.data) {
            const courses = res.data.courses || [];
            const select = document.getElementById("tt-course-filter");
            if (!select) return;
            select.innerHTML = '<option value="">All Courses</option>';
            courses.forEach(c => {
                const label = c.course_code
                    ? `${c.course_name} (${c.course_code})`
                    : c.course_name;
                const opt = document.createElement("option");
                opt.value = c.course_id;
                opt.textContent = label;
                select.appendChild(opt);
            });
        }
    } catch {
        console.error("Failed to load course filter dropdown");
    }
}

/**
 * Fetch all timetable slots from the API, sending all 9 supported server-side filters.
 *
 * Supported params (verified from timetableController.js + timetableService.js):
 *   assignment_id, day_of_week, room_no, status,
 *   faculty_id, subject_id, course_id, academic_year, section
 */
async function loadTimetable() {
    showLoading("timetable-table-container");
    try {
        const queryParams = new URLSearchParams();

        // Row 1 server-side filters
        const assignmentId = document.getElementById("tt-assignment-filter")?.value;
        const dayOfWeek    = document.getElementById("tt-day-filter")?.value;
        const status       = document.getElementById("tt-status-filter")?.value;

        // Row 2 server-side filters
        const facultyId    = document.getElementById("tt-faculty-filter")?.value;
        const subjectId    = document.getElementById("tt-subject-filter")?.value;
        const courseId     = document.getElementById("tt-course-filter")?.value;
        const academicYear = (document.getElementById("tt-academic-year-filter")?.value || "").trim();
        const section      = (document.getElementById("tt-section-filter")?.value || "").trim();
        const roomNo       = (document.getElementById("tt-room-filter")?.value || "").trim();

        if (assignmentId) queryParams.append("assignment_id", assignmentId);
        if (dayOfWeek)    queryParams.append("day_of_week",   dayOfWeek);
        if (status)       queryParams.append("status",        status);
        if (facultyId)    queryParams.append("faculty_id",    facultyId);
        if (subjectId)    queryParams.append("subject_id",    subjectId);
        if (courseId)     queryParams.append("course_id",     courseId);
        if (academicYear) queryParams.append("academic_year", academicYear);
        if (section)      queryParams.append("section",       section);
        if (roomNo)       queryParams.append("room_no",       roomNo);

        const queryString = queryParams.toString() ? `?${queryParams.toString()}` : "";
        const res = await api.get(`/timetable${queryString}`);

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("timetable-table-container", "Failed to load timetable records.");
            return;
        }

        allTimetableSlots = res.data?.timetable || res.data?.data || [];

        // Apply client-side text search on top of server-filtered results
        applyClientSearch();
    } catch {
        showAlert("An unexpected error occurred while fetching timetable data.", "error");
        showEmptyState("timetable-table-container", "Error loading timetable data.");
    }
}

/**
 * Apply real-time client-side text search across the server-filtered result set.
 * Searches: subject_name, subject_code, faculty_name, room_no, day_of_week.
 */
function applyClientSearch() {
    const search = (document.getElementById("tt-search-input")?.value || "").trim().toLowerCase();

    const filtered = allTimetableSlots.filter(slot => {
        if (!search) return true;
        return (
            (slot.subject_name  && slot.subject_name.toLowerCase().includes(search))  ||
            (slot.subject_code  && slot.subject_code.toLowerCase().includes(search))  ||
            (slot.faculty_name  && slot.faculty_name.toLowerCase().includes(search))  ||
            (slot.room_no       && slot.room_no.toLowerCase().includes(search))       ||
            (slot.day_of_week   && slot.day_of_week.toLowerCase().includes(search))   ||
            (slot.section       && slot.section.toLowerCase().includes(search))
        );
    });

    renderTimetableTable(filtered);
}

/**
 * Reset all 9 server-side filter controls, clear client search, then reload.
 */
function clearFilters() {
    const el = id => document.getElementById(id);

    // Row 1
    const searchInput  = el("tt-search-input");         if (searchInput)  searchInput.value  = "";
    const assignFilter = el("tt-assignment-filter");     if (assignFilter) assignFilter.value = "";
    const dayFilter    = el("tt-day-filter");            if (dayFilter)    dayFilter.value    = "";
    const statusFilter = el("tt-status-filter");         if (statusFilter) statusFilter.value = "";

    // Row 2
    const facultyFilter = el("tt-faculty-filter");       if (facultyFilter)  facultyFilter.value  = "";
    const subjectFilter = el("tt-subject-filter");       if (subjectFilter)  subjectFilter.value  = "";
    const courseFilter  = el("tt-course-filter");        if (courseFilter)   courseFilter.value   = "";
    const yearFilter    = el("tt-academic-year-filter"); if (yearFilter)     yearFilter.value     = "";
    const secFilter     = el("tt-section-filter");       if (secFilter)      secFilter.value      = "";
    const roomFilter    = el("tt-room-filter");          if (roomFilter)     roomFilter.value     = "";

    loadTimetable();
}

/**
 * Render Timetable Data Table.
 * Only uses fields confirmed to exist in the timetableService buildTimetableSelectSQL response.
 */
function renderTimetableTable(slotsList) {
    const columns = [
        { key: "timetable_id", label: "ID" },
        {
            key: "subject_name",
            label: "Subject",
            render: (val, row) => row.subject_code
                ? `${val || "?"} (${row.subject_code})`
                : (val || `Subject #${row.subject_id || ""}`)
        },
        { key: "faculty_name", label: "Faculty", render: (val) => val || "N/A" },
        { key: "academic_year", label: "Academic Year", render: (val) => val || "—" },
        { key: "section", label: "Section", render: (val) => val || "—" },
        { key: "day_of_week", label: "Day" },
        { key: "start_time", label: "Start Time", render: (val) => val ? String(val).slice(0, 5) : "—" },
        { key: "end_time",   label: "End Time",   render: (val) => val ? String(val).slice(0, 5) : "—" },
        { key: "room_no",    label: "Room",       render: (val) => val || "—" },
        {
            key: "status",
            label: "Status",
            render: (val) => {
                if (val === "ACTIVE")   return setBadge("ACTIVE",   "ACTIVE");
                if (val === "INACTIVE") return setBadge("INACTIVE", "INACTIVE");
                return setBadge(val);
            }
        }
    ];

    const options = {
        rowActions: (row) => {
            const toggleLabel  = row.status === "ACTIVE" ? "Deactivate" : "Activate";
            const toggleVariant = row.status === "ACTIVE" ? "btn-outline-warning" : "btn-outline-success";
            // Escape dynamic text for aria-label attribute values
            const escHtml = (s) => s == null ? "" : String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
            const subLabel = escHtml(row.subject_code ? `${row.subject_name || ""} (${row.subject_code})` : (row.subject_name || ""));
            const day = escHtml(row.day_of_week || "");
            const room = escHtml(row.room_no || "");
            const slotDesc = subLabel ? `${subLabel} on ${day}${room ? " in Room " + room : ""}` : `timetable slot #${row.timetable_id}`;

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.timetable_id})" aria-label="Edit timetable slot for ${slotDesc}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.timetable_id}, '${row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}')" aria-label="${toggleLabel} timetable slot for ${slotDesc}">
                    ${toggleLabel}
                </button>
            `;
        }
    };

    renderTable("timetable-table-container", columns, slotsList, options);
}

/**
 * Open Modal for Creating a Timetable Slot (Create Mode).
 */
function openCreateModal() {
    document.getElementById("tt-modal-title").textContent = "Add Timetable Slot";
    document.getElementById("tt-id-input").value = "";

    const assignSelect = document.getElementById("tt-assignment-input");
    if (assignSelect) { assignSelect.value = ""; assignSelect.disabled = false; }

    document.getElementById("tt-day-input").value = "";
    document.getElementById("tt-start-time-input").value = "09:00";
    document.getElementById("tt-end-time-input").value   = "10:00";
    document.getElementById("tt-room-input").value       = "";
    document.getElementById("tt-status-input").value     = "ACTIVE";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (ttBsModal) ttBsModal.show();
}

/**
 * Open Modal for Editing a Timetable Slot (Edit Mode).
 * In edit mode, assignment_id is immutable — dropdown disabled.
 * PUT allows: day_of_week, start_time, end_time, room_no, status
 */
function openEditModal(timetableId) {
    const slot = allTimetableSlots.find(s => s.timetable_id === timetableId);
    if (!slot) return;

    document.getElementById("tt-modal-title").textContent = `Edit Timetable Slot (ID: ${slot.timetable_id})`;
    document.getElementById("tt-id-input").value = slot.timetable_id;

    // assignment_id is immutable on PUT — disable in edit mode
    const assignSelect = document.getElementById("tt-assignment-input");
    if (assignSelect) {
        assignSelect.value    = slot.assignment_id;
        assignSelect.disabled = true;
    }

    document.getElementById("tt-day-input").value         = slot.day_of_week   || "";
    document.getElementById("tt-start-time-input").value  = slot.start_time    ? String(slot.start_time).slice(0, 5) : "";
    document.getElementById("tt-end-time-input").value    = slot.end_time      ? String(slot.end_time).slice(0, 5)   : "";
    document.getElementById("tt-room-input").value        = slot.room_no       || "";
    document.getElementById("tt-status-input").value      = slot.status        || "ACTIVE";
    document.getElementById("modal-alert-container").innerHTML = "";

    if (ttBsModal) ttBsModal.show();
}

/**
 * Form Submit Handler for Create (POST) and Update (PUT) operations.
 *
 * POST body: { assignment_id, day_of_week, start_time, end_time, room_no, status }
 * PUT  body: { day_of_week, start_time, end_time, room_no, status }
 *            (assignment_id is immutable on PUT)
 *
 * Handles HTTP 409 (room / faculty / section conflict) with clear message.
 */
async function handleFormSubmit(e) {
    e.preventDefault();

    const timetableId  = document.getElementById("tt-id-input").value;
    const assignmentId = document.getElementById("tt-assignment-input").value;
    const dayOfWeek    = document.getElementById("tt-day-input").value;
    const startTimeRaw = document.getElementById("tt-start-time-input").value;
    const endTimeRaw   = document.getElementById("tt-end-time-input").value;
    const roomNo       = (document.getElementById("tt-room-input").value || "").trim();
    const status       = document.getElementById("tt-status-input").value;

    const isEdit = Boolean(timetableId);
    const submitBtn = document.getElementById("tt-submit-btn");

    // ---- Client-side validation ----
    if (!isEdit && !assignmentId) {
        showAlert("Please select a faculty subject assignment.", "error", "modal-alert-container", 0);
        return;
    }

    if (!dayOfWeek) {
        showAlert("Please select a day of the week.", "error", "modal-alert-container", 0);
        return;
    }

    if (!startTimeRaw) {
        showAlert("Please enter a valid start time.", "error", "modal-alert-container", 0);
        return;
    }

    if (!endTimeRaw) {
        showAlert("Please enter a valid end time.", "error", "modal-alert-container", 0);
        return;
    }

    // end_time must be strictly greater than start_time (matches backend check)
    if (endTimeRaw <= startTimeRaw) {
        showAlert("End time must be strictly after the start time.", "error", "modal-alert-container", 0);
        return;
    }

    if (roomNo.length > 30) {
        showAlert("Room number must not exceed 30 characters.", "error", "modal-alert-container", 0);
        return;
    }

    // Verify the selected assignment is ACTIVE in create mode
    if (!isEdit && assignmentId) {
        const selAssignment = allAssignments.find(a => String(a.assignment_id) === String(assignmentId));
        if (selAssignment && selAssignment.status !== "ACTIVE") {
            showAlert("Cannot create a timetable slot for an inactive assignment.", "error", "modal-alert-container", 0);
            return;
        }
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Saving...");

    // Normalize times to HH:MM:SS to satisfy backend normalizeTime expectation
    const normalizeToHHMMSS = (t) => t.length === 5 ? `${t}:00` : t;

    try {
        let res;

        if (isEdit) {
            // PUT — assignment_id is immutable; only these fields allowed
            const body = {
                day_of_week: dayOfWeek,
                start_time:  normalizeToHHMMSS(startTimeRaw),
                end_time:    normalizeToHHMMSS(endTimeRaw),
                status
            };
            // room_no: send as empty string if cleared, backend treats "" as null
            body.room_no = roomNo || "";
            res = await api.put(`/timetable/${timetableId}`, body);
        } else {
            // POST
            const body = {
                assignment_id: parseInt(assignmentId, 10),
                day_of_week:   dayOfWeek,
                start_time:    normalizeToHHMMSS(startTimeRaw),
                end_time:      normalizeToHHMMSS(endTimeRaw),
                status
            };
            if (roomNo) body.room_no = roomNo;
            res = await api.post("/timetable", body);
        }

        if (!res.ok) {
            // HTTP 409 = timetable conflict (room, faculty, or section)
            if (res.status === 409) {
                showAlert(
                    `Scheduling conflict detected: ${api.getErrorMessage(res)} Please choose a different time, room, or day to avoid overlapping with an existing timetable entry.`,
                    "error",
                    "modal-alert-container", 0);
            } else {
                showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            }
            resetButton(submitBtn);
            return;
        }

        showAlert(
            res.data?.message || (isEdit ? "Timetable slot updated successfully!" : "Timetable slot created successfully!"),
            "success"
        );
        resetButton(submitBtn);

        if (ttBsModal) ttBsModal.hide();
        await loadTimetable();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler — uses PATCH /api/timetable/:id/status
 * Backend allows: ACTIVE | INACTIVE
 * On activating, backend re-checks room/faculty/section conflicts (409 possible).
 *
 * @param {number} timetableId
 * @param {string} targetStatus  "ACTIVE" | "INACTIVE"
 */
async function handleStatusToggle(timetableId, targetStatus) {
    const confirmed = await showConfirmModal({
        title:          "Confirm Status Change",
        message:        `Are you sure you want to set timetable slot #${timetableId} to ${targetStatus}?`,
        confirmText:    `Set ${targetStatus}`,
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/timetable/${timetableId}/status`, { status: targetStatus });
        if (!res.ok) {
            // HTTP 409 on activation = conflict with existing active slot
            if (res.status === 409) {
                showAlert(
                    `Cannot activate this slot: ${api.getErrorMessage(res)} A conflict exists with another active timetable entry.`,
                    "error", "alert-container", 0);
            } else {
                showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            }
            return;
        }

        showAlert(
            res.data?.message || `Timetable slot status updated to ${targetStatus}.`,
            "success"
        );
        await loadTimetable();
    } catch {
        showAlert("An unexpected error occurred while updating timetable status.", "error");
    }
}
