/**
 * Assignment repository.
 *
 * An "assignment" links one employee to one project in a specific role for a
 * specific date range and allocation percentage. Because the same employee
 * can be on many projects and the same project can have many employees in
 * many roles, this table grows fastest of any master table — we keep two
 * caches (by project, by employee) so the two dominant read patterns hit
 * memory instead of the sheet.
 *
 * Historical assignments (status = Completed / Cancelled / Suspended) are
 * never hard-deleted; the "cancel" action is a status transition, not a soft
 * delete, so the row stays visible in "Past assignments" views.
 */

const AssignmentRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.ASSIGNMENTS,
    idPrefix: ID_PREFIX.ASSIGNMENT,
    columns: [
      'id', 'projectId', 'employeeId', 'role', 'assignmentStatus',
      'allocationPercentage', 'startDate', 'endDate', 'remarks',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'asn:byId:' + id; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'asn:byProject:' + pid; };
  const CACHE_KEY_BY_EMPLOYEE = function (eid) { return 'asn:byEmployee:' + eid; };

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

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = CACHE_KEY_BY_PROJECT(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (a) { return a.projectId === projectId; })
      .sort(_sortByRoleThenStart);
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByEmployee(employeeId) {
    if (!employeeId) return [];
    const key = CACHE_KEY_BY_EMPLOYEE(employeeId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (a) { return a.employeeId === employeeId; })
      .sort(_sortByStartDesc);
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /**
   * Return the ACTIVE assignments overlapping [from, to]. Used by the
   * workload report and the overlap warning in the validator.
   */
  function findActiveInRange(from, to) {
    return findAll().filter(function (a) {
      if (a.assignmentStatus !== ASSIGNMENT_STATUS.ACTIVE) return false;
      return _rangesOverlap(a.startDate, a.endDate, from, to);
    });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        role: data.role,
        assignmentStatus: data.assignmentStatus || ASSIGNMENT_STATUS.ACTIVE,
        allocationPercentage: _clampAllocation(data.allocationPercentage),
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function insertMany(records, ctx) {
    const rows = base.insertMany(
      records.map(function (r) {
        return Object.assign({}, r, {
          assignmentStatus: r.assignmentStatus || ASSIGNMENT_STATUS.ACTIVE,
          allocationPercentage: _clampAllocation(r.allocationPercentage),
        });
      }),
      ctx
    );
    // Bulk-invalidate touched project/employee indices in one sweep.
    const projects = {};
    const employees = {};
    rows.forEach(function (r) {
      if (r.projectId) projects[r.projectId] = true;
      if (r.employeeId) employees[r.employeeId] = true;
    });
    Object.keys(projects).forEach(function (pid) { CacheHelper.remove(CACHE_KEY_BY_PROJECT(pid)); });
    Object.keys(employees).forEach(function (eid) { CacheHelper.remove(CACHE_KEY_BY_EMPLOYEE(eid)); });
    return rows;
  }

  function update(id, patch, ctx) {
    const scrubbed = Object.assign({}, patch);
    if (scrubbed.allocationPercentage != null) {
      scrubbed.allocationPercentage = _clampAllocation(scrubbed.allocationPercentage);
    }
    const result = base.update(id, scrubbed, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return result;
  }

  function invalidate(record) {
    if (!record) return;
    CacheHelper.remove(CACHE_KEY_BY_ID(record.id));
    if (record.projectId) CacheHelper.remove(CACHE_KEY_BY_PROJECT(record.projectId));
    if (record.employeeId) CacheHelper.remove(CACHE_KEY_BY_EMPLOYEE(record.employeeId));
  }

  function _clampAllocation(v) {
    const n = Number(v);
    if (isNaN(n)) return 0;
    if (n < 0) return 0;
    if (n > 100) return 100;
    return Math.round(n * 100) / 100;
  }

  function _sortByRoleThenStart(a, b) {
    const ra = String(a.role || ''); const rb = String(b.role || '');
    if (ra !== rb) return ra.localeCompare(rb);
    return String(a.startDate || '').localeCompare(String(b.startDate || ''));
  }

  function _sortByStartDesc(a, b) {
    return String(b.startDate || '').localeCompare(String(a.startDate || ''));
  }

  function _rangesOverlap(aStart, aEnd, bStart, bEnd) {
    if (!aStart || !aEnd || !bStart || !bEnd) return false;
    // Inclusive overlap at day precision.
    return !(String(aEnd) < String(bStart) || String(bEnd) < String(aStart));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByProject: findByProject,
    findByEmployee: findByEmployee,
    findActiveInRange: findActiveInRange,
    insert: insert,
    insertMany: insertMany,
    update: update,
    invalidate: invalidate,
  };
})();
