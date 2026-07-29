/**
 * Combined RPC surface for the two small master-data tables. These live in
 * one file because each is only 5 tiny handlers.
 *
 * Routes:
 *   department.list / .get / .create / .update / .delete
 *   position.list   / .get / .create / .update / .delete
 */

(function () {
  registerRoute('department.list', function (p, ctx) { return DepartmentService.list(p, ctx); });
  registerRoute('department.get', function (p, ctx) { return DepartmentService.get(p, ctx); });
  registerRoute('department.create', function (p, ctx) { return DepartmentService.create(p, ctx); });
  registerRoute('department.update', function (p, ctx) { return DepartmentService.update(p, ctx); });
  registerRoute('department.delete', function (p, ctx) { return DepartmentService.remove(p, ctx); });

  registerRoute('position.list', function (p, ctx) { return PositionService.list(p, ctx); });
  registerRoute('position.get', function (p, ctx) { return PositionService.get(p, ctx); });
  registerRoute('position.create', function (p, ctx) { return PositionService.create(p, ctx); });
  registerRoute('position.update', function (p, ctx) { return PositionService.update(p, ctx); });
  registerRoute('position.delete', function (p, ctx) { return PositionService.remove(p, ctx); });
})();
