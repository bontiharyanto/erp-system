/**
 * CashAdvanceAttachmentRepository — receipts submitted at settlement time.
 *
 * Attached during the *settlement* step, not at advance request time (the
 * advance is money going out; receipts land only when the employee comes
 * back with proof of spend). Mirrors ExpenseAttachmentRepository so the
 * upload path in ExpenseService.attachReceipt can be reused with minimal
 * branching.
 *
 * Files live in Drive under `<project>/cash-advances/<CA number>/`.
 * Deleting a row does NOT trash the Drive file — CashAdvanceService owns
 * both steps to avoid orphaned rows.
 */

const CashAdvanceAttachmentRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.CASH_ADVANCE_ATTACHMENTS,
    idPrefix: ID_PREFIX.CASH_ADVANCE_ATTACHMENT,
    columns: [
      'id', 'cashAdvanceId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],
  });

  const CACHE_KEY_BY_CA = function (caId) { return 'caAttachment:byCA:' + caId; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    return base.findById(id);
  }

  function findByCashAdvance(cashAdvanceId) {
    if (!cashAdvanceId) return [];
    const key = CACHE_KEY_BY_CA(cashAdvanceId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (a) { return a.cashAdvanceId === cashAdvanceId; })
      .sort(function (a, b) {
        return String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || ''));
      });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByCashAdvanceIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (a) { return !!set[a.cashAdvanceId]; });
  }

  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        sizeBytes: Number(data.sizeBytes) || 0,
        uploadedAt: data.uploadedAt || DateUtil.nowIso(),
      }),
      ctx
    );
    if (record.cashAdvanceId) CacheHelper.remove(CACHE_KEY_BY_CA(record.cashAdvanceId));
    return record;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    if (rec && rec.cashAdvanceId) CacheHelper.remove(CACHE_KEY_BY_CA(rec.cashAdvanceId));
    return rec;
  }

  function invalidateCashAdvance(cashAdvanceId) {
    if (cashAdvanceId) CacheHelper.remove(CACHE_KEY_BY_CA(cashAdvanceId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByCashAdvance: findByCashAdvance,
    findByCashAdvanceIds: findByCashAdvanceIds,
    insert: insert,
    softDelete: softDelete,
    invalidateCashAdvance: invalidateCashAdvance,
  };
})();
