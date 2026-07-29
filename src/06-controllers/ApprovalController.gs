/**
 * Approval RPC surface (Phase 1e-β2).
 *
 * Routes:
 *   approval.inbox     → items currently waiting on ctx.userId to act
 *                        (merged expenses + budgets). Payload:
 *                          { kinds?: 'expense'|'budget'|'all' (default 'all'),
 *                            limit?: number }
 *                        Returns an array of:
 *                          {
 *                            kind: 'expense' | 'budget',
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

  registerRoute('approval.inbox', function (payload, ctx) {
    const kinds = (payload && payload.kinds) || 'all';
    const wantExpense = kinds === 'all' || kinds === 'expense';
    const wantBudget = kinds === 'all' || kinds === 'budget';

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

    // Oldest-first so the top of the inbox is the most urgent.
    out.sort(function (a, b) {
      return String(a.sortKey || '').localeCompare(String(b.sortKey || ''));
    });

    const limit = Number(payload && payload.limit) || 0;
    return Response.ok(limit > 0 ? out.slice(0, limit) : out);
  });
})();
