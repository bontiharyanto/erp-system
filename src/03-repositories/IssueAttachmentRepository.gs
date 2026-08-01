/**
 * IssueAttachmentRepository — screenshots, logs, and evidence attached
 * to a project issue (Phase 2c).
 *
 * Files live in Drive under `<project>/issues/<ISS number>/`. Mirrors
 * ExpenseAttachmentRepository / CashAdvanceAttachmentRepository so the
 * upload/list/soft-delete path stays consistent across modules.
 *
 * Soft-deleting a row does NOT trash the Drive file; ProjectIssueService
 * owns both steps to avoid orphans.
 */

const IssueAttachmentRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.ISSUE_ATTACHMENTS,
    idPrefix: ID_PREFIX.ISSUE_ATTACHMENT,
    columns: [
      'id', 'issueId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],
  });

  const CACHE_KEY_BY_ISSUE = function (id) { return 'issAttachment:byIssue:' + id; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    return base.findById(id);
  }

  function findByIssue(issueId) {
    if (!issueId) return [];
    const key = CACHE_KEY_BY_ISSUE(issueId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (a) { return a.issueId === issueId; })
      .sort(function (a, b) {
        return String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || ''));
      });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByIssueIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (a) { return !!set[a.issueId]; });
  }

  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        sizeBytes: Number(data.sizeBytes) || 0,
        uploadedAt: data.uploadedAt || DateUtil.nowIso(),
      }),
      ctx
    );
    if (record.issueId) CacheHelper.remove(CACHE_KEY_BY_ISSUE(record.issueId));
    return record;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    if (rec && rec.issueId) CacheHelper.remove(CACHE_KEY_BY_ISSUE(rec.issueId));
    return rec;
  }

  function invalidateIssue(issueId) {
    if (issueId) CacheHelper.remove(CACHE_KEY_BY_ISSUE(issueId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByIssue: findByIssue,
    findByIssueIds: findByIssueIds,
    insert: insert,
    softDelete: softDelete,
    invalidateIssue: invalidateIssue,
  };
})();
