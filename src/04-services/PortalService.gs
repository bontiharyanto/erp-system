/**
 * PortalService — Phase 3c-α (Client Portal MVP).
 *
 * Read-only tenant-scoped views for CLIENT users. Every handler
 * enforces two invariants:
 *
 *   1. `ctx.roleCode === 'CLIENT'` — no staff role can call these
 *      handlers even with a valid session. This is defense-in-depth;
 *      the controller-level RBAC check already gates on `portal.*`
 *      permission entries which only the CLIENT role holds.
 *   2. `ctx.clientId` is populated and used as the sole source of
 *      truth for tenant scoping. The client-supplied payload can NEVER
 *      override which tenant is being queried — an attacker cannot
 *      escalate to another client's data by forging a payload field.
 *
 * Everything returned goes through a `_scrub*` sanitiser that strips
 * staff-only fields (manager PII, contract value, notes, internal
 * drive IDs, budget details, etc.) before serialisation. The scrub
 * layer is the CLIENT-visible contract: if a field is added to the
 * output shape here, that new field is client-visible.
 *
 * No writes in this alpha. Client-side actions (comments, uploads)
 * land in Phase 3c-β.
 */

const PortalService = (function () {
  function _requireFeature() {
    if (Config.FEATURES && Config.FEATURES.CLIENT_PORTAL) return;
    throw new Error('Client Portal is disabled (Config.FEATURES.CLIENT_PORTAL = false).');
  }

  function _requireClient(ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (ctx.roleCode !== ROLE_CODES.CLIENT) {
      // Defense-in-depth — the RBAC seed only grants portal.* to CLIENT,
      // but throwing here means even a permissions-seed misconfig can't
      // let a staff session read a tenant's data.
      throw PermissionError(ctx.action || 'portal', 'read');
    }
    if (!ctx.clientId) {
      throw AuthError('Your session is missing a client link. Please sign in again.');
    }
  }

  // -------------------------------------------------------------
  // Sanitisers — the CLIENT-visible contract lives here.
  // -------------------------------------------------------------

  function _scrubProject(p) {
    if (!p) return null;
    return {
      id: p.id,
      projectNumber: p.projectNumber,
      name: p.name,
      description: p.description || '',
      status: p.status,
      priority: p.priority || '',
      projectType: p.projectType || '',
      startDate: p.startDate || '',
      endDate: p.endDate || '',
      // The `progress` field is derived from milestone completion and
      // is safe to expose — it's the same number the staff Overview tab
      // shows. Contract value / budget totals are intentionally omitted.
      progress: typeof p.progress === 'number' ? p.progress : 0,
      milestoneCount: typeof p.milestoneCount === 'number' ? p.milestoneCount : 0,
    };
  }

  function _scrubMilestone(m) {
    if (!m) return null;
    return {
      id: m.id,
      name: m.name,
      description: m.description || '',
      status: m.status,
      dueDate: m.dueDate || '',
      completedAt: m.completedAt || '',
      order: typeof m.order === 'number' ? m.order : 0,
      // Milestone `weight` is deliberately omitted — it reflects
      // internal effort weighting which is not part of the
      // client-visible contract.
    };
  }

  function _scrubFile(f) {
    if (!f) return null;
    return {
      fileId: f.fileId,
      filename: f.filename,
      mimeType: f.mimeType,
      size: f.size,
      updatedAt: f.updatedAt,
      url: f.url,
      subfolder: f.subfolder,
    };
  }

  // -------------------------------------------------------------
  // Handlers
  // -------------------------------------------------------------

  /**
   * Aggregate dashboard payload for the portal landing page.
   * Cheap enough to compute on every load — data is bounded by
   * one client's project count, typically < 20 rows.
   */
  function dashboard(_payload, ctx) {
    _requireFeature();
    _requireClient(ctx);

    const projects = ProjectRepository.findByClient(ctx.clientId)
      .filter(function (p) { return !p.isDeleted; });

    // Active count = anything not Completed/Cancelled.
    const activeCount = projects.filter(function (p) {
      return p.status !== PROJECT_STATUS.COMPLETED
        && p.status !== PROJECT_STATUS.CANCELLED;
    }).length;
    const completedCount = projects.filter(function (p) {
      return p.status === PROJECT_STATUS.COMPLETED;
    }).length;

    // Next milestone across the tenant's active projects. Cheap fanout:
    // read milestones per project, filter to upcoming + open.
    const todayIso = DateUtil.todayIso();
    const upcoming = [];
    projects.forEach(function (p) {
      if (p.status === PROJECT_STATUS.COMPLETED || p.status === PROJECT_STATUS.CANCELLED) return;
      MilestoneRepository.findByProject(p.id).forEach(function (m) {
        if (m.isDeleted) return;
        if (m.status === MILESTONE_STATUS.COMPLETED) return;
        if (!m.dueDate) return;
        upcoming.push({
          projectId: p.id,
          projectName: p.name,
          projectNumber: p.projectNumber,
          milestone: _scrubMilestone(m),
          isOverdue: m.dueDate < todayIso,
        });
      });
    });
    upcoming.sort(function (a, b) {
      return (a.milestone.dueDate || '').localeCompare(b.milestone.dueDate || '');
    });

    return Response.ok({
      clientId: ctx.clientId,
      counts: {
        active: activeCount,
        completed: completedCount,
        total: projects.length,
      },
      nextMilestone: upcoming.length ? upcoming[0] : null,
      // Truncate to keep the dashboard payload small; the full list
      // lives on the Projects page.
      upcomingMilestones: upcoming.slice(0, 5),
    });
  }

  function projectList(_payload, ctx) {
    _requireFeature();
    _requireClient(ctx);
    const rows = ProjectRepository.findByClient(ctx.clientId)
      .filter(function (p) { return !p.isDeleted; })
      .map(function (p) {
        const scrub = _scrubProject(p);
        // Enrich with milestoneCount even if the repo row lacks it.
        if (!scrub.milestoneCount) {
          scrub.milestoneCount = MilestoneRepository
            .findByProject(p.id)
            .filter(function (m) { return !m.isDeleted; })
            .length;
        }
        return scrub;
      });

    // Sort: active first, then by startDate desc so the newest active
    // project appears at the top.
    rows.sort(function (a, b) {
      const activeRank = { Draft: 0, Active: 1, OnHold: 2, Completed: 3, Cancelled: 4 };
      const ra = activeRank[a.status] || 99;
      const rb = activeRank[b.status] || 99;
      if (ra !== rb) return ra - rb;
      return (b.startDate || '').localeCompare(a.startDate || '');
    });
    return Response.ok({ rows: rows });
  }

  function projectGet(payload, ctx) {
    _requireFeature();
    _requireClient(ctx);
    const id = payload && payload.id;
    if (!id) throw ValidationError('Project id is required.', { id: 'Missing.' });
    const p = ProjectRepository.findById(id);
    if (!p || p.isDeleted) throw NotFoundError('Project', id);
    // Tenant guard — same-client only. This is why we NEVER trust the
    // payload's clientId; we look up the row and verify.
    if (p.clientId !== ctx.clientId) {
      // Return NotFound rather than PermissionDenied to avoid leaking
      // whether a foreign project id exists.
      throw NotFoundError('Project', id);
    }
    const scrub = _scrubProject(p);
    // Attach expanded milestone list to save a client round-trip.
    scrub.milestones = MilestoneRepository.findByProject(p.id)
      .filter(function (m) { return !m.isDeleted; })
      .map(_scrubMilestone);
    return Response.ok(scrub);
  }

  function milestoneListByProject(payload, ctx) {
    _requireFeature();
    _requireClient(ctx);
    const projectId = payload && payload.projectId;
    if (!projectId) throw ValidationError('projectId is required.', { projectId: 'Missing.' });
    // Verify tenant ownership before returning any milestones.
    const p = ProjectRepository.findById(projectId);
    if (!p || p.isDeleted || p.clientId !== ctx.clientId) {
      throw NotFoundError('Project', projectId);
    }
    const rows = MilestoneRepository.findByProject(projectId)
      .filter(function (m) { return !m.isDeleted; })
      .map(_scrubMilestone);
    return Response.ok({ rows: rows });
  }

  /**
   * List files under a project's Drive folder, restricted to the
   * whitelist in Config.PORTAL.VISIBLE_SUBFOLDERS.
   */
  function projectFiles(payload, ctx) {
    _requireFeature();
    _requireClient(ctx);
    if (Config.PORTAL && Config.PORTAL.ALLOW_DOCUMENTS === false) {
      return Response.ok({ rows: [], disabled: true });
    }
    const projectId = payload && payload.projectId;
    if (!projectId) throw ValidationError('projectId is required.', { projectId: 'Missing.' });
    const p = ProjectRepository.findById(projectId);
    if (!p || p.isDeleted || p.clientId !== ctx.clientId) {
      throw NotFoundError('Project', projectId);
    }
    if (!p.driveFolderId) {
      // Project folder failed to create at insert time. Return empty
      // list — the portal will render the "no documents" empty state.
      return Response.ok({ rows: [], driveFolderId: '' });
    }
    let rows = [];
    try {
      rows = DriveHelper.listProjectClientFolders(p.driveFolderId, {})
        .map(_scrubFile);
    } catch (e) {
      Log && Log.warn && Log.warn('portal.projectFiles.failed', {
        projectId: projectId,
        err: String(e && e.message),
      });
      rows = [];
    }
    return Response.ok({ rows: rows, driveFolderId: p.driveFolderId });
  }

  return {
    dashboard: dashboard,
    projectList: projectList,
    projectGet: projectGet,
    milestoneListByProject: milestoneListByProject,
    projectFiles: projectFiles,
  };
})();
