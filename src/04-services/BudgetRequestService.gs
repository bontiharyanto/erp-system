/**
 * BudgetRequestService (Phase 2e) — orchestrates the mid-cycle budget
 * revision workflow.
 *
 * Public surface:
 *   list, get, upsert, submit, approve, reject, revise, remove
 *
 * State machine (see Enums.gs for the diagram):
 *
 *   Draft ─submit─▶ PendingPM ─approve─▶ PendingFinance ─approve─▶ PendingDirector ─approve─▶ Approved ─(auto)─▶ Applied
 *     │                │                    │                          │
 *     └─────────────── reject (any step) ──────────────────────────────┘  ──▶ Rejected ─revise─▶ Draft
 *
 * Applied is the terminal state that mutates the underlying `BudgetDetails`
 * (via `BudgetService.applyBudgetRequest`) and rolls up
 * `Budgets.totalPlanned` (except for Transfer, where net delta is zero).
 * Approved → Applied happens in the same transaction as the final approval
 * so we never leave a "phantom Approved" row that hasn't yet moved the money.
 *
 * Guardrails enforced here (not in the validator, because they need cross-
 * record lookups):
 *   - The referenced Budget must be `Approved` (source of truth).
 *   - Decrease/Transfer source must respect `realized + outstanding + headroom`.
 *   - Transfer target must live on the SAME budget.
 *
 * Soft warnings:
 *   - MA_OVER_PLAN_HISTORY — this MA has already been increased ≥ 2× via
 *     Budget Requests. Not a block, but Finance should see the pattern.
 *   - LARGE_SWING           — amount ≥ 25% of source planned. Attention flag.
 *   - AUTO_APPROVED_SELF    — PM = requester, chain skipped the PM step.
 */

const BudgetRequestService = (function () {

  const SUBMITTABLE = { Draft: true };
  const IN_CHAIN = { PendingPM: true, PendingFinance: true, PendingDirector: true };
  const EDITABLE = { Draft: true };
  const REVISABLE = { Rejected: true };
  const DELETABLE = { Draft: true };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function _assertIn(bag, from, action) {
    if (!bag[from]) throw StateTransitionError(from, action, 'BudgetRequest');
  }

  /**
   * Resolve source (and optionally target for Transfer) BudgetDetail +
   * parent Budget. Enforces:
   *   - Both details live on a real (non-deleted) Budget.
   *   - The parent Budget's `projectId` matches the payload's `projectId`.
   *   - The parent Budget is Approved (mid-cycle revisions only make sense
   *     once the plan is locked in).
   *   - Transfer target lives on the SAME budget as source.
   */
  function _resolveContext(payload) {
    const sourceDetail = BudgetDetailRepository.findById(payload.budgetDetailId);
    if (!sourceDetail || sourceDetail.isDeleted) {
      throw ValidationError('Invalid source budget line (MA).', {
        budgetDetailId: 'Not found or removed.',
      });
    }
    const budget = BudgetRepository.findById(sourceDetail.budgetId);
    if (!budget || budget.isDeleted) {
      throw ValidationError('The source MA belongs to a deleted budget.', {
        budgetDetailId: sourceDetail.id,
      });
    }
    if (budget.projectId !== payload.projectId) {
      throw ValidationError('The MA does not belong to the selected project.', {
        expected: payload.projectId,
        actual: budget.projectId,
      });
    }
    if (budget.status !== BUDGET_STATUS.APPROVED) {
      throw ValidationError(
        'Budget requests only apply to Approved budgets. ' +
        'This budget is ' + budget.status + ' — submit the base budget for approval first.',
        { budgetId: budget.id, budgetStatus: budget.status }
      );
    }

    let targetDetail = null;
    if (payload.type === BUDGET_REQUEST_TYPE.TRANSFER) {
      targetDetail = BudgetDetailRepository.findById(payload.targetBudgetDetailId);
      if (!targetDetail || targetDetail.isDeleted) {
        throw ValidationError('Invalid target budget line (MA).', {
          targetBudgetDetailId: 'Not found or removed.',
        });
      }
      if (targetDetail.budgetId !== budget.id) {
        throw ValidationError('Transfer target must belong to the same budget as the source.', {
          expectedBudgetId: budget.id,
          actualBudgetId: targetDetail.budgetId,
        });
      }
    }
    return { budget: budget, sourceDetail: sourceDetail, targetDetail: targetDetail };
  }

  function _softWarnings(request, sourceDetail, budget, ctx) {
    const warnings = [];
    if (!sourceDetail || !budget) return warnings;

    const planned = Number(sourceDetail.plannedAmount) || 0;
    const amount = Number(request.amount) || 0;

    // Large-swing heuristic: ≥ 25% of source planned.
    if (planned > 0 && amount / planned >= 0.25) {
      warnings.push({
        code: 'LARGE_SWING',
        message: (sourceDetail.maCode || 'This MA') +
          ' — ' + FormatUtil.currency(amount) + ' is ' +
          Math.round((amount / planned) * 100) + '% of current planned. Double-check the numbers.',
        maCode: sourceDetail.maCode,
        planned: planned,
        amount: amount,
      });
    }

    // History of prior increases on the SAME source line.
    const history = BudgetRequestRepository.findByBudgetDetail(sourceDetail.id)
      .filter(function (r) {
        return r.id !== request.id
          && r.status === BUDGET_REQUEST_STATUS.APPLIED
          && r.type === BUDGET_REQUEST_TYPE.INCREASE;
      });
    if (history.length >= 2) {
      warnings.push({
        code: 'MA_OVER_PLAN_HISTORY',
        message: (sourceDetail.maCode || 'This MA') +
          ' has already been increased ' + history.length + ' time(s) this cycle. Consider re-planning.',
        priorAppliedIds: history.map(function (r) { return r.id; }),
      });
    }
    return warnings;
  }

  function _resolveUserDisplay(userId) {
    if (!userId) return { name: null, email: null };
    if (userId === 'system') return { name: 'System', email: null };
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

  function _expand(rec) {
    if (!rec) return rec;
    const project = rec.projectId ? ProjectRepository.findById(rec.projectId) : null;
    const budget = rec.budgetId ? BudgetRepository.findById(rec.budgetId) : null;
    const sourceDetail = rec.budgetDetailId
      ? BudgetDetailRepository.findById(rec.budgetDetailId) : null;
    const targetDetail = rec.targetBudgetDetailId
      ? BudgetDetailRepository.findById(rec.targetBudgetDetailId) : null;
    const category = rec.categoryId ? BudgetCategoryRepository.findById(rec.categoryId) : null;
    const targetCategory = rec.targetCategoryId
      ? BudgetCategoryRepository.findById(rec.targetCategoryId) : null;

    const requester = _resolveUserDisplay(rec.requesterId);
    const approver = _resolveUserDisplay(rec.approvedBy);
    const rejecter = _resolveUserDisplay(rec.rejectedBy);
    const applier = _resolveUserDisplay(rec.appliedBy);

    const chain = ApprovalService.parse(rec.approvalChain);
    const decoratedChain = chain ? ApprovalService.decorate(chain) : null;

    return Object.assign({}, rec, {
      projectName: project ? project.name : null,
      projectNumber: project ? project.projectNumber : null,
      budgetFiscalYear: budget ? budget.fiscalYear : null,
      budgetStatus: budget ? budget.status : null,
      sourcePlannedAmount: sourceDetail ? Number(sourceDetail.plannedAmount) || 0 : 0,
      sourceRealizedAmount: sourceDetail ? Number(sourceDetail.realizedAmount) || 0 : 0,
      sourceRemainingAmount: sourceDetail ? Number(sourceDetail.remainingAmount) || 0 : 0,
      sourceOutstandingAdvance: sourceDetail ? Number(sourceDetail.outstandingAdvanceAmount) || 0 : 0,
      targetPlannedAmount: targetDetail ? Number(targetDetail.plannedAmount) || 0 : 0,
      targetRealizedAmount: targetDetail ? Number(targetDetail.realizedAmount) || 0 : 0,
      categoryCode: category ? category.code : null,
      categoryName: category ? category.name : null,
      targetCategoryCode: targetCategory ? targetCategory.code : null,
      targetCategoryName: targetCategory ? targetCategory.name : null,
      requesterName: requester.name,
      requesterEmail: requester.email,
      approvedByName: approver.name,
      approvedByEmail: approver.email,
      rejectedByName: rejecter.name,
      rejectedByEmail: rejecter.email,
      appliedByName: applier.name,
      appliedByEmail: applier.email,
      chain: decoratedChain,
    });
  }

  function _chainOrSynthesize(rec) {
    const existing = ApprovalService.parse(rec.approvalChain);
    if (existing) return { chain: existing, synthesized: false };
    const synth = ApprovalService.buildBudgetRequestChain(rec, rec.requesterId || 'system');
    return { chain: synth, synthesized: true };
  }

  /**
   * Once the chain lands Approved, apply the delta to the underlying
   * BudgetDetail(s) and roll up the parent Budget. Idempotent — if the
   * request is somehow re-applied, `appliedAt` guards it.
   *
   * Runs INSIDE the caller's `LockHelper.withLock` block. Returns the
   * before/after snapshot the caller writes back to the request row.
   */
  function _applyApproval(rec, ctx) {
    if (rec.status === BUDGET_REQUEST_STATUS.APPLIED) {
      return {
        appliedBudgetDetailBefore: Number(rec.appliedBudgetDetailBefore) || 0,
        appliedBudgetDetailAfter: Number(rec.appliedBudgetDetailAfter) || 0,
        appliedTargetDetailBefore: Number(rec.appliedTargetDetailBefore) || 0,
        appliedTargetDetailAfter: Number(rec.appliedTargetDetailAfter) || 0,
      };
    }
    return BudgetService.applyBudgetRequest(rec, ctx);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function list(payload, ctx) {
    PermissionService.require(ctx, 'budgetRequest', 'read', 'own');
    let rows = BudgetRequestRepository.findAll();

    // Defense-in-depth: scope filter (team=your projects, own=you requested).
    rows = ScopeService.scopeRows(rows, ctx, 'budgetRequest');

    if (payload) {
      if (payload.projectId) {
        rows = rows.filter(function (r) { return r.projectId === payload.projectId; });
      }
      if (payload.budgetId) {
        rows = rows.filter(function (r) { return r.budgetId === payload.budgetId; });
      }
      if (payload.budgetDetailId) {
        rows = rows.filter(function (r) {
          return r.budgetDetailId === payload.budgetDetailId
            || r.targetBudgetDetailId === payload.budgetDetailId;
        });
      }
      if (payload.status) {
        rows = rows.filter(function (r) { return r.status === payload.status; });
      }
      if (payload.type) {
        rows = rows.filter(function (r) { return r.type === payload.type; });
      }
      if (payload.requesterId) {
        rows = rows.filter(function (r) { return r.requesterId === payload.requesterId; });
      }
      if (payload.mine === true) {
        rows = rows.filter(function (r) { return r.requesterId === ctx.userId; });
      }
      if (payload.awaitingMe === true) {
        rows = rows.filter(function (r) {
          if (!IN_CHAIN[r.status]) return false;
          const chain = ApprovalService.parse(r.approvalChain);
          if (!chain) return false;
          return ApprovalService.canActOnCurrent(chain, ctx);
        });
      }

      // Phase 2g — Advanced Filter builder (AND with the simple filters).
      if (payload.advancedFilter) {
        rows = FilterEngine.apply(rows, payload.advancedFilter, 'budgetRequest');
      }
    }

    // Same sort scheme as Cash Advance — active work first, then draft,
    // then terminal states. Within each bucket, newest first.
    const bucket = {
      PendingPM: 0, PendingFinance: 1, PendingDirector: 2,
      Draft: 3,
      Approved: 4, Applied: 5,
      Rejected: 6,
    };
    rows.sort(function (a, b) {
      const ba = bucket[a.status] != null ? bucket[a.status] : 9;
      const bb = bucket[b.status] != null ? bucket[b.status] : 9;
      if (ba !== bb) return ba - bb;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    return Response.ok(rows.map(_expand));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'budgetRequest', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = BudgetRequestRepository.findById(payload.id);
    if (!rec) throw NotFoundError('BudgetRequest', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'budgetRequest');
    return Response.ok(_expand(rec));
  }

  function upsert(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'budgetRequest', 'create', 'own');
        BudgetRequestValidator.validateCreate(payload);
      } else {
        PermissionService.require(ctx, 'budgetRequest', 'update', 'own');
        BudgetRequestValidator.validateUpdate(payload);
      }

      const resolved = _resolveContext(payload);
      BudgetRequestValidator.assertDecreaseAllowed(payload, resolved.sourceDetail);

      if (!isCreate) {
        const existing = BudgetRequestRepository.findById(payload.id);
        if (!existing) throw NotFoundError('BudgetRequest', payload.id);
        if (!EDITABLE[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'BudgetRequest');
        }
        if (existing.requesterId !== ctx.userId
          && !PermissionService.can(ctx, 'budgetRequest', 'update', 'all')) {
          throw PermissionError('budgetRequest', 'update');
        }

        const patch = {
          projectId: payload.projectId,
          budgetId: resolved.budget.id,
          budgetDetailId: resolved.sourceDetail.id,
          categoryId: resolved.sourceDetail.categoryId,
          maCode: resolved.sourceDetail.maCode || '',
          targetBudgetDetailId: resolved.targetDetail ? resolved.targetDetail.id : '',
          targetCategoryId: resolved.targetDetail ? resolved.targetDetail.categoryId : '',
          targetMaCode: resolved.targetDetail ? (resolved.targetDetail.maCode || '') : '',
          type: payload.type,
          amount: Number(payload.amount) || 0,
          currency: payload.currency || existing.currency || Config.DEFAULT_CURRENCY || 'IDR',
          justification: payload.justification || '',
          notes: payload.notes || '',
        };
        const result = BudgetRequestRepository.update(existing.id, patch, ctx);
        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.BUDGET_REQUEST,
          entityId: existing.id,
          oldValue: existing,
          newValue: result.newRecord,
        }, ctx);
        return Response.ok(_expand(result.newRecord), {
          warnings: _softWarnings(result.newRecord, resolved.sourceDetail, resolved.budget, ctx),
        });
      }

      const requestNumber = IdGenerator.nextSequential('BUDGET_REQUEST', 'BRQ-{year}-{seq:4}');
      const record = BudgetRequestRepository.insert({
        requestNumber: requestNumber,
        projectId: payload.projectId,
        budgetId: resolved.budget.id,
        budgetDetailId: resolved.sourceDetail.id,
        categoryId: resolved.sourceDetail.categoryId,
        maCode: resolved.sourceDetail.maCode || '',
        targetBudgetDetailId: resolved.targetDetail ? resolved.targetDetail.id : '',
        targetCategoryId: resolved.targetDetail ? resolved.targetDetail.categoryId : '',
        targetMaCode: resolved.targetDetail ? (resolved.targetDetail.maCode || '') : '',
        type: payload.type,
        amount: Number(payload.amount) || 0,
        currency: payload.currency || Config.DEFAULT_CURRENCY || 'IDR',
        justification: payload.justification || '',
        requesterId: ctx.userId,
        status: BUDGET_REQUEST_STATUS.DRAFT,
        approvalChain: '',
        notes: payload.notes || '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: record.id,
        newValue: record,
      }, ctx);

      return Response.ok(_expand(record), {
        warnings: _softWarnings(record, resolved.sourceDetail, resolved.budget, ctx),
      });
    });
  }

  function submit(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = BudgetRequestRepository.findById(payload.id);
      if (!rec) throw NotFoundError('BudgetRequest', payload.id);
      _assertIn(SUBMITTABLE, rec.status, 'submit');

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'budgetRequest', 'update', 'all')) {
        throw PermissionError('budgetRequest', 'submit');
      }

      const resolved = _resolveContext({
        projectId: rec.projectId,
        budgetDetailId: rec.budgetDetailId,
        targetBudgetDetailId: rec.targetBudgetDetailId,
        type: rec.type,
      });
      BudgetRequestValidator.assertDecreaseAllowed(rec, resolved.sourceDetail);

      const chain = ApprovalService.buildBudgetRequestChain(rec, ctx.userId);
      const status = ApprovalService.budgetRequestStatusFor(chain);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(chain),
        submittedAt: DateUtil.nowIso(),
      };
      let applyNow = false;
      if (chain.terminal && chain.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
        applyNow = true;
      }

      const result = BudgetRequestRepository.update(rec.id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitBudgetRequestSubmitted(result.newRecord, chain, ctx);

      // If chain skipped straight to Approved (self-approval on a small
      // PM-owned request), Apply immediately in the same transaction.
      let finalRecord = result.newRecord;
      if (applyNow) {
        finalRecord = _finalizeApproval(finalRecord, chain, ctx);
      }

      const warnings = _softWarnings(finalRecord, resolved.sourceDetail, resolved.budget, ctx);
      const skipped = chain.steps.filter(function (s) { return s.status === 'skipped'; });
      if (skipped.length) {
        warnings.push({
          code: 'AUTO_APPROVED_SELF',
          message: 'Auto-approved ' + skipped.length + ' step(s) where you are also the approver (' +
            skipped.map(function (s) { return s.role; }).join(', ') + ').',
        });
      }
      return Response.ok(_expand(finalRecord), { warnings: warnings });
    });
  }

  function approve(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = BudgetRequestRepository.findById(payload.id);
      if (!rec) throw NotFoundError('BudgetRequest', payload.id);
      _assertIn(IN_CHAIN, rec.status, 'approve');

      const info = _chainOrSynthesize(rec);
      const updated = ApprovalService.advanceOnApprove(info.chain, ctx, payload.note || null);
      const status = ApprovalService.budgetRequestStatusFor(updated);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
      };
      let applyNow = false;
      if (updated.terminal && updated.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
        applyNow = true;
      }

      const result = BudgetRequestRepository.update(rec.id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      let finalRecord = result.newRecord;
      if (applyNow) {
        finalRecord = _finalizeApproval(finalRecord, updated, ctx);
      } else {
        NotificationService.emitBudgetRequestStepAdvanced(finalRecord, updated, ctx);
      }
      return Response.ok(_expand(finalRecord));
    });
  }

  /**
   * Runs the actual apply-to-BudgetDetail step, records the Applied
   * status + before/after snapshot, and emits notifications.
   *
   * Wrapped in a try so if the apply fails (e.g. someone raced the
   * budget into a non-Approved state) we roll the approval status back
   * to Approved-but-not-Applied and let the operator retry.
   */
  function _finalizeApproval(rec, chain, ctx) {
    try {
      const snapshot = _applyApproval(rec, ctx);
      const now = DateUtil.nowIso();
      const applied = BudgetRequestRepository.update(rec.id, Object.assign({
        status: BUDGET_REQUEST_STATUS.APPLIED,
        appliedAt: now,
        appliedBy: ctx.userId,
      }, snapshot), ctx);

      AuditService.log({
        action: AUDIT_ACTION.APPLY,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: rec.id,
        oldValue: rec,
        newValue: applied.newRecord,
      }, ctx);

      NotificationService.emitBudgetRequestApproved(applied.newRecord, chain, ctx);
      NotificationService.emitBudgetRequestApplied(applied.newRecord, snapshot, ctx);
      return applied.newRecord;
    } catch (e) {
      console.warn('BudgetRequestService: failed to apply approved request ' +
        rec.id + ': ' + (e && e.message));
      // Leave the row in Approved so a human can retry once the block
      // (deleted budget line, etc.) is fixed. The notification for a
      // pure Approved is still useful.
      NotificationService.emitBudgetRequestApproved(rec, chain, ctx);
      throw e;
    }
  }

  function reject(payload, ctx) {
    BudgetRequestValidator.validateReject(payload || {});

    return LockHelper.withLock(function () {
      const rec = BudgetRequestRepository.findById(payload.id);
      if (!rec) throw NotFoundError('BudgetRequest', payload.id);
      _assertIn(IN_CHAIN, rec.status, 'reject');

      const info = _chainOrSynthesize(rec);
      const reason = String(payload.reason).trim();
      const updated = ApprovalService.advanceOnReject(info.chain, ctx, reason);
      const status = ApprovalService.budgetRequestStatusFor(updated);

      const note = '[Rejected on ' + DateUtil.nowIso() + '] ' + reason;
      const notes = (rec.notes || '') + (rec.notes ? '\n' : '') + note;

      const result = BudgetRequestRepository.update(rec.id, {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
        rejectedBy: ctx.userId,
        rejectedAt: DateUtil.nowIso(),
        rejectReason: reason,
        notes: notes,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REJECT,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitBudgetRequestRejected(result.newRecord, updated, ctx, reason);
      return Response.ok(_expand(result.newRecord));
    });
  }

  function revise(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = BudgetRequestRepository.findById(payload.id);
      if (!rec) throw NotFoundError('BudgetRequest', payload.id);
      _assertIn(REVISABLE, rec.status, 'revise');

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'budgetRequest', 'update', 'all')) {
        throw PermissionError('budgetRequest', 'revise');
      }

      const result = BudgetRequestRepository.update(rec.id, {
        status: BUDGET_REQUEST_STATUS.DRAFT,
        approvalChain: '',
      }, ctx);
      AuditService.log({
        action: AUDIT_ACTION.REVISE,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);
      return Response.ok(_expand(result.newRecord));
    });
  }

  function remove(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = BudgetRequestRepository.findById(payload.id);
      if (!rec) throw NotFoundError('BudgetRequest', payload.id);

      if (!DELETABLE[rec.status]) {
        throw StateTransitionError(rec.status, 'delete', 'BudgetRequest');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'budgetRequest', 'delete', 'all')) {
        throw PermissionError('budgetRequest', 'delete');
      }

      const removed = BudgetRequestRepository.softDelete(rec.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.BUDGET_REQUEST,
        entityId: rec.id,
        oldValue: rec,
      }, ctx);
      return Response.ok({ id: removed.id, status: 'deleted' });
    });
  }

  // -------------------------------------------------------------------------
  // Utilities used by ReminderService (daily stale-sweep)
  // -------------------------------------------------------------------------

  function listPending(_payload, ctx) {
    PermissionService.require(ctx, 'budgetRequest', 'read', 'own');
    return Response.ok(BudgetRequestRepository.findPending().map(_expand));
  }

  return {
    list: list,
    get: get,
    upsert: upsert,
    submit: submit,
    approve: approve,
    reject: reject,
    revise: revise,
    remove: remove,
    listPending: listPending,
  };
})();
