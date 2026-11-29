/**
 * Academic Administration System
 * Attendance Time Window Utility
 *
 * Enforces business rule: Attendance marking is allowed only between 09:00 AM and 05:00 PM (17:00).
 * Expected boundary behavior:
 *   - Before 09:00 (e.g. 08:59:59) -> reject
 *   - 09:00 (09:00:00)             -> allow
 *   - During 09:00–16:59:59        -> allow
 *   - At/after 17:00 (17:00:00)    -> reject
 *
 * Uses institution-configured timezone (default: Asia/Kolkata).
 * For automated deterministic QA testing in non-production environments,
 * supports x-test-time header or ATTENDANCE_TEST_TIME environment variable.
 */

const getInstitutionTimezone = () => {
    return process.env.INSTITUTION_TIMEZONE || "Asia/Kolkata";
};

/**
 * Extract hours, minutes, seconds in institution timezone or override
 * @param {Object} [req]
 * @returns {{ hours: number, minutes: number, seconds: number, timeStr: string, timezone: string }}
 */
const getInstitutionTimeParts = (req) => {
    const timezone = getInstitutionTimezone();

    // In test / non-production environments, allow deterministic time override
    if (process.env.NODE_ENV !== "production") {
        const headerTime = req && req.headers ? req.headers["x-test-time"] : null;
        const envTime = process.env.ATTENDANCE_TEST_TIME;
        const override = headerTime || envTime;

        if (override && typeof override === "string" && override.trim()) {
            const parts = override.trim().split(":").map(Number);
            const hours = isNaN(parts[0]) ? 0 : parts[0];
            const minutes = isNaN(parts[1]) ? 0 : parts[1];
            const seconds = isNaN(parts[2]) ? 0 : parts[2];
            const pad = (n) => String(n).padStart(2, "0");
            return {
                hours,
                minutes,
                seconds,
                timeStr: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
                timezone: `${timezone} (TEST_OVERRIDE)`
            };
        }
    }

    const now = new Date();
    const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
        hour12: false
    });

    const parts = formatter.formatToParts(now);
    let hours = 0;
    let minutes = 0;
    let seconds = 0;

    for (const part of parts) {
        if (part.type === "hour") hours = parseInt(part.value, 10);
        if (part.type === "minute") minutes = parseInt(part.value, 10);
        if (part.type === "second") seconds = parseInt(part.value, 10);
    }

    if (hours === 24) hours = 0;
    const pad = (n) => String(n).padStart(2, "0");

    return {
        hours,
        minutes,
        seconds,
        timeStr: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
        timezone
    };
};

/**
 * Check if attendance marking is currently permitted
 * @param {Object} [req] - Express request object (optional for header inspection)
 * @returns {{ allowed: boolean, reason?: string, timeStr: string, timezone: string }}
 */
const isAttendanceMarkingAllowed = (req) => {
    const { hours, minutes, seconds, timeStr, timezone } = getInstitutionTimeParts(req);
    const totalSeconds = hours * 3600 + minutes * 60 + seconds;

    const windowStartSeconds = 9 * 3600;  // 09:00:00 AM (inclusive)
    const windowEndSeconds = 17 * 3600;   // 05:00:00 PM (exclusive — at/after 17:00 is rejected)

    if (totalSeconds < windowStartSeconds) {
        return {
            allowed: false,
            reason: `Attendance marking is only allowed between 09:00 AM and 05:00 PM (current institution time: ${timeStr} ${timezone})`,
            timeStr,
            timezone
        };
    }

    if (totalSeconds >= windowEndSeconds) {
        return {
            allowed: false,
            reason: `Attendance marking is only allowed between 09:00 AM and 05:00 PM (current institution time: ${timeStr} ${timezone})`,
            timeStr,
            timezone
        };
    }

    return {
        allowed: true,
        timeStr,
        timezone
    };
};

module.exports = {
    getInstitutionTimezone,
    getInstitutionTimeParts,
    isAttendanceMarkingAllowed
};
