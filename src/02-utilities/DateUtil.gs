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

  // -------------------------------------------------------------------
  // Business-hours arithmetic
  //
  // Used by the Issue auto-escalation ladder (Phase 3h) to compute
  // deadlines that respect Mon–Fri 08:00–17:00 in Asia/Jakarta and
  // skip weekends. Assumes the Apps Script project timezone matches
  // Config.DEFAULT_TIMEZONE — that's the invariant appsscript.json
  // is expected to hold.
  //
  // We deliberately do NOT model public holidays. Add them later if
  // needed via an extra `holidayIsoDates: string[]` option.
  // -------------------------------------------------------------------

  function _bh(opts) {
    return opts || (Config.ISSUE && Config.ISSUE.ESCALATION
      ? Config.ISSUE.ESCALATION.BUSINESS_HOURS
      : { START_HOUR: 8, END_HOUR: 17, WORKING_DAYS: [1, 2, 3, 4, 5] });
  }

  function _isWorkingDay(d, cfg) {
    return cfg.WORKING_DAYS.indexOf(d.getDay()) !== -1;
  }

  function _hourOfDay(d) {
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  }

  function _nextBusinessDayStart(d, cfg) {
    const next = new Date(d.getTime());
    next.setDate(next.getDate() + 1);
    next.setHours(cfg.START_HOUR, 0, 0, 0);
    while (!_isWorkingDay(next, cfg)) {
      next.setDate(next.getDate() + 1);
    }
    return next;
  }

  /**
   * Snap `d` forward to the next moment inside business hours. If `d`
   * already sits inside business hours, returns `d` unchanged.
   */
  function snapToBusinessStart(d, opts) {
    const cfg = _bh(opts);
    const base = parse(d) || new Date();
    if (_isWorkingDay(base, cfg)) {
      const h = _hourOfDay(base);
      if (h >= cfg.START_HOUR && h < cfg.END_HOUR) return base;
      if (h < cfg.START_HOUR) {
        const snap = new Date(base.getTime());
        snap.setHours(cfg.START_HOUR, 0, 0, 0);
        return snap;
      }
    }
    return _nextBusinessDayStart(base, cfg);
  }

  /**
   * Add `hours` of business time to `from`. Skips outside business
   * hours and weekends. Returns a Date. Fractional hours OK.
   *
   * Example (business hours Mon–Fri 08:00–17:00):
   *   addBusinessHours('Fri 16:30', 1) → 'Mon 08:30'
   *   addBusinessHours('Wed 10:00', 8) → 'Thu 10:00' (8 = one full day)
   *   addBusinessHours('Sat 09:00', 2) → 'Mon 10:00'
   */
  function addBusinessHours(from, hours, opts) {
    if (!isFinite(hours) || hours <= 0) return parse(from) || new Date();
    const cfg = _bh(opts);
    const dailyHours = cfg.END_HOUR - cfg.START_HOUR;
    if (dailyHours <= 0) throw new Error('Invalid business hour range in config.');

    let d = snapToBusinessStart(from, cfg);
    let remaining = hours;
    let guard = 0;
    while (remaining > 1e-9) {
      if (++guard > 400) {
        // Safety valve — 400 iterations covers > 1 year of business days.
        throw new Error('addBusinessHours: iteration limit exceeded.');
      }
      const eod = new Date(d.getTime());
      eod.setHours(cfg.END_HOUR, 0, 0, 0);
      const leftMs = eod.getTime() - d.getTime();
      const leftHours = leftMs / (60 * 60 * 1000);
      if (remaining <= leftHours + 1e-9) {
        d = new Date(d.getTime() + remaining * 60 * 60 * 1000);
        remaining = 0;
      } else {
        remaining -= leftHours;
        d = _nextBusinessDayStart(d, cfg);
      }
    }
    return d;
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
    addBusinessHours: addBusinessHours,
    snapToBusinessStart: snapToBusinessStart,
  };
})();
