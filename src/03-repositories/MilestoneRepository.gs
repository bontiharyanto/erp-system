/**
 * Milestone repository.
 *
 * Milestones are always fetched by projectId, so we expose findByProject as
 * the primary query. We also expose a light per-id cache for detail edits.
 * `order` is a display-only integer (1..N); `weight` is a 0-100 percentage
 * used by ProjectService.recomputeProgress to derive the project's overall
 * progress from milestone completion.
 */

const MilestoneRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.MILESTONES,
    idPrefix: ID_PREFIX.MILESTONE,
    columns: [
      'id', 'projectId', 'name', 'description', 'dueDate',
      'completedAt', 'status', 'weight', 'order',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'ms:byId:' + id; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'ms:byProject:' + pid; };

  function findAll(opts) {
    return base.findAll(opts);
  }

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
    const rows = base.findBy(function (m) { return m.projectId === projectId; })
      .sort(function (a, b) {
        const ao = Number(a.order) || 0;
        const bo = Number(b.order) || 0;
        if (ao !== bo) return ao - bo;
        return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
      });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        status: data.status || MILESTONE_STATUS.PENDING,
        weight: typeof data.weight === 'number' ? data.weight : Number(data.weight) || 0,
        order: typeof data.order === 'number' ? data.order : Number(data.order) || 0,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function insertMany(records, ctx) {
    const rows = base.insertMany(records, ctx);
    if (rows.length) invalidateProject(rows[0].projectId);
    return rows;
  }

  function update(id, patch, ctx) {
    const result = base.update(id, patch, ctx);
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
    invalidateProject(record.projectId);
  }

  function invalidateProject(projectId) {
    if (projectId) CacheHelper.remove(CACHE_KEY_BY_PROJECT(projectId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByProject: findByProject,
    insert: insert,
    insertMany: insertMany,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
    invalidateProject: invalidateProject,
  };
})();
