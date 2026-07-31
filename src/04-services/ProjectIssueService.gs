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
  // Phase 3h — Auto-escalation ladder helpers
  //
  // Ladder rungs (top → bottom): Director → OM → PM → Supervisor.
  // An Employee-raised issue starts at rung=Supervisor. If the assignee
  // doesn't move it out of Open before the SLA deadline, the sweep
  // worker escalates one rung up (Supervisor→PM→OM→Director). Director
  // is terminal — no further escalation.
  //
  // "Assignee at rung X" = a user with the corresponding role in the
  // project team (Supervisor/PM/OM = Assignments sheet rows) or the
  // system-wide role (Director = users with roleCode='DIRECTOR').
  // -------------------------------------------------------------------------

  const LADDER_LEVELS = { Supervisor: 0, PM: 1, OM: 2, Director: 3, Terminal: 4 };

  // Map ladder level → the ASSIGNMENT_ROLE value the project uses.
  const LADDER_TO_ASSIGNMENT_ROLE = {
    Supervisor: ASSIGNMENT_ROLE.SITE_SUPERVISOR,
    PM:         ASSIGNMENT_ROLE.PROJECT_MANAGER,
    OM:         ASSIGNMENT_ROLE.OPERATION_MANAGER,
  };

  // System-role fallback for rungs where the project team may be empty
  // (e.g. Director isn't a project role at all; OM may not be assigned
  // to every project).
  const LADDER_TO_SYSTEM_ROLE = {
    OM:       'OM',
    Director: 'DIRECTOR',
  };

  function _issueRoleCodeOfUser(userId) {
    const user = UserRepository.findById(userId);
    if (!user) return null;
    const role = RoleRepository.findById(user.roleId);
    return role ? role.code : null;
  }

  /**
   * All active users at the given ladder level for a project.
   * Returns [{userId, employeeId, name, email, roleCode, positionTitle,
   *   assignmentRole, ladderLevel}].
   *
   * Resolution:
   *   Supervisor / PM → active project Assignments with the matching role
   *   OM             → active project Assignments; fallback to system role users
   *   Director       → system role users
   */
  function _usersAtLadderLevel(projectId, level) {
    const out = [];
    const seen = {};
    const assignmentRole = LADDER_TO_ASSIGNMENT_ROLE[level];
    // 1. Project-assignment members with that role.
    if (assignmentRole && projectId) {
      const assigns = AssignmentRepository.findByProject(projectId)
        .filter(function (a) {
          return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
            && a.role === assignmentRole
            && !a.isDeleted;
        });
      assigns.forEach(function (a) {
        const emp = EmployeeRepository.findById(a.employeeId);
        if (!emp) return;
        // Find the User row for this employee.
        const users = UserRepository.findAll().filter(function (u) {
          return u.employeeId === emp.id
            && u.status === USER_STATUS.ACTIVE
            && !u.isDeleted;
        });
        users.forEach(function (u) {
          if (seen[u.id]) return;
          seen[u.id] = true;
          out.push(_directoryRow(u, emp, level));
        });
      });
    }
    // 2. System-role fallback (OM / Director without a project assignment).
    const sysRole = LADDER_TO_SYSTEM_ROLE[level];
    if (sysRole) {
      const roleRow = RoleRepository.findByCode(sysRole);
      if (roleRow) {
        UserRepository.findAll().forEach(function (u) {
          if (u.roleId !== roleRow.id) return;
          if (u.status !== USER_STATUS.ACTIVE || u.isDeleted) return;
          if (seen[u.id]) return;
          seen[u.id] = true;
          const emp = u.employeeId ? EmployeeRepository.findById(u.employeeId) : null;
          out.push(_directoryRow(u, emp, level));
        });
      }
    }
    return out;
  }

  function _directoryRow(u, emp, ladderLevel) {
    const positions = (typeof PositionRepository !== 'undefined') ? PositionRepository.findAll() : [];
    const pos = emp && emp.positionId
      ? positions.filter(function (p) { return p.id === emp.positionId; })[0]
      : null;
    const role = u.roleId ? RoleRepository.findById(u.roleId) : null;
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
      ladderLevel: ladderLevel || null,
    };
  }

  /** Escalation level of a user for a given project. Returns 'Supervisor'|'PM'|'OM'|'Director'|null. */
  function _ladderLevelForUser(userId, projectId) {
    if (!userId) return null;
    // Check system role first (Director short-circuits).
    const roleCode = _issueRoleCodeOfUser(userId);
    if (roleCode === 'DIRECTOR' || roleCode === 'ADMIN') return 'Director';
    if (roleCode === 'OM') return 'OM';
    // Otherwise resolve via the project's Assignments.
    if (projectId) {
      const user = UserRepository.findById(userId);
      const empId = user ? user.employeeId : null;
      if (empId) {
        const assigns = AssignmentRepository.findByProject(projectId)
          .filter(function (a) {
            return a.employeeId === empId
              && a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
              && !a.isDeleted;
          });
        if (assigns.length) {
          const a = assigns[0];
          if (a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER)   return 'PM';
          if (a.role === ASSIGNMENT_ROLE.OPERATION_MANAGER) return 'OM';
          if (a.role === ASSIGNMENT_ROLE.SITE_SUPERVISOR)   return 'Supervisor';
        }
      }
    }
    return null;
  }

  function _slaHoursForPriority(priority) {
    const cfg = (Config.ISSUE && Config.ISSUE.ESCALATION) || {};
    const map = cfg.SLA_BUSINESS_HOURS_BY_PRIORITY || {};
    return map[priority || 'Medium'] || map.Medium || 8;
  }

  function _computeDeadline(fromDate, priority) {
    const hours = _slaHoursForPriority(priority);
    return DateUtil.addBusinessHours(fromDate, hours).toISOString();
  }

  function _pushChainHop(chainJson, hop) {
    let arr = [];
    try {
      if (chainJson) arr = JSON.parse(chainJson);
      if (!Array.isArray(arr)) arr = [];
    } catch (_e) { arr = []; }
    arr.push(hop);
    return JSON.stringify(arr);
  }

  /** Next rung up in the ladder, or null if already at Director. */
  function _nextLadderLevel(currentLevel) {
    switch (currentLevel) {
      case 'Supervisor': return 'PM';
      case 'PM':         return 'OM';
      case 'OM':         return 'Director';
      default:           return null;
    }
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
   * Directory of users the CALLER may pick as an assignee for a new /
   * existing issue on `payload.projectId`.
   *
   * Filtering follows the escalation ladder — you can only assign to
   * ONE rung above your own so the ladder does the routing work:
   *
   *   EMPLOYEE   → Supervisor + PM on this project
   *   SUPERVISOR → PM on this project
   *   PM         → OM on this project (fallback: system OM users)
   *   OM         → Director (system role users)
   *   DIRECTOR / ADMIN / FINANCE → every active user (unchanged)
   *
   * If `payload.projectId` is omitted, the wide-scope roles still get
   * the full directory; narrow-scope roles get an empty list (we don't
   * know which project's team to look at).
   */
  function listAssignableUsers(payload, ctx) {
    PermissionService.require(ctx, 'issue', 'read', 'own');

    const roleCode = ctx && ctx.roleCode ? String(ctx.roleCode).toUpperCase() : '';
    const projectId = (payload && payload.projectId) || '';

    const WIDE_SCOPE = { ADMIN: true, DIRECTOR: true, FINANCE: true };
    if (WIDE_SCOPE[roleCode]) {
      return Response.ok(_fullActiveDirectory());
    }

    // Narrow-scope roles: assemble from the ladder rung(s) above.
    let rungs = [];
    switch (roleCode) {
      case 'EMPLOYEE':   rungs = ['Supervisor', 'PM']; break;
      case 'SUPERVISOR': rungs = ['PM'];               break;
      case 'PM':         rungs = ['OM'];               break;
      case 'OM':         rungs = ['Director'];         break;
      default:           rungs = [];                   break;
    }

    const seen = {};
    const out = [];
    rungs.forEach(function (level) {
      _usersAtLadderLevel(projectId, level).forEach(function (row) {
        if (seen[row.userId]) return;
        seen[row.userId] = true;
        out.push(row);
      });
    });

    out.sort(function (a, b) {
      // Lower rung (Supervisor=0) first, then alphabetical.
      const la = LADDER_LEVELS[a.ladderLevel] || 0;
      const lb = LADDER_LEVELS[b.ladderLevel] || 0;
      if (la !== lb) return la - lb;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return Response.ok(out);
  }

  function _fullActiveDirectory() {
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
    return users.map(function (u) {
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
        ladderLevel: null,
      };
    }).sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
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

      // Phase 3h — seed the escalation ladder if an assignee was picked.
      // Level = the ladder rung of the initial assignee for this project.
      // Deadline = now + SLA_BUSINESS_HOURS[priority].
      let escLevel = '';
      let escDeadline = '';
      let escChain = '';
      const escEnabled = Config.ISSUE && Config.ISSUE.ESCALATION && Config.ISSUE.ESCALATION.ENABLED;
      if (escEnabled && payload.assignedTo) {
        escLevel = _ladderLevelForUser(payload.assignedTo, payload.projectId) || 'Supervisor';
        if (escLevel !== 'Director') {
          escDeadline = _computeDeadline(now, payload.priority);
        }
        escChain = _pushChainHop('', {
          level: escLevel,
          userId: payload.assignedTo,
          assignedAt: now,
          reason: 'initial-assignment',
        });
      }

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
        escalationLevel: escLevel,
        escalationDeadline: escDeadline,
        escalationChain: escChain,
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

      const now = DateUtil.nowIso();
      const patch = {
        assignedTo: payload.assignedTo,
        assignedAt: now,
        assignedBy: ctx.userId,
      };

      // Phase 3h — manual reassignment resets the ladder timer for the
      // new assignee's rung. If the new assignee is at 'Director' the
      // ladder has reached the top; clear the deadline.
      const escEnabled = Config.ISSUE && Config.ISSUE.ESCALATION && Config.ISSUE.ESCALATION.ENABLED;
      if (escEnabled) {
        const newLevel = payload.assignedTo
          ? (_ladderLevelForUser(payload.assignedTo, rec.projectId) || 'Supervisor')
          : '';
        patch.escalationLevel = newLevel;
        patch.escalationDeadline = (newLevel && newLevel !== 'Director')
          ? _computeDeadline(now, rec.priority)
          : '';
        patch.escalationChain = _pushChainHop(rec.escalationChain, {
          level: newLevel,
          userId: payload.assignedTo,
          assignedAt: now,
          reason: 'manual-reassign',
          by: ctx.userId,
        });
      }

      const result = ProjectIssueRepository.update(rec.id, patch, ctx);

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

      // Phase 3h — starting work freezes the ladder timer. Deadline
      // clears so the sweep worker skips this row.
      const result = ProjectIssueRepository.update(rec.id, {
        status: ISSUE_STATUS.IN_PROGRESS,
        startedAt: DateUtil.nowIso(),
        escalationDeadline: '',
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

  // -------------------------------------------------------------------------
  // Phase 3h — Auto-escalation sweep worker
  //
  // Invoked by a time-driven trigger every ESCALATION.SWEEP_MINUTES.
  // For every Open issue where the deadline has passed, promote the
  // ladder one rung and reassign to a user at that rung. On Director,
  // stop (Terminal) but leave the row Open + flag `escalated=true`.
  //
  // Runs with a synthetic system ctx so PermissionService.require calls
  // pass — this is a background job, not a user action.
  // -------------------------------------------------------------------------

  function runEscalationSweep() {
    const cfg = Config.ISSUE && Config.ISSUE.ESCALATION;
    if (!cfg || !cfg.ENABLED) {
      return { skipped: 'feature-disabled', escalated: 0 };
    }
    const now = new Date();
    const nowIso = now.toISOString();
    const summary = { scanned: 0, escalated: 0, terminal: 0, errors: [] };

    // Fetch all issues once; filter locally to keep the loop tight.
    const candidates = ProjectIssueRepository.findAll().filter(function (rec) {
      if (rec.isDeleted) return false;
      if (rec.status !== ISSUE_STATUS.OPEN) return false;
      if (!rec.escalationLevel) return false;
      if (rec.escalationLevel === 'Director') return false;
      if (!rec.escalationDeadline) return false;
      const dl = Date.parse(rec.escalationDeadline);
      return !isNaN(dl) && dl <= now.getTime();
    });

    candidates.forEach(function (rec) {
      summary.scanned++;
      try {
        LockHelper.withLock(function () {
          // Re-read inside the lock to avoid racing with a concurrent
          // manual reassignment.
          const fresh = ProjectIssueRepository.findById(rec.id);
          if (!fresh || fresh.status !== ISSUE_STATUS.OPEN) return;
          if (!fresh.escalationDeadline
              || Date.parse(fresh.escalationDeadline) > now.getTime()) return;

          const nextLevel = _nextLadderLevel(fresh.escalationLevel);
          if (!nextLevel) return;

          const candidates2 = _usersAtLadderLevel(fresh.projectId, nextLevel);
          const newAssignee = candidates2[0] || null;

          const patch = {
            escalated: true,
            escalatedAt: nowIso,
            escalatedBy: 'system',
            escalationLevel: nextLevel,
            escalationReason: 'SLA breach — auto-escalated from ' + fresh.escalationLevel,
          };

          if (newAssignee) {
            patch.assignedTo = newAssignee.userId;
            patch.assignedAt = nowIso;
            patch.assignedBy = 'system';
            patch.escalatedTo = newAssignee.userId;
          } else {
            // Ladder exists but no user found (rare — e.g. no OM assigned
            // to project and no system OM). Mark escalated but leave
            // assignee alone; humans need to intervene.
            patch.escalatedTo = '';
          }

          if (nextLevel === 'Director') {
            patch.escalationDeadline = '';   // terminal
            summary.terminal++;
          } else {
            patch.escalationDeadline = _computeDeadline(nowIso, fresh.priority);
          }

          patch.escalationChain = _pushChainHop(fresh.escalationChain, {
            level: nextLevel,
            userId: newAssignee ? newAssignee.userId : null,
            assignedAt: nowIso,
            reason: 'sla-breach',
            previousLevel: fresh.escalationLevel,
          });

          const result = ProjectIssueRepository.update(fresh.id, patch, {
            userId: 'system',
            roleCode: 'ADMIN',
          });

          AuditService.log({
            action: AUDIT_ACTION.ESCALATE,
            module: AUDIT_MODULE.ISSUE,
            entityId: fresh.id,
            oldValue: {
              escalationLevel: fresh.escalationLevel,
              assignedTo: fresh.assignedTo,
            },
            newValue: {
              escalationLevel: nextLevel,
              assignedTo: patch.assignedTo || fresh.assignedTo,
              reason: patch.escalationReason,
            },
          }, { userId: 'system', roleCode: 'ADMIN' });

          try {
            NotificationService.emitIssueEscalated(
              result.newRecord,
              newAssignee ? newAssignee.userId : null,
              { userId: 'system', roleCode: 'ADMIN' }
            );
          } catch (nerr) {
            // Notification failure shouldn't roll back the escalation.
            try { Log.warn('issue.sweep.notify_failed', { id: fresh.id, err: String(nerr) }); }
            catch (_e2) { /* noop */ }
          }

          summary.escalated++;
        });
      } catch (err) {
        summary.errors.push({ id: rec.id, error: String(err && err.message || err) });
      }
    });

    try { Log.info('issue.sweep.done', summary); } catch (_e) { /* noop */ }
    return summary;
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
    // Phase 3h — auto-escalation ladder
    runEscalationSweep: runEscalationSweep,
  };
})();
