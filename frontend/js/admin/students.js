/**
 * Academic Administration System
 * Admin Student Management Page Script
 */

let allStudents = [];
let allCourses = [];
let allStudentUsers = [];
let studentBsModal = null;
let studentDetailsBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modals
    const modalEl = document.getElementById("student-modal");
    if (modalEl) studentBsModal = new bootstrap.Modal(modalEl);

    const detailsModalEl = document.getElementById("student-details-modal");
    if (detailsModalEl) studentDetailsBsModal = new bootstrap.Modal(detailsModalEl);

    // Attach Event Listeners
    document.getElementById("open-create-student-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("student-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("student-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("student-course-filter")?.addEventListener("change", applyFilters);
    document.getElementById("student-status-filter")?.addEventListener("change", applyFilters);

    // Initial Dependency & Data Fetch
    await loadDependencies();
    await loadStudents();
});

/**
 * Fetch Users (role=STUDENT) and Courses for dropdowns
 */
async function loadDependencies() {
    try {
        const [usersRes, coursesRes] = await Promise.all([
            api.get("/users"),
            api.get("/courses")
        ]);

        if (usersRes.ok && usersRes.data) {
            const users = usersRes.data.users || [];
            allStudentUsers = users.filter(u => u.role === "STUDENT");
        }

        if (coursesRes.ok && coursesRes.data) {
            allCourses = coursesRes.data.courses || [];

            // Populate Course Filter dropdown
            const courseFilterSelect = document.getElementById("student-course-filter");
            if (courseFilterSelect) {
                courseFilterSelect.innerHTML = '<option value="">All Courses</option>';
                allCourses.forEach(c => {
                    const opt = document.createElement("option");
                    opt.value = c.course_id;
                    opt.textContent = `${c.course_name} (${c.course_code})`;
                    courseFilterSelect.appendChild(opt);
                });
            }

            // Populate Form Course Select dropdown
            const formCourseSelect = document.getElementById("student-course-input");
            if (formCourseSelect) {
                formCourseSelect.innerHTML = '<option value="">Select Course...</option>';
                allCourses.forEach(c => {
                    const opt = document.createElement("option");
                    opt.value = c.course_id;
                    opt.textContent = `${c.course_name} (${c.course_code})`;
                    formCourseSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load student dependencies");
    }
}

/**
 * Populate User dropdown for Create/Edit Modal
 * @param {number|null} currentUserId - If editing, preserve current user_id
 */
function populateUserDropdown(currentUserId = null) {
    const userSelect = document.getElementById("student-user-input");
    if (!userSelect) return;

    // Determine assigned user IDs across students (excluding current student if editing)
    const assignedUserIds = new Set(
        allStudents
            .filter(s => currentUserId === null || s.user_id !== currentUserId)
            .map(s => s.user_id)
    );

    userSelect.innerHTML = '<option value="">Select Student User Account...</option>';
    allStudentUsers.forEach(u => {
        const isAssigned = assignedUserIds.has(u.user_id);
        const opt = document.createElement("option");
        opt.value = u.user_id;
        opt.textContent = `${u.email} (ID: ${u.user_id})${isAssigned ? ' — [Already Linked]' : ''}`;
        if (isAssigned && u.user_id !== currentUserId) {
            opt.disabled = true;
        }
        userSelect.appendChild(opt);
    });

    if (currentUserId) {
        userSelect.value = currentUserId;
    }
}

/**
 * Fetch all students from API
 */
async function loadStudents() {
    showLoading("students-table-container");
    try {
        const res = await api.get("/students");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("students-table-container", "Failed to load students.");
            return;
        }

        allStudents = res.data?.students || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching students.", "error");
        showEmptyState("students-table-container", "Error loading student data.");
    }
}

/**
 * Apply search, course, and status filters
 */
function applyFilters() {
    const search = (document.getElementById("student-search-input")?.value || "").trim().toLowerCase();
    const courseId = document.getElementById("student-course-filter")?.value || "";
    const status = document.getElementById("student-status-filter")?.value || "";

    const filtered = allStudents.filter(s => {
        const fullName = `${s.first_name || ''} ${s.last_name || ''}`.toLowerCase();
        const matchesSearch = !search ||
            (s.usn && s.usn.toLowerCase().includes(search)) ||
            fullName.includes(search) ||
            (s.email && s.email.toLowerCase().includes(search));
        const matchesCourse = !courseId || String(s.course_id) === String(courseId);
        const matchesStatus = !status || s.status === status;
        return matchesSearch && matchesCourse && matchesStatus;
    });

    renderStudentsTable(filtered);
}

/**
 * Render Students Table
 */
function renderStudentsTable(studentsList) {
    const columns = [
        { key: "usn", label: "USN" },
        {
            key: "first_name",
            label: "Full Name",
            render: (val, row) => `${val} ${row.last_name || ''}`.trim()
        },
        { key: "email", label: "User Email", render: (val) => val || "—" },
        {
            key: "course_name",
            label: "Course",
            render: (val, row) => val ? `${val} (${row.course_code || ''})` : `Course #${row.course_id}`
        },
        { key: "current_semester", label: "Sem" },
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
            // Escape dynamic text values for safe use in HTML attribute values (aria-label)
            const escHtml = (s) => s == null ? "" : String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
            const fullName = `${escHtml(row.first_name)} ${escHtml(row.last_name || "")}`.trim();
            const usn = escHtml(row.usn || "");

            return `
                <button type="button" class="btn btn-sm btn-outline-info me-1" onclick="openDetailsModal(${row.student_id})" aria-label="View student ${fullName}${usn ? " (" + usn + ")" : ""}">
                    View
                </button>
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.student_id})" aria-label="Edit student ${fullName}${usn ? " (" + usn + ")" : ""}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.student_id}, '${row.status}')" aria-label="${toggleText} student ${fullName}${usn ? " (" + usn + ")" : ""}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("students-table-container", columns, studentsList, options);
}

function clearStudentFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["student-user-input", "student-usn-input", "student-firstname-input", "student-course-input", "student-semester-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Student Creation
 */
function openCreateModal() {
    document.getElementById("student-modal-title").textContent = "Create Student Profile";
    document.getElementById("student-id-input").value = "";
    document.getElementById("student-usn-input").value = "";
    document.getElementById("student-firstname-input").value = "";
    document.getElementById("student-lastname-input").value = "";
    document.getElementById("student-dob-input").value = "";
    document.getElementById("student-gender-input").value = "";
    document.getElementById("student-phone-input").value = "";
    document.getElementById("student-address-input").value = "";
    document.getElementById("student-course-input").value = "";
    document.getElementById("student-semester-input").value = "1";
    document.getElementById("student-admission-date-input").value = "";
    document.getElementById("student-status-input").value = "ACTIVE";
    clearStudentFormErrors();

    populateUserDropdown(null);

    if (studentBsModal) studentBsModal.show();
}

/**
 * Open Modal for Editing Student
 */
function openEditModal(studentId) {
    const student = allStudents.find(s => s.student_id === studentId);
    if (!student) return;

    document.getElementById("student-modal-title").textContent = `Edit Student Profile (USN: ${student.usn})`;
    document.getElementById("student-id-input").value = student.student_id;
    document.getElementById("student-usn-input").value = student.usn;
    document.getElementById("student-firstname-input").value = student.first_name || "";
    document.getElementById("student-lastname-input").value = student.last_name || "";
    document.getElementById("student-dob-input").value = student.date_of_birth || "";
    document.getElementById("student-gender-input").value = student.gender || "";
    document.getElementById("student-phone-input").value = student.phone || "";
    document.getElementById("student-address-input").value = student.address || "";
    document.getElementById("student-course-input").value = student.course_id;
    document.getElementById("student-semester-input").value = student.current_semester;
    document.getElementById("student-admission-date-input").value = student.admission_date || "";
    document.getElementById("student-status-input").value = student.status;
    clearStudentFormErrors();

    populateUserDropdown(student.user_id);

    if (studentBsModal) studentBsModal.show();
}

/**
 * Open Detail View Modal
 */
function openDetailsModal(studentId) {
    const s = allStudents.find(item => item.student_id === studentId);
    if (!s) return;

    const body = document.getElementById("student-details-body");
    if (!body) return;

    body.innerHTML = `
        <table class="table table-borderless align-middle mb-0">
            <tbody>
                <tr><td class="fw-bold text-secondary" style="width: 140px;">Student ID:</td><td>${s.student_id}</td></tr>
                <tr><td class="fw-bold text-secondary">USN:</td><td><strong>${s.usn}</strong></td></tr>
                <tr><td class="fw-bold text-secondary">Full Name:</td><td>${s.first_name} ${s.last_name || ''}</td></tr>
                <tr><td class="fw-bold text-secondary">User Email:</td><td>${s.email || '—'} (User #${s.user_id})</td></tr>
                <tr><td class="fw-bold text-secondary">Course:</td><td>${s.course_name || 'Course #' + s.course_id} (${s.course_code || ''})</td></tr>
                <tr><td class="fw-bold text-secondary">Semester:</td><td>Semester ${s.current_semester}</td></tr>
                <tr><td class="fw-bold text-secondary">Gender:</td><td>${s.gender || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Date of Birth:</td><td>${s.date_of_birth || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Admission Date:</td><td>${s.admission_date || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Phone:</td><td>${s.phone || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Address:</td><td>${s.address || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Status:</td><td>${setBadge(s.status)}</td></tr>
            </tbody>
        </table>
    `;

    if (studentDetailsBsModal) studentDetailsBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Student
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const studentId = document.getElementById("student-id-input").value;
    const userId = document.getElementById("student-user-input").value;
    const usn = document.getElementById("student-usn-input").value.trim().toUpperCase();
    const firstName = document.getElementById("student-firstname-input").value.trim();
    const lastName = document.getElementById("student-lastname-input").value.trim();
    const dob = document.getElementById("student-dob-input").value;
    const gender = document.getElementById("student-gender-input").value;
    const phone = document.getElementById("student-phone-input").value.trim();
    const address = document.getElementById("student-address-input").value.trim();
    const courseId = document.getElementById("student-course-input").value;
    const currentSemester = parseInt(document.getElementById("student-semester-input").value, 10);
    const admissionDate = document.getElementById("student-admission-date-input").value;
    const status = document.getElementById("student-status-input").value;

    const isEdit = Boolean(studentId);
    const submitBtn = document.getElementById("student-submit-btn");

    clearStudentFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!userId) {
        setFieldError("student-user-input", "Please select a student user account.");
        return;
    }

    if (!usn) {
        setFieldError("student-usn-input", "Please enter the student USN.");
        return;
    }

    if (!firstName) {
        setFieldError("student-firstname-input", "Please enter the first name.");
        return;
    }

    if (!courseId) {
        setFieldError("student-course-input", "Please select an enrolled course.");
        return;
    }

    if (isNaN(currentSemester) || currentSemester <= 0) {
        setFieldError("student-semester-input", "Current semester must be a positive number (minimum 1).");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        const body = {
            user_id: parseInt(userId, 10),
            usn,
            first_name: firstName,
            last_name: lastName || null,
            date_of_birth: dob || null,
            gender: gender || null,
            phone: phone || null,
            address: address || null,
            course_id: parseInt(courseId, 10),
            current_semester: currentSemester,
            admission_date: admissionDate || null,
            status
        };

        if (isEdit) {
            res = await api.put(`/students/${studentId}`, body);
        } else {
            res = await api.post("/students", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Student profile updated successfully!" : "Student profile created successfully!"), "success");
        resetButton(submitBtn);

        if (studentBsModal) studentBsModal.hide();
        await loadStudents();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(studentId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change status for student ID ${studentId} to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/students/${studentId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Student status updated to ${targetStatus}.`, "success");
        await loadStudents();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
