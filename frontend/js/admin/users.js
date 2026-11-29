/**
 * Academic Administration System
 * Admin User Management Page Script
 */

let allUsers = [];
let userBsModal = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — requires ADMIN role
    const currentUser = await auth.guardPage(["ADMIN"]);
    if (!currentUser) return;

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Initialize Bootstrap Modal
    const modalEl = document.getElementById("user-modal");
    if (modalEl) {
        userBsModal = new bootstrap.Modal(modalEl);
    }

    // Attach Event Listeners
    document.getElementById("open-create-user-modal-btn")?.addEventListener("click", openCreateModal);
    document.getElementById("user-form")?.addEventListener("submit", handleFormSubmit);
    document.getElementById("user-search-input")?.addEventListener("input", applyFilters);
    document.getElementById("user-role-filter")?.addEventListener("change", applyFilters);
    document.getElementById("user-status-filter")?.addEventListener("change", applyFilters);

    // Initial Data Fetch
    await loadUsers();
});

/**
 * Fetch all users from API
 */
async function loadUsers() {
    showLoading("users-table-container");
    try {
        const res = await api.get("/users");
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error");
            showEmptyState("users-table-container", "Failed to load user accounts.");
            return;
        }

        allUsers = res.data?.users || [];
        applyFilters();
    } catch {
        showAlert("An unexpected error occurred while fetching users.", "error");
        showEmptyState("users-table-container", "Error loading user data.");
    }
}

/**
 * Apply search and dropdown filters locally
 */
function applyFilters() {
    const search = (document.getElementById("user-search-input")?.value || "").trim().toLowerCase();
    const role = document.getElementById("user-role-filter")?.value || "";
    const status = document.getElementById("user-status-filter")?.value || "";

    const filtered = allUsers.filter(u => {
        const matchesSearch = !search || u.email.toLowerCase().includes(search);
        const matchesRole = !role || u.role === role;
        const matchesStatus = !status || u.status === status;
        return matchesSearch && matchesRole && matchesStatus;
    });

    renderUsersTable(filtered);
}

/**
 * Render Users Data Table
 */
function renderUsersTable(usersList) {
    const columns = [
        { key: "user_id", label: "User ID" },
        { key: "email", label: "Email Address" },
        {
            key: "role",
            label: "Role",
            render: (val) => setBadge(val)
        },
        {
            key: "status",
            label: "Status",
            render: (val) => setBadge(val)
        },
        {
            key: "created_at",
            label: "Created Date",
            render: (val) => val ? new Date(val).toLocaleDateString() : "—"
        }
    ];

    const options = {
        rowActions: (row) => {
            const toggleText = row.status === "ACTIVE" ? "Deactivate" : "Activate";
            const toggleVariant = row.status === "ACTIVE" ? "btn-outline-warning" : "btn-outline-success";

            // Safe attribute injection (row.user_id is numeric)
            // Escape email for aria-label attribute
            const escHtml = (s) => s == null ? "" : String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
            const safeEmail = escHtml(row.email || "");
            return `
                <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="openEditModal(${row.user_id})" aria-label="Edit user ${safeEmail}">
                    Edit
                </button>
                <button type="button" class="btn btn-sm ${toggleVariant}" onclick="handleStatusToggle(${row.user_id}, '${row.status}')" aria-label="${toggleText} user ${safeEmail}">
                    ${toggleText}
                </button>
            `;
        }
    };

    renderTable("users-table-container", columns, usersList, options);
}

function clearUserFormErrors() {
    document.getElementById("modal-alert-container").innerHTML = "";
    ["user-email-input", "user-password-input"].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.remove("is-invalid");
            el.removeAttribute("aria-invalid");
        }
    });
}

/**
 * Open Modal for User Creation
 */
function openCreateModal() {
    document.getElementById("user-modal-title").textContent = "Create User Account";
    document.getElementById("user-id-input").value = "";
    document.getElementById("user-email-input").value = "";
    document.getElementById("user-password-input").value = "";
    document.getElementById("user-password-input").required = true;
    document.getElementById("user-password-label").innerHTML = 'Password <span class="text-danger">*</span>';
    document.getElementById("user-password-help").textContent = "Must be at least 6 characters.";
    document.getElementById("user-role-input").value = "STUDENT";
    document.getElementById("user-status-input").value = "ACTIVE";
    clearUserFormErrors();

    if (userBsModal) userBsModal.show();
}

/**
 * Open Modal for Editing User
 */
function openEditModal(userId) {
    const user = allUsers.find(u => u.user_id === userId);
    if (!user) return;

    document.getElementById("user-modal-title").textContent = `Edit User Account (ID: ${user.user_id})`;
    document.getElementById("user-id-input").value = user.user_id;
    document.getElementById("user-email-input").value = user.email;
    document.getElementById("user-password-input").value = "";
    document.getElementById("user-password-input").required = false;
    document.getElementById("user-password-label").textContent = "Password (Optional Reset)";
    document.getElementById("user-password-help").textContent = "Leave blank to keep current password.";
    document.getElementById("user-role-input").value = user.role;
    document.getElementById("user-status-input").value = user.status;
    clearUserFormErrors();

    if (userBsModal) userBsModal.show();
}

/**
 * Form Submit Handler for Create / Update User
 */
async function handleFormSubmit(e) {
    e.preventDefault();
    const userId = document.getElementById("user-id-input").value;
    const email = document.getElementById("user-email-input").value.trim();
    const password = document.getElementById("user-password-input").value;
    const role = document.getElementById("user-role-input").value;
    const status = document.getElementById("user-status-input").value;

    const isEdit = Boolean(userId);
    const submitBtn = document.getElementById("user-submit-btn");

    clearUserFormErrors();

    const setFieldError = (id, message) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add("is-invalid");
            el.setAttribute("aria-invalid", "true");
            el.focus();
        }
        showAlert(message, "error", "modal-alert-container", 0);
    };

    if (!email) {
        setFieldError("user-email-input", "Please enter a valid email address.");
        return;
    }

    if (!isEdit && (!password || password.length < 10)) {
        setFieldError("user-password-input", "Password is required and must be at least 10 characters long.");
        return;
    }

    if (isEdit && password && password.length < 10) {
        setFieldError("user-password-input", "Password must be at least 10 characters long if updating.");
        return;
    }

    setButtonLoading(submitBtn, isEdit ? "Updating..." : "Creating...");

    try {
        let res;
        if (isEdit) {
            const body = { email, role, status };
            if (password) body.password = password;
            res = await api.put(`/users/${userId}`, body);
        } else {
            res = await api.post("/users", { email, password, role, status });
        }

        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "modal-alert-container", 0);
            resetButton(submitBtn);
            return;
        }

        showAlert(res.data?.message || (isEdit ? "User updated successfully!" : "User created successfully!"), "success");
        resetButton(submitBtn);

        if (userBsModal) userBsModal.hide();
        await loadUsers();
    } catch {
        showAlert("An unexpected error occurred. Please try again.", "error", "modal-alert-container", 0);
        resetButton(submitBtn);
    }
}

/**
 * Status Toggle Handler (ACTIVE / INACTIVE)
 */
async function handleStatusToggle(userId, currentStatus) {
    const targetStatus = currentStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const confirmed = await showConfirmModal({
        title: "Confirm Status Change",
        message: `Are you sure you want to change user ID ${userId} status to ${targetStatus}?`,
        confirmText: "Yes, Change Status",
        confirmVariant: targetStatus === "INACTIVE" ? "warning" : "success"
    });

    if (!confirmed) return;

    try {
        const res = await api.patch(`/users/${userId}/status`, { status: targetStatus });
        if (!res.ok) {
            showAlert(api.getErrorMessage(res), "error", "alert-container", 0);
            return;
        }

        showAlert(res.data?.message || `User status updated to ${targetStatus}.`, "success");
        await loadUsers();
    } catch {
        showAlert("An unexpected error occurred while updating status.", "error");
    }
}
