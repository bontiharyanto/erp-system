/**
 * ScopeService — row-level RBAC filtering.
 *
 * PermissionService answers "does the caller have a grant?". This service
 * answers "given that grant, which specific rows can the caller see?".
 *
 * Every service `list()` method should call this before returning rows
 * so a caller who bypasses the UI (curl, DevTools payload edit) cannot
 * over-fetch beyond their effective scope. The frontend can still send
 * additional filter payloads (projectId, mine=true, etc.) — those AND
 * with this scope filter.
 *
 * Design decisions:
 *
 *   1. **Single dispatch point.** All resources share `scopeRows(rows,
 *      ctx, resource)`. The per-resource ownership / team-membership
 *      rules live in one file (this one) so a security reviewer only
 *      has to audit here — not 12 service files.
 *
 *   2. **Widest-grant wins.** We use `PermissionService`-style scope
 *      ranking: `all > team > own`. If the caller has multiple grants
 *      on the same resource (e.g. `expense:read:team` + `expense:read:own`
 *      from role overlap), the widest applies.
 *
 *   3. **Scope=all → no filtering.** ADMIN / DIRECTOR / FINANCE / OM
 *      pass through unchanged. This is the hot path — avoid touching
 *      repos when not needed.
 *
 *   4. **Team = "projects I can act on".** For every project-linked
 *      resource, "team" is computed against `_visibleProjectIds()`:
 *        - user is the project's `managerId`, OR
 *        - user has an active/completed assignment on the project.
 *      That covers PM (managers) and SUPERVISOR / EMPLOYEE (assignees).
 *
 *   5. **Own = "row I own personally"** — resource-specific:
 *        - expense/cashAdvance/budgetRequest: `requesterId === userId`
 *        - issue: `reportedBy === userId` OR `assignedTo === userId`
 *        - pettyCash fund: `custodianUserId === userId`
 *        - timesheet: `employeeId === myEmployeeId`
 *        - project/milestone/assignment/employee: overlap with own scope
 *          uses the same team-membership check (there is no separate
 *          "own project" concept — you either manage it or are on it).
 *
 *   6. **Cache within a single request.** `_visibleProjectIds()` and
 *      `_myEmployeeId()` are memoised on `ctx` so we don't re-read the
 *      Assignments sheet for every one of 200 rows.
 *
 *   7. **CLIENT role is out of scope.** CLIENT uses `portal.*` resources
 *      which are already auto-scoped per-user in PortalService. This
 *      helper is a no-op for CLIENT (they won't call staff-facing
 *      endpoints anyway; PermissionService.require blocks first).
 */

const ScopeService = (function () {

  // -----------------------------------------------------------------
  // Public
  // -----------------------------------------------------------------

  /**
   * Filter `rows` to those the caller can see given their effective
   * scope for (resource, action='read'). Idempotent — safe to call
   * multiple times.
   *
   * @param {Array<Object>} rows       Row set from a repository.
   * @param {Object}        ctx        Request context with userId + roleCode.
   * @param {string}        resource   Resource key (project, expense, …).
   * @returns {Array<Object>}          Filtered rows.
   */
  function scopeRows(rows, ctx, resource) {
    if (!Array.isArray(rows) || rows.length === 0) return rows || [];
    if (!ctx || !ctx.roleCode) return [];

    const scope = _effectiveScope(ctx, resource, 'read');
    if (!scope) return [];           // no grant → no rows
    if (scope === 'all') return rows;

    const filter = SCOPE_FILTERS[resource];
    if (!filter) {
      // No per-resource rule registered. Safe default: return empty
      // for team/own to avoid accidentally leaking. Log so we notice.
      try {
        Log.warn('scope.no_filter', { resource: resource, scope: scope });
      } catch (_e) { /* Log may be undefined at bootstrap */ }
      return [];
    }
    const memo = _memo(ctx);
    return rows.filter(function (row) {
      return filter(row, ctx, scope, memo);
    });
  }

  /**
   * Guard for `get(id)` / `update(id)` style handlers. Throws
   * `PermissionError` if the caller's effective scope for this
   * resource does NOT include `row`.
   *
   * Use inside service `get()` / mutation methods after loading the
   * record from the repository:
   *
   *   const rec = ProjectRepository.findById(id);
   *   if (!rec) throw NotFoundError('Project', id);
   *   ScopeService.requireRowVisible(rec, ctx, 'project');
   */
  function requireRowVisible(row, ctx, resource) {
    if (!row) return;   // let NotFoundError from the caller take over
    const filtered = scopeRows([row], ctx, resource);
    if (filtered.length === 0) {
      throw PermissionError(resource, 'read');
    }
  }

  // -----------------------------------------------------------------
  // Scope-level helpers
  // -----------------------------------------------------------------

  const SCOPE_RANK = { all: 3, team: 2, own: 1 };

  function _effectiveScope(ctx, resource, action) {
    const role = RoleRepository.findByCode(ctx.roleCode);
    if (!role) return null;
    const rows = PermissionRepository.findByRoleId(role.id);
    let best = null;
    let bestRank = 0;
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i];
      const resOk = p.resource === '*' || p.resource === resource;
      const actOk = p.action === '*' || p.action === action;
      if (!resOk || !actOk) continue;
      const eff = (p.resource === '*' || p.action === '*') ? 'all' : p.scope;
      const rank = SCOPE_RANK[eff] || 0;
      if (rank > bestRank) {
        best = eff;
        bestRank = rank;
        if (bestRank === 3) break;
      }
    }
    return best;
  }

  // -----------------------------------------------------------------
  // Per-request memo (avoid re-reading sheets across N row-checks)
  // -----------------------------------------------------------------

  function _memo(ctx) {
    // Attach memo to ctx if not present. ctx lives for one request.
    if (!ctx.__scopeMemo) ctx.__scopeMemo = {};
    return ctx.__scopeMemo;
  }

  function _visibleProjectIds(ctx, memo) {
    if (memo.projectIds) return memo.projectIds;
    const empId = _myEmployeeId(ctx, memo);
    const uid = ctx.userId;
    const projects = ProjectRepository.findAll();
    const assignments = AssignmentRepository.findAll();
    const idSet = {};
    projects.forEach(function (p) {
      if (p.isDeleted) return;
      if (p.managerId && p.managerId === uid) idSet[p.id] = true;
    });
    if (empId) {
      assignments.forEach(function (a) {
        if (a.isDeleted) return;
        if (a.employeeId === empId) idSet[a.projectId] = true;
      });
    }
    memo.projectIds = idSet;
    return idSet;
  }

  function _myEmployeeId(ctx, memo) {
    if ('employeeId' in memo) return memo.employeeId;
    const user = UserRepository.findById(ctx.userId);
    memo.employeeId = (user && user.employeeId) || null;
    return memo.employeeId;
  }

  function _myVisibleEmployeeIds(ctx, memo) {
    // Employees that appear on projects the caller can see. Used to
    // scope Employees list + Timesheets list for PM / SUPERVISOR.
    if (memo.employeeIds) return memo.employeeIds;
    const projectIds = _visibleProjectIds(ctx, memo);
    const set = {};
    const myEmpId = _myEmployeeId(ctx, memo);
    if (myEmpId) set[myEmpId] = true;   // include self
    AssignmentRepository.findAll().forEach(function (a) {
      if (a.isDeleted) return;
      if (projectIds[a.projectId]) set[a.employeeId] = true;
    });
    memo.employeeIds = set;
    return set;
  }

  // -----------------------------------------------------------------
  // Per-resource filter table
  //
  // Each entry: (row, ctx, scope, memo) => boolean.
  // For scope='team' and scope='own', return whether `row` is visible.
  // scope='all' is short-circuited in scopeRows() above.
  // -----------------------------------------------------------------

  const SCOPE_FILTERS = {

    // A project is visible if:
    //   team: caller manages it OR is assigned to it
    //   own:  same as team here — there's no narrower notion for project
    project: function (row, ctx, _scope, memo) {
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.id];
    },

    // A milestone is visible if its parent project is visible.
    milestone: function (row, ctx, _scope, memo) {
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // Assignment scoping:
    //   team: any assignment on a visible project (see team members)
    //   own:  only your own assignment rows
    assignment: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        const myEmp = _myEmployeeId(ctx, memo);
        return !!(myEmp && row.employeeId === myEmp);
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // Employee scoping:
    //   team: employees on any of the caller's visible projects (plus self)
    //   own:  only the employee record linked to the caller's user
    employee: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        const myEmp = _myEmployeeId(ctx, memo);
        return !!(myEmp && row.id === myEmp);
      }
      const ids = _myVisibleEmployeeIds(ctx, memo);
      return !!ids[row.id];
    },

    // Budget scoping: by parent project.
    //   team: budgets on caller's visible projects
    //   own:  budgets on caller's visible projects (same — you can't own
    //         a budget without being on its project)
    budget: function (row, ctx, _scope, memo) {
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // BudgetRequest — has both requesterId and projectId.
    //   team: any request on a visible project
    //   own:  requester === caller
    budgetRequest: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        return row.requesterId === ctx.userId;
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // Expense — has requesterId + projectId. PM sees team=own project
    // team's expenses; SUPERVISOR/EMPLOYEE see only their own.
    expense: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        return row.requesterId === ctx.userId;
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // CashAdvance — same shape as Expense.
    cashAdvance: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        return row.requesterId === ctx.userId;
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // Issue — reportedBy or assignedTo identify ownership; team is
    // project membership.
    issue: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        return row.reportedBy === ctx.userId ||
               row.assignedTo === ctx.userId;
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },

    // PettyCash fund — custodian owns, projectId (if set) determines
    // team visibility. Funds without projectId are department-level;
    // treat as invisible for team/own callers (Finance/Admin see all
    // via the 'all' short-circuit).
    pettyCashFund: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        return row.custodianUserId === ctx.userId;
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!(row.projectId && ids[row.projectId]);
    },

    // pettyCash routes hit BOTH the fund + entry list; the service
    // decides which. We register the same resource key so callers
    // just pass 'pettyCash' and the service passes the right rows.
    pettyCash: function (row, ctx, scope, memo) {
      // Duck-type: fund rows have custodianUserId; entry rows have fundId.
      if ('custodianUserId' in row) {
        return SCOPE_FILTERS.pettyCashFund(row, ctx, scope, memo);
      }
      // Entry: visible if its fund is visible.
      if (!memo.__fundVisibility) {
        const visibleFunds = {};
        const funds = PettyCashFundRepository.findAll();
        funds.forEach(function (f) {
          if (SCOPE_FILTERS.pettyCashFund(f, ctx, scope, memo)) {
            visibleFunds[f.id] = true;
          }
        });
        memo.__fundVisibility = visibleFunds;
      }
      return !!memo.__fundVisibility[row.fundId];
    },

    // Timesheet — keyed by employeeId (not userId).
    //   team: employeeId belongs to a visible-employee (team roll-up)
    //   own:  employeeId === my linked employee
    timesheet: function (row, ctx, scope, memo) {
      const myEmp = _myEmployeeId(ctx, memo);
      if (scope === 'own') {
        return !!(myEmp && row.employeeId === myEmp);
      }
      const empIds = _myVisibleEmployeeIds(ctx, memo);
      return !!empIds[row.employeeId];
    },

    // TimesheetEntry — carries projectId + employeeId, easier to
    // scope via project than timesheet-parent lookup.
    timesheetEntry: function (row, ctx, scope, memo) {
      if (scope === 'own') {
        const myEmp = _myEmployeeId(ctx, memo);
        return !!(myEmp && row.employeeId === myEmp);
      }
      const ids = _visibleProjectIds(ctx, memo);
      return !!ids[row.projectId];
    },
  };

  return {
    scopeRows: scopeRows,
    requireRowVisible: requireRowVisible,
  };
})();
