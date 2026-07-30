/**
 * BudgetRequestRepository — one row per mid-cycle budget-revision request
 * (Phase 2e).
 *
 * Budget requests are formal asks to mutate an already-Approved Budget:
 *
 *   Increase → add to a single MA (`budgetDetailId`).
 *   Decrease → subtract from a single MA (must respect
 *              `realized + outstanding` + Config.BUDGET_REQUEST.MAX_DECREASE_HEADROOM).
 *   Transfer → move `amount` from `budgetDetailId` (source) into
 *              `targetBudgetDetailId` (target) within the same Budget;
 *              net effect on `Budgets.totalPlanned` is zero.
 *
 * Denormalised columns (`categoryId`, `maCode`, `targetCategoryId`,
 * `targetMaCode`) mirror the pattern used by Expense/CashAdvance so the
 * MA-realization pipeline can consume both without joins on every read.
 *
 * `requestNumber` follows BRQ-{year}-{seq}. Uniqueness enforced by
 * IdGenerator.nextSequential + insert lookup.
 *
 * `approvalChain` is a JSON blob populated by ApprovalService.
 *
 * `appliedBudgetDetailBefore` / `appliedBudgetDetailAfter` (and their
 * `target*` counterparts) capture the planned amounts on either side of
 * the Apply so the audit trail carries the exact delta, not just "an
 * increase of 500k". Blank until the request lands in Applied.
 */

const BudgetRequestRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.BUDGET_REQUESTS,
    idPrefix: ID_PREFIX.BUDGET_REQUEST,
    columns: [
      'id', 'requestNumber',
      'projectId', 'budgetId',
      'budgetDetailId', 'categoryId', 'maCode',
      'targetBudgetDetailId', 'targetCategoryId', 'targetMaCode',
      'type', 'amount', 'currency',
      'justification',
      'status', 'approvalChain',
      'requesterId',
      'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'appliedAt', 'appliedBy',
      'appliedBudgetDetailBefore', 'appliedBudgetDetailAfter',
      'appliedTargetDetailBefore', 'appliedTargetDetailAfter',
      'lastNudgeAt',
      'notes',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'brq:byId:' + id; };
  const CACHE_KEY_BY_NUMBER = function (n) { return 'brq:byNumber:' + n; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'brq:byProject:' + pid; };
  const CACHE_KEY_BY_BUDGET = function (bid) { return 'brq:byBudget:' + bid; };
  const CACHE_KEY_BY_BUDGET_DETAIL = function (bdlId) { return 'brq:byBDL:' + bdlId; };
  const CACHE_KEY_BY_REQUESTER = function (uid) { return 'brq:byReq:' + uid; };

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
    const rec = base.findOneBy(function (r) { return r.requestNumber === number; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = CACHE_KEY_BY_PROJECT(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.projectId === projectId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByBudget(budgetId) {
    if (!budgetId) return [];
    const key = CACHE_KEY_BY_BUDGET(budgetId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.budgetId === budgetId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByBudgetDetail(budgetDetailId) {
    if (!budgetDetailId) return [];
    const key = CACHE_KEY_BY_BUDGET_DETAIL(budgetDetailId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) {
      return r.budgetDetailId === budgetDetailId
        || r.targetBudgetDetailId === budgetDetailId;
    });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByRequester(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_REQUESTER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.requesterId === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /**
   * All requests still in the approval chain. Used by Finance/PM
   * dashboards ("awaiting my approval") and the ReminderService
   * stale-sweep.
   */
  function findPending() {
    return base.findBy(function (r) {
      return r.status === BUDGET_REQUEST_STATUS.PENDING_PM
        || r.status === BUDGET_REQUEST_STATUS.PENDING_FINANCE
        || r.status === BUDGET_REQUEST_STATUS.PENDING_DIRECTOR;
    });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        amount: Number(data.amount) || 0,
        currency: data.currency || Config.DEFAULT_CURRENCY || 'IDR',
        status: data.status || BUDGET_REQUEST_STATUS.DRAFT,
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
    if (clean.appliedBudgetDetailBefore !== undefined) {
      clean.appliedBudgetDetailBefore = Number(clean.appliedBudgetDetailBefore) || 0;
    }
    if (clean.appliedBudgetDetailAfter !== undefined) {
      clean.appliedBudgetDetailAfter = Number(clean.appliedBudgetDetailAfter) || 0;
    }
    if (clean.appliedTargetDetailBefore !== undefined) {
      clean.appliedTargetDetailBefore = Number(clean.appliedTargetDetailBefore) || 0;
    }
    if (clean.appliedTargetDetailAfter !== undefined) {
      clean.appliedTargetDetailAfter = Number(clean.appliedTargetDetailAfter) || 0;
    }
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
    if (record.requestNumber) CacheHelper.remove(CACHE_KEY_BY_NUMBER(record.requestNumber));
    if (record.projectId) CacheHelper.remove(CACHE_KEY_BY_PROJECT(record.projectId));
    if (record.budgetId) CacheHelper.remove(CACHE_KEY_BY_BUDGET(record.budgetId));
    if (record.budgetDetailId) CacheHelper.remove(CACHE_KEY_BY_BUDGET_DETAIL(record.budgetDetailId));
    if (record.targetBudgetDetailId) CacheHelper.remove(CACHE_KEY_BY_BUDGET_DETAIL(record.targetBudgetDetailId));
    if (record.requesterId) CacheHelper.remove(CACHE_KEY_BY_REQUESTER(record.requesterId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByProject: findByProject,
    findByBudget: findByBudget,
    findByBudgetDetail: findByBudgetDetail,
    findByRequester: findByRequester,
    findPending: findPending,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
