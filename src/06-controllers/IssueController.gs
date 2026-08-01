/**
 * Project Issues RPC surface (Phase 2c).
 *
 * Lifecycle routes:
 *   issue.list               → filter by project / milestone / status /
 *                              priority / category / assignee / reporter /
 *                              mine / openOnly / escalatedOnly
 *   issue.get                → single issue + attachments
 *   issue.upsert             → create Open (defaults) or update Draft/Open/
 *                              InProgress/Resolved header fields
 *   issue.assign             → set assignedTo (idempotent), notify assignee
 *   issue.start              → Open → InProgress (assignee must be set)
 *   issue.resolve            → Open/InProgress → Resolved; resolution
 *                              (10..2000 chars) required
 *   issue.close              → Resolved → Closed
 *   issue.reopen             → Resolved/Closed → Open; reopenReason req.;
 *                              clears the SLA-escalation flag
 *   issue.escalate           → Open/InProgress → set escalated=true;
 *                              escalationReason req.; also fired by the
 *                              daily SLA sweep in ReminderService
 *   issue.delete             → soft-delete an Open issue (no assignee yet)
 *
 *   issue.attach             → base64 upload; lands in the issue's Drive
 *                              subfolder
 *   issue.removeAttachment   → trash Drive + soft-delete row
 *
 *   issue.listOpen           → all Open/InProgress issues visible to the
 *                              caller (used by dashboards + project detail)
 */

(function () {
  registerRoute('issue.list', function (p, ctx) { return ProjectIssueService.list(p, ctx); });
  registerRoute('issue.get', function (p, ctx) { return ProjectIssueService.get(p, ctx); });
  registerRoute('issue.upsert', function (p, ctx) { return ProjectIssueService.upsert(p, ctx); });

  registerRoute('issue.assign', function (p, ctx) { return ProjectIssueService.assign(p, ctx); });
  registerRoute('issue.start', function (p, ctx) { return ProjectIssueService.start(p, ctx); });
  registerRoute('issue.resolve', function (p, ctx) { return ProjectIssueService.resolve(p, ctx); });
  registerRoute('issue.close', function (p, ctx) { return ProjectIssueService.close(p, ctx); });
  registerRoute('issue.reopen', function (p, ctx) { return ProjectIssueService.reopen(p, ctx); });
  registerRoute('issue.escalate', function (p, ctx) { return ProjectIssueService.escalate(p, ctx); });
  registerRoute('issue.delete', function (p, ctx) { return ProjectIssueService.remove(p, ctx); });

  registerRoute('issue.attach', function (p, ctx) { return ProjectIssueService.attach(p, ctx); });
  registerRoute('issue.removeAttachment', function (p, ctx) { return ProjectIssueService.removeAttachment(p, ctx); });

  registerRoute('issue.listOpen', function (p, ctx) { return ProjectIssueService.listOpen(p, ctx); });
  registerRoute('issue.assignableUsers', function (p, ctx) { return ProjectIssueService.listAssignableUsers(p, ctx); });
})();
