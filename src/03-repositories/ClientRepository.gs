/**
 * Client repository.
 *
 * The client roster is a small master table (typically 20-200 rows). We cache
 * the full "all clients" set for fast joins from Projects and per-id lookups
 * for detail views. clientCode is auto-generated (CLI-####) and immutable.
 */

const ClientRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.CLIENTS,
    idPrefix: ID_PREFIX.CLIENT,
    columns: [
      'id', 'clientCode', 'companyName', 'industry',
      'address', 'city', 'country',
      'contactPersonName', 'contactPersonEmail', 'contactPersonPhone',
      'contractInfo', 'driveFolderId', 'notes',
    ],
  });

  const CACHE_KEY_ALL = 'client:all';
  const CACHE_KEY_BY_ID = function (id) { return 'client:byId:' + id; };
  const CACHE_KEY_BY_CODE = function (code) {
    return 'client:byCode:' + String(code || '').toUpperCase();
  };

  function findAll(opts) {
    if (opts && opts.includeDeleted) return base.findAll(opts);
    return CacheHelper.memoize(CACHE_KEY_ALL, Config.CACHE_TTL.LOOKUP, function () {
      return base.findAll();
    });
  }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = findAll().find(function (r) { return r.id === id; }) || null;
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByCode(code) {
    if (!code) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_CODE(code));
    if (cached) return cached;
    const normalized = String(code).toUpperCase();
    const rec = findAll().find(function (r) {
      return String(r.clientCode || '').toUpperCase() === normalized;
    }) || null;
    if (rec) CacheHelper.put(CACHE_KEY_BY_CODE(code), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function search(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return findAll();
    return findAll().filter(function (c) {
      const hay = [
        c.companyName, c.clientCode, c.industry, c.city, c.country,
        c.contactPersonName, c.contactPersonEmail, c.contactPersonPhone,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const clientCode = data.clientCode ||
      IdGenerator.nextSequential('CLIENT', 'CLI-{seq:4}');
    if (findByCode(clientCode)) {
      throw ConflictError('A client with this code already exists.', { clientCode: clientCode });
    }
    const record = base.insert(
      Object.assign({}, data, {
        clientCode: clientCode,
        contactPersonEmail: data.contactPersonEmail
          ? String(data.contactPersonEmail).toLowerCase()
          : '',
      }),
      ctx
    );
    invalidate();
    return record;
  }

  function update(id, patch, ctx) {
    // clientCode is immutable — silently drop from patches.
    if (patch.clientCode) {
      const existing = findByCode(patch.clientCode);
      if (existing && existing.id !== id) {
        throw ConflictError('A client with this code already exists.', { clientCode: patch.clientCode });
      }
    }
    const scrubbed = Object.assign({}, patch);
    if (scrubbed.contactPersonEmail) {
      scrubbed.contactPersonEmail = String(scrubbed.contactPersonEmail).toLowerCase();
    }
    const result = base.update(id, scrubbed, ctx);
    invalidate();
    return result;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate();
    return rec;
  }

  function restore(id, ctx) {
    const rec = base.restore(id, ctx);
    invalidate();
    return rec;
  }

  function invalidate() {
    CacheHelper.remove(CACHE_KEY_ALL);
  }

  return {
    findAll: findAll,
    findById: findById,
    findByCode: findByCode,
    search: search,
    insert: insert,
    update: update,
    softDelete: softDelete,
    restore: restore,
    invalidate: invalidate,
  };
})();
