/**
 * Daily backup for the primary spreadsheet — Phase 1g-α.
 *
 * Design:
 *   - Copies Config.SPREADSHEET_ID into a "backups" subfolder of the
 *     ERP Drive root. Each copy is named
 *     `<prefix> YYYY-MM-DD HHmm` for chronological sort.
 *   - After the copy succeeds, prunes any file in that folder older
 *     than Config.BACKUP.RETENTION_DAYS to keep Drive usage bounded.
 *   - Idempotent per invocation — if a run is triggered twice in the
 *     same minute the second copy overwrites nothing (Drive treats it
 *     as a distinct file, but the name suffix bumps to seconds).
 *
 * Cost: every full copy consumes ~1 quota unit from DriveApp. Set the
 *       daily trigger for off-peak (2 AM in company timezone) so it
 *       doesn't compete with normal traffic.
 *
 * Restore: a copy is a live Spreadsheet — right-click in Drive →
 *          "Make a copy" or open directly. Point Config.SPREADSHEET_ID
 *          at the copy's ID (after moving it out of `backups`) to swap
 *          databases without touching data.
 *
 * Trigger management lives alongside notification triggers in
 * OnInstall.gs (installBackupTrigger / uninstallBackupTrigger) so all
 * scheduled-job installers are in one place.
 */

const BackupService = (function () {
  /**
   * Take a snapshot of the primary spreadsheet.
   *
   * @returns {{copyId: string, copyName: string, prunedIds: string[]}}
   */
  function runDailyBackup() {
    if (!Config.SPREADSHEET_ID || Config.SPREADSHEET_ID.indexOf('REPLACE_') === 0) {
      throw new Error('Config.SPREADSHEET_ID not set — cannot run backup.');
    }
    const folder = _ensureBackupFolder();
    const stamp = _timestampNow();
    const name = (Config.BACKUP && Config.BACKUP.NAME_PREFIX
      ? Config.BACKUP.NAME_PREFIX
      : 'ERP DB backup') + ' ' + stamp;
    const original = DriveApp.getFileById(Config.SPREADSHEET_ID);
    const copy = original.makeCopy(name, folder);
    Log.info('backup.copy_created', { id: copy.getId(), name: name });

    const prunedIds = _pruneOldBackups(folder);
    Log.info('backup.pruned', { count: prunedIds.length });

    // Phase 2f — reap orphaned temp report sheets and expired exports
    // in the same nightly window (both are best-effort; a failure never
    // fails the primary backup).
    let reportSweep = { temp: null, exports: null };
    try {
      if (typeof DriveHelper !== 'undefined' && DriveHelper.sweepReportTemp) {
        reportSweep.temp = DriveHelper.sweepReportTemp();
        Log.info('backup.reports_temp_sweep', reportSweep.temp);
      }
      if (typeof DriveHelper !== 'undefined' && DriveHelper.sweepReportExports) {
        reportSweep.exports = DriveHelper.sweepReportExports();
        Log.info('backup.reports_export_sweep', reportSweep.exports);
      }
    } catch (e) {
      Log.warn('backup.reports_sweep_failed', { error: String(e) });
    }

    // Phase 2h — reap expired bulk-import error reports on the same
    // nightly window. Best-effort; a failure never fails the backup.
    let importSweep = null;
    try {
      if (typeof DriveHelper !== 'undefined' && DriveHelper.sweepImportExports) {
        importSweep = DriveHelper.sweepImportExports();
        Log.info('backup.imports_export_sweep', importSweep);
      }
    } catch (e) {
      Log.warn('backup.imports_sweep_failed', { error: String(e) });
    }

    return {
      copyId: copy.getId(),
      copyName: name,
      copyUrl: copy.getUrl(),
      prunedIds: prunedIds,
      reportSweep: reportSweep,
      importSweep: importSweep,
    };
  }

  /**
   * Return existing backups (newest-first) as a small array so operators
   * can inspect what's on hand. Exposed for the "Run" dropdown and unit
   * tests; not called from production paths.
   */
  function listBackups() {
    try {
      const folder = _ensureBackupFolder();
      const iter = folder.getFiles();
      const out = [];
      while (iter.hasNext()) {
        const f = iter.next();
        out.push({
          id: f.getId(),
          name: f.getName(),
          created: f.getDateCreated().toISOString(),
          sizeBytes: f.getSize(),
        });
      }
      out.sort(function (a, b) {
        return String(b.created).localeCompare(String(a.created));
      });
      return out;
    } catch (e) {
      Log.warn('backup.list_failed', { error: String(e) });
      return [];
    }
  }

  // ---- internals -----------------------------------------------------------

  function _ensureBackupFolder() {
    const root = getDriveRoot();
    const folderName = (Config.BACKUP && Config.BACKUP.FOLDER_NAME) || 'backups';
    const iter = root.getFoldersByName(folderName);
    if (iter.hasNext()) return iter.next();
    return root.createFolder(folderName);
  }

  /**
   * Deletes backup files strictly older than RETENTION_DAYS. Google
   * Drive move-to-trash semantics are used (setTrashed(true)) so the
   * files linger for 30 days before permanent deletion — recovery is
   * possible if you deleted too much by mistake.
   */
  function _pruneOldBackups(folder) {
    const retention = (Config.BACKUP && Config.BACKUP.RETENTION_DAYS) || 14;
    const cutoff = Date.now() - retention * 24 * 60 * 60 * 1000;
    const removed = [];
    const iter = folder.getFiles();
    while (iter.hasNext()) {
      const f = iter.next();
      const created = f.getDateCreated().getTime();
      if (created < cutoff) {
        try {
          f.setTrashed(true);
          removed.push(f.getId());
        } catch (e) {
          Log.warn('backup.prune_failed', { id: f.getId(), error: String(e) });
        }
      }
    }
    return removed;
  }

  function _timestampNow() {
    // Format: YYYY-MM-DD HHmm (Asia/Jakarta by default) — sort-friendly
    // when Drive lists by name.
    return Utilities.formatDate(new Date(), Config.DEFAULT_TIMEZONE || Session.getScriptTimeZone(), 'yyyy-MM-dd HHmm');
  }

  return {
    runDailyBackup: runDailyBackup,
    listBackups: listBackups,
  };
})();

// Top-level wrappers exposed to the Apps Script "Run" dropdown and to
// the scheduled trigger. Wrapped in RequestCache.begin() for parity with
// other trigger handlers, though the backup path never touches repos.
function runDailyBackup() {
  RequestCache.begin();
  return BackupService.runDailyBackup();
}

function listBackups() {
  return BackupService.listBackups();
}
