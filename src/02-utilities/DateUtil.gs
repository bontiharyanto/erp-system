/**
 * Date & time helpers. All dates are stored as ISO 8601 strings in Sheets;
 * conversions to native Date happen at the repository boundary.
 */

const DateUtil = (function () {
  function nowIso() {
    return new Date().toISOString();
  }

  function todayIso() {
    return formatDate(new Date());
  }

  /** yyyy-MM-dd */
  function formatDate(d) {
    const date = d instanceof Date ? d : new Date(d);
    if (isNaN(date.getTime())) return '';
    return Utilities.formatDate(date, Config.DEFAULT_TIMEZONE, 'yyyy-MM-dd');
  }

  function formatDateTime(d) {
    const date = d instanceof Date ? d : new Date(d);
    if (isNaN(date.getTime())) return '';
    return Utilities.formatDate(date, Config.DEFAULT_TIMEZONE, "yyyy-MM-dd HH:mm:ss");
  }

  function parse(input) {
    if (!input) return null;
    if (input instanceof Date) return isNaN(input.getTime()) ? null : input;
    const d = new Date(input);
    return isNaN(d.getTime()) ? null : d;
  }

  function isValidDate(input) {
    return !!parse(input);
  }

  /** Adds `days` (may be negative). Returns a new Date. */
  function addDays(d, days) {
    const base = parse(d) || new Date();
    const next = new Date(base.getTime());
    next.setDate(next.getDate() + days);
    return next;
  }

  /** Days between two dates (b - a). Result is a positive/negative integer. */
  function diffDays(a, b) {
    const da = parse(a);
    const db = parse(b);
    if (!da || !db) return NaN;
    return Math.round((db.getTime() - da.getTime()) / (1000 * 60 * 60 * 24));
  }

  /** Inclusive comparison at day precision. */
  function isBeforeOrEqual(a, b) {
    return diffDays(a, b) >= 0;
  }

  /** Returns true if `d` is between `from` and `to` inclusive (day precision). */
  function isBetween(d, from, to) {
    return isBeforeOrEqual(from, d) && isBeforeOrEqual(d, to);
  }

  /** Returns the ISO week & year label, e.g. "2026-W31". */
  function isoWeekLabel(d) {
    const date = parse(d) || new Date();
    const tmp = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNum = Math.ceil(((tmp - yearStart) / 86400000 + 1) / 7);
    return tmp.getUTCFullYear() + '-W' + ('0' + weekNum).slice(-2);
  }

  /**
   * Returns the Date object for the *start* of the week that `d`
   * belongs to. `weekStart` is 0 (Sunday) through 6 (Saturday); default
   * 1 (Monday) matches `Config.TIMESHEET.WEEK_START` and ISO 8601.
   * Time-of-day is preserved from the input — call `formatDate` if you
   * want the plain ISO date.
   */
  function startOfWeek(input, weekStart) {
    const d = parse(input) || new Date();
    const ws = (weekStart == null) ? 1 : weekStart;
    const dow = d.getDay();
    const delta = (dow - ws + 7) % 7;
    return addDays(d, -delta);
  }

  /** Returns the Date object for the *end* of the week (start + 6 days). */
  function endOfWeek(input, weekStart) {
    return addDays(startOfWeek(input, weekStart), 6);
  }

  /**
   * Returns 0-based weekday number where 0 = configured week start.
   * With WEEK_START=1 (Monday), Monday=0, Sunday=6.
   */
  function dayOfWeek(input, weekStart) {
    const d = parse(input) || new Date();
    const ws = (weekStart == null) ? 1 : weekStart;
    return (d.getDay() - ws + 7) % 7;
  }

  return {
    nowIso: nowIso,
    todayIso: todayIso,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    parse: parse,
    isValidDate: isValidDate,
    addDays: addDays,
    diffDays: diffDays,
    isBeforeOrEqual: isBeforeOrEqual,
    isBetween: isBetween,
    isoWeekLabel: isoWeekLabel,
    startOfWeek: startOfWeek,
    endOfWeek: endOfWeek,
    dayOfWeek: dayOfWeek,
  };
})();
