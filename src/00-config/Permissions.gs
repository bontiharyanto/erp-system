/**
 * Static RBAC matrix — the source of truth seeded into the Permissions sheet
 * during OnInstall. Runtime permission checks read from cache/sheet, not from
 * this file, so changes here take effect only after re-running the seed.
 *
 * Format:
 *   [roleCode]: [{ resource, action, scope }]
 *   scope ∈ 'own' | 'team' | 'all'
 *
 * Actions:
 *   read | create | update | delete | submit | approve | reject | revise |
 *   approve.pm | approve.finance | approve.director | markPaid | cancel
 *
 * Note on `expense.approve`:
 *   Phase 1e-β1 ships single-step approval — any user with `expense.approve`
 *   can approve/reject a Submitted expense. Phase 1e-β2 introduces the
 *   threshold-based chain and starts routing through `.pm/.finance/.director`
 *   specifically; `approve` will remain a "high-level bypass" for Admin/Director.
 */

const PERMISSION_MATRIX = Object.freeze({
  ADMIN: [
    { resource: '*', action: '*', scope: 'all' },
  ],

  DIRECTOR: [
    { resource: 'dashboard', action: 'read', scope: 'all' },
    { resource: 'employee', action: 'read', scope: 'all' },
    { resource: 'department', action: 'read', scope: 'all' },
    { resource: 'position', action: 'read', scope: 'all' },
    { resource: 'client', action: 'read', scope: 'all' },
    { resource: 'project', action: 'read', scope: 'all' },
    { resource: 'project', action: 'create', scope: 'all' },
    { resource: 'project', action: 'update', scope: 'all' },
    { resource: 'milestone', action: 'read', scope: 'all' },
    { resource: 'assignment', action: 'read', scope: 'all' },
    { resource: 'budget', action: 'read', scope: 'all' },
    { resource: 'budget', action: 'approve', scope: 'all' },
    { resource: 'budget', action: 'approve.finance', scope: 'all' },
    { resource: 'budget', action: 'approve.director', scope: 'all' },
    { resource: 'expense', action: 'read', scope: 'all' },
    { resource: 'expense', action: 'create', scope: 'all' },
    { resource: 'expense', action: 'update', scope: 'all' },
    { resource: 'expense', action: 'delete', scope: 'all' },
    { resource: 'expense', action: 'approve', scope: 'all' },
    { resource: 'expense', action: 'approve.finance', scope: 'all' },
    { resource: 'expense', action: 'approve.director', scope: 'all' },
    { resource: 'expense', action: 'approve.pm', scope: 'all' },
    { resource: 'expense', action: 'markPaid', scope: 'all' },
    { resource: 'cashAdvance', action: 'read', scope: 'all' },
    { resource: 'cashAdvance', action: 'create', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.pm', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.finance', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.director', scope: 'all' },
    { resource: 'issue', action: 'read', scope: 'all' },
    { resource: 'issue', action: 'create', scope: 'all' },
    { resource: 'issue', action: 'update', scope: 'all' },
    { resource: 'issue', action: 'escalate', scope: 'all' },
    { resource: 'issue', action: 'assign', scope: 'all' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'auditLog', action: 'read', scope: 'all' },
    { resource: 'report', action: 'read', scope: 'all' },
  ],

  FINANCE: [
    { resource: 'dashboard', action: 'read', scope: 'all' },
    { resource: 'employee', action: 'read', scope: 'all' },
    { resource: 'department', action: 'read', scope: 'all' },
    { resource: 'position', action: 'read', scope: 'all' },
    { resource: 'client', action: 'read', scope: 'all' },
    { resource: 'project', action: 'read', scope: 'all' },
    { resource: 'milestone', action: 'read', scope: 'all' },
    { resource: 'assignment', action: 'read', scope: 'all' },
    { resource: 'budget', action: 'read', scope: 'all' },
    { resource: 'budget', action: 'create', scope: 'all' },
    { resource: 'budget', action: 'update', scope: 'all' },
    { resource: 'budget', action: 'approve', scope: 'all' },
    { resource: 'budget', action: 'approve.finance', scope: 'all' },
    { resource: 'expense', action: 'read', scope: 'all' },
    { resource: 'expense', action: 'create', scope: 'all' },
    { resource: 'expense', action: 'update', scope: 'all' },
    { resource: 'expense', action: 'delete', scope: 'all' },
    { resource: 'expense', action: 'approve', scope: 'all' },
    { resource: 'expense', action: 'approve.finance', scope: 'all' },
    { resource: 'expense', action: 'markPaid', scope: 'all' },
    { resource: 'cashAdvance', action: 'read', scope: 'all' },
    { resource: 'cashAdvance', action: 'create', scope: 'all' },
    { resource: 'cashAdvance', action: 'update', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.finance', scope: 'all' },
    { resource: 'cashAdvance', action: 'disburse', scope: 'all' },
    { resource: 'cashAdvance', action: 'settlement.finalize', scope: 'all' },
    { resource: 'issue', action: 'read', scope: 'all' },
    { resource: 'issue', action: 'create', scope: 'all' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'all' },
  ],

  PM: [
    { resource: 'dashboard', action: 'read', scope: 'own' },
    { resource: 'employee', action: 'read', scope: 'team' },
    { resource: 'department', action: 'read', scope: 'all' },
    { resource: 'position', action: 'read', scope: 'all' },
    { resource: 'client', action: 'read', scope: 'all' },
    { resource: 'client', action: 'create', scope: 'all' },
    { resource: 'client', action: 'update', scope: 'all' },
    { resource: 'project', action: 'read', scope: 'team' },
    { resource: 'project', action: 'create', scope: 'all' },
    { resource: 'project', action: 'update', scope: 'own' },
    { resource: 'milestone', action: 'read', scope: 'team' },
    { resource: 'milestone', action: 'create', scope: 'own' },
    { resource: 'milestone', action: 'update', scope: 'own' },
    { resource: 'assignment', action: 'read', scope: 'team' },
    { resource: 'assignment', action: 'create', scope: 'own' },
    { resource: 'assignment', action: 'update', scope: 'own' },
    { resource: 'assignment', action: 'cancel', scope: 'own' },
    { resource: 'budget', action: 'read', scope: 'own' },
    { resource: 'budget', action: 'create', scope: 'own' },
    { resource: 'budget', action: 'update', scope: 'own' },
    { resource: 'expense', action: 'read', scope: 'team' },
    { resource: 'expense', action: 'create', scope: 'own' },
    { resource: 'expense', action: 'update', scope: 'own' },
    { resource: 'expense', action: 'delete', scope: 'own' },
    { resource: 'expense', action: 'approve.pm', scope: 'own' },
    { resource: 'cashAdvance', action: 'read', scope: 'team' },
    { resource: 'cashAdvance', action: 'create', scope: 'own' },
    { resource: 'cashAdvance', action: 'update', scope: 'own' },
    { resource: 'cashAdvance', action: 'delete', scope: 'own' },
    { resource: 'cashAdvance', action: 'approve.pm', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'team' },
    { resource: 'issue', action: 'create', scope: 'own' },
    { resource: 'issue', action: 'update', scope: 'own' },
    { resource: 'issue', action: 'delete', scope: 'own' },
    { resource: 'issue', action: 'assign', scope: 'own' },
    { resource: 'issue', action: 'resolve', scope: 'own' },
    { resource: 'issue', action: 'close', scope: 'own' },
    { resource: 'issue', action: 'reopen', scope: 'own' },
    { resource: 'issue', action: 'escalate', scope: 'own' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'own' },
  ],

  OM: [
    { resource: 'dashboard', action: 'read', scope: 'all' },
    { resource: 'employee', action: 'read', scope: 'all' },
    { resource: 'department', action: 'read', scope: 'all' },
    { resource: 'position', action: 'read', scope: 'all' },
    { resource: 'client', action: 'read', scope: 'all' },
    { resource: 'client', action: 'create', scope: 'all' },
    { resource: 'client', action: 'update', scope: 'all' },
    { resource: 'project', action: 'read', scope: 'all' },
    { resource: 'project', action: 'create', scope: 'all' },
    { resource: 'project', action: 'update', scope: 'all' },
    { resource: 'milestone', action: 'read', scope: 'all' },
    { resource: 'milestone', action: 'create', scope: 'all' },
    { resource: 'milestone', action: 'update', scope: 'all' },
    { resource: 'assignment', action: 'read', scope: 'all' },
    { resource: 'assignment', action: 'create', scope: 'all' },
    { resource: 'assignment', action: 'update', scope: 'all' },
    { resource: 'assignment', action: 'cancel', scope: 'all' },
    { resource: 'budget', action: 'read', scope: 'all' },
    { resource: 'expense', action: 'read', scope: 'all' },
    { resource: 'expense', action: 'create', scope: 'all' },
    { resource: 'expense', action: 'update', scope: 'all' },
    { resource: 'expense', action: 'delete', scope: 'own' },
    { resource: 'cashAdvance', action: 'read', scope: 'all' },
    { resource: 'cashAdvance', action: 'create', scope: 'all' },
    { resource: 'cashAdvance', action: 'update', scope: 'all' },
    { resource: 'cashAdvance', action: 'delete', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'all' },
    { resource: 'issue', action: 'create', scope: 'all' },
    { resource: 'issue', action: 'update', scope: 'all' },
    { resource: 'issue', action: 'delete', scope: 'own' },
    { resource: 'issue', action: 'assign', scope: 'all' },
    { resource: 'issue', action: 'resolve', scope: 'all' },
    { resource: 'issue', action: 'close', scope: 'all' },
    { resource: 'issue', action: 'reopen', scope: 'all' },
    { resource: 'issue', action: 'escalate', scope: 'all' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'all' },
  ],

  SUPERVISOR: [
    { resource: 'dashboard', action: 'read', scope: 'own' },
    { resource: 'employee', action: 'read', scope: 'team' },
    { resource: 'project', action: 'read', scope: 'team' },
    { resource: 'milestone', action: 'read', scope: 'team' },
    { resource: 'milestone', action: 'update', scope: 'team' },
    { resource: 'assignment', action: 'read', scope: 'team' },
    { resource: 'expense', action: 'create', scope: 'own' },
    { resource: 'expense', action: 'update', scope: 'own' },
    { resource: 'expense', action: 'delete', scope: 'own' },
    { resource: 'expense', action: 'read', scope: 'own' },
    { resource: 'cashAdvance', action: 'read', scope: 'own' },
    { resource: 'cashAdvance', action: 'create', scope: 'own' },
    { resource: 'cashAdvance', action: 'update', scope: 'own' },
    { resource: 'cashAdvance', action: 'delete', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'team' },
    { resource: 'issue', action: 'create', scope: 'own' },
    { resource: 'issue', action: 'update', scope: 'own' },
    { resource: 'issue', action: 'resolve', scope: 'own' },
    { resource: 'issue', action: 'close', scope: 'own' },
    { resource: 'notification', action: 'read', scope: 'own' },
  ],

  EMPLOYEE: [
    { resource: 'dashboard', action: 'read', scope: 'own' },
    { resource: 'employee', action: 'read', scope: 'own' },
    { resource: 'project', action: 'read', scope: 'own' },
    { resource: 'milestone', action: 'read', scope: 'own' },
    { resource: 'assignment', action: 'read', scope: 'own' },
    { resource: 'expense', action: 'create', scope: 'own' },
    { resource: 'expense', action: 'update', scope: 'own' },
    { resource: 'expense', action: 'delete', scope: 'own' },
    { resource: 'expense', action: 'read', scope: 'own' },
    { resource: 'cashAdvance', action: 'read', scope: 'own' },
    { resource: 'cashAdvance', action: 'create', scope: 'own' },
    { resource: 'cashAdvance', action: 'update', scope: 'own' },
    { resource: 'cashAdvance', action: 'delete', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'own' },
    { resource: 'issue', action: 'create', scope: 'own' },
    { resource: 'issue', action: 'update', scope: 'own' },
    { resource: 'issue', action: 'resolve', scope: 'own' },
    { resource: 'issue', action: 'close', scope: 'own' },
    { resource: 'notification', action: 'read', scope: 'own' },
  ],
});

/**
 * Returns a flattened list of permission tuples suitable for seeding.
 * @returns {Array<{roleCode:string,resource:string,action:string,scope:string}>}
 */
function flattenPermissionMatrix() {
  const out = [];
  Object.keys(PERMISSION_MATRIX).forEach(function (roleCode) {
    PERMISSION_MATRIX[roleCode].forEach(function (p) {
      out.push({
        roleCode: roleCode,
        resource: p.resource,
        action: p.action,
        scope: p.scope,
      });
    });
  });
  return out;
}
