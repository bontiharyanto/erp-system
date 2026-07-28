/**
 * Client RPC surface.
 *
 * Routes:
 *   client.list     → search + industry filter, expanded with projectCount
 *   client.get      → single record with drive URL
 *   client.create   → new client; auto CLI-#### + Drive folder
 *   client.update   → partial patch (clientCode is immutable)
 *   client.delete   → soft delete; blocked if any project references it
 *   client.restore  → un-soft-delete
 */

(function () {
  registerRoute('client.list', function (p, ctx) { return ClientService.list(p, ctx); });
  registerRoute('client.get', function (p, ctx) { return ClientService.get(p, ctx); });
  registerRoute('client.create', function (p, ctx) { return ClientService.create(p, ctx); });
  registerRoute('client.update', function (p, ctx) { return ClientService.update(p, ctx); });
  registerRoute('client.delete', function (p, ctx) { return ClientService.remove(p, ctx); });
  registerRoute('client.restore', function (p, ctx) { return ClientService.restore(p, ctx); });
})();
