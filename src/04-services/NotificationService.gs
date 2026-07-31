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

  /**
   * Milestone reminder — sent by the daily reminder worker to every
   * active PM/OM assigned to the milestone's project. Idempotency
   * key is (userId, type, relatedId, dayBucket) so re-running the
   * worker on the same day never double-sends.
   */
  function emitMilestoneReminder(milestone, project, recipientUserIds, kind, ctx) {
    if (!milestone || !recipientUserIds || !recipientUserIds.length) return;
    _safe(function () {
      const isOverdue = kind === 'overdue';
      const dueLabel = milestone.dueDate || 'unknown';
      _emitToMany(recipientUserIds, {
        category: NOTIFICATION_CATEGORY.MILESTONE,
        type: isOverdue ? NOTIFICATION_TYPE.MILESTONE_OVERDUE : NOTIFICATION_TYPE.MILESTONE_UPCOMING,
        title: isOverdue
          ? 'Milestone overdue: ' + (milestone.name || 'unnamed')
          : 'Milestone due soon: ' + (milestone.name || 'unnamed'),
        body: (project ? project.name + ' — ' : '') +
          (milestone.name || 'unnamed') +
          (isOverdue
            ? ' was due on ' + dueLabel + ' and has not been marked completed.'
            : ' is due on ' + dueLabel + '.'),
        link: project ? '#/projects/' + project.id : '#/projects',
        relatedType: 'milestone',
        relatedId: milestone.id,
      }, ctx);
    });
  }

  /**
   * Assignment "ending soon" or "ending today" reminder — sent to the
   * assigned employee's user if they have a login, and to every PM on
   * the project (so the PM has a chance to extend before it lapses).
   */
  function emitAssignmentEndingReminder(assignment, project, recipientUserIds, kind, ctx) {
    if (!assignment || !recipientUserIds || !recipientUserIds.length) return;
    _safe(function () {
      const today = kind === 'today';
      _emitToMany(recipientUserIds, {
        category: NOTIFICATION_CATEGORY.ASSIGNMENT,
        type: today ? NOTIFICATION_TYPE.ASSIGNMENT_ENDING_TODAY : NOTIFICATION_TYPE.ASSIGNMENT_ENDING_SOON,
        title: today
          ? 'Assignment ends today'
          : 'Assignment ends in 7 days',
        body: (project ? project.name + ' — ' : '') +
          (assignment.role || 'assignment') +
          (today
            ? ' ends today (' + (assignment.endDate || '') + ').'
            : ' ends on ' + (assignment.endDate || '') + '. Extend if the resource is still needed.'),
        link: '#/assignments',
        relatedType: 'assignment',
        relatedId: assignment.id,
      }, ctx);
    });
  }

  // -----------------------------------------------------------------
  // Emit — Cash Advance (Phase 2b)
  //
  // Fires 8 events across the CA lifecycle. Rides on the same
  // `_resolveApproversForStep` + `_emitToMany` plumbing as expenses.
  // -----------------------------------------------------------------

  function emitCashAdvanceSubmitted(advance, chain, ctx) {
    if (!advance || !chain) return;
    _safe(function () {
      if (chain.terminal && chain.terminalReason === 'approved') {
        emitCashAdvanceApproved(advance, chain, ctx);
        return;
      }
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, advance);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_STEP_PENDING,
        title: 'Cash advance awaiting your approval',
        body: _requesterLabel(ctx) + ' requested ' + advance.advanceNumber +
          ' (' + _amount(advance) + '). Step ' + (chain.currentIndex + 1) +
          ' of ' + chain.steps.length + ' — ' + _roleLabel(step.role) + '.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  function emitCashAdvanceStepAdvanced(advance, chain, ctx) {
    if (!advance || !chain || chain.terminal) return;
    _safe(function () {
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, advance);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_STEP_PENDING,
        title: 'Cash advance awaiting your approval',
        body: _actorLabel(ctx) + ' approved ' + advance.advanceNumber +
          '. Now waiting on ' + _roleLabel(step.role) + ' — step ' +
          (chain.currentIndex + 1) + ' of ' + chain.steps.length + '.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  function emitCashAdvanceApproved(advance, chain, ctx) {
    if (!advance) return;
    _safe(function () {
      const recipients = [advance.requesterId].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_APPROVED,
        title: 'Your cash advance was approved',
        body: advance.advanceNumber + ' (' + _amount(advance) +
          ') is fully approved. Finance will disburse shortly.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  function emitCashAdvanceRejected(advance, chain, ctx, reason) {
    if (!advance) return;
    _safe(function () {
      const recipients = [advance.requesterId].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_REJECTED,
        title: 'Your cash advance was rejected',
        body: advance.advanceNumber + ' was rejected by ' + _actorLabel(ctx) +
          '. Reason: ' + (reason || '(no reason given)') + '. You can revise and re-submit.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  function emitCashAdvanceDisbursed(advance, ctx) {
    if (!advance) return;
    _safe(function () {
      const recipients = [advance.requesterId].filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_DISBURSED,
        title: 'Cash advance disbursed',
        body: advance.advanceNumber + ' (' + _amount(advance) +
          ') was disbursed by Finance' +
          (advance.paymentReference ? ' — ref: ' + advance.paymentReference : '') +
          '. Please settle with receipts by ' + (advance.expectedSettlementDate || 'the agreed date') + '.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  function emitCashAdvanceSettlementSubmitted(advance, ctx) {
    if (!advance) return;
    _safe(function () {
      // Phase 3k — Field Ops settlement goes to Supervisor first, then
      // OM, then Finance. Notify the CURRENT step's approvers only so
      // the earlier layers aren't flooded before their turn.
      let recipients = [];
      if (advance.type === 'FieldOps' && advance.settlementApprovalChain) {
        const chain = ApprovalService.parse(advance.settlementApprovalChain);
        const step = chain && chain.steps[chain.currentIndex];
        recipients = _resolveApproversForStep(step, advance);
      } else {
        recipients = _usersWithRoleCode('FINANCE');
      }
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_SUBMITTED,
        title: 'Cash advance settlement submitted',
        body: _actorLabel(ctx) + ' submitted settlement for ' + advance.advanceNumber +
          ' (advance ' + _amount(advance) +
          ', actual ' + _amount({ amount: advance.settlementActualAmount, currency: advance.currency }) + ').',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  /**
   * Phase 3k — a Supervisor or OM decided on a Field Ops settlement.
   *   info.decision  'approved' | 'rejected'
   *   info.chain     the freshly-advanced chain (approved case)
   *   info.reason    rejection reason (rejected case)
   *   info.actorId   the reviewer's user id
   *
   * Approved path notifies the NEXT step (or the requester + Finance
   * when the chain is terminal). Rejected path notifies the requester
   * so they can fix + re-submit.
   */
  function emitCashAdvanceSettlementDecision(advance, info, ctx) {
    if (!advance || !info) return;
    _safe(function () {
      const decision = info.decision;
      if (decision === 'approved') {
        // If chain still has steps → notify next reviewer.
        // If chain finished → notify Finance to finalize + requester.
        const chain = info.chain;
        if (chain && !chain.terminal && chain.steps[chain.currentIndex]) {
          const nextStep = chain.steps[chain.currentIndex];
          const recipients = _resolveApproversForStep(nextStep, advance);
          _emitToMany(recipients, {
            category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
            type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_APPROVED,
            title: 'Settlement approved — your turn',
            body: 'Settlement for ' + advance.advanceNumber + ' approved by ' +
              _actorLabel(ctx) + '. Please review.',
            link: '#/cash-advances/' + advance.id,
            relatedType: 'cashAdvance',
            relatedId: advance.id,
          }, ctx);
        } else {
          // Chain terminal — Finance takes over + requester informed.
          const finance = _usersWithRoleCode('FINANCE');
          const combined = finance.slice();
          if (advance.requesterId && combined.indexOf(advance.requesterId) === -1) {
            combined.push(advance.requesterId);
          }
          _emitToMany(combined, {
            category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
            type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_APPROVED,
            title: 'Settlement ready for Finance',
            body: 'Settlement for ' + advance.advanceNumber +
              ' cleared Supervisor + OM review. Finance to finalize.',
            link: '#/cash-advances/' + advance.id,
            relatedType: 'cashAdvance',
            relatedId: advance.id,
          }, ctx);
        }
        return;
      }
      // Rejected — send back to the requester.
      const reason = info.reason || '';
      _emitToMany([advance.requesterId].filter(Boolean), {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_REJECTED,
        title: 'Settlement rejected — please revise',
        body: 'Settlement for ' + advance.advanceNumber + ' was rejected by ' +
          _actorLabel(ctx) + '. Reason: ' + reason,
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  /**
   * Phase 3k — SLA reminder for a Disbursed Field Ops CA that is
   * approaching (offset <= 0) or past (offset > 0) its 10-day
   * settlement due date. Recipients: employee (requester), their
   * Supervisor (project + dept-manager fallback), and the project OM.
   */
  function emitCashAdvanceSettlementReminder(advance, info, ctx) {
    if (!advance || !info) return;
    _safe(function () {
      const bag = [];
      if (advance.requesterId) bag.push(advance.requesterId);
      // Supervisor recipients — mirror the settlement supervisor resolver.
      if (advance.projectId) {
        _siteSupervisorsFor(advance.projectId).forEach(function (uid) {
          if (bag.indexOf(uid) === -1) bag.push(uid);
        });
      }
      // Dept manager fallback (org-hierarchy path).
      if (advance.requesterId) {
        try {
          const u = UserRepository.findById(advance.requesterId);
          if (u && u.employeeId) {
            const mgr = _departmentManagerUserFor(u.employeeId);
            if (mgr && bag.indexOf(mgr) === -1) bag.push(mgr);
          }
        } catch (_e) { /* noop */ }
      }
      // Project OM.
      if (advance.projectId) {
        _operationManagersFor(advance.projectId).forEach(function (uid) {
          if (bag.indexOf(uid) === -1) bag.push(uid);
        });
      }
      const off = Number(info.offset);
      const days = Number(info.daysFromDue);
      const label = off < 0
        ? 'Reminder: settlement due in ' + Math.abs(off) + ' day(s)'
        : off === 0
          ? 'Settlement due TODAY'
          : 'OVERDUE: settlement ' + off + ' day(s) past due';
      _emitToMany(bag, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_REMINDER,
        title: label + ' — ' + advance.advanceNumber,
        body: 'Field visit CA ' + advance.advanceNumber +
          ' (' + _amount(advance) + ') was disbursed on ' +
          (advance.disbursedAt || 'unknown') +
          '. Employee must upload nota + submit settlement within 10 days. Days from due: ' + days + '.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  function emitCashAdvanceSettled(advance, ctx) {
    if (!advance) return;
    _safe(function () {
      const recipients = [advance.requesterId].filter(Boolean);
      const excess = Number(advance.settlementExcessAmount) || 0;
      const shortAmt = Number(advance.settlementShortAmount) || 0;
      let tail = '';
      if (excess > 0) tail = ' Please return the excess ' + _amount({ amount: excess, currency: advance.currency }) + '.';
      else if (shortAmt > 0) tail = ' A reimbursement expense (' + _amount({ amount: shortAmt, currency: advance.currency }) + ') was drafted for the overage — submit it to get reimbursed.';
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLED,
        title: 'Cash advance settled',
        body: advance.advanceNumber + ' has been settled by Finance.' + tail,
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  /**
   * Overdue reminder — fired daily by the reminder worker for every
   * Disbursed advance whose expectedSettlementDate has passed.
   *
   * Signature mirrors emitMilestoneReminder/emitAssignmentEndingReminder:
   * the caller provides the recipient list so it can pre-filter for
   * daily idempotency. When called with recipientUserIds omitted, we
   * fall back to (requester + project PMs).
   */
  function emitCashAdvanceOverdue(advance, project, recipientUserIds, ctx) {
    if (!advance) return;
    _safe(function () {
      const recipients = (recipientUserIds && recipientUserIds.length)
        ? recipientUserIds
        : [advance.requesterId]
            .concat(project ? _projectManagersFor(project.id) : [])
            .filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_OVERDUE,
        title: 'Cash advance overdue',
        body: advance.advanceNumber + ' (' + _amount(advance) +
          ') was expected to be settled by ' + (advance.expectedSettlementDate || 'the agreed date') +
          ' and is still outstanding. Please submit receipts to close it.',
        link: '#/cash-advances/' + advance.id,
        relatedType: 'cashAdvance',
        relatedId: advance.id,
      }, ctx);
    });
  }

  // -----------------------------------------------------------------
  // Emit — Project Issues (Phase 2c)
  //
  // Core lifecycle events: Reported / Assigned / Resolved / Closed +
  // Escalated (fired by the SLA sweep or manual escalate action).
  // -----------------------------------------------------------------

  function emitIssueReported(issue, ctx) {
    if (!issue) return;
    _safe(function () {
      // Notify project PMs so they know a new item hit their tray.
      const recipients = _projectManagersFor(issue.projectId);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.ISSUE,
        type: NOTIFICATION_TYPE.ISSUE_REPORTED,
        title: 'New ' + (issue.priority || 'issue') + ' issue reported',
        body: _actorLabel(ctx) + ' reported "' + (issue.title || 'issue') +
          '" (' + (issue.issueNumber || issue.id) + '). ' +
          'Category: ' + (issue.category || '—') +
          ', Priority: ' + (issue.priority || '—') + '.',
        link: '#/issues/' + issue.id,
        relatedType: 'issue',
        relatedId: issue.id,
      }, ctx);
    });
  }

  function emitIssueAssigned(issue, ctx) {
    if (!issue || !issue.assignedTo) return;
    _safe(function () {
      _emitToMany([issue.assignedTo], {
        category: NOTIFICATION_CATEGORY.ISSUE,
        type: NOTIFICATION_TYPE.ISSUE_ASSIGNED,
        title: 'You were assigned an issue',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" was assigned to you by ' + _actorLabel(ctx) +
          '. Priority: ' + (issue.priority || '—') + '.',
        link: '#/issues/' + issue.id,
        relatedType: 'issue',
        relatedId: issue.id,
      }, ctx);
    });
  }

  function emitIssueResolved(issue, ctx) {
    if (!issue) return;
    _safe(function () {
      // Reporter verifies the fix; PMs get visibility.
      const recipients = [issue.reportedBy]
        .concat(_projectManagersFor(issue.projectId))
        .filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.ISSUE,
        type: NOTIFICATION_TYPE.ISSUE_RESOLVED,
        title: 'Issue resolved — please verify',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" was marked resolved by ' + _actorLabel(ctx) +
          '. Verify the fix then close it, or reopen if it isn\u2019t right.',
        link: '#/issues/' + issue.id,
        relatedType: 'issue',
        relatedId: issue.id,
      }, ctx);
    });
  }

  function emitIssueClosed(issue, ctx) {
    if (!issue) return;
    _safe(function () {
      // Assignee learns their work was accepted; PMs get visibility.
      const recipients = [issue.assignedTo, issue.reportedBy]
        .concat(_projectManagersFor(issue.projectId))
        .filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.ISSUE,
        type: NOTIFICATION_TYPE.ISSUE_CLOSED,
        title: 'Issue closed',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" was closed by ' + _actorLabel(ctx) + '.',
        link: '#/issues/' + issue.id,
        relatedType: 'issue',
        relatedId: issue.id,
      }, ctx);
    });
  }

  /**
   * Fired by manual escalation OR by ReminderService's daily SLA sweep.
   *
   * Signature mirrors emitCashAdvanceOverdue: the caller can pre-filter
   * recipients for daily idempotency; when omitted, we fall back to
   * (reporter + project PMs + explicit escalatedTo target).
   */
  function emitIssueEscalated(issue, recipientUserIds, ctx) {
    if (!issue) return;
    _safe(function () {
      const recipients = (recipientUserIds && recipientUserIds.length)
        ? recipientUserIds
        : [issue.reportedBy, issue.assignedTo, issue.escalatedTo]
            .concat(_projectManagersFor(issue.projectId))
            .filter(Boolean);
      const isSla = ctx && ctx.systemActor === 'sla-sweep';
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.ISSUE,
        type: NOTIFICATION_TYPE.ISSUE_ESCALATED,
        title: isSla ? 'Issue escalated — SLA breached' : 'Issue escalated',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" (' + (issue.priority || '—') + ') was escalated' +
          (isSla ? ' automatically after exceeding its SLA.' : ' by ' + _actorLabel(ctx) + '.') +
          (issue.escalationReason ? ' Reason: ' + issue.escalationReason + '.' : ''),
        link: '#/issues/' + issue.id,
        relatedType: 'issue',
        relatedId: issue.id,
      }, ctx);
    });
  }

  // ---- Petty Cash (Phase 2d) ------------------------------------

  function _financeUsers() { return _usersWithRoleCode(ROLE_CODES.FINANCE); }

  function emitPettyCashEntrySubmitted(entry, ctx) {
    if (!entry) return;
    _safe(function () {
      const recipients = _financeUsers();
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_ENTRY_SUBMITTED,
        title: 'Petty cash entry awaiting review',
        body: (entry.entryNumber || entry.id) + ' — ' + (entry.type || 'entry') +
          ' of ' + _amount(entry) +
          ' submitted by ' + _actorLabel(ctx) +
          (entry.description ? ' — "' + entry.description + '"' : '') + '.',
        link: '#/petty-cash/entries/' + entry.id,
        relatedType: 'pettyCashEntry',
        relatedId: entry.id,
      }, ctx);
    });
  }

  function emitPettyCashEntryApproved(entry, ctx) {
    if (!entry) return;
    _safe(function () {
      _emitToMany([entry.submittedBy], {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_ENTRY_APPROVED,
        title: 'Petty cash entry approved',
        body: (entry.entryNumber || entry.id) + ' — ' + _amount(entry) +
          ' approved by ' + _actorLabel(ctx) + '. Waiting for Post.',
        link: '#/petty-cash/entries/' + entry.id,
        relatedType: 'pettyCashEntry',
        relatedId: entry.id,
      }, ctx);
    });
  }

  function emitPettyCashEntryRejected(entry, ctx) {
    if (!entry) return;
    _safe(function () {
      _emitToMany([entry.submittedBy], {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_ENTRY_REJECTED,
        title: 'Petty cash entry rejected',
        body: (entry.entryNumber || entry.id) + ' — ' + _amount(entry) +
          ' rejected by ' + _actorLabel(ctx) +
          '. Reason: ' + (entry.rejectReason || '(no reason given)') + '.',
        link: '#/petty-cash/entries/' + entry.id,
        relatedType: 'pettyCashEntry',
        relatedId: entry.id,
      }, ctx);
    });
  }

  function emitPettyCashEntryPosted(entry, fund, ctx) {
    if (!entry) return;
    _safe(function () {
      const recipients = [entry.submittedBy].filter(Boolean);
      if (fund && fund.custodianUserId && fund.custodianUserId !== entry.submittedBy) {
        recipients.push(fund.custodianUserId);
      }
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_ENTRY_POSTED,
        title: 'Petty cash entry posted',
        body: (entry.entryNumber || entry.id) + ' — ' + _amount(entry) +
          ' posted by ' + _actorLabel(ctx) +
          (fund ? '. ' + fund.name + ' balance now ' +
            FormatUtil.currency(entry.balanceAfter || 0) + '.' : '.'),
        link: '#/petty-cash/entries/' + entry.id,
        relatedType: 'pettyCashEntry',
        relatedId: entry.id,
      }, ctx);
    });
  }

  /**
   * Fired the instant a Post drops a fund below its replenish threshold,
   * and again by ReminderService daily until Finance tops it up. The
   * daily sweep dedupes per (fund × day-bucket).
   */
  function emitPettyCashReplenishNeeded(fund, ctx) {
    if (!fund) return;
    _safe(function () {
      const recipients = _financeUsers()
        .concat(fund.custodianUserId ? [fund.custodianUserId] : []);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_REPLENISH_NEEDED,
        title: fund.name + ' — replenishment needed',
        body: 'Balance dropped to ' + FormatUtil.currency(fund.currentBalance || 0) +
          ', below the ' + FormatUtil.currency(fund.replenishThreshold || 0) +
          ' threshold. Please top up.',
        link: '#/petty-cash/funds/' + fund.id,
        relatedType: 'pettyCashFund',
        relatedId: fund.id,
      }, ctx);
    });
  }

  function emitPettyCashReconSubmitted(recon, fund, ctx) {
    if (!recon) return;
    _safe(function () {
      const recipients = _financeUsers();
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_RECON_SUBMITTED,
        title: 'Reconciliation submitted',
        body: (recon.reconciliationNumber || recon.id) + ' for ' +
          (fund ? fund.name : 'fund') +
          ' (' + recon.periodStart + ' → ' + recon.periodEnd +
          ') — variance ' + FormatUtil.currency(recon.variance || 0) + '.',
        link: '#/petty-cash/reconciliations/' + recon.id,
        relatedType: 'pettyCashRecon',
        relatedId: recon.id,
      }, ctx);
    });
  }

  function emitPettyCashReconApproved(recon, fund, ctx) {
    if (!recon) return;
    _safe(function () {
      _emitToMany([recon.submittedBy], {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_RECON_APPROVED,
        title: 'Reconciliation approved',
        body: (recon.reconciliationNumber || recon.id) + ' for ' +
          (fund ? fund.name : 'fund') +
          ' was approved by ' + _actorLabel(ctx) + '.',
        link: '#/petty-cash/reconciliations/' + recon.id,
        relatedType: 'pettyCashRecon',
        relatedId: recon.id,
      }, ctx);
    });
  }

  /**
   * Fired by ReminderService daily sweep when a fund's last reconciliation
   * is older than `Config.PETTY_CASH.RECON_OVERDUE_DAYS` past its `periodEnd`.
   */
  function emitPettyCashReconOverdue(fund, recipientUserIds, ctx) {
    if (!fund) return;
    _safe(function () {
      const recipients = (recipientUserIds && recipientUserIds.length)
        ? recipientUserIds
        : _financeUsers().concat(fund.custodianUserId ? [fund.custodianUserId] : []);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.PETTY_CASH,
        type: NOTIFICATION_TYPE.PETTY_CASH_RECON_OVERDUE,
        title: fund.name + ' — reconciliation overdue',
        body: 'No reconciliation on file past ' +
          Config.PETTY_CASH.RECON_OVERDUE_DAYS + ' days of the last period. ' +
          'Please count cash and submit a reconciliation.',
        link: '#/petty-cash/funds/' + fund.id,
        relatedType: 'pettyCashFund',
        relatedId: fund.id,
      }, ctx);
    });
  }

  // ---- Budget Request (Phase 2e) --------------------------------

  function emitBudgetRequestSubmitted(request, chain, ctx) {
    if (!request || !chain) return;
    _safe(function () {
      if (chain.terminal && chain.terminalReason === 'approved') {
        // Approved is the ephemeral state; Applied fires right after via
        // emitBudgetRequestApplied, which is the user-facing "done" event.
        emitBudgetRequestApproved(request, chain, ctx);
        return;
      }
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, request);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_STEP_PENDING,
        title: 'Budget request awaiting your approval',
        body: _requesterLabel(ctx) + ' submitted ' + (request.requestNumber || request.id) +
          ' — ' + (request.type || 'request') + ' ' + _amount(request) +
          (request.maCode ? ' on ' + request.maCode : '') +
          '. Step ' + (chain.currentIndex + 1) + ' of ' + chain.steps.length +
          ' — ' + _roleLabel(step.role) + '.',
        link: '#/budget-requests/' + request.id,
        relatedType: 'budgetRequest',
        relatedId: request.id,
      }, ctx);
    });
  }

  function emitBudgetRequestStepAdvanced(request, chain, ctx) {
    if (!request || !chain || chain.terminal) return;
    _safe(function () {
      const step = _currentStep(chain);
      if (!step) return;
      const recipients = _resolveApproversForStep(step, request);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_STEP_PENDING,
        title: 'Budget request awaiting your approval',
        body: _actorLabel(ctx) + ' approved ' + (request.requestNumber || request.id) +
          '. Now waiting on ' + _roleLabel(step.role) + ' — step ' +
          (chain.currentIndex + 1) + ' of ' + chain.steps.length + '.',
        link: '#/budget-requests/' + request.id,
        relatedType: 'budgetRequest',
        relatedId: request.id,
      }, ctx);
    });
  }

  /**
   * Fires the instant the chain lands `Approved`. The service immediately
   * follows up with `emitBudgetRequestApplied` to tell the requester the
   * money has moved.
   */
  function emitBudgetRequestApproved(request, chain, ctx) {
    if (!request) return;
    _safe(function () {
      _emitToMany([request.requesterId], {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_APPROVED,
        title: 'Your budget request was approved',
        body: (request.requestNumber || request.id) + ' — ' + (request.type || 'request') + ' ' +
          _amount(request) +
          (request.maCode ? ' on ' + request.maCode : '') + ' — is fully approved.',
        link: '#/budget-requests/' + request.id,
        relatedType: 'budgetRequest',
        relatedId: request.id,
      }, ctx);
    });
  }

  function emitBudgetRequestRejected(request, chain, ctx, reason) {
    if (!request) return;
    _safe(function () {
      _emitToMany([request.requesterId], {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_REJECTED,
        title: 'Your budget request was rejected',
        body: (request.requestNumber || request.id) + ' was rejected by ' + _actorLabel(ctx) +
          '. Reason: ' + (reason || '(no reason given)') + '. Revise and re-submit.',
        link: '#/budget-requests/' + request.id,
        relatedType: 'budgetRequest',
        relatedId: request.id,
      }, ctx);
    });
  }

  /**
   * The workhorse event — announces the delta actually landed in the
   * Budget. Notifies requester + project PMs so the PM knows their MA
   * headroom just changed.
   */
  function emitBudgetRequestApplied(request, snapshot, ctx) {
    if (!request) return;
    _safe(function () {
      const recipients = [request.requesterId]
        .concat(_projectManagersFor(request.projectId))
        .filter(Boolean);
      const before = Number((snapshot && snapshot.appliedBudgetDetailBefore) || 0);
      const after = Number((snapshot && snapshot.appliedBudgetDetailAfter) || 0);
      const bodyBits = [
        (request.requestNumber || request.id) + ' — ' + (request.type || 'request') + ' ' +
          _amount(request) + ' applied.',
      ];
      if (request.maCode) {
        bodyBits.push(request.maCode + ' planned: ' +
          FormatUtil.currency(before) + ' → ' + FormatUtil.currency(after) + '.');
      }
      if (request.type === BUDGET_REQUEST_TYPE.TRANSFER && request.targetMaCode) {
        const t1 = Number((snapshot && snapshot.appliedTargetDetailBefore) || 0);
        const t2 = Number((snapshot && snapshot.appliedTargetDetailAfter) || 0);
        bodyBits.push(request.targetMaCode + ' planned: ' +
          FormatUtil.currency(t1) + ' → ' + FormatUtil.currency(t2) + '.');
      }
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_APPLIED,
        title: 'Budget request applied',
        body: bodyBits.join(' '),
        link: '#/budget-requests/' + request.id,
        relatedType: 'budgetRequest',
        relatedId: request.id,
      }, ctx);
    });
  }

  /**
   * Fired daily by ReminderService for every Pending* budget-request that
   * has been sitting in the chain longer than
   * `Config.BUDGET_REQUEST.STALE_DAYS`. The sweep pre-filters recipients
   * so re-running on the same day is a no-op.
   */
  function emitBudgetRequestStale(request, recipientUserIds, ctx) {
    if (!request) return;
    _safe(function () {
      const recipients = (recipientUserIds && recipientUserIds.length)
        ? recipientUserIds
        : [request.requesterId]
            .concat(_projectManagersFor(request.projectId))
            .filter(Boolean);
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_STALE,
        title: 'Budget request awaiting action',
        body: (request.requestNumber || request.id) + ' — ' + (request.type || 'request') + ' ' +
          _amount(request) +
          (request.maCode ? ' on ' + request.maCode : '') +
          ' has been at ' + (request.status || 'Pending') + ' for more than ' +
          ((Config.BUDGET_REQUEST && Config.BUDGET_REQUEST.STALE_DAYS) || 5) + ' days.',
        link: '#/budget-requests/' + request.id,
        relatedType: 'budgetRequest',
        relatedId: request.id,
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
  // Timesheet lifecycle (Phase 3a)
  //
  // Recipients are always passed in by TimesheetService — this file
  // never resolves approvers itself for timesheets, because the
  // approver rules ("any PM of any project on this week + OM users")
  // live with the module.
  // -----------------------------------------------------------------

  function _timesheetTitle(rec) {
    const emp = rec && rec.employeeName ? rec.employeeName + ' — ' : '';
    return emp + (rec && rec.weekLabel ? rec.weekLabel : 'timesheet');
  }

  function emitTimesheetSubmitted(record, recipientUserIds, ctx) {
    if (!record) return;
    _safe(function () {
      _emitToMany(recipientUserIds || [], {
        category: NOTIFICATION_CATEGORY.TIMESHEET,
        type: NOTIFICATION_TYPE.TIMESHEET_SUBMITTED,
        title: 'Timesheet submitted',
        body: _timesheetTitle(record) + ' submitted by ' + _actorLabel(ctx) + ' — ' +
          (record.totalHours || 0) + ' h total (' + (record.totalBillableHours || 0) + ' h billable). Review in the Approval Inbox.',
        link: '#/timesheets/' + record.id,
        relatedType: 'timesheet',
        relatedId: record.id,
      }, ctx);
    });
  }

  function emitTimesheetApproved(record, recipientUserIds, ctx) {
    if (!record) return;
    _safe(function () {
      _emitToMany(recipientUserIds || [], {
        category: NOTIFICATION_CATEGORY.TIMESHEET,
        type: NOTIFICATION_TYPE.TIMESHEET_APPROVED,
        title: 'Timesheet approved',
        body: _timesheetTitle(record) + ' was approved by ' + _actorLabel(ctx) + '.',
        link: '#/timesheets/' + record.id,
        relatedType: 'timesheet',
        relatedId: record.id,
      }, ctx);
    });
  }

  function emitTimesheetRejected(record, recipientUserIds, ctx, reason) {
    if (!record) return;
    _safe(function () {
      _emitToMany(recipientUserIds || [], {
        category: NOTIFICATION_CATEGORY.TIMESHEET,
        type: NOTIFICATION_TYPE.TIMESHEET_REJECTED,
        title: 'Timesheet rejected',
        body: _timesheetTitle(record) + ' was rejected by ' + _actorLabel(ctx) +
          '. Reason: ' + (reason || '(no reason given)') + '. Edit and re-submit.',
        link: '#/timesheets/' + record.id,
        relatedType: 'timesheet',
        relatedId: record.id,
      }, ctx);
    });
  }

  function emitTimesheetLocked(record, recipientUserIds, ctx) {
    if (!record) return;
    _safe(function () {
      _emitToMany(recipientUserIds || [], {
        category: NOTIFICATION_CATEGORY.TIMESHEET,
        type: NOTIFICATION_TYPE.TIMESHEET_LOCKED,
        title: 'Timesheet locked',
        body: _timesheetTitle(record) + ' has been locked. Contact your OM or Admin if a change is needed.',
        link: '#/timesheets/' + record.id,
        relatedType: 'timesheet',
        relatedId: record.id,
      }, ctx);
    });
  }

  /**
   * Weekly nag sent from `TimesheetService.runWeeklyReminderSweep`.
   * Recipients are always the employees themselves; caller resolves
   * the user id from the employee record so we don't have to.
   */
  function emitTimesheetReminder(record, recipientUserIds) {
    if (!record) return;
    _safe(function () {
      _emitToMany(recipientUserIds || [], {
        category: NOTIFICATION_CATEGORY.TIMESHEET,
        type: NOTIFICATION_TYPE.TIMESHEET_WEEKLY_REMINDER,
        title: 'Timesheet due today',
        body: 'Your timesheet for ' + (record.weekLabel || 'this week') +
          ' is still in Draft. Submit it before end-of-day so approvals stay on schedule.',
        link: '#/timesheets/' + record.id,
        relatedType: 'timesheet',
        relatedId: record.id,
      }, { userId: 'system' });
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
    // OM step (co-PM disambiguation, Phase 3i): prefer the OM(s) assigned
    // to the project. If none, fall back to system OM users so someone
    // always gets the notification and no approval sits unclaimed.
    if (step.role === 'OM' && subject && subject.projectId) {
      const projectOms = _operationManagersFor(subject.projectId);
      if (projectOms.length > 0) return projectOms;
      return _usersWithRoleCode(ROLE_CODES.OM);
    }
    // Phase 3j — SUPERVISOR step (Field Ops CA). Prefer active site
    // supervisors on the project; fall back to Department.managerId
    // of the requester; then to any system SUPERVISOR user.
    if (step.role === 'SUPERVISOR') {
      const bag = [];
      if (subject && subject.projectId) {
        _siteSupervisorsFor(subject.projectId).forEach(function (uid) {
          if (bag.indexOf(uid) === -1) bag.push(uid);
        });
      }
      if (bag.length === 0 && step.requesterEmployeeId) {
        const mgrUserId = _departmentManagerUserFor(step.requesterEmployeeId);
        if (mgrUserId) bag.push(mgrUserId);
      }
      if (bag.length === 0) return _usersWithRoleCode(ROLE_CODES.SITE_SUPERVISOR);
      return bag;
    }
    // Finance and Director are role-wide.
    return _usersWithRoleCode(step.role);
  }

  function _siteSupervisorsFor(projectId) {
    try {
      const assignments = AssignmentRepository.findByProject(projectId).filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.SITE_SUPERVISOR;
      });
      const employeeIds = assignments.map(function (a) { return a.employeeId; });
      const users = UserRepository.findAll().filter(function (u) {
        return u.employeeId && employeeIds.indexOf(u.employeeId) !== -1;
      });
      return users.map(function (u) { return u.id; });
    } catch (e) {
      console.warn('NotificationService: failed to resolve Supervisor for project ' + projectId + ': ' + e.message);
      return [];
    }
  }

  function _departmentManagerUserFor(employeeId) {
    try {
      const emp = EmployeeRepository.findById(employeeId);
      if (!emp || !emp.departmentId) return null;
      const dept = DepartmentRepository.findById(emp.departmentId);
      if (!dept || !dept.managerId) return null;
      const users = UserRepository.findAll().filter(function (u) {
        return u.employeeId === dept.managerId
          && u.status === USER_STATUS.ACTIVE
          && !u.isDeleted;
      });
      return users.length ? users[0].id : null;
    } catch (e) {
      console.warn('NotificationService: dept-manager lookup failed for emp ' + employeeId + ': ' + e.message);
      return null;
    }
  }

  function _operationManagersFor(projectId) {
    try {
      const assignments = AssignmentRepository.findByProject(projectId).filter(function (a) {
        return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
          && a.role === ASSIGNMENT_ROLE.OPERATION_MANAGER;
      });
      const employeeIds = assignments.map(function (a) { return a.employeeId; });
      const users = UserRepository.findAll().filter(function (u) {
        return u.employeeId && employeeIds.indexOf(u.employeeId) !== -1;
      });
      return users.map(function (u) { return u.id; });
    } catch (e) {
      console.warn('NotificationService: failed to resolve OM for project ' + projectId + ': ' + e.message);
      return [];
    }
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
   * the recipient list, then consults each recipient's preferences
   * to decide whether to write the in-app row and whether to queue
   * an email.
   *
   * If in-app is off AND email is off for a user × category, the
   * recipient is skipped entirely — no row is written for them.
   */
  function _emitToMany(userIds, body, ctx) {
    if (!userIds || !userIds.length) return [];
    const seen = {};
    const rows = [];
    userIds.forEach(function (uid) {
      if (!uid || seen[uid]) return;
      seen[uid] = true;

      const prefs = UserPreferencesService.effectiveFor(uid, body.category);

      // Phase 3g — check if user has ACTIVE bindings for external channels.
      // A pref switch alone is not enough; the identifier must be verified
      // OR the feature flag off entirely.
      const wantsTelegram = prefs.telegramEnabled === true
        && Config.FEATURES && Config.FEATURES.TELEGRAM
        && _hasActiveChannel(uid, NOTIFICATION_CHANNEL.TELEGRAM);
      const wantsChat = prefs.chatEnabled === true
        && Config.FEATURES && Config.FEATURES.GOOGLE_CHAT
        && _hasActiveChannel(uid, NOTIFICATION_CHANNEL.CHAT);

      // Skip only if EVERY channel is off (in-app + email + telegram + chat).
      if (!prefs.inAppEnabled && !prefs.emailEnabled && !wantsTelegram && !wantsChat) {
        return;
      }

      // If they only want side-channel delivery (email / telegram / chat)
      // but not in-app, we still write the row (so the workers can pick
      // it up) but mark it as auto-read so it doesn't clutter the Bell.
      const isRead = !prefs.inAppEnabled;
      const row = Object.assign({}, body, {
        userId: uid,
        isRead: isRead,
        readAt: isRead ? DateUtil.nowIso() : '',
        emailStatus: prefs.emailEnabled ? NOTIFICATION_EMAIL_STATUS.PENDING : '',
        telegramStatus: wantsTelegram ? NOTIFICATION_CHANNEL_STATUS.PENDING : '',
        chatStatus: wantsChat ? NOTIFICATION_CHANNEL_STATUS.PENDING : '',
      });
      rows.push(row);
    });
    if (!rows.length) return [];
    return NotificationRepository.insertMany(rows, ctx);
  }

  /**
   * Cheap check: does the user have an ACTIVE binding for a given
   * external channel? Wrapped in try/catch because the Repository
   * (or the sheet itself, on a workspace that hasn't migrated yet)
   * may not exist during a slow rollout — in that case we degrade
   * silently and just don't fan out to that channel.
   */
  function _hasActiveChannel(userId, channel) {
    try {
      if (typeof UserNotificationChannelRepository === 'undefined') return false;
      const row = UserNotificationChannelRepository.findByUserAndChannel(userId, channel);
      if (!row) return false;
      if (row.isDeleted) return false;
      return row.status === NOTIFICATION_CHANNEL_LINK_STATUS.ACTIVE;
    } catch (_e) {
      return false;
    }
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
      PM: 'Manager On-site',
      FINANCE: 'Finance',
      DIRECTOR: 'Head of Operations',
      OM: 'Lead Operation Manager',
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

  /**
   * Phase 3i — PM handover fan-out. Notifies both the outgoing and
   * incoming PM (they lose / gain full inbox visibility of the
   * project), plus every OM assigned to the project and any active
   * Head of Operations user, so senior leadership sees the transition
   * without having to poll the audit log. In-app only — no separate
   * email/telegram category so we don't spam channels; consumers can
   * still opt in to Project category later.
   */
  function emitProjectHandover(input) {
    if (!input || !input.project) return;
    _safe(function () {
      const project = input.project;
      const from = input.fromEmployee || {};
      const to = input.toEmployee || {};
      const fromLabel = [from.firstName, from.lastName].filter(Boolean).join(' ')
        || from.email || 'Previous PM';
      const toLabel = [to.firstName, to.lastName].filter(Boolean).join(' ')
        || to.email || 'New PM';

      // Resolve outgoing / incoming user ids from employee ids.
      const fromUserIds = UserRepository.findAll()
        .filter(function (u) { return u.employeeId === from.id; })
        .map(function (u) { return u.id; });
      const toUserIds = UserRepository.findAll()
        .filter(function (u) { return u.employeeId === to.id; })
        .map(function (u) { return u.id; });

      // Operational leadership on this project + org-level HoO.
      const projectOms = _operationManagersFor(project.id);
      const hoo = _usersWithRoleCode(ROLE_CODES.DIRECTOR);

      const shared = {
        category: NOTIFICATION_CATEGORY.PROJECT,
        type: NOTIFICATION_TYPE.PROJECT_HANDOVER,
        link: '#/projects/' + project.id,
        relatedType: 'project',
        relatedId: project.id,
      };
      const effective = input.effectiveDate || DateUtil.todayIso();
      const reasonPart = input.reason ? ' Reason: ' + input.reason + '.' : '';

      _emitToMany(fromUserIds, Object.assign({}, shared, {
        title: 'Project handover — you transferred a project',
        body: 'You transferred ' + (project.projectCode || project.name) +
          ' to ' + toLabel + ' effective ' + effective + '.' + reasonPart,
      }), input.actor);

      _emitToMany(toUserIds, Object.assign({}, shared, {
        title: 'You are the new Manager On-site',
        body: 'You were assigned as the incoming PM for ' +
          (project.projectCode || project.name) +
          ' (from ' + fromLabel + ') effective ' + effective +
          '. Any pending approvals for this project are now in your inbox.' + reasonPart,
      }), input.actor);

      const oversight = projectOms.concat(hoo).filter(function (id) {
        return fromUserIds.indexOf(id) === -1 && toUserIds.indexOf(id) === -1;
      });
      _emitToMany(oversight, Object.assign({}, shared, {
        title: 'PM handover on ' + (project.projectCode || project.name),
        body: fromLabel + ' handed over ' + (project.projectCode || project.name) +
          ' to ' + toLabel + ' effective ' + effective + '.' + reasonPart,
      }), input.actor);
    });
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
    // Cash advance (Phase 2b)
    emitCashAdvanceSubmitted: emitCashAdvanceSubmitted,
    emitCashAdvanceStepAdvanced: emitCashAdvanceStepAdvanced,
    emitCashAdvanceApproved: emitCashAdvanceApproved,
    emitCashAdvanceRejected: emitCashAdvanceRejected,
    emitCashAdvanceDisbursed: emitCashAdvanceDisbursed,
    emitCashAdvanceSettlementSubmitted: emitCashAdvanceSettlementSubmitted,
    emitCashAdvanceSettlementDecision: emitCashAdvanceSettlementDecision,
    emitCashAdvanceSettlementReminder: emitCashAdvanceSettlementReminder,
    emitCashAdvanceSettled: emitCashAdvanceSettled,
    emitCashAdvanceOverdue: emitCashAdvanceOverdue,
    // Project issues (Phase 2c)
    emitIssueReported: emitIssueReported,
    emitIssueAssigned: emitIssueAssigned,
    emitIssueResolved: emitIssueResolved,
    emitIssueClosed: emitIssueClosed,
    emitIssueEscalated: emitIssueEscalated,
    // Petty Cash (Phase 2d)
    emitPettyCashEntrySubmitted: emitPettyCashEntrySubmitted,
    emitPettyCashEntryApproved: emitPettyCashEntryApproved,
    emitPettyCashEntryRejected: emitPettyCashEntryRejected,
    emitPettyCashEntryPosted: emitPettyCashEntryPosted,
    emitPettyCashReplenishNeeded: emitPettyCashReplenishNeeded,
    emitPettyCashReconSubmitted: emitPettyCashReconSubmitted,
    emitPettyCashReconApproved: emitPettyCashReconApproved,
    emitPettyCashReconOverdue: emitPettyCashReconOverdue,
    // Budget Request (Phase 2e)
    emitBudgetRequestSubmitted: emitBudgetRequestSubmitted,
    emitBudgetRequestStepAdvanced: emitBudgetRequestStepAdvanced,
    emitBudgetRequestApproved: emitBudgetRequestApproved,
    emitBudgetRequestRejected: emitBudgetRequestRejected,
    emitBudgetRequestApplied: emitBudgetRequestApplied,
    emitBudgetRequestStale: emitBudgetRequestStale,
    // Reminders (Phase 1f-β2)
    emitMilestoneReminder: emitMilestoneReminder,
    emitAssignmentEndingReminder: emitAssignmentEndingReminder,
    // Timesheet (Phase 3a)
    emitTimesheetSubmitted: emitTimesheetSubmitted,
    emitTimesheetApproved: emitTimesheetApproved,
    emitTimesheetRejected: emitTimesheetRejected,
    emitTimesheetLocked: emitTimesheetLocked,
    emitTimesheetReminder: emitTimesheetReminder,
    // Project — Phase 3i
    emitProjectHandover: emitProjectHandover,

    // Query
    list: list,
    unreadCount: unreadCount,
    markRead: markRead,
    markAllRead: markAllRead,
  };
})();
