/**
 * AuthController — registers RPC routes for the auth surface.
 *
 * The Router already skips session validation for actions listed in
 * PUBLIC_ACTIONS (auth.login, auth.forgot, auth.reset). Authenticated
 * routes (auth.logout, auth.changePassword, auth.me) receive a populated
 * ctx.userId / ctx.roleCode.
 */

(function () {
  registerRoute('auth.login', function (payload, ctx) {
    return AuthService.login(payload || {}, ctx);
  });

  registerRoute('auth.logout', function (payload, ctx) {
    return AuthService.logout(payload || {}, ctx);
  });

  registerRoute('auth.forgot', function (payload, ctx) {
    return AuthService.forgot(payload || {}, ctx);
  });

  registerRoute('auth.reset', function (payload, ctx) {
    return AuthService.reset(payload || {}, ctx);
  });

  registerRoute('auth.changePassword', function (payload, ctx) {
    return AuthService.changePassword(payload || {}, ctx);
  });

  registerRoute('auth.me', function (payload, ctx) {
    return AuthService.me(payload || {}, ctx);
  });

  // Phase 2j — persists the user's UI theme preference.
  registerRoute('auth.setTheme', function (payload, ctx) {
    return AuthService.setTheme(payload || {}, ctx);
  });
})();
