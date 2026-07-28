/**
 * DepartmentService — thin domain-safe wrapper around DepartmentRepository.
 *
 * Enforces:
 *   - RBAC via PermissionService (resource='department')
 *   - Referential integrity on delete (block if employees reference it)
 *   - Audit logging on every mutation
 */

const DepartmentService = (function () {
  function list(_payload, ctx) {
    PermissionService.require(ctx, 'department', 'read', 'all');
    const rows = DepartmentRepository.findAll();
    return Response.ok(rows);
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'department', 'read', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = DepartmentRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Department', payload.id);
    return Response.ok(rec);
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'department', 'create', 'all');
    DepartmentValidator.validateCreate(payload);
    return LockHelper.withLock(function () {
      const rec = DepartmentRepository.insert(payload, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.CREATE, module: AUDIT_MODULE.DEPARTMENT, entityId: rec.id, newValue: rec },
        ctx
      );
      return Response.ok(rec);
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'department', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    DepartmentValidator.validateUpdate(payload);
    const { id, ...patch } = payload;
    return LockHelper.withLock(function () {
      const result = DepartmentRepository.update(id, patch, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.UPDATE, module: AUDIT_MODULE.DEPARTMENT, entityId: id, oldValue: result.oldRecord, newValue: result.newRecord },
        ctx
      );
      return Response.ok(result.newRecord);
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'department', 'delete', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const employees = EmployeeRepository.findByDepartment(payload.id);
      if (employees.length > 0) {
        throw ConflictError(
          'Cannot delete: ' + employees.length + ' employee(s) still reference this department. ' +
            'Reassign them first.',
          { referencingEmployees: employees.length }
        );
      }
      const rec = DepartmentRepository.softDelete(payload.id, ctx);
      AuditService.log(
        { action: AUDIT_ACTION.DELETE, module: AUDIT_MODULE.DEPARTMENT, entityId: payload.id, oldValue: rec },
        ctx
      );
      return Response.ok({ ok: true });
    });
  }

  return { list: list, get: get, create: create, update: update, remove: remove };
})();
