/**
 * AuthService — the only place the codebase touches passwords.
 *
 * All state-changing operations acquire a script lock so parallel login /
 * reset attempts cannot race on the user row (which stores failedLoginCount
 * and passwordResetToken).
 *
 * Public surface:
 *   - login(payload, ctx)          → { session, user, permissions }
 *   - logout(payload, ctx)         → { ok: true }
 *   - forgot(payload, ctx)         → { ok: true }  (silent on non-existent email)
 *   - reset(payload, ctx)          → { ok: true }
 *   - changePassword(payload, ctx) → { ok: true, requireReLogin: true }
 *   - me(ctx)                      → { user, permissions }
 */

const AuthService = (function () {
  const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

  function _generateResetToken() {
    // 48-hex = 192 bits of entropy. More than sufficient for a single-use link.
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

  function _publicUserView(user) {
    if (!user) return null;
    const role = user.roleId ? RoleRepository.findById(user.roleId) : null;
    // Pull a friendly display name from the linked Employee row when
    // available. Fallback: the part of the email before '@'. Used by
    // the topbar user chip and the "Welcome …" toast — the UI already
    // codes `user.displayName || user.name || user.email` so this is
    // a pure enhancement (no client changes required to consume it).
    let displayName = null;
    let departmentId = null;
    if (user.employeeId) {
      const emp = EmployeeRepository.findById(user.employeeId);
      if (emp) {
        const full = [emp.firstName, emp.lastName].filter(Boolean).join(' ').trim();
        if (full) displayName = full;
        // Expose the linked employee's department to the client so the
        // Field Ops CA form can auto-select "Unit Pengaju" without an
        // extra RPC round-trip. Backend still validates independently.
        departmentId = emp.departmentId || null;
      }
    }
    if (!displayName && user.email) {
      displayName = String(user.email).split('@')[0];
    }
    return {
      id: user.id,
      email: user.email,
      displayName: displayName,
      roleId: user.roleId,
      roleCode: role ? role.code : null,
      roleName: role ? role.name : null,
      employeeId: user.employeeId || null,
      departmentId: departmentId,
      status: user.status,
      lastLoginAt: user.lastLoginAt || null,
      // Phase 2j — UI theme preference. Blank / missing = 'auto' (follow OS).
      theme: _normaliseTheme(user.theme),
    };
  }

  function _normaliseTheme(raw) {
    const v = String(raw || '').trim().toLowerCase();
    if (v === USER_THEME.LIGHT || v === USER_THEME.DARK) return v;
    return USER_THEME.AUTO;
  }

  function _requireActive(user) {
    if (!user) throw AuthError('Invalid email or password.');
    if (user.status === USER_STATUS.LOCKED) {
      throw AuthError('Account locked after too many failed attempts. Contact your administrator.');
    }
    if (user.status === USER_STATUS.INACTIVE) {
      throw AuthError('Account is inactive. Contact your administrator.');
    }
  }

  /**
   * Auto-link a User to an Employee record by shared email address.
   *
   * Onboarding UX helper (Phase 3a follow-up): when a User row has an
   * empty `employeeId` but there is an Employee row with the same email
   * (case-insensitive), we set the link automatically instead of forcing
   * an admin to paste the ID by hand. This unblocks the Timesheet module
   * (which requires `ctx.employeeId`) for legitimate self-onboarded
   * accounts.
   *
   * Safety:
   *   - No-op when user.employeeId is already set (never overrides).
   *   - No-op when there is no matching Employee row (many admin /
   *     outsource accounts intentionally have no Employee — those users
   *     will continue to see the "not linked" message where appropriate).
   *   - Email uniqueness is already enforced by EmployeeRepository.insert
   *     and .update, so at most one candidate can exist.
   *   - Records an audit trail with `reason: 'auto_link_by_email'`.
   *
   * @param user Raw User record (with .id, .email, .employeeId).
   * @param ctx  Actor context. If missing, we synthesise a 'system' actor
   *             so the initial link during `login()` (before session
   *             exists) still audits cleanly.
   * @return The linked employee id (string) when a link was newly made,
   *         or null when nothing changed.
   */
  function _autoLinkEmployeeByEmail(user, ctx) {
    if (!user || user.employeeId) return null;
    if (!user.email) return null;

    let emp = null;
    try {
      emp = EmployeeRepository.findByEmail(user.email);
    } catch (e) {
      Log.warn('auth.autolink.lookup_failed', { userId: user.id, err: String(e) });
      return null;
    }
    if (!emp || !emp.id) return null;

    const actorCtx = (ctx && ctx.userId)
      ? ctx
      : { userId: 'system', userEmail: user.email };

    try {
      UserRepository.update(user.id, { employeeId: emp.id }, actorCtx);
    } catch (e) {
      Log.warn('auth.autolink.update_failed', {
        userId: user.id,
        employeeId: emp.id,
        err: String(e),
      });
      return null;
    }

    try {
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.USER,
          entityId: user.id,
          oldValue: { employeeId: null },
          newValue: { employeeId: emp.id, reason: 'auto_link_by_email' },
        },
        actorCtx
      );
    } catch (e) {
      Log.warn('auth.autolink.audit_failed', { userId: user.id, err: String(e) });
    }

    Log.info('auth.autolink.success', {
      userId: user.id,
      employeeId: emp.id,
      email: user.email,
    });
    return emp.id;
  }

  // ---------- login ----------

  function login(payload, ctx) {
    AuthValidator.validateLogin(payload);
    const email = String(payload.email || '').trim().toLowerCase();

    return LockHelper.withLock(function () {
      const user = UserRepository.findByEmail(email);

      // Uniform error to prevent user enumeration.
      const genericFail = AuthError('Invalid email or password.');

      if (!user) {
        AuditService.log(
          { action: AUDIT_ACTION.LOGIN_FAILED, module: AUDIT_MODULE.AUTH, newValue: { email: email, reason: 'unknown_email' } },
          { userId: 'anonymous', ip: ctx && ctx.ip, ua: ctx && ctx.ua }
        );
        throw genericFail;
      }

      if (user.status === USER_STATUS.LOCKED) {
        AuditService.log(
          { action: AUDIT_ACTION.LOGIN_FAILED, module: AUDIT_MODULE.AUTH, entityId: user.id, newValue: { reason: 'locked' } },
          { userId: user.id, userEmail: user.email }
        );
        throw AuthError('Account locked after too many failed attempts. Contact your administrator.');
      }
      if (user.status === USER_STATUS.INACTIVE) {
        throw AuthError('Account is inactive. Contact your administrator.');
      }

      const ok = Hasher.verify(payload.password, user.passwordHash);
      if (!ok) {
        UserRepository.recordFailedLogin(user.id, { userId: 'system' });
        AuditService.log(
          { action: AUDIT_ACTION.LOGIN_FAILED, module: AUDIT_MODULE.AUTH, entityId: user.id, newValue: { reason: 'bad_password' } },
          { userId: user.id, userEmail: user.email }
        );
        throw genericFail;
      }

      // Success. Bump lastLoginAt, clear failure counter.
      UserRepository.recordSuccessfulLogin(user.id, { userId: 'system' });

      const role = RoleRepository.findById(user.roleId);
      if (!role) {
        throw AuthError('Your account has no role assigned. Contact your administrator.');
      }

      // Phase 3a follow-up — if this User row has no Employee link but an
      // Employee record with the same email exists, wire them up now so
      // the new session carries the correct employeeId from the start.
      const linkedEmpId = _autoLinkEmployeeByEmail(user, { userId: 'system' });
      const effectiveEmployeeId = linkedEmpId || user.employeeId || null;

      const created = SessionStore.create(
        user.id,
        role.code,
        effectiveEmployeeId,
        !!payload.remember,
        { ip: ctx && ctx.ip, ua: ctx && ctx.ua }
      );

      AuditService.log(
        { action: AUDIT_ACTION.LOGIN, module: AUDIT_MODULE.AUTH, entityId: user.id },
        { userId: user.id, userEmail: user.email }
      );

      // Re-read the user if we linked an employee mid-flow so the
      // client-facing user view reflects the fresh employeeId.
      const publicUser = linkedEmpId
        ? (UserRepository.findById(user.id) || user)
        : user;

      return Response.ok({
        session: {
          token: created.token,
          expiresAt: created.payload.expiresAt,
          remember: created.payload.remember,
        },
        user: _publicUserView(publicUser),
        permissions: PermissionService.listForRole(role.code),
      });
    });
  }

  // ---------- logout ----------

  function logout(_payload, ctx) {
    if (ctx && ctx.sessionToken) {
      SessionStore.destroy(ctx.sessionToken);
      AuditService.log(
        { action: AUDIT_ACTION.LOGOUT, module: AUDIT_MODULE.AUTH, entityId: ctx.userId || null },
        ctx
      );
    }
    return Response.ok({ ok: true });
  }

  // ---------- forgot password ----------

  /**
   * Silent-on-unknown-email: we return ok regardless of whether the email
   * exists to prevent enumeration. If the user does exist, we generate a
   * short-lived reset token and email them a link.
   */
  function forgot(payload, ctx) {
    AuthValidator.validateForgot(payload);
    const email = String(payload.email).trim().toLowerCase();

    LockHelper.withLock(function () {
      const user = UserRepository.findByEmail(email);
      if (!user) {
        Log.info('auth.forgot.unknown_email', { email: email });
        return;
      }
      if (user.status === USER_STATUS.INACTIVE) {
        Log.info('auth.forgot.inactive', { userId: user.id });
        return;
      }

      const token = _generateResetToken();
      const expiryIso = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
      UserRepository.setResetToken(user.id, token, expiryIso, { userId: 'system' });

      const base = _webAppBaseUrl();
      const resetLink =
        base +
        (base.indexOf('?') === -1 ? '?' : '&') +
        'route=reset&token=' +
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
        Log.error('auth.forgot.email_failed', { userId: user.id, err: String(e) });
      }

      AuditService.log(
        { action: AUDIT_ACTION.PASSWORD_RESET, module: AUDIT_MODULE.AUTH, entityId: user.id, newValue: { stage: 'requested' } },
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
    AuthValidator.validateReset(payload);
    const email = String(payload.email).trim().toLowerCase();

    return LockHelper.withLock(function () {
      const user = UserRepository.findByEmail(email);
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
      UserRepository.updatePassword(user.id, newHash, { userId: 'system' });
      SessionStore.destroyForUser(user.id);

      try {
        EmailService.sendPasswordChangedNotice(user.email);
      } catch (e) {
        Log.warn('auth.reset.notice_email_failed', { err: String(e) });
      }

      AuditService.log(
        { action: AUDIT_ACTION.PASSWORD_RESET, module: AUDIT_MODULE.AUTH, entityId: user.id, newValue: { stage: 'completed' } },
        { userId: user.id, userEmail: user.email, ip: ctx && ctx.ip }
      );

      return Response.ok({ ok: true });
    });
  }

  // ---------- change password (authenticated) ----------

  function changePassword(payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    AuthValidator.validateChangePassword(payload);

    return LockHelper.withLock(function () {
      const user = UserRepository.findById(ctx.userId);
      if (!user) throw AuthError('Session is stale. Please sign in again.');

      const ok = Hasher.verify(payload.oldPassword, user.passwordHash);
      if (!ok) {
        AuditService.log(
          { action: AUDIT_ACTION.LOGIN_FAILED, module: AUDIT_MODULE.AUTH, entityId: user.id, newValue: { reason: 'bad_old_password_during_change' } },
          ctx
        );
        throw ValidationError('Current password is incorrect.', {
          oldPassword: 'Current password is incorrect.',
        });
      }

      const newHash = Hasher.hash(payload.newPassword);
      UserRepository.updatePassword(user.id, newHash, ctx);
      SessionStore.destroyForUser(user.id);

      try {
        EmailService.sendPasswordChangedNotice(user.email);
      } catch (e) {
        Log.warn('auth.change.notice_email_failed', { err: String(e) });
      }

      AuditService.log(
        { action: AUDIT_ACTION.PASSWORD_CHANGE, module: AUDIT_MODULE.AUTH, entityId: user.id },
        ctx
      );

      return Response.ok({ ok: true, requireReLogin: true });
    });
  }

  // ---------- me (session bootstrap) ----------

  function me(_payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    let user = UserRepository.findById(ctx.userId);
    if (!user) throw AuthError('Session is stale. Please sign in again.');

    // Phase 3a follow-up — auto-link on every bootstrap. If the session
    // was created before the Employee row existed (or before the link
    // was persisted), the client would otherwise see `employeeId: null`
    // and hit "not linked to an employee record" errors in Timesheet /
    // any other module scoped by ctx.employeeId. This heals the session
    // in-place so the very next RPC picks up the correct employeeId
    // (Router.gs reads it from SessionStore on every call).
    if (!user.employeeId) {
      const linkedEmpId = _autoLinkEmployeeByEmail(user, ctx);
      if (linkedEmpId) {
        user = UserRepository.findById(ctx.userId) || user;
        if (ctx.sessionToken) {
          try {
            SessionStore.setEmployeeId(ctx.sessionToken, linkedEmpId);
          } catch (e) {
            Log.warn('auth.me.session_patch_failed', {
              userId: ctx.userId,
              err: String(e),
            });
          }
        }
      }
    }

    return Response.ok({
      user: _publicUserView(user),
      permissions: PermissionService.listForRole(ctx.roleCode),
    });
  }

  // ---------- setTheme (Phase 2j) ----------
  //
  // Persists the user's UI theme choice. Called from the top-bar toggle
  // and the Preferences → Appearance form. Any authenticated user may
  // change their own theme — the RPC does not accept a `userId`
  // parameter. Errors are non-blocking on the client (the theme still
  // applies locally via localStorage; failure only means the next fresh
  // login on another device won't pick it up automatically).
  function setTheme(payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError('Not authenticated.');
    AuthValidator.validateSetTheme(payload);
    const theme = _normaliseTheme(payload.theme);

    const user = UserRepository.findById(ctx.userId);
    if (!user) throw AuthError('Session is stale. Please sign in again.');

    const previousTheme = _normaliseTheme(user.theme);
    if (previousTheme === theme) {
      return Response.ok({ user: _publicUserView(user) });
    }

    UserRepository.update(ctx.userId, { theme: theme }, ctx);
    const updated = UserRepository.findById(ctx.userId);

    AuditService.log(
      {
        action: AUDIT_ACTION.UPDATE,
        module: AUDIT_MODULE.USER,
        entityId: ctx.userId,
        oldValue: { theme: previousTheme },
        newValue: { theme: theme },
      },
      ctx
    );

    return Response.ok({ user: _publicUserView(updated) });
  }

  return {
    login: login,
    logout: logout,
    forgot: forgot,
    reset: reset,
    changePassword: changePassword,
    me: me,
    setTheme: setTheme,
  };
})();

/**
 * Private helper — constant-time string equality for reset tokens.
 * Lives on a Hasher_ shim so we don't expand the public Hasher API just for
 * this use.
 */
const Hasher_ = (function () {
  function constantTimeEqual_(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }
  return { constantTimeEqual_: constantTimeEqual_ };
})();
