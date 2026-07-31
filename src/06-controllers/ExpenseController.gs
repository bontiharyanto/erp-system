/**
 * Expense RPC surface (Phase 1e-β1).
 *
 * Routes:
 *   expense.list          → filter by project / MA / status / requester / mine / date
 *                           range; expanded with project + MA + requester names
 *   expense.get           → single expense + attachments gallery
 *   expense.upsert        → create Draft or update Draft in place
 *   expense.submit        → Draft → Submitted (owner)
 *   expense.approve       → Submitted → Approved (Finance / Director / Admin)
 *   expense.reject        → Submitted → Rejected (same roles; reason required)
 *   expense.revise        → Rejected → Draft (owner reopens for edits)
 *   expense.pay           → Approved → Paid (Finance / Admin; runs auto-realization
 *                           on the referenced MA line + budget totalRealized)
 *   expense.delete        → soft-delete a Draft expense + trash Drive receipts
 *
 *   expense.attachReceipt → upload a file (base64) to the expense's Drive
 *                           subfolder + register an ExpenseAttachments row
 *   expense.removeAttachment
 *                         → trash the Drive file + soft-delete the row
 */

(function () {
  registerRoute('expense.list', function (p, ctx) { return ExpenseService.list(p, ctx); });
  registerRoute('expense.get', function (p, ctx) { return ExpenseService.get(p, ctx); });
  registerRoute('expense.upsert', function (p, ctx) { return ExpenseService.upsert(p, ctx); });
  registerRoute('expense.submit', function (p, ctx) { return ExpenseService.submit(p, ctx); });
  registerRoute('expense.approve', function (p, ctx) { return ExpenseService.approve(p, ctx); });
  registerRoute('expense.reject', function (p, ctx) { return ExpenseService.reject(p, ctx); });
  registerRoute('expense.revise', function (p, ctx) { return ExpenseService.revise(p, ctx); });
  registerRoute('expense.pay', function (p, ctx) { return ExpenseService.pay(p, ctx); });
  registerRoute('expense.delete', function (p, ctx) { return ExpenseService.remove(p, ctx); });

  registerRoute('expense.attachReceipt', function (p, ctx) { return ExpenseService.attachReceipt(p, ctx); });
  registerRoute('expense.removeAttachment', function (p, ctx) { return ExpenseService.removeAttachment(p, ctx); });
})();
