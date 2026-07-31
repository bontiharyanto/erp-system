/**
 * UserManagementService — admin-facing user administration surface.
 *
 * This is the "Settings → Users" tab: list every user, create a new one,
 * change their role, unlock a locked account, send a password-reset link,
 * or deactivate/reactivate them. All operations require ADMIN.
 *
 * Not to be confused with:
 *   - AuthService     — handles the *user's own* login / logout / reset flow
 *   - UserRepository  — raw CRUD on the Users sheet (invoked from here)
 *
 * Public surface (all guarded by PermissionService.require('user',...)):
 *   list(payload, ctx)              → { users[], roles[] }
 *   create(payload, ctx)            → { user, tempPassword }
 *   updateRole(payload, ctx)        → { user }
 *   setActive(payload, ctx)         → { user }              (active|inactive)
 *   unlock(payload, ctx)            → { user }              (clears lockout)
 *   sendPasswordReset(payload, ctx) → { ok: true }
 *
 * Design notes:
 *   - Every mutating op is wrapped in LockHelper.withLock to avoid racing
 *     with concurrent logins (which write to `failedLoginCount`).
 *   - Role change / status change auto-purges the target user's sessions
 *     via UserRepository._purgeSessionsIfSecurityRelevant, so the new
 *     posture takes effect immediately.
 *   - Passwords are hashed via the same Hasher used by AuthService — we
 *     do NOT ship a second hashing path.
 *   - Admin cannot demote themselves or lock themselves out; those ops
 *     throw ValidationError with a clear message.
 *   - Send-reset just calls the same forgot() plumbing minus the silent-
 *     on-unknown-email envelope: this is an admin action, so we're happy
 *     to tell them the email doesn't exist.
 */

const UserManagementService = (function () {
  const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes — matches AuthService
  // Local alias for the validator rule bag; matches the convention used by
  // every file in src/05-validators. Without this, _validateCreate throws
  // "R is not defined" the moment the New User modal is submitted.
  const R = ValidatorUtil.R;

  // -----------------------------------------------------------------
  // Public — list
  // -----------------------------------------------------------------

  function list(payload, ctx) {
    PermissionService.require(ctx, 'user', 'read', 'all');

    const users = UserRepository.findAll().filter(function (u) {
      return !u.isDeleted;
    });
    const roles = RoleRepository.findAll();
    const employees = EmployeeRepository.findAll();

    const rolesById = {};
    roles.forEach(function (r) { rolesById[r.id] = r; });

    const employeesById = {};
    employees.forEach(function (e) { employeesById[e.id] = e; });

    const rows = users.map(function (u) {
      return _publicView(u, rolesById, employeesById);
    });
    // Alphabetical by email — stable, human-scannable ordering.
    rows.sort(function (a, b) {
      return String(a.email).localeCompare(String(b.email));
    });

    return Response.ok({
      users: rows,
      roles: roles.map(function (r) {
        return { id: r.id, code: r.code, name: r.name };
      }),
    });
  }

  // -----------------------------------------------------------------
  // Public — create
  // -----------------------------------------------------------------

  function create(payload, ctx) {
    PermissionService.require(ctx, 'user', 'create', 'all');
    _validateCreate(payload);

    const email = String(payload.email).trim().toLowerCase();
    const role = RoleRepository.findByCode(payload.roleCode);
    if (!role) throw ValidationError('Unknown role code.', { roleCode: 'unknown' });
    if (payload.employeeId) {
      if (!EmployeeRepository.findById(payload.employeeId)) {
        throw NotFoundError('Employee', payload.employeeId);
      }
    }

    let created;
    let tempPassword;
    LockHelper.withLock(function () {
      if (UserRepository.findByEmail(email)) {
        throw ConflictError('A user with this email already exists.', { email: email });
      }
      tempPassword = _generateTempPassword();
      const passwordHash = Hasher.hash(tempPassword);
      created = UserRepository.insert(
        {
          email: email,
          passwordHash: passwordHash,
          roleId: role.id,
          employeeId: payload.employeeId || '',
          status: USER_STATUS.ACTIVE,
          failedLoginCount: 0,
        },
        ctx
      );
      AuditService.log(
        {
          action: AUDIT_ACTION.CREATE,
          module: AUDIT_MODULE.AUTH,
          entityId: created.id,
          newValue: {
            email: email,
            roleCode: role.code,
            employeeId: payload.employeeId || null,
          },
        },
        ctx
      );
    });

    return Response.ok({
      user: _publicViewOne(created),
      tempPassword: tempPassword,
    });
  }

  // -----------------------------------------------------------------
  // Public — updateRole
  // -----------------------------------------------------------------

  function updateRole(payload, ctx) {
    PermissionService.require(ctx, 'user', 'update', 'all');
    if (!payload || !payload.userId) {
      throw ValidationError('userId is required.', { userId: 'required' });
    }
    if (!payload.roleCode) {
      throw ValidationError('roleCode is required.', { roleCode: 'required' });
    }
    const role = RoleRepository.findByCode(payload.roleCode);
    if (!role) throw ValidationError('Unknown role code.', { roleCode: 'unknown' });

    // Self-demotion guard: the admin performing the change must not
    // strip their own ADMIN grant — that would lock the system out of
    // its own admin surface until someone edits the sheet manually.
    if (payload.userId === (ctx && ctx.userId)) {
      const currentRole = ctx.roleCode;
      if (currentRole === 'ADMIN' && role.code !== 'ADMIN') {
        throw ValidationError(
          'You cannot remove your own ADMIN role. Ask another admin to do it.',
          { userId: 'self_demotion_blocked' }
        );
      }
    }

    let updated;
    LockHelper.withLock(function () {
      const user = UserRepository.findById(payload.userId);
      if (!user) throw NotFoundError('User', payload.userId);
      if (user.roleId === role.id) {
        updated = user;
        return;
      }
      const result = UserRepository.update(user.id, { roleId: role.id }, ctx);
      updated = result.newRecord;
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.AUTH,
          entityId: user.id,
          oldValue: { roleId: result.oldRecord.roleId },
          newValue: { roleId: role.id, roleCode: role.code },
        },
        ctx
      );
    });

    return Response.ok({ user: _publicViewOne(updated) });
  }

  // -----------------------------------------------------------------
  // Public — setActive
  // -----------------------------------------------------------------

  function setActive(payload, ctx) {
    PermissionService.require(ctx, 'user', 'update', 'all');
    if (!payload || !payload.userId) {
      throw ValidationError('userId is required.', { userId: 'required' });
    }
    if (typeof payload.active !== 'boolean') {
      throw ValidationError('active must be a boolean.', { active: 'invalid' });
    }
    // Self-deactivate guard — same rationale as self-demotion.
    if (payload.userId === (ctx && ctx.userId) && !payload.active) {
      throw ValidationError(
        'You cannot deactivate your own account.',
        { userId: 'self_deactivate_blocked' }
      );
    }

    let updated;
    LockHelper.withLock(function () {
      const user = UserRepository.findById(payload.userId);
      if (!user) throw NotFoundError('User', payload.userId);
      const targetStatus = payload.active ? USER_STATUS.ACTIVE : USER_STATUS.INACTIVE;
      if (user.status === targetStatus) {
        updated = user;
        return;
      }
      const patch = { status: targetStatus };
      // Reactivating clears any lockout counter — otherwise the user
      // still hits Locked immediately on next failed login.
      if (payload.active) patch.failedLoginCount = 0;
      const result = UserRepository.update(user.id, patch, ctx);
      updated = result.newRecord;
      AuditService.log(
        {
          action: payload.active
            ? AUDIT_ACTION.UPDATE
            : AUDIT_ACTION.DELETE,
          module: AUDIT_MODULE.AUTH,
          entityId: user.id,
          oldValue: { status: result.oldRecord.status },
          newValue: { status: targetStatus, reason: 'admin_setActive' },
        },
        ctx
      );
    });

    return Response.ok({ user: _publicViewOne(updated) });
  }

  // -----------------------------------------------------------------
  // Public — unlock (clears lockout after too-many-failed-logins)
  // -----------------------------------------------------------------

  function unlock(payload, ctx) {
    PermissionService.require(ctx, 'user', 'update', 'all');
    if (!payload || !payload.userId) {
      throw ValidationError('userId is required.', { userId: 'required' });
    }

    let updated;
    LockHelper.withLock(function () {
      const user = UserRepository.findById(payload.userId);
      if (!user) throw NotFoundError('User', payload.userId);
      const patch = {
        failedLoginCount: 0,
      };
      if (user.status === USER_STATUS.LOCKED) {
        patch.status = USER_STATUS.ACTIVE;
      }
      const result = UserRepository.update(user.id, patch, ctx);
      updated = result.newRecord;
      AuditService.log(
        {
          action: AUDIT_ACTION.UPDATE,
          module: AUDIT_MODULE.AUTH,
          entityId: user.id,
          oldValue: {
            status: result.oldRecord.status,
            failedLoginCount: result.oldRecord.failedLoginCount,
          },
          newValue: {
            status: updated.status,
            failedLoginCount: 0,
            reason: 'admin_unlock',
          },
        },
        ctx
      );
    });

    return Response.ok({ user: _publicViewOne(updated) });
  }

  // -----------------------------------------------------------------
  // Public — sendPasswordReset (admin-initiated)
  // -----------------------------------------------------------------

  function sendPasswordReset(payload, ctx) {
    PermissionService.require(ctx, 'user', 'update', 'all');
    if (!payload || !payload.userId) {
      throw ValidationError('userId is required.', { userId: 'required' });
    }

    let emailSent = false;
    let recipientEmail;
    LockHelper.withLock(function () {
      const user = UserRepository.findById(payload.userId);
      if (!user) throw NotFoundError('User', payload.userId);
      if (user.status === USER_STATUS.INACTIVE) {
        throw ValidationError(
          'This user is inactive; reactivate them first.',
          { userId: 'inactive' }
        );
      }
      recipientEmail = user.email;

      const token = _generateResetToken();
      const expiryIso = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();
      UserRepository.setResetToken(user.id, token, expiryIso, ctx);

      const baseUrl = _webAppBaseUrl();
      const resetLink =
        baseUrl +
        (baseUrl.indexOf('?') === -1 ? '?' : '&') +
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
        emailSent = true;
      } catch (e) {
        Log.error('user_management.reset_email_failed', {
          userId: user.id,
          err: String(e),
        });
      }

      AuditService.log(
        {
          action: AUDIT_ACTION.PASSWORD_RESET,
          module: AUDIT_MODULE.AUTH,
          entityId: user.id,
          newValue: { stage: 'admin_initiated', emailSent: emailSent },
        },
        ctx
      );
    });

    return Response.ok({
      ok: true,
      emailSent: emailSent,
      email: recipientEmail,
    });
  }

  // -----------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------

  function _publicView(user, rolesById, employeesById) {
    const role = rolesById[user.roleId];
    const employee = user.employeeId ? employeesById[user.employeeId] : null;
    return {
      id: user.id,
      email: user.email,
      roleId: user.roleId,
      roleCode: role ? role.code : null,
      roleName: role ? role.name : null,
      employeeId: user.employeeId || null,
      employeeName: employee ? employee.fullName : null,
      status: user.status,
      failedLoginCount: Number(user.failedLoginCount) || 0,
      lastLoginAt: user.lastLoginAt || null,
      createdAt: user.createdAt || null,
    };
  }

  // Convenience for after a single-record mutation: rebuild the maps.
  function _publicViewOne(user) {
    if (!user) return null;
    const rolesById = {};
    RoleRepository.findAll().forEach(function (r) { rolesById[r.id] = r; });
    const employeesById = {};
    if (user.employeeId) {
      const e = EmployeeRepository.findById(user.employeeId);
      if (e) employeesById[e.id] = e;
    }
    return _publicView(user, rolesById, employeesById);
  }

  function _validateCreate(payload) {
    ValidatorUtil.assert(
      {
        email: [R.required('Email is required.'), R.email(), R.string({ max: 255 })],
        roleCode: [R.required('Role is required.'), R.string({ min: 2, max: 32 })],
      },
      payload
    );
  }

  function _generateTempPassword() {
    // Mirrors OnInstall._generateTempPassword — 12 chars, mixed classes,
    // symbol-included so it passes the standard password validator.
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghjkmnpqrstuvwxyz';
    const digits = '23456789';
    const symbols = '!@#$%^&*';
    const all = upper + lower + digits + symbols;
    function pick(alphabet) {
      return alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    let pwd = pick(upper) + pick(lower) + pick(digits) + pick(symbols);
    while (pwd.length < 12) pwd += pick(all);
    return pwd;
  }

  function _generateResetToken() {
    // 48 hex chars = 192 bits of entropy. Matches AuthService.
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

  return {
    list: list,
    create: create,
    updateRole: updateRole,
    setActive: setActive,
    unlock: unlock,
    sendPasswordReset: sendPasswordReset,
  };
})();
