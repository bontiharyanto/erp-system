/**
 * Reports RPC surface (Phase 2f).
 *
 *   report.list   → catalogue of available reports (respects RBAC + role
 *                    audience). Params + defaults + allowed formats.
 *   report.run    → build a structured spec + preview rows for on-screen
 *                    display. NO file is produced.
 *   report.export → build spec + render via ReportRenderer + save to
 *                    Drive + audit-log the event. Returns file URL (or
 *                    inline CSV text for the CSV format).
 */

(function () {
  registerRoute('report.list', function (payload, ctx) {
    return ReportService.list(payload, ctx);
  });

  registerRoute('report.run', function (payload, ctx) {
    return ReportService.run(payload, ctx);
  });

  registerRoute('report.export', function (payload, ctx) {
    return ReportService.export(payload, ctx);
  });
})();
