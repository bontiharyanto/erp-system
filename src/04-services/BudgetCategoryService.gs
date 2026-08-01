/**
 * BudgetCategoryService — admin CRUD for BudgetCategories.
 *
 * The 9 system categories seeded by OnInstall (`isSystem: true`) are
 * partially locked: name + description are editable, but code cannot be
 * renamed and the row cannot be deleted. This mirrors how ERP systems
 * generally treat chart-of-accounts-like tables — you can retitle a
 * category, never repurpose its code.
 *
 * Referential integrity: deleting a category is refused if any
 * BudgetDetail rows still reference it (protects historical budgets).
 */

const BudgetCategoryService = (function () {
  // Reuse the 'budget' RBAC resource — categories are administered by the
  // same roles that manage budgets (Finance/Admin). Keeps the permission
  // matrix small.
  function list(_payload, ctx) {
    PermissionService.require(ctx, 'budget', 'read', 'own');
    return Response.ok(BudgetCategoryRepository.findAll());
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'budget', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = BudgetCategoryRepository.findById(payload.id);
    if (!rec) throw NotFoundError('BudgetCategory', payload.id);
    return Response.ok(rec);
  }

  function create(payload, ctx) {
    PermissionService.require(ctx, 'budget', 'create', 'all');
    BudgetValidator.validateCategoryCreate(payload);
    return LockHelper.withLock(function () {
      // User-created categories are never system-locked.
      const rec = BudgetCategoryRepository.insert(
        Object.assign({}, payload, { isSystem: false }),
        ctx
      );
      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.BUDGET,
        entityId: rec.id,
        newValue: rec,
      }, ctx);
      return Response.ok(rec);
    });
  }

  function update(payload, ctx) {
    PermissionService.require(ctx, 'budget', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    BudgetValidator.validateCategoryUpdate(payload);

    return LockHelper.withLock(function () {
      const existing = BudgetCategoryRepository.findById(payload.id);
      if (!existing) throw NotFoundError('BudgetCategory', payload.id);
      const { id, isSystem: _sys, ...patch } = payload;

      // System categories: allow rename (name/description) but preserve code.
      if (existing.isSystem && patch.code && patch.code !== existing.code) {
        throw ConflictError(
          'System budget categories cannot have their code changed. Only name and description are editable.',
          { code: existing.code }
        );
      }

      const result = BudgetCategoryRepository.update(id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.BUDGET,
        entityId: id,
        oldValue: result.oldRecord,
        newValue: result.newRecord,
      }, ctx);
      return Response.ok(result.newRecord);
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'budget', 'update', 'all');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const existing = BudgetCategoryRepository.findById(payload.id);
      if (!existing) throw NotFoundError('BudgetCategory', payload.id);
      if (existing.isSystem) {
        throw ConflictError(
          'System budget categories cannot be deleted. Rename the display name if you no longer need it.',
          { code: existing.code }
        );
      }
      const referencing = BudgetDetailRepository.findAll().filter(function (d) {
        return d.categoryId === payload.id;
      });
      if (referencing.length) {
        throw ConflictError(
          'Cannot delete: ' + referencing.length + ' budget line item(s) still reference this category.',
          { referencingDetails: referencing.length }
        );
      }
      const rec = BudgetCategoryRepository.softDelete(payload.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.BUDGET,
        entityId: payload.id,
        oldValue: rec,
      }, ctx);
      return Response.ok({ ok: true });
    });
  }

  return { list: list, get: get, create: create, update: update, remove: remove };
})();
