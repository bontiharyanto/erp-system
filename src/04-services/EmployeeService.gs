/**
 * EmployeeService — the primary write and query surface for employees.
 *
 * Enforces:
 *   - RBAC via PermissionService (resource='employee'); scope respected on
 *     the read path for PM/SUPERVISOR who can only see their team.
 *   - Referential integrity against Departments and Positions on writes.
 *   - Optional Drive folder auto-creation on first insert (best-effort;
 *     failure is logged but does not block the create).
 *   - Audit logging on every mutation.
 *
 * NB: "team" scope in Phase 1b is best-effort — until the Assignment
 * module (Phase 1d) exists, we treat "team" as "read all" for now. When
 * assignments arrive, we'll gate `list()` further.
 */

const EmployeeService = (function () {
  function _expand(record, options) {
    if (!record) return record;
    const dept = record.departmentId ? DepartmentRepository.findById(record.departmentId) : null;
    const pos = record.positionId ? PositionRepository.findById(record.positionId) : null;
    return Object.assign({}, record, {
      fullName: [record.firstName, record.lastName].filter(Boolean).join(' '),
      departmentName: dept ? dept.name : null,
      departmentCode: dept ? dept.code : null,
      positionName: pos ? pos.name : null,
      positionLevel: pos ? pos.level : null,
      // Derived helper for the UI list/detail views. Populated for any
      // non-Permanent row that carries an endDate (Contract / Probation /
      // Intern). Permanent rows and rows without endDate get null.
      daysUntilContractEnd: _computeDaysUntilContractEnd(record),
      driveFolderUrl: options && options.includeDriveUrl && record.driveFolderId
        ? DriveHelper.fileUrl(record.driveFolderId) : null,
    });
  }

  /**
   * Returns the number of whole days between today and record.endDate,
   * anchored to midnight in the script's timezone so DST transitions
   * don't shift the answer by a day. null when the row is Permanent,
   * has no endDate, or the endDate is unparseable.
   */
  function _computeDaysUntilContractEnd(record) {
    if (!record) return null;
    if (record.employmentStatus === EMPLOYMENT_STATUS.PERMANENT) return null;
    if (!record.endDate) return null;
    const t = Date.parse(String(record.endDate));
    if (isNaN(t)) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(t);
    const endMidnight = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    return Math.round((endMidnight.getTime() - today.getTime()) / 86400000);
  }

  function list(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'read', 'own');
    const q = (payload && payload.query) || '';
    const rows = q ? EmployeeRepository.search(q) : EmployeeRepository.findAll();
    // Defense-in-depth: apply scope filter first.
    let filtered = ScopeService.scopeRows(rows, ctx, 'employee');
    if (payload && payload.departmentId) {
      filtered = filtered.filter(function (e) { return e.departmentId === payload.departmentId; });
    }
    if (payload && payload.positionId) {
      filtered = filtered.filter(function (e) { return e.positionId === payload.positionId; });
    }
    if (payload && payload.availabilityStatus) {
      filtered = filtered.filter(function (e) { return e.availabilityStatus === payload.availabilityStatus; });
    }
    if (payload && payload.employmentStatus) {
      filtered = filtered.filter(function (e) { return e.employmentStatus === payload.employmentStatus; });
    }
    // Phase 2g — Advanced Filter builder (AND with the simple filters).
    if (payload && payload.advancedFilter) {
      filtered = FilterEngine.apply(filtered, payload.advancedFilter, 'employee');
    }
    // Sort by joinDate descending (newest first) then last name.
    filtered.sort(function (a, b) {
      const jd = String(b.joinDate || '').localeCompare(String(a.joinDate || ''));
      if (jd !== 0) return jd;
      return String(a.lastName || '').localeCompare(String(b.lastName || ''));
    });
    const expanded = filtered.map(function (e) { return _expand(e, {}); });
    return Response.ok(expanded);
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = EmployeeRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Employee', payload.id);
    // Scope check — team users see employees on their visible projects,
    // 'own' users see only themselves. Handled uniformly via ScopeService.
    ScopeService.requireRowVisible(rec, ctx, 'employee');
    return Response.ok(_expand(rec, { includeDriveUrl: true }));
  }

  function _assertRelationsExist(payload) {
    if (payload.departmentId && !DepartmentRepository.findById(payload.departmentId)) {
      throw ValidationError('Invalid department.', { departmentId: 'Department does not exist.' });
    }
    if (payload.positionId && !PositionRepository.findById(payload.positionId)) {
      throw ValidationError('Invalid position.', { positionId: 'Position does not exist.' });
    }
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'create', 'all');
    EmployeeValidator.validateCreate(payload);
    _assertRelationsExist(payload);
    // Belt-and-braces normalisation. endDate + reminder-state are only
    // meaningful for non-Permanent rows (Contract / Probation / Intern).
    // If the caller sent them on a Permanent row (e.g. Import with stale
    // data), scrub them so the reminder sweep never targets a permanent
    // employee.
    if (payload.employmentStatus === EMPLOYMENT_STATUS.PERMANENT) {
      payload = Object.assign({}, payload, { endDate: '', contractReminderState: '' });
    }
    return LockHelper.withLock(function () {
      const rec = EmployeeRepository.insert(payload, ctx);

      // Best-effort Drive folder creation. If it fails, log and continue —
      // the folder can be lazily created on first file upload later.
      let folderId = null;
      try {
        const folder = DriveHelper.createEmployeeFolder(rec.employeeNumber);
        folderId = folder.getId();
        EmployeeRepository.update(rec.id, { driveFolderId: folderId }, ctx);
      } catch (e) {
        Log.warn('employee.drive_folder_failed', { employeeId: rec.id, error: String(e) });
      }

      const stored = folderId
        ? Object.assign({}, rec, { driveFolderId: folderId })
        : rec;

      AuditService.log(
        { action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.EMPLOYEE, entityId: rec.id, newValue: stored },
        ctx
      );
      return Response.ok(_expand(stored, { includeDriveUrl: true }));
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    EmployeeValidator.validateUpdate(payload);
    _assertRelationsExist(payload);
    let { id, ...patch } = payload;
    // If the caller flips this row to Permanent, endDate + reminder-state
    // are no longer meaningful — clear them explicitly so the sweep
    // never targets a Permanent employee just because they used to be
    // on a fixed-term arrangement. All other non-Permanent statuses
    // (Contract / Probation / Intern) preserve their endDate.
    if ('employmentStatus' in patch
        && patch.employmentStatus === EMPLOYMENT_STATUS.PERMANENT) {
      patch = Object.assign({}, patch, { endDate: '', contractReminderState: '' });
    }
    return LockHelper.withLock(function () {
      const result = EmployeeRepository.update(id, patch, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.EMPLOYEE, entityId: id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      return Response.ok(_expand(result.newRecord, { includeDriveUrl: true }));
    });
  }

  /**
   * Update availability status only (lightweight, used by "Set to Busy"
   * quick actions). Kept separate so future workflows (auto-flip on
   * assignment) don't need to permission-check `update` on the whole
   * record.
   */
  function setAvailability(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    ValidatorUtil.assert(
      {
        id: [ValidatorUtil.R.required(), ValidatorUtil.R.string()],
        availabilityStatus: [
          ValidatorUtil.R.required(),
          ValidatorUtil.R.enum(enumValues(AVAILABILITY_STATUS)),
        ],
      },
      payload
    );
    return LockHelper.withLock(function () {
      const result = EmployeeRepository.update(
        payload.id,
        { availabilityStatus: payload.availabilityStatus },
        ctx
      );
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.EMPLOYEE,
          entityId: payload.id,
          oldValue: { availabilityStatus: result.oldRecord.availabilityStatus },
          newValue: { availabilityStatus: result.newRecord.availabilityStatus },
        },
        ctx
      );
      return Response.ok(_expand(result.newRecord, {}));
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'delete', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      // If a user account references this employee, sever the link first so
      // login continues to work under the admin's control.
      const linkedUser = UserRepository.findAll().find(function (u) {
        return u.employeeId === payload.id;
      });
      if (linkedUser) {
        UserRepository.update(linkedUser.id, { employeeId: '' }, ctx);
      }
      const rec = EmployeeRepository.softDelete(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.DELETE, module: AUDIT_MODULE.EMPLOYEE, entityId: payload.id, oldValue: rec },
        ctx
      );
      return Response.ok({ ok: true });
    });
  }

  function restore(payload, ctx) {
    PermissionService.require(ctx, 'employee', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = EmployeeRepository.restore(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.EMPLOYEE, entityId: payload.id, newValue: { isDeleted: false } },
        ctx
      );
      return Response.ok(_expand(rec, {}));
    });
  }

  /**
   * Phase 3i — PM handover support.
   *
   * List active employees whose linked user account has roleCode='PM'
   * (Manager On-site). Used to populate the "incoming PM" dropdown in
   * the Handover modal so admins can only pick people who actually have
   * a PM login. Optionally excludes an employeeId (the outgoing PM) so
   * they don't appear as a handover target.
   *
   * Access: `project.handover:all` — the same permission that gates the
   * handover itself, so we don't leak a directory of PMs to callers who
   * couldn't act on it anyway.
   */
  function listPmCandidates(payload, ctx) {
    PermissionService.require(ctx, 'project', 'handover', 'all');
    const excludeId = (payload && payload.excludeEmployeeId) || '';
    const pmRole = RoleRepository.findByCode('PM');
    if (!pmRole) return Response.ok([]);
    const pmUsers = UserRepository.findAll().filter(function (u) {
      return u.roleId === pmRole.id
        && u.status === USER_STATUS.ACTIVE
        && !u.isDeleted
        && u.employeeId;
    });
    const employees = pmUsers
      .map(function (u) { return EmployeeRepository.findById(u.employeeId); })
      .filter(function (e) {
        return e && !e.isDeleted && e.id !== excludeId;
      })
      .map(function (e) {
        return {
          id: e.id,
          firstName: e.firstName || '',
          lastName: e.lastName || '',
          email: e.email || '',
          employeeNumber: e.employeeNumber || '',
        };
      })
      .sort(function (a, b) {
        const na = (a.firstName + ' ' + a.lastName).trim().toLowerCase();
        const nb = (b.firstName + ' ' + b.lastName).trim().toLowerCase();
        return na < nb ? -1 : na > nb ? 1 : 0;
      });
    return Response.ok(employees);
  }

  return {
    list: list,
    get: get,
    create: create,
    update: update,
    setAvailability: setAvailability,
    remove: remove,
    restore: restore,
    listPmCandidates: listPmCandidates,
  };
})();
