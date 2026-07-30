/**
 * Budget Request RPC surface (Phase 2e).
 *
 * Lifecycle routes:
 *   budgetRequest.list      → filter by project / budget / MA / status /
 *                             type / requester / mine / awaitingMe
 *   budgetRequest.get       → single request + expanded joins (source +
 *                             target MA, chain, requester/approver names)
 *   budgetRequest.upsert    → create Draft or update in place
 *   budgetRequest.submit    → Draft → PendingPM/Finance/Director. When the
 *                             chain skips straight to Approved (self-approval
 *                             + PM step only), also applies the delta in the
 *                             same transaction and lands on Applied.
 *   budgetRequest.approve   → advance chain (PM/Finance/Director). Final
 *                             approver's click auto-applies the delta to
 *                             the underlying BudgetDetail(s).
 *   budgetRequest.reject    → any Pending* → Rejected (reason required)
 *   budgetRequest.revise    → Rejected → Draft (owner reopens for edit)
 *   budgetRequest.delete    → soft-delete a Draft request
 *   budgetRequest.listPending → dashboard/reminder helper — every row in
 *                              PendingPM / PendingFinance / PendingDirector
 */

(function () {
  registerRoute('budgetRequest.list', function (p, ctx) { return BudgetRequestService.list(p, ctx); });
  registerRoute('budgetRequest.get', function (p, ctx) { return BudgetRequestService.get(p, ctx); });
  registerRoute('budgetRequest.upsert', function (p, ctx) { return BudgetRequestService.upsert(p, ctx); });
  registerRoute('budgetRequest.submit', function (p, ctx) { return BudgetRequestService.submit(p, ctx); });
  registerRoute('budgetRequest.approve', function (p, ctx) { return BudgetRequestService.approve(p, ctx); });
  registerRoute('budgetRequest.reject', function (p, ctx) { return BudgetRequestService.reject(p, ctx); });
  registerRoute('budgetRequest.revise', function (p, ctx) { return BudgetRequestService.revise(p, ctx); });
  registerRoute('budgetRequest.delete', function (p, ctx) { return BudgetRequestService.remove(p, ctx); });
  registerRoute('budgetRequest.listPending', function (p, ctx) { return BudgetRequestService.listPending(p, ctx); });
})();
