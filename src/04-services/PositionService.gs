/**
 * PositionService — thin domain wrapper mirroring DepartmentService.
 */

const PositionService = (function () {
  function list(_payload, ctx) {
    PermissionService.require(ctx, 'position', 'read', 'all');
    return Response.ok(PositionRepository.findAll());
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'position', 'read', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = PositionRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Position', payload.id);
    return Response.ok(rec);
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'position', 'create', 'all');
    PositionValidator.validateCreate(payload);
    return LockHelper.withLock(function () {
      const rec = PositionRepository.insert(payload, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.POSITION, entityId: rec.id, newValue: rec },
        ctx
      );
      return Response.ok(rec);
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'position', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PositionValidator.validateUpdate(payload);
    const { id, ...patch } = payload;
    return LockHelper.withLock(function () {
      const result = PositionRepository.update(id, patch, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.POSITION, entityId: id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      return Response.ok(result.newRecord);
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'position', 'delete', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const employees = EmployeeRepository.findByPosition(payload.id);
      if (employees.length > 0) {
        throw ConflictError(
          'Cannot delete: ' + employees.length + ' employee(s) still hold this position.',
          { referencingEmployees: employees.length }
        );
      }
      const rec = PositionRepository.softDelete(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.DELETE, module: AUDIT_MODULE.POSITION, entityId: payload.id, oldValue: rec },
        ctx
      );
      return Response.ok({ ok: true });
    });
  }

  return { list: list, get: get, create: create, update: update, remove: remove };
})();
