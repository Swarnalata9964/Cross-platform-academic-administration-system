/**
 * Academic Administration System
 * Admin Faculty Management Page Script
 */

let allFaculty = [];
let allDepartments = [];
let allFacultyUsers = [];
let facultyBsModal = null;
let facultyDetailsBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modals
    const modalEl = document.getElementById("faculty-modal");
    if (modalEl) facultyBsModal = new bootstrap.Modal(modalEl);

    const detailsModalEl = document.getElementById("faculty-details-modal");
    if (detailsModalEl) facultyDetailsBsModal = new bootstrap.Modal(detailsModalEl);

    // Attach Event Listeners
    document.getElementById("open-create-faculty-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("faculty-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("faculty-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("faculty-department-filter")?.addEventListener("change", applyFilters);
    document.getElementById("faculty-status-filter")?.addEventListener("change", applyFilters);

    // Initial Dependency & Data Fetch
    await loadDependencies();
    await loadFaculty();
});

/**
 * Fetch Users (role=FACULTY) and Departments for dropdowns
 */
async function loadDependencies() {
    try {
        const [usersRes, depsRes] = await Promise.all([
            api.get("/users"),
            api.get("/departments")
        ]);

        if (usersRes.ok && usersRes.data) {
            const users = usersRes.data.users || [];
            allFacultyUsers = users.filter(u => u.role === "FACULTY");
        }

        if (depsRes.ok && depsRes.data) {
            allDepartments = depsRes.data.departments || [];

            // Populate Department Filter dropdown
            const deptFilterSelect = document.getElementById("faculty-department-filter");
            if (deptFilterSelect) {
                deptFilterSelect.innerHTML = '<option value="">All Departments</option>';
                allDepartments.forEach(d => {
                    const opt = document.createElement("option");
                    opt.value = d.department_id;
                    opt.textContent = `${d.department_name} (${d.department_code})`;
                    deptFilterSelect.appendChild(opt);
                });
            }

            // Populate Form Department Select dropdown
            const formDeptSelect = document.getElementById("faculty-department-input");
            if (formDeptSelect) {
                formDeptSelect.innerHTML = '<option value="">Select Department...</option>';
                allDepartments.forEach(d => {
                    const opt = document.createElement("option");
                    opt.value = d.department_id;
                    opt.textContent = `${d.department_name} (${d.department_code})`;
                    formDeptSelect.appendChild(opt);
                });
            }
        }
    } catch {
        console.error("Failed to load faculty dependencies");
    }
}

/**
 * Populate User dropdown for Create/Edit Modal
 * @param {number|null} currentUserId - If editing, preserve current user_id
 */
function populateUserDropdown(currentUserId = null) {
    const userSelect = document.getElementById("faculty-user-input");
    if (!userSelect) return;

    // Determine assigned user IDs across faculty (excluding current faculty if editing)
    const assignedUserIds = new Set(
        allFaculty
            .filter(f => currentUserId === null || f.user_id !== currentUserId)
            .map(f => f.user_id)
    );

    userSelect.innerHTML = '<option value="">Select Faculty User Account...</option>';
    allFacultyUsers.forEach(u => {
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
 * Fetch all faculty from API
 */
async function loadFaculty() {
    showLoading("faculty-table-container");
    try {
        const res = await api.get("/faculty");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("faculty-table-container", "Failed to load faculty.");
            return;
        }

        allFaculty = res.data?.faculty || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching faculty.", "error");
        showEmptyState("faculty-table-container", "Error loading faculty data.");
    }
}

/**
 * Apply search, department, and status filters
 */
function applyFilters() {
    const search = (document.getElementById("faculty-search-input")?.value || "").trim().toLowerCase();
    const deptId = document.getElementById("faculty-department-filter")?.value || "";
    const status = document.getElementById("faculty-status-filter")?.value || "";

    const filtered = allFaculty.filter(f => {
        const fullName = `${f.first_name || ''} ${f.last_name || ''}`.toLowerCase();
        const matchesSearch = !search ||
            (f.employee_id && f.employee_id.toLowerCase().includes(search)) ||
            fullName.includes(search) ||
            (f.email && f.email.toLowerCase().includes(search));
        const matchesDept = !deptId || String(f.department_id) === String(deptId);
        const matchesStatus = !status || f.status === status;
        return matchesSearch && matchesDept && matchesStatus;
    });

    renderFacultyTable(filtered);
}

/**
 * Render Faculty Table
 */
function renderFacultyTable(facultyList) {
    const columns = [
        { key: "employee_id", label: "Employee ID" },
        {
            key: "first_name",
            label: "Full Name",
            render: (val, row) => `${val} ${row.last_name || ''}`.trim()
        },
        { key: "email", label: "User Email", render: (val) => val || "—" },
        {
            key: "department_name",
            label: "Department",
            render: (val, row) => val ? `${val} (${row.department_code || ''})` : `Dept #${row.department_id}`
        },
        { key: "designation", label: "Designation", render: (val) => val || "—" },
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
            const empId = escHtml(row.employee_id || "");

            return `
                <button type="button" class="btn btn-sm btn-outline-info me-1" onclick="openDetailsModal(${row.faculty_id})" aria-label="View faculty ${fullName}${empId ? " (" + empId + ")" : ""}">
                    View
                </button>
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.faculty_id})" aria-label="Edit faculty ${fullName}${empId ? " (" + empId + ")" : ""}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.faculty_id}, '${row.status}')" aria-label="${toggleText} faculty ${fullName}${empId ? " (" + empId + ")" : ""}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("faculty-table-container", columns, facultyList, options);
}

function clearFacultyFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["faculty-user-input", "faculty-employee-id-input", "faculty-firstname-input", "faculty-department-input", "faculty-designation-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for Faculty Creation
 */
function openCreateModal() {
    document.getElementById("faculty-modal-title").textContent = "Create Faculty Profile";
    document.getElementById("faculty-id-input").value = "";
    document.getElementById("faculty-employee-id-input").value = "";
    document.getElementById("faculty-firstname-input").value = "";
    document.getElementById("faculty-lastname-input").value = "";
    document.getElementById("faculty-phone-input").value = "";
    document.getElementById("faculty-department-input").value = "";
    document.getElementById("faculty-designation-input").value = "";
    document.getElementById("faculty-doj-input").value = "";
    document.getElementById("faculty-status-input").value = "ACTIVE";
    clearFacultyFormErrors();

    populateUserDropdown(null);

    if (facultyBsModal) facultyBsModal.show();
}

/**
 * Open Modal for Editing Faculty
 */
function openEditModal(facultyId) {
    const faculty = allFaculty.find(f => f.faculty_id === facultyId);
    if (!faculty) return;

    document.getElementById("faculty-modal-title").textContent = `Edit Faculty Profile (${faculty.employee_id})`;
    document.getElementById("faculty-id-input").value = faculty.faculty_id;
    document.getElementById("faculty-employee-id-input").value = faculty.employee_id;
    document.getElementById("faculty-firstname-input").value = faculty.first_name || "";
    document.getElementById("faculty-lastname-input").value = faculty.last_name || "";
    document.getElementById("faculty-phone-input").value = faculty.phone || "";
    document.getElementById("faculty-department-input").value = faculty.department_id;
    document.getElementById("faculty-designation-input").value = faculty.designation || "";
    document.getElementById("faculty-doj-input").value = faculty.date_of_joining || "";
    document.getElementById("faculty-status-input").value = faculty.status;
    clearFacultyFormErrors();

    populateUserDropdown(faculty.user_id);

    if (facultyBsModal) facultyBsModal.show();
}

/**
 * Open Detail View Modal
 */
function openDetailsModal(facultyId) {
    const f = allFaculty.find(item => item.faculty_id === facultyId);
    if (!f) return;

    const body = document.getElementById("faculty-details-body");
    if (!body) return;

    body.innerHTML = `
        <table class="table table-borderless align-middle mb-0">
            <tbody>
                <tr><td class="fw-bold text-secondary" style="width: 150px;">Faculty ID:</td><td>${f.faculty_id}</td></tr>
                <tr><td class="fw-bold text-secondary">Employee ID:</td><td><strong>${f.employee_id}</strong></td></tr>
                <tr><td class="fw-bold text-secondary">Full Name:</td><td>${f.first_name} ${f.last_name || ''}</td></tr>
                <tr><td class="fw-bold text-secondary">User Email:</td><td>${f.email || '—'} (User #${f.user_id})</td></tr>
                <tr><td class="fw-bold text-secondary">Department:</td><td>${f.department_name || 'Dept #' + f.department_id} (${f.department_code || ''})</td></tr>
                <tr><td class="fw-bold text-secondary">Designation:</td><td>${f.designation || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Phone:</td><td>${f.phone || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Date of Joining:</td><td>${f.date_of_joining || '—'}</td></tr>
                <tr><td class="fw-bold text-secondary">Status:</td><td>${setBadge(f.status)}</td></tr>
            </tbody>
        </table>
    `;

    if (facultyDetailsBsModal) facultyDetailsBsModal.show();
}

/**
 * Form Submit Handler for Create / Update Faculty
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const facultyId = document.getElementById("faculty-id-input").value;
    const userId = document.getElementById("faculty-user-input").value;
    const employeeId = document.getElementById("faculty-employee-id-input").value.trim();
    const firstName = document.getElementById("faculty-firstname-input").value.trim();
    const lastName = document.getElementById("faculty-lastname-input").value.trim();
    const phone = document.getElementById("faculty-phone-input").value.trim();
    const departmentId = document.getElementById("faculty-department-input").value;
    const designation = document.getElementById("faculty-designation-input").value.trim();
    const dateOfJoining = document.getElementById("faculty-doj-input").value;
    const status = document.getElementById("faculty-status-input").value;

    const isEdit = Boolean(facultyId);
    const submitBtn = document.getElementById("faculty-submit-btn");

    clearFacultyFormErrors();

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
        setFieldError("faculty-user-input", "Please select a faculty user account.");
        return;
    }

    if (!employeeId) {
        setFieldError("faculty-employee-id-input", "Please enter the employee ID.");
        return;
    }

    if (!firstName) {
        setFieldError("faculty-firstname-input", "Please enter the first name.");
        return;
    }

    if (!departmentId) {
        setFieldError("faculty-department-input", "Please select a department.");
        return;
    }

    if (!designation) {
        setFieldError("faculty-designation-input", "Please enter the faculty designation.");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        const body = {
            user_id: parseInt(userId, 10),
            employee_id: employeeId,
            first_name: firstName,
            last_name: lastName || null,
            phone: phone || null,
            department_id: parseInt(departmentId, 10),
            designation,
            date_of_joining: dateOfJoining || null,
            status
        };

        if (isEdit) {
            res = await api.put(`/faculty/${facultyId}`, body);
        } else {
            res = await api.post("/faculty", body);
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "Faculty profile updated successfully!" : "Faculty profile created successfully!"), "success");
        resetButton(submitBtn);

        if (facultyBsModal) facultyBsModal.hide();
        await loadFaculty();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(facultyId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change status for faculty ID ${facultyId} to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/faculty/${facultyId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `Faculty status updated to ${targetStatus}.`, "success");
        await loadFaculty();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
