/**
 * Standard response envelope for the RPC-style API.
 *
 * Every controller returns one of `Response.ok(...)` or `Response.error(err)`.
 * The Router serializes to JSON for `google.script.run` transport.
 */

const Response = (function () {
  function ok(data, meta) {
    return {
      ok: true,
      data: data === undefined ? null : data,
      meta: meta || null,
    };
  }

  function paginated(items, page, size, total) {
    return ok(items, {
      page: page,
      size: size,
      total: total,
      pages: size > 0 ? Math.ceil(total / size) : 1,
    });
  }

  function error(err) {
    const isApp = err && err.isAppError;
    return {
      ok: false,
      error: {
        code: isApp ? err.code : ERROR_CODES.INTERNAL_ERROR,
        message: err && err.message ? String(err.message) : 'Unexpected error.',
        details: isApp ? err.details || null : null,
      },
    };
  }

  return {
    ok: ok,
    paginated: paginated,
    error: error,
  };
})();
