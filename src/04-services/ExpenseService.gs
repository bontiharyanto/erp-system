/**
 * ExpenseService — orchestrates Expense headers, Drive receipt attachments,
 * Budget realization, and (Phase 1e-β2) the multi-step approval chain.
 *
 * Public surface:
 *   list, get, upsert, submit, approve, reject, revise, pay, remove,
 *   attachReceipt, removeAttachment
 *
 * Status transitions (Phase 1e-β2, threshold-based chain):
 *   Draft            → PendingPM / PendingFinance (via submit; chain built
 *                      by ApprovalService.buildExpenseChain based on amount)
 *   PendingPM        → PendingFinance             (approve, PM step actor)
 *   PendingFinance   → PendingDirector | Approved (approve, Finance step actor)
 *   PendingDirector  → Approved                   (approve, Director step actor)
 *   PendingXxx       → Rejected                   (reject, active step actor, reason required)
 *   Rejected         → Draft                      (revise, owner reopens)
 *   Approved         → Paid                       (pay, anyone with expense.markPaid)
 *   ↳ On Paid we auto-increment BudgetDetail.realizedAmount for the MA
 *     and roll up Budget.totalRealized (unchanged from β1).
 *
 * Backward compat: β1 rows with status='Submitted' and no `approvalChain`
 * are treated as PendingFinance implicitly (a Finance-only chain is
 * synthesized on first approve/reject). The `migrateApprovalChain` helper
 * populates real chains for these rows in a single sweep so filters work.
 *
 * Soft warnings on submit/approve (surfaced via response.meta.warnings):
 *   - MA_OVER_BUDGET, MA_ON_UNAPPROVED_BUDGET, BUDGET_TOTAL_OVER (β1)
 *   - NO_RECEIPT (β1)
 *   - AUTO_APPROVED_SELF (β2) — one or more steps were auto-skipped because
 *     the requester matched the approver role
 */

const ExpenseService = (function () {
  // Statuses that can move to a Pending* state via submit.
  const SUBMITTABLE = { Draft: true };
  // Statuses that can transition to Paid.
  const PAYABLE = { Approved: true };
  // Statuses considered "in-chain" for approve/reject actions.
  const IN_CHAIN = { Submitted: true, PendingPM: true, PendingFinance: true, PendingDirector: true };
  // Statuses that can be edited by the owner.
  const EDITABLE = { Draft: true };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function _assertIn(bag, from, action) {
    if (!bag[from]) throw StateTransitionError(from, action, 'Expense');
  }

  function _isEditable(status) {
    return !!EDITABLE[status];
  }

  function _isEditable(status) {
    return status === EXPENSE_STATUS.DRAFT;
  }

  function _canApproveOrReject(ctx) {
    return PermissionService.can(ctx, 'expense', 'approve', 'all')
      || PermissionService.can(ctx, 'expense', 'approve.finance', 'all')
      || PermissionService.can(ctx, 'expense', 'approve.director', 'all');
  }

  function _canPay(ctx) {
    return PermissionService.can(ctx, 'expense', 'markPaid', 'all');
  }

  /**
   * Resolve the BudgetDetail (MA line) the caller picked and validate:
   *   1. The BDL exists and isn't deleted
   *   2. The BDL's parent Budget belongs to the same project claimed on the payload
   *
   * Returns { detail, budget } for callers that need both.
   */
  function _resolveBudgetDetail(projectId, budgetDetailId) {
    const detail = BudgetDetailRepository.findById(budgetDetailId);
    if (!detail || detail.isDeleted) {
      throw ValidationError('Invalid budget line (MA).', {
        budgetDetailId: 'Not found or removed.',
      });
    }
    const budget = BudgetRepository.findById(detail.budgetId);
    if (!budget || budget.isDeleted) {
      throw ValidationError('The MA belongs to a deleted budget.', {
        budgetDetailId: detail.id,
      });
    }
    if (budget.projectId !== projectId) {
      throw ValidationError('The MA does not belong to the selected project.', {
        expected: projectId,
        actual: budget.projectId,
      });
    }
    return { detail: detail, budget: budget };
  }

  function _softWarnings(expense, detail, budget) {
    const warnings = [];
    if (!detail || !budget) return warnings;

    const planned = Number(detail.plannedAmount) || 0;
    const realized = Number(detail.realizedAmount) || 0;
    const amount = Number(expense.amount) || 0;
    const projected = realized + amount;

    if (planned > 0 && projected > planned) {
      warnings.push({
        code: 'MA_OVER_BUDGET',
        message:
          detail.maCode + ' — this expense (' + FormatUtil.currency(amount) +
          ') would push realized to ' + FormatUtil.currency(projected) +
          ', over the planned ' + FormatUtil.currency(planned) + '.',
        maCode: detail.maCode,
        planned: planned,
        realized: realized,
        pending: amount,
      });
    }

    if (budget.status !== BUDGET_STATUS.APPROVED) {
      warnings.push({
        code: 'MA_ON_UNAPPROVED_BUDGET',
        message:
          'The MA sits on a ' + budget.status +
          ' budget for FY ' + budget.fiscalYear + '. Approve the budget first for a clean audit trail.',
        budgetStatus: budget.status,
      });
    }

    const totalPlanned = Number(budget.totalPlanned) || 0;
    const totalRealized = Number(budget.totalRealized) || 0;
    if (totalPlanned > 0 && totalRealized + amount > totalPlanned) {
      warnings.push({
        code: 'BUDGET_TOTAL_OVER',
        message:
          'Budget FY ' + budget.fiscalYear + ' total would exceed the planned ' +
          FormatUtil.currency(totalPlanned) + '.',
      });
    }

    return warnings;
  }

  /**
   * Look up a User's employee display name for the response envelope.
   * `userId` is a Users.id (matches ctx.userId).
   */
  function _resolveUserDisplay(userId) {
    if (!userId) return { name: null, email: null };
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

  function _expand(rec, opts) {
    if (!rec) return rec;
    const project = rec.projectId ? ProjectRepository.findById(rec.projectId) : null;
    const category = rec.categoryId ? BudgetCategoryRepository.findById(rec.categoryId) : null;
    const requester = _resolveUserDisplay(rec.requesterId);
    const approver = _resolveUserDisplay(rec.approvedBy);
    const rejecter = _resolveUserDisplay(rec.rejectedBy);
    const payer = _resolveUserDisplay(rec.paidBy);

    // Decode the approval chain into a display-ready structure so the
    // UI doesn't have to parse JSON or resolve user IDs itself. Returns
    // null when no chain exists (β1 rows).
    const chain = ApprovalService.parse(rec.approvalChain);
    const decoratedChain = chain ? ApprovalService.decorate(chain) : null;

    const out = Object.assign({}, rec, {
      projectName: project ? project.name : null,
      projectNumber: project ? project.projectNumber : null,
      clientId: project ? project.clientId : null,
      categoryCode: category ? category.code : null,
      categoryName: category ? category.name : null,
      requesterName: requester.name,
      requesterEmail: requester.email,
      approvedByName: approver.name,
      approvedByEmail: approver.email,
      rejectedByName: rejecter.name,
      rejectedByEmail: rejecter.email,
      paidByName: payer.name,
      paidByEmail: payer.email,
      chain: decoratedChain,
    });

    if (opts && opts.includeAttachments) {
      const files = ExpenseAttachmentRepository.findByExpense(rec.id);
      out.attachments = files.map(function (a) {
        return {
          id: a.id,
          driveFileId: a.driveFileId,
          filename: a.filename,
          mimeType: a.mimeType,
          sizeBytes: Number(a.sizeBytes) || 0,
          uploadedAt: a.uploadedAt,
          url: DriveHelper.fileUrl(a.driveFileId) || null,
          thumbnailUrl: a.thumbnailUrl || null,
        };
      });
    }
    return out;
  }

  /**
   * When an expense becomes Paid, increment realized on its MA line and
   * roll up the total on its Budget header. Cache invalidation is handled
   * by the repositories.
   *
   * This is the ONE place that mutates realization; anywhere else that
   * needs to change it should call this so we keep a single source of
   * truth for the drawdown accounting.
   */
  function _applyRealization(expense, direction, ctx) {
    const delta = (direction === 'add' ? 1 : -1) * (Number(expense.amount) || 0);
    if (!delta) return;

    const detail = BudgetDetailRepository.findById(expense.budgetDetailId);
    if (!detail) return; // MA was deleted; nothing to reconcile

    const newRealized = Math.max(0, (Number(detail.realizedAmount) || 0) + delta);
    const planned = Number(detail.plannedAmount) || 0;
    BudgetDetailRepository.update(detail.id, {
      realizedAmount: newRealized,
      remainingAmount: planned - newRealized,
    }, ctx);

    const budget = BudgetRepository.findById(detail.budgetId);
    if (budget) {
      const totalRealized = Math.max(0, (Number(budget.totalRealized) || 0) + delta);
      BudgetRepository.update(budget.id, { totalRealized: totalRealized }, ctx);
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function list(payload, ctx) {
    PermissionService.require(ctx, 'expense', 'read', 'own');
    let rows = ExpenseRepository.findAll();

    // Defense-in-depth: filter rows to the caller's effective scope
    // BEFORE the optional payload filters. See ScopeService for the
    // per-resource rule (expense uses requesterId + projectId).
    rows = ScopeService.scopeRows(rows, ctx, 'expense');

    if (payload) {
      if (payload.projectId) {
        rows = rows.filter(function (e) { return e.projectId === payload.projectId; });
      }
      if (payload.budgetDetailId) {
        rows = rows.filter(function (e) { return e.budgetDetailId === payload.budgetDetailId; });
      }
      if (payload.status) {
        rows = rows.filter(function (e) { return e.status === payload.status; });
      }
      if (payload.requesterId) {
        rows = rows.filter(function (e) { return e.requesterId === payload.requesterId; });
      }
      if (payload.mine === true) {
        rows = rows.filter(function (e) { return e.requesterId === ctx.userId; });
      }
      if (payload.awaitingMe === true) {
        // Chain step where this user can act — the Approval Inbox view.
        rows = rows.filter(function (e) {
          if (!IN_CHAIN[e.status]) return false;
          const chain = ApprovalService.parse(e.approvalChain);
          if (!chain) {
            // β1 backward compat: synthesize a Finance-only chain and
            // check whether the user could act on it.
            const synth = ApprovalService.buildExpenseChain(e, e.requesterId || 'system');
            return ApprovalService.canActOnCurrent(synth, ctx);
          }
          return ApprovalService.canActOnCurrent(chain, ctx);
        });
      }
      if (payload.dateFrom) {
        const from = Date.parse(payload.dateFrom);
        if (!isNaN(from)) {
          rows = rows.filter(function (e) {
            const t = Date.parse(e.expenseDate);
            return !isNaN(t) && t >= from;
          });
        }
      }
      if (payload.dateTo) {
        const to = Date.parse(payload.dateTo);
        if (!isNaN(to)) {
          rows = rows.filter(function (e) {
            const t = Date.parse(e.expenseDate);
            return !isNaN(t) && t <= to;
          });
        }
      }

      // Phase 2g — Advanced Filter builder. Applied AFTER the built-in
      // simple filters (project / status / requester / date range) so
      // the two compose with AND semantics.
      if (payload.advancedFilter) {
        rows = FilterEngine.apply(rows, payload.advancedFilter, 'expense');
      }
    }

    // Sort: chain-active states first (in the order they walk the chain),
    // then Draft (waiting on requester), then Approved, then Rejected,
    // then Paid. Within a bucket, newest expenseDate first.
    const bucket = {
      PendingPM: 0, PendingFinance: 1, PendingDirector: 2, Submitted: 3,
      Draft: 4, Approved: 5, Rejected: 6, Paid: 7,
    };
    rows.sort(function (a, b) {
      const ba = bucket[a.status] != null ? bucket[a.status] : 9;
      const bb = bucket[b.status] != null ? bucket[b.status] : 9;
      if (ba !== bb) return ba - bb;
      return String(b.expenseDate || '').localeCompare(String(a.expenseDate || ''));
    });

    return Response.ok(rows.map(function (r) { return _expand(r, {}); }));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'expense', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = ExpenseRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Expense', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'expense');
    return Response.ok(_expand(rec, { includeAttachments: true }));
  }

  function upsert(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'expense', 'create', 'own');
        ExpenseValidator.validateCreate(payload);
      } else {
        PermissionService.require(ctx, 'expense', 'update', 'own');
        ExpenseValidator.validateUpdate(payload);
      }

      const resolved = _resolveBudgetDetail(payload.projectId, payload.budgetDetailId);

      if (!isCreate) {
        const existing = ExpenseRepository.findById(payload.id);
        if (!existing) throw NotFoundError('Expense', payload.id);
        if (!EDITABLE[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'Expense');
        }

        // Owner-only edit unless caller has expense.update.all.
        if (existing.requesterId !== ctx.userId
          && !PermissionService.can(ctx, 'expense', 'update', 'all')) {
          throw PermissionError('expense', 'update');
        }

        const patch = {
          projectId: payload.projectId,
          budgetId: resolved.budget.id,
          budgetDetailId: resolved.detail.id,
          categoryId: resolved.detail.categoryId,
          maCode: resolved.detail.maCode || '',
          amount: Number(payload.amount) || 0,
          currency: payload.currency || existing.currency || Config.DEFAULT_CURRENCY || 'IDR',
          expenseDate: payload.expenseDate || existing.expenseDate,
          description: payload.description || '',
          vendor: payload.vendor || '',
          paymentMethod: payload.paymentMethod || existing.paymentMethod || PAYMENT_METHOD.TRANSFER,
          notes: payload.notes || '',
        };
        const result = ExpenseRepository.update(existing.id, patch, ctx);
        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.EXPENSE,
          entityId: existing.id,
          oldValue: existing,
          newValue: result.newRecord,
        }, ctx);

        const fresh = _expand(result.newRecord, { includeAttachments: true });
        return Response.ok(fresh, {
          warnings: _softWarnings(result.newRecord, resolved.detail, resolved.budget),
        });
      }

      // Create branch.
      const expenseNumber = IdGenerator.nextSequential('EXPENSE', 'EXP-{year}-{seq:4}');
      const record = ExpenseRepository.insert({
        expenseNumber: expenseNumber,
        projectId: payload.projectId,
        budgetId: resolved.budget.id,
        budgetDetailId: resolved.detail.id,
        categoryId: resolved.detail.categoryId,
        maCode: resolved.detail.maCode || '',
        requesterId: ctx.userId,
        amount: Number(payload.amount) || 0,
        currency: payload.currency || Config.DEFAULT_CURRENCY || 'IDR',
        expenseDate: payload.expenseDate,
        description: payload.description || '',
        vendor: payload.vendor || '',
        paymentMethod: payload.paymentMethod || PAYMENT_METHOD.TRANSFER,
        status: EXPENSE_STATUS.DRAFT,
        approvalChain: '',
        notes: payload.notes || '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: record.id,
        newValue: record,
      }, ctx);

      const fresh = _expand(record, { includeAttachments: true });
      return Response.ok(fresh, {
        warnings: _softWarnings(record, resolved.detail, resolved.budget),
      });
    });
  }

  /**
   * Ensure `rec` has a chain we can act on. Rows saved by β1 have status
   * 'Submitted' and no chain — treat that as an implicit Finance-only
   * chain so old expenses still approve/reject cleanly under β2. The
   * synthesized chain is NOT written back here — the caller does that
   * as part of its own update, avoiding a stray no-op mutation.
   */
  function _chainOrSynthesize(rec) {
    const existing = ApprovalService.parse(rec.approvalChain);
    if (existing) return { chain: existing, synthesized: false };
    const synth = ApprovalService.buildExpenseChain(rec, rec.requesterId || 'system');
    return { chain: synth, synthesized: true };
  }

  function submit(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Expense', payload.id);
      _assertIn(SUBMITTABLE, rec.status, 'submit');

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'expense', 'update', 'all')) {
        throw PermissionError('expense', 'submit');
      }

      const attachments = ExpenseAttachmentRepository.findByExpense(rec.id);

      // Build a fresh chain based on current amount + project. Note:
      // buildExpenseChain runs auto-skip for the requester internally,
      // so a PM submitting their own expense on their own project starts
      // one step ahead.
      const chain = ApprovalService.buildExpenseChain(rec, ctx.userId);
      const status = ApprovalService.statusFor(chain);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(chain),
        submittedAt: DateUtil.nowIso(),
      };
      // If the entire chain skipped straight to approved, stamp the
      // legacy approved-by so downstream code (pay, list rendering)
      // keeps working without special-casing.
      if (chain.terminal && chain.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
      }

      const result = ExpenseRepository.update(rec.id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      // Emit notifications after persistence so failures here never
      // prevent the submit itself. NotificationService swallows errors.
      NotificationService.emitExpenseSubmitted(result.newRecord, chain, ctx);

      const detail = BudgetDetailRepository.findById(rec.budgetDetailId);
      const budget = detail ? BudgetRepository.findById(detail.budgetId) : null;
      const warnings = _softWarnings(result.newRecord, detail, budget);
      if (!attachments.length) {
        warnings.push({
          code: 'NO_RECEIPT',
          message: 'This expense has no receipts attached. Finance may reject on approval.',
        });
      }
      const skipped = chain.steps.filter(function (s) { return s.status === 'skipped'; });
      if (skipped.length) {
        warnings.push({
          code: 'AUTO_APPROVED_SELF',
          message: 'Auto-approved ' + skipped.length + ' step(s) where you are also the approver (' +
            skipped.map(function (s) { return s.role; }).join(', ') + ').',
        });
      }

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }), {
        warnings: warnings,
      });
    });
  }

  function approve(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Expense', payload.id);
      _assertIn(IN_CHAIN, rec.status, 'approve');

      const info = _chainOrSynthesize(rec);
      const updated = ApprovalService.advanceOnApprove(info.chain, ctx, payload.note || null);
      const status = ApprovalService.statusFor(updated);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
      };
      if (updated.terminal && updated.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
      }

      const result = ExpenseRepository.update(rec.id, patch, ctx);

      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      // Two notification branches:
      //   - Chain is complete → tell the requester (fully approved).
      //   - Chain has more steps → tell the next approver they're up.
      if (updated.terminal && updated.terminalReason === 'approved') {
        NotificationService.emitExpenseApproved(result.newRecord, updated, ctx);
      } else {
        NotificationService.emitExpenseStepAdvanced(result.newRecord, updated, ctx);
      }

      const detail = BudgetDetailRepository.findById(rec.budgetDetailId);
      const budget = detail ? BudgetRepository.findById(detail.budgetId) : null;
      return Response.ok(_expand(result.newRecord, { includeAttachments: true }), {
        warnings: _softWarnings(result.newRecord, detail, budget),
      });
    });
  }

  function reject(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    if (StringUtil.isBlank(payload.reason)) {
      throw ValidationError('A reason is required when rejecting an expense.', {
        reason: 'required',
      });
    }

    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Expense', payload.id);
      _assertIn(IN_CHAIN, rec.status, 'reject');

      const info = _chainOrSynthesize(rec);
      const reason = String(payload.reason).trim();
      const updated = ApprovalService.advanceOnReject(info.chain, ctx, reason);
      const status = ApprovalService.statusFor(updated);

      const note = '[Rejected on ' + DateUtil.nowIso() + '] ' + reason;
      const notes = (rec.notes || '') + (rec.notes ? '\n' : '') + note;

      const result = ExpenseRepository.update(rec.id, {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
        rejectedBy: ctx.userId,
        rejectedAt: DateUtil.nowIso(),
        rejectReason: reason,
        notes: notes,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REJECT,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitExpenseRejected(result.newRecord, updated, ctx, reason);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function revise(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Expense', payload.id);
      if (rec.status !== EXPENSE_STATUS.REJECTED) {
        throw StateTransitionError(rec.status, 'revise', 'Expense');
      }

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'expense', 'update', 'all')) {
        throw PermissionError('expense', 'revise');
      }

      // Clear the chain — a fresh submit will build a new one, giving
      // the requester a chance to edit the amount (which may re-route).
      const result = ExpenseRepository.update(rec.id, {
        status: EXPENSE_STATUS.DRAFT,
        approvalChain: '',
      }, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function pay(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    if (!_canPay(ctx)) throw PermissionError('expense', 'markPaid');

    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Expense', payload.id);
      _assertIn(PAYABLE, rec.status, 'pay');

      // First move the header to Paid, THEN apply realization — that way
      // if realization somehow fails, the header rollback is straightforward.
      const result = ExpenseRepository.update(rec.id, {
        status: EXPENSE_STATUS.PAID,
        paidBy: ctx.userId,
        paidAt: DateUtil.nowIso(),
        paymentReference: payload.paymentReference || '',
      }, ctx);

      try {
        _applyRealization(result.newRecord, 'add', ctx);
      } catch (e) {
        // Roll back header status if realization couldn't be applied.
        ExpenseRepository.update(rec.id, {
          status: EXPENSE_STATUS.APPROVED,
          paidBy: '',
          paidAt: '',
          paymentReference: '',
        }, ctx);
        throw e;
      }

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitExpensePaid(result.newRecord, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function remove(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Expense', payload.id);

      // Only Draft expenses can be deleted. Anything past Submitted needs
      // Reject-then-revise-then-delete-as-draft.
      if (rec.status !== EXPENSE_STATUS.DRAFT) {
        throw StateTransitionError(rec.status, 'deletable', 'Expense');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'expense', 'delete', 'all')) {
        throw PermissionError('expense', 'delete');
      }

      // Best-effort: trash any Drive receipts associated with this draft.
      const attachments = ExpenseAttachmentRepository.findByExpense(rec.id);
      attachments.forEach(function (a) {
        try {
          if (a.driveFileId) DriveHelper.trashFile(a.driveFileId);
          ExpenseAttachmentRepository.softDelete(a.id, ctx);
        } catch (_e) { /* best effort */ }
      });

      const removed = ExpenseRepository.softDelete(rec.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        oldValue: rec,
      }, ctx);

      return Response.ok({ id: removed.id, status: 'deleted' });
    });
  }

  // -------------------------------------------------------------------------
  // Attachments
  // -------------------------------------------------------------------------

  function attachReceipt(payload, ctx) {
    ExpenseValidator.validateUploadPayload(payload || {});

    return LockHelper.withLock(function () {
      const rec = ExpenseRepository.findById(payload.expenseId);
      if (!rec) throw NotFoundError('Expense', payload.expenseId);

      // Draft or any in-chain status can gain receipts (so a requester
      // can add a missing receipt after Finance kicks it back). Once
      // Approved/Paid the audit trail is locked.
      if (!EDITABLE[rec.status] && !IN_CHAIN[rec.status]) {
        throw StateTransitionError(rec.status, 'receipt-attachable', 'Expense');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'expense', 'update', 'all')) {
        throw PermissionError('expense', 'attachReceipt');
      }

      const project = ProjectRepository.findById(rec.projectId);
      let projectFolder = null;
      if (project && project.driveFolderId) {
        try { projectFolder = DriveApp.getFolderById(project.driveFolderId); }
        catch (_e) { projectFolder = null; }
      }
      const folder = DriveHelper.ensureExpenseFolder(projectFolder, rec.expenseNumber);

      const uploaded = DriveHelper.uploadBase64(folder, {
        filename: payload.filename,
        mimeType: payload.mimeType,
        dataBase64: payload.dataBase64,
      });

      const attachment = ExpenseAttachmentRepository.insert({
        expenseId: rec.id,
        driveFileId: uploaded.fileId,
        filename: uploaded.filename,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.size,
        thumbnailUrl: '',
        uploadedBy: ctx.userId,
        uploadedAt: DateUtil.nowIso(),
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        newValue: { attachmentAdded: attachment.filename },
      }, ctx);

      return Response.ok({
        id: attachment.id,
        driveFileId: attachment.driveFileId,
        filename: attachment.filename,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        uploadedAt: attachment.uploadedAt,
        url: uploaded.url,
      });
    });
  }

  function removeAttachment(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const attach = ExpenseAttachmentRepository.findById(payload.id);
      if (!attach) throw NotFoundError('ExpenseAttachment', payload.id);
      const rec = ExpenseRepository.findById(attach.expenseId);
      if (!rec) throw NotFoundError('Expense', attach.expenseId);

      if (!EDITABLE[rec.status] && !IN_CHAIN[rec.status]) {
        throw StateTransitionError(rec.status, 'receipt-detachable', 'Expense');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'expense', 'update', 'all')) {
        throw PermissionError('expense', 'removeAttachment');
      }

      try { if (attach.driveFileId) DriveHelper.trashFile(attach.driveFileId); } catch (_e) { /* best effort */ }
      ExpenseAttachmentRepository.softDelete(attach.id, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.EXPENSE,
        entityId: rec.id,
        newValue: { attachmentRemoved: attach.filename },
      }, ctx);

      return Response.ok({ id: attach.id, status: 'deleted' });
    });
  }

  return {
    list: list,
    get: get,
    upsert: upsert,
    submit: submit,
    approve: approve,
    reject: reject,
    revise: revise,
    pay: pay,
    remove: remove,
    attachReceipt: attachReceipt,
    removeAttachment: removeAttachment,
  };
})();
