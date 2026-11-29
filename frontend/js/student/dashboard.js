/**
 * Academic Administration System
 * Student Portal Dashboard Controller (Phase 19.1)
 *
 * Consumes student-scoped GET APIs:
 *   - GET /api/auth/me
 *   - GET /api/enrollments
 *   - GET /api/attendance
 *   - GET /api/results
 *   - GET /api/fees
 *   - GET /api/timetable
 *   - GET /api/notifications
 */

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Guard Page — Enforce STUDENT role
    const currentUser = await auth.guardPage(["STUDENT"]);
    if (!currentUser) return; // Guard redirected

    // Display user email in sidebar & header
    const emailEl = document.getElementById("user-display-email");
    if (emailEl) emailEl.textContent = currentUser.email;

    const welcomeEl = document.getElementById("welcome-message");
    if (welcomeEl) welcomeEl.textContent = `Welcome back, ${currentUser.email}`;

    // Load dashboard widgets asynchronously and safely
    loadDashboardData();
});

/**
 * Coordinate parallel, resilient fetch operations for student dashboard widgets
 */
async function loadDashboardData() {
    await Promise.allSettled([
        loadEnrollmentsWidget(),
        loadAttendanceWidget(),
        loadResultsWidget(),
        loadFeesWidget(),
        loadTimetableWidget(),
        loadNotificationsWidget()
    ]);
}

/**
 * 1. Fetch Enrolled Courses
 */
async function loadEnrollmentsWidget() {
    try {
        const res = await api.get("/enrollments");
        if (!res.ok) {
            document.getElementById("stat-enrollments-count").textContent = "—";
            return;
        }

        const enrollments = res.data?.enrollments || [];
        document.getElementById("stat-enrollments-count").textContent = enrollments.length;

        // If enrollment records contain USN / Student name, display in banner subtitle
        if (enrollments.length > 0) {
            const first = enrollments[0];
            const usn = first.student_usn || first.usn;
            if (usn) {
                const metaSub = document.getElementById("student-meta-subtitle");
                if (metaSub) {
                    metaSub.textContent = `USN: ${usn} | Student Name: ${first.student_name || "N/A"}`;
                }
            }
        }
    } catch (err) {
        console.error("Error loading enrollments widget:", err);
        document.getElementById("stat-enrollments-count").textContent = "—";
    }
}

/**
 * 2. Fetch Attendance Records & Calculate Cumulative Rate
 */
async function loadAttendanceWidget() {
    try {
        const res = await api.get("/attendance");
        if (!res.ok) {
            document.getElementById("stat-attendance-rate").textContent = "—";
            return;
        }

        const attendance = res.data?.attendance || [];
        if (attendance.length === 0) {
            document.getElementById("stat-attendance-rate").textContent = "N/A";
            return;
        }

        const presentCount = attendance.filter(
            r => r.status === "PRESENT" || r.status === "LATE"
        ).length;
        const rate = Math.round((presentCount / attendance.length) * 100);

        const rateEl = document.getElementById("stat-attendance-rate");
        if (rateEl) {
            rateEl.textContent = `${rate}%`;
            rateEl.className = rate >= 75 ? "stat-value text-success" : "stat-value text-warning";
        }
    } catch (err) {
        console.error("Error loading attendance widget:", err);
        document.getElementById("stat-attendance-rate").textContent = "—";
    }
}

/**
 * 3. Fetch Exam Results & Render Recent Grades Table
 */
async function loadResultsWidget() {
    const containerId = "dashboard-results-container";
    showLoading(containerId);

    try {
        const res = await api.get("/results");
        hideLoading(containerId);

        if (!res.ok) {
            document.getElementById("stat-results-count").textContent = "—";
            showEmptyState(containerId, "Failed to load examination results.");
            return;
        }

        const results = res.data?.results || [];
        document.getElementById("stat-results-count").textContent = results.length;

        if (results.length === 0) {
            showEmptyState(containerId, "No published examination results available.");
            return;
        }

        const columns = [
            {
                key: "exam_type",
                label: "Examination",
                render: (val, row) => `<span class="badge bg-light text-dark border">${val || row.exam_type || "EXAM"}</span>`
            },
            { key: "subject_name", label: "Subject" },
            {
                key: "marks",
                label: "Score",
                render: (val, row) => `<span class="fw-bold">${val ?? (row.marks ?? "—")}</span> / ${row.max_marks || "—"}`
            },
            {
                key: "grade",
                label: "Grade",
                render: (val) => setBadge(val)
            },
            {
                key: "remarks",
                label: "Remarks",
                render: (val) => val ? `<span class="text-muted small">${val}</span>` : '<span class="text-muted">—</span>'
            }
        ];

        renderTable(containerId, columns, results.slice(0, 5));
    } catch (err) {
        console.error("Error loading results widget:", err);
        hideLoading(containerId);
        document.getElementById("stat-results-count").textContent = "—";
        showEmptyState(containerId, "Error loading results data.");
    }
}

/**
 * 4. Fetch Fee Statements & Calculate Balance
 */
async function loadFeesWidget() {
    try {
        const res = await api.get("/fees");
        if (!res.ok) {
            document.getElementById("stat-fee-balance").textContent = "—";
            return;
        }

        const fees = res.data?.fees || [];
        if (fees.length === 0) {
            document.getElementById("stat-fee-balance").innerHTML = setBadge("PAID");
            document.getElementById("stat-fee-desc").textContent = "No fee invoices generated";
            return;
        }

        const pendingFees = fees.filter(f => f.status !== "PAID");
        const pendingBalance = pendingFees.reduce(
            (sum, f) => sum + (Number(f.amount || 0) - Number(f.paid_amount || 0)), 0
        );

        const balEl = document.getElementById("stat-fee-balance");
        const descEl = document.getElementById("stat-fee-desc");

        if (pendingBalance > 0) {
            if (balEl) balEl.textContent = `$${pendingBalance.toLocaleString()}`;
            if (descEl) descEl.textContent = `${pendingFees.length} pending invoice(s)`;
        } else {
            if (balEl) balEl.innerHTML = setBadge("PAID");
            if (descEl) descEl.textContent = "All fee invoices paid";
        }
    } catch (err) {
        console.error("Error loading fees widget:", err);
        document.getElementById("stat-fee-balance").textContent = "—";
    }
}

/**
 * 5. Fetch Class Timetable & Render Highlights Table
 */
async function loadTimetableWidget() {
    const containerId = "dashboard-timetable-container";
    showLoading(containerId);

    try {
        const res = await api.get("/timetable");
        hideLoading(containerId);

        if (!res.ok) {
            showEmptyState(containerId, "Failed to load class schedule.");
            return;
        }

        const slots = res.data?.timetable || [];
        if (slots.length === 0) {
            showEmptyState(containerId, "No active class schedule found for your enrolled subjects.");
            return;
        }

        const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
        const todayStr = days[new Date().getDay()];

        const dayLabelEl = document.getElementById("timetable-day-label");
        if (dayLabelEl) dayLabelEl.textContent = `Today (${todayStr})`;

        const columns = [
            {
                key: "day_of_week",
                label: "Day",
                render: (val) => `<span class="badge bg-light text-dark border fw-bold">${val}</span>`
            },
            {
                key: "start_time",
                label: "Time Slot",
                render: (val, row) => `<span class="fw-semibold">${val} - ${row.end_time || ""}</span>`
            },
            { key: "subject_name", label: "Subject" },
            { key: "faculty_name", label: "Instructor" },
            {
                key: "room_no",
                label: "Room",
                render: (val, row) => (val || row.room_no) ? `<span class="badge bg-info text-dark">${val || row.room_no}</span>` : "—"
            }
        ];

        renderTable(containerId, columns, slots.slice(0, 5));
    } catch (err) {
        console.error("Error loading timetable widget:", err);
        hideLoading(containerId);
        showEmptyState(containerId, "Error loading timetable schedule.");
    }
}

/**
 * 6. Fetch Recent Student Notifications
 */
async function loadNotificationsWidget() {
    const containerId = "dashboard-notifications-container";
    showLoading(containerId);

    try {
        const res = await api.get("/notifications");
        hideLoading(containerId);

        const container = document.getElementById(containerId);
        if (!container) return;

        if (!res.ok) {
            showEmptyState(containerId, "Failed to load announcements.");
            return;
        }

        const notifs = (res.data?.notifications || []).filter(n => n.status === "ACTIVE");

        if (notifs.length === 0) {
            showEmptyState(containerId, "No active student announcements.");
            return;
        }

        container.innerHTML = "";
        const listGroup = document.createElement("div");
        listGroup.className = "list-group list-group-flush";

        notifs.slice(0, 4).forEach(n => {
            const item = document.createElement("div");
            item.className = "list-group-item p-3 border-bottom";

            const header = document.createElement("div");
            header.className = "d-flex w-100 justify-content-between align-items-center mb-1";

            const title = document.createElement("h5");
            title.className = "h6 mb-0 text-primary fw-bold";
            title.textContent = n.title;

            const date = document.createElement("small");
            date.className = "text-muted fs-7";
            date.textContent = n.created_at ? new Date(n.created_at).toLocaleDateString() : "";

            header.appendChild(title);
            header.appendChild(date);

            const msg = document.createElement("p");
            msg.className = "mb-1 text-secondary fs-7";
            msg.textContent = n.message;

            item.appendChild(header);
            item.appendChild(msg);
            listGroup.appendChild(item);
        });

        container.appendChild(listGroup);
    } catch (err) {
        console.error("Error loading notifications widget:", err);
        hideLoading(containerId);
        showEmptyState(containerId, "Error loading notifications.");
    }
}
