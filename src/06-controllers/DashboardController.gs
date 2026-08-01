/**
 * Dashboard RPC surface (Phase 1f-α).
 *
 * Routes:
 *   dashboard.load   → assembled view for the caller's role:
 *                        { role, cards[], charts, tables, meta }
 *                      Every user with any dashboard.read grant can
 *                      call this; the service picks which widgets to
 *                      compute based on ctx.roleCode.
 */

(function () {
  registerRoute('dashboard.load', function (payload, ctx) {
    return DashboardService.load(payload, ctx);
  });
})();
