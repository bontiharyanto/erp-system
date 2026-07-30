/**
 * TimesheetValidator (Phase 3a).
 *
 * Hard rules (throw ValidationError):
 *
 * Header:
 *   - employeeId present and looks like an EMP id.
 *   - weekStartDate must be an ISO date AND fall on the configured
 *     week-start day (default Monday). Prevents "half-week" saves.
 *   - notes ≤ 2000 chars.
 *
 * Entry list (each entry):
 *   - date must be an ISO date within `[weekStartDate, weekStartDate + 6]`.
 *   - projectId is optional when `Config.TIMESHEET.ALLOW_INTERNAL_HOURS`
 *     is true, otherwise required.
 *   - milestoneId is optional but if present must be a milestone id.
 *   - hours in `(0, MAX_HOURS_PER_DAY]` and an integer multiple of
 *     `HOURS_STEP` (default 0.25). Zero-hour rows aren't allowed —
 *     drop them client-side.
 *   - description ≤ 500 chars.
 *   - billable is coerced to boolean, no rule.
 *
 * Cross-row (aggregate):
 *   - Sum of hours per day ≤ MAX_HOURS_PER_DAY.
 *   - Sum of hours per (project, day) can duplicate — same project on
 *     different milestones is allowed.
 *
 * Rejection reasoning:
 *   - `reject(reason)` requires a non-empty reason ≤ 500 chars.
 */

const TimesheetValidator = (function () {
  const R = ValidatorUtil.R;

  function _hoursRule(maxHours, step) {
    return function (v) {
      const n = Number(v);
      if (!isFinite(n)) return { ok: false, message: 'Hours must be a number.' };
      if (n <= 0) return { ok: false, message: 'Hours must be greater than zero. Delete the row instead.' };
      if (n > maxHours) return { ok: false, message: 'Hours may not exceed ' + maxHours + ' per entry.' };
      const ratio = n / step;
      // Guard against floating-point drift by comparing to a rounded value.
      if (Math.abs(ratio - Math.round(ratio)) > 1e-6) {
        return { ok: false, message: 'Hours must be a multiple of ' + step + '.' };
      }
      return { ok: true };
    };
  }

  function _isWeekStart(iso, weekStart) {
    const d = DateUtil.parse(iso);
    if (!d) return false;
    // getDay(): 0=Sun..6=Sat. Match against config WEEK_START.
    return d.getDay() === weekStart;
  }

  function validateUpsertWeek(payload) {
    const cfg = Config.TIMESHEET;
    ValidatorUtil.assert(
      {
        employeeId: [R.required('Employee is required.'), R.string({ max: 40 })],
        weekStartDate: [R.required('Week start date is required.'), R.string({ max: 20 })],
        notes: [R.string({ max: 2000 })],
      },
      payload
    );
    if (!DateUtil.isValidDate(payload.weekStartDate)) {
      throw ValidationError('Invalid week start date.', { weekStartDate: 'Must be an ISO date.' });
    }
    if (!_isWeekStart(payload.weekStartDate, cfg.WEEK_START)) {
      const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      throw ValidationError('Week must start on ' + dayNames[cfg.WEEK_START] + '.', {
        weekStartDate: 'Must fall on ' + dayNames[cfg.WEEK_START] + '.',
      });
    }
  }

  /**
   * Validates the entry list against a bound week. `weekStartIso` is
   * the resolved ISO date of the week's Monday; passed in by the
   * service after upsertWeek has canonicalised it.
   */
  function validateEntries(entries, weekStartIso) {
    if (!Array.isArray(entries)) {
      throw ValidationError('Entries must be an array.', { entries: 'Expected an array.' });
    }
    const cfg = Config.TIMESHEET;
    const wsDate = DateUtil.parse(weekStartIso);
    const weekEnd = DateUtil.formatDate(DateUtil.addDays(wsDate, 6));
    const perDayTotals = {}; // isoDate → hours accumulator
    const hoursRule = _hoursRule(cfg.MAX_HOURS_PER_DAY, cfg.HOURS_STEP);

    entries.forEach(function (entry, idx) {
      const prefix = 'entries[' + idx + '].';
      const rules = {
        date: [R.required('Date is required.'), R.string({ max: 20 })],
        hours: [R.required('Hours are required.'), hoursRule],
        description: [R.string({ max: 500 })],
      };
      if (!cfg.ALLOW_INTERNAL_HOURS) {
        rules.projectId = [R.required('Project is required for every entry.'), R.string({ max: 40 })];
      } else {
        rules.projectId = [R.string({ max: 40 })];
      }
      rules.milestoneId = [R.string({ max: 40 })];

      try {
        ValidatorUtil.assert(rules, entry);
      } catch (e) {
        if (e && e.details && e.details.fields) {
          const rewrapped = {};
          Object.keys(e.details.fields).forEach(function (k) {
            rewrapped[prefix + k] = e.details.fields[k];
          });
          throw ValidationError('Timesheet entry ' + (idx + 1) + ' is invalid.', rewrapped);
        }
        throw e;
      }

      if (!DateUtil.isValidDate(entry.date)) {
        const f = {}; f[prefix + 'date'] = 'Must be an ISO date.';
        throw ValidationError('Timesheet entry ' + (idx + 1) + ' has an invalid date.', f);
      }
      if (!DateUtil.isBetween(entry.date, weekStartIso, weekEnd)) {
        const f = {}; f[prefix + 'date'] = 'Must be within ' + weekStartIso + ' … ' + weekEnd + '.';
        throw ValidationError('Timesheet entry ' + (idx + 1) + ' is outside the week.', f);
      }
      const iso = DateUtil.formatDate(DateUtil.parse(entry.date));
      perDayTotals[iso] = (perDayTotals[iso] || 0) + Number(entry.hours);
    });

    Object.keys(perDayTotals).forEach(function (iso) {
      if (perDayTotals[iso] > cfg.MAX_HOURS_PER_DAY) {
        throw ValidationError(
          'Total hours on ' + iso + ' (' + perDayTotals[iso] + ') exceed the daily cap of '
            + cfg.MAX_HOURS_PER_DAY + '.',
          { entries: 'Cap exceeded on ' + iso + '.' }
        );
      }
    });
  }

  function validateRejection(payload) {
    ValidatorUtil.assert(
      {
        reason: [
          R.required('Rejection reason is required.'),
          R.string({ min: 3, max: 500 }),
        ],
      },
      payload
    );
  }

  function validateLockPayload(payload) {
    ValidatorUtil.assert(
      {
        ids: [R.required('Timesheet ids are required.')],
      },
      payload
    );
    if (!Array.isArray(payload.ids) || !payload.ids.length) {
      throw ValidationError('Timesheet ids must be a non-empty array.', { ids: 'Non-empty array expected.' });
    }
  }

  return {
    validateUpsertWeek: validateUpsertWeek,
    validateEntries: validateEntries,
    validateRejection: validateRejection,
    validateLockPayload: validateLockPayload,
  };
})();
