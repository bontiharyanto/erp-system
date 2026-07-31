/**
 * CashAdvanceRepository — one row per cash-advance request (Phase 2b).
 *
 * Cash advances are money paid to an employee BEFORE they spend it — the
 * flip of Expenses which are paid AFTER a receipt is on hand. The lifecycle
 * layers a "settlement" step onto the same approval-chain infrastructure:
 *
 *   Draft → PendingPM → PendingFinance → PendingDirector → Approved
 *                                                              ↓
 *                                                          Disbursed
 *                                                              ↓  (employee submits receipts + actualAmount)
 *                                                       PendingSettlement
 *                                                              ↓  (Finance finalises)
 *                                                           Settled
 *
 * Denormalised columns (`budgetId`, `categoryId`, `maCode`) mirror
 * Expense's shape so the same MA-realization pipeline can consume both.
 *
 * `advanceNumber` follows CA-{year}-{seq}. Uniqueness enforced by
 * IdGenerator.nextSequential + insert lookup.
 *
 * `approvalChain` is a JSON blob populated by ApprovalService.
 * `linkedExpenseId` gets populated at settlement time IFF actualAmount
 *   exceeded the advance and a reimbursement Expense was auto-drafted.
 */

const CashAdvanceRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.CASH_ADVANCES,
    idPrefix: ID_PREFIX.CASH_ADVANCE,
    columns: [
      'id', 'advanceNumber',
      'projectId', 'budgetId', 'budgetDetailId', 'categoryId', 'maCode',
      'requesterId',
      'amount', 'currency',
      'purpose', 'expectedSettlementDate',
      'status', 'approvalChain',
      'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'disbursedBy', 'disbursedAt', 'paymentMethod', 'paymentReference',
      'settlementSubmittedAt',
      'settlementActualAmount', 'settlementExcessAmount', 'settlementShortAmount',
      'settledBy', 'settledAt',
      'linkedExpenseId',
      'notes',
      // Phase 3j — Field Ops sub-type. `type` discriminates General vs
      // FieldOps; all field-ops columns below are null for General
      // requests (backward-compatible for legacy rows).
      'type',
      'unitPengajuId',         // Department reference
      'costCenterId',          // Budget Category reference
      'ticketRef',              // No Tiket / SR (external ref)
      'justification',          // FIELD_OPS_JUSTIFICATION enum
      'clientCid',              // "CID & Nama Perusahaan" free text
      'areaRegional',           // Area / Regional (free text)
      'destination',            // Tujuan (Site/BTS/Customer) free text
      'picName',                // PIC Pekerjaan
      'picPhone',               // PIC phone (optional)
      'btsKeyPickup',           // boolean — pickup kunci BTS?
      'vehicleType',            // FIELD_OPS_VEHICLE_TYPE enum
      'distanceKm',             // Jarak PP (KM) — number
      'gmapDuration',           // Durasi Gmap (free text "2h 30m")
      'driverPhone',            // HP Driver / Rental
      'gmapScreenshotId',       // Drive file id (Lampiran screenshot)
      'supportingDocId',        // Drive file id (Memo/Proposal)
      'bankAccountName',        // Nama Pemilik Rekening
      'bankName',
      'bankAccountNumber',
      // Phase 3k — Field Ops settlement workflow.
      'settlementDueDate',            // ISO date; disbursedAt + SLA days
      'settlementApprovalChain',      // JSON: Supervisor → OM sub-chain
      'settlementRemindersSent',      // JSON: [{level, sentAt}] idempotency
      'excessRefundReference',        // e.g. bank transfer no / receipt id
      'excessRefundedAt',             // ISO ts when refund recorded
      'excessRefundedBy',             // userId of the Finance staff
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'ca:byId:' + id; };
  const CACHE_KEY_BY_NUMBER = function (n) { return 'ca:byNumber:' + n; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'ca:byProject:' + pid; };
  const CACHE_KEY_BY_BUDGET_DETAIL = function (bdlId) { return 'ca:byBDL:' + bdlId; };
  const CACHE_KEY_BY_REQUESTER = function (uid) { return 'ca:byReq:' + uid; };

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
    const rec = base.findOneBy(function (e) { return e.advanceNumber === number; });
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
   * Bulk fetch for a set of budget-detail (MA) IDs — used by BudgetService
   * when computing outstanding-advance figures across an entire budget.
   */
  function findByBudgetDetailIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (e) { return !!set[e.budgetDetailId]; });
  }

  /**
   * All advances currently "outstanding" — i.e. money is out the door but
   * not yet reconciled. Callers use this to drive Finance dashboards and
   * overdue reminders.
   */
  function findOutstanding() {
    return base.findBy(function (e) {
      return e.status === CASH_ADVANCE_STATUS.DISBURSED ||
             e.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
    });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        amount: Number(data.amount) || 0,
        currency: data.currency || Config.DEFAULT_CURRENCY || 'IDR',
        status: data.status || CASH_ADVANCE_STATUS.DRAFT,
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
    if (clean.settlementActualAmount !== undefined) {
      clean.settlementActualAmount = Number(clean.settlementActualAmount) || 0;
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
    if (record.advanceNumber) CacheHelper.remove(CACHE_KEY_BY_NUMBER(record.advanceNumber));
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
    findOutstanding: findOutstanding,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
