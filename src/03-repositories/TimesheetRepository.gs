/**
 * TimesheetRepository — weekly timesheet header (Phase 3a).
 *
 * One row per (employeeId, weekStartDate). The `TimesheetEntries` sheet
 * carries the per-day rows; totals here (`totalHours`,
 * `totalBillableHours`) are recomputed by `TimesheetService` on every
 * save and are the source of truth for dashboards.
 *
 * `number` follows `TS-{YYYY}-W{ww}-{seq}` (e.g. `TS-2026-W31-0001`).
 * The seq resets per week + is scoped to that week to keep the
 * identifier short and human-scannable.
 */

const TimesheetRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.TIMESHEETS,
    idPrefix: ID_PREFIX.TIMESHEET,
    columns: [
      'id', 'number',
      'employeeId',
      'weekStartDate', 'weekEndDate', 'weekLabel',
      'status',
      'totalHours', 'totalBillableHours',
      'notes',
      'primaryProjectId',
      'submittedAt', 'submittedBy',
      'approvedAt', 'approvedBy',
      'rejectedAt', 'rejectedBy', 'rejectionReason',
      'lockedAt', 'lockedBy',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'ts:byId:' + id; };
  const CACHE_KEY_BY_EMP_WEEK = function (empId, iso) {
    return 'ts:byEmpWeek:' + empId + ':' + iso;
  };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  /** Finds the timesheet header for an employee+week, or null. */
  function findByEmployeeAndWeek(employeeId, weekStartIso) {
    if (!employeeId || !weekStartIso) return null;
    const key = CACHE_KEY_BY_EMP_WEEK(employeeId, weekStartIso);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rec = base.findOneBy(function (r) {
      return r.employeeId === employeeId && r.weekStartDate === weekStartIso;
    });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByEmployee(employeeId) {
    if (!employeeId) return [];
    return base.findBy(function (r) { return r.employeeId === employeeId; });
  }

  /**
   * Returns all timesheets whose status is `Draft` for a given week —
   * used by the weekly reminder sweep to nag employees who haven't
   * submitted yet.
   */
  function findDraftsForWeek(weekStartIso) {
    return base.findBy(function (r) {
      return r.weekStartDate === weekStartIso && r.status === TIMESHEET_STATUS.DRAFT;
    });
  }

  /** All Submitted timesheets — the pool the approval inbox filters over. */
  function findSubmitted() {
    return base.findBy(function (r) { return r.status === TIMESHEET_STATUS.SUBMITTED; });
  }

  /** All Approved timesheets whose `weekEndDate` is on or before `cutoffIso`. */
  function findApprovedOnOrBefore(cutoffIso) {
    return base.findBy(function (r) {
      return r.status === TIMESHEET_STATUS.APPROVED
        && r.weekEndDate && r.weekEndDate <= cutoffIso;
    });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        status: data.status || TIMESHEET_STATUS.DRAFT,
        totalHours: Number(data.totalHours) || 0,
        totalBillableHours: Number(data.totalBillableHours) || 0,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.totalHours !== undefined) clean.totalHours = Number(clean.totalHours) || 0;
    if (clean.totalBillableHours !== undefined) clean.totalBillableHours = Number(clean.totalBillableHours) || 0;
    const result = base.update(id, clean, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return result;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate(rec);
    return rec;
  }

  function invalidate(record) {
    if (!record) return;
    CacheHelper.remove(CACHE_KEY_BY_ID(record.id));
    if (record.employeeId && record.weekStartDate) {
      CacheHelper.remove(CACHE_KEY_BY_EMP_WEEK(record.employeeId, record.weekStartDate));
    }
  }

  return {
    findAll: findAll,
    findById: findById,
    findByEmployeeAndWeek: findByEmployeeAndWeek,
    findByEmployee: findByEmployee,
    findDraftsForWeek: findDraftsForWeek,
    findSubmitted: findSubmitted,
    findApprovedOnOrBefore: findApprovedOnOrBefore,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
