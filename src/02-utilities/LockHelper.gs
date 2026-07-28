/**
 * Serialize writes with LockService to avoid concurrent-write corruption in
 * Google Sheets. Every write path — repository CREATE/UPDATE/DELETE, sequence
 * generation, approval chain progression — must run inside `withLock`.
 *
 * Reads can happen outside of a lock (eventual consistency is acceptable for
 * dashboards).
 */

const LockHelper = (function () {
  /**
   * @template T
   * @param {() => T} fn
   * @param {number=} waitMs override LOCK.WAIT_MS
   * @returns {T}
   */
  function withLock(fn, waitMs) {
    const lock = LockService.getScriptLock();
    const wait = waitMs || LOCK.WAIT_MS;
    let acquired = false;
    try {
      acquired = lock.tryLock(wait);
      if (!acquired) {
        Log.warn('lock.timeout', { waitMs: wait });
        throw LockTimeoutError();
      }
      return fn();
    } finally {
      if (acquired) {
        try {
          lock.releaseLock();
        } catch (e) {
          Log.warn('lock.release_failed', { error: String(e) });
        }
      }
    }
  }

  /**
   * Retry a lock-bound function with exponential backoff. Useful for
   * best-effort background jobs.
   *
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  function withLockRetry(fn) {
    let lastErr = null;
    for (let attempt = 0; attempt <= LOCK.MAX_RETRIES; attempt++) {
      try {
        return withLock(fn);
      } catch (e) {
        lastErr = e;
        if (!e || e.code !== ERROR_CODES.LOCK_TIMEOUT) throw e;
        const backoff = LOCK.BACKOFF_MS[attempt] || 2000;
        Utilities.sleep(backoff);
      }
    }
    throw lastErr || LockTimeoutError();
  }

  return {
    withLock: withLock,
    withLockRetry: withLockRetry,
  };
})();
