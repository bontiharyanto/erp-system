/**
 * Bulk import RPC surface (Phase 2h).
 *
 *   import.metadata       → catalogue of resources the caller may import,
 *                           each with column definitions and notes.
 *   import.template       → CSV template text for a given resource
 *                           (headers + one example row).
 *   import.dryRun         → parse + validate the uploaded CSV without
 *                           writing any target rows. Returns per-row
 *                           status and up to Config.IMPORT.MAX_ERRORS_TO_REPORT
 *                           errors so the caller can fix the file.
 *   import.run            → parse + validate + apply. Writes a Running
 *                           history row, updates it to Completed /
 *                           CompletedWithErrors / Failed, and uploads a
 *                           per-job errors CSV to Drive when any row fails.
 *   import.listJobs       → user's own history (or everyone's, for callers
 *                           with `import.history.read.all`).
 *   import.getJob         → single history row by id.
 *   import.downloadErrors → returns the errors CSV text so the browser
 *                           can trigger a native download.
 *
 * The controller keeps zero business logic; all validation, permission
 * checks, audit logging, and Drive I/O live in `ImportService`.
 */

(function () {
  registerRoute('import.metadata',        function (p, ctx) { return ImportService.metadata(p, ctx); });
  registerRoute('import.template',        function (p, ctx) { return ImportService.template(p, ctx); });
  registerRoute('import.dryRun',          function (p, ctx) { return ImportService.dryRun(p, ctx); });
  registerRoute('import.run',             function (p, ctx) { return ImportService.run(p, ctx); });
  registerRoute('import.listJobs',        function (p, ctx) { return ImportService.listJobs(p, ctx); });
  registerRoute('import.getJob',          function (p, ctx) { return ImportService.getJob(p, ctx); });
  registerRoute('import.downloadErrors',  function (p, ctx) { return ImportService.downloadErrors(p, ctx); });
})();
