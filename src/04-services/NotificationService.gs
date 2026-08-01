/**
 * NotificationService — the app's fan-out layer for in-app notifications.
 *
 * Two responsibilities:
 *   1. Emit — called by other services (ApprovalService, ExpenseService)
 *      via a small set of high-level helpers (`emitExpenseSubmitted`,
 *      `emitExpenseApproved`, …). These build category-appropriate
 *      title/body/link and fan out to the right recipient set.
 *   2. Query — list, unread count, mark-as-read for the Bell UI.
 *
 * Design notes:
 *   - **Emits never throw.** Notifications are a side-effect on top of
 *     a business action; if something goes wrong (a userId can't be
 *     resolved, the repository is slow) the parent action must still
 *     succeed. Failures land in `console.warn` and are swallowed.
 *   - **Recipient resolution is centralised** so each emitter just
 *     names *which* audience it wants (`next-approver`, `requester`,
 *     `all-approvers-so-far`) and doesn't know about roles.
 *   - **Email side-channel** (Phase 1f-β2) reads `emailStatus` on
 *     each row. β1 leaves the column blank so β2 can decide per
 *     category / per user without a data migration.
 */

const NotificationService = (function () {

  // -----------------------------------------------------------------
  // Emit helpers — the public surface other services call.
  // Every function is best-effort and never throws.
  // -----------------------------------------------------------------

  /**
   * Fired when an expense is first submitted to the approval chain.
   * Notifies the person(s) at the current step.
   */
  function emitExpenseSubmitted(expense, chain, ctx) {
    if (!expense || !chain) return;
    _safe(function () {
      // If the chain skipped straight to Approved (self-approval on
      // a PM-owned expense at low amounts), emit the terminal event
      // instead of a step-pending notification.
      if (chain.terminal && chain.terminalReason === 'approved') {
        emitExpenseApproved(expense, chain, ctx);
        return;
      }
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, expense);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_STEP_PENDING,
        title: 'Expense awaiting your approval',
        body: _requesterLabel(ctx) + ' submitted ' + expense.expenseNumber +
          ' (' + _amount(expense) + '). Step ' + (chain.currentIndex + 1) +
          ' of ' + chain.steps.length + ' — ' + _roleLabel(step.role) + '.',
        link: '#/expenses/' + expense.id,
        relatedType: 'expense',
        relatedId: expense.id,
      }, ctx);
    });
  }

  /**
   * Fired when a step is approved and the chain advances to the next
   * step. Notifies whoever is now on the hook.
   */
  function emitExpenseStepAdvanced(expense, chain, ctx) {
    if (!expense || !chain || chain.terminal) return;
    _safe(function () {
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, expense);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_STEP_PENDING,
        title: 'Expense awaiting your approval',
        body: _actorLabel(ctx) + ' approved ' + expense.expenseNumber +
          '. Now waiting on ' + _roleLabel(step.role) + ' — step ' +
          (chain.currentIndex + 1) + ' of ' + chain.steps.length + '.',
        link: '#/expenses/' + expense.id,
        relatedType: 'expense',
        relatedId: expense.id,
      }, ctx);
    });
  }

  /**
   * Fired when the final step approves — the expense is fully
   * approved and ready for payment.
   */
  function emitExpenseApproved(expense, chain, ctx) {
    if (!expense) return;
    _safe(function () {
      const recipients = [expense.requesterId].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_APPROVED,
        title: 'Your expense was approved',
        body: expense.expenseNumber + ' (' + _amount(expense) +
          ') is fully approved and ready for payment by Finance.',
        link: '#/expenses/' + expense.id,
        relatedType: 'expense',
        relatedId: expense.id,
      }, ctx);
    });
  }

  function emitExpenseRejected(expense, chain, ctx, reason) {
    if (!expense) return;
    _safe(function () {
      const recipients = [expense.requesterId].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_REJECTED,
        title: 'Your expense was rejected',
        body: expense.expenseNumber + ' was rejected by ' + _actorLabel(ctx) +
          '. Reason: ' + (reason || '(no reason given)') + '. You can revise and re-submit.',
        link: '#/expenses/' + expense.id,
        relatedType: 'expense',
        relatedId: expense.id,
      }, ctx);
    });
  }

  function emitExpensePaid(expense, ctx) {
    if (!expense) return;
    _safe(function () {
      const recipients = [expense.requesterId].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.APPROVAL,
        type: NOTIFICATION_TYPE.EXPENSE_PAID,
        title: 'Expense marked as paid',
        body: expense.expenseNumber + ' (' + _amount(expense) +
          ') was marked paid by Finance' +
          (expense.paymentReference ? ' — ref: ' + expense.paymentReference : '') + '.',
        link: '#/expenses/' + expense.id,
        relatedType: 'expense',
        relatedId: expense.id,
      }, ctx);
    });
  }

  function emitBudgetSubmitted(budget, chain, ctx) {
    if (!budget || !chain) return;
    _safe(function () {
      if (chain.terminal && chain.terminalReason === 'approved') {
        emitBudgetApproved(budget, chain, ctx);
        return;
      }
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, budget);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_STEP_PENDING,
        title: 'Budget awaiting your approval',
        body: 'Budget FY ' + budget.fiscalYear + ' (' + _amount({ amount: budget.totalPlanned }) +
          ') was submitted. Step ' + (chain.currentIndex + 1) + ' of ' + chain.steps.length +
          ' — ' + _roleLabel(step.role) + '.',
        link: '#/budgets/' + budget.id,
        relatedType: 'budget',
        relatedId: budget.id,
      }, ctx);
    });
  }

  function emitBudgetStepAdvanced(budget, chain, ctx) {
    if (!budget || !chain || chain.terminal) return;
    _safe(function () {
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, budget);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_STEP_PENDING,
        title: 'Budget awaiting your approval',
        body: _actorLabel(ctx) + ' approved Budget FY ' + budget.fiscalYear +
          '. Now waiting on ' + _roleLabel(step.role) + '.',
        link: '#/budgets/' + budget.id,
        relatedType: 'budget',
        relatedId: budget.id,
      }, ctx);
    });
  }

  function emitBudgetApproved(budget, chain, ctx) {
    if (!budget) return;
    _safe(function () {
      const recipients = [budget.createdBy].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_APPROVED,
        title: 'Budget approved',
        body: 'Budget FY ' + budget.fiscalYear + ' (' + _amount({ amount: budget.totalPlanned }) +
          ') is fully approved. Expenses can now be booked against it.',
        link: '#/budgets/' + budget.id,
        relatedType: 'budget',
        relatedId: budget.id,
      }, ctx);
    });
  }

  function emitBudgetRejected(budget, chain, ctx, reason) {
    if (!budget) return;
    _safe(function () {
      const recipients = [budget.createdBy].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REJECTED,
        title: 'Budget rejected',
        body: 'Budget FY ' + budget.fiscalYear + ' was rejected by ' + _actorLabel(ctx) +
          '. Reason: ' + (reason || '(no reason given)') + '. Revise and re-submit.',
        link: '#/budgets/' + budget.id,
        relatedType: 'budget',
        relatedId: budget.id,
      }, ctx);
    });
  }

  // -----------------------------------------------------------------
  // Query API — used by NotificationController + the Bell UI
  // -----------------------------------------------------------------

  /**
   * List notifications for the caller. Optional filters:
   *   - unread: only unread rows
   *   - limit:  cap results (default 50)
   *   - since:  ISO timestamp — only rows created after
   */
  function list(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('notification', 'read');
    const opts = payload || {};
    let rows = NotificationRepository.findByUser(ctx.userId);

    if (opts.unread) rows = rows.filter(function (n) { return !n.isRead; });
    if (opts.since) {
      rows = rows.filter(function (n) {
        return String(n.createdAt || '') > String(opts.since);
      });
    }
    const limit = Number(opts.limit) || 50;
    return Response.ok({
      rows: rows.slice(0, limit).map(_decorate),
      unreadCount: rows.filter(function (n) { return !n.isRead; }).length,
      total: rows.length,
    });
  }

  function unreadCount(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('notification', 'read');
    const unread = NotificationRepository.findUnreadForUser(ctx.userId);
    return Response.ok({ count: unread.length });
  }

  function markRead(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('notification', 'update');
    const ids = Array.isArray(payload && payload.ids) ? payload.ids :
      (payload && payload.id ? [payload.id] : []);
    if (!ids.length) throw ValidationError('id or ids is required.');

    // Enforce ownership — a user can only mark their own rows read.
    const notMine = ids.filter(function (id) {
      const rec = NotificationRepository.findById(id);
      return rec && rec.userId !== ctx.userId;
    });
    if (notMine.length) throw PermissionError('notification', 'update');

    const touched = NotificationRepository.markManyRead(ids, ctx);
    return Response.ok({ marked: touched });
  }

  function markAllRead(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('notification', 'update');
    const unread = NotificationRepository.findUnreadForUser(ctx.userId);
    const ids = unread.map(function (n) { return n.id; });
    const touched = NotificationRepository.markManyRead(ids, ctx);
    return Response.ok({ marked: touched });
  }

  // -----------------------------------------------------------------
  // Recipient resolution — role → user ids
  // -----------------------------------------------------------------

  function _resolveApproversForStep(step, subject) {
    if (!step) return [];
    // PM step is project-scoped: look up the active PM assignment.
    if (step.role === 'PM' && subject && subject.projectId) {
      return _projectManagersFor(subject.projectId);
    }
    // Finance and Director are role-wide.
    return _usersWithRoleCode(step.role);
  }

  function _usersWithRoleCode(roleCode) {
    // Look up the role id, then all users bound to it.
    try {
      const role = RoleRepository.findByCode(roleCode);
      if (!role) return [];
      const users = UserRepository.findAll().filter(function (u) {
        return u.roleId === role.id
          && u.status === USER_STATUS.ACTIVE
          && !u.isDeleted;
      });
      return users.map(function (u) { return u.id; });
    } catch (e) {
      console.warn('NotificationService: failed to resolve users for role ' + roleCode + ': ' + e.message);
      return [];
    }
  }

  function _projectManagersFor(projectId) {
    try {
      const assignments = AssignmentRepository.findByProject(projectId).filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER;
      });
      const employeeIds = assignments.map(function (a) { return a.employeeId; });
      // Map employee ids → user ids (an employee may or may not have a login).
      const users = UserRepository.findAll().filter(function (u) {
        return u.employeeId && employeeIds.indexOf(u.employeeId) !== -1;
      });
      return users.map(function (u) { return u.id; });
    } catch (e) {
      console.warn('NotificationService: failed to resolve PM for project ' + projectId + ': ' + e.message);
      return [];
    }
  }

  // -----------------------------------------------------------------
  // Internals
  // -----------------------------------------------------------------

  /**
   * Fan out one notification body to a set of user ids. Deduplicates
   * the recipient list so a user gets exactly one row per event even
   * if they're both PM and Finance on the same project.
   */
  function _emitToMany(userIds, body, ctx) {
    if (!userIds || !userIds.length) return [];
    const seen = {};
    const rows = [];
    userIds.forEach(function (uid) {
      if (!uid || seen[uid]) return;
      seen[uid] = true;
      rows.push(Object.assign({}, body, { userId: uid }));
    });
    if (!rows.length) return [];
    return NotificationRepository.insertMany(rows, ctx);
  }

  function _safe(fn) {
    try { fn(); } catch (e) {
      // Swallowed on purpose — a broken notification must never take
      // down the parent business action.
      console.warn('NotificationService emit failed: ' + (e && e.message));
    }
  }

  function _currentStep(chain) {
    if (!chain || chain.terminal || !chain.steps) return null;
    return chain.steps[chain.currentIndex] || null;
  }

  function _roleLabel(role) {
    return {
      PM: 'Project Manager',
      FINANCE: 'Finance',
      DIRECTOR: 'Director',
      OM: 'Operation Manager',
    }[role] || role;
  }

  function _actorLabel(ctx) {
    if (!ctx) return 'Someone';
    return ctx.userLabel || ctx.userEmail || 'Someone';
  }

  function _requesterLabel(ctx) {
    return _actorLabel(ctx);
  }

  function _amount(rec) {
    const cur = (rec && rec.currency) || Config.DEFAULT_CURRENCY || 'IDR';
    return cur + ' ' + (Number(rec && rec.amount) || 0).toLocaleString();
  }

  function _decorate(n) {
    return Object.assign({}, n, {
      isRead: !!n.isRead,
      relativeTime: _relative(n.createdAt),
    });
  }

  function _relative(iso) {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (isNaN(t)) return '';
    const diff = Date.now() - t;
    const s = Math.floor(diff / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 7 * 86400) return Math.floor(s / 86400) + 'd ago';
    return new Date(t).toISOString().substring(0, 10);
  }

  return {
    // Emit
    emitExpenseSubmitted: emitExpenseSubmitted,
    emitExpenseStepAdvanced: emitExpenseStepAdvanced,
    emitExpenseApproved: emitExpenseApproved,
    emitExpenseRejected: emitExpenseRejected,
    emitExpensePaid: emitExpensePaid,
    emitBudgetSubmitted: emitBudgetSubmitted,
    emitBudgetStepAdvanced: emitBudgetStepAdvanced,
    emitBudgetApproved: emitBudgetApproved,
    emitBudgetRejected: emitBudgetRejected,

    // Query
    list: list,
    unreadCount: unreadCount,
    markRead: markRead,
    markAllRead: markAllRead,
  };
})();
