/**
 * MilestoneService.
 *
 * Every mutation invalidates the parent project's cached progress via
 * ProjectService.recomputeProgress, so the client can rely on
 * `project.progress` staying in sync with milestone completion.
 */

const MilestoneService = (function () {
  function _assertParentExists(projectId) {
    const project = ProjectRepository.findById(projectId);
    if (!project) {
      throw ValidationError('Invalid project.', { projectId: 'Project does not exist.' });
    }
    return project;
  }

  function listByProject(payload, ctx) {
    PermissionService.require(ctx, 'milestone', 'read', 'own');
    if (!payload || !payload.projectId) throw ValidationError('projectId is required.');
    const rows = MilestoneRepository.findByProject(payload.projectId);
    // Milestone visibility follows project visibility. If the caller
    // can't see this project, the list must come back empty even if
    // they know the projectId.
    return Response.ok(ScopeService.scopeRows(rows, ctx, 'milestone'));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'milestone', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = MilestoneRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Milestone', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'milestone');
    return Response.ok(rec);
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'milestone', 'create', 'own');
    MilestoneValidator.validateCreate(payload);
    _assertParentExists(payload.projectId);
    return LockHelper.withLock(function () {
      const rec = MilestoneRepository.insert(payload, ctx);
      ProjectService.recomputeProgress(payload.projectId, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.MILESTONE, entityId: rec.id, newValue: rec },
        ctx
      );
      _syncCalendarBestEffort('milestone', function () {
        CalendarService.syncMilestone(rec, ctx);
      });
      return Response.ok(rec);
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'milestone', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    MilestoneValidator.validateUpdate(payload);
    const { id, ...patch } = payload;
    return LockHelper.withLock(function () {
      // If status is transitioning to Completed and no completedAt was
      // supplied, stamp it here.
      if (patch.status === MILESTONE_STATUS.COMPLETED && !patch.completedAt) {
        patch.completedAt = DateUtil.nowIso();
      }
      if (patch.status && patch.status !== MILESTONE_STATUS.COMPLETED) {
        patch.completedAt = '';
      }
      const result = MilestoneRepository.update(id, patch, ctx);
      ProjectService.recomputeProgress(result.newRecord.projectId, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.MILESTONE, entityId: id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      _syncCalendarBestEffort('milestone', function () {
        CalendarService.syncMilestone(result.newRecord, ctx);
      });
      return Response.ok(result.newRecord);
    });
  }

  function complete(payload, ctx) {
    PermissionService.require(ctx, 'milestone', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return update({
      id: payload.id,
      status: MILESTONE_STATUS.COMPLETED,
      completedAt: DateUtil.nowIso(),
    }, ctx);
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'milestone', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = MilestoneRepository.softDelete(payload.id, ctx);
      ProjectService.recomputeProgress(rec.projectId, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.DELETE, module: AUDIT_MODULE.MILESTONE, entityId: payload.id, oldValue: rec },
        ctx
      );
      _syncCalendarBestEffort('milestone.delete', function () {
        CalendarService.deleteMilestoneEvent(payload.id, ctx);
      });
      return Response.ok({ ok: true });
    });
  }

  function _syncCalendarBestEffort(phase, fn) {
    try { fn(); }
    catch (e) {
      try { Log.warn('milestone.calendar_sync_failed', { phase: phase, error: String(e) }); }
      catch (_) { /* logging is best-effort too */ }
    }
  }

  return {
    listByProject: listByProject,
    get: get,
    create: create,
    update: update,
    complete: complete,
    remove: remove,
  };
})();
