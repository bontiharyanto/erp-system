/**
 * TimesheetService — weekly timesheet lifecycle (Phase 3a).
 *
 * State machine:
 *
 *   Draft ────► Submitted ────► Approved ────► Locked
 *      ▲            │
 *      └── Rejected ┘ (with reason; the employee edits and re-submits)
 *
 *   Locked is a bulk operation for month-end close (OM / Admin only).
 *
 * Approver semantics:
 *   - A user with `timesheet.approve` scope `all` (OM / Admin) can
 *     approve or reject any submitted timesheet.
 *   - A PM can approve/reject a submitted timesheet if they are the
 *     active `ProjectManager` on any project referenced by the week's
 *     entries.
 *   - If a week has zero entries with a projectId (internal-only
 *     week), only scope-`all` approvers can act.
 *
 * Notifications:
 *   - `submit`  → approvers (all PMs whose projects appear in the week +
 *                  all OM users as fallback).
 *   - `approve` → employee (the user tied to `employeeId`).
 *   - `reject`  → employee, includes the reason.
 *   - `lock`    → employee (audit-style notice).
 *   - Weekly reminder → all employees with a `Draft` timesheet for
 *     the closing week, fired from the daily sweep on the configured
 *     reminder day.
 *
 * The service is server-authoritative on totals (`totalHours`,
 * `totalBillableHours`) — every write recomputes them from entries.
 */

const TimesheetService = (function () {
  // Buckets used by _assertIn. Keep as freeze-lite maps for O(1) checks.
  const EDITABLE = { Draft: true, Rejected: true };
  const SUBMITTABLE = { Draft: true, Rejected: true };
  const APPROVABLE = { Submitted: true };
  const REJECTABLE = { Submitted: true };
  const LOCKABLE = { Approved: true };
  const UNLOCKABLE = { Locked: true };

  function _assertIn(bag, from, action) {
    if (!bag[from]) throw StateTransitionError(from, action, 'Timesheet');
  }

  // ---------- Helpers ----------

  function _cfg() { return Config.TIMESHEET; }

  function _isFeatureOn() {
    return !!(Config.FEATURES && Config.FEATURES.TIMESHEET);
  }

  function _requireFeature() {
    if (!_isFeatureOn()) {
      throw ValidationError('Timesheet feature is disabled.');
    }
  }

  /** Employee record for the given user's `ctx.employeeId`. */
  function _selfEmployee(ctx) {
    if (!ctx || !ctx.employeeId) return null;
    return EmployeeRepository.findById(ctx.employeeId);
  }

  function _isScopeAll(ctx, action) {
    return PermissionService.can(ctx, 'timesheet', action, 'all');
  }

  /**
   * Canonicalises a raw week-start ISO string. Returns the Monday
   * (or configured week start) as `yyyy-MM-dd`. Throws if the input
   * is invalid.
   */
  function _normalizeWeekStart(iso) {
    const cfg = _cfg();
    const d = DateUtil.parse(iso);
    if (!d) throw ValidationError('Invalid week start date.', { weekStartDate: 'Not a date.' });
    return DateUtil.formatDate(DateUtil.startOfWeek(d, cfg.WEEK_START));
  }

  function _weekEnd(iso) {
    const cfg = _cfg();
    return DateUtil.formatDate(DateUtil.endOfWeek(iso, cfg.WEEK_START));
  }

  /**
   * Builds the number `TS-{YYYY}-W{ww}-{seq}`. `seq` is derived by
   * counting existing timesheets whose `weekLabel` matches, +1.
   */
  function _nextNumber(weekLabel) {
    const year = weekLabel.split('-W')[0];
    const wk = weekLabel.split('-W')[1] || '00';
    const existing = TimesheetRepository.findAll().filter(function (r) {
      return r.weekLabel === weekLabel;
    });
    const seq = String(existing.length + 1).padStart(4, '0');
    return 'TS-' + year + '-W' + wk + '-' + seq;
  }

  /** Recomputes totalHours + totalBillableHours + primaryProjectId. */
  function _rollup(entries) {
    let total = 0;
    let billable = 0;
    const byProject = {};
    entries.forEach(function (e) {
      const h = Number(e.hours) || 0;
      total += h;
      if (e.billable) billable += h;
      const pid = e.projectId || '';
      byProject[pid] = (byProject[pid] || 0) + h;
    });
    let primary = '';
    let max = -1;
    Object.keys(byProject).forEach(function (pid) {
      if (pid && byProject[pid] > max) { max = byProject[pid]; primary = pid; }
    });
    return {
      totalHours: Math.round(total * 100) / 100,
      totalBillableHours: Math.round(billable * 100) / 100,
      primaryProjectId: primary,
    };
  }

  /** Distinct non-blank projectIds referenced by a set of entries. */
  function _projectIdsIn(entries) {
    const set = {};
    entries.forEach(function (e) { if (e.projectId) set[e.projectId] = true; });
    return Object.keys(set);
  }

  /**
   * User IDs of every active ProjectManager on the given projects.
   * Deduplicated. Used for `submit` notifications and for the "can PM
   * approve this?" check.
   */
  function _projectManagerUserIdsFor(projectIds) {
    if (!projectIds || !projectIds.length) return [];
    const seen = {};
    projectIds.forEach(function (pid) {
      const assignments = AssignmentRepository.findByProject(pid) || [];
      assignments.forEach(function (a) {
        if (a.assignmentStatus !== ASSIGNMENT_STATUS.ACTIVE) return;
        if (a.role !== ASSIGNMENT_ROLE.PROJECT_MANAGER) return;
        const emp = EmployeeRepository.findById(a.employeeId);
        if (!emp) return;
        const user = UserRepository.findByEmail(emp.email);
        if (user && !seen[user.id]) seen[user.id] = true;
      });
    });
    return Object.keys(seen);
  }

  function _omUserIds() {
    try {
      const role = RoleRepository.findByCode(ROLE_CODES.OM);
      if (!role) return [];
      return UserRepository.findAll()
        .filter(function (u) { return u.roleId === role.id && u.status === USER_STATUS.ACTIVE; })
        .map(function (u) { return u.id; });
    } catch (_e) { return []; }
  }

  function _isPmForRecord(record, ctx) {
    if (!ctx || !ctx.userId) return false;
    const projectIds = _projectIdsIn(TimesheetEntryRepository.findByTimesheet(record.id));
    const pmIds = _projectManagerUserIdsFor(projectIds);
    return pmIds.indexOf(ctx.userId) !== -1;
  }

  function _canAct(record, action, ctx) {
    if (_isScopeAll(ctx, action)) return true;
    if (action === 'approve' || action === 'reject') return _isPmForRecord(record, ctx);
    return false;
  }

  function _expand(record) {
    if (!record) return null;
    const entries = TimesheetEntryRepository.findByTimesheet(record.id);
    const employee = EmployeeRepository.findById(record.employeeId);
    return Object.assign({}, record, {
      entries: entries,
      employeeName: employee ? (employee.firstName + ' ' + employee.lastName).trim() : '',
      employeeNumber: employee ? employee.employeeNumber : '',
    });
  }

  // ---------- upsertWeek ----------

  /**
   * Creates or updates the header + entries for a given (employeeId,
   * weekStartDate). Employee callers may only touch their own week;
   * OM / Admin can touch anyone's.
   */
  function upsertWeek(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    TimesheetValidator.validateUpsertWeek(payload);

    return LockHelper.withLock(function () {
      const self = _selfEmployee(ctx);
      const targetEmployeeId = payload.employeeId || (self && self.id) || '';
      if (!targetEmployeeId) {
        throw ValidationError('Cannot resolve target employee.', { employeeId: 'Missing.' });
      }
      const isSelf = self && self.id === targetEmployeeId;

      if (isSelf) {
        PermissionService.require(ctx, 'timesheet',
          payload.id ? 'update' : 'create', 'own');
      } else {
        if (!_isScopeAll(ctx, 'update') && !_isScopeAll(ctx, 'create')) {
          throw PermissionError('You can only edit your own timesheets.');
        }
      }

      const weekStartIso = _normalizeWeekStart(payload.weekStartDate);
      const weekEndIso = _weekEnd(weekStartIso);
      const weekLabel = DateUtil.isoWeekLabel(weekStartIso);

      const entries = Array.isArray(payload.entries) ? payload.entries : [];
      TimesheetValidator.validateEntries(entries, weekStartIso);

      // Find or create the header.
      let record = TimesheetRepository.findByEmployeeAndWeek(targetEmployeeId, weekStartIso);
      const rollup = _rollup(entries);

      if (record) {
        _assertIn(EDITABLE, record.status, 'edit');
        const updated = TimesheetRepository.update(record.id, {
          notes: payload.notes || '',
          totalHours: rollup.totalHours,
          totalBillableHours: rollup.totalBillableHours,
          primaryProjectId: rollup.primaryProjectId || '',
          status: TIMESHEET_STATUS.DRAFT, // any edit resets any prior Rejected back to Draft
          rejectedAt: '',
          rejectedBy: '',
          rejectionReason: '',
        }, ctx);
        record = updated.newRecord;
      } else {
        const number = _nextNumber(weekLabel);
        record = TimesheetRepository.insert({
          number: number,
          employeeId: targetEmployeeId,
          weekStartDate: weekStartIso,
          weekEndDate: weekEndIso,
          weekLabel: weekLabel,
          status: TIMESHEET_STATUS.DRAFT,
          totalHours: rollup.totalHours,
          totalBillableHours: rollup.totalBillableHours,
          notes: payload.notes || '',
          primaryProjectId: rollup.primaryProjectId || '',
        }, ctx);
      }

      // Full-replace entries.
      TimesheetEntryRepository.deleteByTimesheet(record.id, ctx);
      entries.forEach(function (e) {
        TimesheetEntryRepository.insert({
          timesheetId: record.id,
          employeeId: targetEmployeeId,
          date: DateUtil.formatDate(DateUtil.parse(e.date)),
          projectId: e.projectId || '',
          milestoneId: e.milestoneId || '',
          hours: Number(e.hours) || 0,
          billable: e.billable === undefined ? _cfg().DEFAULT_BILLABLE : !!e.billable,
          description: e.description || '',
        }, ctx);
      });

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.TIMESHEET,
        entityId: record.id,
        newValue: {
          weekStartDate: weekStartIso,
          totalHours: rollup.totalHours,
          totalBillableHours: rollup.totalBillableHours,
          entryCount: entries.length,
        },
      }, ctx);

      return Response.ok(_expand(record));
    });
  }

  // ---------- submit ----------

  function submit(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (!payload || !payload.id) throw ValidationError('Timesheet id is required.');

    return LockHelper.withLock(function () {
      const record = TimesheetRepository.findById(payload.id);
      if (!record) throw NotFoundError('Timesheet', payload.id);
      _assertIn(SUBMITTABLE, record.status, 'submit');

      const self = _selfEmployee(ctx);
      const isSelf = self && self.id === record.employeeId;
      if (isSelf) {
        PermissionService.require(ctx, 'timesheet', 'submit', 'own');
      } else if (!_isScopeAll(ctx, 'submit')) {
        throw PermissionError('You can only submit your own timesheet.');
      }

      const entries = TimesheetEntryRepository.findByTimesheet(record.id);
      if (!entries.length) {
        throw ValidationError('Cannot submit an empty timesheet.', {
          entries: 'Add at least one entry before submitting.',
        });
      }

      const nowIso = DateUtil.nowIso();
      const updated = TimesheetRepository.update(record.id, {
        status: TIMESHEET_STATUS.SUBMITTED,
        submittedAt: nowIso,
        submittedBy: ctx.userId,
        rejectedAt: '',
        rejectedBy: '',
        rejectionReason: '',
      }, ctx);

      // Recipients: PMs of every project touched + OM users (fallback
      // so a week with zero project entries still has someone to
      // action it).
      const projectIds = _projectIdsIn(entries);
      const pmIds = _projectManagerUserIdsFor(projectIds);
      const omIds = _omUserIds();
      const recipientMap = {};
      pmIds.concat(omIds).forEach(function (id) { if (id !== ctx.userId) recipientMap[id] = true; });
      const recipients = Object.keys(recipientMap);

      try {
        NotificationService.emitTimesheetSubmitted(updated.newRecord, recipients, ctx);
      } catch (e) { Log.warn('timesheet.submit.notify_failed', { err: String(e) }); }

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.TIMESHEET,
        entityId: record.id,
        oldValue: { status: record.status },
        newValue: { status: TIMESHEET_STATUS.SUBMITTED, submittedAt: nowIso },
      }, ctx);

      return Response.ok(_expand(updated.newRecord));
    });
  }

  // ---------- approve ----------

  function approve(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (!payload || !payload.id) throw ValidationError('Timesheet id is required.');

    return LockHelper.withLock(function () {
      const record = TimesheetRepository.findById(payload.id);
      if (!record) throw NotFoundError('Timesheet', payload.id);
      _assertIn(APPROVABLE, record.status, 'approve');
      if (!_canAct(record, 'approve', ctx)) {
        throw PermissionError('You cannot approve this timesheet.');
      }

      const nowIso = DateUtil.nowIso();
      const updated = TimesheetRepository.update(record.id, {
        status: TIMESHEET_STATUS.APPROVED,
        approvedAt: nowIso,
        approvedBy: ctx.userId,
      }, ctx);

      // Recipient = the employee's user account.
      const emp = EmployeeRepository.findById(record.employeeId);
      const user = emp ? UserRepository.findByEmail(emp.email) : null;
      if (user) {
        try {
          NotificationService.emitTimesheetApproved(updated.newRecord, [user.id], ctx);
        } catch (e) { Log.warn('timesheet.approve.notify_failed', { err: String(e) }); }
      }

      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.TIMESHEET,
        entityId: record.id,
        oldValue: { status: record.status },
        newValue: { status: TIMESHEET_STATUS.APPROVED, approvedAt: nowIso },
      }, ctx);

      return Response.ok(_expand(updated.newRecord));
    });
  }

  // ---------- reject ----------

  function reject(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (!payload || !payload.id) throw ValidationError('Timesheet id is required.');
    TimesheetValidator.validateRejection(payload);

    return LockHelper.withLock(function () {
      const record = TimesheetRepository.findById(payload.id);
      if (!record) throw NotFoundError('Timesheet', payload.id);
      _assertIn(REJECTABLE, record.status, 'reject');
      if (!_canAct(record, 'reject', ctx)) {
        throw PermissionError('You cannot reject this timesheet.');
      }

      const nowIso = DateUtil.nowIso();
      const updated = TimesheetRepository.update(record.id, {
        status: TIMESHEET_STATUS.REJECTED,
        rejectedAt: nowIso,
        rejectedBy: ctx.userId,
        rejectionReason: payload.reason,
      }, ctx);

      const emp = EmployeeRepository.findById(record.employeeId);
      const user = emp ? UserRepository.findByEmail(emp.email) : null;
      if (user) {
        try {
          NotificationService.emitTimesheetRejected(updated.newRecord, [user.id], ctx, payload.reason);
        } catch (e) { Log.warn('timesheet.reject.notify_failed', { err: String(e) }); }
      }

      AuditService.log({
        action: AUDIT_ACTION.REJECT,
        module: AUDIT_MODULE.TIMESHEET,
        entityId: record.id,
        oldValue: { status: record.status },
        newValue: {
          status: TIMESHEET_STATUS.REJECTED,
          rejectedAt: nowIso,
          rejectionReason: payload.reason,
        },
      }, ctx);

      return Response.ok(_expand(updated.newRecord));
    });
  }

  // ---------- lock / unlock ----------

  function lock(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    TimesheetValidator.validateLockPayload(payload);
    PermissionService.require(ctx, 'timesheet', 'lock', 'all');

    return LockHelper.withLock(function () {
      const now = DateUtil.nowIso();
      const results = [];
      payload.ids.forEach(function (id) {
        const rec = TimesheetRepository.findById(id);
        if (!rec) { results.push({ id: id, ok: false, error: 'not-found' }); return; }
        if (!LOCKABLE[rec.status]) { results.push({ id: id, ok: false, error: 'invalid-state', status: rec.status }); return; }
        const updated = TimesheetRepository.update(id, {
          status: TIMESHEET_STATUS.LOCKED,
          lockedAt: now,
          lockedBy: ctx.userId,
        }, ctx);
        AuditService.log({
          action: AUDIT_ACTION.CLOSE,
          module: AUDIT_MODULE.TIMESHEET,
          entityId: id,
          oldValue: { status: rec.status },
          newValue: { status: TIMESHEET_STATUS.LOCKED, lockedAt: now },
        }, ctx);
        const emp = EmployeeRepository.findById(rec.employeeId);
        const user = emp ? UserRepository.findByEmail(emp.email) : null;
        if (user) {
          try {
            NotificationService.emitTimesheetLocked(updated.newRecord, [user.id], ctx);
          } catch (_e) {}
        }
        results.push({ id: id, ok: true });
      });
      return Response.ok({ results: results });
    });
  }

  function unlock(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    TimesheetValidator.validateLockPayload(payload);
    PermissionService.require(ctx, 'timesheet', 'unlock', 'all');

    return LockHelper.withLock(function () {
      const results = [];
      payload.ids.forEach(function (id) {
        const rec = TimesheetRepository.findById(id);
        if (!rec) { results.push({ id: id, ok: false, error: 'not-found' }); return; }
        if (!UNLOCKABLE[rec.status]) { results.push({ id: id, ok: false, error: 'invalid-state', status: rec.status }); return; }
        TimesheetRepository.update(id, {
          status: TIMESHEET_STATUS.APPROVED,
          lockedAt: '',
          lockedBy: '',
        }, ctx);
        AuditService.log({
          action: AUDIT_ACTION.REOPEN,
          module: AUDIT_MODULE.TIMESHEET,
          entityId: id,
          oldValue: { status: rec.status },
          newValue: { status: TIMESHEET_STATUS.APPROVED },
        }, ctx);
        results.push({ id: id, ok: true });
      });
      return Response.ok({ results: results });
    });
  }

  // ---------- read paths ----------

  function list(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    PermissionService.require(ctx, 'timesheet', 'read', 'own');
    const opts = payload || {};

    let rows = TimesheetRepository.findAll();

    // Scope filter.
    const self = _selfEmployee(ctx);
    const readAll = _isScopeAll(ctx, 'read');
    const readTeam = PermissionService.can(ctx, 'timesheet', 'read', 'team');

    let myProjectIds = null;
    if (!readAll && readTeam) {
      const active = AssignmentRepository.findByEmployee(self ? self.id : '')
        .filter(function (a) {
          return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
            && (a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER
              || a.role === ASSIGNMENT_ROLE.OPERATION_MANAGER);
        });
      myProjectIds = {};
      active.forEach(function (a) { myProjectIds[a.projectId] = true; });
    }

    rows = rows.filter(function (r) {
      if (readAll) return true;
      if (self && r.employeeId === self.id) return true;
      if (myProjectIds) {
        if (r.primaryProjectId && myProjectIds[r.primaryProjectId]) return true;
        // Fall back to entry lookup only if the primary is blank / not in scope.
        const entries = TimesheetEntryRepository.findByTimesheet(r.id);
        return entries.some(function (e) { return e.projectId && myProjectIds[e.projectId]; });
      }
      return false;
    });

    // Optional filters.
    if (opts.status) rows = rows.filter(function (r) { return r.status === opts.status; });
    if (opts.employeeId) rows = rows.filter(function (r) { return r.employeeId === opts.employeeId; });
    if (opts.weekStartDate) rows = rows.filter(function (r) { return r.weekStartDate === opts.weekStartDate; });
    if (opts.mine === true && self) {
      rows = rows.filter(function (r) { return r.employeeId === self.id; });
    }

    if (opts.awaitingMe === true) {
      // Restrict to timesheets currently Submitted AND that this user
      // can approve. Used by the Approval Inbox aggregator.
      rows = rows.filter(function (r) {
        if (r.status !== TIMESHEET_STATUS.SUBMITTED) return false;
        return _canAct(r, 'approve', ctx);
      });
    }

    rows.sort(function (a, b) {
      return String(b.weekStartDate).localeCompare(String(a.weekStartDate));
    });

    // Expand employee display fields but skip entries (list is heavy
    // enough already).
    const enriched = rows.map(function (r) {
      const emp = EmployeeRepository.findById(r.employeeId);
      return Object.assign({}, r, {
        employeeName: emp ? (emp.firstName + ' ' + emp.lastName).trim() : '',
        employeeNumber: emp ? emp.employeeNumber : '',
      });
    });

    return Response.ok({ rows: enriched });
  }

  function get(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (!payload || !payload.id) throw ValidationError('Timesheet id is required.');
    PermissionService.require(ctx, 'timesheet', 'read', 'own');
    const rec = TimesheetRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Timesheet', payload.id);
    // Ownership / scope check.
    const self = _selfEmployee(ctx);
    const readAll = _isScopeAll(ctx, 'read');
    if (!readAll && !(self && self.id === rec.employeeId) && !_canAct(rec, 'approve', ctx)) {
      throw PermissionError('You cannot view this timesheet.');
    }
    return Response.ok(_expand(rec));
  }

  /**
   * Convenience for the client: "load or create a Draft row for MY
   * current week". Returns the header + entries; no write happens
   * unless the caller subsequently sends `upsertWeek`.
   */
  function myCurrentWeek(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    PermissionService.require(ctx, 'timesheet', 'read', 'own');
    const self = _selfEmployee(ctx);
    if (!self) {
      throw ValidationError('Your user account is not linked to an employee record.',
        { employeeId: 'Missing.' });
    }
    const targetIso = payload && payload.weekStartDate
      ? _normalizeWeekStart(payload.weekStartDate)
      : _normalizeWeekStart(DateUtil.todayIso());
    const rec = TimesheetRepository.findByEmployeeAndWeek(self.id, targetIso);
    if (rec) return Response.ok(_expand(rec));
    // Return a "virtual draft" so the client can render an empty grid
    // without needing a save. Never persisted until upsertWeek is called.
    return Response.ok({
      id: '',
      number: '',
      employeeId: self.id,
      employeeName: (self.firstName + ' ' + self.lastName).trim(),
      employeeNumber: self.employeeNumber,
      weekStartDate: targetIso,
      weekEndDate: _weekEnd(targetIso),
      weekLabel: DateUtil.isoWeekLabel(targetIso),
      status: TIMESHEET_STATUS.DRAFT,
      totalHours: 0,
      totalBillableHours: 0,
      entries: [],
      notes: '',
      primaryProjectId: '',
    });
  }

  /** Dashboard stat card / analytics helper. Optional payload.window in days. */
  function stats(payload, ctx) {
    _requireFeature();
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    PermissionService.require(ctx, 'timesheet', 'read', 'own');
    const self = _selfEmployee(ctx);
    const readAll = _isScopeAll(ctx, 'read');
    const currentIso = _normalizeWeekStart(DateUtil.todayIso());
    const previousIso = DateUtil.formatDate(DateUtil.addDays(currentIso, -7));

    const rows = TimesheetRepository.findAll();
    const scoped = readAll ? rows : rows.filter(function (r) {
      return self && r.employeeId === self.id;
    });

    const currentDraft = scoped.filter(function (r) {
      return r.weekStartDate === currentIso && r.status === TIMESHEET_STATUS.DRAFT;
    });
    const currentSubmitted = scoped.filter(function (r) {
      return r.weekStartDate === currentIso && r.status === TIMESHEET_STATUS.SUBMITTED;
    });
    const currentApproved = scoped.filter(function (r) {
      return r.weekStartDate === currentIso && r.status === TIMESHEET_STATUS.APPROVED;
    });
    const pendingForMe = list({ awaitingMe: true }, ctx);
    const pendingCount = (pendingForMe && pendingForMe.data && pendingForMe.data.rows) ? pendingForMe.data.rows.length : 0;

    const previous = scoped.filter(function (r) { return r.weekStartDate === previousIso; });
    const previousHours = previous.reduce(function (sum, r) { return sum + (Number(r.totalHours) || 0); }, 0);
    const previousBillable = previous.reduce(function (sum, r) { return sum + (Number(r.totalBillableHours) || 0); }, 0);

    return Response.ok({
      currentWeek: currentIso,
      currentDraftCount: currentDraft.length,
      currentSubmittedCount: currentSubmitted.length,
      currentApprovedCount: currentApproved.length,
      pendingForMe: pendingCount,
      previousWeek: previousIso,
      previousHours: Math.round(previousHours * 100) / 100,
      previousBillableHours: Math.round(previousBillable * 100) / 100,
    });
  }

  // ---------- Reminder + auto-lock sweeps ----------

  /**
   * Sends a nag notification to every employee with a Draft timesheet
   * for the CURRENT closing week. Called from `runDailyReminders` on
   * the configured reminder day (default Friday).
   */
  function runWeeklyReminderSweep(bucket) {
    bucket = bucket || { checked: 0, reminded: 0, skipped: 0, errors: 0 };
    if (!_isFeatureOn()) { bucket.skipped++; return bucket; }
    const cfg = _cfg();
    if (!cfg.REMINDER_ENABLED) { bucket.skipped++; return bucket; }
    const today = new Date();
    if (today.getDay() !== cfg.REMINDER_DAY) { bucket.skipped++; return bucket; }
    if (today.getHours() < cfg.REMINDER_HOUR) { bucket.skipped++; return bucket; }

    const weekStartIso = _normalizeWeekStart(DateUtil.todayIso());
    const drafts = TimesheetRepository.findDraftsForWeek(weekStartIso);
    drafts.forEach(function (rec) {
      bucket.checked++;
      try {
        const emp = EmployeeRepository.findById(rec.employeeId);
        const user = emp ? UserRepository.findByEmail(emp.email) : null;
        if (!user) { bucket.skipped++; return; }
        NotificationService.emitTimesheetReminder(rec, [user.id]);
        bucket.reminded++;
      } catch (e) {
        bucket.errors++;
        Log.warn('timesheet.reminder.failed', { id: rec.id, err: String(e) });
      }
    });
    return bucket;
  }

  /**
   * Auto-lock sweep. Approved timesheets whose week ended more than
   * `Config.TIMESHEET.AUTO_LOCK_AFTER_DAYS` days ago are transitioned
   * to Locked. 0 (default) disables the sweep — orgs that prefer
   * manual month-end closing keep control of when the freeze happens.
   */
  function runAutoLockSweep(bucket) {
    bucket = bucket || { checked: 0, locked: 0, skipped: 0, errors: 0 };
    if (!_isFeatureOn()) { bucket.skipped++; return bucket; }
    const cfg = _cfg();
    if (!cfg.AUTO_LOCK_AFTER_DAYS || cfg.AUTO_LOCK_AFTER_DAYS <= 0) { bucket.skipped++; return bucket; }

    const cutoffDate = DateUtil.addDays(new Date(), -cfg.AUTO_LOCK_AFTER_DAYS);
    const cutoffIso = DateUtil.formatDate(cutoffDate);
    const candidates = TimesheetRepository.findApprovedOnOrBefore(cutoffIso);
    if (!candidates.length) { bucket.skipped++; return bucket; }
    const now = DateUtil.nowIso();
    LockHelper.withLock(function () {
      candidates.forEach(function (rec) {
        bucket.checked++;
        try {
          TimesheetRepository.update(rec.id, {
            status: TIMESHEET_STATUS.LOCKED,
            lockedAt: now,
            lockedBy: 'system',
          }, { userId: 'system' });
          AuditService.log({
            action: AUDIT_ACTION.CLOSE,
            module: AUDIT_MODULE.TIMESHEET,
            entityId: rec.id,
            oldValue: { status: rec.status },
            newValue: { status: TIMESHEET_STATUS.LOCKED, lockedAt: now, reason: 'auto-lock' },
          }, { userId: 'system' });
          bucket.locked++;
        } catch (e) {
          bucket.errors++;
          Log.warn('timesheet.autolock.failed', { id: rec.id, err: String(e) });
        }
      });
    });
    return bucket;
  }

  return {
    upsertWeek: upsertWeek,
    submit: submit,
    approve: approve,
    reject: reject,
    lock: lock,
    unlock: unlock,
    list: list,
    get: get,
    myCurrentWeek: myCurrentWeek,
    stats: stats,
    runWeeklyReminderSweep: runWeeklyReminderSweep,
    runAutoLockSweep: runAutoLockSweep,
  };
})();
