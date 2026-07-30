/**
 * PettyCashService (Phase 2d) — orchestrates the petty-cash lifecycle:
 *
 *   Fund:    open → (suspend ↔ resume) → close (terminal)
 *   Entry:   create → (submit) → approve/reject → post → (ledger moves)
 *   Recon:   create → submit → approve (writes optional Adjustment entry)
 *
 * Public surface:
 *   Funds:    listFunds, getFund, openFund, updateFund, suspendFund,
 *             resumeFund, closeFund
 *   Entries:  listEntries, getEntry, upsertEntry, submitEntry, approveEntry,
 *             rejectEntry, postEntry, removeEntry
 *   Attach:   attach, removeAttachment
 *   Recon:    listRecons, upsertReconciliation, submitReconciliation,
 *             approveReconciliation
 *
 * Ledger accounting:
 *   Only `Posted` entries move `PettyCashFunds.currentBalance`. Post is a
 *   dedicated step (not folded into approve) so Finance can time it —
 *   e.g. approve the entry immediately but wait to post the debit until
 *   they've reconciled bank statements at end-of-day. This mirrors real
 *   double-entry bookkeeping.
 *
 * Budget realization:
 *   When an entry is Posted and has a project + MA triad set, the MA's
 *   `realizedAmount` is bumped by |amount| (Spend) or credited back on
 *   Adjustment reversal. Replenishments never touch the MA — they're
 *   cash moving in from a general budget, not spend against a line.
 *
 * Soft warnings (never block; returned via response.meta.warnings):
 *   - MA_OVER_BUDGET       — post would push realized > planned
 *   - LOW_BALANCE          — fund would drop below replenishThreshold
 *   - RECEIPT_MISSING      — spend > RECEIPT_REQUIRED_ABOVE with no attachments
 *   - AUTO_APPROVED_SMALL  — spend under APPROVAL_THRESHOLD skipped review
 */

const PettyCashService = (function () {

  // ---- state machine buckets ----
  const FUND_MUTABLE = { Active: true, Suspended: true };
  const FUND_ENTRY_ALLOWED = { Active: true };
  const ENTRY_EDITABLE = { Draft: true, Rejected: true };
  const ENTRY_SUBMITTABLE = { Draft: true };
  const ENTRY_APPROVABLE = { Submitted: true };
  const ENTRY_POSTABLE = { Approved: true };
  const ENTRY_DELETABLE = { Draft: true, Rejected: true };
  const ENTRY_ATTACHABLE = { Draft: true, Submitted: true, Rejected: true };
  const RECON_EDITABLE = { Draft: true };
  const RECON_SUBMITTABLE = { Draft: true };
  const RECON_APPROVABLE = { Submitted: true };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function _assertIn(bag, from, action, entity) {
    if (!bag[from]) throw StateTransitionError(from, action, entity || 'PettyCash');
  }

  function _resolveUserDisplay(userId) {
    if (!userId) return { name: null, email: null };
    if (userId === 'system') return { name: 'ERP System', email: null };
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

  function _expandFund(fund, opts) {
    if (!fund) return fund;
    const custodian = _resolveUserDisplay(fund.custodianUserId);
    const project = fund.projectId ? ProjectRepository.findById(fund.projectId) : null;
    const dept = fund.departmentId
      ? (typeof DepartmentRepository !== 'undefined' ? DepartmentRepository.findById(fund.departmentId) : null)
      : null;
    const opening = Number(fund.openingBalance) || 0;
    const balance = Number(fund.currentBalance) || 0;
    const threshold = Number(fund.replenishThreshold) || 0;
    const out = Object.assign({}, fund, {
      custodianName: custodian.name,
      custodianEmail: custodian.email,
      projectName: project ? project.name : null,
      projectNumber: project ? project.projectNumber : null,
      departmentName: dept ? dept.name : null,
      utilizationPct: opening > 0 ? Math.max(0, Math.min(100, Math.round(((opening - balance) / opening) * 100))) : 0,
      isBelowThreshold: threshold > 0 && balance < threshold,
    });
    if (opts && opts.includeEntries) {
      const entries = PettyCashEntryRepository.findByFund(fund.id)
        .filter(function (e) { return !e.isDeleted; })
        .sort(function (a, b) {
          return String(b.entryDate || '').localeCompare(String(a.entryDate || ''));
        });
      out.entries = entries.map(function (e) { return _expandEntry(e, {}); });
    }
    if (opts && opts.includeRecons) {
      out.reconciliations = PettyCashReconciliationRepository.findByFund(fund.id)
        .filter(function (r) { return !r.isDeleted; })
        .map(function (r) { return _expandRecon(r, {}); });
    }
    return out;
  }

  function _expandEntry(entry, opts) {
    if (!entry) return entry;
    const fund = entry.fundId ? PettyCashFundRepository.findById(entry.fundId) : null;
    const submitter = _resolveUserDisplay(entry.submittedBy);
    const approver = _resolveUserDisplay(entry.approvedBy);
    const poster = _resolveUserDisplay(entry.postedBy);
    const rejecter = _resolveUserDisplay(entry.rejectedBy);
    const out = Object.assign({}, entry, {
      fundName: fund ? fund.name : null,
      fundNumber: fund ? fund.fundNumber : null,
      submittedByName: submitter.name,
      submittedByEmail: submitter.email,
      approvedByName: approver.name,
      approvedByEmail: approver.email,
      postedByName: poster.name,
      postedByEmail: poster.email,
      rejectedByName: rejecter.name,
      rejectedByEmail: rejecter.email,
    });
    if (opts && opts.includeAttachments) {
      const files = PettyCashAttachmentRepository.findByEntry(entry.id);
      out.attachments = files.map(function (a) {
        return {
          id: a.id,
          driveFileId: a.driveFileId,
          filename: a.filename,
          mimeType: a.mimeType,
          sizeBytes: Number(a.sizeBytes) || 0,
          uploadedAt: a.uploadedAt,
          url: DriveHelper.fileUrl(a.driveFileId) || null,
        };
      });
    }
    return out;
  }

  function _expandRecon(recon, _opts) {
    if (!recon) return recon;
    const submitter = _resolveUserDisplay(recon.submittedBy);
    const approver = _resolveUserDisplay(recon.approvedBy);
    return Object.assign({}, recon, {
      submittedByName: submitter.name,
      approvedByName: approver.name,
    });
  }

  function _visibleFundIdsFor(ctx) {
    if (!ctx || !ctx.userId) return {};
    const map = {};
    // As custodian.
    PettyCashFundRepository.findByCustodian(ctx.userId).forEach(function (f) {
      map[f.id] = true;
    });
    // As PM on the fund's project.
    if (ctx.employeeId) {
      const teamProjectIds = {};
      AssignmentRepository.findByEmployee(ctx.employeeId).forEach(function (a) {
        if (a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE) teamProjectIds[a.projectId] = true;
      });
      PettyCashFundRepository.findAll().forEach(function (f) {
        if (f.projectId && teamProjectIds[f.projectId]) map[f.id] = true;
      });
    }
    return map;
  }

  function _visibilityFilterFunds(rows, ctx) {
    if (!ctx) return [];
    if (PermissionService.can(ctx, 'pettyCash', 'read', 'all')) return rows;
    const visible = _visibleFundIdsFor(ctx);
    return rows.filter(function (f) { return visible[f.id]; });
  }

  function _assertCanTouchFund(fund, ctx, action) {
    if (PermissionService.can(ctx, 'pettyCash', action, 'all')) return;
    if (fund.custodianUserId === ctx.userId) {
      // Custodians can do custodian-y things on their own fund.
      if (action === 'read' || action === 'create' || action === 'update') return;
    }
    if (PermissionService.can(ctx, 'pettyCash', action, 'team')) {
      const visible = _visibleFundIdsFor(ctx);
      if (visible[fund.id]) return;
    }
    if (PermissionService.can(ctx, 'pettyCash', action, 'own')) {
      if (fund.custodianUserId === ctx.userId) return;
    }
    throw PermissionError('pettyCash', action);
  }

  function _assertCanTouchEntry(entry, fund, ctx, action) {
    if (PermissionService.can(ctx, 'pettyCash', action, 'all')) return;
    // Custodian owns entries on their fund; submitter owns their own draft.
    if (fund && fund.custodianUserId === ctx.userId) return;
    if (entry.submittedBy === ctx.userId) return;
    _assertCanTouchFund(fund, ctx, 'read'); // fallback team/own check
    if (action === 'approve' || action === 'post') {
      // These are Finance-only in practice; fall through to Permission error.
      throw PermissionError('pettyCash', action);
    }
  }

  function _softWarnings(entry, fund, ctx) {
    const warnings = [];
    const amount = Number(entry.amount) || 0;

    // LOW_BALANCE — projected balance after posting a Spend.
    if (entry.type === PETTY_CASH_ENTRY_TYPE.SPEND && fund) {
      const projected = (Number(fund.currentBalance) || 0) - amount;
      const threshold = Number(fund.replenishThreshold) || 0;
      if (threshold > 0 && projected < threshold) {
        warnings.push({
          code: 'LOW_BALANCE',
          message:
            'Posting this spend would drop ' + fund.name +
            ' to ' + FormatUtil.currency(projected) +
            ', under the ' + FormatUtil.currency(threshold) + ' replenishment threshold.',
          fundId: fund.id,
          projected: projected,
          threshold: threshold,
        });
      }
    }

    // RECEIPT_MISSING for large spends.
    const receiptCap = Number(Config.PETTY_CASH.RECEIPT_REQUIRED_ABOVE) || 0;
    if (entry.type === PETTY_CASH_ENTRY_TYPE.SPEND && amount > receiptCap) {
      const files = PettyCashAttachmentRepository.findByEntry(entry.id) || [];
      if (!files.length) {
        warnings.push({
          code: 'RECEIPT_MISSING',
          message:
            'Spend of ' + FormatUtil.currency(amount) +
            ' is above the receipt-required threshold (' + FormatUtil.currency(receiptCap) +
            ') — attach a receipt before Post.',
          amount: amount,
        });
      }
    }

    // MA_OVER_BUDGET — same shape as ExpenseService.
    if (entry.type === PETTY_CASH_ENTRY_TYPE.SPEND && entry.budgetDetailId) {
      const detail = BudgetDetailRepository.findById(entry.budgetDetailId);
      if (detail) {
        const planned = Number(detail.plannedAmount) || 0;
        const realized = Number(detail.realizedAmount) || 0;
        const projected = realized + amount;
        if (planned > 0 && projected > planned) {
          warnings.push({
            code: 'MA_OVER_BUDGET',
            message:
              (detail.maCode || 'MA') + ' — this entry would push realized to ' +
              FormatUtil.currency(projected) + ', over the planned ' +
              FormatUtil.currency(planned) + '.',
            maCode: detail.maCode,
            planned: planned,
            realized: realized,
            pending: amount,
          });
        }
      }
    }

    return warnings;
  }

  function _applyRealization(entry, direction, ctx) {
    if (entry.type !== PETTY_CASH_ENTRY_TYPE.SPEND) return;
    if (!entry.budgetDetailId) return;
    const delta = (direction === 'add' ? 1 : -1) * (Math.abs(Number(entry.amount) || 0));
    if (!delta) return;

    const detail = BudgetDetailRepository.findById(entry.budgetDetailId);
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
  // Fund API
  // -------------------------------------------------------------------------

  function listFunds(payload, ctx) {
    PermissionService.require(ctx, 'pettyCash', 'read', 'own');
    let rows = PettyCashFundRepository.findAll();

    if (payload) {
      if (payload.status) rows = rows.filter(function (r) { return r.status === payload.status; });
      if (payload.projectId) rows = rows.filter(function (r) { return r.projectId === payload.projectId; });
      if (payload.custodianUserId) rows = rows.filter(function (r) { return r.custodianUserId === payload.custodianUserId; });
      if (payload.mine === true) rows = rows.filter(function (r) { return r.custodianUserId === ctx.userId; });
    }

    rows = _visibilityFilterFunds(rows, ctx);

    // Phase 2g — Advanced Filter builder. Applied AFTER row-level ACL so
    // filters can never widen the caller's visibility scope.
    if (payload && payload.advancedFilter) {
      rows = FilterEngine.apply(rows, payload.advancedFilter, 'pettyCashFund');
    }

    rows.sort(function (a, b) {
      // Active funds first, then below-threshold flagged.
      const sa = a.status === PETTY_CASH_FUND_STATUS.ACTIVE ? 0 : 1;
      const sb = b.status === PETTY_CASH_FUND_STATUS.ACTIVE ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return Response.ok(rows.map(function (r) { return _expandFund(r, {}); }));
  }

  function getFund(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PermissionService.require(ctx, 'pettyCash', 'read', 'own');
    const rec = PettyCashFundRepository.findById(payload.id);
    if (!rec) throw NotFoundError('PettyCashFund', payload.id);
    _assertCanTouchFund(rec, ctx, 'read');
    return Response.ok(_expandFund(rec, { includeEntries: true, includeRecons: true }));
  }

  function openFund(payload, ctx) {
    PettyCashValidator.validateFundCreate(payload || {});

    return LockHelper.withLock(function () {
      PermissionService.require(ctx, 'pettyCash', 'fund.open', 'all');

      // Sanity-check custodian exists + is active.
      const custodian = UserRepository.findById(payload.custodianUserId);
      if (!custodian || custodian.isDeleted) {
        throw ValidationError('Custodian not found.', { custodianUserId: 'Unknown user.' });
      }
      if (custodian.status !== USER_STATUS.ACTIVE) {
        throw ValidationError('Custodian is not active.', { custodianUserId: 'Must be an active user.' });
      }

      if (payload.projectId) {
        const project = ProjectRepository.findById(payload.projectId);
        if (!project || project.isDeleted) {
          throw ValidationError('Invalid project.', { projectId: 'Not found or removed.' });
        }
      }

      const fundNumber = IdGenerator.nextSequential('PETTY_CASH_FUND', 'PCF-{year}-{seq:3}');
      const now = DateUtil.nowIso();
      const record = PettyCashFundRepository.insert({
        fundNumber: fundNumber,
        name: payload.name,
        custodianUserId: payload.custodianUserId,
        departmentId: payload.departmentId || '',
        projectId: payload.projectId || '',
        openingBalance: Number(payload.openingBalance) || 0,
        currentBalance: Number(payload.openingBalance) || 0,
        replenishThreshold: Number(payload.replenishThreshold) || 0,
        currency: payload.currency || Config.DEFAULT_CURRENCY || 'IDR',
        status: PETTY_CASH_FUND_STATUS.ACTIVE,
        openedAt: now,
        openedBy: ctx.userId,
        notes: payload.notes || '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: record.id,
        newValue: record,
      }, ctx);

      return Response.ok(_expandFund(record, {}));
    });
  }

  function updateFund(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PettyCashValidator.validateFundUpdate(payload);

    return LockHelper.withLock(function () {
      const rec = PettyCashFundRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashFund', payload.id);
      if (!FUND_MUTABLE[rec.status]) {
        throw StateTransitionError(rec.status, 'edit', 'PettyCashFund');
      }
      _assertCanTouchFund(rec, ctx, 'update');

      const patch = {};
      ['name', 'departmentId', 'projectId', 'replenishThreshold', 'notes'].forEach(function (k) {
        if (payload[k] !== undefined) patch[k] = payload[k];
      });
      const result = PettyCashFundRepository.update(rec.id, patch, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: rec,
        newValue: result.newRecord,
      }, ctx);

      return Response.ok(_expandFund(result.newRecord, {}));
    });
  }

  function suspendFund(payload, ctx) {
    PettyCashValidator.validateFundSuspend(payload || {});

    return LockHelper.withLock(function () {
      const rec = PettyCashFundRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashFund', payload.id);
      if (rec.status !== PETTY_CASH_FUND_STATUS.ACTIVE) {
        throw StateTransitionError(rec.status, 'suspend', 'PettyCashFund');
      }
      PermissionService.require(ctx, 'pettyCash', 'fund.suspend', 'all');

      const result = PettyCashFundRepository.update(rec.id, {
        status: PETTY_CASH_FUND_STATUS.SUSPENDED,
        suspendedAt: DateUtil.nowIso(),
        suspendedBy: ctx.userId,
        suspendReason: payload.suspendReason,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.SUSPEND,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: PETTY_CASH_FUND_STATUS.SUSPENDED, reason: payload.suspendReason },
      }, ctx);

      return Response.ok(_expandFund(result.newRecord, {}));
    });
  }

  function resumeFund(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashFundRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashFund', payload.id);
      if (rec.status !== PETTY_CASH_FUND_STATUS.SUSPENDED) {
        throw StateTransitionError(rec.status, 'resume', 'PettyCashFund');
      }
      PermissionService.require(ctx, 'pettyCash', 'fund.suspend', 'all');

      const result = PettyCashFundRepository.update(rec.id, {
        status: PETTY_CASH_FUND_STATUS.ACTIVE,
        suspendedAt: '',
        suspendedBy: '',
        suspendReason: '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.RESUME,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: PETTY_CASH_FUND_STATUS.ACTIVE },
      }, ctx);

      return Response.ok(_expandFund(result.newRecord, {}));
    });
  }

  function closeFund(payload, ctx) {
    PettyCashValidator.validateFundClose(payload || {});

    return LockHelper.withLock(function () {
      const rec = PettyCashFundRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashFund', payload.id);
      if (rec.status === PETTY_CASH_FUND_STATUS.CLOSED) {
        throw StateTransitionError(rec.status, 'close', 'PettyCashFund');
      }
      PermissionService.require(ctx, 'pettyCash', 'fund.close', 'all');

      // Guardrail: no open entries; balance must be zero (money returned
      // to Finance).
      const openEntries = PettyCashEntryRepository.findByFund(rec.id).filter(function (e) {
        return !e.isDeleted && (
          e.status === PETTY_CASH_ENTRY_STATUS.DRAFT ||
          e.status === PETTY_CASH_ENTRY_STATUS.SUBMITTED ||
          e.status === PETTY_CASH_ENTRY_STATUS.APPROVED
        );
      });
      if (openEntries.length) {
        throw ValidationError(
          'Cannot close a fund with ' + openEntries.length + ' unposted entries. Resolve them first.',
          { openEntries: openEntries.length }
        );
      }
      if (Math.abs(Number(rec.currentBalance) || 0) > 0) {
        throw ValidationError(
          'Fund still holds ' + FormatUtil.currency(rec.currentBalance) +
            '. Return cash to Finance and post an Adjustment to zero the balance before closing.',
          { currentBalance: rec.currentBalance }
        );
      }

      const result = PettyCashFundRepository.update(rec.id, {
        status: PETTY_CASH_FUND_STATUS.CLOSED,
        closedAt: DateUtil.nowIso(),
        closedBy: ctx.userId,
        closeReason: payload.closeReason,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CLOSE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: PETTY_CASH_FUND_STATUS.CLOSED, reason: payload.closeReason },
      }, ctx);

      return Response.ok(_expandFund(result.newRecord, {}));
    });
  }

  // -------------------------------------------------------------------------
  // Entry API
  // -------------------------------------------------------------------------

  function listEntries(payload, ctx) {
    PermissionService.require(ctx, 'pettyCash', 'read', 'own');
    let rows = PettyCashEntryRepository.findAll();

    if (payload) {
      if (payload.fundId) rows = rows.filter(function (r) { return r.fundId === payload.fundId; });
      if (payload.status) rows = rows.filter(function (r) { return r.status === payload.status; });
      if (payload.type) rows = rows.filter(function (r) { return r.type === payload.type; });
      if (payload.mine === true) rows = rows.filter(function (r) { return r.submittedBy === ctx.userId; });
      if (payload.dateFrom) rows = rows.filter(function (r) { return String(r.entryDate || '') >= payload.dateFrom; });
      if (payload.dateTo) rows = rows.filter(function (r) { return String(r.entryDate || '') <= payload.dateTo; });
    }

    // Visibility: only entries on funds the caller can see.
    if (!PermissionService.can(ctx, 'pettyCash', 'read', 'all')) {
      const visible = _visibleFundIdsFor(ctx);
      rows = rows.filter(function (r) {
        return visible[r.fundId] || r.submittedBy === ctx.userId;
      });
    }

    // Phase 2g — Advanced Filter builder. Applied AFTER row-level ACL so
    // filters can never widen the caller's visibility scope.
    if (payload && payload.advancedFilter) {
      rows = FilterEngine.apply(rows, payload.advancedFilter, 'pettyCashEntry');
    }

    rows.sort(function (a, b) {
      const da = String(a.entryDate || '');
      const db = String(b.entryDate || '');
      if (da !== db) return db.localeCompare(da);
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    return Response.ok(rows.map(function (r) { return _expandEntry(r, {}); }));
  }

  function getEntry(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');
    PermissionService.require(ctx, 'pettyCash', 'read', 'own');
    const rec = PettyCashEntryRepository.findById(payload.id);
    if (!rec) throw NotFoundError('PettyCashEntry', payload.id);
    const fund = PettyCashFundRepository.findById(rec.fundId);
    if (fund) _assertCanTouchFund(fund, ctx, 'read');
    else if (rec.submittedBy !== ctx.userId) throw PermissionError('pettyCash', 'read');
    return Response.ok(_expandEntry(rec, { includeAttachments: true }));
  }

  function upsertEntry(payload, ctx) {
    if (!payload) throw ValidationError('payload is required.');

    return LockHelper.withLock(function () {
      const isCreate = !payload.id;
      if (isCreate) {
        PermissionService.require(ctx, 'pettyCash', 'create', 'own');
        PettyCashValidator.validateEntryCreate(payload);
      } else {
        PermissionService.require(ctx, 'pettyCash', 'update', 'own');
        PettyCashValidator.validateEntryUpdate(payload);
      }

      const fund = PettyCashFundRepository.findById(payload.fundId || (isCreate ? null : PettyCashEntryRepository.findById(payload.id).fundId));
      if (!fund) throw ValidationError('Invalid fund.', { fundId: 'Unknown fund.' });
      if (!FUND_ENTRY_ALLOWED[fund.status]) {
        throw ValidationError(
          fund.name + ' is ' + fund.status + '; only Active funds accept new entries.',
          { fundId: fund.id }
        );
      }
      _assertCanTouchFund(fund, ctx, 'create');

      // Optional project + MA cross-check.
      if (payload.budgetDetailId) {
        const detail = BudgetDetailRepository.findById(payload.budgetDetailId);
        if (!detail || detail.isDeleted) {
          throw ValidationError('Invalid MA.', { budgetDetailId: 'Not found or removed.' });
        }
        const budget = BudgetRepository.findById(detail.budgetId);
        if (!budget || budget.isDeleted) {
          throw ValidationError('The MA belongs to a deleted budget.', { budgetDetailId: detail.id });
        }
        if (payload.projectId && budget.projectId !== payload.projectId) {
          throw ValidationError('The MA does not belong to the selected project.', {
            expected: payload.projectId,
            actual: budget.projectId,
          });
        }
        // Normalise triad from repo (id → maCode).
        payload.budgetId = detail.budgetId;
        payload.maCode = detail.maCode;
      }

      if (!isCreate) {
        const existing = PettyCashEntryRepository.findById(payload.id);
        if (!existing) throw NotFoundError('PettyCashEntry', payload.id);
        if (!ENTRY_EDITABLE[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'PettyCashEntry');
        }
        _assertCanTouchEntry(existing, fund, ctx, 'update');

        const patch = {};
        ['type', 'amount', 'amountSigned', 'entryDate', 'description',
         'categoryId', 'projectId', 'budgetId', 'budgetDetailId', 'maCode',
         'vendor', 'notes'].forEach(function (k) {
          if (payload[k] !== undefined) patch[k] = payload[k];
        });
        // Rejected → back to Draft on edit so the reviewer can look at
        // it afresh.
        if (existing.status === PETTY_CASH_ENTRY_STATUS.REJECTED) {
          patch.status = PETTY_CASH_ENTRY_STATUS.DRAFT;
          patch.rejectReason = '';
          patch.rejectedAt = '';
          patch.rejectedBy = '';
        }

        const result = PettyCashEntryRepository.update(existing.id, patch, ctx);
        AuditService.log({
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.PETTY_CASH,
          entityId: existing.id,
          oldValue: existing,
          newValue: result.newRecord,
        }, ctx);
        return Response.ok(_expandEntry(result.newRecord, { includeAttachments: true }));
      }

      const entryNumber = IdGenerator.nextSequential('PETTY_CASH_ENTRY', 'PCE-{year}-{seq:4}');
      const record = PettyCashEntryRepository.insert({
        entryNumber: entryNumber,
        fundId: fund.id,
        type: payload.type,
        status: PETTY_CASH_ENTRY_STATUS.DRAFT,
        amount: Number(payload.amount) || 0,
        amountSigned: payload.amountSigned,
        currency: fund.currency,
        entryDate: payload.entryDate,
        description: payload.description || '',
        categoryId: payload.categoryId || '',
        projectId: payload.projectId || '',
        budgetId: payload.budgetId || '',
        budgetDetailId: payload.budgetDetailId || '',
        maCode: payload.maCode || '',
        vendor: payload.vendor || '',
        submittedBy: ctx.userId,
        notes: payload.notes || '',
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: record.id,
        newValue: record,
      }, ctx);

      return Response.ok(_expandEntry(record, { includeAttachments: true }));
    });
  }

  function submitEntry(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashEntryRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashEntry', payload.id);
      _assertIn(ENTRY_SUBMITTABLE, rec.status, 'submit', 'PettyCashEntry');
      const fund = PettyCashFundRepository.findById(rec.fundId);
      _assertCanTouchEntry(rec, fund, ctx, 'update');

      const amount = Number(rec.amount) || 0;
      const threshold = Number(Config.APPROVAL.PETTY_CASH_APPROVAL_THRESHOLD) || 0;
      const autoApprove = rec.type === PETTY_CASH_ENTRY_TYPE.SPEND && amount <= threshold;
      const now = DateUtil.nowIso();

      const patch = autoApprove
        ? {
            status: PETTY_CASH_ENTRY_STATUS.APPROVED,
            submittedAt: now,
            approvedAt: now,
            approvedBy: ctx.userId, // self-approved: custodian's own action
          }
        : {
            status: PETTY_CASH_ENTRY_STATUS.SUBMITTED,
            submittedAt: now,
          };

      const result = PettyCashEntryRepository.update(rec.id, patch, ctx);

      AuditService.log({
        action: autoApprove ? AUDIT_ACTION.APPROVE : AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: {
          status: result.newRecord.status,
          note: autoApprove ? 'auto-approved (amount ≤ threshold)' : 'submitted',
        },
      }, ctx);

      const warnings = _softWarnings(result.newRecord, fund, ctx);
      if (autoApprove) {
        warnings.push({
          code: 'AUTO_APPROVED_SMALL',
          message: 'Spend under ' + FormatUtil.currency(threshold) + ' auto-approved; ready to Post.',
          threshold: threshold,
        });
      } else {
        NotificationService.emitPettyCashEntrySubmitted(result.newRecord, ctx);
      }

      return Response.ok(_expandEntry(result.newRecord, { includeAttachments: true }), { warnings: warnings });
    });
  }

  function approveEntry(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashEntryRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashEntry', payload.id);
      _assertIn(ENTRY_APPROVABLE, rec.status, 'approve', 'PettyCashEntry');
      PermissionService.require(ctx, 'pettyCash', 'approve', 'all');

      const fund = PettyCashFundRepository.findById(rec.fundId);
      const result = PettyCashEntryRepository.update(rec.id, {
        status: PETTY_CASH_ENTRY_STATUS.APPROVED,
        approvedAt: DateUtil.nowIso(),
        approvedBy: ctx.userId,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: result.newRecord.status },
      }, ctx);

      NotificationService.emitPettyCashEntryApproved(result.newRecord, ctx);
      return Response.ok(_expandEntry(result.newRecord, { includeAttachments: true }), {
        warnings: _softWarnings(result.newRecord, fund, ctx),
      });
    });
  }

  function rejectEntry(payload, ctx) {
    PettyCashValidator.validateEntryReject(payload || {});

    return LockHelper.withLock(function () {
      const rec = PettyCashEntryRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashEntry', payload.id);
      _assertIn(ENTRY_APPROVABLE, rec.status, 'reject', 'PettyCashEntry');
      PermissionService.require(ctx, 'pettyCash', 'approve', 'all');

      const result = PettyCashEntryRepository.update(rec.id, {
        status: PETTY_CASH_ENTRY_STATUS.REJECTED,
        rejectedAt: DateUtil.nowIso(),
        rejectedBy: ctx.userId,
        rejectReason: payload.rejectReason,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.REJECT,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: result.newRecord.status, reason: payload.rejectReason },
      }, ctx);

      NotificationService.emitPettyCashEntryRejected(result.newRecord, ctx);
      return Response.ok(_expandEntry(result.newRecord, { includeAttachments: true }));
    });
  }

  function postEntry(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashEntryRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashEntry', payload.id);
      _assertIn(ENTRY_POSTABLE, rec.status, 'post', 'PettyCashEntry');
      PermissionService.require(ctx, 'pettyCash', 'post', 'all');

      const fund = PettyCashFundRepository.findById(rec.fundId);
      if (!fund) throw NotFoundError('PettyCashFund', rec.fundId);
      if (fund.status === PETTY_CASH_FUND_STATUS.CLOSED) {
        throw ValidationError('Cannot post to a closed fund.', { fundId: fund.id });
      }

      // Ledger move: signed delta (negative for Spend, positive for Replenishment,
      // signed by the caller for Adjustment).
      const delta = Number(rec.amountSigned);
      const safeDelta = isFinite(delta) && delta !== 0
        ? delta
        : (rec.type === PETTY_CASH_ENTRY_TYPE.SPEND ? -Math.abs(Number(rec.amount) || 0) : Math.abs(Number(rec.amount) || 0));
      const adjusted = PettyCashFundRepository.adjustBalance(fund.id, safeDelta, ctx);

      const result = PettyCashEntryRepository.update(rec.id, {
        status: PETTY_CASH_ENTRY_STATUS.POSTED,
        postedAt: DateUtil.nowIso(),
        postedBy: ctx.userId,
        balanceAfter: adjusted.newBalance,
      }, ctx);

      // Update MA realization for project-linked Spends.
      _applyRealization(result.newRecord, 'add', ctx);

      AuditService.log({
        action: AUDIT_ACTION.POST,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status, fundBalance: fund.currentBalance },
        newValue: { status: PETTY_CASH_ENTRY_STATUS.POSTED, fundBalance: adjusted.newBalance },
      }, ctx);

      NotificationService.emitPettyCashEntryPosted(result.newRecord, adjusted.newRecord, ctx);

      // Trigger a low-balance notification the moment we cross the threshold.
      const threshold = Number(adjusted.newRecord.replenishThreshold) || 0;
      const prevBalance = Number(fund.currentBalance) || 0;
      if (threshold > 0 && prevBalance >= threshold && adjusted.newBalance < threshold) {
        NotificationService.emitPettyCashReplenishNeeded(adjusted.newRecord, ctx);
      }

      return Response.ok(_expandEntry(result.newRecord, { includeAttachments: true }));
    });
  }

  function removeEntry(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashEntryRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashEntry', payload.id);
      _assertIn(ENTRY_DELETABLE, rec.status, 'delete', 'PettyCashEntry');
      const fund = PettyCashFundRepository.findById(rec.fundId);
      _assertCanTouchEntry(rec, fund, ctx, 'delete');

      const dropped = PettyCashEntryRepository.softDelete(rec.id, ctx);
      AuditService.log({
        action: AUDIT_ACTION.DELETE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: rec,
      }, ctx);
      return Response.ok({ id: dropped.id, status: 'deleted' });
    });
  }

  // -------------------------------------------------------------------------
  // Attachments
  // -------------------------------------------------------------------------

  function attach(payload, ctx) {
    PettyCashValidator.validateUploadPayload(payload || {});

    return LockHelper.withLock(function () {
      const rec = PettyCashEntryRepository.findById(payload.entryId);
      if (!rec) throw NotFoundError('PettyCashEntry', payload.entryId);
      if (!ENTRY_ATTACHABLE[rec.status]) {
        throw StateTransitionError(rec.status, 'attach', 'PettyCashEntry');
      }

      const fund = PettyCashFundRepository.findById(rec.fundId);
      _assertCanTouchEntry(rec, fund, ctx, 'update');

      // Enforce per-entry attachment count.
      const existing = PettyCashAttachmentRepository.findByEntry(rec.id) || [];
      const cap = Number(Config.PETTY_CASH.MAX_ATTACHMENTS_PER_ENTRY) || 0;
      if (cap > 0 && existing.length >= cap) {
        throw ValidationError(
          'Attachment limit reached (' + cap + '). Remove one before uploading another.',
          { attachments: existing.length, cap: cap }
        );
      }

      const folder = DriveHelper.ensurePettyCashEntryFolder(fund ? fund.fundNumber : null, rec.entryNumber);
      const uploaded = DriveHelper.uploadBase64(folder, {
        filename: payload.filename,
        mimeType: payload.mimeType,
        dataBase64: payload.dataBase64,
      });

      // Size sanity check (repo helper accepts anything; enforce here).
      const cap2 = Number(Config.PETTY_CASH.MAX_ATTACHMENT_BYTES) || 0;
      if (cap2 > 0 && Number(uploaded.size || 0) > cap2) {
        try { DriveHelper.trashFile(uploaded.fileId); } catch (_e) { /* best effort */ }
        throw ValidationError(
          'Attachment exceeds the per-file limit (' + FormatUtil.currency(cap2) + ' bytes).',
          { size: uploaded.size, cap: cap2 }
        );
      }

      const attachment = PettyCashAttachmentRepository.insert({
        entryId: rec.id,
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
        module: AUDIT_MODULE.PETTY_CASH,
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
      const attach = PettyCashAttachmentRepository.findById(payload.id);
      if (!attach) throw NotFoundError('PettyCashAttachment', payload.id);
      const rec = PettyCashEntryRepository.findById(attach.entryId);
      if (!rec) throw NotFoundError('PettyCashEntry', attach.entryId);
      if (!ENTRY_ATTACHABLE[rec.status]) {
        throw StateTransitionError(rec.status, 'detach', 'PettyCashEntry');
      }
      const fund = PettyCashFundRepository.findById(rec.fundId);
      _assertCanTouchEntry(rec, fund, ctx, 'update');

      try { if (attach.driveFileId) DriveHelper.trashFile(attach.driveFileId); }
      catch (_e) { /* best effort */ }
      PettyCashAttachmentRepository.softDelete(attach.id, ctx);

      AuditService.log({
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        newValue: { attachmentRemoved: attach.filename },
      }, ctx);
      return Response.ok({ id: attach.id, status: 'deleted' });
    });
  }

  // -------------------------------------------------------------------------
  // Reconciliation API
  // -------------------------------------------------------------------------

  function listRecons(payload, ctx) {
    PermissionService.require(ctx, 'pettyCash', 'read', 'own');
    let rows = PettyCashReconciliationRepository.findAll();
    if (payload && payload.fundId) rows = rows.filter(function (r) { return r.fundId === payload.fundId; });
    if (payload && payload.status) rows = rows.filter(function (r) { return r.status === payload.status; });

    // Visibility scope.
    if (!PermissionService.can(ctx, 'pettyCash', 'read', 'all')) {
      const visible = _visibleFundIdsFor(ctx);
      rows = rows.filter(function (r) { return visible[r.fundId]; });
    }
    rows.sort(function (a, b) {
      return String(b.periodEnd || '').localeCompare(String(a.periodEnd || ''));
    });
    return Response.ok(rows.map(function (r) { return _expandRecon(r, {}); }));
  }

  function upsertReconciliation(payload, ctx) {
    PettyCashValidator.validateReconciliationCreate(payload || {});

    return LockHelper.withLock(function () {
      const fund = PettyCashFundRepository.findById(payload.fundId);
      if (!fund) throw NotFoundError('PettyCashFund', payload.fundId);
      _assertCanTouchFund(fund, ctx, 'update');
      PermissionService.require(ctx, 'pettyCash', 'reconcile', 'all');

      const now = DateUtil.nowIso();
      const opening = _openingBalanceForPeriod(fund, payload.periodStart);
      const ledger = _ledgerBalanceForPeriod(fund, payload.periodEnd);
      const physical = Number(payload.physicalBalance) || 0;
      const variance = physical - ledger;

      let record;
      if (payload.id) {
        const existing = PettyCashReconciliationRepository.findById(payload.id);
        if (!existing) throw NotFoundError('PettyCashReconciliation', payload.id);
        if (!RECON_EDITABLE[existing.status]) {
          throw StateTransitionError(existing.status, 'edit', 'PettyCashReconciliation');
        }
        const result = PettyCashReconciliationRepository.update(existing.id, {
          periodStart: payload.periodStart,
          periodEnd: payload.periodEnd,
          openingBalance: opening,
          ledgerBalance: ledger,
          physicalBalance: physical,
          variance: variance,
          varianceReason: payload.varianceReason || '',
          notes: payload.notes || '',
        }, ctx);
        record = result.newRecord;
      } else {
        const reconciliationNumber = IdGenerator.nextSequential('PETTY_CASH_RECON', 'PCR-{year}-{seq:2}');
        record = PettyCashReconciliationRepository.insert({
          reconciliationNumber: reconciliationNumber,
          fundId: fund.id,
          periodStart: payload.periodStart,
          periodEnd: payload.periodEnd,
          openingBalance: opening,
          ledgerBalance: ledger,
          physicalBalance: physical,
          variance: variance,
          varianceReason: payload.varianceReason || '',
          status: PETTY_CASH_RECON_STATUS.DRAFT,
          notes: payload.notes || '',
        }, ctx);
      }

      AuditService.log({
        action: payload.id ? AUDIT_ACTION.UPDATE : AUDIT_ACTION.CREATE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: record.id,
        newValue: record,
      }, ctx);

      return Response.ok(_expandRecon(record, {}));
    });
  }

  function submitReconciliation(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashReconciliationRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashReconciliation', payload.id);
      _assertIn(RECON_SUBMITTABLE, rec.status, 'submit', 'PettyCashReconciliation');
      const fund = PettyCashFundRepository.findById(rec.fundId);
      _assertCanTouchFund(fund, ctx, 'update');
      PettyCashValidator.assertVarianceExplained(rec);

      const result = PettyCashReconciliationRepository.update(rec.id, {
        status: PETTY_CASH_RECON_STATUS.SUBMITTED,
        submittedAt: DateUtil.nowIso(),
        submittedBy: ctx.userId,
      }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.RECONCILE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: PETTY_CASH_RECON_STATUS.SUBMITTED, variance: rec.variance },
      }, ctx);

      NotificationService.emitPettyCashReconSubmitted(result.newRecord, fund, ctx);
      return Response.ok(_expandRecon(result.newRecord, {}));
    });
  }

  function approveReconciliation(payload, ctx) {
    if (!payload || !payload.id) throw ValidationError('id is required.');

    return LockHelper.withLock(function () {
      const rec = PettyCashReconciliationRepository.findById(payload.id);
      if (!rec) throw NotFoundError('PettyCashReconciliation', payload.id);
      _assertIn(RECON_APPROVABLE, rec.status, 'approve', 'PettyCashReconciliation');
      PermissionService.require(ctx, 'pettyCash', 'reconcile', 'all');

      const fund = PettyCashFundRepository.findById(rec.fundId);
      let adjustmentEntryId = '';

      // Non-zero variance → auto-generate an Adjustment entry to reconcile
      // the ledger with the physical count. Signed accordingly.
      if (Math.abs(Number(rec.variance) || 0) > 0) {
        const now = DateUtil.nowIso();
        const entryNumber = IdGenerator.nextSequential('PETTY_CASH_ENTRY', 'PCE-{year}-{seq:4}');
        const adj = PettyCashEntryRepository.insert({
          entryNumber: entryNumber,
          fundId: fund.id,
          type: PETTY_CASH_ENTRY_TYPE.ADJUSTMENT,
          status: PETTY_CASH_ENTRY_STATUS.POSTED,
          amount: Math.abs(Number(rec.variance) || 0),
          amountSigned: Number(rec.variance) || 0,
          currency: fund.currency,
          entryDate: rec.periodEnd,
          description: 'Reconciliation adjustment (' + rec.reconciliationNumber + '): ' + (rec.varianceReason || 'unexplained'),
          submittedBy: ctx.userId,
          submittedAt: now,
          approvedBy: ctx.userId,
          approvedAt: now,
          postedBy: ctx.userId,
          postedAt: now,
          reconciliationId: rec.id,
        }, ctx);
        const adjusted = PettyCashFundRepository.adjustBalance(fund.id, Number(rec.variance) || 0, ctx);
        PettyCashEntryRepository.update(adj.id, { balanceAfter: adjusted.newBalance }, ctx);
        adjustmentEntryId = adj.id;
      }

      const result = PettyCashReconciliationRepository.update(rec.id, {
        status: PETTY_CASH_RECON_STATUS.APPROVED,
        approvedAt: DateUtil.nowIso(),
        approvedBy: ctx.userId,
        adjustmentEntryId: adjustmentEntryId,
      }, ctx);
      PettyCashFundRepository.update(fund.id, { lastReconciledAt: DateUtil.nowIso() }, ctx);

      AuditService.log({
        action: AUDIT_ACTION.APPROVE,
        module: AUDIT_MODULE.PETTY_CASH,
        entityId: rec.id,
        oldValue: { status: rec.status },
        newValue: { status: PETTY_CASH_RECON_STATUS.APPROVED, adjustmentEntryId: adjustmentEntryId },
      }, ctx);

      NotificationService.emitPettyCashReconApproved(result.newRecord, fund, ctx);
      return Response.ok(_expandRecon(result.newRecord, {}));
    });
  }

  // -------------------------------------------------------------------------
  // Internal ledger math
  // -------------------------------------------------------------------------

  /**
   * Balance implied by the most-recent approved reconciliation ending on or
   * before `periodStart`, falling back to the fund opening balance.
   */
  function _openingBalanceForPeriod(fund, periodStart) {
    const prior = PettyCashReconciliationRepository.findByFund(fund.id)
      .filter(function (r) {
        return r.status === PETTY_CASH_RECON_STATUS.APPROVED &&
               String(r.periodEnd || '') < String(periodStart || '');
      });
    if (prior.length) {
      return Number(prior[0].physicalBalance) || 0; // findByFund already sorts desc by periodEnd
    }
    return Number(fund.openingBalance) || 0;
  }

  /**
   * Ledger balance = sum of Posted entry.amountSigned strictly on or before
   * `periodEnd`, plus opening balance.
   *
   * Note: this recomputes from source-of-truth rows (posts don't overwrite
   * each other's balanceAfter, they append), so it stays correct even if
   * posts arrive out-of-order.
   */
  function _ledgerBalanceForPeriod(fund, periodEnd) {
    const entries = PettyCashEntryRepository.findByFund(fund.id) || [];
    let total = Number(fund.openingBalance) || 0;
    entries.forEach(function (e) {
      if (e.isDeleted) return;
      if (e.status !== PETTY_CASH_ENTRY_STATUS.POSTED) return;
      if (String(e.entryDate || '') > String(periodEnd || '')) return;
      total += Number(e.amountSigned) || 0;
    });
    return total;
  }

  return {
    // Funds
    listFunds: listFunds,
    getFund: getFund,
    openFund: openFund,
    updateFund: updateFund,
    suspendFund: suspendFund,
    resumeFund: resumeFund,
    closeFund: closeFund,
    // Entries
    listEntries: listEntries,
    getEntry: getEntry,
    upsertEntry: upsertEntry,
    submitEntry: submitEntry,
    approveEntry: approveEntry,
    rejectEntry: rejectEntry,
    postEntry: postEntry,
    removeEntry: removeEntry,
    // Attachments
    attach: attach,
    removeAttachment: removeAttachment,
    // Reconciliation
    listRecons: listRecons,
    upsertReconciliation: upsertReconciliation,
    submitReconciliation: submitReconciliation,
    approveReconciliation: approveReconciliation,
  };
})();
