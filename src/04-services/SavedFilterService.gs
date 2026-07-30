/**
 * SavedFilterService — CRUD + apply pipeline for the Advanced Filter
 * builder (Phase 2g).
 *
 * User-facing behaviour:
 *
 *   list(resource)     — merges the caller's private saved filters
 *                        with the seeded "starter" (isSystem=true /
 *                        shareScope='org') pool for the resource,
 *                        sorted by sortOrder then name.
 *
 *   get(id)            — returns a single filter, subject to visibility
 *                        (own row OR shareScope='org').
 *
 *   upsert(payload)    — create-or-update on (id, name, resource,
 *                        filter, description, shareScope, isDefault,
 *                        sortOrder). Runs both validators. Enforces
 *                        Config.FILTERS.MAX_FILTERS_PER_USER_PER_RESOURCE.
 *                        Setting isDefault=true here clears any prior
 *                        default for the same (user, resource) pair.
 *
 *   remove(id)         — soft-deletes the row. Only the owner may delete
 *                        (or Admin via `all` scope). System filters are
 *                        refused.
 *
 *   setDefault(id, on) — pins/unpins the filter as the default for its
 *                        resource. Inside a lock so the invariant
 *                        (≤ 1 default per user per resource) holds.
 *
 *   apply(payload)     — server-side preview: runs the filter against
 *                        the caller-visible rows of the target resource
 *                        and returns { count, sample: rows.slice(0, 5) }.
 *                        Never used by production list views (those
 *                        call FilterEngine directly). Only for the
 *                        "Test filter" button in the builder UI.
 *
 * All state-changing paths call `AuditService.log`.
 */

const SavedFilterService = (function () {

  const RESOURCE_KEYS = FilterFieldRegistry.resourceKeys();
  const MAX_PER_USER_RESOURCE = Config.FILTERS.MAX_FILTERS_PER_USER_PER_RESOURCE;

  function metadata(_payload, ctx) {
    PermissionService.require(ctx, 'savedFilter', 'read', 'own');
    return Response.ok(FilterFieldRegistry.metadata());
  }

  function list(payload, ctx) {
    PermissionService.require(ctx, 'savedFilter', 'read', 'own');
    if (!payload || !payload.resource) {
      throw ValidationError('resource is required.');
    }
    const resource = payload.resource;
    if (RESOURCE_KEYS.indexOf(resource) === -1) {
      throw ValidationError('Unknown resource: ' + resource + '.');
    }

    const mine = SavedFilterRepository.findByUserAndResource(ctx.userId, resource);
    const shared = SavedFilterRepository.findSystemForResource(resource);

    // Dedupe by id — a user's own shared filter should appear only once.
    const seen = {};
    const combined = [];
    function push(rec) {
      if (!rec || seen[rec.id]) return;
      seen[rec.id] = true;
      combined.push(_hydrate(rec));
    }
    mine.forEach(push);
    shared.forEach(push);

    combined.sort(function (a, b) {
      const oa = Number(a.sortOrder) || 0;
      const ob = Number(b.sortOrder) || 0;
      if (oa !== ob) return oa - ob;
      return String(a.name).localeCompare(String(b.name));
    });

    return Response.ok(combined);
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'savedFilter', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = SavedFilterRepository.findById(payload.id);
    if (!rec) throw NotFoundError('SavedFilter', payload.id);
    if (!_canRead(rec, ctx)) throw PermissionError('savedFilter', 'read');
    return Response.ok(_hydrate(rec));
  }

  function upsert(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'savedFilter', 'create', 'own');
      } else {
        PermissionService.require(ctx, 'savedFilter', 'update', 'own');
      }

      // Filter body may arrive as an already-object or a JSON string. Normalise
      // to an object before running the validator so it can inspect the shape.
      const clean = Object.assign({}, payload);
      clean.filter = _asFilterObject(payload.filter);

      SavedFilterValidator.validate(clean);

      if (isCreate) {
        const count = SavedFilterRepository.countByUserAndResource(ctx.userId, clean.resource);
        if (count >= MAX_PER_USER_RESOURCE) {
          throw ValidationError('You already have ' + MAX_PER_USER_RESOURCE
            + ' saved filters for this list. Delete one first.');
        }

        const record = SavedFilterRepository.insert({
          userId: ctx.userId,
          resource: clean.resource,
          name: clean.name,
          description: clean.description || '',
          filter: JSON.stringify(clean.filter),
          shareScope: 'private', // seeding is the only path to 'org'
          isDefault: clean.isDefault === true,
          isSystem: false,
          sortOrder: Number(clean.sortOrder) || 0,
        }, ctx);

        if (record.isDefault) _clearOtherDefaults(record, ctx);

        AuditService.log({
          action: AUDIT_ACTION.CREATE,
          module: AUDIT_MODULE.SAVED_FILTER,
          entityId: record.id,
          newValue: record,
        }, ctx);
        return Response.ok(_hydrate(record));
      }

      // -- update ---------------------------------------------------------
      const existing = SavedFilterRepository.findById(payload.id);
      if (!existing) throw NotFoundError('SavedFilter', payload.id);
      if (existing.isSystem) {
        throw ValidationError('System-provided filters cannot be edited.');
      }
      if (!_canWrite(existing, ctx)) {
        throw PermissionError('savedFilter', 'update');
      }

      const patch = {
        name: clean.name,
        description: clean.description || '',
        filter: JSON.stringify(clean.filter),
        sortOrder: Number(clean.sortOrder) || 0,
      };
      if (clean.isDefault !== undefined) patch.isDefault = clean.isDefault === true;

      const result = SavedFilterRepository.update(existing.id, patch, ctx);

      if (patch.isDefault === true) _clearOtherDefaults(result.newRecord, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.SAVED_FILTER,
        entityId: existing.id,
        oldValue: existing,
        newValue: result.newRecord,
      }, ctx);

      return Response.ok(_hydrate(result.newRecord));
    });
  }

  function remove(payload, ctx) {
    PermissionService.require(ctx, 'savedFilter', 'delete', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const existing = SavedFilterRepository.findById(payload.id);
      if (!existing) throw NotFoundError('SavedFilter', payload.id);
      if (existing.isSystem) {
        throw ValidationError('System-provided filters cannot be deleted.');
      }
      if (!_canWrite(existing, ctx)) {
        throw PermissionError('savedFilter', 'delete');
      }

      SavedFilterRepository.softDelete(existing.id, ctx);

      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.SAVED_FILTER,
        entityId: existing.id,
        oldValue: existing,
      }, ctx);

      return Response.ok({ id: existing.id });
    });
  }

  function setDefault(payload, ctx) {
    PermissionService.require(ctx, 'savedFilter', 'update', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const existing = SavedFilterRepository.findById(payload.id);
      if (!existing) throw NotFoundError('SavedFilter', payload.id);
      if (!_canRead(existing, ctx)) throw PermissionError('savedFilter', 'read');

      const on = payload.isDefault !== false; // default to true

      // Setting a system filter as default is allowed via a shadow user
      // preference row (Phase 2h+); for now only user-owned rows can be
      // pinned. Users pinning a starter filter is a follow-up.
      if (existing.isSystem || existing.userId !== ctx.userId) {
        throw ValidationError('Only your own filters can be pinned as default.');
      }

      const result = SavedFilterRepository.update(existing.id, { isDefault: on }, ctx);
      if (on) _clearOtherDefaults(result.newRecord, ctx);

      AuditService.log({
        action: on ? AUDIT_ACTION.UPDATE : AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.SAVED_FILTER,
        entityId: existing.id,
        oldValue: { isDefault: existing.isDefault },
        newValue: { isDefault: on },
      }, ctx);

      return Response.ok(_hydrate(result.newRecord));
    });
  }

  /**
   * Preview / "Test filter" endpoint. Runs the given filter against
   * the caller-visible rows of the resource, using each list service's
   * own `list()` (so scope + row-level ACL is preserved). Returns
   * `{ count, sample }` — sample is capped at 5 rows to keep the
   * payload small.
   *
   * Callers should NOT use this to power production list views —
   * those integrate FilterEngine at the service layer directly. The
   * builder UI uses it to give the user immediate feedback while
   * assembling conditions.
   */
  function apply(payload, ctx) {
    PermissionService.require(ctx, 'savedFilter', 'read', 'own');
    if (!payload) throw ValidationError('payload is required.');
    if (!payload.resource) throw ValidationError('resource is required.');

    const resource = payload.resource;
    const filter = _asFilterObject(payload.filter);
    SavedFilterValidator.validateFilter(filter, resource);

    const rows = _listVisibleRows(resource, ctx);
    const matched = FilterEngine.apply(rows, filter, resource);

    return Response.ok({
      count: matched.length,
      total: rows.length,
      sample: matched.slice(0, 5),
    });
  }

  // ---------------------------------------------------------------------
  // internals
  // ---------------------------------------------------------------------

  function _hydrate(rec) {
    if (!rec) return null;
    const filter = _asFilterObject(rec.filter);
    return {
      id: rec.id,
      userId: rec.userId,
      resource: rec.resource,
      name: rec.name,
      description: rec.description || '',
      filter: filter,
      shareScope: rec.shareScope || 'private',
      isDefault: rec.isDefault === true,
      isSystem: rec.isSystem === true,
      sortOrder: Number(rec.sortOrder) || 0,
      lastUsedAt: rec.lastUsedAt || '',
      useCount: Number(rec.useCount) || 0,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    };
  }

  function _asFilterObject(v) {
    if (!v) return { combinator: 'AND', conditions: [] };
    if (typeof v === 'string') {
      try { return JSON.parse(v); }
      catch (e) { throw ValidationError('filter must be valid JSON.'); }
    }
    return v;
  }

  function _canRead(rec, ctx) {
    if (!rec) return false;
    if (rec.isSystem || rec.shareScope === 'org') return true;
    if (rec.userId === ctx.userId) return true;
    return PermissionService.can(ctx, 'savedFilter', 'read', 'all');
  }

  function _canWrite(rec, ctx) {
    if (!rec) return false;
    if (rec.userId === ctx.userId) return true;
    return PermissionService.can(ctx, 'savedFilter', 'update', 'all');
  }

  /** Clear any other rows carrying isDefault=true for the same (user, resource). */
  function _clearOtherDefaults(record, ctx) {
    if (!record || !record.userId || !record.resource) return;
    const siblings = SavedFilterRepository.findByUserAndResource(
      record.userId,
      record.resource
    );
    for (let i = 0; i < siblings.length; i++) {
      const s = siblings[i];
      if (s.id === record.id) continue;
      if (s.isDefault) {
        SavedFilterRepository.update(s.id, { isDefault: false }, ctx);
      }
    }
  }

  /**
   * Fetch the caller-visible rows for a resource by calling the resource's
   * own `list()` service — that keeps row-level scoping (project
   * assignments, requesterId, PM'd projects, etc.) authoritative in one
   * place. Used only by `apply()` for the preview endpoint.
   */
  function _listVisibleRows(resource, ctx) {
    switch (resource) {
      case 'expense':        return ExpenseService.list({}, ctx).data;
      case 'cashAdvance':    return CashAdvanceService.list({}, ctx).data;
      case 'budgetRequest':  return BudgetRequestService.list({}, ctx).data;
      case 'project':        return ProjectService.list({}, ctx).data;
      case 'employee':       return EmployeeService.list({}, ctx).data;
      case 'client':         return ClientService.list({}, ctx).data;
      case 'issue':          return ProjectIssueService.list({}, ctx).data;
      case 'pettyCashFund':  return PettyCashService.listFunds({}, ctx).data;
      case 'pettyCashEntry': return PettyCashService.listEntries({}, ctx).data;
      default: return [];
    }
  }

  return {
    metadata: metadata,
    list: list,
    get: get,
    upsert: upsert,
    remove: remove,
    setDefault: setDefault,
    apply: apply,
  };
})();
