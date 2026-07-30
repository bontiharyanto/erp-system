/**
 * PettyCashFundRepository — one row per petty-cash float (Phase 2d).
 *
 * A "fund" is a bounded pool of cash physically held by a custodian
 * (usually OM, a Site Supervisor, or a Finance clerk). Individual
 * `PettyCashEntries` debit or credit the fund via a Posted status;
 * `currentBalance` is the running total so a lookup avoids re-summing
 * every entry every render.
 *
 *   Active ─ suspend ─▶ Suspended ─ resume ─▶ Active
 *   Active ─ close ───▶ Closed  (terminal)
 *
 * Denormalised `departmentId` / `projectId` are optional — a fund can
 * be "the Jakarta head-office float" (department-only) or "the SITE-42
 * float" (project-linked). Project-linked funds enable budget realization
 * on Post; department-only funds treat spends as ops overhead.
 *
 * `replenishThreshold` is the low-water mark that trips the daily
 * `PETTY_CASH_REPLENISH_NEEDED` notification.
 */

const PettyCashFundRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.PETTY_CASH_FUNDS,
    idPrefix: ID_PREFIX.PETTY_CASH_FUND,
    columns: [
      'id', 'fundNumber',
      'name',
      'custodianUserId',
      'departmentId', 'projectId',
      'openingBalance', 'currentBalance',
      'replenishThreshold',
      'currency',
      'status',
      'openedAt', 'openedBy',
      'suspendedAt', 'suspendedBy', 'suspendReason',
      'closedAt', 'closedBy', 'closeReason',
      'lastReconciledAt',
      'notes',
    ],
  });

  const CK_ID = function (id) { return 'pcf:byId:' + id; };
  const CK_NUM = function (n) { return 'pcf:byNumber:' + n; };
  const CK_CUSTODIAN = function (uid) { return 'pcf:byCustodian:' + uid; };
  const CK_PROJECT = function (pid) { return 'pcf:byProject:' + pid; };
  const CK_ACTIVE = 'pcf:active';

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
    const rec = base.findOneBy(function (e) { return e.fundNumber === number; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByCustodian(userId) {
    if (!userId) return [];
    const key = CK_CUSTODIAN(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.custodianUserId === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = CK_PROJECT(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.projectId === projectId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findActive() {
    const cached = CacheHelper.get(CK_ACTIVE);
    if (cached) return cached;
    const rows = base.findBy(function (e) {
      return e.status === PETTY_CASH_FUND_STATUS.ACTIVE;
    });
    CacheHelper.put(CK_ACTIVE, rows, Config.CACHE_TTL.LIST);
    return rows;
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const opening = Number(data.openingBalance) || 0;
    const record = base.insert(
      Object.assign({}, data, {
        openingBalance: opening,
        currentBalance: data.currentBalance != null ? Number(data.currentBalance) : opening,
        replenishThreshold: Number(data.replenishThreshold) || 0,
        currency: data.currency || Config.DEFAULT_CURRENCY || 'IDR',
        status: data.status || PETTY_CASH_FUND_STATUS.ACTIVE,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    ['openingBalance', 'currentBalance', 'replenishThreshold'].forEach(function (k) {
      if (clean[k] !== undefined) clean[k] = Number(clean[k]) || 0;
    });
    const result = base.update(id, clean, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return result;
  }

  /**
   * Atomically shift `currentBalance` by `delta`. Positive credits (top-ups,
   * replenishments); negative debits (spends). Caller MUST already hold the
   * fund lock — this function itself doesn't acquire one because the outer
   * "post an entry" flow needs the lock anyway.
   * @returns {{oldRecord:object, newRecord:object, newBalance:number}}
   */
  function adjustBalance(id, delta, ctx) {
    const current = base.findById(id);
    if (!current) {
      throw new Error('PettyCashFund not found: ' + id);
    }
    const next = Number(current.currentBalance || 0) + Number(delta || 0);
    const result = base.update(id, { currentBalance: next }, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return { oldRecord: result.oldRecord, newRecord: result.newRecord, newBalance: next };
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate(rec);
    return rec;
  }

  function invalidate(record) {
    if (!record) return;
    CacheHelper.remove(CK_ID(record.id));
    if (record.fundNumber) CacheHelper.remove(CK_NUM(record.fundNumber));
    if (record.custodianUserId) CacheHelper.remove(CK_CUSTODIAN(record.custodianUserId));
    if (record.projectId) CacheHelper.remove(CK_PROJECT(record.projectId));
    CacheHelper.remove(CK_ACTIVE);
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByCustodian: findByCustodian,
    findByProject: findByProject,
    findActive: findActive,
    insert: insert,
    update: update,
    adjustBalance: adjustBalance,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
