/**
 * TimesheetEntryRepository — per-day timesheet lines (Phase 3a).
 *
 * One row per (timesheetId, date, projectId?, milestoneId?). Multiple
 * entries per day are allowed (e.g. 4h on Project A + 4h on Project B).
 * `employeeId` is denormalised so the sheet can be scope-filtered
 * directly without joining the parent header.
 *
 * The writer path is always `TimesheetService.saveEntries` which
 * treats the entry list as a full-replace within a week: we blow away
 * every existing entry for that timesheet and re-insert. This keeps
 * the client simple (send the whole grid) at the cost of one extra
 * write per save. Because a week has ≤ 7 × ~5 entries in practice,
 * the tradeoff is fine.
 */

const TimesheetEntryRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.TIMESHEET_ENTRIES,
    idPrefix: ID_PREFIX.TIMESHEET_ENTRY,
    columns: [
      'id', 'timesheetId', 'employeeId',
      'date', 'projectId', 'milestoneId',
      'hours', 'billable', 'description',
    ],
  });

  const CACHE_KEY_BY_TS = function (tsId) { return 'tse:byTs:' + tsId; };

  function findAll(opts) { return base.findAll(opts); }

  function findByTimesheet(timesheetId) {
    if (!timesheetId) return [];
    const key = CACHE_KEY_BY_TS(timesheetId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (r) { return r.timesheetId === timesheetId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByEmployee(employeeId) {
    if (!employeeId) return [];
    return base.findBy(function (r) { return r.employeeId === employeeId; });
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    return base.findBy(function (r) { return r.projectId === projectId; });
  }

  /**
   * All entries whose parent timesheet is in `timesheetIds`. Used by
   * `TimesheetService.get` to expand a header and by the daily lock
   * sweep to know which entries belong to a locked week.
   */
  function findByTimesheetIds(timesheetIds) {
    if (!timesheetIds || !timesheetIds.length) return [];
    const set = {};
    timesheetIds.forEach(function (id) { set[id] = true; });
    return base.findBy(function (r) { return !!set[r.timesheetId]; });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        hours: Number(data.hours) || 0,
        billable: data.billable === true || data.billable === 'true',
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function deleteByTimesheet(timesheetId, ctx) {
    const rows = base.findBy(function (r) { return r.timesheetId === timesheetId; });
    rows.forEach(function (row) { base.hardDelete(row.id, ctx); });
    CacheHelper.remove(CACHE_KEY_BY_TS(timesheetId));
    return rows.length;
  }

  function invalidate(record) {
    if (!record) return;
    if (record.timesheetId) CacheHelper.remove(CACHE_KEY_BY_TS(record.timesheetId));
  }

  return {
    findAll: findAll,
    findByTimesheet: findByTimesheet,
    findByEmployee: findByEmployee,
    findByProject: findByProject,
    findByTimesheetIds: findByTimesheetIds,
    insert: insert,
    deleteByTimesheet: deleteByTimesheet,
    invalidate: invalidate,
  };
})();
