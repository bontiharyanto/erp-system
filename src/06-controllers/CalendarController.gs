/**
 * Google Calendar sync RPC surface (Phase 2i).
 *
 *   calendar.status         → snapshot of the org calendar, feature flag,
 *                             config toggles, and aggregate map stats
 *                             (Synced / Pending / Failed / Skipped counts).
 *   calendar.list           → list of CalendarSyncMap rows the caller is
 *                             allowed to see, expanded with project /
 *                             milestone joins for the UI table. Supports a
 *                             `status` filter parameter.
 *   calendar.resyncProject  → manual "Sync now" — pushes the project +
 *                             every milestone in one lock, records an
 *                             audit entry, returns per-item outcomes.
 *   calendar.setEnabled     → Admin/OM only. Writes ScriptProperties so
 *                             the runtime feature flag can be toggled
 *                             without a redeploy.
 *   calendar.runDailySync   → trigger the nightly reconciliation on
 *                             demand. Same handler as the daily trigger.
 *
 * The controller stays a thin passthrough; RBAC, audit, and Google
 * Calendar I/O all live in `CalendarService`.
 */

(function () {
  registerRoute('calendar.status',         function (p, ctx) { return CalendarService.status(p, ctx); });
  registerRoute('calendar.list',           function (p, ctx) { return CalendarService.listSyncMap(p, ctx); });
  registerRoute('calendar.resyncProject',  function (p, ctx) { return CalendarService.resyncProject(p, ctx); });
  registerRoute('calendar.setEnabled',     function (p, ctx) { return CalendarService.setEnabled(p, ctx); });
  registerRoute('calendar.runDailySync',   function (p, ctx) {
    PermissionService.require(ctx, 'calendar', 'sync', 'all');
    return Response.ok(CalendarService.runDailySync(p, ctx));
  });
})();
