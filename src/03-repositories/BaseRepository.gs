/**
 * Base class for sheet-backed repositories.
 *
 * Every concrete repository declares its `sheetName`, `idPrefix`, and column
 * schema. BaseRepository handles: header discovery, row↔object mapping, soft
 * delete, audit stamping, and read/write batching.
 *
 * Concrete subclasses may override `beforeInsert`, `beforeUpdate`,
 * `afterInsert`, `afterUpdate`, and `postDeserialize` for module-specific
 * logic without duplicating the CRUD skeleton.
 *
 * IMPORTANT: All write methods MUST be called inside LockHelper.withLock by
 * the service layer. The repository does NOT acquire locks itself, so that
 * a service can compose multiple repository operations atomically.
 */

function BaseRepository(config) {
  if (!config || !config.sheetName || !config.idPrefix || !Array.isArray(config.columns)) {
    throw new Error('BaseRepository requires { sheetName, idPrefix, columns }.');
  }

  this.sheetName = config.sheetName;
  this.idPrefix = config.idPrefix;
  this.columns = config.columns.slice();
  this._headerCache = null;
}

BaseRepository.prototype._sheet = function () {
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(this.sheetName);
  if (!sheet) {
    throw new Error(
      'Sheet "' + this.sheetName + '" not found. Did OnInstall.setupSpreadsheet() run?'
    );
  }
  return sheet;
};

BaseRepository.prototype._headers = function () {
  if (this._headerCache) return this._headerCache;
  const sheet = this._sheet();
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) {
    this._headerCache = this.columns.slice();
    return this._headerCache;
  }
  const row = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  this._headerCache = row.map(function (c) {
    return String(c);
  });
  return this._headerCache;
};

BaseRepository.prototype._rowToObject = function (row, headers) {
  const obj = {};
  for (let i = 0; i < headers.length; i++) {
    const v = row[i];
    // Google Sheets auto-parses date-like strings ("2025-06-01", ISO stamps,
    // etc.) into JavaScript Date objects on read. Date instances are illegal
    // return values for google.script.run and cause the transport to silently
    // return null ("No response."). Normalize every date cell to an ISO string
    // here so callers — and, ultimately, the client — always see a string.
    obj[headers[i]] = v instanceof Date ? v.toISOString() : v;
  }
  return this.postDeserialize(obj);
};

BaseRepository.prototype._objectToRow = function (obj, headers) {
  return headers.map(function (h) {
    const v = obj[h];
    if (v === undefined || v === null) return '';
    if (v instanceof Date) return v.toISOString();
    return v;
  });
};

/** Override point: convert stringified JSON columns, coerce types, etc. */
BaseRepository.prototype.postDeserialize = function (obj) {
  return obj;
};

/** Override point: last-mile field massage before an insert (e.g. compute derived fields). */
BaseRepository.prototype.beforeInsert = function (obj) {
  return obj;
};

/** Override point: last-mile field massage before an update. */
BaseRepository.prototype.beforeUpdate = function (patch, existing) {
  return patch;
};

BaseRepository.prototype.afterInsert = function (_record) {};
BaseRepository.prototype.afterUpdate = function (_record, _oldRecord) {};
BaseRepository.prototype.afterDelete = function (_record) {};

/**
 * Return all rows as objects. Excludes soft-deleted by default.
 * @param {{includeDeleted?: boolean}=} opts
 */
BaseRepository.prototype.findAll = function (opts) {
  const includeDeleted = opts && opts.includeDeleted;
  const sheet = this._sheet();
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2) return [];
  const headers = this._headers();
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const self = this;
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const obj = self._rowToObject(rows[i], headers);
    if (!includeDeleted && obj.isDeleted === true) continue;
    if (obj.id === '' || obj.id === null || obj.id === undefined) continue;
    out.push(obj);
  }
  return out;
};

/** Linear scan by id. Callers that need O(1) lookups should cache in the service. */
BaseRepository.prototype.findById = function (id, opts) {
  if (!id) return null;
  const all = this.findAll(opts);
  for (let i = 0; i < all.length; i++) {
    if (all[i].id === id) return all[i];
  }
  return null;
};

BaseRepository.prototype.findBy = function (predicate, opts) {
  return this.findAll(opts).filter(predicate);
};

BaseRepository.prototype.findOneBy = function (predicate, opts) {
  const rows = this.findAll(opts);
  for (let i = 0; i < rows.length; i++) {
    if (predicate(rows[i])) return rows[i];
  }
  return null;
};

BaseRepository.prototype.count = function (opts) {
  return this.findAll(opts).length;
};

/**
 * Insert a new record. Fills in id, audit fields, isDeleted.
 * Caller must run this inside LockHelper.withLock.
 *
 * @param {Object} data Field values (may omit id/audit fields).
 * @param {{userId: string}} ctx
 * @returns {Object} inserted record
 */
BaseRepository.prototype.insert = function (data, ctx) {
  if (!ctx || !ctx.userId) throw new Error('insert() requires ctx.userId');
  const headers = this._headers();
  const now = DateUtil.nowIso();
  const record = Object.assign({}, data, {
    id: data.id || IdGenerator.generate(this.idPrefix),
    createdAt: now,
    createdBy: ctx.userId,
    updatedAt: now,
    updatedBy: ctx.userId,
    isDeleted: false,
  });
  const massaged = this.beforeInsert(record);
  const row = this._objectToRow(massaged, headers);
  this._sheet().appendRow(row);
  this.afterInsert(massaged);
  return massaged;
};

/**
 * Bulk-insert. Same rules as insert() but writes in a single setValues() call.
 * @param {Object[]} records
 * @param {{userId: string}} ctx
 */
BaseRepository.prototype.insertMany = function (records, ctx) {
  if (!records || !records.length) return [];
  if (!ctx || !ctx.userId) throw new Error('insertMany() requires ctx.userId');
  const headers = this._headers();
  const now = DateUtil.nowIso();
  const self = this;
  const massaged = records.map(function (data) {
    return self.beforeInsert(
      Object.assign({}, data, {
        id: data.id || IdGenerator.generate(self.idPrefix),
        createdAt: now,
        createdBy: ctx.userId,
        updatedAt: now,
        updatedBy: ctx.userId,
        isDeleted: false,
      })
    );
  });
  const rows = massaged.map(function (r) {
    return self._objectToRow(r, headers);
  });
  const sheet = this._sheet();
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
  massaged.forEach(function (r) {
    self.afterInsert(r);
  });
  return massaged;
};

/**
 * Update a record by id, merging `patch` into the existing row. Caller runs
 * this inside LockHelper.withLock. Returns { oldRecord, newRecord }.
 */
BaseRepository.prototype.update = function (id, patch, ctx) {
  if (!id) throw ValidationError('update() requires an id.');
  if (!ctx || !ctx.userId) throw new Error('update() requires ctx.userId');

  const headers = this._headers();
  const sheet = this._sheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw NotFoundError(this.sheetName, id);

  const range = sheet.getRange(2, 1, lastRow - 1, headers.length);
  const values = range.getValues();
  const self = this;

  for (let i = 0; i < values.length; i++) {
    const obj = self._rowToObject(values[i], headers);
    if (obj.id !== id) continue;

    if (patch.id && patch.id !== id) {
      throw ValidationError('id is immutable.');
    }

    const oldRecord = Object.assign({}, obj);
    const massagedPatch = this.beforeUpdate(patch, oldRecord);
    const merged = Object.assign({}, obj, massagedPatch, {
      updatedAt: DateUtil.nowIso(),
      updatedBy: ctx.userId,
    });
    // preserve immutable fields
    merged.id = oldRecord.id;
    merged.createdAt = oldRecord.createdAt;
    merged.createdBy = oldRecord.createdBy;

    const newRow = self._objectToRow(merged, headers);
    range.offset(i, 0, 1, headers.length).setValues([newRow]);
    self.afterUpdate(merged, oldRecord);
    return { oldRecord: oldRecord, newRecord: merged };
  }

  throw NotFoundError(this.sheetName, id);
};

/** Soft delete — sets isDeleted = true. */
BaseRepository.prototype.softDelete = function (id, ctx) {
  const result = this.update(id, { isDeleted: true }, ctx);
  this.afterDelete(result.newRecord);
  return result.newRecord;
};

/** Restore a soft-deleted record. */
BaseRepository.prototype.restore = function (id, ctx) {
  const result = this.update(id, { isDeleted: false }, ctx);
  return result.newRecord;
};

/** Hard delete — physically removes the row. Use with extreme care. */
BaseRepository.prototype.hardDelete = function (id) {
  const headers = this._headers();
  const sheet = this._sheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) throw NotFoundError(this.sheetName, id);
  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (values[i][0] === id) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  throw NotFoundError(this.sheetName, id);
};

/**
 * Reset the header cache (call after schema/setup changes).
 */
BaseRepository.prototype.invalidateHeaders = function () {
  this._headerCache = null;
};
