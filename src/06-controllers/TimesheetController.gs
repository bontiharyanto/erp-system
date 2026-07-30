/**
 * TimesheetController — RPC surface for the weekly timesheet module
 * (Phase 3a). Session is required for every route; scope enforcement
 * lives inside `TimesheetService`.
 */

(function () {
  registerRoute('timesheet.list', function (payload, ctx) {
    return TimesheetService.list(payload || {}, ctx);
  });

  registerRoute('timesheet.get', function (payload, ctx) {
    return TimesheetService.get(payload || {}, ctx);
  });

  registerRoute('timesheet.myCurrentWeek', function (payload, ctx) {
    return TimesheetService.myCurrentWeek(payload || {}, ctx);
  });

  registerRoute('timesheet.upsertWeek', function (payload, ctx) {
    return TimesheetService.upsertWeek(payload || {}, ctx);
  });

  registerRoute('timesheet.submit', function (payload, ctx) {
    return TimesheetService.submit(payload || {}, ctx);
  });

  registerRoute('timesheet.approve', function (payload, ctx) {
    return TimesheetService.approve(payload || {}, ctx);
  });

  registerRoute('timesheet.reject', function (payload, ctx) {
    return TimesheetService.reject(payload || {}, ctx);
  });

  registerRoute('timesheet.lock', function (payload, ctx) {
    return TimesheetService.lock(payload || {}, ctx);
  });

  registerRoute('timesheet.unlock', function (payload, ctx) {
    return TimesheetService.unlock(payload || {}, ctx);
  });

  registerRoute('timesheet.stats', function (payload, ctx) {
    return TimesheetService.stats(payload || {}, ctx);
  });

  // Admin/OM-only manual triggers for the sweeps (also invoked from
  // ReminderService.runDailyReminders on schedule). Exposed as RPCs so
  // Admin / OM can run them ad-hoc from the UI for month-end close.
  registerRoute('timesheet.runWeeklyReminder', function (_payload, ctx) {
    PermissionService.require(ctx, 'timesheet', 'approve', 'all');
    const bucket = TimesheetService.runWeeklyReminderSweep();
    return Response.ok(bucket);
  });

  registerRoute('timesheet.runAutoLock', function (_payload, ctx) {
    PermissionService.require(ctx, 'timesheet', 'lock', 'all');
    const bucket = TimesheetService.runAutoLockSweep();
    return Response.ok(bucket);
  });
})();
