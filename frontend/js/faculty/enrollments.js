/**
 * Academic Administration System
 * Faculty Portal - Enrollments Controller
 *
 * Faculty-Owned Academic Operation:
 * - Faculty members enroll students into subjects assigned to them.
 * - Faculty can view, edit, and toggle status (ACTIVE/INACTIVE) of enrollments for their assigned subjects.
 * - Server-side authorization strictly enforces faculty ownership (HTTP 403 on violations).
 */

let state = {
    facultyId: null,
    enrollments: [],
    assignments: [],
    students: [],
    statusFilter: "ACTIVE",
    searchQuery: ""
};

let enrollmentBsModal = null;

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
        showEmptyState("enrollments-table-container", "Faculty profile could not be resolved. Please contact an Administrator.");
        setStatText("stat-total-count", "—");
        setStatText("stat-active-count", "—");
        setStatText("stat-inactive-count", "—");
        setStatText("stat-subjects-count", "—");
        return;
    }

    // ── 4. Initialize Modal & Event Listeners ──────────────────────────────────
    const modalEl = document.getElementById("enrollment-modal");
    if (modalEl) {
        enrollmentBsModal = new bootstrap.Modal(modalEl);
    }

    document.getElementById("open-create-enrollment-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("enrollment-form")?.addEventListener("submit", handleFormSubmit);

    const statusSelect = document.getElementById("filter-status");
    if (statusSelect) {
        state.statusFilter = statusSelect.value;
        statusSelect.addEventListener("change", (e) => {
            state.statusFilter = e.target.value;
            renderFilteredEnrollments();
        });
    }

    const searchInput = document.getElementById("search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            state.searchQuery = (e.target.value || "").trim().toLowerCase();
            renderFilteredEnrollments();
        });
    }

    // ── 5. Fetch dependencies and enrollments safely ───────────────────────────
    await Promise.all([
        loadAssignmentsDropdown(),
        loadStudentsDropdown()
    ]);
    await loadFacultyEnrollments();
});

/**
 * Fetch subject assignments belonging to this faculty and populate modal dropdown
 */
async function loadAssignmentsDropdown() {
    try {
        const subjectsRes = await api.get(`/faculty-subjects?faculty_id=${state.facultyId}`);
        if (subjectsRes.ok) {
            state.assignments = subjectsRes.data?.assignments || [];
            const selectEl = document.getElementById("enrollment-assignment-input");
            if (selectEl) {
                selectEl.innerHTML = '<option value="">Select Assigned Subject...</option>';
                state.assignments.forEach(a => {
                    const subLabel = a.subject_code ? `${a.subject_code} - ${a.subject_name}` : (a.subject_name || `Assignment #${a.assignment_id}`);
                    const opt = document.createElement("option");
                    opt.value = a.assignment_id;
                    opt.textContent = `${subLabel} (Sec: ${a.section || 'N/A'}, Term: ${a.academic_year || 'N/A'})`;
                    selectEl.appendChild(opt);
                });
            }
        }
    } catch (err) {
        console.error("loadAssignmentsDropdown error:", err);
    }
}

/**
 * Fetch active students list and populate modal dropdown
 */
async function loadStudentsDropdown() {
    try {
        const res = await api.get("/students");
        if (res.ok && res.data) {
            state.students = res.data.students || res.data.data || [];
            const selectEl = document.getElementById("enrollment-student-input");
            if (selectEl) {
                selectEl.innerHTML = '<option value="">Select Student...</option>';
                state.students.forEach(s => {
                    const fullName = s.first_name ? `${s.first_name} ${s.last_name || ''}`.trim() : `Student #${s.student_id}`;
                    const opt = document.createElement("option");
                    opt.value = s.student_id;
                    opt.textContent = s.usn ? `${s.usn} - ${fullName}` : fullName;
                    selectEl.appendChild(opt);
                });
            }
        }
    } catch (err) {
        console.error("loadStudentsDropdown error:", err);
    }
}

/**
 * Fetch enrollments safely using server-side assignment_id filter:
 */
async function loadFacultyEnrollments() {
    const containerId = "enrollments-table-container";
    showLoading(containerId);

    try {
        const assignments = state.assignments;

        if (assignments.length === 0) {
            state.enrollments = [];
            setStatText("stat-total-count", 0);
            setStatText("stat-active-count", 0);
            setStatText("stat-inactive-count", 0);
            setStatText("stat-subjects-count", 0);
            showEmptyState(containerId, "No student enrollments found. No subjects currently assigned.");
            updateRecordBadge(0);
            return;
        }

        const assignmentIds = [...new Set(
            assignments.map(a => a.assignment_id).filter(Boolean)
        )];

        const enrollmentPromises = assignmentIds.map(
            id => api.get(`/enrollments?assignment_id=${id}`)
        );

        const responses = await Promise.all(enrollmentPromises);

        let combinedEnrollments = [];
        for (const res of responses) {
            if (res.ok && Array.isArray(res.data?.enrollments)) {
                combinedEnrollments.push(...res.data.enrollments);
            }
        }

        const seenIds = new Set();
        state.enrollments = combinedEnrollments.filter(e => {
            if (!e || !e.enrollment_id) return false;
            if (seenIds.has(e.enrollment_id)) return false;
            seenIds.add(e.enrollment_id);
            return true;
        });

        const total = state.enrollments.length;
        const active = state.enrollments.filter(e => e.status === "ACTIVE").length;
        const inactive = state.enrollments.filter(e => e.status === "INACTIVE").length;
        const distinctSubjects = new Set(
            state.enrollments.map(e => e.subject_id).filter(Boolean)
        ).size;

        setStatText("stat-total-count", total);
        setStatText("stat-active-count", active);
        setStatText("stat-inactive-count", inactive);
        setStatText("stat-subjects-count", distinctSubjects);

        if (total === 0) {
            showEmptyState(containerId, "No student enrollments found.");
            updateRecordBadge(0);
            return;
        }

        renderFilteredEnrollments();
    } catch (err) {
        console.error("loadFacultyEnrollments error:", err);
        setStatText("stat-total-count", "—");
        setStatText("stat-active-count", "—");
        setStatText("stat-inactive-count", "—");
        setStatText("stat-subjects-count", "—");
        showEmptyState(containerId, "An error occurred while loading student enrollments.");
    }
}

/**
 * Filter enrollments by status & search query, then render table
 */
function renderFilteredEnrollments() {
    const containerId = "enrollments-table-container";

    let filtered = state.enrollments.slice();

    if (state.statusFilter) {
        filtered = filtered.filter(e => e.status === state.statusFilter);
    }

    if (state.searchQuery) {
        const q = state.searchQuery;
        filtered = filtered.filter(e => {
            const usn = (e.student_usn || "").toLowerCase();
            const studentName = (e.student_name || "").toLowerCase();
            const studentEmail = (e.student_email || "").toLowerCase();
            const subjectName = (e.subject_name || "").toLowerCase();
            const subjectCode = (e.subject_code || "").toLowerCase();
            const courseName = (e.student_course_name || "").toLowerCase();
            const courseCode = (e.student_course_code || "").toLowerCase();
            const academicYear = (e.academic_year || "").toLowerCase();
            const section = (e.section || "").toLowerCase();
            return (
                usn.includes(q) ||
                studentName.includes(q) ||
                studentEmail.includes(q) ||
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
        showEmptyState(containerId, "No student enrollments match your selected filters.");
        return;
    }

    const columns = [
        {
            key: "student_usn",
            label: "USN",
            render: (val) =>
                val
                    ? `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(val)}</span>`
                    : `<span class="text-muted">—</span>`
        },
        {
            key: "student_name",
            label: "Student Name",
            render: (val, row) => {
                const name = escapeHtml(val || "—");
                const email = row.student_email ? `<br><small class="text-muted">${escapeHtml(row.student_email)}</small>` : "";
                return `<div><span class="fw-bold">${name}</span>${email}</div>`;
            }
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
            key: "student_course_name",
            label: "Course",
            render: (val, row) =>
                `<span class="small">${escapeHtml(val || "—")}` +
                (row.student_course_code ? ` <span class="badge bg-light text-dark border font-monospace">${escapeHtml(row.student_course_code)}</span>` : "") +
                `</span>`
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
            key: "enrolled_on",
            label: "Enrolled On",
            render: (val) => `<span class="small text-secondary">${formatDate(val)}</span>`
        },
        {
            key: "status",
            label: "Status",
            render: (val) => setBadge(val)
        }
    ];

    const options = {
        rowActions: (row) => {
            const toggleText = row.status === "ACTIVE" ? "Deactivate" : "Activate";
            const toggleVariant = row.status === "ACTIVE" ? "btn-outline-warning" : "btn-outline-success";
            const esc = escapeHtml(row.student_name || "student");

            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.enrollment_id})" aria-label="Edit enrollment for ${esc}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.enrollment_id}, '${row.status}')" aria-label="${toggleText} enrollment for ${esc}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable(containerId, columns, filtered, options);
}

/**
 * Clear validation errors on modal form
 */
function clearEnrollmentFormErrors() {
    const alertEl = document.getElementById("modal-alert-container");
    if (alertEl) alertEl.innerHTML = "";
    ["enrollment-student-input", "enrollment-assignment-input", "enrollment-date-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Creating Enrollment
 */
function openCreateModal() {
    document.getElementById("enrollment-modal-title").textContent = "Enroll Student";
    document.getElementById("enrollment-id-input").value = "";
    
    const studentSelect = document.getElementById("enrollment-student-input");
    if (studentSelect) { studentSelect.value = ""; studentSelect.disabled = false; }
    
    const assignmentSelect = document.getElementById("enrollment-assignment-input");
    if (assignmentSelect) { assignmentSelect.value = ""; assignmentSelect.disabled = false; }
    
    document.getElementById("enrollment-date-input").value = new Date().toISOString().slice(0, 10);
    document.getElementById("enrollment-status-input").value = "ACTIVE";
    clearEnrollmentFormErrors();

    if (enrollmentBsModal) enrollmentBsModal.show();
}

/**
 * Open Modal for Editing Enrollment
 */
function openEditModal(enrollmentId) {
    const enrollment = state.enrollments.find(e => e.enrollment_id === enrollmentId);
    if (!enrollment) return;

    document.getElementById("enrollment-modal-title").textContent = `Edit Enrollment (ID: ${enrollment.enrollment_id})`;
    document.getElementById("enrollment-id-input").value = enrollment.enrollment_id;
    
    const studentSelect = document.getElementById("enrollment-student-input");
    if (studentSelect) {
        studentSelect.value = enrollment.student_id;
        studentSelect.disabled = true; // student immutable on edit
    }
    
    const assignmentSelect = document.getElementById("enrollment-assignment-input");
    if (assignmentSelect) {
        assignmentSelect.value = enrollment.assignment_id;
        assignmentSelect.disabled = true; // assignment immutable on edit
    }

    document.getElementById("enrollment-date-input").value = enrollment.enrolled_on || "";
    document.getElementById("enrollment-status-input").value = enrollment.status || "ACTIVE";
    clearEnrollmentFormErrors();

    if (enrollmentBsModal) enrollmentBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Enrollment
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const enrollmentId = document.getElementById("enrollment-id-input").value;
    const studentId = document.getElementById("enrollment-student-input").value;
    const assignmentId = document.getElementById("enrollment-assignment-input").value;
    const enrolledOn = document.getElementById("enrollment-date-input").value;
    const status = document.getElementById("enrollment-status-input").value;

    const isEdit = Boolean(enrollmentId);
    const submitBtn = document.getElementById("enrollment-submit-btn");

    clearEnrollmentFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!isEdit && !studentId) {
        setFieldError("enrollment-student-input", "Please select a student.");
        return;
    }

    if (!isEdit && !assignmentId) {
        setFieldError("enrollment-assignment-input", "Please select an assigned subject.");
        return;
    }

    if (!enrolledOn) {
        setFieldError("enrollment-date-input", "Please select an enrollment date.");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Enrolling...");

    try {
        let res;
        if (isEdit) {
            res = await api.put(`/enrollments/${enrollmentId}`, {
                enrolled_on: enrolledOn,
                status: status
            });
        } else {
            res = await api.post("/enrollments", {
                student_id: parseInt(studentId, 10),
                assignment_id: parseInt(assignmentId, 10),
                enrolled_on: enrolledOn,
                status: status
            });
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Enrollment updated successfully!" : "Student enrolled successfully!"), "success");
        resetButton(submitBtn);

        if (enrollmentBsModal) enrollmentBsModal.hide();
        await loadFacultyEnrollments();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(enrollmentId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change enrollment ID ${enrollmentId} status to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/enrollments/${enrollmentId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Enrollment status updated to ${targetStatus}.`, "success");
        await loadFacultyEnrollments();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function setStatText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
}

function updateRecordBadge(count) {
    const badgeEl = document.getElementById("record-count-badge");
    if (badgeEl) badgeEl.textContent = `${count} record${count === 1 ? "" : "s"}`;
}

function formatDate(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}

function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
