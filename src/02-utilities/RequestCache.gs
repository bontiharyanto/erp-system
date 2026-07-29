/**
 * Request-scoped, in-memory cache for repository sheet reads.
 *
 * Google Sheets has no native indexes. Every findAll() call in
 * BaseRepository triggers a Range.getValues() round trip to the Sheets
 * service — the single largest source of latency in this codebase.
 *
 * A typical API call (e.g. Dashboard.load) fans out through 5+ services
 * that each call findAll() on the same underlying sheets multiple times.
 * Without a request cache, that's 15–25 full-sheet reads per RPC. With
 * this cache, each sheet is fetched from Google at most ONCE per request.
 *
 * Design notes:
 *   - We cache the raw 2D `values` array plus header row, NOT constructed
 *     objects. Rebuilding objects in V8 is microseconds per row; the real
 *     bottleneck is the Sheets network round trip. Caching raw values also
 *     avoids any mutation-aliasing risk: every findAll() reconstructs
 *     fresh objects for the caller.
 *   - Every write path (insert / update / softDelete / hardDelete)
 *     invalidates the sheet's entry so subsequent reads in the same
 *     request see fresh data. Cross-request freshness is not our problem
 *     — Apps Script tears down the V8 runtime after each invocation.
 *   - Stats (hits / misses / invalidations, per sheet) are exposed so we
 *     can measure real-world hit rates in Log.debug without touching
 *     production code paths.
 *   - This layer sits BENEATH the existing CacheHelper. CacheHelper
 *     stays useful for cross-request caching of small derived shapes
 *     (unread counts, permission matrices, etc.).
 *   - This is Tier 1 of the "Sheets-as-DB indexing" plan. Tier 2 would
 *     add declarative secondary indexes (byProjectId, byRequesterId, …)
 *     on top of the cached values so findBy() becomes O(1). We can
 *     bolt Tier 2 on later without breaking Tier 1 callers.
 */

const RequestCache = (function () {
  let store = Object.create(null);
  let stats = _emptyStats();

  function _emptyStats() {
    return { hits: 0, misses: 0, invalidations: 0, bySheet: {} };
  }

  function _bucket(sheetName) {
    let b = stats.bySheet[sheetName];
    if (!b) {
      b = { hits: 0, misses: 0, invalidations: 0 };
      stats.bySheet[sheetName] = b;
    }
    return b;
  }

  /**
   * Fetch a cached { values, headers } entry for the given sheet.
   * Returns null on miss. Both hit and miss update stats.
   */
  function get(sheetName) {
    const entry = store[sheetName];
    const b = _bucket(sheetName);
    if (entry) {
      stats.hits++;
      b.hits++;
      return entry;
    }
    stats.misses++;
    b.misses++;
    return null;
  }

  /**
   * Store a { values, headers } entry for the given sheet. Callers are
   * responsible for NOT mutating `entry.values` after storing.
   */
  function set(sheetName, entry) {
    store[sheetName] = entry;
  }

  /**
   * Drop the cached entry for a sheet. Called by every write path so
   * subsequent reads see fresh data.
   */
  function invalidate(sheetName) {
    if (store[sheetName]) {
      delete store[sheetName];
      stats.invalidations++;
      _bucket(sheetName).invalidations++;
    }
  }

  /**
   * Reset the cache at the start of every RPC. Apps Script gives us a
   * fresh V8 instance per invocation, so this is defensive — belt AND
   * suspenders in case the runtime is ever reused (unlikely) or api()
   * is called reentrantly (also unlikely).
   */
  function begin() {
    store = Object.create(null);
    stats = _emptyStats();
  }

  /**
   * Return a snapshot of the current stats. Called at the end of api()
   * to include cache telemetry in the Log.debug line.
   */
  function snapshot() {
    return {
      hits: stats.hits,
      misses: stats.misses,
      invalidations: stats.invalidations,
      bySheet: stats.bySheet,
    };
  }

  return {
    get: get,
    set: set,
    invalidate: invalidate,
    begin: begin,
    stats: snapshot,
  };
})();
