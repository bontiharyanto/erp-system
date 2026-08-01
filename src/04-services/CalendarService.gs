/**
 * CalendarService — Google Calendar sync orchestrator (Phase 2i).
 *
 * Design principles
 * -----------------
 *   • **Server-authoritative & one-way**. The ERP writes events to a
 *     single org-level secondary calendar. Manual edits users make on
 *     the Google Calendar side are overwritten on the next
 *     reconciliation — the ERP DB is the source of truth for title,
 *     dates, description, and attendees.
 *
 *   • **Never fails the parent**. Every hook (ProjectService.create,
 *     MilestoneService.update, …) calls into `syncProject` /
 *     `syncMilestone` inside a try/catch. Any calendar error is
 *     recorded on the CalendarSyncMap row (`status='Failed'`) and
 *     retried by the nightly sweep, so a Calendar outage never blocks
 *     a project/milestone mutation from succeeding.
 *
 *   • **Idempotent**. The map row keyed by (resourceType, resourceId)
 *     decides insert vs update. Deleting a project trashes every
 *     milestone event first, then the project event.
 *
 *   • **Best-effort attendees**. PM + OM assignments resolve to email
 *     addresses via EmployeeRepository. The project manager's email
 *     (`project.managerId`) is added too. Duplicates and invalid
 *     emails are filtered by CalendarHelper.
 *
 * Public surface
 * --------------
 *   bootstrap()                                — first-time calendar
 *                                                creation + persistence.
 *   status(_, ctx)                             — for the Settings UI.
 *   syncProject(project, ctx, opts?)           — hook target from ProjectService.
 *   syncMilestone(milestone, ctx, opts?)       — hook target from MilestoneService.
 *   deleteProjectEvent(projectId, ctx)         — soft-delete cascade.
 *   deleteMilestoneEvent(milestoneId, ctx)     — soft-delete cascade.
 *   resyncProject(payload, ctx)                — manual "Sync now" per project.
 *   runDailySync(_, ctx?)                      — nightly sweep entrypoint.
 *   listSyncMap(payload, ctx)                  — RBAC-scoped listing for UI.
 *   setEnabled(payload, ctx)                   — Admin-only feature-flag toggle.
 *
 * Every mutation logs to AuditService on module `calendar`.
 */

const CalendarService = (function () {

  // -----------------------------------------------------------------
  // Bootstrap / status
  // -----------------------------------------------------------------

  function bootstrap() {
    if (!_featureEnabled()) return { ok: false, reason: 'disabled' };
    const cal = CalendarHelper.getOrCreateCalendar({ create: true });
    if (!cal) return { ok: false, reason: 'not_created' };
    return {
      ok: true,
      calendarId: cal.getId(),
      calendarName: cal.getName(),
      url: CalendarHelper.calendarUrl(cal),
    };
  }

  function status(payload, ctx) {
    _assertAuth(ctx);
    PermissionService.require(ctx, 'calendar', 'read', 'own');
    const cal = CalendarHelper.getOrCreateCalendar({ create: false });
    const calendarId = cal ? cal.getId() : (CalendarHelper.getCalendarId() || '');
    const rows = _visibleMapRows(ctx);
    const stats = _summariseMapRows(rows);
    return Response.ok({
      featureEnabled: _featureEnabled(),
      calendar: cal
        ? { id: cal.getId(), name: cal.getName(), url: CalendarHelper.calendarUrl(cal) }
        : { id: calendarId, name: '', url: '' },
      stats: stats,
      config: {
        syncProjects: !!(Config.CALENDAR && Config.CALENDAR.SYNC_PROJECTS),
        syncMilestones: !!(Config.CALENDAR && Config.CALENDAR.SYNC_MILESTONES),
        sendInvites: !!(Config.CALENDAR && Config.CALENDAR.SEND_INVITES),
        reminderMinutes: (Config.CALENDAR && Config.CALENDAR.REMINDER_MINUTES) || [],
        maxAttendees: (Config.CALENDAR && Config.CALENDAR.MAX_ATTENDEES) || 25,
        sweepBatchSize: (Config.CALENDAR && Config.CALENDAR.SWEEP_BATCH_SIZE) || 100,
      },
    });
  }

  function listSyncMap(payload, ctx) {
    _assertAuth(ctx);
    PermissionService.require(ctx, 'calendar', 'read', 'own');
    const rows = _visibleMapRows(ctx);
    const filter = (payload && payload.status) || null;
    const filtered = filter
      ? rows.filter(function (r) { return r.status === filter; })
      : rows;
    filtered.sort(function (a, b) {
      return String(b.lastSyncedAt || b.createdAt || '')
        .localeCompare(String(a.lastSyncedAt || a.createdAt || ''));
    });
    return Response.ok(filtered.map(_expandMapRow));
  }

  // -----------------------------------------------------------------
  // Hooks from ProjectService / MilestoneService
  //
  // These are the sole entrypoints called with `ctx` set to the parent
  // request's ctx and inside the parent's LockHelper.withLock. They
  // must swallow every error so a Calendar outage never fails a
  // project/milestone mutation.
  // -----------------------------------------------------------------

  function syncProject(project, ctx, opts) {
    return _safe('project', function () {
      if (!_shouldSyncProject(project)) return { skipped: true, reason: 'disabled' };
      const cal = CalendarHelper.getOrCreateCalendar({ create: true });
      if (!cal) return { skipped: true, reason: 'no_calendar' };
      const map = CalendarSyncMapRepository.findByResource(
        CALENDAR_RESOURCE_TYPE.PROJECT,
        project.id
      );
      if (project.isDeleted === true || String(project.isDeleted).toLowerCase() === 'true') {
        return _deleteEvent(cal, CALENDAR_RESOURCE_TYPE.PROJECT, project.id, ctx);
      }
      const eventOpts = _projectEventOpts(project);
      return _upsertEvent(cal, {
        resourceType: CALENDAR_RESOURCE_TYPE.PROJECT,
        resourceId: project.id,
        projectId: project.id,
        map: map,
        eventOpts: eventOpts,
        ctx: ctx,
        auditEntityId: project.id,
      });
    }, ctx);
  }

  function syncMilestone(milestone, ctx, opts) {
    return _safe('milestone', function () {
      if (!(Config.CALENDAR && Config.CALENDAR.SYNC_MILESTONES)) {
        return { skipped: true, reason: 'disabled' };
      }
      if (milestone.isDeleted === true || String(milestone.isDeleted).toLowerCase() === 'true') {
        return _deleteEvent(null, CALENDAR_RESOURCE_TYPE.MILESTONE, milestone.id, ctx);
      }
      const project = ProjectRepository.findById(milestone.projectId);
      if (!project) return { skipped: true, reason: 'orphan' };
      if (!_shouldSyncProject(project)) {
        return _deleteEvent(null, CALENDAR_RESOURCE_TYPE.MILESTONE, milestone.id, ctx);
      }
      const cal = CalendarHelper.getOrCreateCalendar({ create: true });
      if (!cal) return { skipped: true, reason: 'no_calendar' };
      const map = CalendarSyncMapRepository.findByResource(
        CALENDAR_RESOURCE_TYPE.MILESTONE,
        milestone.id
      );
      const eventOpts = _milestoneEventOpts(milestone, project);
      return _upsertEvent(cal, {
        resourceType: CALENDAR_RESOURCE_TYPE.MILESTONE,
        resourceId: milestone.id,
        projectId: project.id,
        map: map,
        eventOpts: eventOpts,
        ctx: ctx,
        auditEntityId: milestone.id,
      });
    }, ctx);
  }

  function deleteProjectEvent(projectId, ctx) {
    return _safe('project.delete', function () {
      if (!_featureEnabled()) return { skipped: true };
      const cal = CalendarHelper.getOrCreateCalendar({ create: false });
      // Cascade: delete every milestone event first, then the project event.
      const rows = CalendarSyncMapRepository.findByProject(projectId);
      rows.forEach(function (r) {
        if (r.resourceType === CALENDAR_RESOURCE_TYPE.MILESTONE) {
          _deleteEvent(cal, r.resourceType, r.resourceId, ctx);
        }
      });
      return _deleteEvent(cal, CALENDAR_RESOURCE_TYPE.PROJECT, projectId, ctx);
    }, ctx);
  }

  function deleteMilestoneEvent(milestoneId, ctx) {
    return _safe('milestone.delete', function () {
      if (!_featureEnabled()) return { skipped: true };
      const cal = CalendarHelper.getOrCreateCalendar({ create: false });
      return _deleteEvent(cal, CALENDAR_RESOURCE_TYPE.MILESTONE, milestoneId, ctx);
    }, ctx);
  }

  // -----------------------------------------------------------------
  // Manual per-project resync (UI "Sync now")
  // -----------------------------------------------------------------

  function resyncProject(payload, ctx) {
    _assertAuth(ctx);
    if (!payload || !payload.projectId) throw ValidationError('projectId is required.');
    const project = ProjectRepository.findById(payload.projectId);
    if (!project) throw NotFoundError('Project', payload.projectId);
    PermissionService.require(ctx, 'calendar', 'sync', 'own');
    if (!_featureEnabled()) {
      throw ValidationError('Calendar sync feature is disabled.');
    }
    return LockHelper.withLock(function () {
      const result = { project: null, milestones: [], errors: [] };
      const prj = syncProject(project, ctx);
      result.project = prj;
      const milestones = MilestoneRepository.findByProject(project.id);
      milestones.forEach(function (m) {
        try {
          const r = syncMilestone(m, ctx);
          result.milestones.push({ id: m.id, ok: !r.error, r: r });
        } catch (e) {
          result.milestones.push({ id: m.id, ok: false, error: String(e) });
          result.errors.push({ id: m.id, error: String(e) });
        }
      });
      AuditService.log(
        {
          action: 'sync',
          module: AUDIT_MODULE.CALENDAR,
          entityId: project.id,
          newValue: {
            projectStatus: prj && prj.status,
            milestoneCount: milestones.length,
            errorCount: result.errors.length,
          },
        },
        ctx
      );
      return Response.ok(result);
    });
  }

  // -----------------------------------------------------------------
  // Admin: toggle feature flag runtime (writes ScriptProperties, so
  // it survives without a re-push). Config.FEATURES.CALENDAR_SYNC
  // remains the compile-time default; the property overrides it.
  // -----------------------------------------------------------------

  function setEnabled(payload, ctx) {
    _assertAuth(ctx);
    PermissionService.require(ctx, 'calendar', 'sync', 'all');
    if (!payload || typeof payload.enabled !== 'boolean') {
      throw ValidationError('enabled (boolean) is required.');
    }
    PropertiesService.getScriptProperties()
      .setProperty('CALENDAR_SYNC_ENABLED', payload.enabled ? 'true' : 'false');
    AuditService.log(
      {
        action: 'configure',
        module: AUDIT_MODULE.CALENDAR,
        entityId: 'feature.calendar_sync',
        newValue: { enabled: payload.enabled },
      },
      ctx
    );
    return Response.ok({ enabled: payload.enabled });
  }

  // -----------------------------------------------------------------
  // Nightly sweep — retries pending/failed rows.
  // -----------------------------------------------------------------

  function runDailySync(_payload, ctx) {
    if (!_featureEnabled()) {
      return { ok: false, reason: 'disabled', synced: 0, failed: 0 };
    }
    const cal = CalendarHelper.getOrCreateCalendar({ create: true });
    if (!cal) return { ok: false, reason: 'no_calendar', synced: 0, failed: 0 };

    const batch = (Config.CALENDAR && Config.CALENDAR.SWEEP_BATCH_SIZE) || 100;
    const pending = CalendarSyncMapRepository.findPending(batch);
    const stats = { checked: pending.length, synced: 0, failed: 0, skipped: 0 };

    pending.forEach(function (row) {
      try {
        if (row.resourceType === CALENDAR_RESOURCE_TYPE.PROJECT) {
          const p = ProjectRepository.findById(row.resourceId);
          if (!p || p.isDeleted === true || String(p.isDeleted).toLowerCase() === 'true') {
            _deleteEvent(cal, row.resourceType, row.resourceId, ctx || null);
            stats.skipped += 1;
            return;
          }
          const r = syncProject(p, ctx || null);
          if (r && r.status === CALENDAR_SYNC_STATUS.SYNCED) stats.synced += 1;
          else if (r && r.error) stats.failed += 1;
          else stats.skipped += 1;
        } else if (row.resourceType === CALENDAR_RESOURCE_TYPE.MILESTONE) {
          const m = MilestoneRepository.findById(row.resourceId);
          if (!m || m.isDeleted === true || String(m.isDeleted).toLowerCase() === 'true') {
            _deleteEvent(cal, row.resourceType, row.resourceId, ctx || null);
            stats.skipped += 1;
            return;
          }
          const r = syncMilestone(m, ctx || null);
          if (r && r.status === CALENDAR_SYNC_STATUS.SYNCED) stats.synced += 1;
          else if (r && r.error) stats.failed += 1;
          else stats.skipped += 1;
        }
      } catch (e) {
        stats.failed += 1;
        Log.warn('calendar.sweep_row_failed', {
          id: row.id,
          resource: row.resourceType,
          resourceId: row.resourceId,
          error: String(e),
        });
      }
    });

    if (ctx && ctx.userId) {
      AuditService.log(
        {
          action: 'sync',
          module: AUDIT_MODULE.CALENDAR,
          entityId: 'daily.sweep',
          newValue: stats,
        },
        ctx
      );
    }
    Log.info('calendar.daily_sweep', stats);
    return Object.assign({ ok: true }, stats);
  }

  // ================================================================
  // Internals
  // ================================================================

  function _featureEnabled() {
    // ScriptProperty override wins so an admin can silence the feature
    // in production without a redeploy.
    try {
      const p = PropertiesService.getScriptProperties().getProperty('CALENDAR_SYNC_ENABLED');
      if (p === 'false') return false;
      if (p === 'true') return true;
    } catch (_) { /* ignore */ }
    return !!(Config.FEATURES && Config.FEATURES.CALENDAR_SYNC);
  }

  function _shouldSyncProject(project) {
    if (!_featureEnabled()) return false;
    if (!project) return false;
    if (!(Config.CALENDAR && Config.CALENDAR.SYNC_PROJECTS
      || Config.CALENDAR && Config.CALENDAR.SYNC_MILESTONES)) return false;
    // Empty / undefined syncCalendar defaults to TRUE (opt-out semantics).
    if (project.syncCalendar === false) return false;
    if (String(project.syncCalendar).toLowerCase() === 'false') return false;
    return true;
  }

  function _assertAuth(ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Sign-in required.');
  }

  function _safe(phase, fn, ctx) {
    if (!_featureEnabled()) return { skipped: true, reason: 'disabled' };
    try {
      return fn();
    } catch (e) {
      Log.warn('calendar.' + phase + '_failed', { error: String(e) });
      return { error: String(e) };
    }
  }

  function _projectEventOpts(project) {
    const client = project.clientId ? ClientRepository.findById(project.clientId) : null;
    const clientName = client ? client.companyName : '';
    const attendees = _attendeeEmailsForProject(project);
    const title = '[' + (project.projectNumber || project.id) + '] ' + (project.name || 'Project');
    const parts = [];
    if (project.description) parts.push(String(project.description));
    if (clientName) parts.push('Client: ' + clientName);
    if (project.status) parts.push('Status: ' + project.status);
    if (project.priority) parts.push('Priority: ' + project.priority);
    parts.push('— Auto-synced by ERP —');
    return {
      title: title,
      startDate: project.startDate,
      endDate: project.endDate || project.startDate,
      description: parts.join('\n'),
      location: project.location || '',
      attendees: attendees,
      reminderMinutes: (Config.CALENDAR && Config.CALENDAR.REMINDER_MINUTES) || [],
      sendInvites: !!(Config.CALENDAR && Config.CALENDAR.SEND_INVITES),
    };
  }

  function _milestoneEventOpts(milestone, project) {
    const attendees = _attendeeEmailsForProject(project);
    const projLabel = project.projectNumber || project.id;
    const title = 'Milestone · ' + projLabel + ' · ' + (milestone.name || 'Milestone');
    const parts = [];
    if (milestone.description) parts.push(String(milestone.description));
    if (project.name) parts.push('Project: ' + project.name);
    if (milestone.status) parts.push('Status: ' + milestone.status);
    if (milestone.weight != null) parts.push('Weight: ' + milestone.weight);
    parts.push('— Auto-synced by ERP —');
    return {
      title: title,
      startDate: milestone.dueDate,
      endDate: milestone.dueDate,
      description: parts.join('\n'),
      location: project.location || '',
      attendees: attendees,
      reminderMinutes: (Config.CALENDAR && Config.CALENDAR.REMINDER_MINUTES) || [],
      sendInvites: !!(Config.CALENDAR && Config.CALENDAR.SEND_INVITES),
    };
  }

  /**
   * Resolve attendees for a project — active PM + OM assignments plus
   * the project's own managerId. Deduped and email-format checked.
   */
  function _attendeeEmailsForProject(project) {
    if (!project || !project.id) return [];
    const emails = {};
    // Manager on the project record itself.
    if (project.managerId) {
      const mgr = EmployeeRepository.findById(project.managerId);
      if (mgr && mgr.email) emails[String(mgr.email).toLowerCase()] = true;
    }
    let assignments = [];
    try { assignments = AssignmentRepository.findByProject(project.id) || []; }
    catch (_) { assignments = []; }
    for (let i = 0; i < assignments.length; i += 1) {
      const a = assignments[i];
      if (!a || a.assignmentStatus !== ASSIGNMENT_STATUS.ACTIVE) continue;
      if (a.role !== ASSIGNMENT_ROLE.PROJECT_MANAGER
        && a.role !== ASSIGNMENT_ROLE.OPERATION_MANAGER) continue;
      if (!a.employeeId) continue;
      const emp = EmployeeRepository.findById(a.employeeId);
      if (emp && emp.email) emails[String(emp.email).toLowerCase()] = true;
    }
    return Object.keys(emails);
  }

  function _upsertEvent(cal, args) {
    const now = DateUtil.nowIso();
    if (args.map && args.map.eventId) {
      let readback;
      try {
        readback = CalendarHelper.updateAllDayEvent(cal, args.map.eventId, args.eventOpts);
      } catch (e) {
        return _markFailed(args.map, args.ctx, e);
      }
      const patched = CalendarSyncMapRepository.update(args.map.id, {
        title: args.eventOpts.title,
        startDate: args.eventOpts.startDate,
        endDate: args.eventOpts.endDate,
        calendarId: cal.getId(),
        eventId: readback.id,
        eventUrl: readback.url,
        lastEtag: readback.etag,
        lastSyncedAt: now,
        status: CALENDAR_SYNC_STATUS.SYNCED,
        errorMessage: '',
        retryCount: 0,
      }, args.ctx).newRecord;
      AuditService.log(
        {
          action: 'sync',
          module: AUDIT_MODULE.CALENDAR,
          entityId: args.auditEntityId,
          newValue: { op: 'update', eventId: readback.id },
        },
        args.ctx
      );
      return Object.assign({}, patched, { operation: 'update' });
    }
    let readback;
    try {
      readback = CalendarHelper.createAllDayEvent(cal, args.eventOpts);
    } catch (e) {
      return _persistFailedInsert(args, e);
    }
    const inserted = CalendarSyncMapRepository.insert({
      resourceType: args.resourceType,
      resourceId: args.resourceId,
      projectId: args.projectId,
      calendarId: cal.getId(),
      eventId: readback.id,
      eventUrl: readback.url,
      title: args.eventOpts.title,
      startDate: args.eventOpts.startDate,
      endDate: args.eventOpts.endDate,
      lastEtag: readback.etag,
      lastSyncedAt: now,
      status: CALENDAR_SYNC_STATUS.SYNCED,
      errorMessage: '',
      retryCount: 0,
    }, args.ctx);
    AuditService.log(
      {
        action: 'sync',
        module: AUDIT_MODULE.CALENDAR,
        entityId: args.auditEntityId,
        newValue: { op: 'create', eventId: readback.id },
      },
      args.ctx
    );
    return Object.assign({}, inserted, { operation: 'create' });
  }

  function _markFailed(mapRow, ctx, e) {
    if (!mapRow) return { error: String(e) };
    const patched = CalendarSyncMapRepository.update(mapRow.id, {
      status: CALENDAR_SYNC_STATUS.FAILED,
      errorMessage: String(e && e.message ? e.message : e).slice(0, 500),
      retryCount: (Number(mapRow.retryCount) || 0) + 1,
    }, ctx).newRecord;
    Log.warn('calendar.event_update_failed', {
      id: mapRow.id,
      resourceType: mapRow.resourceType,
      resourceId: mapRow.resourceId,
      error: String(e),
    });
    return Object.assign({}, patched, { error: String(e) });
  }

  function _persistFailedInsert(args, e) {
    const now = DateUtil.nowIso();
    const inserted = CalendarSyncMapRepository.insert({
      resourceType: args.resourceType,
      resourceId: args.resourceId,
      projectId: args.projectId,
      calendarId: (Config.CALENDAR && Config.CALENDAR.CALENDAR_ID) || '',
      eventId: '',
      eventUrl: '',
      title: args.eventOpts.title,
      startDate: args.eventOpts.startDate,
      endDate: args.eventOpts.endDate,
      lastEtag: '',
      lastSyncedAt: now,
      status: CALENDAR_SYNC_STATUS.FAILED,
      errorMessage: String(e && e.message ? e.message : e).slice(0, 500),
      retryCount: 1,
    }, args.ctx);
    Log.warn('calendar.event_create_failed', {
      resourceType: args.resourceType,
      resourceId: args.resourceId,
      error: String(e),
    });
    return Object.assign({}, inserted, { error: String(e) });
  }

  function _deleteEvent(cal, resourceType, resourceId, ctx) {
    const map = CalendarSyncMapRepository.findByResource(resourceType, resourceId);
    if (!map) return { skipped: true, reason: 'no_map' };
    let deleted = false;
    if (cal && map.eventId) {
      try { deleted = CalendarHelper.deleteEvent(cal, map.eventId); }
      catch (e) {
        return _markFailed(map, ctx, e);
      }
    }
    const patched = CalendarSyncMapRepository.update(map.id, {
      status: CALENDAR_SYNC_STATUS.SKIPPED,
      eventId: '',
      eventUrl: '',
      errorMessage: '',
      lastSyncedAt: DateUtil.nowIso(),
    }, ctx).newRecord;
    AuditService.log(
      {
        action: 'sync',
        module: AUDIT_MODULE.CALENDAR,
        entityId: resourceId,
        newValue: { op: 'delete', deleted: deleted },
      },
      ctx
    );
    return Object.assign({}, patched, { operation: 'delete', deleted: deleted });
  }

  function _visibleMapRows(ctx) {
    const canAll = PermissionService.can(ctx, 'calendar', 'read', 'all');
    const rows = CalendarSyncMapRepository.findAll() || [];
    if (canAll) return rows;
    const canTeam = PermissionService.can(ctx, 'calendar', 'read', 'team');
    const employeeId = ctx && ctx.employeeId;
    let visibleProjectIds = null;
    if (canTeam || !canAll) {
      visibleProjectIds = _projectIdsVisibleTo(employeeId);
    }
    if (!visibleProjectIds) return [];
    return rows.filter(function (r) {
      return visibleProjectIds[r.projectId];
    });
  }

  function _projectIdsVisibleTo(employeeId) {
    const map = {};
    if (!employeeId) return map;
    // 1. Assignments the user has.
    let assignments = [];
    try { assignments = AssignmentRepository.findByEmployee(employeeId) || []; }
    catch (_) { assignments = []; }
    assignments.forEach(function (a) { if (a && a.projectId) map[a.projectId] = true; });
    // 2. Projects where they are the manager.
    let managed = [];
    try { managed = ProjectRepository.findByManager(employeeId) || []; }
    catch (_) { managed = []; }
    managed.forEach(function (p) { if (p && p.id) map[p.id] = true; });
    return map;
  }

  function _summariseMapRows(rows) {
    const s = {
      total: rows.length,
      synced: 0, pending: 0, failed: 0, skipped: 0,
      lastSyncedAt: '',
    };
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (r.status === CALENDAR_SYNC_STATUS.SYNCED) s.synced += 1;
      else if (r.status === CALENDAR_SYNC_STATUS.PENDING) s.pending += 1;
      else if (r.status === CALENDAR_SYNC_STATUS.FAILED) s.failed += 1;
      else if (r.status === CALENDAR_SYNC_STATUS.SKIPPED) s.skipped += 1;
      if (r.lastSyncedAt && (!s.lastSyncedAt || r.lastSyncedAt > s.lastSyncedAt)) {
        s.lastSyncedAt = r.lastSyncedAt;
      }
    }
    return s;
  }

  function _expandMapRow(r) {
    if (!r) return r;
    const out = Object.assign({}, r);
    if (r.resourceType === CALENDAR_RESOURCE_TYPE.PROJECT) {
      const p = ProjectRepository.findById(r.resourceId);
      if (p) {
        out.projectNumber = p.projectNumber;
        out.projectName = p.name;
        out.projectStatus = p.status;
      }
    } else if (r.resourceType === CALENDAR_RESOURCE_TYPE.MILESTONE) {
      const m = MilestoneRepository.findById(r.resourceId);
      if (m) {
        out.milestoneName = m.name;
        out.milestoneDueDate = m.dueDate;
        out.milestoneStatus = m.status;
      }
      if (r.projectId) {
        const p = ProjectRepository.findById(r.projectId);
        if (p) {
          out.projectNumber = p.projectNumber;
          out.projectName = p.name;
        }
      }
    }
    return out;
  }

  return {
    bootstrap: bootstrap,
    status: status,
    listSyncMap: listSyncMap,
    syncProject: syncProject,
    syncMilestone: syncMilestone,
    deleteProjectEvent: deleteProjectEvent,
    deleteMilestoneEvent: deleteMilestoneEvent,
    resyncProject: resyncProject,
    setEnabled: setEnabled,
    runDailySync: runDailySync,
  };
})();

/** Top-level wrapper so the Apps Script trigger UI can pick it up. */
function runDailyCalendarSync() {
  return CalendarService.runDailySync(null, null);
}
