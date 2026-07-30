/**
 * SavedFilterRepository — one row per user-authored saved filter (Phase 2g).
 *
 * Rows are pinned to a single (userId, resource) pair. `resource` is one
 * of the string keys in `FilterFieldRegistry.RESOURCES` (e.g. 'expense',
 * 'cashAdvance', 'project'). The compiled filter DSL is stored as a JSON
 * blob in the `filter` column; `SavedFilterValidator.validate()`
 * normalises the shape before insert/update.
 *
 * Sharing:
 *   - `shareScope = 'private'` — visible only to `userId`.
 *   - `shareScope = 'org'`     — visible to every user (currently only
 *     used by seeded `isSystem = true` starter filters).
 *
 * `SavedFilterService.list()` merges the caller's private filters with
 * the pool of `shareScope = 'org'` filters and dedupes by id, so
 * repositories do not need to model this at query time.
 *
 * Default filter invariant (per user, per resource): at most one row
 * with `isDefault = true`. `SavedFilterService.setDefault()` enforces
 * the invariant inside a lock by clearing prior defaults before setting
 * the new one.
 */

const SavedFilterRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.SAVED_FILTERS,
    idPrefix: ID_PREFIX.SAVED_FILTER,
    columns: [
      'id',
      'userId',
      'resource',
      'name',
      'description',
      'filter',
      'shareScope',
      'isDefault',
      'isSystem',
      'sortOrder',
      'lastUsedAt',
      'useCount',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'flt:byId:' + id; };
  const CACHE_KEY_BY_USER_RES = function (uid, res) { return 'flt:byUR:' + uid + ':' + res; };
  const CACHE_KEY_BY_USER = function (uid) { return 'flt:byU:' + uid; };
  const CACHE_KEY_SYSTEM = function (res) { return 'flt:sys:' + res; };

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

  function findByUserAndResource(userId, resource) {
    if (!userId || !resource) return [];
    const key = CACHE_KEY_BY_USER_RES(userId, resource);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) {
      return r.userId === userId && r.resource === resource;
    });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /**
   * All org-scope / system filters visible to every user for a given
   * resource. Populated by SavedFilterSeed on install; queried by
   * SavedFilterService.list() on every load.
   */
  function findSystemForResource(resource) {
    if (!resource) return [];
    const key = CACHE_KEY_SYSTEM(resource);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) {
      return r.resource === resource
        && (r.isSystem === true || r.shareScope === 'org');
    });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function countByUserAndResource(userId, resource) {
    return findByUserAndResource(userId, resource).length;
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        shareScope: data.shareScope || 'private',
        isDefault: data.isDefault === true,
        isSystem: data.isSystem === true,
        sortOrder: Number(data.sortOrder) || 0,
        useCount: Number(data.useCount) || 0,
        lastUsedAt: data.lastUsedAt || '',
        description: data.description || '',
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.sortOrder !== undefined) clean.sortOrder = Number(clean.sortOrder) || 0;
    if (clean.useCount !== undefined) clean.useCount = Number(clean.useCount) || 0;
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
    if (record.userId && record.resource) {
      CacheHelper.remove(CACHE_KEY_BY_USER_RES(record.userId, record.resource));
    }
    if (record.resource) CacheHelper.remove(CACHE_KEY_SYSTEM(record.resource));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByUser: findByUser,
    findByUserAndResource: findByUserAndResource,
    findSystemForResource: findSystemForResource,
    countByUserAndResource: countByUserAndResource,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
