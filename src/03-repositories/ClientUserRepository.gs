/**
 * ClientUser repository — Phase 3c-α (Client Portal MVP).
 *
 * ClientUsers are external tenants that can sign in to the client
 * portal (`?app=portal`). They live in their own sheet — deliberately
 * NOT the `Users` sheet — for three reasons:
 *
 *   1. Staff-only helpers (Employee auto-link, theme preference,
 *      timesheet self-employee, etc.) never fire for a client login.
 *   2. Email uniqueness only holds within-table, so a client contact
 *      email can coincide with a staff email without breaking either
 *      login flow.
 *   3. Session enumeration by userId (used by SessionStore.destroyForUser
 *      on password change) trivially cannot cross into staff sessions.
 *
 * The credential handling mirrors UserRepository — same passwordHash
 * column, same reset-token pattern, same failedLoginCount lock-out
 * mechanism. This keeps ClientAuthService symmetric with AuthService
 * so a future migration onto SSO / magic-link auth touches both places
 * in parallel.
 *
 * All write methods must be invoked from within LockHelper.withLock by
 * the calling service so multi-row invariants (unique email, clientId
 * link consistency) hold under concurrent invites / logins.
 */

const ClientUserRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.CLIENT_USERS,
    idPrefix: ID_PREFIX.CLIENT_USER,
    columns: [
      'id',
      'clientId',
      'email',
      'passwordHash',
      'displayName',
      'status',
      'lastLoginAt',
      'failedLoginCount',
      'passwordResetToken',
      'passwordResetExpiry',
      'invitedBy',
      'invitedAt',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'clu:byId:' + id; };
  const CACHE_KEY_BY_EMAIL = function (email) {
    return 'clu:byEmail:' + String(email || '').toLowerCase();
  };
  const CACHE_KEY_BY_CLIENT = function (clientId) {
    return 'clu:byClient:' + clientId;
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

  function findByClient(clientId) {
    if (!clientId) return [];
    const key = CACHE_KEY_BY_CLIENT(clientId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findAll().filter(function (u) { return u.clientId === clientId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findAll(opts) {
    return base.findAll(opts);
  }

  function insert(data, ctx) {
    if (findByEmail(data.email)) {
      throw ConflictError('A client portal user with this email already exists.',
        { email: data.email });
    }
    if (!data.clientId) {
      throw ValidationError('clientId is required for a client portal user.',
        { clientId: 'Missing.' });
    }
    const record = base.insert(
      Object.assign({}, data, {
        email: normalizeEmail(data.email),
        failedLoginCount: 0,
        status: data.status || USER_STATUS.ACTIVE,
        invitedAt: data.invitedAt || DateUtil.nowIso(),
      }),
      ctx
    );
    invalidateCaches(record);
    return record;
  }

  function update(id, patch, ctx) {
    // clientId is immutable — a portal user cannot be moved between
    // clients without deleting + re-inviting. This keeps the tenant
    // isolation invariant simple to reason about.
    if (patch.clientId) {
      const current = findById(id);
      if (current && current.clientId !== patch.clientId) {
        throw ValidationError('clientId is immutable on a client portal user.',
          { clientId: 'Cannot be changed after insert.' });
      }
    }
    const result = base.update(id, patch, ctx);
    invalidateCaches(result.newRecord);
    invalidateCaches(result.oldRecord);
    if (result.oldRecord && result.newRecord) {
      _purgeSessionsIfSecurityRelevant(id, result.oldRecord, result.newRecord);
    }
    return result;
  }

  function _purgeSessionsIfSecurityRelevant(id, oldRecord, newRecord) {
    const statusChanged = oldRecord.status !== newRecord.status;
    const becameInactive =
      statusChanged &&
      (newRecord.status === USER_STATUS.LOCKED ||
        newRecord.status === USER_STATUS.INACTIVE);
    if (!becameInactive) return;
    try {
      SessionStore.destroyForUser(id);
      Log.info('clientUser.sessions_purged', {
        userId: id,
        reason: 'status_change',
        oldStatus: oldRecord.status,
        newStatus: newRecord.status,
      });
    } catch (e) {
      Log.warn('clientUser.session_purge_failed', { userId: id, err: String(e) });
    }
  }

  function recordSuccessfulLogin(id, ctx) {
    return update(
      id,
      { lastLoginAt: DateUtil.nowIso(), failedLoginCount: 0 },
      ctx
    );
  }

  function recordFailedLogin(id, ctx) {
    const user = findById(id);
    if (!user) return null;
    const nextCount = (Number(user.failedLoginCount) || 0) + 1;
    const patch = { failedLoginCount: nextCount };
    // Uses PORTAL-specific lock threshold — attackers hitting the portal
    // can't lock staff logins because the counters live in different
    // sheets and this ceiling is a Portal-specific knob.
    const cap = (Config.PORTAL && Config.PORTAL.LOGIN_MAX_ATTEMPTS)
      || Config.LOGIN_MAX_ATTEMPTS;
    if (nextCount >= cap) {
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
      { passwordResetToken: token, passwordResetExpiry: expiryIso },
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
    if (record.clientId) CacheHelper.remove(CACHE_KEY_BY_CLIENT(record.clientId));
  }

  return {
    findById: findById,
    findByEmail: findByEmail,
    findByClient: findByClient,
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
