/**
 * Project & Milestone RPC surface.
 *
 * Project routes:
 *   project.list           → filter/search; expanded with client + manager names
 *   project.get            → single record + milestones + drive URL
 *   project.create         → new project; auto PRJ-YYYY-#### + Drive folder;
 *                            optional inline milestones for one-shot setup
 *   project.update         → partial patch (projectNumber is immutable)
 *   project.setStatus      → lightweight status transition
 *   project.delete         → soft delete
 *   project.restore        → un-soft-delete
 *   project.handover       → atomic PM handover: completes outgoing PM
 *                            assignment, creates incoming one, updates
 *                            Project.managerId, emits notifications
 *                            (Admin + OM only)
 *
 * Milestone routes:
 *   milestone.listByProject → all milestones for a project (sorted by order)
 *   milestone.get           → single record
 *   milestone.create        → append a milestone; triggers project progress recompute
 *   milestone.update        → partial patch; triggers project progress recompute
 *   milestone.complete      → shorthand for "mark Completed + stamp completedAt"
 *   milestone.delete        → soft delete; triggers project progress recompute
 */

(function () {
  registerRoute('project.list', function (p, ctx) { return ProjectService.list(p, ctx); });
  registerRoute('project.get', function (p, ctx) { return ProjectService.get(p, ctx); });
  registerRoute('project.create', function (p, ctx) { return ProjectService.create(p, ctx); });
  registerRoute('project.update', function (p, ctx) { return ProjectService.update(p, ctx); });
  registerRoute('project.setStatus', function (p, ctx) { return ProjectService.setStatus(p, ctx); });
  registerRoute('project.delete', function (p, ctx) { return ProjectService.remove(p, ctx); });
  registerRoute('project.restore', function (p, ctx) { return ProjectService.restore(p, ctx); });
  registerRoute('project.handover', function (p, ctx) { return ProjectService.handover(p, ctx); });

  registerRoute('milestone.listByProject', function (p, ctx) { return MilestoneService.listByProject(p, ctx); });
  registerRoute('milestone.get', function (p, ctx) { return MilestoneService.get(p, ctx); });
  registerRoute('milestone.create', function (p, ctx) { return MilestoneService.create(p, ctx); });
  registerRoute('milestone.update', function (p, ctx) { return MilestoneService.update(p, ctx); });
  registerRoute('milestone.complete', function (p, ctx) { return MilestoneService.complete(p, ctx); });
  registerRoute('milestone.delete', function (p, ctx) { return MilestoneService.remove(p, ctx); });
})();
