/**
 * User-management RPC surface (Settings → Users tab).
 *
 * Every route delegates to UserManagementService, which guards each
 * call with PermissionService.require('user', <action>, 'all').
 * Non-admin sessions therefore get a `PERMISSION_DENIED` back.
 *
 *   users.list              → { users[], roles[] }
 *   users.create            → { user, tempPassword }
 *   users.updateRole        → { user }
 *   users.setActive         → { user }
 *   users.unlock            → { user }
 *   users.sendPasswordReset → { ok, emailSent, email }
 */

(function () {
  registerRoute('users.list', function (payload, ctx) {
    return UserManagementService.list(payload, ctx);
  });

  registerRoute('users.create', function (payload, ctx) {
    return UserManagementService.create(payload, ctx);
  });

  registerRoute('users.updateRole', function (payload, ctx) {
    return UserManagementService.updateRole(payload, ctx);
  });

  registerRoute('users.setActive', function (payload, ctx) {
    return UserManagementService.setActive(payload, ctx);
  });

  registerRoute('users.unlock', function (payload, ctx) {
    return UserManagementService.unlock(payload, ctx);
  });

  registerRoute('users.sendPasswordReset', function (payload, ctx) {
    return UserManagementService.sendPasswordReset(payload, ctx);
  });
})();
