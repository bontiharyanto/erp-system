/**
 * PermissionService — the runtime enforcer of the RBAC matrix seeded into
 * the Permissions sheet.
 *
 * Controllers call `require(ctx, resource, action, scope)` before any
 * business operation. Views can call `can(ctx, resource, action, scope)`
 * to compute whether to render a button.
 *
 * Scope handling for Phase 1a is coarse:
 *   - 'all'  : always allowed if a matching permission row exists
 *   - 'team' : matched at controller level with team-membership check
 *   - 'own'  : matched at controller level with ownership check
 *
 * The service resolves whether the *permission grant* exists; enforcing
 * `own`/`team` against a specific record is the caller's responsibility
 * (they know which entity is being acted upon).
 */

const PermissionService = (function () {
  // Order matters: 'all' > 'team' > 'own'. A role granted 'all' also
  // satisfies requests scoped 'team' or 'own'.
  const SCOPE_RANK = { all: 3, team: 2, own: 1 };

  function _requiredRank(scope) {
    return SCOPE_RANK[scope] || 1;
  }

  function _roleIdFor(roleCode) {
    const role = RoleRepository.findByCode(roleCode);
    return role ? role.id : null;
  }

  /**
   * Compute the effective grant a role has for a (resource, action) pair,
   * or null if the role has none. Wildcard '*' matches any resource/action.
   * @returns {'all'|'team'|'own'|null}
   */
  function _grantFor(roleId, resource, action) {
    if (!roleId) return null;
    const rows = PermissionRepository.findByRoleId(roleId);
    let best = null;
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i];
      const resourceMatch = p.resource === '*' || p.resource === resource;
      const actionMatch = p.action === '*' || p.action === action;
      if (!resourceMatch || !actionMatch) continue;
      // Wildcard implies 'all' scope by convention.
      const effectiveScope =
        p.resource === '*' || p.action === '*' ? 'all' : p.scope;
      if (!best || SCOPE_RANK[effectiveScope] > SCOPE_RANK[best]) {
        best = effectiveScope;
        if (best === 'all') break;
      }
    }
    return best;
  }

  /**
   * @param {Object} ctx     Request context from Router. Must have roleCode.
   * @param {string} resource
   * @param {string} action
   * @param {string} requiredScope  Defaults to 'own'.
   * @returns {boolean}
   */
  function can(ctx, resource, action, requiredScope) {
    if (!ctx || !ctx.roleCode) return false;
    const roleId = _roleIdFor(ctx.roleCode);
    if (!roleId) return false;
    const grant = _grantFor(roleId, resource, action);
    if (!grant) return false;
    return SCOPE_RANK[grant] >= _requiredRank(requiredScope || 'own');
  }

  /**
   * Throw PermissionError if `can` returns false.
   */
  function require_(ctx, resource, action, requiredScope) {
    if (can(ctx, resource, action, requiredScope)) return;

    // Best-effort audit of denied attempts. We do NOT throw if the audit
    // itself fails; the primary reject signal is the error thrown below.
    AuditService.log(
      {
        action: AUDIT_ACTION.PERMISSION_DENIED,
        module: AUDIT_MODULE.AUTH,
        newValue: { resource: resource, action: action, requiredScope: requiredScope || 'own' },
      },
      ctx
    );
    throw PermissionError(resource, action);
  }

  /**
   * Convenience: expand the permission list for a role, useful for the
   * `auth.me` response so the client can toggle UI affordances.
   */
  function listForRole(roleCode) {
    const roleId = _roleIdFor(roleCode);
    if (!roleId) return [];
    return PermissionRepository.findByRoleId(roleId).map(function (p) {
      return { resource: p.resource, action: p.action, scope: p.scope };
    });
  }

  return {
    can: can,
    require: require_,
    listForRole: listForRole,
  };
})();
