/**
 * Assignment RPC surface.
 *
 * Routes:
 *   assignment.list             → filter by project / employee / status / role;
 *                                 expanded with project + employee joins
 *   assignment.get              → single record
 *   assignment.create           → single assignment (returns meta.warnings)
 *   assignment.createBulk       → assign N employees to one project in one call
 *   assignment.update           → partial patch (allocation-clamped)
 *   assignment.cancel           → status transition to Cancelled (preserved
 *                                 in history for audit)
 *   assignment.complete         → status transition to Completed
 *   assignment.workloadReport   → per-employee active allocation for a window,
 *                                 flagging anyone > 100%
 */

(function () {
  registerRoute('assignment.list', function (p, ctx) { return AssignmentService.list(p, ctx); });
  registerRoute('assignment.get', function (p, ctx) { return AssignmentService.get(p, ctx); });
  registerRoute('assignment.create', function (p, ctx) { return AssignmentService.create(p, ctx); });
  registerRoute('assignment.createBulk', function (p, ctx) { return AssignmentService.createBulk(p, ctx); });
  registerRoute('assignment.update', function (p, ctx) { return AssignmentService.update(p, ctx); });
  registerRoute('assignment.cancel', function (p, ctx) { return AssignmentService.cancel(p, ctx); });
  registerRoute('assignment.complete', function (p, ctx) { return AssignmentService.complete(p, ctx); });
  registerRoute('assignment.workloadReport', function (p, ctx) { return AssignmentService.workloadReport(p, ctx); });
})();
