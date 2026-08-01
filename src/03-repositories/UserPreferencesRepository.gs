/**
 * UserPreferencesRepository — one row per (userId, category).
 *
 * Category-level, not type-level. Users care about "approvals" vs
 * "reminders", not the fine-grained sub-types. That keeps the
 * preferences UI to ~6 rows total and matches the Notification
 * Center's mental model.
 *
 * Missing rows fall back to the hard-coded defaults in
 * UserPreferencesService — so a user who has never touched the
 * preferences page still receives the right emails.
 */

const UserPreferencesRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.USER_PREFERENCES,
    idPrefix: ID_PREFIX.USER_PREFERENCE,
    columns: [
      'id', 'userId', 'category',
      'inAppEnabled', 'emailEnabled',
      // Phase 3g — per-category opt-in for Telegram + Google Chat
      // side-channels. Missing (blank) cells are read as "false".
      'telegramEnabled', 'chatEnabled',
    ],
  });

  const CACHE_KEY_BY_USER = function (uid) { return 'pref:byUser:' + uid; };

  function findAll(opts) { return base.findAll(opts); }

  function findByUser(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_USER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (p) { return p.userId === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByUserAndCategory(userId, category) {
    if (!userId || !category) return null;
    const all = findByUser(userId);
    for (let i = 0; i < all.length; i++) {
      if (all[i].category === category) return all[i];
    }
    return null;
  }

  /**
   * Upsert a single (userId, category) preference row. Only writes when
   * something actually changed so we don't churn timestamps.
   */
  function upsert(userId, category, patch, ctx) {
    if (!userId) throw ValidationError('userId is required.');
    if (!category) throw ValidationError('category is required.');
    const existing = findByUserAndCategory(userId, category);
    if (existing) {
      const merged = Object.assign({}, existing, patch);
      const changed = Object.keys(patch).some(function (k) {
        return existing[k] !== merged[k];
      });
      if (!changed) return existing;
      const result = base.update(existing.id, patch, ctx);
      invalidate(userId);
      return result.newRecord;
    }
    const record = base.insert(Object.assign({
      userId: userId,
      category: category,
      inAppEnabled: true,
      emailEnabled: false,
      telegramEnabled: false,
      chatEnabled: false,
    }, patch), ctx);
    invalidate(userId);
    return record;
  }

  /**
   * Bulk upsert — used by the preferences page which posts every row
   * at once. Batches invalidation so the cache flush happens once.
   */
  function upsertMany(userId, rows, ctx) {
    if (!userId) throw ValidationError('userId is required.');
    if (!rows || !rows.length) return [];
    const out = [];
    rows.forEach(function (r) {
      const patch = {
        inAppEnabled: !!r.inAppEnabled,
        emailEnabled: !!r.emailEnabled,
      };
      // Only overwrite the channel flags when the payload actually
      // includes them — older clients that don't know about Telegram
      // / Chat shouldn't accidentally zero them out.
      if (Object.prototype.hasOwnProperty.call(r, 'telegramEnabled')) {
        patch.telegramEnabled = !!r.telegramEnabled;
      }
      if (Object.prototype.hasOwnProperty.call(r, 'chatEnabled')) {
        patch.chatEnabled = !!r.chatEnabled;
      }
      out.push(upsert(userId, r.category, patch, ctx));
    });
    invalidate(userId);
    return out;
  }

  function invalidate(userId) {
    if (!userId) return;
    CacheHelper.remove(CACHE_KEY_BY_USER(userId));
  }

  return {
    findAll: findAll,
    findByUser: findByUser,
    findByUserAndCategory: findByUserAndCategory,
    upsert: upsert,
    upsertMany: upsertMany,
    invalidate: invalidate,
  };
})();
