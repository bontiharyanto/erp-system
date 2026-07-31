/**
 * UserNotificationChannelRepository — per-user binding between a
 * ERP user and an external delivery channel (Telegram / Google Chat).
 *
 * Shape:
 *   One row per (userId × channel). Missing rows mean "not linked".
 *
 * Channel = TELEGRAM
 *   identifier            = numeric chat id (Telegram exposes it as an
 *                           integer; we store the string form so the
 *                           sheet doesn't lose precision on large ids).
 *   displayName           = @handle | first_name last_name — captured
 *                           from the /start reply for observability.
 *   verificationCode      = 6-digit code emitted by
 *                           NotificationChannelsService.generateLinkCode().
 *                           Cleared once the /link flow verifies it.
 *   verificationExpiresAt = ISO timestamp; long-poller ignores codes
 *                           past their TTL and forces a re-generate.
 *   status                = NOTIFICATION_CHANNEL_LINK_STATUS.
 *                           PENDING (code issued, not yet consumed) →
 *                           ACTIVE (chat id verified) → DISABLED
 *                           (user unlinked or admin turned off).
 *   verifiedAt            = when the chat id was linked to the user.
 *
 * Channel = CHAT (Google Chat Incoming Webhook)
 *   identifier            = full webhook URL. Retained as the sole
 *                           credential; anyone with the URL can post
 *                           to that space.
 *   displayName           = free-form label ("Personal notif").
 *   verificationCode / verificationExpiresAt = unused (empty).
 *   status                = PENDING (row inserted but no successful
 *                           testSend yet) → ACTIVE (a successful
 *                           testSend flipped it) → DISABLED.
 *
 * Cache: keyed by userId; the fan-out layer looks up per user, so a
 * single per-user cache row is what NotificationService needs.
 */

const UserNotificationChannelRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.USER_NOTIFICATION_CHANNELS,
    idPrefix: ID_PREFIX.NOTIFICATION_CHANNEL,
    columns: [
      'id', 'userId', 'channel',
      'identifier', 'displayName',
      'verificationCode', 'verificationExpiresAt',
      'status', 'verifiedAt',
      'lastSendAt', 'lastError',
    ],
  });

  const CACHE_KEY_BY_USER = function (uid) {
    return 'notifch:byUser:' + uid;
  };
  const CACHE_KEY_BY_TELEGRAM_ID = function (tgId) {
    return 'notifch:byTelegram:' + tgId;
  };

  function findAll(opts) { return base.findAll(opts); }
  function findById(id) { return id ? base.findById(id) : null; }

  function findByUser(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_USER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.userId === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByUserAndChannel(userId, channel) {
    if (!userId || !channel) return null;
    const rows = findByUser(userId);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].channel === channel) return rows[i];
    }
    return null;
  }

  /**
   * Reverse lookup by verified Telegram chat id. Used by the poller to
   * resolve inbound `/link` commands to the pending row.
   *
   * Cached because the poller hits this once per update.
   */
  function findByTelegramChatId(chatId) {
    if (!chatId && chatId !== 0) return null;
    const key = CACHE_KEY_BY_TELEGRAM_ID(String(chatId));
    const cached = CacheHelper.get(key);
    if (cached !== null && cached !== undefined) return cached;
    const rows = base.findBy(function (r) {
      return r.channel === NOTIFICATION_CHANNEL.TELEGRAM
        && String(r.identifier || '') === String(chatId)
        && r.status !== NOTIFICATION_CHANNEL_LINK_STATUS.DISABLED
        && !r.isDeleted;
    });
    const row = rows.length ? rows[0] : null;
    CacheHelper.put(key, row, Config.CACHE_TTL.LOOKUP);
    return row;
  }

  /**
   * Reverse lookup by pending code — used when a Telegram user types
   * `/link <code>` and we need to resolve which pending binding to
   * activate. Excludes bindings past their expiry.
   */
  function findByPendingCode(code) {
    if (!code) return null;
    const nowIso = DateUtil.nowIso();
    const rows = base.findBy(function (r) {
      if (r.channel !== NOTIFICATION_CHANNEL.TELEGRAM) return false;
      if (r.status !== NOTIFICATION_CHANNEL_LINK_STATUS.PENDING) return false;
      if (String(r.verificationCode || '') !== String(code)) return false;
      if (r.verificationExpiresAt && String(r.verificationExpiresAt) < nowIso) {
        return false;
      }
      return !r.isDeleted;
    });
    return rows.length ? rows[0] : null;
  }

  /**
   * Upsert a binding for (userId × channel). Only writes when
   * something actually changed so we don't churn timestamps.
   */
  function upsert(userId, channel, patch, ctx) {
    if (!userId) throw ValidationError('userId is required.');
    if (!channel) throw ValidationError('channel is required.');
    const existing = findByUserAndChannel(userId, channel);
    if (existing) {
      const merged = Object.assign({}, existing, patch);
      const changed = Object.keys(patch).some(function (k) {
        return existing[k] !== merged[k];
      });
      if (!changed) return existing;
      const result = base.update(existing.id, patch, ctx);
      invalidate(result.newRecord);
      return result.newRecord;
    }
    const record = base.insert(Object.assign({
      userId: userId,
      channel: channel,
      identifier: '',
      displayName: '',
      verificationCode: '',
      verificationExpiresAt: '',
      status: NOTIFICATION_CHANNEL_LINK_STATUS.PENDING,
      verifiedAt: '',
      lastSendAt: '',
      lastError: '',
    }, patch), ctx);
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const result = base.update(id, patch, ctx);
    invalidate(result.newRecord);
    return result;
  }

  function invalidate(record) {
    if (!record) return;
    if (record.userId) CacheHelper.remove(CACHE_KEY_BY_USER(record.userId));
    if (record.channel === NOTIFICATION_CHANNEL.TELEGRAM && record.identifier) {
      CacheHelper.remove(CACHE_KEY_BY_TELEGRAM_ID(String(record.identifier)));
    }
  }

  return {
    findAll: findAll,
    findById: findById,
    findByUser: findByUser,
    findByUserAndChannel: findByUserAndChannel,
    findByTelegramChatId: findByTelegramChatId,
    findByPendingCode: findByPendingCode,
    upsert: upsert,
    update: update,
    invalidate: invalidate,
  };
})();
