/**
 * ClientService.
 *
 * Responsibilities:
 *   - RBAC via PermissionService (resource='client')
 *   - Payload validation via ClientValidator
 *   - Lock-guarded writes + audit logging
 *   - Automatic clientCode generation + Drive folder provisioning
 *   - Referential integrity on delete (block if any project references this client)
 *
 * Returned objects are "expanded" with a projectCount so list views can show
 * an at-a-glance workload indicator without a second round-trip.
 */

const ClientService = (function () {
  function _projectStatsForClient(clientId) {
    const projects = ProjectRepository.findByClient(clientId);
    return {
      total: projects.length,
      active: projects.filter(function (p) { return p.status === PROJECT_STATUS.ACTIVE; }).length,
    };
  }

  function _expand(record, options) {
    if (!record) return record;
    const stats = (options && options.stats) || _projectStatsForClient(record.id);
    return Object.assign({}, record, {
      projectCount: stats.total,
      activeProjectCount: stats.active,
      driveFolderUrl: record.driveFolderId ? DriveHelper.fileUrl(record.driveFolderId) : null,
    });
  }

  function _statsByClient() {
    const all = ProjectRepository.findAll();
    const map = {};
    for (let i = 0; i < all.length; i++) {
      const cid = all[i].clientId;
      if (!cid) continue;
      if (!map[cid]) map[cid] = { total: 0, active: 0 };
      map[cid].total += 1;
      if (all[i].status === PROJECT_STATUS.ACTIVE) map[cid].active += 1;
    }
    return map;
  }

  function list(payload, ctx) {
    PermissionService.require(ctx, 'client', 'read', 'all');
    const q = (payload && payload.query) || '';
    let rows = q ? ClientRepository.search(q) : ClientRepository.findAll();
    if (payload && payload.industry) {
      rows = rows.filter(function (c) {
        return String(c.industry || '').toLowerCase() === String(payload.industry).toLowerCase();
      });
    }
    // Phase 2g — Advanced Filter builder (AND with the simple filters).
    if (payload && payload.advancedFilter) {
      rows = FilterEngine.apply(rows, payload.advancedFilter, 'client');
    }
    rows.sort(function (a, b) {
      return String(a.companyName || '').localeCompare(String(b.companyName || ''));
    });
    // Fetch project counts once and dispatch by client id — O(P + C) instead
    // of O(C * P).
    const statsByClient = _statsByClient();
    return Response.ok(rows.map(function (c) {
      return _expand(c, { stats: statsByClient[c.id] || { total: 0, active: 0 } });
    }));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'client', 'read', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = ClientRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Client', payload.id);
    return Response.ok(_expand(rec));
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'client', 'create', 'all');
    ClientValidator.validateCreate(payload);
    return LockHelper.withLock(function () {
      const rec = ClientRepository.insert(payload, ctx);

      let folderId = null;
      try {
        const folder = DriveHelper.createClientFolder(rec.clientCode, rec.companyName);
        folderId = folder.getId();
        ClientRepository.update(rec.id, { driveFolderId: folderId }, ctx);
      } catch (e) {
        Log.warn('client.drive_folder_failed', { clientId: rec.id, error: String(e) });
      }
      const stored = folderId ? Object.assign({}, rec, { driveFolderId: folderId }) : rec;

      AuditService.log(
        { action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.CLIENT, entityId: rec.id, newValue: stored },
        ctx
      );
      return Response.ok(_expand(stored));
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'client', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    ClientValidator.validateUpdate(payload);
    const { id, ...patch } = payload;
    return LockHelper.withLock(function () {
      const result = ClientRepository.update(id, patch, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.CLIENT, entityId: id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      return Response.ok(_expand(result.newRecord));
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'client', 'delete', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const projects = ProjectRepository.findByClient(payload.id);
      if (projects.length > 0) {
        throw ConflictError(
          'Cannot deactivate: ' + projects.length + ' project(s) still reference this client. ' +
            'Close or reassign them first.',
          { referencingProjects: projects.length }
        );
      }
      const rec = ClientRepository.softDelete(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.DELETE, module: AUDIT_MODULE.CLIENT, entityId: payload.id, oldValue: rec },
        ctx
      );
      return Response.ok({ ok: true });
    });
  }

  function restore(payload, ctx) {
    PermissionService.require(ctx, 'client', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = ClientRepository.restore(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.CLIENT, entityId: payload.id, newValue: rec },
        ctx
      );
      return Response.ok(_expand(rec));
    });
  }

  return {
    list: list,
    get: get,
    create: create,
    update: update,
    remove: remove,
    restore: restore,
  };
})();
