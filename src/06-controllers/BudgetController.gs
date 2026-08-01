/**
 * Budget RPC surface.
 *
 * Routes:
 *   budget.list       → filter by project / fiscalYear / status; expanded
 *                       with projectName + approvedByName joins
 *   budget.get        → header + full details grid + category joins
 *   budget.upsert     → single "save the grid" entry point:
 *                        - creates a Draft budget if none exists for the
 *                          (projectId, fiscalYear) pair
 *                        - or diffs details in place when status ∈
 *                          {Draft, Revised}
 *                       Returns meta.warnings for over-threshold /
 *                       heavy-category / empty-line-item soft signals.
 *   budget.submit     → Draft/Revised → Submitted
 *   budget.approve    → Submitted → Approved (Finance or Director)
 *   budget.reject     → Submitted → Rejected (Finance or Director, reason required)
 *   budget.revise     → Rejected  → Revised (owner re-opens for edits)
 *   budget.delete     → soft-delete a Draft budget + its details
 *
 * Budget category management (Settings admin CRUD):
 *   budgetCategory.list / .get / .create / .update / .delete
 * System-seeded categories are read-only for `code` and cannot be deleted.
 */

(function () {
  registerRoute('budget.list', function (p, ctx) { return BudgetService.list(p, ctx); });
  registerRoute('budget.get', function (p, ctx) { return BudgetService.get(p, ctx); });
  registerRoute('budget.upsert', function (p, ctx) { return BudgetService.upsert(p, ctx); });
  registerRoute('budget.submit', function (p, ctx) { return BudgetService.submit(p, ctx); });
  registerRoute('budget.approve', function (p, ctx) { return BudgetService.approve(p, ctx); });
  registerRoute('budget.reject', function (p, ctx) { return BudgetService.reject(p, ctx); });
  registerRoute('budget.revise', function (p, ctx) { return BudgetService.revise(p, ctx); });
  registerRoute('budget.delete', function (p, ctx) { return BudgetService.remove(p, ctx); });

  registerRoute('budgetCategory.list', function (p, ctx) { return BudgetCategoryService.list(p, ctx); });
  registerRoute('budgetCategory.get', function (p, ctx) { return BudgetCategoryService.get(p, ctx); });
  registerRoute('budgetCategory.create', function (p, ctx) { return BudgetCategoryService.create(p, ctx); });
  registerRoute('budgetCategory.update', function (p, ctx) { return BudgetCategoryService.update(p, ctx); });
  registerRoute('budgetCategory.delete', function (p, ctx) { return BudgetCategoryService.remove(p, ctx); });
})();
