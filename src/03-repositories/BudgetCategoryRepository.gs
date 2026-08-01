/**
 * BudgetCategoryRepository.
 *
 * Budget categories are a small master table (~10-30 rows) seeded during
 * OnInstall.seedBudgetCategories(). Each Budget row lays out planned +
 * realized amounts against these categories via BudgetDetail children.
 *
 * `isSystem` categories (SALARY, TOOLS, CLOUD, TRAVEL, MARKETING,
 * TRAINING, EQUIPMENT, CONTINGENCY, OTHER) may not be renamed or
 * deleted — the service layer enforces that; here we just carry the
 * flag through.
 */

const BudgetCategoryRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.BUDGET_CATEGORIES,
    idPrefix: ID_PREFIX.BUDGET_CATEGORY,
    columns: ['id', 'code', 'name', 'description', 'isSystem'],
  });

  const CACHE_KEY_ALL = 'budgetCategory:all';
  const CACHE_KEY_BY_ID = function (id) { return 'budgetCategory:byId:' + id; };
  const CACHE_KEY_BY_CODE = function (code) {
    return 'budgetCategory:byCode:' + String(code || '').toUpperCase();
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
      throw ConflictError('A budget category with this code already exists.', { code: data.code });
    }
    const record = base.insert(
      Object.assign({}, data, {
        code: String(data.code).toUpperCase(),
        isSystem: !!data.isSystem,
      }),
      ctx
    );
    invalidate();
    return record;
  }

  function update(id, patch, ctx) {
    if (patch.code) {
      const existing = findByCode(patch.code);
      if (existing && existing.id !== id) {
        throw ConflictError('A budget category with this code already exists.', { code: patch.code });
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
