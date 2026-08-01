/**
 * Drive integration for per-project subfolders and file uploads.
 *
 * All folders live under Config.DRIVE_ROOT_FOLDER_ID. Structure:
 *   <root>/
 *     projects/
 *       <PRJ-2026-0001> - Client Name/
 *         contracts/
 *         receipts/
 *           <EXP-2026-0001>/   ← per-expense receipt bundle (Phase 1e-β1)
 *             receipt.pdf
 *             photo.jpg
 *         photos/
 *         reports/
 *     clients/
 *       <clientCode> - Company Name/
 *     employees/
 *       <EMP-2026-0001>/
 */

const DriveHelper = (function () {
  function getOrCreateChild(parent, name) {
    const iter = parent.getFoldersByName(name);
    if (iter.hasNext()) return iter.next();
    return parent.createFolder(name);
  }

  function ensureRootChildren() {
    const root = getDriveRoot();
    return {
      root: root,
      projects: getOrCreateChild(root, 'projects'),
      clients: getOrCreateChild(root, 'clients'),
      employees: getOrCreateChild(root, 'employees'),
    };
  }

  function createProjectFolder(projectNumber, projectName, clientName) {
    const parents = ensureRootChildren();
    const folderName = projectNumber + ' - ' + (clientName || 'Unknown') + ' - ' + projectName;
    const projectFolder = parents.projects.createFolder(folderName);
    projectFolder.createFolder('contracts');
    projectFolder.createFolder('receipts');
    projectFolder.createFolder('photos');
    projectFolder.createFolder('reports');
    return projectFolder;
  }

  function createClientFolder(clientCode, companyName) {
    const parents = ensureRootChildren();
    return parents.clients.createFolder(clientCode + ' - ' + companyName);
  }

  function createEmployeeFolder(employeeNumber) {
    const parents = ensureRootChildren();
    return parents.employees.createFolder(employeeNumber);
  }

  /**
   * Resolve (or lazily create) the per-expense receipt folder inside a
   * project's `receipts/` subfolder. Falls back to a top-level "receipts"
   * folder off the root if the project folder can't be resolved.
   *
   * @param {GoogleAppsScript.Drive.Folder|null} projectFolder
   * @param {string} expenseNumber e.g. "EXP-2026-0001"
   * @returns {GoogleAppsScript.Drive.Folder}
   */
  function ensureExpenseFolder(projectFolder, expenseNumber) {
    let receipts;
    if (projectFolder) {
      receipts = getOrCreateChild(projectFolder, 'receipts');
    } else {
      const root = getDriveRoot();
      const orphans = getOrCreateChild(root, 'orphan-receipts');
      receipts = orphans;
    }
    return getOrCreateChild(receipts, expenseNumber);
  }

  /**
   * Per-cash-advance receipt folder. Settlement uploads land under
   * `<project>/cash-advances/<CA number>/`. Falls back to a top-level
   * `orphan-cash-advances/` folder when the project folder is missing.
   *
   * @param {GoogleAppsScript.Drive.Folder|null} projectFolder
   * @param {string} advanceNumber e.g. "CA-2026-0001"
   */
  function ensureCashAdvanceFolder(projectFolder, advanceNumber) {
    let parent;
    if (projectFolder) {
      parent = getOrCreateChild(projectFolder, 'cash-advances');
    } else {
      const root = getDriveRoot();
      parent = getOrCreateChild(root, 'orphan-cash-advances');
    }
    return getOrCreateChild(parent, advanceNumber);
  }

  /**
   * Per-issue evidence folder. Screenshots, logs, and any other files
   * attached during triage / resolution land under
   * `<project>/issues/<ISS number>/`. Falls back to a top-level
   * `orphan-issues/` folder when the project folder is missing.
   *
   * @param {GoogleAppsScript.Drive.Folder|null} projectFolder
   * @param {string} issueNumber e.g. "ISS-2026-0001"
   */
  function ensureIssueFolder(projectFolder, issueNumber) {
    let parent;
    if (projectFolder) {
      parent = getOrCreateChild(projectFolder, 'issues');
    } else {
      const root = getDriveRoot();
      parent = getOrCreateChild(root, 'orphan-issues');
    }
    return getOrCreateChild(parent, issueNumber);
  }

  /**
   * Per-entry evidence folder for petty cash. Receipts and adjustment
   * memos land under `<root>/petty-cash/<PCF number>/<PCE number>/`.
   * Petty cash funds are org-wide (not always tied to a project) so we
   * keep them under a dedicated `petty-cash/` root subfolder rather
   * than nesting under a project.
   *
   * @param {string} fundNumber e.g. "PCF-2026-001"
   * @param {string} entryNumber e.g. "PCE-2026-0001"
   */
  function ensurePettyCashEntryFolder(fundNumber, entryNumber) {
    const root = getDriveRoot();
    const bucket = getOrCreateChild(root, 'petty-cash');
    const fundFolder = getOrCreateChild(bucket, fundNumber || 'orphan-fund');
    return getOrCreateChild(fundFolder, entryNumber);
  }

  /**
   * Report exports (Phase 2f) live under
   *   `<root>/reports/<YYYY>-<MM>/`
   * and temp Sheets used during rendering live under
   *   `<root>/reports/_tmp/`
   *
   * Both are lazily created. Callers should trash temp sheets immediately
   * after export; the nightly sweep only reaps orphans older than
   * `Config.REPORT.TEMP_SHEET_TTL_MINUTES`.
   *
   * @returns {{root:GoogleAppsScript.Drive.Folder,
   *            reports:GoogleAppsScript.Drive.Folder,
   *            temp:GoogleAppsScript.Drive.Folder}}
   */
  function ensureReportsFolder() {
    const root = getDriveRoot();
    const folderName = (Config.REPORT && Config.REPORT.FOLDER_NAME) || 'reports';
    const tempName = (Config.REPORT && Config.REPORT.TEMP_SUBFOLDER) || '_tmp';
    const reports = getOrCreateChild(root, folderName);
    const temp = getOrCreateChild(reports, tempName);
    return { root: root, reports: reports, temp: temp };
  }

  function ensureReportsMonthFolder(date) {
    const d = date instanceof Date ? date : new Date();
    const yyyy = d.getFullYear();
    const mm = ('0' + (d.getMonth() + 1)).slice(-2);
    const parent = ensureReportsFolder().reports;
    return getOrCreateChild(parent, yyyy + '-' + mm);
  }

  /**
   * Bulk-import per-job error report folder (Phase 2h).
   * Lives at `<DRIVE_ROOT>/imports/<YYYY-MM>/`. Empty on a fresh workspace;
   * populated by `ImportService.run()` when a job has any error rows.
   * `runDailyBackup()` reaps files older than `Config.IMPORT.RETENTION_DAYS`.
   */
  function ensureImportsFolder() {
    const root = getDriveRoot();
    const folderName = (Config.IMPORT && Config.IMPORT.DRIVE_FOLDER_NAME) || 'imports';
    return getOrCreateChild(root, folderName);
  }

  function ensureImportsMonthFolder(date) {
    const d = date instanceof Date ? date : new Date();
    const yyyy = d.getFullYear();
    const mm = ('0' + (d.getMonth() + 1)).slice(-2);
    const parent = ensureImportsFolder();
    return getOrCreateChild(parent, yyyy + '-' + mm);
  }

  /**
   * Save a plain-text file (used for CSV error reports) into a specific
   * Drive folder. Sharing follows the same "anyone with the link" pattern
   * as receipt uploads so links pasted into the UI just work.
   */
  function saveTextFile(folder, filename, text, mimeType) {
    if (!folder) throw new Error('Drive folder is required for saveTextFile.');
    const blob = Utilities.newBlob(text || '', mimeType || 'text/csv', filename || 'file.csv');
    const file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (_e) { /* domain policy may forbid; ignore */ }
    return { fileId: file.getId(), url: file.getUrl(), filename: file.getName() };
  }

  /**
   * Sweep import error reports older than `Config.IMPORT.RETENTION_DAYS`.
   * Called by `BackupService.runDailyBackup()` alongside the report
   * exports sweep.
   */
  function sweepImportExports() {
    let scanned = 0;
    let trashed = 0;
    try {
      const days = (Config.IMPORT && Config.IMPORT.RETENTION_DAYS) || 30;
      if (!days || days <= 0) return { trashed: 0, scanned: 0 };
      const cutoff = Date.now() - days * 86400000;
      const root = ensureImportsFolder();
      const folders = root.getFolders();
      while (folders.hasNext()) {
        const month = folders.next();
        const files = month.getFiles();
        while (files.hasNext()) {
          scanned++;
          const f = files.next();
          if (f.getLastUpdated().getTime() < cutoff) {
            try { f.setTrashed(true); trashed++; } catch (_e) { /* skip */ }
          }
        }
      }
    } catch (e) {
      Log && Log.warn && Log.warn('import.sweepImportExports.failed', { error: String(e) });
    }
    return { trashed: trashed, scanned: scanned };
  }

  /**
   * Create a temp Spreadsheet used as the intermediate rendering surface
   * for PDF/XLSX exports. Lives under the `reports/_tmp` folder and is
   * expected to be trashed by the caller after export.
   *
   * @param {string} baseName human-readable base name; will be suffixed with
   *   a timestamp so parallel exports don't collide.
   * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
   */
  function createTempReportSpreadsheet(baseName) {
    const stamp = Utilities.formatDate(new Date(), Config.DEFAULT_TIMEZONE || 'UTC', 'yyyyMMdd-HHmmss');
    const clean = String(baseName || 'report').replace(/[\\/:*?"<>|]+/g, '-');
    const name = (Config.REPORT && Config.REPORT.NAME_PREFIX ? Config.REPORT.NAME_PREFIX + ' ' : '') +
      clean + ' ' + stamp;
    const ss = SpreadsheetApp.create(name);
    // Move the freshly created file (Drive default: My Drive root) into the
    // reports/_tmp folder. Apps Script's DriveApp.getFileById + moveTo
    // (V8) rely on Advanced Drive being off; use `parents` swap instead.
    try {
      const file = DriveApp.getFileById(ss.getId());
      const temp = ensureReportsFolder().temp;
      file.moveTo(temp);
    } catch (e) {
      Log && Log.warn && Log.warn('report.createTempReportSpreadsheet.moveFailed', { error: String(e) });
    }
    return ss;
  }

  /**
   * Save a `Blob` produced by `ReportRenderer` into the correct
   * `reports/<YYYY>-<MM>/` folder and return a browser-viewable Drive URL.
   *
   * @param {GoogleAppsScript.Base.Blob} blob
   * @param {string} filename final filename incl. extension
   * @returns {{fileId:string,url:string,filename:string,mimeType:string,size:number}}
   */
  function saveReportBlob(blob, filename) {
    if (!blob) throw new Error('saveReportBlob: blob is required.');
    const folder = ensureReportsMonthFolder(new Date());
    const named = blob.setName(filename || blob.getName() || 'report');
    const file = folder.createFile(named);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (_e) { /* domain may forbid public link — private file is fine */ }
    return {
      fileId: file.getId(),
      url: file.getUrl(),
      filename: file.getName(),
      mimeType: file.getMimeType(),
      size: file.getSize(),
    };
  }

  /**
   * Sweep the temp folder and delete any Sheet older than TTL. Called from
   * the nightly BackupService trigger.
   * @returns {{trashed:number,scanned:number}}
   */
  function sweepReportTemp() {
    const ttlMinutes = (Config.REPORT && Config.REPORT.TEMP_SHEET_TTL_MINUTES) || 60;
    const cutoff = Date.now() - (ttlMinutes * 60 * 1000);
    let trashed = 0;
    let scanned = 0;
    try {
      const temp = ensureReportsFolder().temp;
      const files = temp.getFiles();
      while (files.hasNext()) {
        const f = files.next();
        scanned++;
        try {
          if (f.getLastUpdated().getTime() < cutoff) {
            f.setTrashed(true);
            trashed++;
          }
        } catch (_e) { /* keep scanning */ }
      }
    } catch (e) {
      Log && Log.warn && Log.warn('report.sweepReportTemp.failed', { error: String(e) });
    }
    return { trashed: trashed, scanned: scanned };
  }

  /**
   * Sweep exported report files older than `Config.REPORT.RETENTION_DAYS`.
   * Set the retention to 0 to disable. Files live at
   *   `<root>/reports/<YYYY>-<MM>/`
   * and this walks every YYYY-MM subfolder to reap old exports.
   *
   * @returns {{trashed:number,scanned:number}}
   */
  function sweepReportExports() {
    const retention = (Config.REPORT && Config.REPORT.RETENTION_DAYS) || 0;
    if (retention <= 0) return { trashed: 0, scanned: 0 };
    const cutoff = Date.now() - (retention * 24 * 60 * 60 * 1000);
    let trashed = 0;
    let scanned = 0;
    try {
      const reports = ensureReportsFolder().reports;
      const subs = reports.getFolders();
      while (subs.hasNext()) {
        const sub = subs.next();
        if (sub.getName() === (Config.REPORT.TEMP_SUBFOLDER || '_tmp')) continue;
        const files = sub.getFiles();
        while (files.hasNext()) {
          const f = files.next();
          scanned++;
          try {
            if (f.getLastUpdated().getTime() < cutoff) {
              f.setTrashed(true);
              trashed++;
            }
          } catch (_e) { /* keep scanning */ }
        }
      }
    } catch (e) {
      Log && Log.warn && Log.warn('report.sweepReportExports.failed', { error: String(e) });
    }
    return { trashed: trashed, scanned: scanned };
  }

  /**
   * Upload a receipt file from a base64-encoded payload. Meant to be
   * called from an RPC handler; the browser encodes File objects with
   * FileReader before shipping them over `google.script.run`.
   *
   * @param {GoogleAppsScript.Drive.Folder} folder
   * @param {{filename:string,mimeType:string,dataBase64:string}} spec
   * @returns {{fileId:string,url:string,filename:string,mimeType:string,size:number}}
   */
  function uploadBase64(folder, spec) {
    if (!folder) throw new Error('Drive folder is required for uploadBase64.');
    if (!spec || !spec.dataBase64) throw new Error('Base64 payload is required.');
    const bytes = Utilities.base64Decode(spec.dataBase64);
    const blob = Utilities.newBlob(bytes, spec.mimeType || 'application/octet-stream', spec.filename || 'file');
    const file = folder.createFile(blob);
    // Make the file viewable by anyone with the link — matches how the
    // existing project attachments behave. Adjust if you tighten policy later.
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (_e) { /* domain policy might forbid; ignore */ }
    return {
      fileId: file.getId(),
      url: file.getUrl(),
      filename: file.getName(),
      mimeType: file.getMimeType(),
      size: file.getSize(),
    };
  }

  function trashFile(fileId) {
    const f = getFile(fileId);
    if (!f) return false;
    try { f.setTrashed(true); } catch (_e) { return false; }
    return true;
  }

  function getFile(fileId) {
    try {
      return DriveApp.getFileById(fileId);
    } catch (_e) {
      return null;
    }
  }

  function fileExists(fileId) {
    return getFile(fileId) !== null;
  }

  function fileUrl(fileId) {
    const f = getFile(fileId);
    return f ? f.getUrl() : null;
  }

  /**
   * List files visible to CLIENT users under a project's Drive folder.
   *
   * Phase 3c-α — Client Portal MVP. Walks a curated subset of the
   * project's subfolder tree (default: `contracts`, `photos`, `reports`
   * per `Config.PORTAL.VISIBLE_SUBFOLDERS`) and returns a flat file list
   * enriched with a display subfolder tag.
   *
   * Deliberately does NOT descend into the `receipts` subfolder (which
   * contains per-expense subfolders keyed by internal expense numbers)
   * — that would leak internal accounting IDs to clients. It also does
   * NOT recurse deeper than one level: only files directly under the
   * whitelisted subfolders are returned. This keeps the list bounded
   * and predictable regardless of how project managers organise
   * per-milestone material inside.
   *
   * Best-effort — any thrown SDK error on a single subfolder or file is
   * logged and skipped so a partial permission failure never blows up
   * the entire portal Documents page.
   *
   * @param {string} projectDriveFolderId Project folder id
   *   (from Projects.driveFolderId). Passing an empty or invalid id
   *   returns an empty array.
   * @param {{ subfolders?: string[] }=} opts
   * @returns {Array<{
   *   fileId:string, filename:string, mimeType:string, size:number,
   *   updatedAt:string, url:string, subfolder:string
   * }>}
   */
  function listProjectClientFolders(projectDriveFolderId, opts) {
    if (!projectDriveFolderId) return [];
    const allowedSubfolders = (opts && opts.subfolders)
      || (Config.PORTAL && Config.PORTAL.VISIBLE_SUBFOLDERS)
      || ['contracts', 'photos', 'reports'];

    let projectFolder;
    try {
      projectFolder = DriveApp.getFolderById(projectDriveFolderId);
    } catch (e) {
      Log && Log.warn && Log.warn('portal.listProjectFiles.no_project_folder', {
        driveFolderId: projectDriveFolderId,
        err: String(e && e.message),
      });
      return [];
    }

    const out = [];
    allowedSubfolders.forEach(function (name) {
      let subIter;
      try {
        subIter = projectFolder.getFoldersByName(name);
      } catch (_) {
        return;
      }
      if (!subIter.hasNext()) return;
      const sub = subIter.next();
      let files;
      try {
        files = sub.getFiles();
      } catch (_) {
        return;
      }
      while (files.hasNext()) {
        try {
          const f = files.next();
          out.push({
            fileId: f.getId(),
            filename: f.getName(),
            mimeType: f.getMimeType(),
            size: f.getSize(),
            updatedAt: f.getLastUpdated().toISOString(),
            url: f.getUrl(),
            subfolder: name,
          });
        } catch (_) {
          // Skip files we cannot read — corrupted metadata / permission
          // downgrade. The list is best-effort by design.
        }
      }
    });
    // Newest first so the client sees fresh docs at the top of the page.
    out.sort(function (a, b) {
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
    return out;
  }

  return {
    ensureRootChildren: ensureRootChildren,
    createProjectFolder: createProjectFolder,
    createClientFolder: createClientFolder,
    createEmployeeFolder: createEmployeeFolder,
    ensureExpenseFolder: ensureExpenseFolder,
    ensureCashAdvanceFolder: ensureCashAdvanceFolder,
    ensureIssueFolder: ensureIssueFolder,
    ensurePettyCashEntryFolder: ensurePettyCashEntryFolder,
    ensureReportsFolder: ensureReportsFolder,
    ensureReportsMonthFolder: ensureReportsMonthFolder,
    createTempReportSpreadsheet: createTempReportSpreadsheet,
    saveReportBlob: saveReportBlob,
    sweepReportTemp: sweepReportTemp,
    sweepReportExports: sweepReportExports,
    ensureImportsFolder: ensureImportsFolder,
    ensureImportsMonthFolder: ensureImportsMonthFolder,
    saveTextFile: saveTextFile,
    sweepImportExports: sweepImportExports,
    uploadBase64: uploadBase64,
    trashFile: trashFile,
    getFile: getFile,
    fileExists: fileExists,
    fileUrl: fileUrl,
    listProjectClientFolders: listProjectClientFolders,
  };
})();
