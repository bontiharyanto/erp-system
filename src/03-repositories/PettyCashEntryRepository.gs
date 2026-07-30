/**
 * PettyCashEntryRepository — individual debits/credits against a fund (Phase 2d).
 *
 *   Draft ─ submit ─▶ Submitted ─ approve ─▶ Approved ─ post ─▶ Posted (ledger moves)
 *                                └─ reject ─▶ Rejected (revise → back to Draft)
 *
 * Three entry types:
 *   • Spend           — custodian pays out cash; `amount` decrements fund balance on Post
 *   • Replenishment   — Finance tops up the fund; increments balance on Post
 *   • Adjustment      — reconciliation-driven correction; sign carried in `amountSigned`
 *
 * Only `Posted` entries mutate the ledger. Cross-references:
 *   • `budgetId` / `budgetDetailId` / `maCode` — set only when spend is
 *     project-related; drives MA-realization on Post like Expense/CA.
 *   • `sourceExpenseId` — populated when a Replenishment auto-drafts a
 *     reimbursement Expense for Finance to reclaim from the general
 *     budget; kept nullable so free-standing replenishments still work.
 */

const PettyCashEntryRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.PETTY_CASH_ENTRIES,
    idPrefix: ID_PREFIX.PETTY_CASH_ENTRY,
    columns: [
      'id', 'entryNumber',
      'fundId',
      'type', 'status',
      'amount', 'amountSigned', 'currency',
      'entryDate',
      'description',
      'categoryId',
      'projectId', 'budgetId', 'budgetDetailId', 'maCode',
      'vendor',
      'submittedBy', 'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'postedBy', 'postedAt',
      'balanceAfter',
      'sourceExpenseId',
      'reconciliationId',
      'notes',
    ],
  });

  const CK_ID = function (id) { return 'pce:byId:' + id; };
  const CK_NUM = function (n) { return 'pce:byNumber:' + n; };
  const CK_FUND = function (fid) { return 'pce:byFund:' + fid; };
  const CK_SUBMITTER = function (uid) { return 'pce:bySub:' + uid; };
  const CK_BDL = function (bdlId) { return 'pce:byBDL:' + bdlId; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CK_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CK_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByNumber(number) {
    if (!number) return null;
    const key = CK_NUM(number);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rec = base.findOneBy(function (e) { return e.entryNumber === number; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByFund(fundId) {
    if (!fundId) return [];
    const key = CK_FUND(fundId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.fundId === fundId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findBySubmitter(userId) {
    if (!userId) return [];
    const key = CK_SUBMITTER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.submittedBy === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByBudgetDetail(budgetDetailId) {
    if (!budgetDetailId) return [];
    const key = CK_BDL(budgetDetailId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.budgetDetailId === budgetDetailId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByBudgetDetailIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (e) { return !!set[e.budgetDetailId]; });
  }

  /** Entries waiting on Finance action across all funds. */
  function findPendingApproval() {
    return base.findBy(function (e) {
      return e.status === PETTY_CASH_ENTRY_STATUS.SUBMITTED;
    });
  }

  /** Approved but not yet Posted — Finance's post-approval to-do list. */
  function findPendingPost() {
    return base.findBy(function (e) {
      return e.status === PETTY_CASH_ENTRY_STATUS.APPROVED;
    });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const amt = Number(data.amount) || 0;
    const sign = data.amountSigned != null
      ? Number(data.amountSigned) || 0
      : _signedFromType(data.type, amt);
    const record = base.insert(
      Object.assign({}, data, {
        amount: amt,
        amountSigned: sign,
        currency: data.currency || Config.DEFAULT_CURRENCY || 'IDR',
        status: data.status || PETTY_CASH_ENTRY_STATUS.DRAFT,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    ['amount', 'amountSigned', 'balanceAfter'].forEach(function (k) {
      if (clean[k] !== undefined) clean[k] = Number(clean[k]) || 0;
    });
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
    CacheHelper.remove(CK_ID(record.id));
    if (record.entryNumber) CacheHelper.remove(CK_NUM(record.entryNumber));
    if (record.fundId) CacheHelper.remove(CK_FUND(record.fundId));
    if (record.submittedBy) CacheHelper.remove(CK_SUBMITTER(record.submittedBy));
    if (record.budgetDetailId) CacheHelper.remove(CK_BDL(record.budgetDetailId));
  }

  function _signedFromType(type, amount) {
    if (type === PETTY_CASH_ENTRY_TYPE.SPEND) return -Math.abs(amount);
    if (type === PETTY_CASH_ENTRY_TYPE.REPLENISHMENT) return Math.abs(amount);
    return 0; // Adjustment: caller must set amountSigned explicitly
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByFund: findByFund,
    findBySubmitter: findBySubmitter,
    findByBudgetDetail: findByBudgetDetail,
    findByBudgetDetailIds: findByBudgetDetailIds,
    findPendingApproval: findPendingApproval,
    findPendingPost: findPendingPost,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
