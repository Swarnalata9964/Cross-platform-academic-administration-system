/**
 * Faculty Bulk Attendance — frontend/js/faculty/attendance.js
 *
 * Implements bulk class attendance submission via POST /api/attendance/bulk.
 * Individual student entry (old modal) is REMOVED from the primary workflow.
 * Session history is loaded from GET /api/attendance/sessions.
 * Session detail (read-only) is loaded from GET /api/attendance.
 */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
const state = {
    facultyId: null,
    currentUser: null,
    assignments: [],
    currentAssignment: null,
    enrollments: [],           // active enrollments for current assignment
    rosterStatus: {},          // { enrollment_id: "PRESENT"|"ABSENT" }
    sessionHistory: [],        // sessions returned from GET /api/attendance/sessions
    allSessions: [],           // all sessions (for overall stats)
    allAttendance: [],         // all attendance records (for stats)
};

// ─── DOM Helpers ──────────────────────────────────────────────────────────────
function el(id) { return document.getElementById(id); }

function showAlert(msg, type = 'danger') {
    const container = el('alert-container');
    if (!container) return;
    container.innerHTML = `<div class="alert alert-${type} alert-dismissible fade show" role="alert">
        ${escapeHtml(msg)}
        <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
    </div>`;
}

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function statusBadge(status) {
    const map = { PRESENT: 'success', ABSENT: 'danger', LATE: 'warning' };
    return `<span class="badge bg-${map[status] || 'secondary'}">${escapeHtml(status)}</span>`;
}

function formatDate(str) {
    if (!str) return '—';
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return d.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' });
}

// ─── Time Window UI ───────────────────────────────────────────────────────────
function getInstitutionTimeParts(date = new Date()) {
    const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
        hour12: false
    });
    const parts = formatter.formatToParts(date);
    let hours = 0;
    let minutes = 0;
    let seconds = 0;
    for (const part of parts) {
        if (part.type === "hour") hours = parseInt(part.value, 10);
        if (part.type === "minute") minutes = parseInt(part.value, 10);
        if (part.type === "second") seconds = parseInt(part.value, 10);
    }
    if (hours === 24) hours = 0;
    return { hours, minutes, seconds };
}

function isAttendanceWindowOpen(date = new Date()) {
    const { hours, minutes, seconds } = getInstitutionTimeParts(date);
    const totalSeconds = hours * 3600 + minutes * 60 + seconds;
    const windowStartSeconds = 9 * 3600;  // 09:00:00 IST (inclusive)
    const windowEndSeconds = 17 * 3600;   // 17:00:00 IST (exclusive)
    return totalSeconds >= windowStartSeconds && totalSeconds < windowEndSeconds;
}

function updateTimeWindowBadge(date = new Date()) {
    const badge = el('time-window-badge');
    if (!badge) return;
    const open = isAttendanceWindowOpen(date);
    badge.className = 'time-window-badge px-3 py-2 rounded small fw-semibold ' + (open ? 'window-open' : 'window-closed');
    badge.textContent = open
        ? '⏰ Attendance Window OPEN (09:00–17:00 IST)'
        : '🔒 Attendance Window CLOSED (09:00–17:00 IST)';
}

// ─── Initialisation ───────────────────────────────────────────────────────────
async function init() {
    try {
        state.currentUser = await auth.guardPage(['FACULTY']);
        if (!state.currentUser) return;

        const emailEl = el('user-display-email');
        if (emailEl) emailEl.textContent = state.currentUser.email || 'Faculty Member';

        updateTimeWindowBadge();
        setInterval(updateTimeWindowBadge, 60000);

        await resolveFacultyId();
        await Promise.all([
            loadAssignments(),
            loadAttendanceStats()
        ]);
        bindEvents();
        updateLoadRosterButtonState();
    } catch (err) {
        showAlert('Failed to initialise: ' + (err.message || err));
    }
}

async function resolveFacultyId() {
    const res = await api.get('/faculty');
    if (!res.ok) throw new Error('Could not load faculty profiles.');
    const profiles = res.data && res.data.faculty;
    if (!Array.isArray(profiles)) throw new Error('Unexpected faculty response.');
    const profile = profiles.find(f => f.user_id === state.currentUser.user_id);
    if (!profile) throw new Error('No faculty profile linked to your account.');
    state.facultyId = profile.faculty_id;
}

// ─── Load Assignments ─────────────────────────────────────────────────────────
async function loadAssignments() {
    const sel = el('att-assignment-select');
    sel.innerHTML = '<option value="">— Loading subjects… —</option>';

    const res = await api.get('/faculty-subjects?faculty_id=' + state.facultyId);
    if (!res.ok) {
        showAlert('Could not load your subject assignments.');
        sel.innerHTML = '<option value="">— Select Subject —</option>';
        return;
    }
    state.assignments = res.data.assignments || [];
    sel.innerHTML = '<option value="">— Select Subject —</option>';
    state.assignments.forEach(a => {
        const opt = document.createElement('option');
        opt.value = a.assignment_id;
        opt.textContent = `${a.subject_code} — ${a.subject_name} (${a.academic_year}, Sec ${a.section})`;
        sel.appendChild(opt);
    });
}

// ─── Load All Attendance (for stats) ─────────────────────────────────────────
async function loadAttendanceStats() {
    try {
        const [attRes, sessRes] = await Promise.all([
            api.get('/attendance'),
            api.get('/attendance/sessions')
        ]);
        if (attRes && attRes.ok) {
            state.allAttendance = attRes.data.attendance || [];
        }
        if (sessRes && sessRes.ok) {
            state.allSessions = sessRes.data.sessions || [];
        }
        updateStatCards();
    } catch (err) {
        console.error("loadAttendanceStats error:", err);
        updateStatCards();
    }
}

function updateStatCards() {
    const records = state.allAttendance || [];
    const sessions = state.allSessions || [];
    el('stat-sessions-count').textContent = sessions.length;
    el('stat-present-count').textContent = records.filter(r => r.status === 'PRESENT').length;
    el('stat-absent-count').textContent = records.filter(r => r.status === 'ABSENT').length;
    el('stat-late-count').textContent = records.filter(r => r.status === 'LATE').length;
    const unique = new Set(records.map(r => r.enrollment_id));
    el('stat-students-count').textContent = unique.size;
}

// ─── Form Validation Helper ──────────────────────────────────────────────────
function updateLoadRosterButtonState() {
    const btn = el('load-roster-btn');
    if (!btn) return;
    const hasAssignment = !!(el('att-assignment-select') && el('att-assignment-select').value);
    const hasDate = !!(el('att-date-input') && el('att-date-input').value);
    const hasSession = !!(el('att-session-name-input') && el('att-session-name-input').value.trim());
    btn.disabled = !(hasAssignment && hasDate && hasSession);
}

// ─── Assignment Change ────────────────────────────────────────────────────────
async function onAssignmentChange(assignmentId) {
    clearRoster();
    hideSessionView();

    if (!assignmentId) {
        el('session-history-container').innerHTML =
            '<div class="p-4 text-muted text-center">Select a subject to view session history.</div>';
        el('history-count-badge').textContent = '0 sessions';
        updateLoadRosterButtonState();
        return;
    }

    state.currentAssignment = state.assignments.find(a => String(a.assignment_id) === String(assignmentId)) || null;
    updateLoadRosterButtonState();

    await Promise.all([
        loadSessionHistory(assignmentId),
        loadAttendanceStats(),
    ]);
}

// ─── Load Session History ─────────────────────────────────────────────────────
async function loadSessionHistory(assignmentId) {
    el('session-history-container').innerHTML =
        '<div class="p-4 text-muted text-center">Loading sessions…</div>';

    const res = await api.get('/attendance/sessions?assignment_id=' + assignmentId);
    if (!res.ok) {
        el('session-history-container').innerHTML =
            '<div class="p-4 text-danger text-center">Could not load session history.</div>';
        return;
    }
    state.sessionHistory = res.data.sessions || [];
    el('history-count-badge').textContent = state.sessionHistory.length + ' sessions';
    el('stat-sessions-count').textContent = state.sessionHistory.length;
    renderSessionHistory();
}

function renderSessionHistory() {
    const container = el('session-history-container');
    if (!state.sessionHistory.length) {
        container.innerHTML = '<div class="p-4 text-muted text-center">No sessions submitted yet.</div>';
        return;
    }

    const rows = state.sessionHistory.map((s, idx) => {
        const locked = s.is_locked ? '<span class="badge bg-success">Locked</span>' : '<span class="badge bg-warning text-dark">Open</span>';
        return `<tr class="session-history-row" data-session-id="${s.session_id}" data-date="${s.attendance_date}" data-assignment="${s.assignment_id}" tabindex="0" aria-label="View session ${escapeHtml(s.session_name)} on ${formatDate(s.attendance_date)}">
            <td>${idx + 1}</td>
            <td>${formatDate(s.attendance_date)}</td>
            <td>${escapeHtml(s.session_name)}</td>
            <td>${s.student_count != null ? s.student_count : '—'}</td>
            <td>${locked}</td>
        </tr>`;
    }).join('');

    container.innerHTML = `<div class="table-responsive">
        <table class="table table-hover table-sm mb-0">
            <thead class="table-light">
                <tr><th>#</th><th>Date</th><th>Session Name</th><th>Students</th><th>Status</th></tr>
            </thead>
            <tbody>${rows}</tbody>
        </table>
    </div>`;

    // Bind click events on history rows
    container.querySelectorAll('.session-history-row').forEach(row => {
        const handler = () => viewSession(
            row.dataset.sessionId,
            row.dataset.date,
            row.dataset.assignment
        );
        row.addEventListener('click', handler);
        row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') handler(); });
    });
}

// ─── View Session Detail (read-only) ─────────────────────────────────────────
async function viewSession(sessionId, attendanceDate, assignmentId) {
    el('session-view-panel').style.display = 'block';
    el('session-view-tbody').innerHTML = '<tr><td colspan="5" class="text-center text-muted">Loading…</td></tr>';
    el('session-locked-banner').textContent = '';

    const session = state.sessionHistory.find(s => String(s.session_id) === String(sessionId));

    const res = await api.get(
        '/attendance?assignment_id=' + assignmentId + '&attendance_date=' + attendanceDate
    );
    if (!res.ok) {
        el('session-view-tbody').innerHTML = '<tr><td colspan="5" class="text-danger text-center">Could not load session records.</td></tr>';
        return;
    }

    const records = (res.data.attendance || []).filter(r => String(r.session_id) === String(sessionId));
    const sesName = session ? session.session_name : '—';

    el('session-view-title').textContent = '📋 Session: ' + sesName + ' — ' + formatDate(attendanceDate);
    el('session-locked-banner').innerHTML =
        '<strong>🔒 Session LOCKED</strong> — Attendance submitted and locked. ' +
        (session ? escapeHtml(session.student_count) + ' students.' : '');

    if (!records.length) {
        el('session-view-tbody').innerHTML = '<tr><td colspan="5" class="text-muted text-center">No records found for this session.</td></tr>';
        return;
    }

    el('session-view-tbody').innerHTML = records.map((r, i) =>
        `<tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(r.student_name || (r.student_first_name + ' ' + r.student_last_name))}</td>
            <td><code>${escapeHtml(r.student_usn)}</code></td>
            <td>${statusBadge(r.status)}</td>
            <td>${escapeHtml(r.remarks || '—')}</td>
        </tr>`
    ).join('');

    // Scroll to view
    el('session-view-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function hideSessionView() {
    el('session-view-panel').style.display = 'none';
}

// ─── Load Roster ──────────────────────────────────────────────────────────────
async function loadRoster() {
    const assignmentId = el('att-assignment-select').value;
    const attendanceDate = el('att-date-input').value;
    const sessionName = el('att-session-name-input').value.trim();

    if (!assignmentId) { showAlert('Please select a subject.'); return; }
    if (!attendanceDate) { showAlert('Please select an attendance date.'); return; }
    if (!sessionName) { showAlert('Please enter a session name.'); return; }

    clearRoster();
    el('roster-panel').style.display = 'block';
    el('roster-tbody').innerHTML = '<tr><td colspan="4" class="text-center text-muted">Loading students…</td></tr>';

    const res = await api.get('/enrollments?assignment_id=' + assignmentId + '&status=ACTIVE');
    if (!res.ok) {
        showAlert('Could not load enrolled students: ' + ((res.data && res.data.message) || res.status));
        el('roster-panel').style.display = 'none';
        return;
    }

    state.enrollments = res.data.enrollments || [];
    if (!state.enrollments.length) {
        el('roster-tbody').innerHTML = '<tr><td colspan="4" class="text-muted text-center">No active students enrolled in this subject.</td></tr>';
        return;
    }

    state.rosterStatus = {};
    renderRosterTable();
    updateRosterProgress();
    el('roster-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function clearRoster() {
    state.enrollments = [];
    state.rosterStatus = {};
    el('roster-panel').style.display = 'none';
    el('roster-tbody').innerHTML = '';
    el('submit-attendance-btn').disabled = true;
    el('roster-validation-msg').textContent = '';
    el('roster-progress-badge').textContent = '0 of 0 marked';
}

function renderRosterTable() {
    const tbody = el('roster-tbody');
    tbody.innerHTML = '';

    state.enrollments.forEach((enr, idx) => {
        const eid = enr.enrollment_id;
        const name = escapeHtml(enr.student_name || (enr.student_first_name + ' ' + enr.student_last_name));
        const usn = escapeHtml(enr.student_usn || '—');

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${idx + 1}</td>
            <td>${name}</td>
            <td><code>${usn}</code></td>
            <td class="roster-radio-group">
                <div class="form-check form-check-inline">
                    <input class="form-check-input" type="radio" name="status-${eid}" id="p-${eid}" value="PRESENT" aria-label="Mark ${name} present">
                    <label class="form-check-label text-success fw-semibold" for="p-${eid}">Present</label>
                </div>
                <div class="form-check form-check-inline">
                    <input class="form-check-input" type="radio" name="status-${eid}" id="a-${eid}" value="ABSENT" aria-label="Mark ${name} absent">
                    <label class="form-check-label text-danger fw-semibold" for="a-${eid}">Absent</label>
                </div>
            </td>`;

        // Bind radio change
        tr.querySelectorAll('input[type="radio"]').forEach(radio => {
            radio.addEventListener('change', () => {
                state.rosterStatus[eid] = radio.value;
                updateRosterProgress();
            });
        });

        tbody.appendChild(tr);
    });
}

function updateRosterProgress() {
    const total = state.enrollments.length;
    const marked = Object.keys(state.rosterStatus).length;
    el('roster-progress-badge').textContent = marked + ' of ' + total + ' marked';

    const allMarked = total > 0 && marked === total;
    el('submit-attendance-btn').disabled = !allMarked;

    if (!allMarked && total > 0) {
        el('roster-validation-msg').textContent = (total - marked) + ' student(s) have no status selected.';
    } else {
        el('roster-validation-msg').textContent = '';
    }
}

// ─── Submit Bulk Attendance ───────────────────────────────────────────────────
async function handleBulkSubmit() {
    const assignmentId = el('att-assignment-select').value;
    const attendanceDate = el('att-date-input').value;
    const sessionName = el('att-session-name-input').value.trim();

    if (!assignmentId || !attendanceDate || !sessionName) {
        showAlert('Subject, date, and session name are required.');
        return;
    }

    const total = state.enrollments.length;
    const marked = Object.keys(state.rosterStatus).length;
    if (marked < total) {
        showAlert('Please mark all ' + total + ' students before submitting.');
        return;
    }

    const records = state.enrollments.map(enr => ({
        enrollment_id: enr.enrollment_id,
        status: state.rosterStatus[enr.enrollment_id],
        remarks: '',
    }));

    const btn = el('submit-attendance-btn');
    btn.disabled = true;
    btn.textContent = '⏳ Submitting…';

    const res = await api.post('/attendance/bulk', {
        assignment_id: parseInt(assignmentId, 10),
        attendance_date: attendanceDate,
        session_name: sessionName,
        records,
    });

    btn.textContent = '✅ Submit Attendance for Class';

    if (res.ok) {
        showAlert('Attendance submitted successfully! Session is now locked.', 'success');
        // Reload session history & stats
        clearRoster();
        await Promise.all([
            loadSessionHistory(assignmentId),
            loadAttendanceStats(),
        ]);
        // Reset form fields for next session
        el('att-session-name-input').value = 'MORNING_SESSION';
        updateLoadRosterButtonState();
    } else if (res.status === 409) {
        showAlert(
            'Attendance for this session was already submitted. Use the Session History below to view it.',
            'warning'
        );
        btn.disabled = false;
        await loadSessionHistory(assignmentId);
    } else if (res.status === 403) {
        showAlert(
            'Attendance can only be recorded between 09:00 and 17:00 (Asia/Kolkata). ' +
            ((res.data && res.data.message) || ''),
            'warning'
        );
        btn.disabled = false;
    } else {
        showAlert('Submission failed: ' + ((res.data && res.data.message) || res.status));
        btn.disabled = false;
    }
}

// ─── Event Bindings ───────────────────────────────────────────────────────────
function bindEvents() {
    el('att-assignment-select').addEventListener('change', e => {
        onAssignmentChange(e.target.value);
    });

    el('load-roster-btn').addEventListener('click', () => {
        loadRoster();
    });

    el('submit-attendance-btn').addEventListener('click', () => {
        handleBulkSubmit();
    });

    el('close-session-view-btn').addEventListener('click', () => {
        hideSessionView();
    });

    // Enable/disable Load Roster button based on required fields
    ['att-assignment-select', 'att-date-input', 'att-session-name-input'].forEach(id => {
        const inputEl = el(id);
        if (inputEl) {
            inputEl.addEventListener('input', updateLoadRosterButtonState);
            inputEl.addEventListener('change', updateLoadRosterButtonState);
        }
    });
}

// ─── Boot ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
