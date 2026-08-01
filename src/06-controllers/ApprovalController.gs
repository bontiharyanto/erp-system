/**
 * Approval RPC surface (Phase 1e-β2).
 *
 * Routes:
 *   approval.inbox     → items currently waiting on ctx.userId to act
 *                        (merged expenses + budgets + cash advances).
 *                        Payload:
 *                          { kinds?: 'expense'|'budget'|'cashAdvance'|'all'
 *                            (default 'all'),
 *                            limit?: number }
 *                        Returns an array of:
 *                          {
 *                            kind: 'expense' | 'budget' | 'cashAdvance',
 *                            id, number, projectId, projectName,
 *                            requesterName, amount, status,
 *                            currentStepRole, currentStepIndex,
 *                            totalSteps, submittedAt, expenseDate
 *                          }
 *                        Sorted by "oldest waiting" first.
 *
 * The heavy lifting lives in ExpenseService.list({awaitingMe:true}) and
 * BudgetService.list({awaitingMe:true}); this controller just fans out
 * and shapes a unified row.
 */

(function () {
  function _rowFromExpense(e) {
    const chain = e.chain || null;
    const step = chain && !chain.terminal ? chain.steps[chain.currentIndex] : null;
    return {
      kind: 'expense',
      id: e.id,
      number: e.expenseNumber,
      projectId: e.projectId,
      projectName: e.projectName,
      requesterName: e.requesterName,
      amount: Number(e.amount) || 0,
      currency: e.currency,
      status: e.status,
      currentStepRole: step ? step.role : null,
      currentStepIndex: chain ? chain.currentIndex : 0,
      totalSteps: chain ? chain.steps.length : 1,
      submittedAt: e.submittedAt,
      // Expenses sort by expenseDate; budgets by fiscalYear. Use a
      // shared "sortKey" that's stable across kinds.
      sortKey: e.submittedAt || e.expenseDate || '',
      description: e.description,
      maCode: e.maCode,
    };
  }

  function _rowFromBudget(b) {
    const chain = b.chain || null;
    const step = chain && !chain.terminal ? chain.steps[chain.currentIndex] : null;
    return {
      kind: 'budget',
      id: b.id,
      number: b.budgetNumber || b.id,
      projectId: b.projectId,
      projectName: b.projectName,
      requesterName: null, // budgets don't track a requester name field
      amount: Number(b.totalPlanned) || 0,
      currency: Config.DEFAULT_CURRENCY || 'IDR',
      status: b.status,
      currentStepRole: step ? step.role : null,
      currentStepIndex: chain ? chain.currentIndex : 0,
      totalSteps: chain ? chain.steps.length : 1,
      submittedAt: null,
      sortKey: b.updatedAt || b.createdAt || '',
      description: 'Budget FY ' + b.fiscalYear,
      fiscalYear: b.fiscalYear,
    };
  }

  function _rowFromCashAdvance(a) {
    const chain = a.chain || null;
    const step = chain && !chain.terminal ? chain.steps[chain.currentIndex] : null;
    return {
      kind: 'cashAdvance',
      id: a.id,
      number: a.advanceNumber,
      projectId: a.projectId,
      projectName: a.projectName,
      requesterName: a.requesterName,
      amount: Number(a.amount) || 0,
      currency: a.currency,
      status: a.status,
      currentStepRole: step ? step.role : null,
      currentStepIndex: chain ? chain.currentIndex : 0,
      totalSteps: chain ? chain.steps.length : 1,
      submittedAt: a.submittedAt,
      sortKey: a.submittedAt || a.createdAt || '',
      description: a.purpose,
      maCode: a.maCode,
      expectedSettlementDate: a.expectedSettlementDate,
    };
  }

  /**
   * Phase 3a — Timesheet approval row. Timesheets don't run through
   * ApprovalService's multi-step chain (they're single-approval), so
   * `currentStepRole` is fixed to 'PM' and `totalSteps` = 1. The
   * amount field carries the total hours (not currency) so the inbox
   * UI can render "12.5 h" instead of "IDR 12.5" — the client keys off
   * `kind` to decide the formatter.
   */
  function _rowFromTimesheet(t) {
    return {
      kind: 'timesheet',
      id: t.id,
      number: t.number,
      projectId: t.primaryProjectId || null,
      projectName: null,
      requesterName: t.employeeName,
      amount: Number(t.totalHours) || 0,
      currency: 'h', // hint for client-side formatting
      status: t.status,
      currentStepRole: 'PM',
      currentStepIndex: 0,
      totalSteps: 1,
      submittedAt: t.submittedAt,
      sortKey: t.submittedAt || t.weekStartDate || '',
      description: t.weekLabel + ' — ' + (t.totalBillableHours || 0) + 'h billable',
      weekLabel: t.weekLabel,
      weekStartDate: t.weekStartDate,
      weekEndDate: t.weekEndDate,
    };
  }

  registerRoute('approval.inbox', function (payload, ctx) {
    const kinds = (payload && payload.kinds) || 'all';
    const wantExpense = kinds === 'all' || kinds === 'expense';
    const wantBudget = kinds === 'all' || kinds === 'budget';
    const wantCashAdvance = kinds === 'all' || kinds === 'cashAdvance';
    const wantTimesheet = kinds === 'all' || kinds === 'timesheet';

    const out = [];
    if (wantExpense) {
      const res = ExpenseService.list({ awaitingMe: true }, ctx);
      const rows = (res && res.data) || [];
      rows.forEach(function (e) { out.push(_rowFromExpense(e)); });
    }
    if (wantBudget) {
      const res = BudgetService.list({ awaitingMe: true }, ctx);
      const rows = (res && res.data) || [];
      rows.forEach(function (b) { out.push(_rowFromBudget(b)); });
    }
    if (wantCashAdvance && typeof CashAdvanceService !== 'undefined') {
      const res = CashAdvanceService.list({ awaitingMe: true }, ctx);
      const rows = (res && res.data) || [];
      rows.forEach(function (a) { out.push(_rowFromCashAdvance(a)); });
    }
    if (wantTimesheet && typeof TimesheetService !== 'undefined'
        && Config.FEATURES && Config.FEATURES.TIMESHEET) {
      try {
        const res = TimesheetService.list({ awaitingMe: true }, ctx);
        const rows = (res && res.data && res.data.rows) || [];
        rows.forEach(function (t) { out.push(_rowFromTimesheet(t)); });
      } catch (e) {
        // Never fail the inbox because timesheet lookup blew up.
        console.warn('approval.inbox timesheet fanout failed: ' + e.message);
      }
    }

    // Oldest-first so the top of the inbox is the most urgent.
    out.sort(function (a, b) {
      return String(a.sortKey || '').localeCompare(String(b.sortKey || ''));
    });

    const limit = Number(payload && payload.limit) || 0;
    return Response.ok(limit > 0 ? out.slice(0, limit) : out);
  });
})();
