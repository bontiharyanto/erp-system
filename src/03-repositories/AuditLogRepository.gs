/**
 * AuditLog repository — append-only.
 *
 * We deliberately do NOT extend BaseRepository here because audit log rows
 * must never be updated or soft-deleted. Exposing update/softDelete on this
 * table would violate the invariant, so we keep this repository minimal.
 */

const AuditLogRepository = (function () {
  function _sheet() {
    return getSpreadsheet().getSheetByName(SHEETS.AUDIT_LOGS);
  }

  function _headers() {
    const sheet = _sheet();
    const lastCol = sheet.getLastColumn();
    return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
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
    return record;
  }

  /**
   * Read the newest N entries. Used by the admin audit viewer.
   * @param {number} limit
   * @param {{module?:string, userId?:string, action?:string}} filters
   */
  function findRecent(limit, filters) {
    const sheet = _sheet();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
    const headers = _headers();
    const rows = sheet
      .getRange(2, 1, lastRow - 1, headers.length)
      .getValues()
      .map(function (row) {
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
