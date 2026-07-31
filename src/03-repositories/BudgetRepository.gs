/**
 * BudgetRepository — the Budget header row (one per project × fiscal year).
 *
 * The line-item grid lives in BudgetDetailRepository; a service-layer
 * upsert composes both. Uniqueness of (projectId, fiscalYear) is enforced
 * here so we fail fast on duplicate creates.
 *
 * `totalPlanned` and `totalRealized` are DERIVED cache columns — they are
 * always recomputed from the detail rows and never edited directly. Store
 * them so the list view doesn't have to fan out to details for every row.
 */

const BudgetRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.BUDGETS,
    idPrefix: ID_PREFIX.BUDGET,
    columns: [
      'id', 'projectId', 'fiscalYear',
      'totalPlanned', 'totalRealized',
      'status', 'approvalChain', 'approvedBy', 'approvedAt', 'notes',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'budget:byId:' + id; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'budget:byProject:' + pid; };
  const CACHE_KEY_BY_YEAR = function (y) { return 'budget:byYear:' + y; };
  const CACHE_KEY_BY_PROJECT_YEAR = function (pid, y) {
    return 'budget:byPY:' + pid + ':' + y;
  };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = CACHE_KEY_BY_PROJECT(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (b) { return b.projectId === projectId; })
      .sort(function (a, b) { return Number(b.fiscalYear) - Number(a.fiscalYear); });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByFiscalYear(fiscalYear) {
    if (!fiscalYear) return [];
    const key = CACHE_KEY_BY_YEAR(fiscalYear);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const yr = Number(fiscalYear);
    const rows = base.findBy(function (b) { return Number(b.fiscalYear) === yr; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByProjectAndYear(projectId, fiscalYear) {
    if (!projectId || !fiscalYear) return null;
    const key = CACHE_KEY_BY_PROJECT_YEAR(projectId, fiscalYear);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const yr = Number(fiscalYear);
    const rec = base.findOneBy(function (b) {
      return b.projectId === projectId && Number(b.fiscalYear) === yr;
    });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    if (findByProjectAndYear(data.projectId, data.fiscalYear)) {
      throw ConflictError(
        'A budget already exists for this project and fiscal year.',
        { projectId: data.projectId, fiscalYear: data.fiscalYear }
      );
    }
    const record = base.insert(
      Object.assign({}, data, {
        fiscalYear: Number(data.fiscalYear),
        totalPlanned: Number(data.totalPlanned) || 0,
        totalRealized: Number(data.totalRealized) || 0,
        status: data.status || BUDGET_STATUS.DRAFT,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.fiscalYear !== undefined) clean.fiscalYear = Number(clean.fiscalYear);
    if (clean.totalPlanned !== undefined) clean.totalPlanned = Number(clean.totalPlanned) || 0;
    if (clean.totalRealized !== undefined) clean.totalRealized = Number(clean.totalRealized) || 0;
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
    if (record.projectId) CacheHelper.remove(CACHE_KEY_BY_PROJECT(record.projectId));
    if (record.fiscalYear) CacheHelper.remove(CACHE_KEY_BY_YEAR(record.fiscalYear));
    if (record.projectId && record.fiscalYear) {
      CacheHelper.remove(CACHE_KEY_BY_PROJECT_YEAR(record.projectId, record.fiscalYear));
    }
  }

  return {
    findAll: findAll,
    findById: findById,
    findByProject: findByProject,
    findByFiscalYear: findByFiscalYear,
    findByProjectAndYear: findByProjectAndYear,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
