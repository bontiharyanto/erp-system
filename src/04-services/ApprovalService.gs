/**
 * ApprovalService — the shared multi-step approval engine for Phase 1e-β2.
 *
 * Consumers (ExpenseService, BudgetService) build a chain at submit time
 * and delegate approve/reject to `advanceOnApprove` / `advanceOnReject`.
 * The engine returns the new chain + a resolved status the caller writes
 * back to the entity's `status` column.
 *
 * Chain shape (serialized as JSON in the entity's `approvalChain` column):
 *   {
 *     version: 1,
 *     kind: 'expense' | 'budget',
 *     createdAt: iso,
 *     steps: [
 *       {
 *         index: 0,
 *         role: 'PM' | 'FINANCE' | 'DIRECTOR',
 *         permResource: 'expense' | 'budget',
 *         permAction: 'approve.pm' | 'approve.finance' | 'approve.director',
 *         projectId: string | null,   // for PM step: whose project
 *         status: 'pending' | 'approved' | 'rejected' | 'skipped',
 *         actorId: Users.id | null,
 *         actorLabel: string | null,  // e.g. 'system' for auto-skip
 *         actedAt: iso | null,
 *         note: string | null,        // approve note or reject reason
 *       }
 *     ],
 *     currentIndex: number,
 *     terminal: boolean,
 *     terminalReason: 'approved' | 'rejected' | null,
 *   }
 *
 * Design notes:
 *   - Chain construction rules live here so ExpenseService/BudgetService
 *     don't drift.
 *   - Self-approval auto-skip: at submit time (and on every advance) we
 *     walk the chain from currentIndex forward, marking any step whose
 *     approver == the original requester as `skipped` with a "self-approved"
 *     audit note. This matches the accounting practice where the same
 *     person can't approve their own expense at their own role.
 *   - Finance and Director never auto-skip on requester match (segregation
 *     of duties). Only the PM step self-skips.
 *   - PM lookup: the PM for an expense is the `ProjectManager` on the
 *     project's ProjectAssignments (any active assignment). If no PM is
 *     assigned yet, the PM step still runs but any user with
 *     `expense.approve.pm` scope 'all' (Director/Admin) can clear it.
 */

const ApprovalService = (function () {
  const VERSION = 1;

  // -----------------------------------------------------------------
  // Chain builders
  // -----------------------------------------------------------------

  function buildExpenseChain(expense, requesterUserId) {
    const amount = Number(expense.amount) || 0;
    const steps = [];
    let idx = 0;

    if (amount >= (Config.APPROVAL.EXPENSE_PM_THRESHOLD || 0)) {
      steps.push(_pmOrOmStep(idx++, 'expense', expense.projectId || null));
    }
    // Finance is always in the chain.
    steps.push(_makeStep(idx++, 'FINANCE', 'expense', 'approve.finance', null));
    if (amount >= (Config.APPROVAL.EXPENSE_DIRECTOR_THRESHOLD || 0)) {
      steps.push(_makeStep(idx++, 'DIRECTOR', 'expense', 'approve.director', null));
    }

    const chain = {
      version: VERSION,
      kind: 'expense',
      createdAt: DateUtil.nowIso(),
      steps: steps,
      currentIndex: 0,
      terminal: false,
      terminalReason: null,
    };
    return _autoSkipSelfApprovals(chain, requesterUserId);
  }

  function buildBudgetChain(budget, requesterUserId) {
    const total = Number(budget.totalPlanned) || 0;
    const steps = [];
    let idx = 0;
    steps.push(_makeStep(idx++, 'FINANCE', 'budget', 'approve.finance', null));
    if (total >= (Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD || 0)) {
      steps.push(_makeStep(idx++, 'DIRECTOR', 'budget', 'approve.director', null));
    }
    const chain = {
      version: VERSION,
      kind: 'budget',
      createdAt: DateUtil.nowIso(),
      steps: steps,
      currentIndex: 0,
      terminal: false,
      terminalReason: null,
    };
    return _autoSkipSelfApprovals(chain, requesterUserId);
  }

  /**
   * Budget-request chain (Phase 2e). Mirrors the Expense ladder because a
   * budget-line increase effectively pre-approves that much future spend.
   * Finance is always in the chain; PM sits in for anything over
   * BUDGET_REQUEST_PM_THRESHOLD; Director joins over
   * BUDGET_REQUEST_DIRECTOR_THRESHOLD.
   *
   * For Transfer, the amount is what's moving in/out of each line — same
   * ladder applies because a Transfer to a headline-critical MA can still
   * shift meaningful spend authority.
   */
  function buildBudgetRequestChain(request, requesterUserId) {
    const amount = Number(request.amount) || 0;
    const steps = [];
    let idx = 0;

    if (amount >= (Config.APPROVAL.BUDGET_REQUEST_PM_THRESHOLD || 0)) {
      steps.push(_pmOrOmStep(idx++, 'budgetRequest', request.projectId || null));
    }
    steps.push(_makeStep(idx++, 'FINANCE', 'budgetRequest', 'approve.finance', null));
    if (amount >= (Config.APPROVAL.BUDGET_REQUEST_DIRECTOR_THRESHOLD || 0)) {
      steps.push(_makeStep(idx++, 'DIRECTOR', 'budgetRequest', 'approve.director', null));
    }

    const chain = {
      version: VERSION,
      kind: 'budgetRequest',
      createdAt: DateUtil.nowIso(),
      steps: steps,
      currentIndex: 0,
      terminal: false,
      terminalReason: null,
    };
    return _autoSkipSelfApprovals(chain, requesterUserId);
  }

  /**
   * Cash advance chain (Phase 2b). Same shape as Expense — Finance is always
   * in the chain; PM and Director are added based on amount. Thresholds are
   * intentionally lower than Expense (advances are money paid out BEFORE a
   * receipt is on hand).
   */
  function buildCashAdvanceChain(advance, requesterUserId) {
    // Phase 3j — Field Ops has its own ladder (Supervisor at rung 0).
    if (advance && advance.type === CASH_ADVANCE_TYPE.FIELD_OPS) {
      return buildFieldOpsCashAdvanceChain(advance, requesterUserId);
    }
    const amount = Number(advance.amount) || 0;
    const steps = [];
    let idx = 0;

    if (amount >= (Config.APPROVAL.CASH_ADVANCE_PM_THRESHOLD || 0)) {
      steps.push(_pmOrOmStep(idx++, 'cashAdvance', advance.projectId || null));
    }
    steps.push(_makeStep(idx++, 'FINANCE', 'cashAdvance', 'approve.finance', null));
    if (amount >= (Config.APPROVAL.CASH_ADVANCE_DIRECTOR_THRESHOLD || 0)) {
      steps.push(_makeStep(idx++, 'DIRECTOR', 'cashAdvance', 'approve.director', null));
    }

    const chain = {
      version: VERSION,
      kind: 'cashAdvance',
      createdAt: DateUtil.nowIso(),
      steps: steps,
      currentIndex: 0,
      terminal: false,
      terminalReason: null,
    };
    return _autoSkipSelfApprovals(chain, requesterUserId);
  }

  /**
   * Phase 3j — Field Ops cash advance chain.
   *
   *   Supervisor (always)
   *     → PM      (amount ≥ FIELD_OPS_PM_THRESHOLD)
   *     → OM      (amount ≥ FIELD_OPS_OM_THRESHOLD)
   *     → Finance (always)
   *     → HoO     (amount ≥ FIELD_OPS_DIRECTOR_THRESHOLD)
   *
   * The Supervisor step is project-aware when the request is linked to
   * a project (`projectId` set) — any active SiteSupervisor assignment
   * on that project can approve. Without a project (pure ticket-based
   * field visit), it falls back to the requester's Department manager,
   * or any user with system role code 'SUPERVISOR'.
   *
   * PM step reuses the co-PM disambiguation from Phase 3i — auto-
   * substitutes to OM when the project has ≥ 2 active PMs.
   */
  function buildFieldOpsCashAdvanceChain(advance, requesterUserId) {
    const amount = Number(advance.amount) || 0;
    const projectId = advance.projectId || null;
    // Resolve requester's employeeId — enables the SUPERVISOR step to
    // walk the Department.managerId hierarchy when the request has no
    // project (pure ticket-based visit).
    let requesterEmployeeId = advance.requesterEmployeeId || null;
    if (!requesterEmployeeId && advance.requesterId) {
      try {
        const u = UserRepository.findById(advance.requesterId);
        if (u && u.employeeId) requesterEmployeeId = u.employeeId;
      } catch (_e) { /* noop */ }
    }
    const steps = [];
    let idx = 0;

    steps.push(_supervisorStep(idx++, 'cashAdvance', projectId, requesterEmployeeId));

    if (amount >= (Config.APPROVAL.FIELD_OPS_PM_THRESHOLD || 0)) {
      steps.push(_pmOrOmStep(idx++, 'cashAdvance', projectId));
    }
    if (amount >= (Config.APPROVAL.FIELD_OPS_OM_THRESHOLD || 0)) {
      steps.push(_makeStep(idx++, 'OM', 'cashAdvance', 'approve.om', projectId));
    }
    steps.push(_makeStep(idx++, 'FINANCE', 'cashAdvance', 'approve.finance', null));
    if (amount >= (Config.APPROVAL.FIELD_OPS_DIRECTOR_THRESHOLD || 0)) {
      steps.push(_makeStep(idx++, 'DIRECTOR', 'cashAdvance', 'approve.director', null));
    }

    const chain = {
      version: VERSION,
      kind: 'cashAdvance',
      subKind: 'fieldOps',
      createdAt: DateUtil.nowIso(),
      steps: steps,
      currentIndex: 0,
      terminal: false,
      terminalReason: null,
    };
    return _autoSkipSelfApprovals(chain, requesterUserId);
  }

  /**
   * Phase 3k — Field Ops settlement chain (Supervisor → OM).
   *
   * Fires when an engineer clicks "Submit Settlement" on a Disbursed
   * FieldOps CA. The two reviewers look at the evidence packet (nota +
   * photos + actualAmount vs original RAB) before the Finance step.
   *
   * Uses `approve.settlementSupervisor` / `approve.settlementOm`
   * permission suffixes so an OM approving an expense chain and an OM
   * approving a settlement remain independently grantable.
   */
  function buildFieldOpsSettlementChain(advance, requesterUserId) {
    const projectId = advance.projectId || null;
    let requesterEmployeeId = advance.requesterEmployeeId || null;
    if (!requesterEmployeeId && advance.requesterId) {
      try {
        const u = UserRepository.findById(advance.requesterId);
        if (u && u.employeeId) requesterEmployeeId = u.employeeId;
      } catch (_e) { /* noop */ }
    }
    const steps = [];
    let idx = 0;
    const sup = _makeStep(idx++, 'SUPERVISOR', 'cashAdvance', 'approve.settlementSupervisor', projectId);
    sup.requesterEmployeeId = requesterEmployeeId || null;
    steps.push(sup);
    steps.push(_makeStep(idx++, 'OM', 'cashAdvance', 'approve.settlementOm', projectId));

    const chain = {
      version: VERSION,
      kind: 'cashAdvanceSettlement',
      subKind: 'fieldOps',
      createdAt: DateUtil.nowIso(),
      steps: steps,
      currentIndex: 0,
      terminal: false,
      terminalReason: null,
    };
    return _autoSkipSelfApprovals(chain, requesterUserId);
  }

  /**
   * Given a settlement chain, return the CA status that should be
   * persisted. Terminal chain → PENDING_SETTLEMENT (Finance takes over).
   */
  function fieldOpsSettlementStatusFor(chain) {
    if (!chain || chain.terminal) return CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
    const step = chain.steps[chain.currentIndex];
    if (!step) return CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
    if (step.role === 'SUPERVISOR') return CASH_ADVANCE_STATUS.PENDING_SETTLEMENT_SUPERVISOR;
    if (step.role === 'OM')         return CASH_ADVANCE_STATUS.PENDING_SETTLEMENT_OM;
    return CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
  }

  function _supervisorStep(index, resource, projectId, requesterEmployeeId) {
    const step = _makeStep(index, 'SUPERVISOR', resource, 'approve.supervisor', projectId);
    // Carry requesterEmployeeId as a hint on the step so approver
    // resolution can walk the employee → department hierarchy when
    // the request has no project.
    step.requesterEmployeeId = requesterEmployeeId || null;
    return step;
  }

  function _makeStep(index, role, resource, actionSuffix, projectId) {
    return {
      index: index,
      role: role,
      permResource: resource,
      permAction: actionSuffix,
      projectId: projectId || null,
      status: 'pending',
      actorId: null,
      actorLabel: null,
      actedAt: null,
      note: null,
    };
  }

  /**
   * Phase 3i — Co-PM disambiguation.
   *
   * When building the PM step of an approval chain, check how many
   * active `ProjectManager` assignments the project has:
   *
   *   1 or 0 active PM  → normal 'PM' step (any of them can approve;
   *                        or blocks if none, which is a data hygiene
   *                        issue admins should catch immediately).
   *   ≥ 2 active PMs    → substitute an 'OM' step. Any active OM on the
   *                        project can approve; fallback to system OM
   *                        users if the project has no OM assigned.
   *
   * This resolves the "which co-PM approves?" ambiguity by moving the
   * decision one rung up the ladder. Also fires automatically during
   * the brief overlap window of a PM handover — a submission caught
   * mid-transition is safely routed to OM.
   */
  function _pmOrOmStep(index, resource, projectId) {
    if (projectId && _countActivePMs(projectId) >= 2) {
      return _makeStep(index, 'OM', resource, 'approve.om', projectId);
    }
    return _makeStep(index, 'PM', resource, 'approve.pm', projectId);
  }

  function _countActivePMs(projectId) {
    if (!projectId) return 0;
    const rows = AssignmentRepository.findByProject(projectId);
    let n = 0;
    for (let i = 0; i < rows.length; i++) {
      const a = rows[i];
      if (a.isDeleted) continue;
      if (a.assignmentStatus !== ASSIGNMENT_STATUS.ACTIVE) continue;
      if (a.role !== ASSIGNMENT_ROLE.PROJECT_MANAGER) continue;
      n++;
      if (n >= 2) return n; // short-circuit — caller only needs the >= 2 fact
    }
    return n;
  }

  /**
   * Phase 3j — SUPERVISOR step approver resolution.
   *
   *   1. If step has a projectId and the user has an active
   *      SiteSupervisor assignment on that project → allow.
   *   2. Else if the step carries requesterEmployeeId and the user is
   *      the managerId of the requester's Department → allow.
   *   3. Else if the user has system role code 'SUPERVISOR' → allow
   *      (fallback for orgs that don't populate Department.managerId).
   */
  function _userIsSupervisorFor(userId, step) {
    if (!userId || !step) return false;
    const user = UserRepository.findById(userId);
    if (!user) return false;

    // Project-scoped path.
    if (step.projectId && user.employeeId) {
      const active = AssignmentRepository.findByProject(step.projectId).filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.SITE_SUPERVISOR
          && a.employeeId === user.employeeId
          && !a.isDeleted;
      });
      if (active.length > 0) return true;
    }

    // Employee-hierarchy path — Department.managerId of the requester.
    if (step.requesterEmployeeId && user.employeeId) {
      try {
        const requester = EmployeeRepository.findById(step.requesterEmployeeId);
        if (requester && requester.departmentId) {
          const dept = DepartmentRepository.findById(requester.departmentId);
          if (dept && dept.managerId === user.employeeId) return true;
        }
      } catch (_e) { /* fallthrough */ }
    }

    // Org-wide fallback — any active SUPERVISOR user (role code
    // SITE_SUPERVISOR maps to the string 'SUPERVISOR' on the Roles
    // sheet, see ROLE_CODES.SITE_SUPERVISOR).
    const role = user.roleId ? RoleRepository.findById(user.roleId) : null;
    return !!(role && role.code === ROLE_CODES.SITE_SUPERVISOR);
  }

  /**
   * Check whether `userId` can act on an OM approval step for
   * `projectId`. Two paths:
   *   1. User has an active OM assignment on this project (dedicated
   *      project OM), OR
   *   2. User has system role code 'OM' (any OM in the org can pick
   *      up an unassigned co-PM approval — matches user's decision
   *      "fallback to system OM users").
   */
  function _userIsOmOfProject(userId, projectId) {
    if (!userId || !projectId) return false;
    const user = UserRepository.findById(userId);
    if (!user) return false;
    if (user.employeeId) {
      const active = AssignmentRepository.findByProject(projectId).filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.OPERATION_MANAGER
          && a.employeeId === user.employeeId
          && !a.isDeleted;
      });
      if (active.length > 0) return true;
    }
    const role = user.roleId ? RoleRepository.findById(user.roleId) : null;
    return role && role.code === 'OM';
  }

  // -----------------------------------------------------------------
  // Introspection
  // -----------------------------------------------------------------

  function currentStep(chain) {
    if (!chain || chain.terminal || !chain.steps) return null;
    return chain.steps[chain.currentIndex] || null;
  }

  function statusFor(chain) {
    if (!chain) return null;
    if (chain.terminal) {
      return chain.terminalReason === 'approved' ? EXPENSE_STATUS.APPROVED : EXPENSE_STATUS.REJECTED;
    }
    const step = currentStep(chain);
    if (!step) return EXPENSE_STATUS.APPROVED; // empty chain = auto-approved
    switch (step.role) {
      case 'PM': return EXPENSE_STATUS.PENDING_PM;
      case 'OM': return EXPENSE_STATUS.PENDING_OM;
      case 'FINANCE': return EXPENSE_STATUS.PENDING_FINANCE;
      case 'DIRECTOR': return EXPENSE_STATUS.PENDING_DIRECTOR;
      default: return EXPENSE_STATUS.SUBMITTED;
    }
  }

  /**
   * Budget uses BUDGET_STATUS which has fewer values. Map the chain to a
   * budget-friendly status: while any step is pending, budget stays
   * 'Submitted'; empty/completed chain → 'Approved'; terminal reject →
   * 'Rejected'. Consumers can then use the chain itself to render which
   * step is currently active.
   */
  function budgetStatusFor(chain) {
    if (!chain) return null;
    if (chain.terminal) {
      return chain.terminalReason === 'approved' ? BUDGET_STATUS.APPROVED : BUDGET_STATUS.REJECTED;
    }
    const step = currentStep(chain);
    if (!step) return BUDGET_STATUS.APPROVED;
    return BUDGET_STATUS.SUBMITTED;
  }

  /**
   * Budget-request mapping — Draft/PendingPM/PendingFinance/PendingDirector/
   * Approved/Rejected. The service is responsible for the follow-on
   * Approved → Applied transition (which mutates BudgetDetails).
   */
  function budgetRequestStatusFor(chain) {
    if (!chain) return null;
    if (chain.terminal) {
      return chain.terminalReason === 'approved'
        ? BUDGET_REQUEST_STATUS.APPROVED
        : BUDGET_REQUEST_STATUS.REJECTED;
    }
    const step = currentStep(chain);
    if (!step) return BUDGET_REQUEST_STATUS.APPROVED;
    switch (step.role) {
      case 'PM': return BUDGET_REQUEST_STATUS.PENDING_PM;
      case 'OM': return BUDGET_REQUEST_STATUS.PENDING_OM;
      case 'FINANCE': return BUDGET_REQUEST_STATUS.PENDING_FINANCE;
      case 'DIRECTOR': return BUDGET_REQUEST_STATUS.PENDING_DIRECTOR;
      default: return BUDGET_REQUEST_STATUS.PENDING_FINANCE;
    }
  }

  /**
   * Cash advance mapping — mirrors statusFor() but uses CASH_ADVANCE_STATUS
   * values so the caller can write the result directly into the header
   * without needing to translate.
   */
  function cashAdvanceStatusFor(chain) {
    if (!chain) return null;
    if (chain.terminal) {
      return chain.terminalReason === 'approved'
        ? CASH_ADVANCE_STATUS.APPROVED
        : CASH_ADVANCE_STATUS.REJECTED;
    }
    const step = currentStep(chain);
    if (!step) return CASH_ADVANCE_STATUS.APPROVED;
    switch (step.role) {
      case 'SUPERVISOR': return CASH_ADVANCE_STATUS.PENDING_SUPERVISOR;
      case 'PM': return CASH_ADVANCE_STATUS.PENDING_PM;
      case 'OM': return CASH_ADVANCE_STATUS.PENDING_OM;
      case 'FINANCE': return CASH_ADVANCE_STATUS.PENDING_FINANCE;
      case 'DIRECTOR': return CASH_ADVANCE_STATUS.PENDING_DIRECTOR;
      default: return CASH_ADVANCE_STATUS.PENDING_FINANCE;
    }
  }

  function isComplete(chain) {
    return !!(chain && chain.terminal);
  }

  /**
   * Can `ctx` approve/reject the current step? Enforces:
   *   1. The user has the step's permission (e.g. expense.approve.finance),
   *      OR has the higher-level `approve` gate (bypass for Admin / Director),
   *      OR is one level up (Director can act on any lower step).
   *   2. For PM steps with a projectId set: either the user has scope 'all'
   *      or they are the assigned PM on that project (scope 'own').
   */
  function canActOnCurrent(chain, ctx) {
    const step = currentStep(chain);
    if (!step) return false;
    return _canActOnStep(step, ctx);
  }

  function _canActOnStep(step, ctx) {
    if (!step || !ctx) return false;

    // High-level bypass: `expense.approve.all` or `budget.approve.all`
    // (granted to Admin + top-of-chain approvers) lets a user clear ANY
    // step in the chain. Keeps demo + admin recovery flows sane.
    if (PermissionService.can(ctx, step.permResource, 'approve', 'all')) return true;

    // Specific step permission at scope 'all'.
    if (PermissionService.can(ctx, step.permResource, step.permAction, 'all')) return true;

    // PM step at scope 'own' — verify the user actually is the PM of the
    // project this step is attached to.
    if (step.role === 'PM' && step.projectId) {
      if (PermissionService.can(ctx, step.permResource, step.permAction, 'own')
        && _userIsPmOfProject(ctx.userId, step.projectId)) {
        return true;
      }
    }
    // OM step (co-PM disambiguation). Any user with the OM permission at
    // scope 'own' who is an active OM on this project, or a system OM
    // user (fallback for unassigned OMs), can approve.
    if (step.role === 'OM' && step.projectId) {
      if (PermissionService.can(ctx, step.permResource, step.permAction, 'own')
        && _userIsOmOfProject(ctx.userId, step.projectId)) {
        return true;
      }
    }
    // SUPERVISOR step (Phase 3j — Field Ops).
    if (step.role === 'SUPERVISOR') {
      if (PermissionService.can(ctx, step.permResource, step.permAction, 'own')
        && _userIsSupervisorFor(ctx.userId, step)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check whether `userId` is currently a ProjectManager on `projectId`.
   * Any Active assignment with role=ProjectManager counts.
   */
  function _userIsPmOfProject(userId, projectId) {
    if (!userId || !projectId) return false;
    const user = UserRepository.findById(userId);
    if (!user || !user.employeeId) return false;
    const active = AssignmentRepository.findByProject(projectId).filter(function (a) {
      return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
        && a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER
        && a.employeeId === user.employeeId;
    });
    return active.length > 0;
  }

  // -----------------------------------------------------------------
  // Advance / reject
  // -----------------------------------------------------------------

  /**
   * Mark the current step approved, advance, then run self-approval
   * auto-skip on the newly-active step. Returns the mutated chain.
   *
   * Throws if the current step is not pending or the actor can't act.
   */
  function advanceOnApprove(chain, ctx, note) {
    if (!chain) throw StateTransitionError('missing-chain', 'approve', 'ApprovalChain');
    if (chain.terminal) throw StateTransitionError('terminal', 'approve', 'ApprovalChain');
    const step = currentStep(chain);
    if (!step) throw StateTransitionError('no-current-step', 'approve', 'ApprovalChain');
    if (!_canActOnStep(step, ctx)) {
      throw PermissionError(step.permResource, step.permAction);
    }

    step.status = 'approved';
    step.actorId = ctx.userId;
    step.actorLabel = ctx.userLabel || ctx.userEmail || null;
    step.actedAt = DateUtil.nowIso();
    step.note = note || null;

    chain.currentIndex++;
    if (chain.currentIndex >= chain.steps.length) {
      chain.terminal = true;
      chain.terminalReason = 'approved';
    } else {
      // Auto-skip in case the next step is also self-approvable (rare in
      // practice, but handles edge cases like PM=Requester chained with
      // an OM=Requester step in a future revision).
      return _autoSkipSelfApprovals(chain, _originalRequesterId(chain, ctx));
    }
    return chain;
  }

  /**
   * Reject the current step; mark the chain terminal. Returns mutated chain.
   */
  function advanceOnReject(chain, ctx, reason) {
    if (!chain) throw StateTransitionError('missing-chain', 'reject', 'ApprovalChain');
    if (chain.terminal) throw StateTransitionError('terminal', 'reject', 'ApprovalChain');
    const step = currentStep(chain);
    if (!step) throw StateTransitionError('no-current-step', 'reject', 'ApprovalChain');
    if (!_canActOnStep(step, ctx)) {
      throw PermissionError(step.permResource, step.permAction);
    }
    if (StringUtil.isBlank(reason)) {
      throw ValidationError('A reason is required to reject.');
    }

    step.status = 'rejected';
    step.actorId = ctx.userId;
    step.actorLabel = ctx.userLabel || ctx.userEmail || null;
    step.actedAt = DateUtil.nowIso();
    step.note = reason;

    chain.terminal = true;
    chain.terminalReason = 'rejected';
    return chain;
  }

  // -----------------------------------------------------------------
  // Self-approval auto-skip
  // -----------------------------------------------------------------

  /**
   * Walk the chain from currentIndex forward, marking any step where the
   * requester matches the step's approver role as 'skipped'. Only the PM
   * step is auto-skipped on requester-match (segregation of duties keeps
   * Finance/Director as explicit clicks even if the requester happens to
   * be Finance/Director themselves).
   *
   * Stops as soon as a step can't be auto-skipped.
   */
  function _autoSkipSelfApprovals(chain, requesterUserId) {
    if (!chain || !requesterUserId) return chain;
    while (chain.currentIndex < chain.steps.length) {
      const step = chain.steps[chain.currentIndex];
      if (!_shouldSelfSkip(step, requesterUserId)) break;

      step.status = 'skipped';
      step.actorId = requesterUserId;
      step.actorLabel = 'system';
      step.actedAt = DateUtil.nowIso();
      step.note = 'Self-approved (' + step.role + ' = requester).';
      chain.currentIndex++;
    }
    if (chain.currentIndex >= chain.steps.length) {
      chain.terminal = true;
      chain.terminalReason = 'approved';
    }
    return chain;
  }

  function _shouldSelfSkip(step, requesterUserId) {
    if (!step || step.status !== 'pending') return false;
    if (step.role !== 'PM') return false; // segregation of duties for Finance/Director
    if (!step.projectId) return false;
    return _userIsPmOfProject(requesterUserId, step.projectId);
  }

  /**
   * Best-effort: infer the original requester's userId from the chain's
   * first `actorLabel === 'system'` skip entry, else return null. Used
   * on advance() to know whose self-skips to re-run for downstream steps.
   */
  function _originalRequesterId(chain, ctx) {
    if (!chain || !chain.steps) return ctx && ctx.userId;
    for (let i = 0; i < chain.steps.length; i++) {
      const s = chain.steps[i];
      if (s.status === 'skipped' && s.actorLabel === 'system' && s.actorId) return s.actorId;
    }
    return ctx && ctx.userId;
  }

  // -----------------------------------------------------------------
  // Serialization
  // -----------------------------------------------------------------

  function serialize(chain) {
    if (!chain) return '';
    try {
      return JSON.stringify(chain);
    } catch (_e) {
      return '';
    }
  }

  function parse(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
      const parsed = JSON.parse(String(raw));
      if (parsed && parsed.version === VERSION && Array.isArray(parsed.steps)) return parsed;
      return null;
    } catch (_e) {
      return null;
    }
  }

  /**
   * Return a display-safe copy of the chain: steps with an `actor` field
   * (name + email) resolved from the Users/Employees tables, and human
   * strings suitable for the UI. Called by services in `_expand`.
   */
  function decorate(chain) {
    if (!chain) return null;
    const out = Object.assign({}, chain, {
      steps: chain.steps.map(function (s) {
        const actor = _resolveActor(s.actorId);
        return Object.assign({}, s, {
          actorName: actor.name,
          actorEmail: actor.email,
        });
      }),
    });
    return out;
  }

  function _resolveActor(userId) {
    if (!userId || userId === 'system') return { name: userId === 'system' ? 'System' : null, email: null };
    const user = UserRepository.findById(userId);
    if (!user) return { name: null, email: null };
    const email = user.email || null;
    let name = null;
    if (user.employeeId) {
      const emp = EmployeeRepository.findById(user.employeeId);
      if (emp) name = [emp.firstName, emp.lastName].filter(Boolean).join(' ');
    }
    return { name: name || email, email: email };
  }

  return {
    buildExpenseChain: buildExpenseChain,
    buildBudgetChain: buildBudgetChain,
    buildCashAdvanceChain: buildCashAdvanceChain,
    buildBudgetRequestChain: buildBudgetRequestChain,
    buildFieldOpsSettlementChain: buildFieldOpsSettlementChain,
    fieldOpsSettlementStatusFor: fieldOpsSettlementStatusFor,
    currentStep: currentStep,
    statusFor: statusFor,
    budgetStatusFor: budgetStatusFor,
    cashAdvanceStatusFor: cashAdvanceStatusFor,
    budgetRequestStatusFor: budgetRequestStatusFor,
    isComplete: isComplete,
    canActOnCurrent: canActOnCurrent,
    advanceOnApprove: advanceOnApprove,
    advanceOnReject: advanceOnReject,
    serialize: serialize,
    parse: parse,
    decorate: decorate,
  };
})();
