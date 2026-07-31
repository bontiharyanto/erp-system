/**
 * ProjectService.
 *
 * Responsibilities:
 *   - RBAC via PermissionService (resource='project')
 *   - Payload validation via ProjectValidator
 *   - Referential integrity on client / manager references
 *   - Lock-guarded auto-generation of PRJ-YYYY-#### and Drive folders
 *   - `recomputeProgress` derives the project's `progress` percentage from
 *     milestone completion (weighted by milestone.weight, or evenly if all
 *     weights are 0). Called after every milestone mutation.
 *   - Status transitions: Draft → Active → OnHold/Completed/Cancelled
 *
 * All returned records are "expanded" with joined client/manager info so the
 * client rarely has to make follow-up lookups.
 */

const ProjectService = (function () {
  function _assertRelationsExist(payload) {
    if (payload.clientId && !ClientRepository.findById(payload.clientId)) {
      throw ValidationError('Invalid client.', { clientId: 'Client does not exist.' });
    }
    if (payload.managerId && !EmployeeRepository.findById(payload.managerId)) {
      throw ValidationError('Invalid manager.', { managerId: 'Employee does not exist.' });
    }
  }

  function _expand(record, options) {
    if (!record) return record;
    const client = record.clientId ? ClientRepository.findById(record.clientId) : null;
    const manager = record.managerId ? EmployeeRepository.findById(record.managerId) : null;
    const expanded = Object.assign({}, record, {
      clientName: client ? client.companyName : null,
      clientCode: client ? client.clientCode : null,
      managerName: manager
        ? [manager.firstName, manager.lastName].filter(Boolean).join(' ')
        : null,
      managerEmployeeNumber: manager ? manager.employeeNumber : null,
      driveFolderUrl:
        options && options.includeDriveUrl && record.driveFolderId
          ? DriveHelper.fileUrl(record.driveFolderId)
          : null,
    });
    // Milestones: caller may pre-supply counts (for list views) to avoid the
    // N+1 pattern of one findByProject per row. Detail views pass
    // includeMilestones:true to embed the full array.
    if (options && options.includeMilestones) {
      expanded.milestones = MilestoneRepository.findByProject(record.id);
      expanded.milestoneCount = expanded.milestones.length;
    } else if (options && options.milestoneCount != null) {
      expanded.milestoneCount = options.milestoneCount;
    } else {
      expanded.milestoneCount = MilestoneRepository.findByProject(record.id).length;
    }
    return expanded;
  }

  function _countMilestonesByProject() {
    const all = MilestoneRepository.findAll();
    const map = {};
    for (let i = 0; i < all.length; i++) {
      const pid = all[i].projectId;
      if (!pid) continue;
      map[pid] = (map[pid] || 0) + 1;
    }
    return map;
  }

  function list(payload, ctx) {
    PermissionService.require(ctx, 'project', 'read', 'own');
    const q = (payload && payload.query) || '';
    let rows = q ? ProjectRepository.search(q) : ProjectRepository.findAll();

    // Defense-in-depth: filter to caller's effective scope BEFORE any
    // user-supplied filters. Prevents a curl/DevTools user from
    // over-fetching by simply omitting the filter payload.
    rows = ScopeService.scopeRows(rows, ctx, 'project');

    if (payload) {
      if (payload.clientId) rows = rows.filter(function (p) { return p.clientId === payload.clientId; });
      if (payload.managerId) rows = rows.filter(function (p) { return p.managerId === payload.managerId; });
      if (payload.status) rows = rows.filter(function (p) { return p.status === payload.status; });
      if (payload.priority) rows = rows.filter(function (p) { return p.priority === payload.priority; });
      if (payload.projectType) rows = rows.filter(function (p) { return p.projectType === payload.projectType; });

      // Phase 2g — Advanced Filter builder (AND with the simple filters).
      if (payload.advancedFilter) {
        rows = FilterEngine.apply(rows, payload.advancedFilter, 'project');
      }
    }

    rows.sort(function (a, b) {
      // Draft first (needs attention), then Active, then others; within a
      // bucket sort by startDate desc so newest is on top.
      const bucket = { Draft: 0, Active: 1, OnHold: 2, Completed: 3, Cancelled: 4 };
      const ba = bucket[a.status] != null ? bucket[a.status] : 5;
      const bb = bucket[b.status] != null ? bucket[b.status] : 5;
      if (ba !== bb) return ba - bb;
      return String(b.startDate || '').localeCompare(String(a.startDate || ''));
    });

    // One sheet read for all milestones, then O(1) lookup per project — avoids
    // the N+1 pattern of one findByProject per project row.
    const countByProject = _countMilestonesByProject();
    return Response.ok(rows.map(function (p) {
      return _expand(p, { milestoneCount: countByProject[p.id] || 0 });
    }));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'project', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = ProjectRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Project', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'project');
    return Response.ok(_expand(rec, { includeDriveUrl: true, includeMilestones: true }));
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'project', 'create', 'all');
    ProjectValidator.validateCreate(payload);
    _assertRelationsExist(payload);

    return LockHelper.withLock(function () {
      const rec = ProjectRepository.insert(payload, ctx);

      let folderId = null;
      try {
        const client = ClientRepository.findById(rec.clientId);
        const folder = DriveHelper.createProjectFolder(
          rec.projectNumber,
          rec.name,
          client ? client.companyName : null
        );
        folderId = folder.getId();
        ProjectRepository.update(rec.id, { driveFolderId: folderId }, ctx);
      } catch (e) {
        Log.warn('project.drive_folder_failed', { projectId: rec.id, error: String(e) });
      }

      // Optional inline milestones on create.
      let created = folderId ? Object.assign({}, rec, { driveFolderId: folderId }) : rec;
      if (Array.isArray(payload.milestones) && payload.milestones.length) {
        payload.milestones.forEach(function (m, idx) {
          MilestoneValidator.validateCreate(Object.assign({}, m, { projectId: rec.id }));
        });
        MilestoneRepository.insertMany(
          payload.milestones.map(function (m, idx) {
            return Object.assign({}, m, {
              projectId: rec.id,
              order: typeof m.order === 'number' ? m.order : idx + 1,
              status: m.status || MILESTONE_STATUS.PENDING,
              weight: Number(m.weight) || 0,
            });
          }),
          ctx
        );
        created = _recomputeAndPersist(rec.id, ctx) || created;
      }

      AuditService.log(
        { action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.PROJECT, entityId: rec.id, newValue: created },
        ctx
      );
      _syncCalendarBestEffort('project', function () {
        CalendarService.syncProject(created, ctx);
      });
      return Response.ok(_expand(created, { includeDriveUrl: true, includeMilestones: true }));
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'project', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    ProjectValidator.validateUpdate(payload);
    _assertRelationsExist(payload);

    const { id, milestones: _skip, ...patch } = payload;
    return LockHelper.withLock(function () {
      const result = ProjectRepository.update(id, patch, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.PROJECT, entityId: id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      _syncCalendarBestEffort('project', function () {
        CalendarService.syncProject(result.newRecord, ctx);
      });
      return Response.ok(_expand(result.newRecord, { includeDriveUrl: true, includeMilestones: true }));
    });
  }

  function setStatus(payload, ctx) {
    PermissionService.require(ctx, 'project', 'update', 'own');
    if (!payload || !payload.id || !payload.status) {
      throw ValidationError('id and status are required.');
    }
    if (enumValues(PROJECT_STATUS).indexOf(payload.status) === -1) {
      throw ValidationError('Invalid status.', { status: 'Unknown project status.' });
    }
    return LockHelper.withLock(function () {
      const result = ProjectRepository.update(payload.id, { status: payload.status }, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.PROJECT, entityId: payload.id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      _syncCalendarBestEffort('project', function () {
        CalendarService.syncProject(result.newRecord, ctx);
      });
      return Response.ok(_expand(result.newRecord, {}));
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'project', 'delete', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = ProjectRepository.softDelete(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.DELETE, module: AUDIT_MODULE.PROJECT, entityId: payload.id, oldValue: rec },
        ctx
      );
      _syncCalendarBestEffort('project.delete', function () {
        CalendarService.deleteProjectEvent(payload.id, ctx);
      });
      return Response.ok({ ok: true });
    });
  }

  function restore(payload, ctx) {
    PermissionService.require(ctx, 'project', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = ProjectRepository.restore(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.PROJECT, entityId: payload.id, newValue: rec },
        ctx
      );
      _syncCalendarBestEffort('project.restore', function () {
        CalendarService.syncProject(rec, ctx);
      });
      return Response.ok(_expand(rec, {}));
    });
  }

  /**
   * Phase 3i — PM handover.
   *
   * Atomically transfers project management from one employee to
   * another. In a single lock window:
   *   1. Complete every active ProjectManager assignment held by the
   *      outgoing employee on this project (endDate = effectiveDate-1).
   *   2. Insert a new active ProjectManager assignment for the incoming
   *      employee (startDate = effectiveDate, allocation copied from
   *      the outgoing assignment).
   *   3. Update `Project.managerId` = incoming employee.
   *   4. Emit a single HANDOVER audit event so both sides of the
   *      transition can be traced from one row.
   *   5. Fan out notifications to both parties + OM + Head of Ops.
   *
   * Open approvals do NOT need to be rewritten — the chain's PM step
   * resolves the approver dynamically via active PM assignments, so
   * they follow the ownership change automatically. If a submission is
   * caught mid-transition (both employees are momentarily active PMs),
   * the co-PM path in `ApprovalService._pmOrOmStep` routes it safely
   * to the OM step.
   *
   * Access: `project:handover:all` — granted to ADMIN and OM roles.
   */
  function handover(payload, ctx) {
    PermissionService.require(ctx, 'project', 'handover', 'all');
    if (!payload) throw ValidationError('Payload is required.');
    if (!payload.projectId) throw ValidationError('projectId is required.');
    if (!payload.fromEmployeeId) throw ValidationError('fromEmployeeId is required.');
    if (!payload.toEmployeeId) throw ValidationError('toEmployeeId is required.');
    if (payload.fromEmployeeId === payload.toEmployeeId) {
      throw ValidationError('Cannot handover to the same employee.');
    }

    const reason = String(payload.reason || '').trim().substring(0, 500);
    const effectiveDate = payload.effectiveDate
      ? DateUtil.formatDate(payload.effectiveDate)
      : DateUtil.todayIso();
    if (!effectiveDate) throw ValidationError('Invalid effectiveDate.');

    return LockHelper.withLock(function () {
      const project = ProjectRepository.findById(payload.projectId);
      if (!project) throw ValidationError('Project not found.');

      const fromEmp = EmployeeRepository.findById(payload.fromEmployeeId);
      const toEmp = EmployeeRepository.findById(payload.toEmployeeId);
      if (!fromEmp) throw ValidationError('Outgoing employee not found.');
      if (!toEmp) throw ValidationError('Incoming employee not found.');

      const projectAssignments = AssignmentRepository.findByProject(payload.projectId);
      const outgoing = projectAssignments.filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER
          && a.employeeId === payload.fromEmployeeId
          && !a.isDeleted;
      });
      if (outgoing.length === 0) {
        throw ValidationError('Outgoing employee is not an active PM on this project.',
          { fromEmployeeId: 'No active ProjectManager assignment.' });
      }

      const incomingConflict = projectAssignments.filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER
          && a.employeeId === payload.toEmployeeId
          && !a.isDeleted;
      });
      if (incomingConflict.length > 0) {
        throw ValidationError('Incoming employee is already an active PM on this project.',
          { toEmployeeId: 'Duplicate active assignment.' });
      }

      const endDate = DateUtil.formatDate(DateUtil.addDays(effectiveDate, -1));
      const fromLabel = [fromEmp.firstName, fromEmp.lastName].filter(Boolean).join(' ') || fromEmp.email || '';
      const toLabel = [toEmp.firstName, toEmp.lastName].filter(Boolean).join(' ') || toEmp.email || '';

      // Step 1 — complete outgoing assignment(s).
      const completed = outgoing.map(function (a) {
        const remarks = ('Handover to ' + toLabel + (reason ? ' — ' + reason : '')).substring(0, 500);
        const result = AssignmentRepository.update(a.id, {
          assignmentStatus: ASSIGNMENT_STATUS.COMPLETED,
          endDate: endDate,
          remarks: remarks,
        }, ctx);
        return result.newRecord;
      });

      // Step 2 — insert incoming assignment (mirror allocation of the
      // primary outgoing assignment; endDate defaults to project end
      // when the outgoing one had no explicit endDate).
      const primary = outgoing[0];
      const incomingRec = AssignmentRepository.insert({
        projectId: payload.projectId,
        employeeId: payload.toEmployeeId,
        role: ASSIGNMENT_ROLE.PROJECT_MANAGER,
        assignmentStatus: ASSIGNMENT_STATUS.ACTIVE,
        allocationPercentage: primary.allocationPercentage || 100,
        startDate: effectiveDate,
        endDate: primary.endDate || null,
        remarks: ('Handover from ' + fromLabel + (reason ? ' — ' + reason : '')).substring(0, 500),
      }, ctx);

      // Step 3 — update managerId on the project header.
      const projResult = ProjectRepository.update(payload.projectId, {
        managerId: payload.toEmployeeId,
      }, ctx);

      // Step 4 — single audit row spanning the whole handover.
      AuditService.log({
        action: AUDIT_ACTION.HANDOVER,
        module: AUDIT_MODULE.PROJECT,
        entityId: payload.projectId,
        reason: reason || null,
        oldValue: {
          projectId: payload.projectId,
          managerId: payload.fromEmployeeId,
          managerName: fromLabel,
          completedAssignmentIds: outgoing.map(function (a) { return a.id; }),
        },
        newValue: {
          projectId: payload.projectId,
          managerId: payload.toEmployeeId,
          managerName: toLabel,
          newAssignmentId: incomingRec.id,
          effectiveDate: effectiveDate,
        },
      }, ctx);

      // Step 5 — best-effort notifications.
      try {
        NotificationService.emitProjectHandover({
          project: projResult.newRecord,
          fromEmployee: fromEmp,
          toEmployee: toEmp,
          effectiveDate: effectiveDate,
          reason: reason,
          actor: ctx,
        });
      } catch (e) {
        try { Log.warn('project.handover.notify_failed', { error: String(e) }); } catch (_) {}
      }

      return Response.ok({
        project: _expand(projResult.newRecord, {}),
        completedAssignmentIds: completed.map(function (a) { return a.id; }),
        newAssignmentId: incomingRec.id,
        effectiveDate: effectiveDate,
        fromLabel: fromLabel,
        toLabel: toLabel,
      });
    });
  }

  /**
   * Any Calendar-sync side-effect must never fail the parent write.
   * CalendarService already swallows its own exceptions but we double-
   * belt-and-braces here so an unexpected TypeError (e.g. if the module
   * is temporarily missing) still cannot bubble up.
   */
  function _syncCalendarBestEffort(phase, fn) {
    try { fn(); }
    catch (e) {
      try { Log.warn('project.calendar_sync_failed', { phase: phase, error: String(e) }); }
      catch (_) { /* logging is best-effort too */ }
    }
  }

  /**
   * Recompute `project.progress` from milestone completion. If any milestone
   * has a non-zero weight, weighted average is used; otherwise simple average
   * over the count of Completed milestones.
   */
  function _recomputeAndPersist(projectId, ctx) {
    const milestones = MilestoneRepository.findByProject(projectId);
    if (!milestones.length) return null;
    const totalWeight = milestones.reduce(function (s, m) { return s + (Number(m.weight) || 0); }, 0);
    let progress;
    if (totalWeight > 0) {
      const done = milestones
        .filter(function (m) { return m.status === MILESTONE_STATUS.COMPLETED; })
        .reduce(function (s, m) { return s + (Number(m.weight) || 0); }, 0);
      progress = Math.round((done / totalWeight) * 100);
    } else {
      const done = milestones.filter(function (m) { return m.status === MILESTONE_STATUS.COMPLETED; }).length;
      progress = Math.round((done / milestones.length) * 100);
    }
    const result = ProjectRepository.update(projectId, { progress: progress }, ctx);
    return result.newRecord;
  }

  return {
    list: list,
    get: get,
    create: create,
    update: update,
    setStatus: setStatus,
    remove: remove,
    restore: restore,
    handover: handover,
    recomputeProgress: _recomputeAndPersist,
    _expand: _expand,
  };
})();
