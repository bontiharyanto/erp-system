/**
 * PettyCashAttachmentRepository — receipts attached to a petty-cash entry
 * (Phase 2d).
 *
 * Files live in Drive under `<fund>/entries/<PCE number>/`. Mirrors
 * IssueAttachmentRepository / ExpenseAttachmentRepository so the
 * upload/list/soft-delete path stays consistent across modules.
 *
 * Soft-deleting a row does NOT trash the Drive file directly;
 * PettyCashService owns both steps to avoid orphans.
 */

const PettyCashAttachmentRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.PETTY_CASH_ATTACHMENTS,
    idPrefix: ID_PREFIX.PETTY_CASH_ATTACHMENT,
    columns: [
      'id', 'entryId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],
  });

  const CK_ENTRY = function (id) { return 'pcaAttachment:byEntry:' + id; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    return base.findById(id);
  }

  function findByEntry(entryId) {
    if (!entryId) return [];
    const key = CK_ENTRY(entryId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (a) { return a.entryId === entryId; })
      .sort(function (a, b) {
        return String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || ''));
      });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByEntryIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (a) { return !!set[a.entryId]; });
  }

  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        sizeBytes: Number(data.sizeBytes) || 0,
        uploadedAt: data.uploadedAt || DateUtil.nowIso(),
      }),
      ctx
    );
    if (record.entryId) CacheHelper.remove(CK_ENTRY(record.entryId));
    return record;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    if (rec && rec.entryId) CacheHelper.remove(CK_ENTRY(rec.entryId));
    return rec;
  }

  function invalidateEntry(entryId) {
    if (entryId) CacheHelper.remove(CK_ENTRY(entryId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByEntry: findByEntry,
    findByEntryIds: findByEntryIds,
    insert: insert,
    softDelete: softDelete,
    invalidateEntry: invalidateEntry,
  };
})();
