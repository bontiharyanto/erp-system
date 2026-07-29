/**
 * BudgetDetailRepository — line items of a Budget, one per BudgetCategory.
 *
 * Always queried as a group `findByBudget(budgetId)`, so we cache by
 * parent budgetId and by individual detail id (needed by ExpenseService
 * in Phase 1e-β to look up the line item an expense debits from).
 *
 * remainingAmount = plannedAmount - realizedAmount is stored so the
 * expense-drawdown path in Phase 1e-β can update it directly without
 * recomputing from every row on every write. Reads that need a fresh
 * remaining should still recompute defensively.
 */

const BudgetDetailRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.BUDGET_DETAILS,
    idPrefix: ID_PREFIX.BUDGET_DETAIL,
    columns: [
      'id', 'budgetId', 'categoryId',
      'plannedAmount', 'realizedAmount', 'remainingAmount', 'notes',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'budgetDetail:byId:' + id; };
  const CACHE_KEY_BY_BUDGET = function (bid) { return 'budgetDetail:byBudget:' + bid; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByBudget(budgetId) {
    if (!budgetId) return [];
    const key = CACHE_KEY_BY_BUDGET(budgetId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (d) { return d.budgetId === budgetId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(_normalize(data), ctx);
    invalidate(record);
    return record;
  }

  function insertMany(records, ctx) {
    if (!records.length) return [];
    const normalized = records.map(_normalize);
    const rows = base.insertMany(normalized, ctx);
    if (rows.length) invalidateBudget(rows[0].budgetId);
    return rows;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.plannedAmount !== undefined) clean.plannedAmount = Number(clean.plannedAmount) || 0;
    if (clean.realizedAmount !== undefined) clean.realizedAmount = Number(clean.realizedAmount) || 0;
    if (clean.remainingAmount !== undefined) clean.remainingAmount = Number(clean.remainingAmount) || 0;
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
    invalidateBudget(record.budgetId);
  }

  function invalidateBudget(budgetId) {
    if (budgetId) CacheHelper.remove(CACHE_KEY_BY_BUDGET(budgetId));
  }

  function _normalize(data) {
    const planned = Number(data.plannedAmount) || 0;
    const realized = Number(data.realizedAmount) || 0;
    return Object.assign({}, data, {
      plannedAmount: planned,
      realizedAmount: realized,
      remainingAmount: data.remainingAmount !== undefined
        ? (Number(data.remainingAmount) || 0)
        : (planned - realized),
    });
  }

  return {
    findAll: findAll,
    findById: findById,
    findByBudget: findByBudget,
    insert: insert,
    insertMany: insertMany,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
    invalidateBudget: invalidateBudget,
  };
})();
