/**
 * ExpenseRepository — one row per expense request.
 *
 * Expenses land on a specific BudgetDetail (MA code). Denormalized cache
 * columns (`budgetId`, `categoryId`, `maCode`) are copied at insert time
 * from the referenced BudgetDetail so list views don't have to join.
 *
 * `expenseNumber` follows EXP-{year}-{seq}. Uniqueness is enforced by
 * IdGenerator.nextSequential + a lookup inside `insert`.
 *
 * `approvalChain` is a JSON blob populated by Phase 1e-β2's chain engine;
 * in β1 it stays as an empty string.
 */

const ExpenseRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.EXPENSES,
    idPrefix: ID_PREFIX.EXPENSE,
    columns: [
      'id', 'expenseNumber',
      'projectId', 'budgetId', 'budgetDetailId', 'categoryId', 'maCode',
      'requesterId',
      'amount', 'currency', 'expenseDate',
      'description', 'vendor', 'paymentMethod',
      'status', 'approvalChain',
      'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'paidBy', 'paidAt', 'paymentReference',
      'notes',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'expense:byId:' + id; };
  const CACHE_KEY_BY_NUMBER = function (n) { return 'expense:byNumber:' + n; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'expense:byProject:' + pid; };
  const CACHE_KEY_BY_BUDGET_DETAIL = function (bdlId) { return 'expense:byBDL:' + bdlId; };
  const CACHE_KEY_BY_REQUESTER = function (uid) { return 'expense:byReq:' + uid; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByNumber(number) {
    if (!number) return null;
    const key = CACHE_KEY_BY_NUMBER(number);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rec = base.findOneBy(function (e) { return e.expenseNumber === number; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = CACHE_KEY_BY_PROJECT(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.projectId === projectId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByBudgetDetail(budgetDetailId) {
    if (!budgetDetailId) return [];
    const key = CACHE_KEY_BY_BUDGET_DETAIL(budgetDetailId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.budgetDetailId === budgetDetailId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByRequester(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_REQUESTER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.requesterId === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /**
   * Bulk fetch for a set of budget-detail (MA) IDs. Used by the budget
   * detail page to show every expense landing on a specific MA line.
   */
  function findByBudgetDetailIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (e) { return !!set[e.budgetDetailId]; });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        amount: Number(data.amount) || 0,
        currency: data.currency || Config.DEFAULT_CURRENCY || 'IDR',
        status: data.status || EXPENSE_STATUS.DRAFT,
        approvalChain: data.approvalChain || '',
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.amount !== undefined) clean.amount = Number(clean.amount) || 0;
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
    if (record.expenseNumber) CacheHelper.remove(CACHE_KEY_BY_NUMBER(record.expenseNumber));
    if (record.projectId) CacheHelper.remove(CACHE_KEY_BY_PROJECT(record.projectId));
    if (record.budgetDetailId) CacheHelper.remove(CACHE_KEY_BY_BUDGET_DETAIL(record.budgetDetailId));
    if (record.requesterId) CacheHelper.remove(CACHE_KEY_BY_REQUESTER(record.requesterId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByProject: findByProject,
    findByBudgetDetail: findByBudgetDetail,
    findByBudgetDetailIds: findByBudgetDetailIds,
    findByRequester: findByRequester,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
