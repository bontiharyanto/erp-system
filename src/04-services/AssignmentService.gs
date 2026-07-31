/**
 * AssignmentService.
 *
 * Responsibilities:
 *   - RBAC via PermissionService (resource = 'assignment')
 *   - Payload validation via AssignmentValidator (hard rules)
 *   - Cross-record soft warnings (allocation over 100%, overlapping
 *     assignments, out-of-project-window) — non-fatal, surfaced in
 *     `response.meta.warnings` so the UI can prompt the user without
 *     blocking them
 *   - Referential integrity: project + employee must exist and neither
 *     may be soft-deleted at the time of assignment
 *   - Lock-guarded writes + audit logging with a field diff
 *   - Workload report: aggregate active allocation per employee for a
 *     window, flagging anyone > 100%
 *
 * "Cancel" is a status transition, not a soft-delete — historical
 * assignments stay visible in by-employee / by-project lists so the audit
 * trail is preserved.
 */

const AssignmentService = (function () {
  function _assertRelationsExist(payload) {
    if (payload.projectId) {
      const project = ProjectRepository.findById(payload.projectId);
      if (!project) {
        throw ValidationError('Invalid project.', { projectId: 'Project does not exist.' });
      }
    }
    if (payload.employeeId) {
      const employee = EmployeeRepository.findById(payload.employeeId);
      if (!employee) {
        throw ValidationError('Invalid employee.', { employeeId: 'Employee does not exist.' });
      }
    }
  }

  function _expand(record, ctxCache) {
    if (!record) return record;
    ctxCache = ctxCache || {};
    ctxCache.projects = ctxCache.projects || {};
    ctxCache.employees = ctxCache.employees || {};

    const project = ctxCache.projects[record.projectId] ||
      (ctxCache.projects[record.projectId] = record.projectId ? ProjectRepository.findById(record.projectId) : null);
    const employee = ctxCache.employees[record.employeeId] ||
      (ctxCache.employees[record.employeeId] = record.employeeId ? EmployeeRepository.findById(record.employeeId) : null);

    return Object.assign({}, record, {
      projectName: project ? project.name : null,
      projectNumber: project ? project.projectNumber : null,
      projectStatus: project ? project.status : null,
      employeeName: employee
        ? [employee.firstName, employee.lastName].filter(Boolean).join(' ')
        : null,
      employeeNumber: employee ? employee.employeeNumber : null,
      employeeEmail: employee ? employee.email : null,
      employeeAvailabilityStatus: employee ? employee.availabilityStatus : null,
    });
  }

  function _diff(oldRec, newRec) {
    const out = {};
    const keys = new Set([].concat(Object.keys(oldRec || {}), Object.keys(newRec || {})));
    keys.forEach(function (k) {
      if (String(oldRec && oldRec[k]) !== String(newRec && newRec[k])) {
        out[k] = { from: oldRec ? oldRec[k] : null, to: newRec ? newRec[k] : null };
      }
    });
    return out;
  }

  /**
   * Cross-record soft warnings, surfaced in response meta so the client
   * can confirm rather than block on non-fatal issues.
   */
  function _softWarnings(payload, excludeAssignmentId) {
    const warnings = [];

    // Sum active allocation for this employee over the target window.
    const overlaps = AssignmentRepository.findActiveInRange(payload.startDate, payload.endDate)
      .filter(function (a) {
        return a.employeeId === payload.employeeId && a.id !== excludeAssignmentId;
      });
    const currentTotal = overlaps.reduce(function (s, a) {
      return s + (Number(a.allocationPercentage) || 0);
    }, 0);
    const proposed = Number(payload.allocationPercentage) || 0;
    if (currentTotal + proposed > 100) {
      warnings.push({
        code: 'ALLOCATION_OVER_100',
        message: 'This employee is already at ' + currentTotal + '% during that window. ' +
          'Adding ' + proposed + '% takes them to ' + (currentTotal + proposed) + '%.',
        currentTotal: currentTotal,
        proposed: proposed,
        overlappingAssignments: overlaps.map(function (a) {
          return { id: a.id, projectId: a.projectId, role: a.role, allocation: a.allocationPercentage };
        }),
      });
    }

    // Same employee + same project + same role in the same window? Almost
    // always a duplicate.
    const dupe = overlaps.find(function (a) {
      return a.projectId === payload.projectId && a.role === payload.role;
    });
    if (dupe) {
      warnings.push({
        code: 'DUPLICATE_ROLE',
        message: 'This employee already has an active ' + payload.role +
          ' assignment on this project (' + dupe.id + ').',
        conflictingAssignmentId: dupe.id,
      });
    }

    // Window outside the parent project's own start/end?
    const project = ProjectRepository.findById(payload.projectId);
    if (project && project.startDate && project.endDate) {
      if (String(payload.startDate) < String(project.startDate) ||
          String(payload.endDate) > String(project.endDate)) {
        warnings.push({
          code: 'OUTSIDE_PROJECT_WINDOW',
          message: 'Assignment window (' + payload.startDate + ' → ' + payload.endDate +
            ') falls outside the project window (' + project.startDate + ' → ' + project.endDate + ').',
        });
      }
    }

    // Single-project policy — for roles NOT in Config.MULTI_PROJECT_ROLES
    // (i.e. everyone except PM / OperationManager by default), warn if the
    // employee is already active on any other project in the overlap
    // window. Company practice is 1 project at a time for line staff, with
    // switching handled as an explicit action; this surfaces the conflict
    // so the caller can back out or knowingly override.
    const multiOk = (Config.MULTI_PROJECT_ROLES || []).indexOf(payload.role) !== -1;
    if (!multiOk) {
      const otherProjectActive = overlaps.filter(function (a) {
        return a.projectId !== payload.projectId;
      });
      if (otherProjectActive.length) {
        const conflicts = otherProjectActive.map(function (a) {
          const p = ProjectRepository.findById(a.projectId);
          return {
            id: a.id,
            projectId: a.projectId,
            projectName: p ? p.name : null,
            projectNumber: p ? p.projectNumber : null,
            role: a.role,
            startDate: a.startDate,
            endDate: a.endDate,
          };
        });
        warnings.push({
          code: 'SINGLE_PROJECT_VIOLATION',
          message: 'This employee is already on ' + conflicts.length +
            ' other active project' + (conflicts.length === 1 ? '' : 's') +
            ' in this window. Company policy is 1 project at a time for ' +
            payload.role + ' — cancel or complete the existing assignment ' +
            'first if you\'re transferring them.',
          role: payload.role,
          conflicts: conflicts,
        });
      }
    }

    return warnings;
  }

  // ---------------------------------------------------------------
  // Query routes
  // ---------------------------------------------------------------

  function list(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'read', 'own');
    payload = payload || {};

    let rows;
    if (payload.projectId) rows = AssignmentRepository.findByProject(payload.projectId);
    else if (payload.employeeId) rows = AssignmentRepository.findByEmployee(payload.employeeId);
    else rows = AssignmentRepository.findAll();

    // Defense-in-depth: filter to caller's scope BEFORE payload filters.
    rows = ScopeService.scopeRows(rows, ctx, 'assignment');

    if (payload.status) rows = rows.filter(function (a) { return a.assignmentStatus === payload.status; });
    if (payload.role) rows = rows.filter(function (a) { return a.role === payload.role; });
    if (payload.activeOnly) {
      rows = rows.filter(function (a) { return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE; });
    }

    const cache = {};
    return Response.ok(rows.map(function (r) { return _expand(r, cache); }));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = AssignmentRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Assignment', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'assignment');
    return Response.ok(_expand(rec, {}));
  }

  // ---------------------------------------------------------------
  // Write routes
  // ---------------------------------------------------------------

  function create(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'create', 'own');
    AssignmentValidator.validateCreate(payload);
    _assertRelationsExist(payload);
    const warnings = _softWarnings(payload, null);

    return LockHelper.withLock(function () {
      const rec = AssignmentRepository.insert(payload, ctx);
      AuditService.log(
        {
          action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.ASSIGNMENT,
          entityId: rec.id, newValue: rec,
        },
        ctx
      );
      return Response.ok(_expand(rec, {}), { warnings: warnings });
    });
  }

  /**
   * Bulk-create — assign N employees to one project in the same role /
   * dates / allocation in a single lock window. Great for staffing a team
   * in one click.
   */
  function createBulk(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'create', 'own');
    if (!payload || !Array.isArray(payload.employeeIds) || !payload.employeeIds.length) {
      throw ValidationError('At least one employeeId is required.');
    }
    if (!payload.projectId) throw ValidationError('projectId is required.');

    // Reuse the single-create validator per employee so the client gets
    // per-row errors mapped back cleanly.
    const shared = {
      projectId: payload.projectId,
      role: payload.role,
      assignmentStatus: payload.assignmentStatus || ASSIGNMENT_STATUS.ACTIVE,
      allocationPercentage: payload.allocationPercentage,
      startDate: payload.startDate,
      endDate: payload.endDate,
      remarks: payload.remarks || '',
    };
    payload.employeeIds.forEach(function (eid) {
      AssignmentValidator.validateCreate(Object.assign({}, shared, { employeeId: eid }));
    });
    _assertRelationsExist(Object.assign({}, shared, { employeeId: payload.employeeIds[0] }));

    // Collect warnings per-employee so the client can show a summary.
    const perEmployeeWarnings = {};
    payload.employeeIds.forEach(function (eid) {
      const w = _softWarnings(Object.assign({}, shared, { employeeId: eid }), null);
      if (w.length) perEmployeeWarnings[eid] = w;
    });

    return LockHelper.withLock(function () {
      const records = AssignmentRepository.insertMany(
        payload.employeeIds.map(function (eid) {
          return Object.assign({}, shared, { employeeId: eid });
        }),
        ctx
      );
      records.forEach(function (r) {
        AuditService.log(
          {
            action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.ASSIGNMENT,
            entityId: r.id, newValue: r,
          },
          ctx
        );
      });
      const cache = {};
      return Response.ok(
        records.map(function (r) { return _expand(r, cache); }),
        { warnings: perEmployeeWarnings }
      );
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    AssignmentValidator.validateUpdate(payload);
    _assertRelationsExist(payload);

    const { id, ...patch } = payload;
    const warnings = _softWarnings(
      Object.assign({}, AssignmentRepository.findById(id) || {}, patch),
      id
    );

    return LockHelper.withLock(function () {
      const result = AssignmentRepository.update(id, patch, ctx);
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.ASSIGNMENT,
          entityId: id,
          oldValue: result.oldRecord, newValue: result.newRecord,
          diff: _diff(result.oldRecord, result.newRecord),
        },
        ctx
      );
      return Response.ok(_expand(result.newRecord, {}), { warnings: warnings });
    });
  }

  function cancel(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'cancel', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const result = AssignmentRepository.update(payload.id, {
        assignmentStatus: ASSIGNMENT_STATUS.CANCELLED,
        remarks: payload.reason
          ? String(payload.reason).substring(0, 500)
          : (AssignmentRepository.findById(payload.id) || {}).remarks || '',
      }, ctx);
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.ASSIGNMENT,
          entityId: payload.id, oldValue: result.oldRecord, newValue: result.newRecord,
          reason: payload.reason || null,
        },
        ctx
      );
      return Response.ok(_expand(result.newRecord, {}));
    });
  }

  function complete(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const result = AssignmentRepository.update(payload.id, {
        assignmentStatus: ASSIGNMENT_STATUS.COMPLETED,
      }, ctx);
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.ASSIGNMENT,
          entityId: payload.id, oldValue: result.oldRecord, newValue: result.newRecord,
        },
        ctx
      );
      return Response.ok(_expand(result.newRecord, {}));
    });
  }

  // ---------------------------------------------------------------
  // Reports
  // ---------------------------------------------------------------

  /**
   * Aggregate active allocation per employee for a given window. Sorted by
   * total allocation desc; over-allocated employees (> 100%) are marked
   * `overAllocated: true` for the UI to flag.
   *
   * payload: { from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD' }
   *   Defaults to the current calendar month.
   */
  function workloadReport(payload, ctx) {
    PermissionService.require(ctx, 'assignment', 'read', 'all');
    payload = payload || {};
    const now = new Date();
    const defaultFrom = new Date(now.getFullYear(), now.getMonth(), 1)
      .toISOString().substring(0, 10);
    const defaultTo = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      .toISOString().substring(0, 10);
    const from = payload.from || defaultFrom;
    const to = payload.to || defaultTo;

    const active = AssignmentRepository.findActiveInRange(from, to);
    const byEmployee = {};
    active.forEach(function (a) {
      if (!a.employeeId) return;
      const bucket = byEmployee[a.employeeId] || (byEmployee[a.employeeId] = {
        employeeId: a.employeeId,
        totalAllocation: 0,
        assignments: [],
      });
      bucket.totalAllocation += Number(a.allocationPercentage) || 0;
      bucket.assignments.push(a);
    });

    // Expand employee info + project names once at the end.
    const employees = EmployeeRepository.findAll();
    const empIndex = {};
    employees.forEach(function (e) { empIndex[e.id] = e; });

    const rows = Object.keys(byEmployee).map(function (eid) {
      const b = byEmployee[eid];
      const e = empIndex[eid] || {};
      const projectCache = {};
      return {
        employeeId: eid,
        employeeName: [e.firstName, e.lastName].filter(Boolean).join(' ') || null,
        employeeNumber: e.employeeNumber || null,
        availabilityStatus: e.availabilityStatus || null,
        totalAllocation: Math.round(b.totalAllocation * 100) / 100,
        overAllocated: b.totalAllocation > 100,
        assignmentCount: b.assignments.length,
        assignments: b.assignments.map(function (a) {
          const p = projectCache[a.projectId] ||
            (projectCache[a.projectId] = ProjectRepository.findById(a.projectId));
          return {
            id: a.id,
            projectId: a.projectId,
            projectName: p ? p.name : null,
            projectNumber: p ? p.projectNumber : null,
            role: a.role,
            allocationPercentage: a.allocationPercentage,
            startDate: a.startDate,
            endDate: a.endDate,
          };
        }),
      };
    }).sort(function (a, b) { return b.totalAllocation - a.totalAllocation; });

    return Response.ok({
      window: { from: from, to: to },
      employees: rows,
      totals: {
        employeeCount: rows.length,
        overAllocatedCount: rows.filter(function (r) { return r.overAllocated; }).length,
      },
    });
  }

  return {
    list: list,
    get: get,
    create: create,
    createBulk: createBulk,
    update: update,
    cancel: cancel,
    complete: complete,
    workloadReport: workloadReport,
  };
})();
