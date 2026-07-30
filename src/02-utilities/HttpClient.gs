/**
 * HttpClient — thin wrapper around `UrlFetchApp.fetch` used by the
 * Phase 3g external-service integrations (Telegram Bot API, Google
 * Chat Incoming Webhooks). Kept intentionally tiny so it stays
 * boring and predictable.
 *
 * Behaviour:
 *   - `muteHttpExceptions: true` on every call so non-2xx responses
 *     come back as a normal response object instead of throwing.
 *   - Returns `{ ok, status, body, headers }` — never throws for a
 *     HTTP-level failure. Callers decide whether to retry.
 *   - Only throws when the transport itself fails (e.g. DNS, TLS,
 *     socket timeout via `UrlFetchApp`'s own error path).
 *   - No cross-request retry loop here. Retry policy is per-service
 *     (workers already sweep failed rows on the next tick).
 *   - `sleep(delayMs)` helper for per-request 429 back-off / throttling.
 *
 * Deliberately not a class — keeps it callable as `HttpClient.post(...)`
 * with no `new`, matching the module style used elsewhere.
 */

const HttpClient = (function () {
  /**
   * Fire a single HTTP request. All optional knobs live on `opts`:
   *
   *   method        'get' | 'post' | 'put' | 'delete' | 'patch'  (default 'get')
   *   payload       String | Object — if Object, will be JSON-serialised
   *                                    with Content-Type set to
   *                                    'application/json' unless already
   *                                    present in `headers`.
   *   contentType   Explicit Content-Type override.
   *   headers       Extra headers.
   *   timeoutMs     UrlFetchApp doesn't expose a soft timeout; the value
   *                 is stored on the response for diagnostic display only.
   *   followRedirects  default true.
   *
   * @returns {{ok: boolean, status: number, body: string, json: any|null, headers: object}}
   */
  function request(url, opts) {
    opts = opts || {};
    const method = String(opts.method || 'get').toLowerCase();

    let payload = opts.payload;
    let contentType = opts.contentType;
    // Auto-serialise object payloads to JSON. We deliberately do NOT
    // treat `Blob` as a special case here: (a) Apps Script's V8
    // runtime does not expose `Blob` as a global constructor so
    // `instanceof Blob` throws `ReferenceError`, and (b) every
    // consumer of HttpClient (Telegram Bot API, Google Chat webhooks)
    // sends JSON — nobody has a legitimate need to send a blob
    // through this helper. Callers that need to upload a file should
    // build the multipart form via `UrlFetchApp.fetch` directly.
    const isPlainObject =
      payload &&
      typeof payload === 'object' &&
      typeof payload.copyBlob !== 'function'; // duck-type: Apps Script Blobs expose copyBlob
    if (isPlainObject) {
      payload = JSON.stringify(payload);
      if (!contentType) contentType = 'application/json';
    }

    const options = {
      method: method,
      muteHttpExceptions: true,
      followRedirects: opts.followRedirects !== false,
    };
    if (payload !== undefined && payload !== null) options.payload = payload;
    if (contentType) options.contentType = contentType;
    if (opts.headers) options.headers = opts.headers;

    let res;
    try {
      res = UrlFetchApp.fetch(url, options);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      return {
        ok: false,
        status: 0,
        body: '',
        json: null,
        headers: {},
        transportError: msg,
      };
    }

    const status = res.getResponseCode();
    const body = res.getContentText();
    let json = null;
    if (body && body.length && (body.charAt(0) === '{' || body.charAt(0) === '[')) {
      try { json = JSON.parse(body); } catch (_e) { /* not JSON */ }
    }
    return {
      ok: status >= 200 && status < 300,
      status: status,
      body: body,
      json: json,
      headers: (res.getAllHeaders && res.getAllHeaders()) || {},
    };
  }

  function get(url, opts) {
    return request(url, Object.assign({}, opts || {}, { method: 'get' }));
  }

  function post(url, payload, opts) {
    return request(url, Object.assign({}, opts || {}, {
      method: 'post',
      payload: payload,
    }));
  }

  /**
   * Sleep helper. Wraps `Utilities.sleep` so callers can pass 0 (no-op)
   * safely and so tests can stub. Never sleeps more than 30 s per call
   * to stay well under the 6-min execution ceiling.
   */
  function sleep(ms) {
    const n = Math.max(0, Math.min(30000, Number(ms) || 0));
    if (n > 0) Utilities.sleep(n);
  }

  return {
    request: request,
    get: get,
    post: post,
    sleep: sleep,
  };
})();
