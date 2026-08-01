/**
 * DepartmentService — thin domain-safe wrapper around DepartmentRepository.
 *
 * Enforces:
 *   - RBAC via PermissionService (resource='department')
 *   - Referential integrity on delete (block if employees reference it)
 *   - Audit logging on every mutation
 */

const DepartmentService = (function () {
  /**
   * Phase 3j — auto-scoped department list.
   *
   * Instead of forcing every caller to have `department:read:all`,
   * we look at their highest available scope and shape the result:
   *
   *   all  → every department (Admin / Director / OM / Finance / PM)
   *   team → own dept + depts of subordinates assigned to projects
   *          the caller supervises/manages (Supervisor)
   *   own  → only the caller's own department (Employee)
   *
   * The Field Ops CA form uses this so the "Unit Pengaju" dropdown
   * is naturally constrained to what the caller may pick, without a
   * dedicated endpoint. Any consumer that needs the true full list
   * (e.g. Settings admin) is already gated by a higher role and
   * gets the unfiltered result.
   */
  function list(_payload, ctx) {
    const rows = _autoScopedDepartments(ctx);
    return Response.ok(rows);
  }

  function get(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    // Same auto-scope as list — if the caller can see this
    // department via any scope, allow it. Prevents Employees
    // from probing arbitrary department IDs while still letting
    // profile views resolve their own department name without
    // a permission escalation.
    const allowed = _autoScopedDepartments(ctx);
    const rec = allowed.filter(function (d) { return d.id === payload.id; })[0];
    if (!rec) throw NotFoundError('Department', payload.id);
    return Response.ok(rec);
  }

  /**
   * Returns the department IDs a caller may legitimately act as the
   * "Unit Pengaju" for. Consumed by CashAdvanceService.upsertFieldOps
   * for defense-in-depth so a savvy client can't POST an arbitrary
   * unit even if they bypass the UI dropdown.
   *
   * Return value semantics:
   *   null   → unrestricted (has read:all)
   *   []     → allowed nothing (caller has no linked employee)
   *   [ids]  → exactly this set may be selected
   */
  function allowedUnitIdsFor(ctx) {
    if (PermissionService.can(ctx, 'department', 'read', 'all')) return null;
    if (PermissionService.can(ctx, 'department', 'read', 'team')) {
      return _teamDepartmentIds(ctx);
    }
    if (PermissionService.can(ctx, 'department', 'read', 'own')) {
      const own = _ownDepartmentId(ctx);
      return own ? [own] : [];
    }
    return [];
  }

  function _autoScopedDepartments(ctx) {
    const all = DepartmentRepository.findAll();
    if (PermissionService.can(ctx, 'department', 'read', 'all')) return all;

    if (PermissionService.can(ctx, 'department', 'read', 'team')) {
      const teamIds = _teamDepartmentIds(ctx);
      return all.filter(function (d) { return teamIds.indexOf(d.id) !== -1; });
    }
    if (PermissionService.can(ctx, 'department', 'read', 'own')) {
      const ownId = _ownDepartmentId(ctx);
      return ownId ? all.filter(function (d) { return d.id === ownId; }) : [];
    }
    throw PermissionError('department', 'read');
  }

  function _ownDepartmentId(ctx) {
    if (!ctx || !ctx.userId) return null;
    const user = UserRepository.findById(ctx.userId);
    if (!user || !user.employeeId) return null;
    const emp = EmployeeRepository.findById(user.employeeId);
    return (emp && emp.departmentId) ? emp.departmentId : null;
  }

  /**
   * Own department + departments of active employees assigned to
   * projects the caller is active on. Used by Supervisor so their
   * Field Ops CA dropdown contains every unit their subordinates
   * belong to — the practical definition of "team-nya".
   *
   * Assignments key off `employeeId`, so we resolve the caller's
   * linked employee first. Field name is `assignmentStatus`
   * (matches AssignmentRepository columns).
   */
  function _teamDepartmentIds(ctx) {
    const ids = [];
    const ownId = _ownDepartmentId(ctx);
    if (ownId) ids.push(ownId);
    if (!ctx || !ctx.userId) return ids;

    const user = UserRepository.findById(ctx.userId);
    if (!user || !user.employeeId) return ids;
    const myEmpId = user.employeeId;

    let allAssignments = [];
    try {
      allAssignments = AssignmentRepository.findAll();
    } catch (_e) { /* AssignmentRepository not loaded — bail out gracefully */ }

    const projectIds = [];
    allAssignments.forEach(function (a) {
      if (a.employeeId === myEmpId && a.assignmentStatus === 'Active' && a.projectId) {
        if (projectIds.indexOf(a.projectId) === -1) projectIds.push(a.projectId);
      }
    });

    projectIds.forEach(function (pid) {
      allAssignments.forEach(function (a) {
        if (a.projectId !== pid || a.assignmentStatus !== 'Active' || !a.employeeId) return;
        const emp = EmployeeRepository.findById(a.employeeId);
        if (emp && emp.departmentId && ids.indexOf(emp.departmentId) === -1) {
          ids.push(emp.departmentId);
        }
      });
    });
    return ids;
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

  return {
    list: list,
    get: get,
    create: create,
    update: update,
    remove: remove,
    // Phase 3j — exposed for CashAdvanceService to validate the
    // "Unit Pengaju" picker on the Field Ops CA form.
    allowedUnitIdsFor: allowedUnitIdsFor,
  };
})();
