/**
 * Cash Advance RPC surface (Phase 2b).
 *
 * Lifecycle routes:
 *   cashAdvance.list                → filter by project / MA / status /
 *                                     requester / mine / awaitingMe / overdue
 *   cashAdvance.get                 → single advance + attachments +
 *                                     linked reimbursement expense (if any)
 *   cashAdvance.upsert              → create Draft or update in place
 *   cashAdvance.submit              → Draft → PendingPM/Finance/Director
 *   cashAdvance.approve             → advance chain (PM/Finance/Director)
 *   cashAdvance.reject              → any Pending* → Rejected (reason req.)
 *   cashAdvance.revise              → Rejected → Draft (owner reopens)
 *   cashAdvance.disburse            → Approved → Disbursed (Finance);
 *                                     records payment method + reference
 *                                     and reserves outstanding on MA
 *   cashAdvance.submitSettlement    → Disbursed → PendingSettlement
 *                                     (requester submits receipts + actual)
 *   cashAdvance.finalizeSettlement  → PendingSettlement → Settled (Finance);
 *                                     applies realization, auto-drafts an
 *                                     overspend reimbursement Expense when
 *                                     actual > advance
 *   cashAdvance.delete              → soft-delete a Draft advance + trash
 *                                     any Drive attachments
 *   cashAdvance.attachReceipt       → base64 upload; lands in the CA's
 *                                     Drive subfolder
 *   cashAdvance.removeAttachment    → trash Drive + soft-delete row
 *   cashAdvance.listOutstanding     → returns everything Disbursed or
 *                                     PendingSettlement (used by dashboards)
 */

(function () {
  registerRoute('cashAdvance.list', function (p, ctx) { return CashAdvanceService.list(p, ctx); });
  registerRoute('cashAdvance.get', function (p, ctx) { return CashAdvanceService.get(p, ctx); });
  registerRoute('cashAdvance.upsert', function (p, ctx) { return CashAdvanceService.upsert(p, ctx); });
  // Phase 3j — Field Ops sub-type (site visit / BTS repair form).
  registerRoute('cashAdvance.upsertFieldOps', function (p, ctx) { return CashAdvanceService.upsertFieldOps(p, ctx); });
  registerRoute('cashAdvance.submit', function (p, ctx) { return CashAdvanceService.submit(p, ctx); });
  registerRoute('cashAdvance.approve', function (p, ctx) { return CashAdvanceService.approve(p, ctx); });
  registerRoute('cashAdvance.reject', function (p, ctx) { return CashAdvanceService.reject(p, ctx); });
  registerRoute('cashAdvance.revise', function (p, ctx) { return CashAdvanceService.revise(p, ctx); });
  registerRoute('cashAdvance.disburse', function (p, ctx) { return CashAdvanceService.disburse(p, ctx); });
  registerRoute('cashAdvance.submitSettlement', function (p, ctx) { return CashAdvanceService.submitSettlement(p, ctx); });
  // Phase 3k — Field Ops settlement review (Supervisor → OM) + refund.
  registerRoute('cashAdvance.approveSettlement', function (p, ctx) { return CashAdvanceService.approveSettlement(p, ctx); });
  registerRoute('cashAdvance.rejectSettlement', function (p, ctx) { return CashAdvanceService.rejectSettlement(p, ctx); });
  registerRoute('cashAdvance.recordExcessRefund', function (p, ctx) { return CashAdvanceService.recordExcessRefund(p, ctx); });
  registerRoute('cashAdvance.finalizeSettlement', function (p, ctx) { return CashAdvanceService.finalizeSettlement(p, ctx); });
  registerRoute('cashAdvance.delete', function (p, ctx) { return CashAdvanceService.remove(p, ctx); });

  registerRoute('cashAdvance.attachReceipt', function (p, ctx) { return CashAdvanceService.attachReceipt(p, ctx); });
  registerRoute('cashAdvance.removeAttachment', function (p, ctx) { return CashAdvanceService.removeAttachment(p, ctx); });

  registerRoute('cashAdvance.listOutstanding', function (p, ctx) { return CashAdvanceService.listOutstanding(p, ctx); });
})();
