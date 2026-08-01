/**
 * ImportJobRepository — one row per bulk-import invocation (Phase 2h).
 *
 * Rows are written twice per real run: first at Running, then at Completed /
 * CompletedWithErrors / Failed. Dry-runs write a single row with status
 * DryRun. Rows are never touched by end users — the Import page reads
 * this table via ImportService.listJobs and displays it as a history
 * strip beneath the resource picker.
 *
 * The `params` column stores JSON-stringified extra parameters (target
 * `(projectNumber, fiscalYear)` for budget imports, target `fundNumber`
 * for petty cash imports, etc.). Keeping it as text means the shape
 * can evolve without a schema migration.
 *
 * Caches keyed by userId let the "My imports" tab render in one Sheets
 * round-trip. There is no per-resource cache — resource-scoped filtering
 * happens in memory once the userId list is loaded.
 */

const ImportJobRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.IMPORT_JOBS,
    idPrefix: ID_PREFIX.IMPORT_JOB,
    columns: [
      'id',
      'userId',
      'resource',
      'filename',
      'params',
      'totalRows',
      'okRows',
      'errorRows',
      'skippedRows',
      'status',
      'errorFileId',
      'errorFileUrl',
      'errorMessage',
      'startedAt',
      'completedAt',
      'elapsedMs',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'imp:byId:' + id; };
  const CACHE_KEY_BY_USER = function (uid) { return 'imp:byU:' + uid; };
  const CACHE_KEY_ALL = 'imp:all';

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByUser(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_USER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.userId === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /** For admins: every non-deleted job. Cheap because the sheet is bounded. */
  function findAllVisible() {
    const cached = CacheHelper.get(CACHE_KEY_ALL);
    if (cached) return cached;
    const rows = base.findAll();
    CacheHelper.put(CACHE_KEY_ALL, rows, Config.CACHE_TTL.LIST);
    return rows;
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        totalRows: Number(data.totalRows) || 0,
        okRows: Number(data.okRows) || 0,
        errorRows: Number(data.errorRows) || 0,
        skippedRows: Number(data.skippedRows) || 0,
        elapsedMs: Number(data.elapsedMs) || 0,
        params: data.params || '',
        errorFileId: data.errorFileId || '',
        errorFileUrl: data.errorFileUrl || '',
        errorMessage: data.errorMessage || '',
        completedAt: data.completedAt || '',
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    ['totalRows', 'okRows', 'errorRows', 'skippedRows', 'elapsedMs'].forEach(function (k) {
      if (clean[k] !== undefined) clean[k] = Number(clean[k]) || 0;
    });
    const result = base.update(id, clean, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return result;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate(rec);
    return rec;
  }

  function invalidate(record) {
    if (!record) return;
    CacheHelper.remove(CACHE_KEY_BY_ID(record.id));
    if (record.userId) CacheHelper.remove(CACHE_KEY_BY_USER(record.userId));
    CacheHelper.remove(CACHE_KEY_ALL);
  }

  return {
    findAll: findAll,
    findById: findById,
    findByUser: findByUser,
    findAllVisible: findAllVisible,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
