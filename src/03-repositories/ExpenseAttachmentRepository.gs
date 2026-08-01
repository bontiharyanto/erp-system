/**
 * ExpenseAttachmentRepository — receipts attached to an Expense.
 *
 * Files themselves live in Drive (per-expense subfolder under the project's
 * `receipts/` folder). This repository stores the Drive fileId + metadata so
 * we can render a gallery without hitting Drive on every list render.
 *
 * Soft-deleting a row does NOT remove the Drive file automatically. The
 * ExpenseService coordinates both (deletes the Drive file THEN soft-deletes
 * the row) so we never leave orphaned rows pointing at trashed files.
 */

const ExpenseAttachmentRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.EXPENSE_ATTACHMENTS,
    idPrefix: ID_PREFIX.EXPENSE_ATTACHMENT,
    columns: [
      'id', 'expenseId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],
  });

  const CACHE_KEY_BY_EXPENSE = function (eid) { return 'expenseAttachment:byExpense:' + eid; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    return base.findById(id);
  }

  function findByExpense(expenseId) {
    if (!expenseId) return [];
    const key = CACHE_KEY_BY_EXPENSE(expenseId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (a) { return a.expenseId === expenseId; })
      .sort(function (a, b) {
        return String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || ''));
      });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByExpenseIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (a) { return !!set[a.expenseId]; });
  }

  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        sizeBytes: Number(data.sizeBytes) || 0,
        uploadedAt: data.uploadedAt || DateUtil.nowIso(),
      }),
      ctx
    );
    if (record.expenseId) CacheHelper.remove(CACHE_KEY_BY_EXPENSE(record.expenseId));
    return record;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    if (rec && rec.expenseId) CacheHelper.remove(CACHE_KEY_BY_EXPENSE(rec.expenseId));
    return rec;
  }

  function invalidateExpense(expenseId) {
    if (expenseId) CacheHelper.remove(CACHE_KEY_BY_EXPENSE(expenseId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByExpense: findByExpense,
    findByExpenseIds: findByExpenseIds,
    insert: insert,
    softDelete: softDelete,
    invalidateExpense: invalidateExpense,
  };
})();
