/**
 * CalendarSyncMapRepository — link between ERP records and Google Calendar
 * events they map to (Phase 2i).
 *
 * One row per (resourceType, resourceId). Written on every successful push,
 * updated on every subsequent push, kept as a `Skipped` marker when the
 * per-project sync opt-out is toggled off. Rows are NEVER touched by end
 * users — CalendarService.gs is the sole author.
 *
 * The two most common access patterns are:
 *
 *   • Lookup by (resourceType, resourceId) — before pushing, we check
 *     whether an event already exists so the second write becomes a patch
 *     instead of a duplicate insert.
 *
 *   • Scan by projectId — when a project is soft-deleted we need every
 *     milestone map row that hangs off it, so those events can be dropped
 *     from the calendar too.
 *
 * `findPending()` returns rows the nightly sweep should retry (Pending
 * plus Failed). The sweep processes them in `Config.CALENDAR.SWEEP_BATCH_SIZE`
 * chunks to stay inside the trigger execution budget.
 */

const CalendarSyncMapRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.CALENDAR_SYNC_MAP,
    idPrefix: ID_PREFIX.CALENDAR_SYNC,
    columns: [
      'id',
      'resourceType',
      'resourceId',
      'projectId',
      'calendarId',
      'eventId',
      'eventUrl',
      'title',
      'startDate',
      'endDate',
      'lastEtag',
      'lastSyncedAt',
      'status',
      'errorMessage',
      'retryCount',
    ],
  });

  const KEY_BY_ID = function (id) { return 'csm:byId:' + id; };
  const KEY_BY_RES = function (type, resId) { return 'csm:byRes:' + type + ':' + resId; };
  const KEY_BY_PRJ = function (pid) { return 'csm:byPrj:' + pid; };
  const KEY_ALL = 'csm:all';

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByResource(resourceType, resourceId) {
    if (!resourceType || !resourceId) return null;
    const key = KEY_BY_RES(resourceType, resourceId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rec = base.findOneBy(function (r) {
      return r.resourceType === resourceType && r.resourceId === resourceId;
    });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = KEY_BY_PRJ(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.projectId === projectId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /** Rows the nightly sweep should retry: Pending or Failed, not soft-deleted. */
  function findPending(limit) {
    const all = _findAllRaw();
    const filtered = all.filter(function (r) {
      return r.status === CALENDAR_SYNC_STATUS.PENDING
        || r.status === CALENDAR_SYNC_STATUS.FAILED;
    });
    filtered.sort(function (a, b) {
      const ra = Number(a.retryCount) || 0;
      const rb = Number(b.retryCount) || 0;
      if (ra !== rb) return ra - rb; // least-retried first
      return String(a.lastSyncedAt || a.createdAt || '').localeCompare(
        String(b.lastSyncedAt || b.createdAt || '')
      );
    });
    if (limit && filtered.length > limit) return filtered.slice(0, limit);
    return filtered;
  }

  function _findAllRaw() {
    const cached = CacheHelper.get(KEY_ALL);
    if (cached) return cached;
    const rows = base.findAll();
    CacheHelper.put(KEY_ALL, rows, Config.CACHE_TTL.LIST);
    return rows;
  }

  /** Caller must be inside LockHelper.withLock. */
  function insert(data, ctx) {
    const rec = base.insert(
      Object.assign({}, data, {
        title: data.title || '',
        startDate: data.startDate || '',
        endDate: data.endDate || '',
        lastEtag: data.lastEtag || '',
        lastSyncedAt: data.lastSyncedAt || '',
        errorMessage: data.errorMessage || '',
        retryCount: Number(data.retryCount) || 0,
      }),
      ctx
    );
    invalidate(rec);
    return rec;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.retryCount !== undefined) clean.retryCount = Number(clean.retryCount) || 0;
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
    CacheHelper.remove(KEY_BY_ID(record.id));
    if (record.resourceType && record.resourceId) {
      CacheHelper.remove(KEY_BY_RES(record.resourceType, record.resourceId));
    }
    if (record.projectId) CacheHelper.remove(KEY_BY_PRJ(record.projectId));
    CacheHelper.remove(KEY_ALL);
  }

  function invalidateAll() {
    CacheHelper.remove(KEY_ALL);
  }

  return {
    findAll: findAll,
    findById: findById,
    findByResource: findByResource,
    findByProject: findByProject,
    findPending: findPending,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
    invalidateAll: invalidateAll,
  };
})();
