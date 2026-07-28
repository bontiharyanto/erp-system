/**
 * Thin wrapper over CacheService with JSON serialization and namespaced keys.
 *
 * Two tiers are exposed:
 *   - script: shared across all users (safe for reference data like enums,
 *             lookup tables, and permission matrices).
 *   - user:   per-user cache (safe for personal notification counts, etc.).
 *
 * Values must be < 100 KB or CacheService silently rejects them; we log a
 * warning when we exceed a soft threshold.
 */

const CacheHelper = (function () {
  const SIZE_WARN_BYTES = 90 * 1024;

  function scriptCache() {
    return CacheService.getScriptCache();
  }
  function userCache() {
    return CacheService.getUserCache();
  }

  function serialize(value) {
    try {
      const str = JSON.stringify(value);
      if (str.length > SIZE_WARN_BYTES) {
        Log.warn('cache.large_value', { bytes: str.length });
      }
      return str;
    } catch (e) {
      Log.warn('cache.serialize_failed', { error: String(e) });
      return null;
    }
  }

  function deserialize(str) {
    if (str === null || str === undefined) return null;
    try {
      return JSON.parse(str);
    } catch (e) {
      Log.warn('cache.deserialize_failed', { error: String(e) });
      return null;
    }
  }

  function get(key) {
    return deserialize(scriptCache().get(key));
  }

  function put(key, value, ttlSeconds) {
    const s = serialize(value);
    if (s === null) return;
    scriptCache().put(key, s, ttlSeconds || Config.CACHE_TTL.LOOKUP);
  }

  function remove(key) {
    scriptCache().remove(key);
  }

  function removeAll(keys) {
    if (keys && keys.length) scriptCache().removeAll(keys);
  }

  function getUser(key) {
    return deserialize(userCache().get(key));
  }

  function putUser(key, value, ttlSeconds) {
    const s = serialize(value);
    if (s === null) return;
    userCache().put(key, s, ttlSeconds || Config.CACHE_TTL.LOOKUP);
  }

  function removeUser(key) {
    userCache().remove(key);
  }

  /**
   * Fetch-or-compute pattern. `producer` is called only on cache miss.
   * @template T
   * @param {string} key
   * @param {number} ttlSeconds
   * @param {() => T} producer
   * @returns {T}
   */
  function memoize(key, ttlSeconds, producer) {
    const hit = get(key);
    if (hit !== null && hit !== undefined) return hit;
    const value = producer();
    put(key, value, ttlSeconds);
    return value;
  }

  return {
    get: get,
    put: put,
    remove: remove,
    removeAll: removeAll,
    getUser: getUser,
    putUser: putUser,
    removeUser: removeUser,
    memoize: memoize,
  };
})();
