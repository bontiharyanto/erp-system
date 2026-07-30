/**
 * Server-side session management.
 *
 * A session is a signed random token stored in Script Properties (single
 * source of truth) with a cached copy in CacheService for latency. Storing in
 * Script Properties (not User Properties) lets us support "impersonation-safe"
 * lookups by token during a `google.script.run` call, and lets admin
 * invalidate any session.
 *
 * Layout in ScriptProperties: key = 'session:<token>', value = JSON payload:
 *   { userId, roleCode, employeeId, createdAt, expiresAt, ip, ua }
 */

const SessionStore = (function () {
  const KEY_PREFIX = 'session:';

  function nowMs() {
    return Date.now();
  }

  function makeToken() {
    const uuid = Utilities.getUuid().replace(/-/g, '');
    const rand = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      uuid + ':' + nowMs() + ':' + Math.random()
    )
      .map(function (b) {
        const v = (b < 0 ? b + 256 : b).toString(16);
        return v.length === 1 ? '0' + v : v;
      })
      .join('');
    return (uuid + rand).slice(0, 48);
  }

  function key(token) {
    return KEY_PREFIX + token;
  }

  function ttlMs(remember) {
    return remember
      ? Config.SESSION_REMEMBER_DAYS * 24 * 60 * 60 * 1000
      : Config.SESSION_IDLE_MINUTES * 60 * 1000;
  }

  function create(userId, roleCode, employeeId, remember, meta) {
    const token = makeToken();
    const now = nowMs();
    const payload = {
      userId: userId,
      roleCode: roleCode,
      employeeId: employeeId || null,
      createdAt: now,
      expiresAt: now + ttlMs(!!remember),
      remember: !!remember,
      ip: meta && meta.ip ? meta.ip : null,
      ua: meta && meta.ua ? meta.ua : null,
    };
    PropertiesService.getScriptProperties().setProperty(key(token), JSON.stringify(payload));
    CacheService.getScriptCache().put(key(token), JSON.stringify(payload), Config.CACHE_TTL.SESSION);
    return { token: token, payload: payload };
  }

  function get(token) {
    if (!token) return null;
    const cache = CacheService.getScriptCache();
    let raw = cache.get(key(token));
    if (!raw) {
      raw = PropertiesService.getScriptProperties().getProperty(key(token));
      if (raw) cache.put(key(token), raw, Config.CACHE_TTL.SESSION);
    }
    if (!raw) return null;
    try {
      const p = JSON.parse(raw);
      if (p.expiresAt < nowMs()) {
        destroy(token);
        return null;
      }
      return p;
    } catch (_e) {
      return null;
    }
  }

  function touch(token) {
    const p = get(token);
    if (!p) return null;
    p.expiresAt = nowMs() + ttlMs(!!p.remember);
    PropertiesService.getScriptProperties().setProperty(key(token), JSON.stringify(p));
    CacheService.getScriptCache().put(key(token), JSON.stringify(p), Config.CACHE_TTL.SESSION);
    return p;
  }

  function destroy(token) {
    if (!token) return;
    PropertiesService.getScriptProperties().deleteProperty(key(token));
    CacheService.getScriptCache().remove(key(token));
  }

  /**
   * Update the `employeeId` field on an existing session in-place.
   *
   * Used by AuthService when a User row gets auto-linked to an Employee
   * record after the session was already created (see Phase 3a follow-up).
   * Without this, the current tab would need a full logout / re-login for
   * `ctx.employeeId` (which Router reads from the session on every RPC)
   * to become non-null.
   *
   * Silently no-ops when the session does not exist / has expired.
   * Preserves expiry, remember flag, and all other session fields.
   */
  function setEmployeeId(token, employeeId) {
    const p = get(token);
    if (!p) return null;
    p.employeeId = employeeId || null;
    PropertiesService.getScriptProperties().setProperty(key(token), JSON.stringify(p));
    CacheService.getScriptCache().put(key(token), JSON.stringify(p), Config.CACHE_TTL.SESSION);
    return p;
  }

  /**
   * Kills every session for a given user (used on password change / role change).
   * O(n) over ScriptProperties; acceptable since sessions are bounded.
   */
  function destroyForUser(userId) {
    const props = PropertiesService.getScriptProperties().getProperties();
    Object.keys(props).forEach(function (k) {
      if (k.indexOf(KEY_PREFIX) !== 0) return;
      try {
        const p = JSON.parse(props[k]);
        if (p && p.userId === userId) {
          PropertiesService.getScriptProperties().deleteProperty(k);
          CacheService.getScriptCache().remove(k);
        }
      } catch (_e) {
        // ignore malformed
      }
    });
  }

  return {
    create: create,
    get: get,
    touch: touch,
    destroy: destroy,
    destroyForUser: destroyForUser,
    setEmployeeId: setEmployeeId,
  };
})();
