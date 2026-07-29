/**
 * AuditLog repository — append-only.
 *
 * We deliberately do NOT extend BaseRepository here because audit log rows
 * must never be updated or soft-deleted. Exposing update/softDelete on this
 * table would violate the invariant, so we keep this repository minimal.
 *
 * Reads are routed through RequestCache — audit logs are the fastest-growing
 * table (one row per user action), so skipping the Sheets round trip on
 * repeated findRecent() calls in a single request is the biggest single win.
 * append() invalidates the cached entry so subsequent reads see the new row.
 */

const AuditLogRepository = (function () {
  function _sheet() {
    return getSpreadsheet().getSheetByName(SHEETS.AUDIT_LOGS);
  }

  function _readRaw() {
    const cached = RequestCache.get(SHEETS.AUDIT_LOGS);
    if (cached) return cached;
    const sheet = _sheet();
    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    const lastRow = sheet.getLastRow();
    const values = lastRow < 2
      ? []
      : sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
    const entry = { values: values, headers: headers };
    RequestCache.set(SHEETS.AUDIT_LOGS, entry);
    return entry;
  }

  function _headers() {
    return _readRaw().headers;
  }

  /**
   * @param {Object} entry Full audit entry, minus id/timestamp which are
   *   filled in here.
   * @returns {Object} The row that was written.
   */
  function append(entry) {
    const sheet = _sheet();
    const headers = _headers();
    const record = Object.assign(
      {
        id: IdGenerator.generate(ID_PREFIX.AUDIT_LOG),
        timestamp: DateUtil.nowIso(),
        userId: '',
        userEmail: '',
        action: '',
        module: '',
        entityId: '',
        oldValue: '',
        newValue: '',
        ipAddress: '',
        userAgent: '',
      },
      entry
    );
    const row = headers.map(function (h) {
      const v = record[h];
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') return JSON.stringify(v);
      return v;
    });
    sheet.appendRow(row);
    RequestCache.invalidate(SHEETS.AUDIT_LOGS);
    return record;
  }

  /**
   * Read the newest N entries. Used by the admin audit viewer.
   * @param {number} limit
   * @param {{module?:string, userId?:string, action?:string}} filters
   */
  function findRecent(limit, filters) {
    const raw = _readRaw();
    if (!raw.values.length) return [];
    const headers = raw.headers;
    const rows = raw.values.map(function (row) {
      const obj = {};
      for (let i = 0; i < headers.length; i++) obj[headers[i]] = row[i];
      return obj;
    });

    const filtered = rows.filter(function (r) {
      if (!r.id) return false;
      if (filters && filters.module && r.module !== filters.module) return false;
      if (filters && filters.userId && r.userId !== filters.userId) return false;
      if (filters && filters.action && r.action !== filters.action) return false;
      return true;
    });

    filtered.sort(function (a, b) {
      return String(b.timestamp).localeCompare(String(a.timestamp));
    });
    return filtered.slice(0, limit || 100);
  }

  return {
    append: append,
    findRecent: findRecent,
  };
})();
