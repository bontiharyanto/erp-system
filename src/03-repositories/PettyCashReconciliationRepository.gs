/**
 * PettyCashReconciliationRepository — periodic count-vs-ledger check
 * (Phase 2d).
 *
 * A reconciliation snapshots a fund's ledger balance at `periodEnd` and
 * compares it to the physically-counted cash the custodian has. A
 * non-zero delta becomes an `Adjustment` entry once Finance approves,
 * so the ledger self-heals.
 *
 *   Draft ─ submit ─▶ Submitted ─ approve ─▶ Approved (terminal)
 *
 * `variance` = physical − ledger. Positive = cash surplus (rare, usually
 * a receipt was posted but the cash wasn't handed over); negative = cash
 * short (missing cash — needs explanation).
 */

const PettyCashReconciliationRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.PETTY_CASH_RECONS,
    idPrefix: ID_PREFIX.PETTY_CASH_RECON,
    columns: [
      'id', 'reconciliationNumber',
      'fundId',
      'periodStart', 'periodEnd',
      'openingBalance', 'ledgerBalance', 'physicalBalance', 'variance',
      'varianceReason',
      'status',
      'submittedBy', 'submittedAt',
      'approvedBy', 'approvedAt',
      'adjustmentEntryId',
      'notes',
    ],
  });

  const CK_ID = function (id) { return 'pcr:byId:' + id; };
  const CK_NUM = function (n) { return 'pcr:byNumber:' + n; };
  const CK_FUND = function (fid) { return 'pcr:byFund:' + fid; };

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
    const rec = base.findOneBy(function (r) { return r.reconciliationNumber === number; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByFund(fundId) {
    if (!fundId) return [];
    const key = CK_FUND(fundId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.fundId === fundId; })
      .sort(function (a, b) {
        return String(b.periodEnd || '').localeCompare(String(a.periodEnd || ''));
      });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findLatestByFund(fundId) {
    const rows = findByFund(fundId);
    return rows.length ? rows[0] : null;
  }

  function findPendingApproval() {
    return base.findBy(function (r) {
      return r.status === PETTY_CASH_RECON_STATUS.SUBMITTED;
    });
  }

  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        openingBalance: Number(data.openingBalance) || 0,
        ledgerBalance: Number(data.ledgerBalance) || 0,
        physicalBalance: Number(data.physicalBalance) || 0,
        variance: Number(data.variance) || 0,
        status: data.status || PETTY_CASH_RECON_STATUS.DRAFT,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    ['openingBalance', 'ledgerBalance', 'physicalBalance', 'variance'].forEach(function (k) {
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
    if (record.reconciliationNumber) CacheHelper.remove(CK_NUM(record.reconciliationNumber));
    if (record.fundId) CacheHelper.remove(CK_FUND(record.fundId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByFund: findByFund,
    findLatestByFund: findLatestByFund,
    findPendingApproval: findPendingApproval,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
