/**
 * Academic Administration System
 * Faculty Portal - Profile Controller (Phase 20.2)
 *
 * READ-ONLY profile page for authenticated FACULTY users.
 *
 * Faculty identity resolution method:
 *   1. Authenticate user via auth.guardPage(["FACULTY"])
 *   2. Issue GET /api/faculty
 *   3. Match row where f.user_id === currentUser.user_id
 *   4. Render authenticated Faculty member's verified details
 */

document.addEventListener("DOMContentLoaded", async () => {
    // ── 1. Guard — enforce FACULTY role ──────────────────────────────────────
    const currentUser = await auth.guardPage(["FACULTY"]);
    if (!currentUser) return; // Guard redirected

    // ── 2. Show user email in sidebar footer ─────────────────────────────────
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    // Elements
    const loadingEl = document.getElementById("profile-loading");
    const contentEl = document.getElementById("profile-content");

    try {
        // ── 3. Fetch faculty list and locate authenticated user's record ──────
        const res = await api.get("/faculty");

        if (!res.ok || !Array.isArray(res.data?.faculty)) {
            if (loadingEl) loadingEl.classList.add("d-none");
            showAlert("Failed to load faculty profile. Please try again later.", "error", "alert-container", 0);
            return;
        }

        const facultyProfile = res.data.faculty.find(
            f => f.user_id === currentUser.user_id
        );

        if (!facultyProfile) {
            if (loadingEl) loadingEl.classList.add("d-none");
            showAlert("No faculty profile record found for your account. Please contact an Administrator.", "warning", "alert-container", 0);
            return;
        }

        // ── 4. Render Profile Details ─────────────────────────────────────────
        renderProfile(facultyProfile, currentUser);

        // Hide loading spinner, show content
        if (loadingEl) loadingEl.classList.add("d-none");
        if (contentEl) contentEl.classList.remove("d-none");

    } catch (err) {
        console.error("Error loading faculty profile:", err);
        if (loadingEl) loadingEl.classList.add("d-none");
        showAlert("An unexpected error occurred while loading your profile.", "error", "alert-container", 0);
    }
});

/**
 * Render faculty profile details safely into the page DOM
 */
function renderProfile(profile, currentUser) {
    const firstName = profile.first_name || "";
    const lastName = profile.last_name || "";
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || "Faculty Member";

    // 1. Header Banner
    const nameHeaderEl = document.getElementById("profile-header-name");
    if (nameHeaderEl) nameHeaderEl.textContent = fullName;

    const subHeaderEl = document.getElementById("profile-header-sub");
    if (subHeaderEl) {
        const dept = profile.department_name ? ` • ${profile.department_name}` : "";
        subHeaderEl.textContent = `${profile.designation || "Faculty Member"}${dept}`;
    }

    // Avatar Initials
    const avatarEl = document.getElementById("profile-avatar-initials");
    if (avatarEl) {
        const firstInitial = firstName ? firstName.charAt(0).toUpperCase() : "";
        const lastInitial = lastName ? lastName.charAt(0).toUpperCase() : "";
        avatarEl.textContent = (firstInitial + lastInitial) || "FP";
    }

    // Status Badges
    const statusBadgeEl = document.getElementById("profile-status-badge");
    if (statusBadgeEl) {
        statusBadgeEl.innerHTML = setBadge(profile.status);
    }
    const statusInlineEl = document.getElementById("field-status-inline");
    if (statusInlineEl) {
        statusInlineEl.innerHTML = setBadge(profile.status);
    }

    // 2. Personal & Department Field Mapping
    const fields = {
        "field-full-name":        fullName,
        "field-employee-id":      profile.employee_id || "—",
        "field-email":            profile.email || currentUser.email || "—",
        "field-phone":            profile.phone || "—",
        "field-designation":      profile.designation || "—",
        "field-department":       profile.department_name || "—",
        "field-department-code":  profile.department_code || "—",
        "field-doj":              formatDate(profile.date_of_joining),
        "field-faculty-id":       profile.faculty_id ? `#${profile.faculty_id}` : "—",
        "field-created-at":       formatDate(profile.created_at)
    };

    for (const [id, val] of Object.entries(fields)) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }
}

/**
 * Format date string safely
 */
function formatDate(dateStr) {
    if (!dateStr) return "—";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "2-digit" });
}
