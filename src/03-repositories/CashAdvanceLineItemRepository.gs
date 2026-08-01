/**
 * CashAdvanceLineItemRepository — Phase 3j.
 *
 * RAB (Rincian Anggaran) line items for a FieldOps cash advance.
 * Each row represents one budgeted item on the request form (e.g.
 * "Bensin — IDR 200.000", "Toll — IDR 50.000"). The parent
 * CashAdvance.amount is the sum of active line items (validated at
 * submit time).
 *
 * Child rows are soft-deleted with the parent for audit continuity.
 */

const CashAdvanceLineItemRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.CASH_ADVANCE_LINE_ITEMS,
    idPrefix: ID_PREFIX.CASH_ADVANCE_LINE_ITEM,
    columns: [
      'id',
      'cashAdvanceId',
      'category',      // RAB_CATEGORY enum
      'detail',        // free text (Detail Tambahan)
      'amount',        // number (Nominal Rp)
      'sortOrder',     // integer for stable display order
    ],
  });

  const CACHE_KEY_BY_PARENT = function (caId) { return 'cal:byCa:' + caId; };

  function findAll(opts) { return base.findAll(opts); }
  function findById(id) { return base.findById(id); }

  function findByCashAdvance(cashAdvanceId) {
    if (!cashAdvanceId) return [];
    const key = CACHE_KEY_BY_PARENT(cashAdvanceId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) {
      return r.cashAdvanceId === cashAdvanceId && !r.isDeleted;
    });
    rows.sort(function (a, b) {
      return (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
    });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function insert(data, ctx) {
    const rec = base.insert(data, ctx);
    invalidateCache(rec);
    return rec;
  }

  function update(id, patch, ctx) {
    const result = base.update(id, patch, ctx);
    invalidateCache(result.newRecord);
    if (result.oldRecord) invalidateCache(result.oldRecord);
    return result;
  }

  function remove(id, ctx) {
    const rec = base.findById(id);
    const result = base.softDelete(id, ctx);
    if (rec) invalidateCache(rec);
    return result;
  }

  /**
   * Bulk replace — remove all existing line items for `cashAdvanceId`
   * and insert a fresh set. Used when the user edits the RAB grid on
   * a Draft request (simpler than diffing rows one-by-one).
   */
  function replaceAll(cashAdvanceId, items, ctx) {
    const existing = findByCashAdvance(cashAdvanceId);
    existing.forEach(function (row) { base.softDelete(row.id, ctx); });
    const inserted = [];
    (items || []).forEach(function (it, idx) {
      const rec = base.insert({
        cashAdvanceId: cashAdvanceId,
        category: it.category || '',
        detail: it.detail || '',
        amount: Number(it.amount) || 0,
        sortOrder: idx,
      }, ctx);
      inserted.push(rec);
    });
    CacheHelper.remove(CACHE_KEY_BY_PARENT(cashAdvanceId));
    return inserted;
  }

  function invalidateCache(rec) {
    if (rec && rec.cashAdvanceId) {
      CacheHelper.remove(CACHE_KEY_BY_PARENT(rec.cashAdvanceId));
    }
  }

  return {
    findAll: findAll,
    findById: findById,
    findByCashAdvance: findByCashAdvance,
    insert: insert,
    update: update,
    remove: remove,
    replaceAll: replaceAll,
  };
})();
