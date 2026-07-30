/**
 * Saved Filters RPC surface (Phase 2g).
 *
 *   filter.metadata   → static field/operator/date-window catalogue (single
 *                       payload, safe to cache on the client for the session).
 *   filter.list       → user's private saved filters + org / system starter
 *                       filters for the requested resource, dedup'd by id.
 *   filter.get        → single filter by id (read-scope check).
 *   filter.upsert     → create-or-update a saved filter. Setting isDefault=true
 *                       clears any prior default for the same (user, resource).
 *   filter.delete     → soft-delete a user-owned filter (system filters refused).
 *   filter.setDefault → pin/unpin as the resource's default.
 *   filter.apply      → server-side preview: rows.length + first 5 matched rows.
 *
 * All routes delegate to `SavedFilterService`; the controller keeps zero
 * business logic so the RPC surface stays trivially auditable.
 */

(function () {
  registerRoute('filter.metadata', function (p, ctx) { return SavedFilterService.metadata(p, ctx); });
  registerRoute('filter.list',       function (p, ctx) { return SavedFilterService.list(p, ctx); });
  registerRoute('filter.get',        function (p, ctx) { return SavedFilterService.get(p, ctx); });
  registerRoute('filter.upsert',     function (p, ctx) { return SavedFilterService.upsert(p, ctx); });
  registerRoute('filter.delete',     function (p, ctx) { return SavedFilterService.remove(p, ctx); });
  registerRoute('filter.setDefault', function (p, ctx) { return SavedFilterService.setDefault(p, ctx); });
  registerRoute('filter.apply',      function (p, ctx) { return SavedFilterService.apply(p, ctx); });
})();
