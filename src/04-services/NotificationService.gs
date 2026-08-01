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
        title: 'Expense menunggu approval Anda',
        body: _requesterLabel(ctx) + ' mengajukan ' + expense.expenseNumber +
          ' (' + _amount(expense) + '). Tahap ' + (chain.currentIndex + 1) +
          ' dari ' + chain.steps.length + ' — ' + _roleLabel(step.role) +
          '. Mohon ditinjau dan diberikan keputusan.',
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
        title: 'Expense menunggu approval Anda',
        body: _actorLabel(ctx) + ' telah menyetujui ' + expense.expenseNumber +
          '. Saat ini menunggu ' + _roleLabel(step.role) + ' — tahap ' +
          (chain.currentIndex + 1) + ' dari ' + chain.steps.length + '.',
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
        title: 'Expense Anda telah disetujui',
        body: 'Expense ' + expense.expenseNumber + ' (' + _amount(expense) +
          ') telah disetujui sepenuhnya dan siap diproses pembayarannya oleh Finance.',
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
        title: 'Expense Anda ditolak',
        body: 'Expense ' + expense.expenseNumber + ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (reason || '(tidak ada alasan yang dicantumkan)') +
          '. Silakan lakukan revisi lalu ajukan ulang.',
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
        title: 'Expense telah dibayar',
        body: 'Expense ' + expense.expenseNumber + ' (' + _amount(expense) +
          ') telah ditandai lunas oleh Finance' +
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
        title: 'Budget menunggu approval Anda',
        body: 'Budget tahun anggaran ' + budget.fiscalYear +
          ' (' + _amount({ amount: budget.totalPlanned }) +
          ') telah diajukan. Tahap ' + (chain.currentIndex + 1) +
          ' dari ' + chain.steps.length + ' — ' + _roleLabel(step.role) +
          '. Mohon ditinjau dan diberikan keputusan.',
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
        title: 'Budget menunggu approval Anda',
        body: _actorLabel(ctx) + ' telah menyetujui Budget tahun anggaran ' +
          budget.fiscalYear + '. Saat ini menunggu ' + _roleLabel(step.role) + '.',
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
        title: 'Budget telah disetujui',
        body: 'Budget tahun anggaran ' + budget.fiscalYear +
          ' (' + _amount({ amount: budget.totalPlanned }) +
          ') telah disetujui sepenuhnya. Expense sekarang dapat dibukukan terhadap budget ini.',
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
          ? 'Milestone lewat jatuh tempo: ' + (milestone.name || 'tanpa nama')
          : 'Milestone mendekati jatuh tempo: ' + (milestone.name || 'tanpa nama'),
        body: (project ? project.name + ' — ' : '') +
          (milestone.name || 'tanpa nama') +
          (isOverdue
            ? ' seharusnya selesai pada ' + dueLabel + ' namun belum ditandai selesai. Mohon segera ditindaklanjuti.'
            : ' dijadwalkan selesai pada ' + dueLabel + '.'),
        link: project ? '#/projects/' + project.id : '#/projects',
        relatedType: 'milestone',
        relatedId: milestone.id,
      }, ctx);
    });
  }

  /**
   * Employee employment-term expiry reminder — sent by the daily reminder
   * worker at the offsets in `Config.REMINDERS.EMPLOYEE_CONTRACT_OFFSETS_DAYS`
   * (default 30/14/7/1 days out, day-of, +1d expired).
   *
   *   kind = 'soon'    → endDate is >0 days out (30 / 14 / 7 / 1)
   *   kind = 'today'   → endDate = today
   *   kind = 'expired' → endDate has already passed (+1 grace ping)
   *
   * The subject label is derived from `employee.employmentStatus`:
   *   Contract  → "Kontrak"
   *   Probation → "Masa percobaan"
   *   Intern    → "Masa magang"
   *   default   → "Masa kerja"
   * so a probation-ending ping doesn't awkwardly read as "Kontrak
   * karyawan berakhir".
   *
   * `daysUntil` is passed in verbatim from ReminderService so the
   * template can render an accurate countdown without recomputing it.
   * Recipients are resolved upstream (HR/Admin + the employee's login
   * + their department manager) and freshness-filtered per-day before
   * we get here, so this function is a pure emitter.
   */
  function emitEmployeeContractEnding(employee, department, recipientUserIds, kind, daysUntil, ctx) {
    if (!employee || !recipientUserIds || !recipientUserIds.length) return;
    _safe(function () {
      const label = _employeeLabel(employee);
      const endLabel = employee.endDate || 'tanggal tidak tercatat';
      const deptLabel = (department && department.name) ? ' (' + department.name + ')' : '';
      const termLabel = _employmentTermLabelId(employee.employmentStatus);

      let type;
      let title;
      let body;
      if (kind === 'expired') {
        type = NOTIFICATION_TYPE.EMPLOYEE_CONTRACT_EXPIRED;
        title = termLabel + ' karyawan sudah berakhir';
        body = termLabel + ' ' + label + deptLabel +
          ' telah berakhir pada ' + endLabel + '. ' +
          'Mohon segera diperpanjang atau lakukan proses off-boarding.';
      } else if (kind === 'today') {
        type = NOTIFICATION_TYPE.EMPLOYEE_CONTRACT_ENDING_TODAY;
        title = termLabel + ' karyawan berakhir hari ini';
        body = termLabel + ' ' + label + deptLabel +
          ' berakhir hari ini (' + endLabel + '). ' +
          'Mohon dipastikan perpanjangan atau off-boarding sudah dijadwalkan.';
      } else {
        type = NOTIFICATION_TYPE.EMPLOYEE_CONTRACT_ENDING_SOON;
        title = termLabel + ' karyawan akan berakhir dalam ' + daysUntil + ' hari';
        body = termLabel + ' ' + label + deptLabel +
          ' dijadwalkan berakhir pada ' + endLabel +
          ' (kurang lebih ' + daysUntil + ' hari lagi). ' +
          'Mohon dipertimbangkan perpanjangan atau proses off-boarding.';
      }

      _emitToMany(recipientUserIds, {
        category: NOTIFICATION_CATEGORY.EMPLOYEE,
        type: type,
        title: title,
        body: body,
        link: '#/employees/' + employee.id,
        relatedType: 'employee',
        relatedId: employee.id,
      }, ctx);
    });
  }

  function _employmentTermLabelId(status) {
    switch (status) {
      case EMPLOYMENT_STATUS.CONTRACT:  return 'Kontrak';
      case EMPLOYMENT_STATUS.PROBATION: return 'Masa percobaan';
      case EMPLOYMENT_STATUS.INTERN:    return 'Masa magang';
      default: return 'Masa kerja';
    }
  }

  function _employeeLabel(employee) {
    const name = [employee.firstName, employee.lastName].filter(Boolean).join(' ').trim();
    if (name && employee.employeeNumber) return name + ' (' + employee.employeeNumber + ')';
    if (name) return name;
    if (employee.employeeNumber) return employee.employeeNumber;
    return 'karyawan';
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
          ? 'Assignment berakhir hari ini'
          : 'Assignment berakhir dalam 7 hari',
        body: (project ? project.name + ' — ' : '') +
          (assignment.role || 'assignment') +
          (today
            ? ' berakhir hari ini (' + (assignment.endDate || '') + ').'
            : ' berakhir pada ' + (assignment.endDate || '') + '. Mohon diperpanjang jika resource masih dibutuhkan.'),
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
        title: 'Cash Advance menunggu approval Anda',
        body: _requesterLabel(ctx) + ' mengajukan Cash Advance ' + advance.advanceNumber +
          ' (' + _amount(advance) + '). Tahap ' + (chain.currentIndex + 1) +
          ' dari ' + chain.steps.length + ' — ' + _roleLabel(step.role) +
          '. Mohon ditinjau dan diberikan keputusan.',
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
        title: 'Cash Advance menunggu approval Anda',
        body: _actorLabel(ctx) + ' telah menyetujui ' + advance.advanceNumber +
          '. Saat ini menunggu ' + _roleLabel(step.role) + ' — tahap ' +
          (chain.currentIndex + 1) + ' dari ' + chain.steps.length + '.',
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
        title: 'Cash Advance Anda telah disetujui',
        body: 'Cash Advance ' + advance.advanceNumber + ' (' + _amount(advance) +
          ') telah disetujui sepenuhnya. Finance akan segera memproses pencairan dana.',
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
        title: 'Cash Advance Anda ditolak',
        body: 'Cash Advance ' + advance.advanceNumber + ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (reason || '(tidak ada alasan yang dicantumkan)') +
          '. Silakan lakukan revisi lalu ajukan ulang.',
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
        title: 'Cash Advance telah dicairkan',
        body: 'Cash Advance ' + advance.advanceNumber + ' (' + _amount(advance) +
          ') telah dicairkan oleh Finance' +
          (advance.paymentReference ? ' — ref: ' + advance.paymentReference : '') +
          '. Mohon melakukan settlement dengan melampirkan nota/bukti selambatnya ' +
          (advance.expectedSettlementDate || 'sesuai batas waktu yang disepakati') + '.',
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
        title: 'Settlement Cash Advance telah diajukan',
        body: _actorLabel(ctx) + ' telah mengajukan settlement untuk Cash Advance ' + advance.advanceNumber +
          ' (advance ' + _amount(advance) +
          ', aktual ' + _amount({ amount: advance.settlementActualAmount, currency: advance.currency }) + ').' +
          ' Mohon ditinjau bukti nota dan foto pekerjaan sebelum melanjutkan ke tahap berikutnya.',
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
            title: 'Settlement disetujui — giliran Anda meninjau',
            body: 'Settlement untuk Cash Advance ' + advance.advanceNumber +
              ' telah disetujui oleh ' + _actorLabel(ctx) +
              '. Mohon dilakukan review pada tahap Anda.',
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
            title: 'Settlement siap difinalisasi oleh Finance',
            body: 'Settlement untuk Cash Advance ' + advance.advanceNumber +
              ' telah lolos review Supervisor dan Lead Operation Manager. ' +
              'Mohon Finance melakukan finalisasi.',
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
        title: 'Settlement ditolak — mohon direvisi',
        body: 'Settlement untuk Cash Advance ' + advance.advanceNumber +
          ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (reason || '(tidak ada alasan yang dicantumkan)') +
          '. Silakan lengkapi/perbaiki bukti nota lalu ajukan ulang.',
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
        ? 'Pengingat: settlement jatuh tempo dalam ' + Math.abs(off) + ' hari'
        : off === 0
          ? 'Settlement jatuh tempo HARI INI'
          : 'TERLAMBAT: settlement lewat ' + off + ' hari dari batas waktu';
      _emitToMany(bag, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_REMINDER,
        title: label + ' — ' + advance.advanceNumber,
        body: 'Cash Advance kunjungan lapangan ' + advance.advanceNumber +
          ' (' + _amount(advance) + ') telah dicairkan pada ' +
          (advance.disbursedAt || 'tanggal tidak diketahui') +
          '. Employee wajib mengunggah nota dan mengajukan settlement dalam 10 hari. ' +
          'Hari dari jatuh tempo: ' + days + '. Mohon segera ditindaklanjuti.',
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
      if (excess > 0) {
        tail = ' Mohon kembalikan kelebihan sebesar ' +
          _amount({ amount: excess, currency: advance.currency }) +
          ' ke rekening Finance.';
      } else if (shortAmt > 0) {
        tail = ' Draft Expense reimbursement sebesar ' +
          _amount({ amount: shortAmt, currency: advance.currency }) +
          ' telah dibuat otomatis untuk selisih kekurangan. Silakan lengkapi lalu ajukan untuk mendapatkan penggantian.';
      }
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.CASH_ADVANCE,
        type: NOTIFICATION_TYPE.CASH_ADVANCE_SETTLED,
        title: 'Cash Advance telah diselesaikan',
        body: 'Cash Advance ' + advance.advanceNumber +
          ' telah diselesaikan oleh Finance.' + tail,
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
        title: 'Cash Advance melewati batas waktu settlement',
        body: 'Cash Advance ' + advance.advanceNumber + ' (' + _amount(advance) +
          ') seharusnya sudah di-settle pada ' + (advance.expectedSettlementDate || 'tanggal yang disepakati') +
          ' namun masih outstanding. Mohon segera unggah nota dan ajukan settlement untuk menutup CA ini.',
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
        title: 'Issue baru dengan prioritas ' + (issue.priority || '—') + ' telah dilaporkan',
        body: _actorLabel(ctx) + ' melaporkan "' + (issue.title || 'issue') +
          '" (' + (issue.issueNumber || issue.id) + '). ' +
          'Kategori: ' + (issue.category || '—') +
          ', Prioritas: ' + (issue.priority || '—') + '. Mohon segera ditindaklanjuti.',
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
        title: 'Anda mendapat penugasan issue baru',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" telah ditugaskan kepada Anda oleh ' + _actorLabel(ctx) +
          '. Prioritas: ' + (issue.priority || '—') + '. Mohon segera ditindaklanjuti.',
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
        title: 'Issue telah diselesaikan — mohon verifikasi',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" telah ditandai selesai oleh ' + _actorLabel(ctx) +
          '. Mohon verifikasi hasil perbaikannya lalu klik Close, atau reopen jika belum sesuai.',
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
        title: 'Issue telah ditutup',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" telah ditutup oleh ' + _actorLabel(ctx) + '.',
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
        title: isSla ? 'Issue di-eskalasi — SLA terlewati' : 'Issue di-eskalasi',
        body: (issue.issueNumber || issue.id) + ' — "' + (issue.title || 'issue') +
          '" (Prioritas ' + (issue.priority || '—') + ') di-eskalasi' +
          (isSla ? ' secara otomatis oleh sistem karena melewati SLA.' : ' oleh ' + _actorLabel(ctx) + '.') +
          (issue.escalationReason ? ' Alasan: ' + issue.escalationReason + '.' : '') +
          ' Mohon segera ditindaklanjuti.',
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
        title: 'Petty Cash menunggu review',
        body: 'Petty Cash ' + (entry.entryNumber || entry.id) + ' — ' + (entry.type || 'entry') +
          ' sebesar ' + _amount(entry) +
          ' diajukan oleh ' + _actorLabel(ctx) +
          (entry.description ? ' — "' + entry.description + '"' : '') +
          '. Mohon ditinjau untuk approval.',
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
        title: 'Petty Cash telah disetujui',
        body: 'Petty Cash ' + (entry.entryNumber || entry.id) + ' — ' + _amount(entry) +
          ' telah disetujui oleh ' + _actorLabel(ctx) + '. Menunggu proses Post oleh custodian.',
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
        title: 'Petty Cash ditolak',
        body: 'Petty Cash ' + (entry.entryNumber || entry.id) + ' — ' + _amount(entry) +
          ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (entry.rejectReason || '(tidak ada alasan yang dicantumkan)') + '.',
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
        title: 'Petty Cash telah di-Post',
        body: 'Petty Cash ' + (entry.entryNumber || entry.id) + ' — ' + _amount(entry) +
          ' telah di-post oleh ' + _actorLabel(ctx) +
          (fund ? '. Saldo ' + fund.name + ' saat ini ' +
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
        title: fund.name + ' — perlu replenishment',
        body: 'Saldo turun ke ' + FormatUtil.currency(fund.currentBalance || 0) +
          ', di bawah threshold ' + FormatUtil.currency(fund.replenishThreshold || 0) +
          '. Mohon segera dilakukan top-up.',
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
        title: 'Rekonsiliasi Petty Cash telah diajukan',
        body: 'Rekonsiliasi ' + (recon.reconciliationNumber || recon.id) + ' untuk ' +
          (fund ? fund.name : 'petty cash fund') +
          ' periode (' + recon.periodStart + ' → ' + recon.periodEnd +
          ') — selisih ' + FormatUtil.currency(recon.variance || 0) + '. Mohon Finance meninjau.',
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
        title: 'Rekonsiliasi Petty Cash telah disetujui',
        body: 'Rekonsiliasi ' + (recon.reconciliationNumber || recon.id) + ' untuk ' +
          (fund ? fund.name : 'petty cash fund') +
          ' telah disetujui oleh ' + _actorLabel(ctx) + '.',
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
        title: fund.name + ' — rekonsiliasi terlambat',
        body: 'Belum ada rekonsiliasi dalam ' +
          Config.PETTY_CASH.RECON_OVERDUE_DAYS + ' hari sejak periode terakhir. ' +
          'Mohon custodian melakukan hitung fisik kas dan mengajukan rekonsiliasi.',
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
        title: 'Budget Request menunggu approval Anda',
        body: _requesterLabel(ctx) + ' mengajukan ' + (request.requestNumber || request.id) +
          ' — ' + (request.type || 'request') + ' ' + _amount(request) +
          (request.maCode ? ' pada MA ' + request.maCode : '') +
          '. Tahap ' + (chain.currentIndex + 1) + ' dari ' + chain.steps.length +
          ' — ' + _roleLabel(step.role) + '. Mohon ditinjau dan diberikan keputusan.',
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
        title: 'Budget Request menunggu approval Anda',
        body: _actorLabel(ctx) + ' telah menyetujui ' + (request.requestNumber || request.id) +
          '. Saat ini menunggu ' + _roleLabel(step.role) + ' — tahap ' +
          (chain.currentIndex + 1) + ' dari ' + chain.steps.length + '.',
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
        title: 'Budget Request Anda telah disetujui',
        body: 'Budget Request ' + (request.requestNumber || request.id) +
          ' — ' + (request.type || 'request') + ' ' + _amount(request) +
          (request.maCode ? ' pada MA ' + request.maCode : '') +
          ' — telah disetujui sepenuhnya.',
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
        title: 'Budget Request Anda ditolak',
        body: 'Budget Request ' + (request.requestNumber || request.id) +
          ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (reason || '(tidak ada alasan yang dicantumkan)') +
          '. Silakan lakukan revisi lalu ajukan ulang.',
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
        'Budget Request ' + (request.requestNumber || request.id) +
          ' — ' + (request.type || 'request') + ' ' + _amount(request) +
          ' telah diterapkan ke Budget.',
      ];
      if (request.maCode) {
        bodyBits.push('MA ' + request.maCode + ' Planned: ' +
          FormatUtil.currency(before) + ' → ' + FormatUtil.currency(after) + '.');
      }
      if (request.type === BUDGET_REQUEST_TYPE.TRANSFER && request.targetMaCode) {
        const t1 = Number((snapshot && snapshot.appliedTargetDetailBefore) || 0);
        const t2 = Number((snapshot && snapshot.appliedTargetDetailAfter) || 0);
        bodyBits.push('MA ' + request.targetMaCode + ' Planned: ' +
          FormatUtil.currency(t1) + ' → ' + FormatUtil.currency(t2) + '.');
      }
      _emitToMany(recipients, {
        category: NOTIFICATION_CATEGORY.BUDGET,
        type: NOTIFICATION_TYPE.BUDGET_REQUEST_APPLIED,
        title: 'Budget Request telah diterapkan ke Budget',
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
        title: 'Budget Request menunggu tindak lanjut',
        body: 'Budget Request ' + (request.requestNumber || request.id) +
          ' — ' + (request.type || 'request') + ' ' + _amount(request) +
          (request.maCode ? ' pada MA ' + request.maCode : '') +
          ' sudah berstatus ' + (request.status || 'Pending') + ' lebih dari ' +
          ((Config.BUDGET_REQUEST && Config.BUDGET_REQUEST.STALE_DAYS) || 5) +
          ' hari. Mohon segera diberikan keputusan.',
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
        title: 'Budget ditolak',
        body: 'Budget tahun anggaran ' + budget.fiscalYear +
          ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (reason || '(tidak ada alasan yang dicantumkan)') +
          '. Silakan lakukan revisi lalu ajukan ulang.',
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
        title: 'Timesheet menunggu review',
        body: 'Timesheet ' + _timesheetTitle(record) + ' diajukan oleh ' + _actorLabel(ctx) + ' — ' +
          (record.totalHours || 0) + ' jam total (' + (record.totalBillableHours || 0) +
          ' jam billable). Mohon ditinjau di Approval Inbox.',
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
        title: 'Timesheet telah disetujui',
        body: 'Timesheet ' + _timesheetTitle(record) + ' telah disetujui oleh ' + _actorLabel(ctx) + '.',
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
        title: 'Timesheet ditolak',
        body: 'Timesheet ' + _timesheetTitle(record) + ' ditolak oleh ' + _actorLabel(ctx) +
          '. Alasan: ' + (reason || '(tidak ada alasan yang dicantumkan)') +
          '. Silakan diperbaiki lalu ajukan ulang.',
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
        title: 'Timesheet telah dikunci',
        body: 'Timesheet ' + _timesheetTitle(record) +
          ' telah dikunci. Silakan hubungi Lead Operation Manager atau Admin jika ada perubahan yang diperlukan.',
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
        title: 'Pengingat: Timesheet jatuh tempo hari ini',
        body: 'Timesheet Anda untuk ' + (record.weekLabel || 'minggu ini') +
          ' masih berstatus Draft. Mohon diajukan hari ini agar proses approval tetap sesuai jadwal.',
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
      SUPERVISOR: 'Supervisor',
      PM: 'Manager On-site',
      FINANCE: 'Finance',
      DIRECTOR: 'Head of Operations',
      OM: 'Lead Operation Manager',
    }[role] || role;
  }

  function _actorLabel(ctx) {
    if (!ctx) return 'Seseorang';
    return ctx.userLabel || ctx.userEmail || 'Seseorang';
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
    if (s < 60) return 'baru saja';
    if (s < 3600) return Math.floor(s / 60) + ' menit lalu';
    if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
    if (s < 7 * 86400) return Math.floor(s / 86400) + ' hari lalu';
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
      const reasonPart = input.reason ? ' Alasan: ' + input.reason + '.' : '';

      _emitToMany(fromUserIds, Object.assign({}, shared, {
        title: 'Project Handover — Anda telah menyerahkan project',
        body: 'Anda telah menyerahkan project ' + (project.projectCode || project.name) +
          ' kepada ' + toLabel + ' terhitung sejak ' + effective + '.' + reasonPart,
      }), input.actor);

      _emitToMany(toUserIds, Object.assign({}, shared, {
        title: 'Anda ditunjuk sebagai Manager On-site baru',
        body: 'Anda telah ditugaskan sebagai Manager On-site baru untuk project ' +
          (project.projectCode || project.name) +
          ' (menggantikan ' + fromLabel + ') terhitung sejak ' + effective +
          '. Seluruh approval pending untuk project ini kini masuk ke inbox Anda.' + reasonPart,
      }), input.actor);

      const oversight = projectOms.concat(hoo).filter(function (id) {
        return fromUserIds.indexOf(id) === -1 && toUserIds.indexOf(id) === -1;
      });
      _emitToMany(oversight, Object.assign({}, shared, {
        title: 'PM Handover pada project ' + (project.projectCode || project.name),
        body: fromLabel + ' telah menyerahkan project ' + (project.projectCode || project.name) +
          ' kepada ' + toLabel + ' terhitung sejak ' + effective + '.' + reasonPart,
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
    // Employee contract expiry reminder (Phase 3g-β).
    emitEmployeeContractEnding: emitEmployeeContractEnding,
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
