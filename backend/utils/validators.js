/**
 * Academic Administration System
 * Shared Input Validation Utilities (Phase 32)
 *
 * Centralized reusable validation primitives for route parameters,
 * request bodies, and query filters across all controllers and middleware.
 *
 * All functions are pure, non-coercive, and return boolean true/false.
 */

// Standard email regex format
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validate numeric ID parameter (typically from req.params.id)
 * Must be a non-empty string of digits representing an integer > 0.
 *
 * @param {*} id - Value to validate
 * @returns {boolean}
 */
const isValidId = (id) => {
    if (!id || typeof id !== "string") return false;
    const trimmed = id.trim();
    return /^\d+$/.test(trimmed) && parseInt(trimmed, 10) > 0;
};

/**
 * Validate positive integer value (from request body or query parameter).
 * Rejects booleans, null, undefined, empty strings, floats, non-digits, and numbers <= 0.
 *
 * @param {*} val - Value to validate
 * @returns {boolean}
 */
const isValidPositiveInt = (val) => {
    if (val === undefined || val === null || val === "") return false;
    if (typeof val === "boolean") return false;
    const str = String(val).trim();
    if (!/^\d+$/.test(str)) return false;
    const num = parseInt(str, 10);
    return Number.isInteger(num) && num > 0;
};

/**
 * Validate YYYY-MM-DD calendar date string.
 * Strictly verifies format and calendar validity (e.g. rejects 2025-02-30).
 *
 * @param {*} dateStr - Value to validate
 * @returns {boolean}
 */
const isValidDate = (dateStr) => {
    if (!dateStr || typeof dateStr !== "string") return false;
    const trimmed = dateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
    const d = new Date(trimmed);
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === trimmed;
};

/**
 * Validate 24-hour time format (HH:MM or HH:MM:SS).
 * Verifies hour (00-23), minute (00-59), and optional second (00-59).
 *
 * @param {*} timeStr - Value to validate
 * @returns {boolean}
 */
const isValidTime = (timeStr) => {
    if (!timeStr || typeof timeStr !== "string") return false;
    const trimmed = timeStr.trim();
    const match = trimmed.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return false;
    const hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const seconds = match[3] !== undefined ? parseInt(match[3], 10) : 0;
    return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59 && seconds >= 0 && seconds <= 59;
};

/**
 * Validate email string format and maximum length.
 *
 * @param {*} email - Value to validate
 * @param {number} [maxLength=100] - Optional maximum string length
 * @returns {boolean}
 */
const isValidEmail = (email, maxLength = 100) => {
    if (!email || typeof email !== "string") return false;
    const trimmed = email.trim();
    return trimmed.length <= maxLength && EMAIL_REGEX.test(trimmed);
};

/**
 * Validate non-negative numeric amount (>= 0 and <= maxAmount).
 *
 * @param {*} val - Value to validate
 * @param {number} [maxAmount=99999999.99] - Optional upper bound
 * @returns {boolean}
 */
const isValidNonNegativeNumber = (val, maxAmount = 99999999.99) => {
    if (val === undefined || val === null || val === "") return false;
    if (typeof val === "boolean") return false;
    const num = Number(val);
    return !isNaN(num) && num >= 0 && num <= maxAmount;
};

/**
 * Validate positive numeric amount (> 0 and <= maxAmount).
 *
 * @param {*} val - Value to validate
 * @param {number} [maxAmount=99999999.99] - Optional upper bound
 * @returns {boolean}
 */
const isValidPositiveNumber = (val, maxAmount = 99999999.99) => {
    if (val === undefined || val === null || val === "") return false;
    if (typeof val === "boolean") return false;
    const num = Number(val);
    return !isNaN(num) && num > 0 && num <= maxAmount;
};

module.exports = {
    isValidId,
    isValidPositiveInt,
    isValidDate,
    isValidTime,
    isValidEmail,
    isValidNonNegativeNumber,
    isValidPositiveNumber
};

