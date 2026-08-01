/**
 * UserPreferencesService — per-user notification preferences.
 *
 * Categories are drawn from NOTIFICATION_CATEGORY. Every category has
 * two flags:
 *   - inAppEnabled: the row lands in the Bell dropdown (default true)
 *   - emailEnabled: an email is queued alongside     (default varies)
 *
 * Defaults are opt-in for actionable events (Approvals, Budget) and
 * opt-out for time-based reminders (Milestone, Assignment) so users
 * don't get spammed on day one.
 */

const UserPreferencesService = (function () {

  /**
   * Category → default flags. Hard-coded because they should match
   * the SETUP.md documentation exactly. If a preference row exists
   * in the sheet it overrides the default; if not, this map is the
   * source of truth.
   */
  const DEFAULTS = Object.freeze({
    [NOTIFICATION_CATEGORY.APPROVAL]:  { inAppEnabled: true, emailEnabled: true,  telegramEnabled: true,  chatEnabled: false },
    [NOTIFICATION_CATEGORY.BUDGET]:    { inAppEnabled: true, emailEnabled: true,  telegramEnabled: true,  chatEnabled: false },
    [NOTIFICATION_CATEGORY.MILESTONE]: { inAppEnabled: true, emailEnabled: false, telegramEnabled: false, chatEnabled: false },
    [NOTIFICATION_CATEGORY.ASSIGNMENT]:{ inAppEnabled: true, emailEnabled: false, telegramEnabled: false, chatEnabled: false },
    [NOTIFICATION_CATEGORY.ISSUE]:     { inAppEnabled: true, emailEnabled: false, telegramEnabled: true,  chatEnabled: false },
    [NOTIFICATION_CATEGORY.TIMESHEET]: { inAppEnabled: true, emailEnabled: true,  telegramEnabled: false, chatEnabled: false },
    // Employee category ships default-on for email + telegram — contract
    // reminders are low-frequency (fires only in the last 30 days of a
    // fixed-term contract) but high-stakes for HR, so we prefer to reach
    // recipients even when they don't have the ERP open.
    [NOTIFICATION_CATEGORY.EMPLOYEE]:  { inAppEnabled: true, emailEnabled: true,  telegramEnabled: true,  chatEnabled: false },
    [NOTIFICATION_CATEGORY.SYSTEM]:    { inAppEnabled: true, emailEnabled: true,  telegramEnabled: true,  chatEnabled: false },
  });

  /**
   * List of categories rendered in the preferences page, in order.
   */
  const CATEGORY_ORDER = [
    NOTIFICATION_CATEGORY.APPROVAL,
    NOTIFICATION_CATEGORY.BUDGET,
    NOTIFICATION_CATEGORY.MILESTONE,
    NOTIFICATION_CATEGORY.ASSIGNMENT,
    NOTIFICATION_CATEGORY.TIMESHEET,
    NOTIFICATION_CATEGORY.EMPLOYEE,
    NOTIFICATION_CATEGORY.SYSTEM,
  ];

  const LABELS = Object.freeze({
    [NOTIFICATION_CATEGORY.APPROVAL]:  { title: 'Approvals',    subtitle: 'Expense & budget approve / reject / paid events.' },
    [NOTIFICATION_CATEGORY.BUDGET]:    { title: 'Budgets',      subtitle: 'Budget submissions and chain progress.' },
    [NOTIFICATION_CATEGORY.MILESTONE]: { title: 'Milestones',   subtitle: 'Upcoming and overdue milestone reminders.' },
    [NOTIFICATION_CATEGORY.ASSIGNMENT]:{ title: 'Assignments',  subtitle: 'Assignment ending or already ended.' },
    [NOTIFICATION_CATEGORY.TIMESHEET]: { title: 'Timesheets',   subtitle: 'Submit / approve / reject events + weekly reminder.' },
    [NOTIFICATION_CATEGORY.EMPLOYEE]:  { title: 'Employees',    subtitle: 'End-date reminders for contract, probation & intern staff (30 / 14 / 7 / 1 days out).' },
    [NOTIFICATION_CATEGORY.SYSTEM]:    { title: 'System',       subtitle: 'Account and infrastructure notices.' },
  });

  // -----------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------

  /**
   * The single "give me my preferences" RPC. Returns one row per
   * category (missing rows synthesized from DEFAULTS) so the client
   * can render the settings page without extra plumbing.
   */
  function list(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('preferences', 'read');
    return Response.ok({ rows: _rowsForUser(ctx.userId) });
  }

  function update(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('preferences', 'update');
    const rows = payload && payload.rows;
    if (!Array.isArray(rows)) {
      throw ValidationError('rows must be an array.');
    }
    // Only accept known categories — silently drop anything else so
    // a stale client can't create bogus rows.
    const validCategories = {};
    Object.keys(DEFAULTS).forEach(function (k) { validCategories[k] = true; });
    const clean = rows.filter(function (r) {
      return r && validCategories[r.category];
    }).map(function (r) {
      const out = {
        category: r.category,
        inAppEnabled: !!r.inAppEnabled,
        emailEnabled: !!r.emailEnabled,
      };
      if (Object.prototype.hasOwnProperty.call(r, 'telegramEnabled')) {
        out.telegramEnabled = !!r.telegramEnabled;
      }
      if (Object.prototype.hasOwnProperty.call(r, 'chatEnabled')) {
        out.chatEnabled = !!r.chatEnabled;
      }
      return out;
    });
    UserPreferencesRepository.upsertMany(ctx.userId, clean, ctx);
    return Response.ok({ rows: _rowsForUser(ctx.userId) });
  }

  function reset(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('preferences', 'update');
    const rows = CATEGORY_ORDER.map(function (cat) {
      return Object.assign({ category: cat }, DEFAULTS[cat]);
    });
    UserPreferencesRepository.upsertMany(ctx.userId, rows, ctx);
    return Response.ok({ rows: _rowsForUser(ctx.userId) });
  }

  /**
   * Lookup used by NotificationService at emit time. Returns the
   * effective (in-app, email) flags for a user × category pair,
   * falling back to DEFAULTS when a preference row doesn't exist.
   *
   * Safe to call for a user with no login (e.g. system events);
   * returns the default row so the emitter can still decide.
   */
  function effectiveFor(userId, category) {
    const def = DEFAULTS[category] || {
      inAppEnabled: true, emailEnabled: false,
      telegramEnabled: false, chatEnabled: false,
    };
    if (!userId) return def;
    try {
      const pref = UserPreferencesRepository.findByUserAndCategory(userId, category);
      if (!pref) return def;
      return {
        inAppEnabled: pref.inAppEnabled !== false,
        emailEnabled: pref.emailEnabled === true,
        telegramEnabled: pref.telegramEnabled === true,
        chatEnabled: pref.chatEnabled === true,
      };
    } catch (e) {
      console.warn('UserPreferencesService.effectiveFor failed: ' + e.message);
      return def;
    }
  }

  function defaultsMap() {
    return DEFAULTS;
  }

  // -----------------------------------------------------------------
  // Internals
  // -----------------------------------------------------------------

  function _rowsForUser(userId) {
    const stored = {};
    UserPreferencesRepository.findByUser(userId).forEach(function (p) {
      stored[p.category] = p;
    });
    return CATEGORY_ORDER.map(function (cat) {
      const p = stored[cat];
      const def = DEFAULTS[cat];
      return {
        category: cat,
        title: (LABELS[cat] && LABELS[cat].title) || cat,
        subtitle: (LABELS[cat] && LABELS[cat].subtitle) || '',
        inAppEnabled: p ? p.inAppEnabled !== false : def.inAppEnabled,
        emailEnabled: p ? p.emailEnabled === true : def.emailEnabled,
        telegramEnabled: p
          ? p.telegramEnabled === true
          : (def.telegramEnabled === true),
        chatEnabled: p
          ? p.chatEnabled === true
          : (def.chatEnabled === true),
        isDefault: !p,
      };
    });
  }

  return {
    list: list,
    update: update,
    reset: reset,
    effectiveFor: effectiveFor,
    defaultsMap: defaultsMap,
    CATEGORY_ORDER: CATEGORY_ORDER,
  };
})();
