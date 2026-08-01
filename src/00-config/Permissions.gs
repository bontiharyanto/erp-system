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
 *   approve.pm | approve.om | approve.finance | approve.director | markPaid | cancel |
 *   handover (project) |
 *   export | history.read | employee | client | project | budget |
 *   expense | pettyCash (import.<resource>) |
 *   sync | configure (calendar.<action>) |
 *   submit | approve | reject | lock | unlock (timesheet.<action>)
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
    { resource: 'project', action: 'handover', scope: 'all' },
    { resource: 'milestone', action: 'read', scope: 'all' },
    { resource: 'assignment', action: 'read', scope: 'all' },
    { resource: 'budget', action: 'read', scope: 'all' },
    { resource: 'budget', action: 'approve', scope: 'all' },
    { resource: 'budget', action: 'approve.finance', scope: 'all' },
    { resource: 'budget', action: 'approve.director', scope: 'all' },
    { resource: 'budgetRequest', action: 'read', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve.pm', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve.om', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve.finance', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve.director', scope: 'all' },
    { resource: 'expense', action: 'read', scope: 'all' },
    { resource: 'expense', action: 'create', scope: 'all' },
    { resource: 'expense', action: 'update', scope: 'all' },
    { resource: 'expense', action: 'delete', scope: 'all' },
    { resource: 'expense', action: 'approve', scope: 'all' },
    { resource: 'expense', action: 'approve.finance', scope: 'all' },
    { resource: 'expense', action: 'approve.director', scope: 'all' },
    { resource: 'expense', action: 'approve.pm', scope: 'all' },
    { resource: 'expense', action: 'approve.om', scope: 'all' },
    { resource: 'expense', action: 'markPaid', scope: 'all' },
    { resource: 'cashAdvance', action: 'read', scope: 'all' },
    { resource: 'cashAdvance', action: 'create', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.supervisor', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.pm', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.om', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.finance', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.director', scope: 'all' },
    // Phase 3k — Field Ops settlement review.
    { resource: 'cashAdvance', action: 'approve.settlementSupervisor', scope: 'all' },
    { resource: 'cashAdvance', action: 'approve.settlementOm', scope: 'all' },
    { resource: 'cashAdvance', action: 'refund.record', scope: 'all' },
    { resource: 'issue', action: 'read', scope: 'all' },
    { resource: 'issue', action: 'create', scope: 'all' },
    { resource: 'issue', action: 'update', scope: 'all' },
    { resource: 'issue', action: 'escalate', scope: 'all' },
    { resource: 'issue', action: 'assign', scope: 'all' },
    { resource: 'pettyCash', action: 'read', scope: 'all' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'auditLog', action: 'read', scope: 'all' },
    { resource: 'report', action: 'read', scope: 'all' },
    { resource: 'report', action: 'export', scope: 'all' },
    { resource: 'savedFilter', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'create', scope: 'own' },
    { resource: 'savedFilter', action: 'update', scope: 'own' },
    { resource: 'savedFilter', action: 'delete', scope: 'own' },
    { resource: 'import', action: 'history.read', scope: 'all' },
    { resource: 'calendar', action: 'read', scope: 'all' },
    { resource: 'timesheet', action: 'read', scope: 'all' },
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
    { resource: 'budgetRequest', action: 'read', scope: 'all' },
    { resource: 'budgetRequest', action: 'create', scope: 'all' },
    { resource: 'budgetRequest', action: 'update', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve.finance', scope: 'all' },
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
    { resource: 'cashAdvance', action: 'refund.record', scope: 'all' },
    { resource: 'issue', action: 'read', scope: 'all' },
    { resource: 'issue', action: 'create', scope: 'all' },
    { resource: 'pettyCash', action: 'read', scope: 'all' },
    { resource: 'pettyCash', action: 'create', scope: 'all' },
    { resource: 'pettyCash', action: 'update', scope: 'all' },
    { resource: 'pettyCash', action: 'delete', scope: 'all' },
    { resource: 'pettyCash', action: 'approve', scope: 'all' },
    { resource: 'pettyCash', action: 'post', scope: 'all' },
    { resource: 'pettyCash', action: 'reconcile', scope: 'all' },
    { resource: 'pettyCash', action: 'fund.open', scope: 'all' },
    { resource: 'pettyCash', action: 'fund.close', scope: 'all' },
    { resource: 'pettyCash', action: 'fund.suspend', scope: 'all' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'all' },
    { resource: 'report', action: 'export', scope: 'all' },
    { resource: 'savedFilter', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'create', scope: 'own' },
    { resource: 'savedFilter', action: 'update', scope: 'own' },
    { resource: 'savedFilter', action: 'delete', scope: 'own' },
    { resource: 'import', action: 'budget', scope: 'all' },
    { resource: 'import', action: 'expense', scope: 'all' },
    { resource: 'import', action: 'pettyCash', scope: 'all' },
    { resource: 'import', action: 'history.read', scope: 'all' },
    { resource: 'calendar', action: 'read', scope: 'all' },
    { resource: 'timesheet', action: 'read', scope: 'all' },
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
    { resource: 'budgetRequest', action: 'read', scope: 'own' },
    { resource: 'budgetRequest', action: 'create', scope: 'own' },
    { resource: 'budgetRequest', action: 'update', scope: 'own' },
    { resource: 'budgetRequest', action: 'delete', scope: 'own' },
    { resource: 'budgetRequest', action: 'approve.pm', scope: 'own' },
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
    { resource: 'pettyCash', action: 'read', scope: 'team' },
    { resource: 'pettyCash', action: 'create', scope: 'own' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'own' },
    { resource: 'report', action: 'export', scope: 'own' },
    { resource: 'savedFilter', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'create', scope: 'own' },
    { resource: 'savedFilter', action: 'update', scope: 'own' },
    { resource: 'savedFilter', action: 'delete', scope: 'own' },
    { resource: 'import', action: 'project', scope: 'own' },
    { resource: 'import', action: 'history.read', scope: 'own' },
    { resource: 'calendar', action: 'read', scope: 'own' },
    { resource: 'calendar', action: 'sync', scope: 'own' },
    { resource: 'timesheet', action: 'read', scope: 'team' },
    { resource: 'timesheet', action: 'create', scope: 'own' },
    { resource: 'timesheet', action: 'update', scope: 'own' },
    { resource: 'timesheet', action: 'submit', scope: 'own' },
    { resource: 'timesheet', action: 'approve', scope: 'team' },
    { resource: 'timesheet', action: 'reject', scope: 'team' },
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
    { resource: 'project', action: 'handover', scope: 'all' },
    { resource: 'milestone', action: 'read', scope: 'all' },
    { resource: 'milestone', action: 'create', scope: 'all' },
    { resource: 'milestone', action: 'update', scope: 'all' },
    { resource: 'assignment', action: 'read', scope: 'all' },
    { resource: 'assignment', action: 'create', scope: 'all' },
    { resource: 'assignment', action: 'update', scope: 'all' },
    { resource: 'assignment', action: 'cancel', scope: 'all' },
    { resource: 'budget', action: 'read', scope: 'all' },
    { resource: 'budgetRequest', action: 'read', scope: 'all' },
    { resource: 'budgetRequest', action: 'approve.om', scope: 'own' },
    { resource: 'expense', action: 'read', scope: 'all' },
    { resource: 'expense', action: 'create', scope: 'all' },
    { resource: 'expense', action: 'update', scope: 'all' },
    { resource: 'expense', action: 'delete', scope: 'own' },
    { resource: 'expense', action: 'approve.om', scope: 'own' },
    { resource: 'cashAdvance', action: 'read', scope: 'all' },
    { resource: 'cashAdvance', action: 'create', scope: 'all' },
    { resource: 'cashAdvance', action: 'update', scope: 'all' },
    { resource: 'cashAdvance', action: 'delete', scope: 'own' },
    { resource: 'cashAdvance', action: 'approve.om', scope: 'own' },
    { resource: 'cashAdvance', action: 'approve.settlementOm', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'all' },
    { resource: 'issue', action: 'create', scope: 'all' },
    { resource: 'issue', action: 'update', scope: 'all' },
    { resource: 'issue', action: 'delete', scope: 'own' },
    { resource: 'issue', action: 'assign', scope: 'all' },
    { resource: 'issue', action: 'resolve', scope: 'all' },
    { resource: 'issue', action: 'close', scope: 'all' },
    { resource: 'issue', action: 'reopen', scope: 'all' },
    { resource: 'issue', action: 'escalate', scope: 'all' },
    { resource: 'pettyCash', action: 'read', scope: 'all' },
    { resource: 'pettyCash', action: 'create', scope: 'all' },
    { resource: 'pettyCash', action: 'update', scope: 'all' },
    { resource: 'pettyCash', action: 'reconcile', scope: 'all' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'all' },
    { resource: 'report', action: 'export', scope: 'all' },
    { resource: 'savedFilter', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'create', scope: 'own' },
    { resource: 'savedFilter', action: 'update', scope: 'own' },
    { resource: 'savedFilter', action: 'delete', scope: 'own' },
    { resource: 'import', action: 'employee', scope: 'all' },
    { resource: 'import', action: 'client', scope: 'all' },
    { resource: 'import', action: 'project', scope: 'all' },
    { resource: 'import', action: 'pettyCash', scope: 'all' },
    { resource: 'import', action: 'history.read', scope: 'all' },
    { resource: 'calendar', action: 'read', scope: 'all' },
    { resource: 'calendar', action: 'sync', scope: 'all' },
    { resource: 'timesheet', action: 'read', scope: 'all' },
    { resource: 'timesheet', action: 'create', scope: 'own' },
    { resource: 'timesheet', action: 'update', scope: 'own' },
    { resource: 'timesheet', action: 'submit', scope: 'own' },
    { resource: 'timesheet', action: 'approve', scope: 'all' },
    { resource: 'timesheet', action: 'reject', scope: 'all' },
    { resource: 'timesheet', action: 'lock', scope: 'all' },
    { resource: 'timesheet', action: 'unlock', scope: 'all' },
  ],

  SUPERVISOR: [
    { resource: 'dashboard', action: 'read', scope: 'own' },
    { resource: 'employee', action: 'read', scope: 'team' },
    // Phase 3j — Supervisor sees their own dept + depts of the team
    // members assigned to projects they supervise. Enforced in
    // DepartmentService.list via role + scope check.
    { resource: 'department', action: 'read', scope: 'team' },
    { resource: 'project', action: 'read', scope: 'team' },
    { resource: 'milestone', action: 'read', scope: 'team' },
    { resource: 'milestone', action: 'update', scope: 'team' },
    { resource: 'assignment', action: 'read', scope: 'team' },
    { resource: 'expense', action: 'create', scope: 'own' },
    { resource: 'expense', action: 'update', scope: 'own' },
    { resource: 'expense', action: 'delete', scope: 'own' },
    { resource: 'expense', action: 'read', scope: 'own' },
    { resource: 'cashAdvance', action: 'read', scope: 'team' },
    { resource: 'cashAdvance', action: 'create', scope: 'own' },
    { resource: 'cashAdvance', action: 'update', scope: 'own' },
    { resource: 'cashAdvance', action: 'delete', scope: 'own' },
    { resource: 'cashAdvance', action: 'approve.supervisor', scope: 'own' },
    { resource: 'cashAdvance', action: 'approve.settlementSupervisor', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'team' },
    { resource: 'issue', action: 'create', scope: 'own' },
    { resource: 'issue', action: 'update', scope: 'own' },
    { resource: 'issue', action: 'resolve', scope: 'own' },
    { resource: 'issue', action: 'close', scope: 'own' },
    { resource: 'pettyCash', action: 'read', scope: 'own' },
    { resource: 'pettyCash', action: 'create', scope: 'own' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'report', action: 'read', scope: 'own' },
    { resource: 'report', action: 'export', scope: 'own' },
    { resource: 'savedFilter', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'create', scope: 'own' },
    { resource: 'savedFilter', action: 'update', scope: 'own' },
    { resource: 'savedFilter', action: 'delete', scope: 'own' },
    { resource: 'import', action: 'history.read', scope: 'own' },
    { resource: 'calendar', action: 'read', scope: 'team' },
    { resource: 'timesheet', action: 'read', scope: 'team' },
    { resource: 'timesheet', action: 'create', scope: 'own' },
    { resource: 'timesheet', action: 'update', scope: 'own' },
    { resource: 'timesheet', action: 'submit', scope: 'own' },
  ],

  // EMPLOYEE — narrowest role. Represents an assigned resource on a
  // project, NOT a self-service submitter. Their surface is limited to:
  //
  //   1. Own profile + own assignments + own project(s) + milestones
  //      on those projects (all read-only)
  //   2. Issues they report/participate in
  //   3. Their own timesheet (submit weekly)
  //   4. Bell notifications + Preferences
  //
  // Deliberately DENIED (by absence of any grant):
  //   - expense / cashAdvance / pettyCash — submissions go through
  //     Supervisor or PM on the employee's behalf. Reimbursement policy
  //     is centralised, not per-user.
  //   - report / import.history.read — Employee has no report / import
  //     surface in the UI; carrying the grant confused the sidebar
  //     visibility contract and gave nothing back.
  //   - calendar — read via project detail; no separate Calendar module
  //     for Employee.
  //
  // Change any of these? Edit the matrix, `clasp push`, then run
  // `seedPermissions()` from the Apps Script editor. Existing signed-in
  // users must sign out + sign back in to pick up the new permission
  // list (it's cached in their session at login time).
  EMPLOYEE: [
    { resource: 'dashboard', action: 'read', scope: 'own' },
    { resource: 'employee', action: 'read', scope: 'own' },
    // Phase 3j — Employee sees only their OWN department for the
    // "Unit Pengaju" picker on the Field Ops CA form. The service
    // filters the department.list return set by scope, so `read:own`
    // effectively hides all other units from the employee.
    { resource: 'department', action: 'read', scope: 'own' },
    { resource: 'project', action: 'read', scope: 'own' },
    { resource: 'milestone', action: 'read', scope: 'own' },
    { resource: 'assignment', action: 'read', scope: 'own' },
    { resource: 'issue', action: 'read', scope: 'own' },
    { resource: 'issue', action: 'create', scope: 'own' },
    { resource: 'issue', action: 'update', scope: 'own' },
    { resource: 'issue', action: 'resolve', scope: 'own' },
    { resource: 'issue', action: 'close', scope: 'own' },
    { resource: 'notification', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'read', scope: 'own' },
    { resource: 'savedFilter', action: 'create', scope: 'own' },
    { resource: 'savedFilter', action: 'update', scope: 'own' },
    { resource: 'savedFilter', action: 'delete', scope: 'own' },
    { resource: 'timesheet', action: 'read', scope: 'own' },
    { resource: 'timesheet', action: 'create', scope: 'own' },
    { resource: 'timesheet', action: 'update', scope: 'own' },
    { resource: 'timesheet', action: 'submit', scope: 'own' },
    // Phase 3j — Field Ops Cash Advance. Field engineers / juniors
    // submit their own visit request; scoped to their own requests
    // only (they see their submissions in a filtered list, not
    // everyone else's). Approval routes through Supervisor upward.
    { resource: 'cashAdvance', action: 'read', scope: 'own' },
    { resource: 'cashAdvance', action: 'create', scope: 'own' },
    { resource: 'cashAdvance', action: 'update', scope: 'own' },
  ],

  // Phase 3c-α — Client Portal role.
  //
  // A CLIENT user represents an external tenant (linked 1:1 to a row in
  // the Clients master table). Their entire capability surface is the
  // `portal.*` resource namespace — they intentionally do NOT hold any
  // permission on staff-facing resources (project / expense / etc.), so
  // even if a stale session leaks past a controller-level guard, the
  // service-layer PermissionService.require checks will still deny.
  //
  // Scope is always 'own', where "own" is resolved server-side against
  // `session.clientId`. Nothing here grants access to other tenants'
  // data — cross-client access is impossible by construction.
  CLIENT: [
    { resource: 'portal', action: 'read', scope: 'own' },
    { resource: 'portal.project', action: 'read', scope: 'own' },
    { resource: 'portal.milestone', action: 'read', scope: 'own' },
    { resource: 'portal.files', action: 'read', scope: 'own' },
    { resource: 'portal.profile', action: 'read', scope: 'own' },
    { resource: 'portal.profile', action: 'update', scope: 'own' },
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
