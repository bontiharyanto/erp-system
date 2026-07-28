/**
 * Permission repository — the seeded RBAC matrix. Reads are cache-heavy
 * because PermissionService.can() is on the hot path of nearly every API
 * call, so we memoize the entire permission list keyed by roleId.
 */

const PermissionRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.PERMISSIONS,
    idPrefix: ID_PREFIX.PERM,
    columns: ['id', 'roleId', 'resource', 'action', 'scope'],
  });

  const CACHE_KEY_BY_ROLE = function (roleId) {
    return 'perm:byRole:' + roleId;
  };
  const CACHE_KEY_ALL = 'perm:all';

  function findAll() {
    return CacheHelper.memoize(CACHE_KEY_ALL, Config.CACHE_TTL.LOOKUP, function () {
      return base.findAll();
    });
  }

  function findByRoleId(roleId) {
    if (!roleId) return [];
    return CacheHelper.memoize(
      CACHE_KEY_BY_ROLE(roleId),
      Config.CACHE_TTL.LOOKUP,
      function () {
        return findAll().filter(function (p) {
          return p.roleId === roleId;
        });
      }
    );
  }

  function invalidateAll() {
    CacheHelper.remove(CACHE_KEY_ALL);
    // Also clear known role-scoped caches. We don't track every roleId here,
    // but since permission changes go through seed and are rare, letting
    // per-role caches expire naturally (TTL 1h) is acceptable.
  }

  return {
    findAll: findAll,
    findByRoleId: findByRoleId,
    invalidateAll: invalidateAll,
  };
})();
