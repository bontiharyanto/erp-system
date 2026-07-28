/**
 * Department repository. Departments are a small master table (5-30 rows)
 * so we cache the entire set. Referenced by Employees (departmentId) — the
 * service layer enforces the "no delete if any employee references it"
 * invariant via findByDepartmentId lookups.
 */

const DepartmentRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.DEPARTMENTS,
    idPrefix: ID_PREFIX.DEPARTMENT,
    columns: ['id', 'code', 'name', 'managerId'],
  });

  const CACHE_KEY_ALL = 'dept:all';
  const CACHE_KEY_BY_CODE = function (code) {
    return 'dept:byCode:' + String(code || '').toUpperCase();
  };
  const CACHE_KEY_BY_ID = function (id) {
    return 'dept:byId:' + id;
  };

  function findAll(opts) {
    if (opts && opts.includeDeleted) return base.findAll(opts);
    return CacheHelper.memoize(CACHE_KEY_ALL, Config.CACHE_TTL.LOOKUP, function () {
      return base.findAll();
    });
  }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = findAll().find(function (r) { return r.id === id; }) || null;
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

  function insert(data, ctx) {
    if (findByCode(data.code)) {
      throw ConflictError('A department with this code already exists.', { code: data.code });
    }
    const record = base.insert(
      Object.assign({}, data, { code: String(data.code).toUpperCase() }),
      ctx
    );
    invalidate();
    return record;
  }

  function update(id, patch, ctx) {
    // Only allow code change if the new code is unique.
    if (patch.code) {
      const existing = findByCode(patch.code);
      if (existing && existing.id !== id) {
        throw ConflictError('A department with this code already exists.', { code: patch.code });
      }
      patch = Object.assign({}, patch, { code: String(patch.code).toUpperCase() });
    }
    const result = base.update(id, patch, ctx);
    invalidate();
    return result;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate();
    return rec;
  }

  function invalidate() {
    CacheHelper.remove(CACHE_KEY_ALL);
    // Per-id / per-code caches age out via LOOKUP TTL naturally.
  }

  return {
    findAll: findAll,
    findById: findById,
    findByCode: findByCode,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
