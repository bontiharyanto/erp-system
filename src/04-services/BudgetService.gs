/**
 * BudgetService — orchestrates Budget headers + BudgetDetail line items.
 *
 * Public surface:
 *   list, get, upsert, submit, approve, reject, revise, remove
 *
 * upsert() is the single "create or update the whole grid" entry point:
 *   - If no (projectId, fiscalYear) budget exists → create header + details
 *   - If one exists AND status ∈ {Draft, Revised} → diff details:
 *       existing categoryId ∩ payload  → update plannedAmount/notes
 *       existing categoryId − payload  → soft-delete detail
 *       payload categoryId − existing  → insert detail
 *   - If existing status ∈ {Submitted, Approved, Rejected} → refuse; caller
 *     must revise() (Rejected → Draft) or reject cycle first
 *
 * Status transitions:
 *   Draft     → Submitted (submit action, owner)
 *   Revised   → Submitted (submit action, owner)
 *   Submitted → Approved  (approve action, Finance or Director)
 *   Submitted → Rejected  (reject action, Finance or Director, with reason)
 *   Rejected  → Revised   (revise action, owner) — becomes editable again
 *
 * Soft warnings on submit/upsert (surfaced via response.meta.warnings, do
 * not throw):
 *   - OVER_DIRECTOR_THRESHOLD — totalPlanned exceeds
 *     Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD; Director sign-off should
 *     be secured out-of-band until the multi-step approval engine lands
 *     in Phase 1e-β
 *   - CATEGORY_HEAVY — a single category exceeds 80% of the total
 *   - EMPTY_CATEGORY — a detail with plannedAmount = 0 (probably an
 *     accidental keep-alive)
 *
 * All mutations acquire LockHelper.withLock and emit AuditService entries.
 * Approvals & rejections use AUDIT_ACTION.APPROVE / REJECT so they show
 * as distinct events in the audit trail (not "UPDATE").
 */

const BudgetService = (function () {
  const HEADER_TRANSITIONS = {
    Draft: ['Submitted'],
    Revised: ['Submitted'],
    Submitted: ['Approved', 'Rejected'],
    Approved: [],
    Rejected: ['Revised'],
  };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function _assertProjectExists(projectId) {
    if (!ProjectRepository.findById(projectId)) {
      throw ValidationError('Invalid project.', { projectId: 'Project does not exist.' });
    }
  }

  function _assertCategoriesExist(details) {
    if (!details || !details.length) return;
    const seen = {};
    details.forEach(function (d) {
      if (seen[d.categoryId]) return;
      seen[d.categoryId] = true;
      const cat = BudgetCategoryRepository.findById(d.categoryId);
      if (!cat) {
        throw ValidationError('Invalid budget category.', {
          categoryId: 'Category "' + d.categoryId + '" does not exist.',
        });
      }
    });
  }

  function _isEditable(status) {
    return status === BUDGET_STATUS.DRAFT || status === BUDGET_STATUS.REVISED;
  }

  function _assertTransition(from, to) {
    const allowed = HEADER_TRANSITIONS[from] || [];
    if (allowed.indexOf(to) === -1) {
      throw StateTransitionError(from, to, 'Budget');
    }
  }

  function _sumPlanned(details) {
    return details.reduce(function (s, d) { return s + (Number(d.plannedAmount) || 0); }, 0);
  }

  // -------------------------------------------------------------------------
  // MA (Mata Anggaran) — auto-assigned budget line codes, project-scoped.
  //
  // Rules:
  //   - Codes are unique WITHIN a project across ALL fiscal years.
  //   - The same category on the same project always gets the same code
  //     (e.g. SALARY stays MA-01 across FY2026 + FY2027 for that project).
  //   - Sequence never gets reused; when a new category is added, we pick
  //     max(existing sequence numbers for this project) + 1.
  //   - Existing details keep their code on update; only NEW categories
  //     for the project get a fresh assignment.
  // -------------------------------------------------------------------------

  const MA_PREFIX = 'MA-';
  const MA_PATTERN = /^MA-(\d+)$/;

  function _formatMaCode(seq) {
    return MA_PREFIX + (seq < 10 ? '0' + seq : String(seq));
  }

  function _parseMaSequence(code) {
    if (!code) return 0;
    const m = MA_PATTERN.exec(String(code).trim().toUpperCase());
    return m ? Number(m[1]) : 0;
  }

  /**
   * Build a project-wide MA map by scanning every budget for this project.
   * Returns { byCategory: {categoryId: maCode}, maxSequence: number }.
   */
  function _projectMaState(projectId, excludeBudgetId) {
    const budgets = BudgetRepository.findByProject(projectId);
    const budgetIds = budgets
      .map(function (b) { return b.id; })
      .filter(function (id) { return id !== excludeBudgetId; });
    const otherDetails = budgetIds.length
      ? BudgetDetailRepository.findByBudgetIds(budgetIds)
      : [];
    const byCategory = {};
    let maxSequence = 0;
    otherDetails.forEach(function (d) {
      const seq = _parseMaSequence(d.maCode);
      if (!seq) return;
      if (seq > maxSequence) maxSequence = seq;
      // Preserve the FIRST assignment we saw — chronological order
      // ("Approved earlier" wins). Since insertion order = row order in
      // the sheet, iterating in-order gives us the earliest.
      if (!byCategory[d.categoryId]) {
        byCategory[d.categoryId] = d.maCode;
      }
    });
    return { byCategory: byCategory, maxSequence: maxSequence };
  }

  /**
   * Resolve or assign MA codes for a list of details on a single budget.
   * `existingByCategory` are the details already stored on THIS budget
   * (used so a category being re-saved keeps its existing MA — even if
   * that MA doesn't yet appear in another budget of the project). Any
   * newly added category picks up its code from the project-wide map
   * or gets the next fresh sequence number.
   *
   * Returns a new array of detail records with `maCode` populated on
   * every entry. Also returns the updated maxSequence so bulk inserts
   * that add multiple new categories in one shot stay unique.
   */
  function _assignMaCodes(projectId, incoming, existingByCategory, currentBudgetId) {
    const state = _projectMaState(projectId, currentBudgetId);
    let seq = state.maxSequence;

    // Fold in codes already assigned on the current budget so we reuse
    // them across the current save (e.g. edits that keep a category).
    const merged = Object.assign({}, state.byCategory);
    Object.keys(existingByCategory || {}).forEach(function (catId) {
      const d = existingByCategory[catId];
      if (d && d.maCode && !merged[catId]) merged[catId] = d.maCode;
      const s = _parseMaSequence(d && d.maCode);
      if (s > seq) seq = s;
    });

    return incoming.map(function (d) {
      let code = d.maCode || merged[d.categoryId];
      if (!code) {
        seq += 1;
        code = _formatMaCode(seq);
        merged[d.categoryId] = code;
      }
      return Object.assign({}, d, { maCode: code });
    });
  }

  function _softWarnings(totalPlanned, details) {
    const warnings = [];
    if (totalPlanned > Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD) {
      warnings.push({
        code: 'OVER_DIRECTOR_THRESHOLD',
        message: 'Total planned (' + FormatUtil.currency(totalPlanned) +
          ') exceeds the Director approval threshold (' +
          FormatUtil.currency(Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD) +
          '). Director sign-off is expected before this budget is treated as final.',
        totalPlanned: totalPlanned,
        threshold: Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD,
      });
    }
    if (totalPlanned > 0 && details.length) {
      const heavy = details.filter(function (d) {
        return Number(d.plannedAmount) > totalPlanned * 0.8;
      });
      if (heavy.length) {
        warnings.push({
          code: 'CATEGORY_HEAVY',
          message: 'One category takes more than 80% of the total budget. Consider splitting or double-checking the allocation.',
          categoryIds: heavy.map(function (d) { return d.categoryId; }),
        });
      }
    }
    const empties = details.filter(function (d) { return Number(d.plannedAmount) === 0; });
    if (empties.length) {
      warnings.push({
        code: 'EMPTY_CATEGORY',
        message: empties.length + ' line item(s) have a planned amount of 0 — remove them if not needed.',
        categoryIds: empties.map(function (d) { return d.categoryId; }),
      });
    }
    return warnings;
  }

  function _expand(header, opts) {
    if (!header) return header;
    const project = header.projectId ? ProjectRepository.findById(header.projectId) : null;
    // approvedBy stores a Users.id (see ctx.userId). Resolve User → Employee
    // for a display name; fall back to the email if the employee link is missing.
    let approverName = null;
    let approverEmail = null;
    if (header.approvedBy) {
      const user = UserRepository.findById(header.approvedBy);
      if (user) {
        approverEmail = user.email || null;
        const emp = user.employeeId ? EmployeeRepository.findById(user.employeeId) : null;
        if (emp) approverName = [emp.firstName, emp.lastName].filter(Boolean).join(' ');
      }
    }
    const chain = ApprovalService.parse(header.approvalChain);
    const out = Object.assign({}, header, {
      projectName: project ? project.name : null,
      projectNumber: project ? project.projectNumber : null,
      clientId: project ? project.clientId : null,
      approvedByName: approverName || approverEmail || null,
      approvedByEmail: approverEmail,
      chain: chain ? ApprovalService.decorate(chain) : null,
    });
    if (opts && opts.includeDetails) {
      const details = BudgetDetailRepository.findByBudget(header.id);
      const categories = BudgetCategoryRepository.findAll();
      const catMap = {};
      categories.forEach(function (c) { catMap[c.id] = c; });
      out.details = details.map(function (d) {
        const c = catMap[d.categoryId];
        return Object.assign({}, d, {
          categoryCode: c ? c.code : null,
          categoryName: c ? c.name : null,
        });
      }).sort(function (a, b) {
        return String(a.categoryCode || '').localeCompare(String(b.categoryCode || ''));
      });
    }
    return out;
  }

  function _writeDetails(budgetId, projectId, incoming, existing, ctx) {
    const existingByCategory = {};
    existing.forEach(function (d) { existingByCategory[d.categoryId] = d; });

    // Assign MA codes up-front so both updates + inserts land with the
    // correct value in a single pass.
    const withMa = _assignMaCodes(projectId, incoming, existingByCategory, budgetId);

    const seen = {};
    const toInsert = [];

    withMa.forEach(function (d) {
      seen[d.categoryId] = true;
      const existingDetail = existingByCategory[d.categoryId];
      const planned = Number(d.plannedAmount) || 0;
      if (existingDetail) {
        const realized = Number(existingDetail.realizedAmount) || 0;
        const patch = {
          plannedAmount: planned,
          remainingAmount: planned - realized,
          notes: d.notes || '',
        };
        // Backfill MA on rows that pre-date the maCode column.
        if (!existingDetail.maCode && d.maCode) patch.maCode = d.maCode;
        BudgetDetailRepository.update(existingDetail.id, patch, ctx);
      } else {
        toInsert.push({
          budgetId: budgetId,
          categoryId: d.categoryId,
          maCode: d.maCode,
          plannedAmount: planned,
          realizedAmount: 0,
          remainingAmount: planned,
          notes: d.notes || '',
        });
      }
    });

    // Soft-delete rows the caller dropped from the grid.
    existing.forEach(function (d) {
      if (!seen[d.categoryId]) {
        BudgetDetailRepository.softDelete(d.id, ctx);
      }
    });

    if (toInsert.length) {
      BudgetDetailRepository.insertMany(toInsert, ctx);
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function list(payload, ctx) {
    PermissionService.require(ctx, 'budget', 'read', 'own');
    let rows = BudgetRepository.findAll();

    // Defense-in-depth: budgets are visible only for projects the
    // caller can see (scope-agnostic — 'team' and 'own' resolve to
    // the same "your projects" set for budget).
    rows = ScopeService.scopeRows(rows, ctx, 'budget');

    if (payload) {
      if (payload.projectId) rows = rows.filter(function (b) { return b.projectId === payload.projectId; });
      if (payload.fiscalYear) {
        const yr = Number(payload.fiscalYear);
        rows = rows.filter(function (b) { return Number(b.fiscalYear) === yr; });
      }
      if (payload.status) rows = rows.filter(function (b) { return b.status === payload.status; });
      if (payload.awaitingMe === true) {
        rows = rows.filter(function (b) {
          if (b.status !== BUDGET_STATUS.SUBMITTED) return false;
          const chain = ApprovalService.parse(b.approvalChain);
          if (!chain) {
            const synth = ApprovalService.buildBudgetChain(b, b.createdBy || 'system');
            return ApprovalService.canActOnCurrent(synth, ctx);
          }
          return ApprovalService.canActOnCurrent(chain, ctx);
        });
      }
    }

    rows.sort(function (a, b) {
      const yb = Number(b.fiscalYear) - Number(a.fiscalYear);
      if (yb !== 0) return yb;
      // Same year — Draft/Submitted first (need attention), then Approved.
      const bucket = { Submitted: 0, Draft: 1, Revised: 2, Rejected: 3, Approved: 4 };
      const ba = bucket[a.status] != null ? bucket[a.status] : 5;
      const bb = bucket[b.status] != null ? bucket[b.status] : 5;
      return ba - bb;
    });

    return Response.ok(rows.map(function (r) { return _expand(r, {}); }));
  }

  function get(payload, ctx) {
    PermissionService.require(ctx, 'budget', 'read', 'own');
    if (!payload || !payload.id) throw ValidationError('id is required.');
    const rec = BudgetRepository.findById(payload.id);
    if (!rec) throw NotFoundError('Budget', payload.id);
    ScopeService.requireRowVisible(rec, ctx, 'budget');
    return Response.ok(_expand(rec, { includeDetails: true }));
  }

  function upsert(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');
    BudgetValidator.validateCreate(payload);
    _assertProjectExists(payload.projectId);
    _assertCategoriesExist(payload.details);

    return LockHelper.withLock(function () {
      const existing = BudgetRepository.findByProjectAndYear(payload.projectId, payload.fiscalYear);
      const totalPlanned = _sumPlanned(payload.details);

      if (existing) {
        if (!_isEditable(existing.status)) {
          throw StateTransitionError(existing.status, 'editable', 'Budget');
        }
        PermissionService.require(ctx, 'budget', 'update', 'own');

        const detailsBefore = BudgetDetailRepository.findByBudget(existing.id);
        _writeDetails(existing.id, existing.projectId, payload.details, detailsBefore, ctx);

        const updated = BudgetRepository.update(existing.id, {
          totalPlanned: totalPlanned,
          notes: payload.notes || existing.notes || '',
        }, ctx);

        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.BUDGET,
          entityId: existing.id,
          oldValue: existing,
          newValue: updated.newRecord,
        }, ctx);

        const fresh = _expand(updated.newRecord, { includeDetails: true });
        return Response.ok(fresh, { warnings: _softWarnings(totalPlanned, payload.details) });
      }

      PermissionService.require(ctx, 'budget', 'create', 'own');
      const header = BudgetRepository.insert({
        projectId: payload.projectId,
        fiscalYear: payload.fiscalYear,
        totalPlanned: totalPlanned,
        totalRealized: 0,
        status: BUDGET_STATUS.DRAFT,
        notes: payload.notes || '',
      }, ctx);

      // Assign MA codes by reconciling against every OTHER budget for
      // this project (this new budget has no details yet, so pass an
      // empty existing map).
      const detailsWithMa = _assignMaCodes(payload.projectId, payload.details, {}, header.id);

      BudgetDetailRepository.insertMany(detailsWithMa.map(function (d) {
        return {
          budgetId: header.id,
          categoryId: d.categoryId,
          maCode: d.maCode,
          plannedAmount: Number(d.plannedAmount) || 0,
          realizedAmount: 0,
          remainingAmount: Number(d.plannedAmount) || 0,
          notes: d.notes || '',
        };
      }), ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.BUDGET,
        entityId: header.id,
        newValue: header,
      }, ctx);

      const fresh = _expand(BudgetRepository.findById(header.id), { includeDetails: true });
      return Response.ok(fresh, { warnings: _softWarnings(totalPlanned, payload.details) });
    });
  }

  /**
   * Parse the chain if present, else synthesize one so β1 rows still work.
   * The synthesized chain is NOT persisted here — callers write it back
   * as part of their own update.
   */
  function _chainOrSynthesize(rec) {
    const existing = ApprovalService.parse(rec.approvalChain);
    if (existing) return existing;
    return ApprovalService.buildBudgetChain(rec, rec.createdBy || 'system');
  }

  function submit(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PermissionService.require(ctx, 'budget', 'update', 'own');
    return LockHelper.withLock(function () {
      const rec = BudgetRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Budget', payload.id);
      _assertTransition(rec.status, BUDGET_STATUS.SUBMITTED);

      const details = BudgetDetailRepository.findByBudget(rec.id);
      if (!details.length) {
        throw ValidationError('Budget has no line items. Add at least one category before submitting.');
      }

      // Build the chain based on totalPlanned. β2 routes to Finance
      // always, and Director only when the total is above threshold.
      const chain = ApprovalService.buildBudgetChain(rec, ctx.userId);
      const status = ApprovalService.budgetStatusFor(chain);
      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(chain),
      };
      if (chain.terminal && chain.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
      }

      const result = BudgetRepository.update(rec.id, patch, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.BUDGET,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitBudgetSubmitted(result.newRecord, chain, ctx);

      return Response.ok(_expand(result.newRecord, { includeDetails: true }), {
        warnings: _softWarnings(Number(rec.totalPlanned) || 0, details),
      });
    });
  }

  function approve(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = BudgetRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Budget', payload.id);
      // Only allow approve when the budget is Submitted (i.e. in-chain).
      // Approved / Rejected / Draft / Revised are all invalid.
      if (rec.status !== BUDGET_STATUS.SUBMITTED) {
        throw StateTransitionError(rec.status, 'approve', 'Budget');
      }

      const chain = _chainOrSynthesize(rec);
      const updated = ApprovalService.advanceOnApprove(chain, ctx, payload.notes || null);
      const status = ApprovalService.budgetStatusFor(updated);

      const patch = {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
        notes: payload.notes || rec.notes || '',
      };
      if (updated.terminal && updated.terminalReason === 'approved') {
        patch.approvedBy = ctx.userId;
        patch.approvedAt = DateUtil.nowIso();
      }

      const result = BudgetRepository.update(rec.id, patch, ctx);

      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.BUDGET,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      if (updated.terminal && updated.terminalReason === 'approved') {
        NotificationService.emitBudgetApproved(result.newRecord, updated, ctx);
      } else {
        NotificationService.emitBudgetStepAdvanced(result.newRecord, updated, ctx);
      }

      return Response.ok(_expand(result.newRecord, { includeDetails: true }));
    });
  }

  function reject(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    if (StringUtil.isBlank(payload.reason)) {
      throw ValidationError('A reason is required when rejecting a budget.', {
        reason: 'required',
      });
    }

    return LockHelper.withLock(function () {
      const rec = BudgetRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Budget', payload.id);
      if (rec.status !== BUDGET_STATUS.SUBMITTED) {
        throw StateTransitionError(rec.status, 'reject', 'Budget');
      }

      const chain = _chainOrSynthesize(rec);
      const reason = String(payload.reason).trim();
      const updated = ApprovalService.advanceOnReject(chain, ctx, reason);
      const status = ApprovalService.budgetStatusFor(updated);

      const notes = (rec.notes || '') +
        (rec.notes ? '\n' : '') +
        '[Rejected on ' + DateUtil.nowIso() + '] ' + reason;

      const result = BudgetRepository.update(rec.id, {
        status: status,
        approvalChain: ApprovalService.serialize(updated),
        notes: notes,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REJECT,
        module: AUDIT_MODULE.BUDGET,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      NotificationService.emitBudgetRejected(result.newRecord, updated, ctx, reason);

      return Response.ok(_expand(result.newRecord, { includeDetails: true }));
    });
  }

  function revise(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PermissionService.require(ctx, 'budget', 'update', 'own');
    return LockHelper.withLock(function () {
      const rec = BudgetRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Budget', payload.id);
      _assertTransition(rec.status, BUDGET_STATUS.REVISED);

      const result = BudgetRepository.update(rec.id, {
        status: BUDGET_STATUS.REVISED,
        approvalChain: '', // fresh submit rebuilds; may re-route thresholds
      }, ctx);
      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.BUDGET,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      return Response.ok(_expand(result.newRecord, { includeDetails: true }));
    });
  }

  function remove(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PermissionService.require(ctx, 'budget', 'update', 'own');
    return LockHelper.withLock(function () {
      const rec = BudgetRepository.findById(payload.id);
      if (!rec) throw NotFoundError('Budget', payload.id);
      if (rec.status !== BUDGET_STATUS.DRAFT) {
        throw StateTransitionError(rec.status, 'Deleted', 'Budget');
      }
      const details = BudgetDetailRepository.findByBudget(rec.id);
      details.forEach(function (d) { BudgetDetailRepository.softDelete(d.id, ctx); });
      BudgetRepository.softDelete(rec.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.BUDGET,
        entityId: rec.id,
        oldValue: rec,
      }, ctx);
      return Response.ok({ ok: true });
    });
  }

  // -------------------------------------------------------------------------
  // Budget Request application — Phase 2e
  //
  // Called by BudgetRequestService.approve() the instant the chain lands
  // Approved. Mutates the target BudgetDetail(s) + rolls up the Budget
  // header, and returns before/after snapshots so the caller can record
  // them on the request row for the audit trail.
  //
  // Assumptions (enforced by BudgetRequestService BEFORE this call):
  //   - The Budget itself is Approved.
  //   - Validator has already asserted headroom for Decrease/Transfer.
  //   - Caller holds LockHelper.withLock — this function does NOT re-lock,
  //     because it needs to run in the same transaction as the request
  //     status write.
  // -------------------------------------------------------------------------
  function applyBudgetRequest(request, ctx) {
    if (!request || !request.budgetId || !request.budgetDetailId) {
      throw ValidationError('applyBudgetRequest requires a fully-populated request.');
    }
    const budget = BudgetRepository.findById(request.budgetId);
    if (!budget) throw NotFoundError('Budget', request.budgetId);
    const sourceDetail = BudgetDetailRepository.findById(request.budgetDetailId);
    if (!sourceDetail) throw NotFoundError('BudgetDetail', request.budgetDetailId);

    const amount = Number(request.amount) || 0;
    const srcPlannedBefore = Number(sourceDetail.plannedAmount) || 0;
    const srcRealized = Number(sourceDetail.realizedAmount) || 0;
    let srcPlannedAfter = srcPlannedBefore;
    let netTotalDelta = 0;

    const snapshot = {
      appliedBudgetDetailBefore: srcPlannedBefore,
      appliedBudgetDetailAfter: srcPlannedBefore,
      appliedTargetDetailBefore: 0,
      appliedTargetDetailAfter: 0,
    };

    switch (request.type) {
      case BUDGET_REQUEST_TYPE.INCREASE:
        srcPlannedAfter = srcPlannedBefore + amount;
        netTotalDelta = amount;
        break;
      case BUDGET_REQUEST_TYPE.DECREASE:
        srcPlannedAfter = srcPlannedBefore - amount;
        netTotalDelta = -amount;
        break;
      case BUDGET_REQUEST_TYPE.TRANSFER:
        srcPlannedAfter = srcPlannedBefore - amount;
        netTotalDelta = 0;
        break;
      default:
        throw ValidationError('Unknown budget request type: ' + request.type);
    }

    BudgetDetailRepository.update(sourceDetail.id, {
      plannedAmount: srcPlannedAfter,
      remainingAmount: srcPlannedAfter - srcRealized,
    }, ctx);
    snapshot.appliedBudgetDetailAfter = srcPlannedAfter;

    if (request.type === BUDGET_REQUEST_TYPE.TRANSFER) {
      const targetDetail = BudgetDetailRepository.findById(request.targetBudgetDetailId);
      if (!targetDetail) throw NotFoundError('BudgetDetail', request.targetBudgetDetailId);
      if (targetDetail.budgetId !== budget.id) {
        throw ValidationError('Transfer target must belong to the same budget.', {
          expected: budget.id,
          actual: targetDetail.budgetId,
        });
      }
      const tgtPlannedBefore = Number(targetDetail.plannedAmount) || 0;
      const tgtRealized = Number(targetDetail.realizedAmount) || 0;
      const tgtPlannedAfter = tgtPlannedBefore + amount;
      BudgetDetailRepository.update(targetDetail.id, {
        plannedAmount: tgtPlannedAfter,
        remainingAmount: tgtPlannedAfter - tgtRealized,
      }, ctx);
      snapshot.appliedTargetDetailBefore = tgtPlannedBefore;
      snapshot.appliedTargetDetailAfter = tgtPlannedAfter;
    }

    if (netTotalDelta !== 0) {
      const newTotal = Math.max(0, (Number(budget.totalPlanned) || 0) + netTotalDelta);
      BudgetRepository.update(budget.id, { totalPlanned: newTotal }, ctx);
    }
    return snapshot;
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
    applyBudgetRequest: applyBudgetRequest,
  };
})();
