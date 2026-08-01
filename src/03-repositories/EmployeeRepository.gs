/**
 * Employee repository.
 *
 * The employee sheet is the largest master table (dozens to a few hundred
 * rows), so we do NOT cache the full list. Instead we cache by-id and
 * by-employeeNumber lookups on demand. Aggregate queries (findAll,
 * findByDepartment) go straight to the sheet.
 *
 * Skills and certificates are stored as JSON strings in single cells; the
 * repository transparently parses/stringifies them so callers work with
 * arrays.
 */

const EmployeeRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.EMPLOYEES,
    idPrefix: ID_PREFIX.EMPLOYEE,
    columns: [
      'id', 'employeeNumber', 'firstName', 'lastName', 'email', 'phone',
      'departmentId', 'positionId', 'joinDate',
      // Fixed-term fields. `endDate` is the end of the current
      // employment term (nullable — meaningful for every non-Permanent
      // status: Contract / Probation / Intern). `contractReminderState`
      // is a JSON blob maintained exclusively by ReminderService — it
      // records which offsets we've already notified for this row so
      // the sweep never double-fires on the same day even if it's
      // re-run manually.
      'endDate',
      'contractReminderState',
      'employmentStatus', 'availabilityStatus',
      'skills', 'certificates',
      'emergencyContactName', 'emergencyContactPhone',
      'driveFolderId', 'notes',
    ],
  });

  // Override postDeserialize so callers see skills/certificates as arrays,
  // not as raw JSON strings.
  base.postDeserialize = function (obj) {
    return Object.assign({}, obj, {
      skills: _parseJsonArray(obj.skills),
      certificates: _parseJsonArray(obj.certificates),
    });
  };

  // Before writes, serialize arrays back into JSON strings so the sheet
  // stores a stable cell format.
  base.beforeInsert = function (obj) {
    return _serializeJsonFields(obj);
  };
  base.beforeUpdate = function (patch, _existing) {
    return _serializeJsonFields(patch);
  };

  const CACHE_KEY_BY_ID = function (id) { return 'emp:byId:' + id; };
  const CACHE_KEY_BY_NUMBER = function (n) { return 'emp:byNumber:' + n; };
  const CACHE_KEY_BY_EMAIL = function (e) { return 'emp:byEmail:' + String(e).toLowerCase(); };

  function _parseJsonArray(v) {
    if (Array.isArray(v)) return v;
    if (!v) return [];
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
      // Legacy rows may store a comma-separated string; normalise.
      return String(v).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    }
  }

  function _serializeJsonFields(obj) {
    const out = Object.assign({}, obj);
    if (Object.prototype.hasOwnProperty.call(obj, 'skills')) {
      out.skills = JSON.stringify(_parseJsonArray(obj.skills));
    }
    if (Object.prototype.hasOwnProperty.call(obj, 'certificates')) {
      out.certificates = JSON.stringify(_parseJsonArray(obj.certificates));
    }
    return out;
  }

  function findAll(opts) {
    return base.findAll(opts);
  }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByNumber(employeeNumber) {
    if (!employeeNumber) return null;
    const key = CACHE_KEY_BY_NUMBER(employeeNumber);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rec = base.findOneBy(function (e) { return e.employeeNumber === employeeNumber; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByEmail(email) {
    if (!email) return null;
    const key = CACHE_KEY_BY_EMAIL(email);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const normalized = String(email).toLowerCase();
    const rec = base.findOneBy(function (e) {
      return String(e.email || '').toLowerCase() === normalized;
    });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByDepartment(departmentId) {
    return base.findBy(function (e) { return e.departmentId === departmentId; });
  }

  function findByPosition(positionId) {
    return base.findBy(function (e) { return e.positionId === positionId; });
  }

  function search(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return findAll();
    return findAll().filter(function (e) {
      const hay = [
        e.firstName, e.lastName, e.email, e.phone, e.employeeNumber,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  /**
   * Insert a new employee. Assigns employeeNumber via IdGenerator if not
   * supplied. Caller MUST run this inside LockHelper.withLock.
   */
  function insert(data, ctx) {
    if (data.email && findByEmail(data.email)) {
      throw ConflictError('An employee with this email already exists.', { email: data.email });
    }
    const employeeNumber = data.employeeNumber ||
      IdGenerator.nextSequential('EMPLOYEE', 'EMP-{year}-{seq:4}');
    if (data.employeeNumber && findByNumber(data.employeeNumber)) {
      throw ConflictError('An employee with this number already exists.', { employeeNumber: data.employeeNumber });
    }
    const record = base.insert(
      Object.assign({}, data, {
        employeeNumber: employeeNumber,
        email: data.email ? String(data.email).toLowerCase() : '',
        availabilityStatus: data.availabilityStatus || AVAILABILITY_STATUS.AVAILABLE,
        employmentStatus: data.employmentStatus || EMPLOYMENT_STATUS.PERMANENT,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    if (patch.email) {
      const existing = findByEmail(patch.email);
      if (existing && existing.id !== id) {
        throw ConflictError('An employee with this email already exists.', { email: patch.email });
      }
      patch = Object.assign({}, patch, { email: String(patch.email).toLowerCase() });
    }
    if (patch.employeeNumber) {
      const existing = findByNumber(patch.employeeNumber);
      if (existing && existing.id !== id) {
        throw ConflictError('An employee with this number already exists.', {
          employeeNumber: patch.employeeNumber,
        });
      }
    }
    const result = base.update(id, patch, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return result;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate(rec);
    return rec;
  }

  function restore(id, ctx) {
    const rec = base.restore(id, ctx);
    invalidate(rec);
    return rec;
  }

  function invalidate(record) {
    if (!record) return;
    CacheHelper.remove(CACHE_KEY_BY_ID(record.id));
    if (record.employeeNumber) CacheHelper.remove(CACHE_KEY_BY_NUMBER(record.employeeNumber));
    if (record.email) CacheHelper.remove(CACHE_KEY_BY_EMAIL(record.email));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByEmail: findByEmail,
    findByDepartment: findByDepartment,
    findByPosition: findByPosition,
    search: search,
    insert: insert,
    update: update,
    softDelete: softDelete,
    restore: restore,
    invalidate: invalidate,
  };
})();
