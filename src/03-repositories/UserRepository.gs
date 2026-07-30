/**
 * User repository — auth identity, credentials, session-related counters.
 *
 * The passwordHash column is written only by AuthService (via updatePassword
 * and setResetToken). Callers outside AuthService should never PATCH those
 * fields directly.
 *
 * All write methods must be invoked from within LockHelper.withLock by the
 * calling service so multi-row invariants (e.g. unique email) hold.
 */

const UserRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.USERS,
    idPrefix: ID_PREFIX.USER,
    columns: [
      'id', 'email', 'passwordHash', 'roleId', 'employeeId',
      'status', 'lastLoginAt', 'failedLoginCount',
      'passwordResetToken', 'passwordResetExpiry',
      'theme', // Phase 2j — see USER_THEME enum
    ],
  });

  const CACHE_KEY_BY_EMAIL = function (email) {
    return 'usr:byEmail:' + String(email || '').toLowerCase();
  };
  const CACHE_KEY_BY_ID = function (id) {
    return 'usr:byId:' + id;
  };

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByEmail(email) {
    const key = CACHE_KEY_BY_EMAIL(email);
    const cachedId = CacheHelper.get(key);
    if (cachedId) return findById(cachedId);
    const rec = base.findOneBy(function (u) {
      return normalizeEmail(u.email) === normalizeEmail(email);
    });
    if (rec) CacheHelper.put(key, rec.id, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findAll(opts) {
    return base.findAll(opts);
  }

  function insert(data, ctx) {
    if (findByEmail(data.email)) {
      throw ConflictError('A user with this email already exists.', { email: data.email });
    }
    const record = base.insert(
      Object.assign({}, data, {
        email: normalizeEmail(data.email),
        failedLoginCount: 0,
        status: data.status || USER_STATUS.ACTIVE,
      }),
      ctx
    );
    invalidateCaches(record);
    return record;
  }

  function update(id, patch, ctx) {
    const result = base.update(id, patch, ctx);
    invalidateCaches(result.newRecord);
    invalidateCaches(result.oldRecord);
    // Security control 10.1.9 — any role change (new permission surface)
    // or status transition into Locked/Inactive (admin-boot / auto-lockout)
    // MUST invalidate live sessions so the new posture takes effect
    // immediately instead of at session expiry (up to 8 h later).
    _purgeSessionsIfSecurityRelevant(id, result.oldRecord, result.newRecord);
    return result;
  }

  function _purgeSessionsIfSecurityRelevant(id, oldRecord, newRecord) {
    if (!oldRecord || !newRecord) return;
    const roleChanged = oldRecord.roleId !== newRecord.roleId;
    const statusChanged = oldRecord.status !== newRecord.status;
    const becameInactive =
      statusChanged &&
      (newRecord.status === USER_STATUS.LOCKED ||
        newRecord.status === USER_STATUS.INACTIVE);
    if (!roleChanged && !becameInactive) return;
    try {
      SessionStore.destroyForUser(id);
      Log.info('user.sessions_purged', {
        userId: id,
        reason: roleChanged ? 'role_change' : 'status_change',
        oldRole: oldRecord.roleId,
        newRole: newRecord.roleId,
        oldStatus: oldRecord.status,
        newStatus: newRecord.status,
      });
    } catch (e) {
      // Never let a session-purge failure block the actual update; the
      // sessions will still expire on their own timer.
      Log.warn('user.session_purge_failed', {
        userId: id,
        err: String(e),
      });
    }
  }

  function recordSuccessfulLogin(id, ctx) {
    return update(
      id,
      {
        lastLoginAt: DateUtil.nowIso(),
        failedLoginCount: 0,
      },
      ctx
    );
  }

  function recordFailedLogin(id, ctx) {
    const user = findById(id);
    if (!user) return null;
    const nextCount = (Number(user.failedLoginCount) || 0) + 1;
    const patch = { failedLoginCount: nextCount };
    if (nextCount >= Config.LOGIN_MAX_ATTEMPTS) {
      patch.status = USER_STATUS.LOCKED;
    }
    return update(id, patch, ctx);
  }

  function updatePassword(id, passwordHash, ctx) {
    return update(
      id,
      {
        passwordHash: passwordHash,
        passwordResetToken: '',
        passwordResetExpiry: '',
        failedLoginCount: 0,
        status: USER_STATUS.ACTIVE,
      },
      ctx
    );
  }

  function setResetToken(id, token, expiryIso, ctx) {
    return update(
      id,
      {
        passwordResetToken: token,
        passwordResetExpiry: expiryIso,
      },
      ctx
    );
  }

  function clearResetToken(id, ctx) {
    return update(id, { passwordResetToken: '', passwordResetExpiry: '' }, ctx);
  }

  function setStatus(id, status, ctx) {
    return update(id, { status: status }, ctx);
  }

  function invalidateCaches(record) {
    if (!record) return;
    CacheHelper.remove(CACHE_KEY_BY_ID(record.id));
    if (record.email) CacheHelper.remove(CACHE_KEY_BY_EMAIL(record.email));
  }

  return {
    findById: findById,
    findByEmail: findByEmail,
    findAll: findAll,
    insert: insert,
    update: update,
    recordSuccessfulLogin: recordSuccessfulLogin,
    recordFailedLogin: recordFailedLogin,
    updatePassword: updatePassword,
    setResetToken: setResetToken,
    clearResetToken: clearResetToken,
    setStatus: setStatus,
    invalidateCaches: invalidateCaches,
  };
})();
