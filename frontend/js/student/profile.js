/**
 * Academic Administration System
 * Student Portal — My Profile Controller (Phase 19.2 — Corrected)
 *
 * Consumes:
 *   - GET /api/students/me  (STUDENT-only self-profile endpoint)
 *
 * This page is strictly READ-ONLY. No write operations are performed.
 * No student_id is accepted from URL parameters, query strings, or any form input.
 * The authenticated student's profile is resolved entirely server-side from the JWT.
 */

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — Enforce STUDENT role
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Display user email in sidebar
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // 2. Load student profile
    await loadStudentProfile();
});

/**
 * Fetch and render the authenticated student's own profile.
 * Uses GET /api/students/me — resolved server-side from JWT user_id.
 * No student_id is required or accepted from the frontend.
 */
async function loadStudentProfile() {
    const containerId = "profile-content";
    showLoading(containerId);

    try {
        const res = await api.get("/students/me");
        hideLoading(containerId);

        if (!res.ok) {
            const msg = api.getErrorMessage(res);
            showAlert(msg, "danger");
            renderProfileError(containerId, msg);
            return;
        }

        const student = res.data?.student;
        if (!student) {
            renderProfileError(containerId, "Student profile data was not returned by the server.");
            return;
        }

        renderStudentProfile(student);

    } catch (err) {
        console.error("Error loading student profile:", err);
        hideLoading(containerId);
        showAlert("An unexpected error occurred while loading your profile.", "danger");
        renderProfileError(containerId, "An unexpected error occurred.");
    }
}

/**
 * Render the student profile data into the page.
 * @param {Object} student - Student record from GET /api/students/me
 */
function renderStudentProfile(student) {
    const fullName = [student.first_name, student.last_name].filter(Boolean).join(" ") || "—";
    const initials = [student.first_name, student.last_name]
        .filter(Boolean)
        .map(n => n.charAt(0).toUpperCase())
        .join("") || "ST";

    // Page header / welcome
    const headerNameEl = document.getElementById("profile-header-name");
    if (headerNameEl) headerNameEl.textContent = fullName;

    const headerSubEl = document.getElementById("profile-header-sub");
    if (headerSubEl) headerSubEl.textContent = student.usn ? `USN: ${student.usn}` : "Student";

    // Avatar initials
    const avatarEl = document.getElementById("profile-avatar-initials");
    if (avatarEl) avatarEl.textContent = initials;

    // Status badge
    const statusBadgeEl = document.getElementById("profile-status-badge");
    if (statusBadgeEl) {
        statusBadgeEl.innerHTML = setBadge(student.status || "ACTIVE");
    }

    // Profile fields
    setField("field-full-name",       fullName);
    setField("field-usn",             student.usn || "—");
    setField("field-email",           student.email || "—");
    setField("field-gender",          student.gender ? capitalize(student.gender) : "—");
    setField("field-dob",             formatDate(student.date_of_birth));
    setField("field-phone",           student.phone || "—");
    setField("field-address",         student.address || "—");
    setField("field-course",          student.course_name
        ? `${student.course_name} (${student.course_code || "—"})`
        : "—");
    setField("field-semester",        student.current_semester
        ? `Semester ${student.current_semester}`
        : "—");
    setField("field-admission-date",  formatDate(student.admission_date));
    setField("field-student-id",      student.student_id != null ? String(student.student_id) : "—");
    setField("field-created-at",      formatDate(student.created_at));
}

/**
 * Set text content for a field element.
 * @param {string} id
 * @param {string} value
 */
function setField(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value || "—";
}

/**
 * Format a date string to a human-readable format.
 * @param {string|null} dateStr
 * @returns {string}
 */
function formatDate(dateStr) {
    if (!dateStr) return "—";
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        return d.toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "long",
            year: "numeric"
        });
    } catch {
        return dateStr;
    }
}

/**
 * Capitalize the first letter of a string.
 * @param {string} str
 * @returns {string}
 */
function capitalize(str) {
    if (!str) return str;
    return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}

/**
 * Render an error state inside the profile content area.
 * @param {string} containerId
 * @param {string} message
 */
function renderProfileError(containerId, message) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = `
        <div class="text-center py-5 text-muted">
            <div style="font-size: 3rem;" class="mb-3">⚠️</div>
            <p class="mb-0">${message}</p>
        </div>
    `;
}
