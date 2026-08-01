/**
 * PortalController — Phase 3c-α (Client Portal MVP).
 *
 * Registers the `portal.*` RPC namespace. Everything a CLIENT user
 * needs during their session lives here so the routing table has a
 * single, obvious attack surface to review.
 *
 * Route classification:
 *
 *   • Public (in `PUBLIC_ACTIONS`, session-optional):
 *       portal.auth.login
 *       portal.auth.forgot
 *       portal.auth.reset
 *
 *   • Authenticated CLIENT-only:
 *       portal.auth.logout
 *       portal.auth.me
 *       portal.auth.changePassword
 *       portal.dashboard
 *       portal.project.list
 *       portal.project.get
 *       portal.milestone.listByProject
 *       portal.files.list
 *
 * The `_clientOnly` wrapper is defense-in-depth: even though the
 * CLIENT permission matrix only holds `portal.*` grants, we still
 * refuse any authenticated request whose roleCode isn't CLIENT. This
 * makes a mis-seeded permissions sheet or a leaked staff token a
 * non-event for the portal.
 */

(function () {
  function _clientOnly(handler) {
    return function (payload, ctx) {
      if (!ctx || !ctx.userId) {
        throw AuthError('Not authenticated.');
      }
      if (ctx.roleCode !== ROLE_CODES.CLIENT) {
        // PermissionError renders as "You do not have permission…" with
        // the resource/action attached in details, which is exactly the
        // signal the client needs to decide whether to redirect to
        // login vs surface the message.
        throw PermissionError(ctx.action || 'portal', 'read');
      }
      return handler(payload || {}, ctx);
    };
  }

  // ---------- Auth (public + authenticated) ----------

  registerRoute('portal.auth.login', function (payload, ctx) {
    return ClientAuthService.login(payload || {}, ctx);
  });

  registerRoute('portal.auth.forgot', function (payload, ctx) {
    return ClientAuthService.forgot(payload || {}, ctx);
  });

  registerRoute('portal.auth.reset', function (payload, ctx) {
    return ClientAuthService.reset(payload || {}, ctx);
  });

  registerRoute('portal.auth.logout', _clientOnly(function (payload, ctx) {
    return ClientAuthService.logout(payload, ctx);
  }));

  registerRoute('portal.auth.me', _clientOnly(function (payload, ctx) {
    return ClientAuthService.me(payload, ctx);
  }));

  registerRoute('portal.auth.changePassword', _clientOnly(function (payload, ctx) {
    return ClientAuthService.changePassword(payload, ctx);
  }));

  // ---------- Portal read RPCs (authenticated + CLIENT-only) ----------

  registerRoute('portal.dashboard', _clientOnly(function (payload, ctx) {
    return PortalService.dashboard(payload, ctx);
  }));

  registerRoute('portal.project.list', _clientOnly(function (payload, ctx) {
    return PortalService.projectList(payload, ctx);
  }));

  registerRoute('portal.project.get', _clientOnly(function (payload, ctx) {
    return PortalService.projectGet(payload, ctx);
  }));

  registerRoute('portal.milestone.listByProject', _clientOnly(function (payload, ctx) {
    return PortalService.milestoneListByProject(payload, ctx);
  }));

  registerRoute('portal.files.list', _clientOnly(function (payload, ctx) {
    return PortalService.projectFiles(payload, ctx);
  }));
})();
