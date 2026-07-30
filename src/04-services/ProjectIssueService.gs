/**
 * ProjectIssueService (Phase 2c) — orchestrates the issue lifecycle:
 *
 *   create/upsert → assign → start → resolve → close
 *                                      ↑         ↓
 *                                      └─ reopen ┘   ┌ escalate (any Open/InProgress)
 *
 * Public surface:
 *   list, get, upsert, assign, start, resolve, close, reopen,
 *   escalate, attach, removeAttachment, remove, listOpen
 *
 * State machine (mirrors the JSDoc block in Enums.gs):
 *   - Open        : entry state; can be reassigned freely.
 *   - InProgress  : the assignee is actively working; can be reverted
 *                   to Open with `assign()` (change assignee) or by
 *                   `reopen()` (only from Closed).
 *   - Resolved    : proposed fix awaiting verification. Reporter or PM
 *                   closes it, or reopens if the fix is wrong.
 *   - Closed      : terminal for this cycle; a Reopen resets to Open.
 *
 * `escalated` is orthogonal — driven by manual `escalate()` or the
 * daily SLA sweep in ReminderService. Reopening clears it so a
 * re-breach can re-fire.
 *
 * RBAC scope note:
 *   - Employee `scope=own` means "issues I reported or am assigned to".
 *   - PM/Supervisor `scope=team` means "issues on projects where I have
 *     an active assignment".
 *   - `scope=all` (Director/OM/Finance) is unrestricted.
 *   Enforcement happens in `_visibilityFilter()` for list/get and in
 *   dedicated ownership checks for the action verbs.
 */

const ProjectIssueService = (function () {

  // ---- state machine buckets ----
  const EDITABLE_HEADER = { Open: true, InProgress: true, Resolved: true };
  const ASSIGNABLE = { Open: true, InProgress: true, Resolved: true };
  const STARTABLE = { Open: true };
  const RESOLVABLE = { Open: true, InProgress: true };
  const CLOSABLE = { Resolved: true };
  const REOPENABLE = { Closed: true, Resolved: true };
  const ESCALATABLE = { Open: true, InProgress: true };
  const ATTACHABLE = { Open: true, InProgress: true, Resolved: true };
  const DELETABLE = { Open: true }; // hard-delete only before triage picks it up

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function _assertIn(bag, from, action) {
    if (!bag[from]) throw StateTransitionError(from, action, 'Issue');
  }

  function _resolveProject(projectId, milestoneId) {
    const project = ProjectRepository.findById(projectId);
    if (!project || project.isDeleted) {
      throw ValidationError('Invalid project.', { projectId: 'Not found or removed.' });
    }
    if (milestoneId) {
      const ms = MilestoneRepository.findById(milestoneId);
      if (!ms || ms.isDeleted) {
        throw ValidationError('Invalid milestone.', { milestoneId: 'Not found or removed.' });
      }
      if (ms.projectId !== projectId) {
        throw ValidationError('The milestone does not belong to the selected project.', {
          milestoneId: milestoneId,
          projectId: projectId,
        });
      }
    }
    return project;
  }

  function _resolveUserDisplay(userId) {
    if (!userId) return { name: null, email: null };
    if (userId === 'system') return { name: 'ERP System', email: null };
    const user = UserRepository.findById(userId);
    if (!user) return { name: null, email: null };
    const email = user.email || null;
    let name = null;
    if (user.employeeId) {
      const emp = EmployeeRepository.findById(user.employeeId);
      if (emp) name = [emp.firstName, emp.lastName].filter(Boolean).join(' ');
    }
    return { name: name || email, email: email };
  }

  function _expand(rec, opts) {
    if (!rec) return rec;
    const project = rec.projectId ? ProjectRepository.findById(rec.projectId) : null;
    const milestone = rec.milestoneId ? MilestoneRepository.findById(rec.milestoneId) : null;
    const reporter = _resolveUserDisplay(rec.reportedBy);
    const assignee = _resolveUserDisplay(rec.assignedTo);
    const resolver = _resolveUserDisplay(rec.resolvedBy);
    const closer = _resolveUserDisplay(rec.closedBy);
    const reopener = _resolveUserDisplay(rec.reopenedBy);
    const escalator = _resolveUserDisplay(rec.escalatedBy);
    const escalatedTo = _resolveUserDisplay(rec.escalatedTo);

    // Derived overdue-vs-SLA flag — computed on read, not stored (unlike
    // `escalated`, which is a persistent one-way flag written by
    // ReminderService).
    const slaByPriority = (Config.ISSUE && Config.ISSUE.SLA_DAYS_BY_PRIORITY) || {};
    const slaDays = slaByPriority[rec.priority || 'Medium'] || null;
    const now = Date.now();
    const reportedTs = rec.reportedAt ? Date.parse(rec.reportedAt) : NaN;
    const ageDays = !isNaN(reportedTs) ? Math.floor((now - reportedTs) / 86400000) : null;
    const openState = rec.status === ISSUE_STATUS.OPEN || rec.status === ISSUE_STATUS.IN_PROGRESS;
    const isBreachingSla = openState && slaDays && ageDays != null && ageDays >= slaDays;

    const out = Object.assign({}, rec, {
      projectName: project ? project.name : null,
      projectNumber: project ? project.projectNumber : null,
      clientId: project ? project.clientId : null,
      milestoneName: milestone ? milestone.name : null,
      reportedByName: reporter.name,
      reportedByEmail: reporter.email,
      assignedToName: assignee.name,
      assignedToEmail: assignee.email,
      resolvedByName: resolver.name,
      resolvedByEmail: resolver.email,
      closedByName: closer.name,
      closedByEmail: closer.email,
      reopenedByName: reopener.name,
      reopenedByEmail: reopener.email,
      escalatedByName: escalator.name,
      escalatedByEmail: escalator.email,
      escalatedToName: escalatedTo.name,
      escalatedToEmail: escalatedTo.email,
      slaDays: slaDays,
      ageDays: ageDays,
      isBreachingSla: isBreachingSla,
    });

    if (opts && opts.includeAttachments) {
      const files = IssueAttachmentRepository.findByIssue(rec.id);
      out.attachments = files.map(function (a) {
        return {
          id: a.id,
          driveFileId: a.driveFileId,
          filename: a.filename,
          mimeType: a.mimeType,
          sizeBytes: Number(a.sizeBytes) || 0,
          uploadedAt: a.uploadedAt,
          url: DriveHelper.fileUrl(a.driveFileId) || null,
          thumbnailUrl: a.thumbnailUrl || null,
        };
      });
    }
    return out;
  }

  /**
   * Precompute the set of project ids the caller can see. Cached per
   * request so we don't refetch assignments per issue.
   */
  function _visibleProjectIdsFor(ctx) {
    if (!ctx || !ctx.userId) return {};
    const map = {};
    // Every project the user is actively assigned to (team scope).
    if (ctx.employeeId) {
      AssignmentRepository.findByEmployee(ctx.employeeId).forEach(function (a) {
        if (a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE) map[a.projectId] = true;
      });
    }
    return map;
  }

  function _visibilityFilter(rows, ctx) {
    if (!ctx) return [];
    if (PermissionService.can(ctx, 'issue', 'read', 'all')) return rows;
    if (PermissionService.can(ctx, 'issue', 'read', 'team')) {
      const visible = _visibleProjectIdsFor(ctx);
      return rows.filter(function (r) {
        return visible[r.projectId] || r.reportedBy === ctx.userId || r.assignedTo === ctx.userId;
      });
    }
    // own — reporter or assignee.
    return rows.filter(function (r) {
      return r.reportedBy === ctx.userId || r.assignedTo === ctx.userId;
    });
  }

  function _assertCanTouchIssue(rec, ctx, action) {
    // 'all' scope short-circuits.
    if (PermissionService.can(ctx, 'issue', action, 'all')) return;
    // 'team' scope: PM/Supervisor must be assigned to the project.
    if (PermissionService.can(ctx, 'issue', action, 'team')) {
      if (ctx.employeeId) {
        const assigns = AssignmentRepository.findByEmployee(ctx.employeeId);
        const ok = assigns.some(function (a) {
          return a.projectId === rec.projectId && a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE;
        });
        if (ok) return;
      }
    }
    // 'own' scope: reporter or assignee.
    if (PermissionService.can(ctx, 'issue', action, 'own')) {
      if (rec.reportedBy === ctx.userId || rec.assignedTo === ctx.userId) return;
    }
    throw PermissionError('issue', action);
  }

  // -------------------------------------------------------------------------
  // Public API — read
  // -------------------------------------------------------------------------

  function list(payload, ctx) {
    PermissionService.require(ctx, 'issue', 'read', 'own');
    let rows = ProjectIssueRepository.findAll();

    if (payload) {
      if (payload.projectId) rows = rows.filter(function (r) { return r.projectId === payload.projectId; });
      if (payload.milestoneId) rows = rows.filter(function (r) { return r.milestoneId === payload.milestoneId; });
      if (payload.status) rows = rows.filter(function (r) { return r.status === payload.status; });
      if (payload.priority) rows = rows.filter(function (r) { return r.priority === payload.priority; });
      if (payload.category) rows = rows.filter(function (r) { return r.category === payload.category; });
      if (payload.assignedTo) rows = rows.filter(function (r) { return r.assignedTo === payload.assignedTo; });
      if (payload.reportedBy) rows = rows.filter(function (r) { return r.reportedBy === payload.reportedBy; });
      if (payload.mine === true) {
        rows = rows.filter(function (r) {
          return r.reportedBy === ctx.userId || r.assignedTo === ctx.userId;
        });
      }
      if (payload.escalatedOnly === true) rows = rows.filter(function (r) { return r.escalated === true; });
      if (payload.openOnly === true) {
        rows = rows.filter(function (r) {
          return r.status === ISSUE_STATUS.OPEN || r.status === ISSUE_STATUS.IN_PROGRESS;
        });
      }
    }

    rows = _visibilityFilter(rows, ctx);

    // Phase 2g — Advanced Filter builder (AND with the simple filters).
    // Applied AFTER row-level ACL / visibility so filters can never
    // widen what the caller is already authorised to see.
    if (payload && payload.advancedFilter) {
      rows = FilterEngine.apply(rows, payload.advancedFilter, 'issue');
    }

    // Sort: escalated first, then open-in-progress, then resolved, then closed.
    // Within a bucket, priority DESC (Critical > High > Medium > Low),
    // then newest first.
    const statusBucket = { Open: 0, InProgress: 1, Resolved: 2, Closed: 3 };
    const priorityBucket = { Critical: 0, High: 1, Medium: 2, Low: 3 };
    rows.sort(function (a, b) {
      if (a.escalated !== b.escalated) return a.escalated ? -1 : 1;
      const sa = statusBucket[a.status] != null ? statusBucket[a.status] : 4;
      const sb = statusBucket[b.status] != null ? statusBucket[b.status] : 4;
      if (sa !== sb) return sa - sb;
      const pa = priorityBucket[a.priority] != null ? priorityBucket[a.priority] : 4;
      const pb = priorityBucket[b.priority] != null ? priorityBucket[b.priority] : 4;
      if (pa !== pb) return pa - pb;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    return Response.ok(rows.map(function (r) { return _expand(r, {}); }));
  }

  function get(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PermissionService.require(ctx, 'issue', 'read', 'own');
    const rec = ProjectIssueRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Issue', payload.id);
    // Enforce visibility scope on single-record fetches too.
    _assertCanTouchIssue(rec, ctx, 'read');
    return Response.ok(_expand(rec, { includeAttachments: true }));
  }

  function listOpen(_payload, ctx) {
    PermissionService.require(ctx, 'issue', 'read', 'own');
    let rows = ProjectIssueRepository.findOpen();
    rows = _visibilityFilter(rows, ctx);
    return Response.ok(rows.map(function (r) { return _expand(r, {}); }));
  }

  /**
   * Return a light directory of active users that can be picked as an
   * assignee / escalation target. Client uses this to populate the
   * assignee dropdown — employee.list doesn't include userId, and we
   * need the user id (not the employee id) for `assignedTo`.
   */
  function listAssignableUsers(_payload, ctx) {
    PermissionService.require(ctx, 'issue', 'read', 'own');
    const employees = EmployeeRepository.findAll();
    const empById = {};
    employees.forEach(function (e) { empById[e.id] = e; });
    const positions = (typeof PositionRepository !== 'undefined') ? PositionRepository.findAll() : [];
    const posById = {};
    positions.forEach(function (p) { posById[p.id] = p; });
    const rolesById = {};
    (RoleRepository.findAll() || []).forEach(function (r) { rolesById[r.id] = r; });

    const users = UserRepository.findAll().filter(function (u) {
      return u.status === USER_STATUS.ACTIVE && !u.isDeleted;
    });
    const rows = users.map(function (u) {
      const emp = u.employeeId ? empById[u.employeeId] : null;
      const pos = emp && emp.positionId ? posById[emp.positionId] : null;
      const role = u.roleId ? rolesById[u.roleId] : null;
      const name = emp
        ? [emp.firstName, emp.lastName].filter(Boolean).join(' ') || u.email
        : u.email;
      return {
        userId: u.id,
        employeeId: u.employeeId || '',
        name: name,
        email: u.email,
        roleCode: role ? role.code : '',
        positionTitle: pos ? pos.name : '',
      };
    }).sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    return Response.ok(rows);
  }

  // -------------------------------------------------------------------------
  // Public API — write
  // -------------------------------------------------------------------------

  function upsert(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'issue', 'create', 'own');
        IssueValidator.validateCreate(payload);
      } else {
        PermissionService.require(ctx, 'issue', 'update', 'own');
        IssueValidator.validateUpdate(payload);
      }

      _resolveProject(payload.projectId, payload.milestoneId);

      if (!isCreate) {
        const existing = ProjectIssueRepository.findById(payload.id);
        if (!existing) throw NotFoundError('Issue', payload.id);
        if (!EDITABLE_HEADER[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'Issue');
        }
        _assertCanTouchIssue(existing, ctx, 'update');

        const patch = {
          title: payload.title,
          description: payload.description || '',
          category: payload.category,
          priority: payload.priority,
          riskLevel: payload.riskLevel || existing.riskLevel || ISSUE_RISK_LEVEL.MEDIUM,
          milestoneId: payload.milestoneId || '',
          dueDate: payload.dueDate || '',
          tags: payload.tags || '',
          notes: payload.notes || '',
        };
        const result = ProjectIssueRepository.update(existing.id, patch, ctx);
        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.ISSUE,
          entityId: existing.id,
          oldValue: existing,
          newValue: result.newRecord,
        }, ctx);
        return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
      }

      const issueNumber = IdGenerator.nextSequential('ISSUE', 'ISS-{year}-{seq:4}');
      const now = DateUtil.nowIso();
      const record = ProjectIssueRepository.insert({
        issueNumber: issueNumber,
        projectId: payload.projectId,
        milestoneId: payload.milestoneId || '',
        title: payload.title,
        description: payload.description || '',
        category: payload.category,
        priority: payload.priority,
        riskLevel: payload.riskLevel || ISSUE_RISK_LEVEL.MEDIUM,
        status: ISSUE_STATUS.OPEN,
        reportedBy: ctx.userId,
        reportedAt: now,
        assignedTo: payload.assignedTo || '',
        assignedAt: payload.assignedTo ? now : '',
        assignedBy: payload.assignedTo ? ctx.userId : '',
        dueDate: payload.dueDate || '',
        tags: payload.tags || '',
        notes: payload.notes || '',
        escalated: false,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.ISSUE,
        entityId: record.id,
        newValue: record,
      }, ctx);

      NotificationService.emitIssueReported(record, ctx);
      if (record.assignedTo) NotificationService.emitIssueAssigned(record, ctx);

      return Response.ok(_expand(record, { includeAttachments: true }));
    });
  }

  function assign(payload, ctx) {
    IssueValidator.validateAssign(payload || {});

    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(ASSIGNABLE, rec.status, 'assign');
      _assertCanTouchIssue(rec, ctx, 'assign');

      // Same assignee = no-op, but still return the row so the UI updates.
      if (rec.assignedTo === payload.assignedTo) {
        return Response.ok(_expand(rec, { includeAttachments: true }));
      }

      const result = ProjectIssueRepository.update(rec.id, {
        assignedTo: payload.assignedTo,
        assignedAt: DateUtil.nowIso(),
        assignedBy: ctx.userId,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.ASSIGN,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: { assignedTo: rec.assignedTo },
        newValue: { assignedTo: result.newRecord.assignedTo, comment: payload.comment || '' },
      }, ctx);

      NotificationService.emitIssueAssigned(result.newRecord, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function start(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(STARTABLE, rec.status, 'start');
      _assertCanTouchIssue(rec, ctx, 'update');

      // Only makes sense once someone has picked up the issue.
      if (!rec.assignedTo) {
        throw ValidationError('Assign the issue before starting work on it.');
      }

      const result = ProjectIssueRepository.update(rec.id, {
        status: ISSUE_STATUS.IN_PROGRESS,
        startedAt: DateUtil.nowIso(),
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: result.newRecord.status },
      }, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function resolve(payload, ctx) {
    IssueValidator.validateResolve(payload || {});
    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(RESOLVABLE, rec.status, 'resolve');
      _assertCanTouchIssue(rec, ctx, 'resolve');

      const result = ProjectIssueRepository.update(rec.id, {
        status: ISSUE_STATUS.RESOLVED,
        resolvedAt: DateUtil.nowIso(),
        resolvedBy: ctx.userId,
        resolution: payload.resolution,
        rootCause: payload.rootCause || rec.rootCause || '',
        lessonsLearned: payload.lessonsLearned || rec.lessonsLearned || '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.RESOLVE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: result.newRecord.status, resolution: payload.resolution },
      }, ctx);

      NotificationService.emitIssueResolved(result.newRecord, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function close(payload, ctx) {
    IssueValidator.validateClose(payload || {});
    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(CLOSABLE, rec.status, 'close');
      _assertCanTouchIssue(rec, ctx, 'close');

      const result = ProjectIssueRepository.update(rec.id, {
        status: ISSUE_STATUS.CLOSED,
        closedAt: DateUtil.nowIso(),
        closedBy: ctx.userId,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CLOSE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: result.newRecord.status, comment: payload.comment || '' },
      }, ctx);

      NotificationService.emitIssueClosed(result.newRecord, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function reopen(payload, ctx) {
    IssueValidator.validateReopen(payload || {});
    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(REOPENABLE, rec.status, 'reopen');
      _assertCanTouchIssue(rec, ctx, 'reopen');

      // Reopening clears the SLA-escalation flag so a repeat breach can
      // re-fire the notification later.
      const result = ProjectIssueRepository.update(rec.id, {
        status: ISSUE_STATUS.OPEN,
        reopenedAt: DateUtil.nowIso(),
        reopenedBy: ctx.userId,
        reopenReason: payload.reopenReason,
        // Clear resolution/close markers so history is preserved via audit
        // log; don't rewrite them into the row.
        escalated: false,
        escalatedAt: '',
        escalatedBy: '',
        escalationReason: '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REOPEN,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: result.newRecord.status, reason: payload.reopenReason },
      }, ctx);

      // Assignee gets a heads-up that this landed back on their plate.
      if (result.newRecord.assignedTo) {
        NotificationService.emitIssueAssigned(result.newRecord, ctx);
      }

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function escalate(payload, ctx) {
    IssueValidator.validateEscalate(payload || {});
    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(ESCALATABLE, rec.status, 'escalate');
      _assertCanTouchIssue(rec, ctx, 'escalate');

      const result = ProjectIssueRepository.update(rec.id, {
        escalated: true,
        escalatedAt: DateUtil.nowIso(),
        escalatedBy: ctx.userId,
        escalatedTo: payload.escalatedTo || rec.escalatedTo || '',
        escalationReason: payload.escalationReason,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.ESCALATE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: { escalated: rec.escalated },
        newValue: { escalated: true, reason: payload.escalationReason },
      }, ctx);

      NotificationService.emitIssueEscalated(result.newRecord, null, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function remove(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Issue', payload.id);
      _assertIn(DELETABLE, rec.status, 'delete');
      _assertCanTouchIssue(rec, ctx, 'delete');
      // Once someone else has engaged with the issue (assigned or
      // work started), we don't allow soft-delete — reopen/close instead.
      if (rec.assignedTo && rec.assignedTo !== ctx.userId) {
        throw StateTransitionError(rec.status, 'delete-after-assign', 'Issue');
      }

      const dropped = ProjectIssueRepository.softDelete(rec.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        oldValue: rec,
      }, ctx);
      return Response.ok({ id: dropped.id, status: 'deleted' });
    });
  }

  // -------------------------------------------------------------------------
  // Attachments
  // -------------------------------------------------------------------------

  function attach(payload, ctx) {
    IssueValidator.validateUploadPayload(payload || {});

    return LockHelper.withLock(function () {
      const rec = ProjectIssueRepository.findById(payload.issueId);
      if (!rec) throw NotFoundError('Issue', payload.issueId);
      if (!ATTACHABLE[rec.status]) {
        throw StateTransitionError(rec.status, 'attach', 'Issue');
      }
      _assertCanTouchIssue(rec, ctx, 'update');

      const project = ProjectRepository.findById(rec.projectId);
      let projectFolder = null;
      if (project && project.driveFolderId) {
        try { projectFolder = DriveApp.getFolderById(project.driveFolderId); }
        catch (_e) { projectFolder = null; }
      }
      const folder = DriveHelper.ensureIssueFolder(projectFolder, rec.issueNumber);

      const uploaded = DriveHelper.uploadBase64(folder, {
        filename: payload.filename,
        mimeType: payload.mimeType,
        dataBase64: payload.dataBase64,
      });

      const attachment = IssueAttachmentRepository.insert({
        issueId: rec.id,
        driveFileId: uploaded.fileId,
        filename: uploaded.filename,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.size,
        thumbnailUrl: '',
        uploadedBy: ctx.userId,
        uploadedAt: DateUtil.nowIso(),
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        newValue: { attachmentAdded: attachment.filename },
      }, ctx);

      return Response.ok({
        id: attachment.id,
        driveFileId: attachment.driveFileId,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        uploadedAt: attachment.uploadedAt,
        url: uploaded.url,
      });
    });
  }

  function removeAttachment(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const attach = IssueAttachmentRepository.findById(payload.id);
      if (!attach) throw NotFoundError('IssueAttachment', payload.id);
      const rec = ProjectIssueRepository.findById(attach.issueId);
      if (!rec) throw NotFoundError('Issue', attach.issueId);
      if (!ATTACHABLE[rec.status]) {
        throw StateTransitionError(rec.status, 'detach', 'Issue');
      }
      _assertCanTouchIssue(rec, ctx, 'update');

      try { if (attach.driveFileId) DriveHelper.trashFile(attach.driveFileId); }
      catch (_e) { /* best effort */ }
      IssueAttachmentRepository.softDelete(attach.id, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.ISSUE,
        entityId: rec.id,
        newValue: { attachmentRemoved: attach.filename },
      }, ctx);
      return Response.ok({ id: attach.id, status: 'deleted' });
    });
  }

  return {
    list: list,
    get: get,
    listOpen: listOpen,
    listAssignableUsers: listAssignableUsers,
    upsert: upsert,
    assign: assign,
    start: start,
    resolve: resolve,
    close: close,
    reopen: reopen,
    escalate: escalate,
    remove: remove,
    attach: attach,
    removeAttachment: removeAttachment,
  };
})();
