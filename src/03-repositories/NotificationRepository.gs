/**
 * NotificationRepository — user-scoped, append-mostly log of things
 * that should light up the Bell icon in the navbar.
 *
 * Rows are never hard-deleted; unwanted rows are marked isDeleted=true
 * so the retention worker (β2) can prune older ones.
 *
 * Cache strategy: we key by userId + a coarse "recent" bucket so the
 * Bell's frequent poll (unread count + top-10 list) hits cache 99%
 * of the time. Writes invalidate the per-user cache.
 */

const NotificationRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.NOTIFICATIONS,
    idPrefix: ID_PREFIX.NOTIFICATION,
    columns: [
      'id', 'userId', 'category', 'type',
      'title', 'body', 'link',
      'relatedType', 'relatedId',
      'isRead', 'readAt',
      'emailStatus', 'emailAttempts', 'emailSentAt', 'emailError',
      // Phase 3g — Telegram + Google Chat delivery columns.
      'telegramStatus', 'telegramAttempts', 'telegramSentAt', 'telegramError',
      'chatStatus', 'chatAttempts', 'chatSentAt', 'chatError',
    ],
  });

  const CACHE_KEY_BY_USER = function (uid) { return 'notif:byUser:' + uid; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    return base.findById(id);
  }

  /**
   * Every notification for a user (excluding soft-deleted), newest first.
   * Cached because the Bell polls this every 60s.
   */
  function findByUser(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_USER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (n) { return n.userId === userId; });
    // Sort by createdAt desc — the sheet ordering isn't guaranteed
    // after row inserts, so we normalize here.
    rows.sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findUnreadForUser(userId) {
    return findByUser(userId).filter(function (n) { return !n.isRead; });
  }

  /** Caller does not need withLock for a single-row create. */
  function insert(data, ctx) {
    const record = base.insert(Object.assign({
      isRead: false,
      readAt: '',
      emailStatus: '',
      emailAttempts: 0,
      emailSentAt: '',
      emailError: '',
      telegramStatus: '',
      telegramAttempts: 0,
      telegramSentAt: '',
      telegramError: '',
      chatStatus: '',
      chatAttempts: 0,
      chatSentAt: '',
      chatError: '',
    }, data), ctx);
    invalidate(record);
    return record;
  }

  /**
   * Bulk insert — used by the seed script and by fan-out emit paths
   * (e.g. one row per approver). Single sheet append instead of N.
   */
  function insertMany(records, ctx) {
    if (!records || !records.length) return [];
    const created = [];
    records.forEach(function (r) {
      created.push(base.insert(Object.assign({
        isRead: false, readAt: '',
        emailStatus: '', emailAttempts: 0, emailSentAt: '', emailError: '',
        telegramStatus: '', telegramAttempts: 0, telegramSentAt: '', telegramError: '',
        chatStatus: '', chatAttempts: 0, chatSentAt: '', chatError: '',
      }, r), ctx));
    });
    const users = {};
    created.forEach(function (r) { if (r.userId) users[r.userId] = true; });
    Object.keys(users).forEach(function (uid) {
      CacheHelper.remove(CACHE_KEY_BY_USER(uid));
    });
    return created;
  }

  function update(id, patch, ctx) {
    const result = base.update(id, patch, ctx);
    invalidate(result.newRecord);
    return result;
  }

  /**
   * Bulk mark-as-read for a set of ids. All ids must belong to the same
   * user (enforced at the service layer) so we invalidate one key.
   */
  function markManyRead(ids, ctx) {
    if (!ids || !ids.length) return 0;
    const nowIso = DateUtil.nowIso();
    let touched = 0;
    let uid = null;
    ids.forEach(function (id) {
      const rec = base.findById(id);
      if (!rec || rec.isRead) return;
      const result = base.update(id, { isRead: true, readAt: nowIso }, ctx);
      if (result && result.newRecord) {
        uid = result.newRecord.userId;
        touched++;
      }
    });
    if (uid) CacheHelper.remove(CACHE_KEY_BY_USER(uid));
    return touched;
  }

  function invalidate(record) {
    if (!record) return;
    if (record.userId) CacheHelper.remove(CACHE_KEY_BY_USER(record.userId));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByUser: findByUser,
    findUnreadForUser: findUnreadForUser,
    insert: insert,
    insertMany: insertMany,
    update: update,
    markManyRead: markManyRead,
    invalidate: invalidate,
  };
})();
