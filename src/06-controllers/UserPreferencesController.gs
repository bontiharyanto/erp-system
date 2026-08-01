/**
 * User-preferences RPC surface (Phase 1f-β2).
 *
 * Every route is scoped to `ctx.userId`. A user can only read or
 * mutate their own preferences (enforced in UserPreferencesService).
 *
 *   preferences.list    → { rows[] }  — one row per category, synthesised
 *                                       from defaults when unset
 *   preferences.update  → { rows[] }  — payload: { rows: [{ category, inAppEnabled, emailEnabled }] }
 *   preferences.reset   → { rows[] }  — restore every category to its default
 */

(function () {
  registerRoute('preferences.list', function (payload, ctx) {
    return UserPreferencesService.list(payload, ctx);
  });

  registerRoute('preferences.update', function (payload, ctx) {
    return UserPreferencesService.update(payload, ctx);
  });

  registerRoute('preferences.reset', function (payload, ctx) {
    return UserPreferencesService.reset(payload, ctx);
  });
})();
