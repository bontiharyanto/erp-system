/**
 * Role repository — the seven predefined roles are seeded at install and
 * treated as immutable during Phase 1. New roles can be added later; system
 * roles (`isSystem = true`) cannot be deleted.
 */

const RoleRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.ROLES,
    idPrefix: ID_PREFIX.ROLE,
    columns: ['id', 'code', 'name', 'description', 'isSystem'],
  });

  const CACHE_KEY_ALL = 'role:all';
  const CACHE_KEY_BY_CODE = function (code) {
    return 'role:byCode:' + String(code || '').toUpperCase();
  };
  const CACHE_KEY_BY_ID = function (id) {
    return 'role:byId:' + id;
  };

  function findAll() {
    return CacheHelper.memoize(CACHE_KEY_ALL, Config.CACHE_TTL.LOOKUP, function () {
      return base.findAll();
    });
  }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = findAll().find(function (r) {
      return r.id === id;
    }) || null;
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByCode(code) {
    if (!code) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_CODE(code));
    if (cached) return cached;
    const normalized = String(code).toUpperCase();
    const rec = findAll().find(function (r) {
      return String(r.code || '').toUpperCase() === normalized;
    }) || null;
    if (rec) CacheHelper.put(CACHE_KEY_BY_CODE(code), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function invalidateAll() {
    CacheHelper.remove(CACHE_KEY_ALL);
    // Best-effort per-key eviction — safe to be conservative here.
    Object.keys(ROLE_CODES).forEach(function (k) {
      CacheHelper.remove(CACHE_KEY_BY_CODE(ROLE_CODES[k]));
    });
  }

  return {
    findAll: findAll,
    findById: findById,
    findByCode: findByCode,
    invalidateAll: invalidateAll,
  };
})();
