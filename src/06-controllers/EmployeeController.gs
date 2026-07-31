/**
 * Employee RPC surface.
 *
 * Routes:
 *   employee.list             → filter/search; returns expanded rows
 *   employee.get              → single record + drive URL
 *   employee.create           → new hire; auto-generates employeeNumber
 *   employee.update           → partial patch
 *   employee.setAvailability  → lightweight status flip
 *   employee.delete           → soft delete + unlink from Users
 *   employee.restore          → un-soft-delete
 */

(function () {
  registerRoute('employee.list', function (p, ctx) { return EmployeeService.list(p, ctx); });
  registerRoute('employee.get', function (p, ctx) { return EmployeeService.get(p, ctx); });
  registerRoute('employee.create', function (p, ctx) { return EmployeeService.create(p, ctx); });
  registerRoute('employee.update', function (p, ctx) { return EmployeeService.update(p, ctx); });
  registerRoute('employee.setAvailability', function (p, ctx) { return EmployeeService.setAvailability(p, ctx); });
  registerRoute('employee.delete', function (p, ctx) { return EmployeeService.remove(p, ctx); });
  registerRoute('employee.restore', function (p, ctx) { return EmployeeService.restore(p, ctx); });
  registerRoute('employee.listPmCandidates', function (p, ctx) { return EmployeeService.listPmCandidates(p, ctx); });
})();
