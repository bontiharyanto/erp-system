/**
 * ClientAuthService — Phase 3c-α (Client Portal MVP).
 *
 * The auth surface for CLIENT users (external tenants). Mirrors
 * AuthService function names one-for-one so a shared operational
 * runbook applies, but is deliberately implemented as a separate
 * service to keep the two flows fully isolated:
 *
 *   - Different sheet (`ClientUsers`) → no chance a staff row acci-
 *     dentally leaks into a portal session.
 *   - Different lock-out threshold (`Config.PORTAL.LOGIN_MAX_ATTEMPTS`
 *     default 8 vs staff default 5).
 *   - Different session TTL (`Config.PORTAL.SESSION_IDLE_MINUTES`
 *     default 2 h vs staff 8 h) — a portal user typically just checks
 *     a status and closes the tab.
 *   - No auto-link helper (staff-side auto-links User→Employee).
 *     A ClientUser is 1:1 with a Client row and is provisioned
 *     explicitly.
 *
 * All state-changing operations acquire the same LockHelper as staff
 * auth. The session payload always carries `clientId` (populated from
 * the ClientUser row), so `Router.gs` can attach `ctx.clientId` and
 * every `portal.*` RPC can trivially enforce tenant isolation.
 *
 * Public surface:
 *   - login(payload, ctx)          → { session, user, permissions }
 *   - logout(payload, ctx)         → { ok: true }
 *   - forgot(payload, ctx)         → { ok: true }  (silent on non-existent email)
 *   - reset(payload, ctx)          → { ok: true }
 *   - changePassword(payload, ctx) → { ok: true, requireReLogin: true }
 *   - me(ctx)                      → { user, client, permissions }
 */

const ClientAuthService = (function () {
  const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

  function _generateResetToken() {
    const a = Utilities.getUuid().replace(/-/g, '');
    const b = Utilities.getUuid().replace(/-/g, '');
    return (a + b).slice(0, 48);
  }

  function _webAppBaseUrl() {
    try {
      return ScriptApp.getService().getUrl() || '';
    } catch (_e) {
      return '';
    }
  }

  function _publicUserView(user, client) {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      clientId: user.clientId,
      displayName: user.displayName || '',
      status: user.status,
      lastLoginAt: user.lastLoginAt || null,
      // Denormalised client info for the portal header, avoiding a
      // client-side round-trip through portal.me → clients.get.
      clientName: client ? (client.companyName || '') : '',
      clientCode: client ? (client.clientCode || '') : '',
    };
  }

  function _sessionTtlMs(remember) {
    const daysRemember = (Config.PORTAL && Config.PORTAL.SESSION_REMEMBER_DAYS)
      || Config.SESSION_REMEMBER_DAYS;
    const minsIdle = (Config.PORTAL && Config.PORTAL.SESSION_IDLE_MINUTES)
      || Config.SESSION_IDLE_MINUTES;
    return remember
      ? daysRemember * 24 * 60 * 60 * 1000
      : minsIdle * 60 * 1000;
  }

  // ---------- login ----------

  function login(payload, ctx) {
    ClientAuthValidator.validateLogin(payload);
    const email = String(payload.email || '').trim().toLowerCase();

    return LockHelper.withLock(function () {
      const user = ClientUserRepository.findByEmail(email);
      const genericFail = AuthError('Invalid email or password.');

      if (!user) {
        AuditService.log(
          {
            action: AUDIT_ACTION.LOGIN_FAILED,
            module: AUDIT_MODULE.CLIENT_AUTH,
            newValue: { email: email, reason: 'unknown_email' },
          },
          { userId: 'anonymous', ip: ctx && ctx.ip, ua: ctx && ctx.ua }
        );
        throw genericFail;
      }

      if (user.status === USER_STATUS.LOCKED) {
        AuditService.log(
          {
            action: AUDIT_ACTION.LOGIN_FAILED,
            module: AUDIT_MODULE.CLIENT_AUTH,
            entityId: user.id,
            newValue: { reason: 'locked' },
          },
          { userId: user.id, userEmail: user.email }
        );
        throw AuthError('Account locked after too many failed attempts. Contact your account manager.');
      }
      if (user.status === USER_STATUS.INACTIVE) {
        throw AuthError('Account is inactive. Contact your account manager.');
      }

      const ok = Hasher.verify(payload.password, user.passwordHash);
      if (!ok) {
        ClientUserRepository.recordFailedLogin(user.id, { userId: 'system' });
        AuditService.log(
          {
            action: AUDIT_ACTION.LOGIN_FAILED,
            module: AUDIT_MODULE.CLIENT_AUTH,
            entityId: user.id,
            newValue: { reason: 'bad_password' },
          },
          { userId: user.id, userEmail: user.email }
        );
        throw genericFail;
      }

      // Verify the linked Client row is still active (soft-delete safe).
      // If the underlying tenant was archived, deny even a correct
      // password — the CLIENT should NEVER see stale org data.
      const client = ClientRepository.findById(user.clientId);
      if (!client || client.isDeleted) {
        AuditService.log(
          {
            action: AUDIT_ACTION.LOGIN_FAILED,
            module: AUDIT_MODULE.CLIENT_AUTH,
            entityId: user.id,
            newValue: { reason: 'client_deleted', clientId: user.clientId },
          },
          { userId: user.id, userEmail: user.email }
        );
        throw AuthError('Client account is no longer available. Contact your account manager.');
      }

      ClientUserRepository.recordSuccessfulLogin(user.id, { userId: 'system' });

      const created = SessionStore.create(
        user.id,
        ROLE_CODES.CLIENT,
        null, // employeeId — never populated for CLIENT users
        {
          remember: !!payload.remember,
          clientId: user.clientId,
          ttlMs: _sessionTtlMs(!!payload.remember),
        },
        { ip: ctx && ctx.ip, ua: ctx && ctx.ua }
      );

      AuditService.log(
        { action: AUDIT_ACTION.LOGIN, module: AUDIT_MODULE.CLIENT_AUTH, entityId: user.id },
        { userId: user.id, userEmail: user.email }
      );

      return Response.ok({
        session: {
          token: created.token,
          expiresAt: created.payload.expiresAt,
          remember: created.payload.remember,
        },
        user: _publicUserView(user, client),
        // Permissions matrix is loaded from Roles + Permissions sheets.
        // The CLIENT role holds only `portal.*` entries — see
        // src/00-config/Permissions.gs.
        permissions: PermissionService.listForRole(ROLE_CODES.CLIENT),
      });
    });
  }

  // ---------- logout ----------

  function logout(_payload, ctx) {
    if (ctx && ctx.sessionToken) {
      SessionStore.destroy(ctx.sessionToken);
      AuditService.log(
        {
          action: AUDIT_ACTION.LOGOUT,
          module: AUDIT_MODULE.CLIENT_AUTH,
          entityId: ctx.userId || null,
        },
        ctx
      );
    }
    return Response.ok({ ok: true });
  }

  // ---------- forgot password ----------

  function forgot(payload, ctx) {
    ClientAuthValidator.validateForgot(payload);
    const email = String(payload.email).trim().toLowerCase();

    LockHelper.withLock(function () {
      const user = ClientUserRepository.findByEmail(email);
      if (!user) {
        Log.info('clientAuth.forgot.unknown_email', { email: email });
        return;
      }
      if (user.status === USER_STATUS.INACTIVE) {
        Log.info('clientAuth.forgot.inactive', { userId: user.id });
        return;
      }

      const token = _generateResetToken();
      const expiryIso = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
      ClientUserRepository.setResetToken(user.id, token, expiryIso, { userId: 'system' });

      const base = _webAppBaseUrl();
      // Portal reset link — the `app=portal` param routes doGet() to
      // the portal shell so the client lands on the portal reset page,
      // not the staff one.
      const resetLink =
        base +
        (base.indexOf('?') === -1 ? '?' : '&') +
        'app=portal&route=reset&token=' +
        encodeURIComponent(token) +
        '&email=' +
        encodeURIComponent(user.email);

      try {
        EmailService.sendPasswordReset({
          email: user.email,
          resetLink: resetLink,
          expiryMs: RESET_TOKEN_TTL_MS,
        });
      } catch (e) {
        Log.error('clientAuth.forgot.email_failed', { userId: user.id, err: String(e) });
      }

      AuditService.log(
        {
          action: AUDIT_ACTION.PASSWORD_RESET,
          module: AUDIT_MODULE.CLIENT_AUTH,
          entityId: user.id,
          newValue: { stage: 'requested' },
        },
        { userId: user.id, userEmail: user.email, ip: ctx && ctx.ip }
      );
    });

    return Response.ok({
      ok: true,
      message: 'If an account with that email exists, a reset link has been sent.',
    });
  }

  // ---------- reset password ----------

  function reset(payload, ctx) {
    ClientAuthValidator.validateReset(payload);
    const email = String(payload.email).trim().toLowerCase();

    return LockHelper.withLock(function () {
      const user = ClientUserRepository.findByEmail(email);
      if (!user || !user.passwordResetToken) {
        throw AuthError('Invalid or expired reset link.');
      }
      if (!Hasher_.constantTimeEqual_(String(user.passwordResetToken), String(payload.token))) {
        throw AuthError('Invalid or expired reset link.');
      }
      const expiry = user.passwordResetExpiry ? new Date(user.passwordResetExpiry) : null;
      if (!expiry || isNaN(expiry.getTime()) || expiry.getTime() < Date.now()) {
        throw AuthError('Invalid or expired reset link.');
      }

      const newHash = Hasher.hash(payload.newPassword);
      ClientUserRepository.updatePassword(user.id, newHash, { userId: 'system' });
      SessionStore.destroyForUser(user.id);

      try {
        EmailService.sendPasswordChangedNotice(user.email);
      } catch (e) {
        Log.warn('clientAuth.reset.notice_email_failed', { err: String(e) });
      }

      AuditService.log(
        {
          action: AUDIT_ACTION.PASSWORD_RESET,
          module: AUDIT_MODULE.CLIENT_AUTH,
          entityId: user.id,
          newValue: { stage: 'completed' },
        },
        { userId: user.id, userEmail: user.email, ip: ctx && ctx.ip }
      );

      return Response.ok({ ok: true });
    });
  }

  // ---------- change password (authenticated) ----------

  function changePassword(payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (ctx.roleCode !== ROLE_CODES.CLIENT) {
      throw AuthError('Portal password change is only available to client users.');
    }
    ClientAuthValidator.validateChangePassword(payload);

    return LockHelper.withLock(function () {
      const user = ClientUserRepository.findById(ctx.userId);
      if (!user) throw AuthError('Session is stale. Please sign in again.');

      const ok = Hasher.verify(payload.oldPassword, user.passwordHash);
      if (!ok) {
        AuditService.log(
          {
            action: AUDIT_ACTION.LOGIN_FAILED,
            module: AUDIT_MODULE.CLIENT_AUTH,
            entityId: user.id,
            newValue: { reason: 'bad_old_password_during_change' },
          },
          ctx
        );
        throw ValidationError('Current password is incorrect.', {
          oldPassword: 'Current password is incorrect.',
        });
      }

      const newHash = Hasher.hash(payload.newPassword);
      ClientUserRepository.updatePassword(user.id, newHash, ctx);
      SessionStore.destroyForUser(user.id);

      try {
        EmailService.sendPasswordChangedNotice(user.email);
      } catch (e) {
        Log.warn('clientAuth.change.notice_email_failed', { err: String(e) });
      }

      AuditService.log(
        { action: AUDIT_ACTION.PASSWORD_CHANGE, module: AUDIT_MODULE.CLIENT_AUTH, entityId: user.id },
        ctx
      );

      return Response.ok({ ok: true, requireReLogin: true });
    });
  }

  // ---------- me (session bootstrap) ----------

  function me(_payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    if (ctx.roleCode !== ROLE_CODES.CLIENT) {
      throw AuthError('Not a client session.');
    }
    const user = ClientUserRepository.findById(ctx.userId);
    if (!user) throw AuthError('Session is stale. Please sign in again.');
    const client = user.clientId ? ClientRepository.findById(user.clientId) : null;
    return Response.ok({
      user: _publicUserView(user, client),
      permissions: PermissionService.listForRole(ROLE_CODES.CLIENT),
    });
  }

  return {
    login: login,
    logout: logout,
    forgot: forgot,
    reset: reset,
    changePassword: changePassword,
    me: me,
  };
})();
