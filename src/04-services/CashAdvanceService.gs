/**
 * CashAdvanceService (Phase 2b) — orchestrates the cash-advance lifecycle:
 *
 *   create/upsert → submit → approve/reject → disburse
 *   → submitSettlement → finalizeSettlement (optional linked Expense)
 *
 * Public surface:
 *   list, get, upsert, submit, approve, reject, revise, disburse,
 *   attachReceipt, removeAttachment, submitSettlement, finalizeSettlement,
 *   remove, listOutstanding
 *
 * Realization accounting:
 *   Advances move real money and therefore need to show up somewhere on
 *   the MA line — but they aren't yet a "realized expense" until settled.
 *   We model this as a separate `outstandingAdvanceAmount` field that
 *   BudgetService reads when computing MA remaining:
 *
 *     MA remaining = planned − realized − outstandingAdvances
 *
 *   Lifecycle side-effects on the MA line:
 *     Disbursed          → outstanding += amount
 *     Settled            → outstanding −= amount
 *                          realized    += actualAmount (up to advance)
 *                          overspend   → auto-drafted Expense on same MA
 *                                         (adds to realized on its own Paid)
 *
 * Backward-compat: not applicable — this is a green-field module.
 *
 * Soft warnings on submit/approve:
 *   - MA_OVER_BUDGET, MA_ON_UNAPPROVED_BUDGET, BUDGET_TOTAL_OVER
 *   - OUTSTANDING_ADVANCE_EXISTS (requester already has an open advance
 *     on this project — not a hard block, but Finance should know)
 *   - AUTO_APPROVED_SELF (PM = requester, chain skipped a step)
 */

const CashAdvanceService = (function () {

  // ---- state machine buckets ----
  const SUBMITTABLE = { Draft: true };
  // IN_CHAIN gates approve() + reject(). Must include every "Pending*"
  // status the chain can land on:
  //   PendingSupervisor  — Phase 3j Field Ops opening step.
  //   PendingPM          — General CA opening step.
  //   PendingOM          — Phase 3i co-PM substitution (co-PM projects
  //                        route the PM approval to OM instead).
  //   PendingFinance / PendingDirector — Finance & HoO tiers.
  const IN_CHAIN = {
    PendingSupervisor: true,
    PendingPM: true,
    PendingOM: true,
    PendingFinance: true,
    PendingDirector: true,
  };
  const DISBURSABLE = { Approved: true };
  const EDITABLE = { Draft: true };
  const SETTLEMENT_SUBMITTABLE = { Disbursed: true };
  const SETTLEMENT_FINALISABLE = { PendingSettlement: true };
  const REVISABLE = { Rejected: true };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function _assertIn(bag, from, action) {
    if (!bag[from]) throw StateTransitionError(from, action, 'CashAdvance');
  }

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

  function _softWarnings(advance, detail, budget, ctx) {
    const warnings = [];
    if (!detail || !budget) return warnings;

    const planned = Number(detail.plannedAmount) || 0;
    const realized = Number(detail.realizedAmount) || 0;
    const outstanding = Number(detail.outstandingAdvanceAmount) || 0;
    const amount = Number(advance.amount) || 0;
    const projected = realized + outstanding + amount;

    if (planned > 0 && projected > planned) {
      warnings.push({
        code: 'MA_OVER_BUDGET',
        message:
          detail.maCode + ' — this advance (' + FormatUtil.currency(amount) +
          ') would push realized+outstanding to ' + FormatUtil.currency(projected) +
          ', over the planned ' + FormatUtil.currency(planned) + '.',
        maCode: detail.maCode,
        planned: planned,
        realized: realized,
        outstanding: outstanding,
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

    // Requester already has an outstanding advance on this same project?
    // Not a block — finance may knowingly stack them for a large trip —
    // but the reviewer should see it.
    const openMine = CashAdvanceRepository.findByRequester(advance.requesterId || (ctx && ctx.userId))
      .filter(function (a) {
        return a.projectId === advance.projectId
          && (a.status === CASH_ADVANCE_STATUS.DISBURSED
              || a.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT)
          && a.id !== advance.id;
      });
    if (openMine.length) {
      warnings.push({
        code: 'OUTSTANDING_ADVANCE_EXISTS',
        message: 'This requester already has ' + openMine.length + ' outstanding advance(s) on this project. Consider settling those first.',
        openAdvanceIds: openMine.map(function (a) { return a.id; }),
      });
    }

    return warnings;
  }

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
    const o = opts || {};
    // Perf: only the detail view needs decorated approval chains,
    // RAB line items, Drive URLs, and the full audit-actor names.
    // The list view uses a "light" expansion — 3 lookups instead of
    // ~15-20 per row (project + category + requester name only).
    const isLight = !(o.includeAttachments || o.includeLinkedExpense
      || o.includeDetails || o.includeChain);

    const project = rec.projectId ? ProjectRepository.findById(rec.projectId) : null;
    const category = rec.categoryId ? BudgetCategoryRepository.findById(rec.categoryId) : null;
    const requester = _resolveUserDisplay(rec.requesterId);
    // Skip approver/rejecter/disburser/settler lookups in list view
    // (each is 2 sheet reads: User + Employee). The list template
    // doesn't render these anyway.
    const approver  = isLight ? { name: null, email: null } : _resolveUserDisplay(rec.approvedBy);
    const rejecter  = isLight ? { name: null, email: null } : _resolveUserDisplay(rec.rejectedBy);
    const disburser = isLight ? { name: null, email: null } : _resolveUserDisplay(rec.disbursedBy);
    const settler   = isLight ? { name: null, email: null } : _resolveUserDisplay(rec.settledBy);

    // Chain decoration resolves actor names for every step (2 reads
    // per step). Skipped in list mode — the row-level "Status" cell
    // uses only rec.status, not the chain.
    const chain = isLight ? null : ApprovalService.parse(rec.approvalChain);
    const decoratedChain = chain ? ApprovalService.decorate(chain) : null;
    // Phase 3k — decorate settlement chain for the detail view.
    const settlementChain = isLight ? null : ApprovalService.parse(rec.settlementApprovalChain);
    const decoratedSettlementChain = settlementChain
      ? ApprovalService.decorate(settlementChain) : null;

    // Derived overdue flag — computed on read, not stored. Phase 3k
    // extends this to include the SLA-based settlementDueDate.
    const now = Date.now();
    const dueTs = rec.expectedSettlementDate ? Date.parse(rec.expectedSettlementDate) : NaN;
    const slaDueTs = rec.settlementDueDate ? Date.parse(rec.settlementDueDate) : NaN;
    const isOverdue = (
      (!isNaN(dueTs) && rec.status === CASH_ADVANCE_STATUS.DISBURSED && dueTs < now)
      || (!isNaN(slaDueTs) && rec.status === CASH_ADVANCE_STATUS.DISBURSED && slaDueTs < now)
    );
    const daysToSlaDue = !isNaN(slaDueTs)
      ? Math.floor((slaDueTs - now) / (24 * 60 * 60 * 1000)) : null;

    const out = Object.assign({}, rec, {
      // Phase 3j — normalise type. Legacy rows have null type → General.
      type: rec.type || CASH_ADVANCE_TYPE.GENERAL,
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
      disbursedByName: disburser.name,
      disbursedByEmail: disburser.email,
      settledByName: settler.name,
      settledByEmail: settler.email,
      chain: decoratedChain,
      settlementChain: decoratedSettlementChain,
      settlementDaysToDue: daysToSlaDue,
      isOverdue: isOverdue,
    });

    // Phase 3j — attach RAB line items + Drive URLs for FieldOps
    // requests. Both are expensive (extra sheet fetch + Drive API
    // round-trip) so we only do them when the caller has asked for
    // detail-level data. List view skips these.
    if (out.type === CASH_ADVANCE_TYPE.FIELD_OPS && !isLight) {
      out.lineItems = CashAdvanceLineItemRepository.findByCashAdvance(rec.id).map(function (li) {
        return {
          id: li.id,
          category: li.category,
          detail: li.detail,
          amount: Number(li.amount) || 0,
          sortOrder: Number(li.sortOrder) || 0,
        };
      });
      if (rec.gmapScreenshotId) {
        try { out.gmapScreenshotUrl = DriveHelper.fileUrl(rec.gmapScreenshotId); } catch (_e) {}
      }
      if (rec.supportingDocId) {
        try { out.supportingDocUrl = DriveHelper.fileUrl(rec.supportingDocId); } catch (_e) {}
      }
    }

    if (opts && opts.includeAttachments) {
      const files = CashAdvanceAttachmentRepository.findByCashAdvance(rec.id);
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
    if (opts && opts.includeLinkedExpense && rec.linkedExpenseId) {
      const exp = ExpenseRepository.findById(rec.linkedExpenseId);
      if (exp) {
        out.linkedExpense = {
          id: exp.id,
          expenseNumber: exp.expenseNumber,
          amount: exp.amount,
          status: exp.status,
        };
      }
    }
    return out;
  }

  function _chainOrSynthesize(rec) {
    const existing = ApprovalService.parse(rec.approvalChain);
    if (existing) return { chain: existing, synthesized: false };
    const synth = ApprovalService.buildCashAdvanceChain(rec, rec.requesterId || 'system');
    return { chain: synth, synthesized: true };
  }

  /**
   * Mutate MA outstanding-advance amount by `delta` and cache-invalidate.
   * Positive delta = advance disbursed (add to outstanding).
   * Negative delta = advance settled or returned (subtract).
   */
  function _applyOutstanding(record, delta, ctx) {
    if (!delta || !record) return;
    const detail = BudgetDetailRepository.findById(record.budgetDetailId);
    if (!detail) return;
    const newOutstanding = Math.max(0, (Number(detail.outstandingAdvanceAmount) || 0) + delta);
    BudgetDetailRepository.update(detail.id, {
      outstandingAdvanceAmount: newOutstanding,
    }, ctx);
  }

  /**
   * Add `delta` to realized on the MA line and roll up on the Budget
   * header. Symmetric with ExpenseService._applyRealization so budgets
   * stay in a single accounting model.
   */
  function _applyRealization(record, delta, ctx) {
    if (!delta || !record) return;
    const detail = BudgetDetailRepository.findById(record.budgetDetailId);
    if (!detail) return;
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
    PermissionService.require(ctx, 'cashAdvance', 'read', 'own');
    let rows = CashAdvanceRepository.findAll();

    // Defense-in-depth: scope filter BEFORE payload filters.
    rows = ScopeService.scopeRows(rows, ctx, 'cashAdvance');

    if (payload) {
      if (payload.projectId) {
        rows = rows.filter(function (a) { return a.projectId === payload.projectId; });
      }
      if (payload.budgetDetailId) {
        rows = rows.filter(function (a) { return a.budgetDetailId === payload.budgetDetailId; });
      }
      if (payload.status) {
        rows = rows.filter(function (a) { return a.status === payload.status; });
      }
      if (payload.requesterId) {
        rows = rows.filter(function (a) { return a.requesterId === payload.requesterId; });
      }
      if (payload.mine === true) {
        rows = rows.filter(function (a) { return a.requesterId === ctx.userId; });
      }
      if (payload.awaitingMe === true) {
        rows = rows.filter(function (a) {
          if (!IN_CHAIN[a.status]) return false;
          const chain = ApprovalService.parse(a.approvalChain);
          if (!chain) return false;
          return ApprovalService.canActOnCurrent(chain, ctx);
        });
      }
      if (payload.overdue === true) {
        const now = Date.now();
        rows = rows.filter(function (a) {
          if (a.status !== CASH_ADVANCE_STATUS.DISBURSED) return false;
          const t = Date.parse(a.expectedSettlementDate);
          return !isNaN(t) && t < now;
        });
      }

      // Phase 2g — Advanced Filter builder. Applied after built-in
      // simple filters so the two compose with AND semantics.
      if (payload.advancedFilter) {
        rows = FilterEngine.apply(rows, payload.advancedFilter, 'cashAdvance');
      }
    }

    // Sort: chain-active first, then Disbursed/PendingSettlement, then
    // Draft, then terminal (Approved/Rejected/Settled). Newest first.
    // Phase 3i adds PendingOM (co-PM substitution), Phase 3j adds
    // PendingSupervisor (Field Ops opening step), Phase 3k adds the
    // two-step settlement review.
    const bucket = {
      PendingSupervisor: 0, PendingPM: 1, PendingOM: 2,
      PendingFinance: 3, PendingDirector: 4,
      Disbursed: 5,
      PendingSettlementSupervisor: 6, PendingSettlementOM: 7,
      PendingSettlement: 8,
      Draft: 9, Approved: 10, Rejected: 11, Settled: 12,
    };
    rows.sort(function (a, b) {
      const ba = bucket[a.status] != null ? bucket[a.status] : 9;
      const bb = bucket[b.status] != null ? bucket[b.status] : 9;
      if (ba !== bb) return ba - bb;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    return Response.ok(rows.map(function (r) { return _expand(r, {}); }));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'cashAdvance', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = CashAdvanceRepository.findById(payload.id);
    if (!rec) throw NotFoundError('CashAdvance', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'cashAdvance');
    return Response.ok(_expand(rec, { includeAttachments: true, includeLinkedExpense: true }));
  }

  function upsert(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'cashAdvance', 'create', 'own');
        CashAdvanceValidator.validateCreate(payload);
      } else {
        PermissionService.require(ctx, 'cashAdvance', 'update', 'own');
        CashAdvanceValidator.validateUpdate(payload);
      }

      const resolved = _resolveBudgetDetail(payload.projectId, payload.budgetDetailId);

      if (!isCreate) {
        const existing = CashAdvanceRepository.findById(payload.id);
        if (!existing) throw NotFoundError('CashAdvance', payload.id);
        if (!EDITABLE[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'CashAdvance');
        }
        if (existing.requesterId !== ctx.userId
          && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
          throw PermissionError('cashAdvance', 'update');
        }

        const patch = {
          projectId: payload.projectId,
          budgetId: resolved.budget.id,
          budgetDetailId: resolved.detail.id,
          categoryId: resolved.detail.categoryId,
          maCode: resolved.detail.maCode || '',
          amount: Number(payload.amount) || 0,
          currency: payload.currency || existing.currency || Config.DEFAULT_CURRENCY || 'IDR',
          purpose: payload.purpose || '',
          expectedSettlementDate: payload.expectedSettlementDate || existing.expectedSettlementDate,
          notes: payload.notes || '',
        };
        const result = CashAdvanceRepository.update(existing.id, patch, ctx);
        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.CASH_ADVANCE,
          entityId: existing.id,
          oldValue: existing,
          newValue: result.newRecord,
        }, ctx);

        return Response.ok(_expand(result.newRecord, { includeAttachments: true }), {
          warnings: _softWarnings(result.newRecord, resolved.detail, resolved.budget, ctx),
        });
      }

      const advanceNumber = IdGenerator.nextSequential('CASH_ADVANCE', 'CA-{year}-{seq:4}');
      const record = CashAdvanceRepository.insert({
        advanceNumber: advanceNumber,
        projectId: payload.projectId,
        budgetId: resolved.budget.id,
        budgetDetailId: resolved.detail.id,
        categoryId: resolved.detail.categoryId,
        maCode: resolved.detail.maCode || '',
        requesterId: ctx.userId,
        amount: Number(payload.amount) || 0,
        currency: payload.currency || Config.DEFAULT_CURRENCY || 'IDR',
        purpose: payload.purpose || '',
        expectedSettlementDate: payload.expectedSettlementDate,
        status: CASH_ADVANCE_STATUS.DRAFT,
        approvalChain: '',
        notes: payload.notes || '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: record.id,
        newValue: record,
      }, ctx);

      return Response.ok(_expand(record, { includeAttachments: true }), {
        warnings: _softWarnings(record, resolved.detail, resolved.budget, ctx),
      });
    });
  }

  // -----------------------------------------------------------------
  // Phase 3j — Field Ops Cash Advance
  // -----------------------------------------------------------------

  /**
   * Create or edit a Field Ops cash advance request.
   *
   * Unlike the general `upsert`, this one:
   *   - Does NOT require a budgetDetailId (field visits are often
   *     ticket-based, not project-budget-based). `projectId` is
   *     optional; when set, the approval chain resolves Supervisor/PM
   *     from that project's assignments.
   *   - Stores 20 extended metadata columns (site info, transport,
   *     bank account) directly on the CashAdvance row.
   *   - Persists RAB (Rincian Anggaran) child rows in one lock.
   *   - Auto-computes `amount` as the sum of active RAB rows.
   *
   * Returned record includes `lineItems[]` in the expand.
   */
  function upsertFieldOps(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'cashAdvance', 'create', 'own');
      } else {
        PermissionService.require(ctx, 'cashAdvance', 'update', 'own');
      }

      // Line items must total to > 0.
      const rawItems = Array.isArray(payload.lineItems) ? payload.lineItems : [];
      const cleanItems = rawItems
        .map(function (it) {
          return {
            category: String((it && it.category) || '').trim(),
            detail: String((it && it.detail) || '').trim().substring(0, 500),
            amount: Math.max(0, Number(it && it.amount) || 0),
          };
        })
        .filter(function (it) { return it.amount > 0; });

      if (cleanItems.length === 0) {
        throw ValidationError('At least one RAB line item with a positive amount is required.',
          { lineItems: 'Empty' });
      }
      const totalAmount = cleanItems.reduce(function (s, it) { return s + it.amount; }, 0);

      // Mandatory field-ops fields — enforce here rather than push all
      // rules through the generic CashAdvanceValidator (this sub-type
      // has a different required-field footprint.)
      //
      // projectId + budgetDetailId are BOTH required because a field
      // visit must charge against a specific MA line so it flows into
      // the project's realization + outstanding-advance ledger, same
      // as a General cash advance.
      const requiredFields = {
        projectId:      payload.projectId,
        budgetDetailId: payload.budgetDetailId,
        ticketRef:      payload.ticketRef,
        justification:  payload.justification,
        destination:    payload.destination,
        picName:        payload.picName,
        vehicleType:    payload.vehicleType,
        bankAccountName: payload.bankAccountName,
        bankName:       payload.bankName,
        bankAccountNumber: payload.bankAccountNumber,
      };
      const missing = {};
      Object.keys(requiredFields).forEach(function (k) {
        if (!requiredFields[k] || !String(requiredFields[k]).trim()) missing[k] = 'Required.';
      });
      if (Object.keys(missing).length > 0) {
        throw ValidationError('Missing required Field Ops fields.', missing);
      }

      // Phase 3j — defense-in-depth for "Unit Pengaju".
      //
      // The UI dropdown already filters units based on caller role,
      // but a malicious/mis-configured client could still POST an
      // arbitrary departmentId. Reject up-front if the value isn't
      // in the caller's allowed set. `allowedUnitIdsFor` returns
      // null for callers with `department:read:all` (unrestricted).
      if (payload.unitPengajuId) {
        const allowedUnits = DepartmentService.allowedUnitIdsFor(ctx);
        if (allowedUnits !== null
          && allowedUnits.indexOf(payload.unitPengajuId) === -1) {
          throw PermissionError('department', 'read');
        }
      }

      // Resolve the MA line and validate it belongs to the selected
      // project. Sets budgetId + categoryId + maCode so disburse /
      // settle updates outstandingAdvanceAmount + realizedAmount for
      // this MA — no code paths outside upsertFieldOps needed.
      const resolved = _resolveBudgetDetail(payload.projectId, payload.budgetDetailId);

      const patchCore = {
        type: CASH_ADVANCE_TYPE.FIELD_OPS,
        projectId: payload.projectId,
        budgetId: resolved.budget.id,
        budgetDetailId: resolved.detail.id,
        categoryId: resolved.detail.categoryId,
        maCode: resolved.detail.maCode || '',
        amount: totalAmount,
        currency: payload.currency || Config.DEFAULT_CURRENCY || 'IDR',
        purpose: String(payload.purpose || payload.justification || '').substring(0, 500),
        expectedSettlementDate: payload.expectedSettlementDate || '',
        notes: payload.notes || '',
        // Extended metadata
        unitPengajuId: payload.unitPengajuId || '',
        // Cost Center on the intake form always maps to the MA's
        // owning budget category — auto-derived so the two never
        // diverge. Payload override is ignored on purpose.
        costCenterId: resolved.detail.categoryId || '',
        ticketRef: String(payload.ticketRef || '').trim().substring(0, 100),
        justification: payload.justification || '',
        clientCid: String(payload.clientCid || '').trim().substring(0, 200),
        areaRegional: String(payload.areaRegional || '').trim().substring(0, 100),
        destination: String(payload.destination || '').trim().substring(0, 300),
        picName: String(payload.picName || '').trim().substring(0, 100),
        picPhone: String(payload.picPhone || '').trim().substring(0, 30),
        btsKeyPickup: !!payload.btsKeyPickup,
        vehicleType: payload.vehicleType || '',
        distanceKm: Number(payload.distanceKm) || 0,
        gmapDuration: String(payload.gmapDuration || '').trim().substring(0, 30),
        driverPhone: String(payload.driverPhone || '').trim().substring(0, 30),
        gmapScreenshotId: payload.gmapScreenshotId || '',
        supportingDocId: payload.supportingDocId || '',
        bankAccountName: String(payload.bankAccountName || '').trim().substring(0, 100),
        bankName: String(payload.bankName || '').trim().substring(0, 50),
        bankAccountNumber: String(payload.bankAccountNumber || '').trim().substring(0, 50),
      };

      let record;
      if (isCreate) {
        const advanceNumber = IdGenerator.nextSequential('CASH_ADVANCE', 'CA-{year}-{seq:4}');
        record = CashAdvanceRepository.insert(Object.assign({}, patchCore, {
          advanceNumber: advanceNumber,
          requesterId: ctx.userId,
          status: CASH_ADVANCE_STATUS.DRAFT,
          approvalChain: '',
        }), ctx);
        // Handle inline uploads (base64) — done here so the fileIds
        // land on the row we just inserted.
        const uploadedGmap = _uploadFieldOpsAttachment(record, payload.gmapScreenshotFile, 'gmap');
        const uploadedSupport = _uploadFieldOpsAttachment(record, payload.supportingDocFile, 'memo');
        if (uploadedGmap || uploadedSupport) {
          const uploadPatch = {};
          if (uploadedGmap) uploadPatch.gmapScreenshotId = uploadedGmap;
          if (uploadedSupport) uploadPatch.supportingDocId = uploadedSupport;
          const uploadResult = CashAdvanceRepository.update(record.id, uploadPatch, ctx);
          record = uploadResult.newRecord;
        }
        AuditService.log({
          action: AUDIT_ACTION.CREATE,
          module: AUDIT_MODULE.CASH_ADVANCE,
          entityId: record.id,
          newValue: record,
        }, ctx);
      } else {
        const existing = CashAdvanceRepository.findById(payload.id);
        if (!existing) throw NotFoundError('CashAdvance', payload.id);
        if (!EDITABLE[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'CashAdvance');
        }
        if (existing.requesterId !== ctx.userId
          && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
          throw PermissionError('cashAdvance', 'update');
        }
        const result = CashAdvanceRepository.update(existing.id, patchCore, ctx);
        record = result.newRecord;
        // Optional replacement uploads on edit.
        const uploadedGmap = _uploadFieldOpsAttachment(record, payload.gmapScreenshotFile, 'gmap');
        const uploadedSupport = _uploadFieldOpsAttachment(record, payload.supportingDocFile, 'memo');
        if (uploadedGmap || uploadedSupport) {
          const uploadPatch = {};
          if (uploadedGmap) uploadPatch.gmapScreenshotId = uploadedGmap;
          if (uploadedSupport) uploadPatch.supportingDocId = uploadedSupport;
          const uploadResult = CashAdvanceRepository.update(record.id, uploadPatch, ctx);
          record = uploadResult.newRecord;
        }
        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.CASH_ADVANCE,
          entityId: existing.id,
          oldValue: existing,
          newValue: record,
        }, ctx);
      }

      // Replace RAB line items with the fresh set (bulk-replace is
      // simpler than diffing; child rows are Draft-only anyway).
      CashAdvanceLineItemRepository.replaceAll(record.id, cleanItems, ctx);

      // Surface MA balance / overrun warnings the way General CAs do.
      const warnings = _softWarnings(record, resolved.detail, resolved.budget, ctx);
      return Response.ok(_expand(record, { includeAttachments: true }), { warnings: warnings });
    });
  }

  /**
   * Upload a base64-encoded attachment to the Cash Advance folder and
   * return the Drive fileId. Silently returns null if `file` is falsy
   * or malformed — the caller decides whether the field is required.
   *
   * `tag` is a stem prefix used in the stored filename (gmap/memo).
   */
  function _uploadFieldOpsAttachment(record, file, tag) {
    if (!file || !file.dataBase64 || !file.filename) return null;
    try {
      const project = record.projectId ? ProjectRepository.findById(record.projectId) : null;
      let projectFolder = null;
      if (project && project.driveFolderId) {
        try { projectFolder = DriveApp.getFolderById(project.driveFolderId); }
        catch (_e) { projectFolder = null; }
      }
      const folder = DriveHelper.ensureCashAdvanceFolder(projectFolder, record.advanceNumber);
      const uploaded = DriveHelper.uploadBase64(folder, {
        filename: (tag || 'file') + '-' + file.filename,
        mimeType: file.mimeType || 'application/octet-stream',
        dataBase64: file.dataBase64,
      });
      return uploaded.fileId;
    } catch (e) {
      console.warn('_uploadFieldOpsAttachment failed (' + tag + '): ' + e.message);
      return null;
    }
  }

  function submit(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(SUBMITTABLE, rec.status, 'submit');

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
        throw PermissionError('cashAdvance', 'submit');
      }

      const chain = ApprovalService.buildCashAdvanceChain(rec, ctx.userId);
      const status = ApprovalService.cashAdvanceStatusFor(chain);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(chain),
        submittedAt: DateUtil.nowIso(),
      };
      if (chain.terminal && chain.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
      }

      const result = CashAdvanceRepository.update(rec.id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitCashAdvanceSubmitted(result.newRecord, chain, ctx);

      const detail = BudgetDetailRepository.findById(rec.budgetDetailId);
      const budget = detail ? BudgetRepository.findById(detail.budgetId) : null;
      const warnings = _softWarnings(result.newRecord, detail, budget, ctx);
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
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(IN_CHAIN, rec.status, 'approve');

      const info = _chainOrSynthesize(rec);
      const updated = ApprovalService.advanceOnApprove(info.chain, ctx, payload.note || null);
      const status = ApprovalService.cashAdvanceStatusFor(updated);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
      };
      if (updated.terminal && updated.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
      }

      const result = CashAdvanceRepository.update(rec.id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      if (updated.terminal && updated.terminalReason === 'approved') {
        NotificationService.emitCashAdvanceApproved(result.newRecord, updated, ctx);
      } else {
        NotificationService.emitCashAdvanceStepAdvanced(result.newRecord, updated, ctx);
      }

      const detail = BudgetDetailRepository.findById(rec.budgetDetailId);
      const budget = detail ? BudgetRepository.findById(detail.budgetId) : null;
      return Response.ok(_expand(result.newRecord, { includeAttachments: true }), {
        warnings: _softWarnings(result.newRecord, detail, budget, ctx),
      });
    });
  }

  function reject(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    if (StringUtil.isBlank(payload.reason)) {
      throw ValidationError('A reason is required when rejecting a cash advance.', {
        reason: 'required',
      });
    }

    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(IN_CHAIN, rec.status, 'reject');

      const info = _chainOrSynthesize(rec);
      const reason = String(payload.reason).trim();
      const updated = ApprovalService.advanceOnReject(info.chain, ctx, reason);
      const status = ApprovalService.cashAdvanceStatusFor(updated);

      const note = '[Rejected on ' + DateUtil.nowIso() + '] ' + reason;
      const notes = (rec.notes || '') + (rec.notes ? '\n' : '') + note;

      const result = CashAdvanceRepository.update(rec.id, {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
        rejectedBy: ctx.userId,
        rejectedAt: DateUtil.nowIso(),
        rejectReason: reason,
        notes: notes,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REJECT,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitCashAdvanceRejected(result.newRecord, updated, ctx, reason);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  function revise(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(REVISABLE, rec.status, 'revise');

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
        throw PermissionError('cashAdvance', 'revise');
      }

      const result = CashAdvanceRepository.update(rec.id, {
        status: CASH_ADVANCE_STATUS.DRAFT,
        approvalChain: '',
      }, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);
      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  /**
   * Finance records that the money has been paid out to the requester.
   * Transitions Approved → Disbursed and reserves the amount as
   * `outstandingAdvanceAmount` on the MA line so BudgetService knows.
   */
  function disburse(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    CashAdvanceValidator.validateDisburse(Object.assign({}, payload, { cashAdvanceId: payload.id }));
    if (!PermissionService.can(ctx, 'cashAdvance', 'disburse', 'all')) {
      throw PermissionError('cashAdvance', 'disburse');
    }

    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(DISBURSABLE, rec.status, 'disburse');

      // Phase 3k — set settlement SLA due date for Field Ops CAs so
      // the daily reminder sweep can locate stale, unsettled requests.
      const disbursedAtIso = DateUtil.nowIso();
      const isFieldOps = rec.type === CASH_ADVANCE_TYPE.FIELD_OPS;
      const slaDays = Number((Config.APPROVAL || {}).FIELD_OPS_SETTLEMENT_SLA_DAYS) || 10;
      let settlementDueDate = '';
      if (isFieldOps) {
        const due = new Date(disbursedAtIso);
        due.setDate(due.getDate() + slaDays);
        settlementDueDate = due.toISOString();
      }

      const result = CashAdvanceRepository.update(rec.id, {
        status: CASH_ADVANCE_STATUS.DISBURSED,
        disbursedBy: ctx.userId,
        disbursedAt: disbursedAtIso,
        paymentMethod: payload.paymentMethod,
        paymentReference: payload.paymentReference || '',
        settlementDueDate: settlementDueDate,
        settlementRemindersSent: isFieldOps ? '[]' : '',
      }, ctx);

      // Reserve the amount against the MA. If this fails, unwind status.
      try {
        _applyOutstanding(result.newRecord, +Number(rec.amount) || 0, ctx);
      } catch (e) {
        CashAdvanceRepository.update(rec.id, {
          status: CASH_ADVANCE_STATUS.APPROVED,
          disbursedBy: '',
          disbursedAt: '',
          paymentMethod: '',
          paymentReference: '',
        }, ctx);
        throw e;
      }

      AuditService.log({
        action: AUDIT_ACTION.DISBURSE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitCashAdvanceDisbursed(result.newRecord, ctx);

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  // -------------------------------------------------------------------------
  // Settlement — separate two-step (submit by requester, finalize by Finance)
  // -------------------------------------------------------------------------

  /**
   * Requester submits the settlement package: actual amount spent + any
   * receipts they've uploaded via `attachReceipt`. Moves Disbursed →
   * PendingSettlement. Finance takes it from there.
   */
  function submitSettlement(payload, ctx) {
    CashAdvanceValidator.validateSettlementSubmit(payload || {});
    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.cashAdvanceId);
      if (!rec) throw NotFoundError('CashAdvance', payload.cashAdvanceId);
      _assertIn(SETTLEMENT_SUBMITTABLE, rec.status, 'submitSettlement');

      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
        throw PermissionError('cashAdvance', 'submitSettlement');
      }

      const actual = Number(payload.actualAmount) || 0;
      const advance = Number(rec.amount) || 0;
      const excess = Math.max(0, advance - actual);
      const shortAmt = Math.max(0, actual - advance);

      const noteBits = [];
      if (rec.notes) noteBits.push(rec.notes);
      if (payload.notes) noteBits.push('[Settlement note] ' + payload.notes);
      const notes = noteBits.join('\n');

      // Phase 3k — Field Ops routes settlement through Supervisor + OM
      // before Finance. General CA keeps the direct-to-Finance flow.
      let nextStatus = CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
      let settlementChainJson = '';
      if (rec.type === CASH_ADVANCE_TYPE.FIELD_OPS) {
        const chain = ApprovalService.buildFieldOpsSettlementChain(rec, ctx.userId);
        nextStatus = ApprovalService.fieldOpsSettlementStatusFor(chain);
        settlementChainJson = ApprovalService.serialize(chain);
      }

      const result = CashAdvanceRepository.update(rec.id, {
        status: nextStatus,
        settlementApprovalChain: settlementChainJson,
        settlementSubmittedAt: DateUtil.nowIso(),
        settlementActualAmount: actual,
        settlementExcessAmount: excess,
        settlementShortAmount: shortAmt,
        notes: notes,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitCashAdvanceSettlementSubmitted(result.newRecord, ctx);

      // Warn if no receipts attached — Finance is likely to bounce it.
      const warnings = [];
      const attachments = CashAdvanceAttachmentRepository.findByCashAdvance(rec.id);
      if (!attachments.length) {
        warnings.push({
          code: 'NO_RECEIPT',
          message: 'This settlement has no receipts attached. Finance may reject on review.',
        });
      }
      return Response.ok(_expand(result.newRecord, { includeAttachments: true, includeLinkedExpense: true }), {
        warnings: warnings,
      });
    });
  }

  /**
   * Finance closes the settlement. Three cases:
   *   actual == advance  →  clean settle; realized += actual; outstanding -= advance
   *   actual < advance   →  Settled with excess = advance-actual
   *                          (employee returns that excess out-of-band);
   *                          realized += actual; outstanding -= advance
   *   actual > advance   →  Settled with short = actual-advance;
   *                          auto-draft a linked Expense for the overage
   *                          (Draft state, requester submits normally);
   *                          realized += advance; outstanding -= advance
   *                          (the linked Expense adds the delta to realized
   *                          on its own Paid — no double-counting).
   */
  function finalizeSettlement(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    if (!PermissionService.can(ctx, 'cashAdvance', 'settlement.finalize', 'all')) {
      throw PermissionError('cashAdvance', 'settlement.finalize');
    }

    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(SETTLEMENT_FINALISABLE, rec.status, 'finalizeSettlement');

      const advance = Number(rec.amount) || 0;
      const actual = Number(rec.settlementActualAmount) || 0;
      const excess = Number(rec.settlementExcessAmount) || 0;
      const shortAmt = Number(rec.settlementShortAmount) || 0;

      // Phase 3k — for Field Ops CAs with excess, refund receipt must
      // be logged first (recordExcessRefund) — Finance cannot close
      // the loop without seeing the money return.
      if (rec.type === CASH_ADVANCE_TYPE.FIELD_OPS
        && excess > 0
        && !(rec.excessRefundReference && String(rec.excessRefundReference).trim())) {
        throw ValidationError(
          'Excess refund reference belum dicatat. Panggil cashAdvance.recordExcessRefund dulu.',
          { excessRefundReference: 'Required before finalize when excess > 0.' }
        );
      }

      let linkedExpenseId = rec.linkedExpenseId || '';

      // When overage exists, draft a reimbursement Expense for the delta.
      // Kept in Draft so the requester can finalise their own submit.
      if (shortAmt > 0 && !linkedExpenseId) {
        try {
          const expenseNumber = IdGenerator.nextSequential('EXPENSE', 'EXP-{year}-{seq:4}');
          const linked = ExpenseRepository.insert({
            expenseNumber: expenseNumber,
            projectId: rec.projectId,
            budgetId: rec.budgetId,
            budgetDetailId: rec.budgetDetailId,
            categoryId: rec.categoryId,
            maCode: rec.maCode,
            requesterId: rec.requesterId,
            amount: shortAmt,
            currency: rec.currency,
            expenseDate: DateUtil.nowIso().substring(0, 10),
            description: 'Overspend reimbursement for cash advance ' + rec.advanceNumber,
            vendor: '',
            paymentMethod: PAYMENT_METHOD.REIMBURSEMENT,
            status: EXPENSE_STATUS.DRAFT,
            approvalChain: '',
            notes: 'Auto-created by CashAdvanceService for ' + rec.advanceNumber + '. Submit to reclaim the overspend.',
          }, ctx);
          linkedExpenseId = linked.id;
          AuditService.log({
            action: AUDIT_ACTION.CREATE,
            module: AUDIT_MODULE.EXPENSE,
            entityId: linked.id,
            newValue: linked,
          }, ctx);
        } catch (e) {
          console.warn('CashAdvanceService: failed to auto-draft reimbursement expense: ' + e.message);
          // Don't block the settlement; Finance can create it manually.
        }
      }

      const result = CashAdvanceRepository.update(rec.id, {
        status: CASH_ADVANCE_STATUS.SETTLED,
        settledBy: ctx.userId,
        settledAt: DateUtil.nowIso(),
        linkedExpenseId: linkedExpenseId,
      }, ctx);

      // Accounting: release outstanding, apply realized up to `advance`.
      try {
        _applyOutstanding(result.newRecord, -advance, ctx);
        // Cap realized at `advance` — the overage flows through the linked
        // Expense's own Paid, not through this path. This keeps realization
        // symmetric with how ExpenseService accounts things (one +delta per
        // paid expense).
        const realizedDelta = Math.min(actual, advance);
        _applyRealization(result.newRecord, +realizedDelta, ctx);
      } catch (e) {
        // Best-effort rollback: revert status. The linked Expense (if any)
        // is left in Draft, which the requester can decide to keep or drop.
        CashAdvanceRepository.update(rec.id, {
          status: CASH_ADVANCE_STATUS.PENDING_SETTLEMENT,
          settledBy: '',
          settledAt: '',
        }, ctx);
        throw e;
      }

      AuditService.log({
        action: AUDIT_ACTION.SETTLE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitCashAdvanceSettled(result.newRecord, ctx);

      const warnings = [];
      if (excess > 0) {
        warnings.push({
          code: 'SETTLEMENT_EXCESS',
          message: 'Employee should return ' + FormatUtil.currency(excess) + ' to the cash box.',
          amount: excess,
        });
      }
      if (shortAmt > 0 && linkedExpenseId) {
        warnings.push({
          code: 'SETTLEMENT_OVERSPEND',
          message: 'A reimbursement expense (' + FormatUtil.currency(shortAmt) + ') was drafted. The employee must submit it to complete the reimbursement.',
          amount: shortAmt,
          linkedExpenseId: linkedExpenseId,
        });
      }
      return Response.ok(_expand(result.newRecord, { includeAttachments: true, includeLinkedExpense: true }), {
        warnings: warnings,
      });
    });
  }

  function remove(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);

      if (rec.status !== CASH_ADVANCE_STATUS.DRAFT) {
        throw StateTransitionError(rec.status, 'deletable', 'CashAdvance');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'cashAdvance', 'delete', 'all')) {
        throw PermissionError('cashAdvance', 'delete');
      }

      const attachments = CashAdvanceAttachmentRepository.findByCashAdvance(rec.id);
      attachments.forEach(function (a) {
        try {
          if (a.driveFileId) DriveHelper.trashFile(a.driveFileId);
          CashAdvanceAttachmentRepository.softDelete(a.id, ctx);
        } catch (_e) { /* best effort */ }
      });

      const removed = CashAdvanceRepository.softDelete(rec.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.CASH_ADVANCE,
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
    CashAdvanceValidator.validateUploadPayload(payload || {});

    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.cashAdvanceId);
      if (!rec) throw NotFoundError('CashAdvance', payload.cashAdvanceId);

      // Receipts land during Disbursed (before submit) and PendingSettlement
      // (Finance may want to add supporting docs during review). Locked once
      // Settled.
      const canAttach =
        rec.status === CASH_ADVANCE_STATUS.DISBURSED ||
        rec.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
      if (!canAttach) {
        throw StateTransitionError(rec.status, 'receipt-attachable', 'CashAdvance');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
        throw PermissionError('cashAdvance', 'attachReceipt');
      }

      const project = ProjectRepository.findById(rec.projectId);
      let projectFolder = null;
      if (project && project.driveFolderId) {
        try { projectFolder = DriveApp.getFolderById(project.driveFolderId); }
        catch (_e) { projectFolder = null; }
      }
      const folder = DriveHelper.ensureCashAdvanceFolder(projectFolder, rec.advanceNumber);

      const uploaded = DriveHelper.uploadBase64(folder, {
        filename: payload.filename,
        mimeType: payload.mimeType,
        dataBase64: payload.dataBase64,
      });

      const attachment = CashAdvanceAttachmentRepository.insert({
        cashAdvanceId: rec.id,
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
        module: AUDIT_MODULE.CASH_ADVANCE,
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
      const attach = CashAdvanceAttachmentRepository.findById(payload.id);
      if (!attach) throw NotFoundError('CashAdvanceAttachment', payload.id);
      const rec = CashAdvanceRepository.findById(attach.cashAdvanceId);
      if (!rec) throw NotFoundError('CashAdvance', attach.cashAdvanceId);

      const canDetach =
        rec.status === CASH_ADVANCE_STATUS.DISBURSED ||
        rec.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
      if (!canDetach) {
        throw StateTransitionError(rec.status, 'receipt-detachable', 'CashAdvance');
      }
      if (rec.requesterId !== ctx.userId
        && !PermissionService.can(ctx, 'cashAdvance', 'update', 'all')) {
        throw PermissionError('cashAdvance', 'removeAttachment');
      }

      try { if (attach.driveFileId) DriveHelper.trashFile(attach.driveFileId); } catch (_e) { /* best effort */ }
      CashAdvanceAttachmentRepository.softDelete(attach.id, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        newValue: { attachmentRemoved: attach.filename },
      }, ctx);
      return Response.ok({ id: attach.id, status: 'deleted' });
    });
  }

  // -------------------------------------------------------------------------
  // Phase 3k — Settlement approval (Supervisor + OM) + refund + reminder
  // -------------------------------------------------------------------------

  const SETTLEMENT_REVIEWABLE = {
    PendingSettlementSupervisor: true,
    PendingSettlementOM: true,
  };

  function _requireSettlementActor(ctx, chain) {
    if (!ApprovalService.canActOnCurrent(chain, ctx)) {
      throw PermissionError('cashAdvance', 'approveSettlement');
    }
  }

  /**
   * Supervisor / OM approves the evidence packet on a FieldOps CA that
   * has been submit-settled. Advances the chain; when both steps
   * approve, status flips to PendingSettlement (Finance's inbox).
   */
  function approveSettlement(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(SETTLEMENT_REVIEWABLE, rec.status, 'approveSettlement');
      const chain = ApprovalService.parse(rec.settlementApprovalChain);
      if (!chain) throw ValidationError('Settlement approval chain missing.');
      _requireSettlementActor(ctx, chain);

      const advanced = ApprovalService.advanceOnApprove(chain, ctx.userId, payload.comment || '');
      const nextStatus = ApprovalService.fieldOpsSettlementStatusFor(advanced);

      const result = CashAdvanceRepository.update(rec.id, {
        status: nextStatus,
        settlementApprovalChain: ApprovalService.serialize(advanced),
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.APPROVE_SETTLEMENT,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      try {
        NotificationService.emitCashAdvanceSettlementDecision(result.newRecord, {
          decision: 'approved', chain: advanced, actorId: ctx.userId,
        }, ctx);
      } catch (_e) { /* best-effort */ }

      return Response.ok(_expand(result.newRecord, {
        includeAttachments: true, includeLinkedExpense: true,
      }));
    });
  }

  /**
   * Supervisor / OM rejects the evidence — sends the CA back to
   * Disbursed so the employee can re-upload receipts / correct the
   * actualAmount and re-submit.
   */
  function rejectSettlement(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    if (!payload.reason || !String(payload.reason).trim()) {
      throw ValidationError('A reason is required to reject a settlement.', { reason: 'Required.' });
    }
    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      _assertIn(SETTLEMENT_REVIEWABLE, rec.status, 'rejectSettlement');
      const chain = ApprovalService.parse(rec.settlementApprovalChain);
      if (!chain) throw ValidationError('Settlement approval chain missing.');
      _requireSettlementActor(ctx, chain);

      const result = CashAdvanceRepository.update(rec.id, {
        status: CASH_ADVANCE_STATUS.DISBURSED,
        settlementApprovalChain: '',
        settlementSubmittedAt: '',
        // Keep the actual/excess/short amounts so the employee can see
        // what they entered on the previous attempt; they get
        // overwritten on the next submitSettlement.
        notes: (rec.notes || '') + '\n[Settlement rejected by ' + ctx.userId + '] ' + String(payload.reason).trim(),
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REJECT_SETTLEMENT,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      try {
        NotificationService.emitCashAdvanceSettlementDecision(result.newRecord, {
          decision: 'rejected', reason: String(payload.reason).trim(), actorId: ctx.userId,
        }, ctx);
      } catch (_e) { /* best-effort */ }

      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  /**
   * Finance logs the incoming refund from the employee (bank ref +
   * date). This is the pre-condition before `finalizeSettlement` can
   * close a CA that has excess > 0 — otherwise Finance would close
   * the loop without seeing the money come back.
   */
  function recordExcessRefund(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const ref = String(payload.reference || '').trim();
    if (!ref) throw ValidationError('reference is required.', { reference: 'Required.' });
    if (!PermissionService.can(ctx, 'cashAdvance', 'refund.record', 'all')) {
      throw PermissionError('cashAdvance', 'refund.record');
    }
    return LockHelper.withLock(function () {
      const rec = CashAdvanceRepository.findById(payload.id);
      if (!rec) throw NotFoundError('CashAdvance', payload.id);
      const excess = Number(rec.settlementExcessAmount) || 0;
      if (excess <= 0) {
        throw ValidationError('This settlement has no excess to refund.');
      }
      const result = CashAdvanceRepository.update(rec.id, {
        excessRefundReference: ref.substring(0, 200),
        excessRefundedAt: DateUtil.nowIso(),
        excessRefundedBy: ctx.userId,
      }, ctx);
      AuditService.log({
        action: AUDIT_ACTION.RECORD_REFUND,
        module: AUDIT_MODULE.CASH_ADVANCE,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);
      return Response.ok(_expand(result.newRecord, { includeAttachments: true }));
    });
  }

  /**
   * Scheduled worker — sweeps all Disbursed FieldOps CAs and sends
   * SLA reminders at the offsets configured in
   * Config.APPROVAL.FIELD_OPS_SETTLEMENT_REMINDERS
   * (defaults [-3, 0, 1, 3, 7] where negatives are pre-due warnings
   * and positives are overdue nags).
   *
   * Idempotent — the array `settlementRemindersSent` on the CA row
   * tracks which offsets have already been dispatched, so re-running
   * the sweep on the same day is a no-op.
   *
   * Returns {scanned, reminded, errors} for logging.
   */
  function runSettlementReminderSweep() {
    const offsets = (Config.APPROVAL && Config.APPROVAL.FIELD_OPS_SETTLEMENT_REMINDERS)
      || [-3, 0, 1, 3, 7];
    const scanned = { total: 0, reminded: 0, errors: [] };
    const nowMs = Date.now();
    const rows = CashAdvanceRepository.findAll({ includeDeleted: false });
    rows.forEach(function (rec) {
      try {
        if (!rec || rec.type !== CASH_ADVANCE_TYPE.FIELD_OPS) return;
        if (rec.status !== CASH_ADVANCE_STATUS.DISBURSED) return;
        if (!rec.settlementDueDate) return;
        scanned.total++;

        const dueMs = Date.parse(rec.settlementDueDate);
        if (isNaN(dueMs)) return;
        const daysFromDue = Math.floor((nowMs - dueMs) / (24 * 60 * 60 * 1000));

        // Find the highest offset ≤ daysFromDue that has NOT been sent.
        const sent = _parseRemindersSent(rec.settlementRemindersSent);
        let dispatchOffset = null;
        offsets.slice().sort(function (a, b) { return a - b; }).forEach(function (off) {
          if (daysFromDue >= off && sent.indexOf(off) === -1) dispatchOffset = off;
        });
        if (dispatchOffset === null) return;

        NotificationService.emitCashAdvanceSettlementReminder(rec, {
          daysFromDue: daysFromDue, offset: dispatchOffset,
        }, { userId: 'system' });

        sent.push(dispatchOffset);
        CashAdvanceRepository.update(rec.id, {
          settlementRemindersSent: JSON.stringify(sent),
        }, { userId: 'system' });

        AuditService.log({
          action: AUDIT_ACTION.REMIND,
          module: AUDIT_MODULE.CASH_ADVANCE,
          entityId: rec.id,
          newValue: { offset: dispatchOffset, daysFromDue: daysFromDue },
        }, { userId: 'system' });

        scanned.reminded++;
      } catch (e) {
        scanned.errors.push({ id: rec && rec.id, error: String(e && e.message ? e.message : e) });
      }
    });
    console.log('runSettlementReminderSweep: ' + JSON.stringify(scanned));
    return scanned;
  }

  function _parseRemindersSent(json) {
    if (!json) return [];
    try {
      const arr = JSON.parse(String(json));
      return Array.isArray(arr) ? arr.map(Number) : [];
    } catch (_e) { return []; }
  }

  // -------------------------------------------------------------------------
  // Utilities used by DashboardService / ReminderService
  // -------------------------------------------------------------------------

  function listOutstanding(_payload, ctx) {
    PermissionService.require(ctx, 'cashAdvance', 'read', 'own');
    const rows = CashAdvanceRepository.findOutstanding();
    return Response.ok(rows.map(function (r) { return _expand(r, {}); }));
  }

  return {
    list: list,
    get: get,
    upsert: upsert,
    upsertFieldOps: upsertFieldOps,
    submit: submit,
    approve: approve,
    reject: reject,
    revise: revise,
    disburse: disburse,
    attachReceipt: attachReceipt,
    removeAttachment: removeAttachment,
    submitSettlement: submitSettlement,
    approveSettlement: approveSettlement,
    rejectSettlement: rejectSettlement,
    recordExcessRefund: recordExcessRefund,
    runSettlementReminderSweep: runSettlementReminderSweep,
    finalizeSettlement: finalizeSettlement,
    remove: remove,
    listOutstanding: listOutstanding,
  };
})();
