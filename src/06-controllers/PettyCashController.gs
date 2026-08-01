/**
 * Petty Cash RPC surface (Phase 2d).
 *
 * Fund lifecycle:
 *   pettyCash.listFunds          → filter by status / projectId / custodian / mine
 *   pettyCash.getFund            → single fund + entries + reconciliations
 *   pettyCash.openFund           → open a new float (Finance/OM only)
 *   pettyCash.updateFund         → edit name/threshold/notes on Active|Suspended
 *   pettyCash.suspendFund        → Active → Suspended (reason required)
 *   pettyCash.resumeFund         → Suspended → Active
 *   pettyCash.closeFund          → Active|Suspended → Closed (terminal;
 *                                  requires zero balance + no pending entries)
 *
 * Entry lifecycle:
 *   pettyCash.listEntries        → filter by fund / status / type / date range /
 *                                  mine
 *   pettyCash.getEntry           → single entry + attachments
 *   pettyCash.upsertEntry        → create Draft or update Draft/Rejected
 *   pettyCash.submitEntry        → Draft → Submitted (or Approved when amount
 *                                  is under `PETTY_CASH_APPROVAL_THRESHOLD`)
 *   pettyCash.approveEntry       → Submitted → Approved (Finance)
 *   pettyCash.rejectEntry        → Submitted → Rejected; reason required
 *   pettyCash.postEntry          → Approved → Posted; ledger moves (Finance)
 *   pettyCash.deleteEntry        → soft-delete Draft/Rejected only
 *
 *   pettyCash.attach             → base64 upload receipt; lands in the entry's
 *                                  Drive subfolder
 *   pettyCash.removeAttachment   → trash Drive + soft-delete row
 *
 * Reconciliation:
 *   pettyCash.listRecons         → filter by fund / status
 *   pettyCash.upsertReconciliation → create or edit Draft
 *   pettyCash.submitReconciliation → Draft → Submitted (variance ≥ tolerance
 *                                  requires explanation)
 *   pettyCash.approveReconciliation → Submitted → Approved (Finance); posts
 *                                  an Adjustment entry when variance ≠ 0
 */

(function () {
  registerRoute('pettyCash.listFunds', function (p, ctx) { return PettyCashService.listFunds(p, ctx); });
  registerRoute('pettyCash.getFund', function (p, ctx) { return PettyCashService.getFund(p, ctx); });
  registerRoute('pettyCash.openFund', function (p, ctx) { return PettyCashService.openFund(p, ctx); });
  registerRoute('pettyCash.updateFund', function (p, ctx) { return PettyCashService.updateFund(p, ctx); });
  registerRoute('pettyCash.suspendFund', function (p, ctx) { return PettyCashService.suspendFund(p, ctx); });
  registerRoute('pettyCash.resumeFund', function (p, ctx) { return PettyCashService.resumeFund(p, ctx); });
  registerRoute('pettyCash.closeFund', function (p, ctx) { return PettyCashService.closeFund(p, ctx); });

  registerRoute('pettyCash.listEntries', function (p, ctx) { return PettyCashService.listEntries(p, ctx); });
  registerRoute('pettyCash.getEntry', function (p, ctx) { return PettyCashService.getEntry(p, ctx); });
  registerRoute('pettyCash.upsertEntry', function (p, ctx) { return PettyCashService.upsertEntry(p, ctx); });
  registerRoute('pettyCash.submitEntry', function (p, ctx) { return PettyCashService.submitEntry(p, ctx); });
  registerRoute('pettyCash.approveEntry', function (p, ctx) { return PettyCashService.approveEntry(p, ctx); });
  registerRoute('pettyCash.rejectEntry', function (p, ctx) { return PettyCashService.rejectEntry(p, ctx); });
  registerRoute('pettyCash.postEntry', function (p, ctx) { return PettyCashService.postEntry(p, ctx); });
  registerRoute('pettyCash.deleteEntry', function (p, ctx) { return PettyCashService.removeEntry(p, ctx); });

  registerRoute('pettyCash.attach', function (p, ctx) { return PettyCashService.attach(p, ctx); });
  registerRoute('pettyCash.removeAttachment', function (p, ctx) { return PettyCashService.removeAttachment(p, ctx); });

  registerRoute('pettyCash.listRecons', function (p, ctx) { return PettyCashService.listRecons(p, ctx); });
  registerRoute('pettyCash.upsertReconciliation', function (p, ctx) { return PettyCashService.upsertReconciliation(p, ctx); });
  registerRoute('pettyCash.submitReconciliation', function (p, ctx) { return PettyCashService.submitReconciliation(p, ctx); });
  registerRoute('pettyCash.approveReconciliation', function (p, ctx) { return PettyCashService.approveReconciliation(p, ctx); });
})();
