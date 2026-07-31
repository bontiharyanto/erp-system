/**
 * DashboardService — role-aware aggregations for the Home / Dashboard
 * landing page. Every role gets a tailored view assembled from the same
 * underlying repositories.
 *
 * Public surface:
 *   load(payload, ctx)  → { role, cards[], charts, tables }
 *
 * The response envelope is deliberately generic so the client can render
 * any card / chart / table without special-casing per role — new
 * dashboards just add new card entries here.
 *
 * Design notes:
 *   - Reads only. Never mutates anything.
 *   - Uses the existing repositories' `findAll` (which itself is cached
 *     via CacheHelper); we add short in-request memoization on top so
 *     the same list isn't fetched twice while building four widgets.
 *   - Currency amounts are surfaced as raw numbers; the client formats.
 *   - Every card carries an optional `linkTo` hash so the tile can be
 *     click-through-able ("Pending approvals · 4" → `#/approvals`).
 */

const DashboardService = (function () {

  // -----------------------------------------------------------------
  // Public
  // -----------------------------------------------------------------

  function load(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('dashboard', 'read');
    PermissionService.require(ctx, 'dashboard', 'read', 'own');
    const role = String(ctx.roleCode || '').toUpperCase();
    const scope = _fetchOnce();
    const view = { role: role, cards: [], charts: {}, tables: {}, meta: {} };

    // Director gets the widest surface: whole-company KPIs + late
    // projects + expense-by-month chart. ADMIN follows the same view
    // so admins can eyeball the whole system.
    if (role === 'DIRECTOR' || role === 'ADMIN') {
      _buildDirector(view, scope, ctx);
    } else if (role === 'FINANCE') {
      _buildFinance(view, scope, ctx);
    } else if (role === 'PM') {
      _buildPm(view, scope, ctx);
    } else if (role === 'SUPERVISOR' || role === 'EMPLOYEE') {
      _buildEmployee(view, scope, ctx);
    } else if (role === 'OM') {
      // Operation Manager sees a PM-flavored view (they oversee delivery)
      // but scoped to every project they're actively assigned to.
      _buildPm(view, scope, ctx);
    } else {
      _buildEmployee(view, scope, ctx);
    }

    return Response.ok(view);
  }

  // -----------------------------------------------------------------
  // Shared bulk fetch — one repo read per entity per request. Every
  // dashboard uses at least 3 of these, so pre-loading pays off.
  // -----------------------------------------------------------------

  function _fetchOnce() {
    return {
      projects: ProjectRepository.findAll(),
      clients: ClientRepository.findAll(),
      milestones: MilestoneRepository.findAll(),
      assignments: AssignmentRepository.findAll(),
      budgets: BudgetRepository.findAll(),
      expenses: ExpenseRepository.findAll(),
      employees: EmployeeRepository.findAll(),
      cashAdvances: (typeof CashAdvanceRepository !== 'undefined')
        ? CashAdvanceRepository.findAll()
        : [],
      issues: (typeof ProjectIssueRepository !== 'undefined')
        ? ProjectIssueRepository.findAll()
        : [],
      pettyCashFunds: (typeof PettyCashFundRepository !== 'undefined')
        ? PettyCashFundRepository.findAll()
        : [],
      pettyCashEntries: (typeof PettyCashEntryRepository !== 'undefined')
        ? PettyCashEntryRepository.findAll()
        : [],
      budgetRequests: (typeof BudgetRequestRepository !== 'undefined')
        ? BudgetRequestRepository.findAll()
        : [],
      timesheets: (typeof TimesheetRepository !== 'undefined')
        ? TimesheetRepository.findAll()
        : [],
      timesheetEntries: (typeof TimesheetEntryRepository !== 'undefined')
        ? TimesheetEntryRepository.findAll()
        : [],
    };
  }

  /**
   * Phase 3a helper: rolls up timesheet data for one week (Monday ISO
   * date). Returns { hours, billableHours, submittedCount,
   * approvedCount, draftCount, pending }.
   */
  function _timesheetWeekTotals(rows, weekStartIso) {
    const bucket = { hours: 0, billableHours: 0, submittedCount: 0, approvedCount: 0, draftCount: 0, pending: 0 };
    (rows || []).forEach(function (r) {
      if (r.isDeleted) return;
      if (r.weekStartDate !== weekStartIso) return;
      bucket.hours += Number(r.totalHours) || 0;
      bucket.billableHours += Number(r.totalBillableHours) || 0;
      if (r.status === TIMESHEET_STATUS.DRAFT) bucket.draftCount++;
      if (r.status === TIMESHEET_STATUS.SUBMITTED) { bucket.submittedCount++; bucket.pending++; }
      if (r.status === TIMESHEET_STATUS.APPROVED) bucket.approvedCount++;
    });
    bucket.hours = Math.round(bucket.hours * 100) / 100;
    bucket.billableHours = Math.round(bucket.billableHours * 100) / 100;
    return bucket;
  }

  // -----------------------------------------------------------------
  // Director — organisational view
  // -----------------------------------------------------------------

  function _buildDirector(view, s /*, ctx */) {
    const activeProjects = s.projects.filter(function (p) {
      return p.status === PROJECT_STATUS.ACTIVE;
    });
    const activeValue = activeProjects.reduce(function (a, p) {
      return a + (Number(p.contractValue) || 0);
    }, 0);

    const pendingBudgets = s.budgets.filter(function (b) {
      return b.status === BUDGET_STATUS.SUBMITTED && !b.isDeleted;
    }).length;
    const inChainExpenses = s.expenses.filter(function (e) {
      return _inChain(e.status) && !e.isDeleted;
    }).length;
    const inChainAdvances = (s.cashAdvances || []).filter(function (a) {
      return _inChain(a.status) && !a.isDeleted;
    }).length;
    const totalPending = pendingBudgets + inChainExpenses + inChainAdvances;
    const outstandingAdvances = (s.cashAdvances || []).filter(function (a) {
      return a.status === CASH_ADVANCE_STATUS.DISBURSED
          || a.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
    });
    const outstandingAdvanceTotal = outstandingAdvances.reduce(function (t, a) {
      return t + (Number(a.amount) || 0);
    }, 0);

    // Company-wide utilisation across every active/approved budget.
    const utilisation = _utilisation(s.budgets, function (b) {
      return b.status === BUDGET_STATUS.APPROVED;
    });

    const overdueMilestones = _overdueMilestones(s.milestones);

    view.cards = [
      _card('active_projects', 'Active projects', activeProjects.length, 'folder_special',
        activeProjects.length + ' running', '#/projects'),
      _card('active_value', 'Active contract value', activeValue, 'monetization_on',
        'Sum of active-status projects', null, 'currency'),
      _card('pending_approvals', 'Pending approvals', totalPending, 'rule_folder',
        pendingBudgets + ' budgets · ' + inChainExpenses + ' expenses · ' + inChainAdvances + ' advances',
        '#/approvals'),
      _card('budget_utilisation', 'Budget utilisation', utilisation.pct, 'trending_up',
        _fmtCurrency(utilisation.realized) + ' of ' + _fmtCurrency(utilisation.planned), '#/budgets', 'percent'),
      _card('outstanding_advances', 'Outstanding advances', outstandingAdvances.length,
        'account_balance_wallet',
        _fmtCurrency(outstandingAdvanceTotal) + ' out with staff', '#/cash-advances'),
    ];

    // Phase 2c — Issues surface for Director oversight.
    const openIssues = (s.issues || []).filter(function (i) {
      return !i.isDeleted
        && (i.status === ISSUE_STATUS.OPEN || i.status === ISSUE_STATUS.IN_PROGRESS);
    });
    const escalatedIssues = openIssues.filter(function (i) { return i.escalated === true; });
    const criticalOpen = openIssues.filter(function (i) { return i.priority === ISSUE_PRIORITY.CRITICAL; });
    view.cards.push(
      _card('open_issues', 'Open issues', openIssues.length, 'report_problem',
        escalatedIssues.length + ' escalated · ' + criticalOpen.length + ' Critical',
        '#/issues')
    );

    // Phase 3a — Timesheet org-wide compliance card. Directors care
    // about "how many timesheets are late" more than "who owes hours",
    // so the metric here is #Draft on the current week (submitted but
    // not yet approved is already the PM's concern).
    if (Config.FEATURES && Config.FEATURES.TIMESHEET) {
      const currentIso = DateUtil.formatDate(DateUtil.startOfWeek(new Date(), Config.TIMESHEET.WEEK_START));
      const w = _timesheetWeekTotals(s.timesheets, currentIso);
      view.cards.push(
        _card('timesheet_compliance', 'Timesheets this week',
          w.approvedCount + w.submittedCount + w.draftCount, 'schedule',
          w.approvedCount + ' approved · ' + w.submittedCount + ' pending · ' +
            w.draftCount + ' still Draft',
          '#/timesheets')
      );
    }
    view.tables.escalatedIssues = escalatedIssues.slice(0, 8).map(function (i) {
      return {
        id: i.id,
        issueNumber: i.issueNumber,
        title: i.title,
        priority: i.priority,
        projectId: i.projectId,
        projectName: _lookupName(s.projects, i.projectId),
        reportedAt: i.reportedAt,
        escalatedAt: i.escalatedAt,
        status: i.status,
      };
    });

    // Phase 2d — Petty Cash surface for Director oversight.
    const pcFunds = (s.pettyCashFunds || []).filter(function (f) { return !f.isDeleted; });
    const pcActiveFunds = pcFunds.filter(function (f) { return f.status === PETTY_CASH_FUND_STATUS.ACTIVE; });
    const pcLowFunds = pcActiveFunds.filter(function (f) {
      const threshold = Number(f.replenishThreshold) || 0;
      const balance = Number(f.currentBalance) || 0;
      return threshold > 0 && balance < threshold;
    });
    const pcBalanceTotal = pcActiveFunds.reduce(function (a, f) {
      return a + (Number(f.currentBalance) || 0);
    }, 0);
    view.cards.push(
      _card('petty_cash_balance', 'Petty cash on hand', pcBalanceTotal, 'payments',
        pcActiveFunds.length + ' funds · ' + pcLowFunds.length + ' below threshold',
        '#/petty-cash', 'currency')
    );

    // Phase 2e — Budget request surface for Director oversight.
    const brqPending = (s.budgetRequests || []).filter(function (r) {
      return !r.isDeleted
        && (r.status === BUDGET_REQUEST_STATUS.PENDING_PM
          || r.status === BUDGET_REQUEST_STATUS.PENDING_FINANCE
          || r.status === BUDGET_REQUEST_STATUS.PENDING_DIRECTOR);
    });
    const brqAppliedYtd = (s.budgetRequests || []).filter(function (r) {
      return r.status === BUDGET_REQUEST_STATUS.APPLIED
        && Date.parse(r.appliedAt || r.updatedAt || r.createdAt) >= _yearStart();
    });
    const brqAppliedNetDelta = brqAppliedYtd.reduce(function (t, r) {
      const amt = Number(r.amount) || 0;
      if (r.type === BUDGET_REQUEST_TYPE.INCREASE) return t + amt;
      if (r.type === BUDGET_REQUEST_TYPE.DECREASE) return t - amt;
      return t;
    }, 0);
    view.cards.push(
      _card('budget_requests', 'Budget requests pending', brqPending.length, 'edit_note',
        brqAppliedYtd.length + ' applied YTD · net ' + _fmtCurrency(brqAppliedNetDelta),
        '#/budget-requests')
    );

    view.charts.expenseByMonth = _expenseByMonth(s.expenses, 6);
    view.charts.projectStatus = _projectStatusBreakdown(s.projects);

    view.tables.overdueMilestones = overdueMilestones.slice(0, 8).map(function (m) {
      return {
        id: m.id,
        name: m.name,
        projectId: m.projectId,
        projectName: _lookupName(s.projects, m.projectId),
        dueDate: m.dueDate,
        daysLate: _daysBetween(m.dueDate, _todayIso()),
        status: m.status,
      };
    });
    view.meta.totals = {
      projects: s.projects.length,
      clients: s.clients.length,
      milestones: s.milestones.length,
      overdue: overdueMilestones.length,
    };
  }

  // -----------------------------------------------------------------
  // Finance — money view
  // -----------------------------------------------------------------

  function _buildFinance(view, s, ctx) {
    // Only the items Finance can act on RIGHT NOW.
    const financeInbox = s.expenses.filter(function (e) {
      if (!_inChain(e.status)) return false;
      const chain = ApprovalService.parse(e.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      // Legacy Submitted rows with no chain are effectively Finance.
      const role = step ? step.role : 'FINANCE';
      return role === 'FINANCE';
    });
    const financeBudgetInbox = s.budgets.filter(function (b) {
      if (b.status !== BUDGET_STATUS.SUBMITTED) return false;
      const chain = ApprovalService.parse(b.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      return !step || step.role === 'FINANCE';
    });

    // Approved-but-not-Paid → the cash still to disburse.
    const approvedUnpaid = s.expenses.filter(function (e) {
      return e.status === EXPENSE_STATUS.APPROVED && !e.isDeleted;
    });
    const approvedUnpaidTotal = approvedUnpaid.reduce(function (a, e) {
      return a + (Number(e.amount) || 0);
    }, 0);

    // YTD paid vs budgeted (whole company).
    const yearStart = _yearStart();
    const paidYtd = s.expenses.reduce(function (a, e) {
      if (e.status !== EXPENSE_STATUS.PAID) return a;
      const t = Date.parse(e.paidAt || e.expenseDate);
      if (isNaN(t) || t < yearStart) return a;
      return a + (Number(e.amount) || 0);
    }, 0);
    const plannedYtd = s.budgets.reduce(function (a, b) {
      if (b.status !== BUDGET_STATUS.APPROVED) return a;
      if (Number(b.fiscalYear) !== new Date().getFullYear()) return a;
      return a + (Number(b.totalPlanned) || 0);
    }, 0);
    const pctYtd = plannedYtd > 0 ? Math.min(100, Math.round((paidYtd / plannedYtd) * 100)) : 0;

    // Cash advances Finance can act on right now — approvals + disbursement +
    // settlement finalisation.
    const financeAdvanceApprovalInbox = (s.cashAdvances || []).filter(function (a) {
      if (!_inChain(a.status)) return false;
      const chain = ApprovalService.parse(a.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      return !step || step.role === 'FINANCE';
    });
    const advancesReadyToDisburse = (s.cashAdvances || []).filter(function (a) {
      return a.status === CASH_ADVANCE_STATUS.APPROVED && !a.isDeleted;
    });
    const advancesReadyToSettle = (s.cashAdvances || []).filter(function (a) {
      return a.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT && !a.isDeleted;
    });
    const outstandingAdvances = (s.cashAdvances || []).filter(function (a) {
      return a.status === CASH_ADVANCE_STATUS.DISBURSED
          || a.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
    });
    const outstandingTotal = outstandingAdvances.reduce(function (t, a) {
      return t + (Number(a.amount) || 0);
    }, 0);
    const overdueAdvances = outstandingAdvances.filter(function (a) {
      if (a.status !== CASH_ADVANCE_STATUS.DISBURSED) return false;
      const t = Date.parse(a.expectedSettlementDate);
      return !isNaN(t) && t < Date.now();
    });

    view.cards = [
      _card('finance_inbox', 'My approval inbox',
        financeInbox.length + financeBudgetInbox.length + financeAdvanceApprovalInbox.length,
        'rule_folder',
        financeInbox.length + ' expenses · ' + financeBudgetInbox.length + ' budgets · ' +
          financeAdvanceApprovalInbox.length + ' advances',
        '#/approvals'),
      _card('approved_unpaid', 'Approved · not yet paid',
        approvedUnpaid.length + advancesReadyToDisburse.length, 'schedule',
        _fmtCurrency(approvedUnpaidTotal) + ' expenses · ' +
          advancesReadyToDisburse.length + ' advances to disburse',
        '#/expenses'),
      _card('outstanding_advances', 'Outstanding cash advances', outstandingAdvances.length,
        'account_balance_wallet',
        _fmtCurrency(outstandingTotal) + ' out · ' + overdueAdvances.length + ' overdue',
        '#/cash-advances'),
      _card('utilisation_ytd', 'Utilisation YTD', pctYtd, 'trending_up',
        _fmtCurrency(paidYtd) + ' of ' + _fmtCurrency(plannedYtd), null, 'percent'),
    ];

    // Phase 3a — Billable-hours card. Sums approved-or-later timesheets
    // for the CURRENT week. Finance uses this to gauge invoiceable
    // capacity before invoices are drafted (Phase 3b).
    if (Config.FEATURES && Config.FEATURES.TIMESHEET) {
      const currentIso = DateUtil.formatDate(DateUtil.startOfWeek(new Date(), Config.TIMESHEET.WEEK_START));
      const w = _timesheetWeekTotals(s.timesheets, currentIso);
      const ratio = w.hours > 0 ? Math.round((w.billableHours / w.hours) * 100) : 0;
      view.cards.push(
        _card('billable_hours', 'Billable hours · this week', w.billableHours, 'schedule',
          w.hours + ' h total · ' + ratio + '% billable · ' + w.approvedCount + ' approved',
          '#/timesheets')
      );
      view.charts.billableHoursThisWeek = _timesheetHoursByDayThisWeek(
        s.timesheets, s.timesheetEntries, currentIso);
    }

    view.charts.cashflow = _expenseByMonth(s.expenses, 6);
    view.charts.expenseByCategory = _expenseByCategory(s.expenses);

    view.tables.outstandingAdvances = outstandingAdvances
      .sort(function (a, b) {
        // Overdue first (earliest expected first), then rest.
        return String(a.expectedSettlementDate || '').localeCompare(String(b.expectedSettlementDate || ''));
      })
      .slice(0, 8)
      .map(function (a) {
        const overdue = a.status === CASH_ADVANCE_STATUS.DISBURSED
          && Date.parse(a.expectedSettlementDate) < Date.now();
        return {
          id: a.id,
          number: a.advanceNumber,
          projectName: _lookupName(s.projects, a.projectId),
          amount: Number(a.amount) || 0,
          expectedSettlementDate: a.expectedSettlementDate,
          status: a.status,
          isOverdue: overdue,
        };
      });

    view.tables.approvedUnpaid = approvedUnpaid
      .sort(function (a, b) { return String(b.approvedAt || '').localeCompare(String(a.approvedAt || '')); })
      .slice(0, 8)
      .map(function (e) {
        return {
          id: e.id,
          number: e.expenseNumber,
          projectName: _lookupName(s.projects, e.projectId),
          amount: Number(e.amount) || 0,
          approvedAt: e.approvedAt,
          maCode: e.maCode,
        };
      });

    // Phase 2d — Petty Cash Finance surface.
    const pcFunds = (s.pettyCashFunds || []).filter(function (f) { return !f.isDeleted; });
    const pcActive = pcFunds.filter(function (f) { return f.status === PETTY_CASH_FUND_STATUS.ACTIVE; });
    const pcLow = pcActive.filter(function (f) {
      const threshold = Number(f.replenishThreshold) || 0;
      const balance = Number(f.currentBalance) || 0;
      return threshold > 0 && balance < threshold;
    });
    const pcEntries = (s.pettyCashEntries || []).filter(function (e) { return !e.isDeleted; });
    const pcPendingApprove = pcEntries.filter(function (e) {
      return e.status === PETTY_CASH_ENTRY_STATUS.SUBMITTED;
    });
    const pcPendingPost = pcEntries.filter(function (e) {
      return e.status === PETTY_CASH_ENTRY_STATUS.APPROVED;
    });

    view.cards.push(
      _card('petty_cash_inbox', 'Petty cash to action',
        pcPendingApprove.length + pcPendingPost.length, 'payments',
        pcPendingApprove.length + ' to approve · ' + pcPendingPost.length + ' to post',
        '#/petty-cash')
    );
    if (pcLow.length) {
      view.cards.push(
        _card('petty_cash_low', 'Funds below threshold', pcLow.length, 'warning',
          pcLow.map(function (f) { return f.name; }).join(' · '), '#/petty-cash')
      );
    }

    view.tables.pettyCashFunds = pcActive
      .sort(function (a, b) {
        const la = (Number(a.replenishThreshold) || 0) - (Number(a.currentBalance) || 0);
        const lb = (Number(b.replenishThreshold) || 0) - (Number(b.currentBalance) || 0);
        return lb - la; // lowest-below-threshold first
      })
      .slice(0, 8)
      .map(function (f) {
        return {
          id: f.id,
          number: f.fundNumber,
          name: f.name,
          currentBalance: Number(f.currentBalance) || 0,
          replenishThreshold: Number(f.replenishThreshold) || 0,
          isBelowThreshold: (Number(f.replenishThreshold) || 0) > 0 &&
            (Number(f.currentBalance) || 0) < (Number(f.replenishThreshold) || 0),
        };
      });

    // Phase 2e — Budget request Finance surface (approval inbox).
    const financeBrqInbox = (s.budgetRequests || []).filter(function (r) {
      if (!r || r.isDeleted) return false;
      if (r.status !== BUDGET_REQUEST_STATUS.PENDING_FINANCE
        && r.status !== BUDGET_REQUEST_STATUS.PENDING_PM
        && r.status !== BUDGET_REQUEST_STATUS.PENDING_DIRECTOR) return false;
      const chain = ApprovalService.parse(r.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      return !step || step.role === 'FINANCE';
    });
    if (financeBrqInbox.length) {
      view.cards.push(
        _card('budget_requests_inbox', 'Budget requests to review', financeBrqInbox.length, 'edit_note',
          'Waiting on Finance', '#/budget-requests')
      );
    }
    view.tables.budgetRequestsInbox = financeBrqInbox
      .sort(function (a, b) { return String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')); })
      .slice(0, 8)
      .map(function (r) {
        return {
          id: r.id,
          number: r.requestNumber,
          projectName: _lookupName(s.projects, r.projectId),
          maCode: r.maCode,
          type: r.type,
          amount: Number(r.amount) || 0,
          submittedAt: r.submittedAt,
        };
      });
  }

  // -----------------------------------------------------------------
  // Project Manager — my delivery view
  // -----------------------------------------------------------------

  function _buildPm(view, s, ctx) {
    const employee = _employeeForUser(ctx.userId, s.employees);
    if (!employee) {
      view.cards = [_card('no_link', 'No employee profile linked', 0, 'error',
        'Ask an admin to link your user to an employee record.')];
      return;
    }

    // Projects this user is actively assigned to as PM (or OM — same view).
    const myAssignments = s.assignments.filter(function (a) {
      if (a.assignmentStatus !== ASSIGNMENT_STATUS.ACTIVE) return false;
      if (a.employeeId !== employee.id) return false;
      return a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER
          || a.role === ASSIGNMENT_ROLE.OPERATION_MANAGER;
    });
    const myProjectIds = _uniq(myAssignments.map(function (a) { return a.projectId; }));
    const myProjects = s.projects.filter(function (p) {
      return myProjectIds.indexOf(p.id) !== -1;
    });
    const activeMyProjects = myProjects.filter(function (p) {
      return p.status === PROJECT_STATUS.ACTIVE;
    });

    // Everyone assigned to any of my projects → team roster.
    const teamAssignments = s.assignments.filter(function (a) {
      return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
        && myProjectIds.indexOf(a.projectId) !== -1;
    });
    const teamHeadcount = _uniq(teamAssignments.map(function (a) { return a.employeeId; })).length;

    // Approval inbox for the PM step where I'm the PM.
    const pmInbox = s.expenses.filter(function (e) {
      if (!_inChain(e.status)) return false;
      const chain = ApprovalService.parse(e.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      return step && step.role === 'PM' && myProjectIds.indexOf(e.projectId) !== -1;
    });
    const pmAdvanceInbox = (s.cashAdvances || []).filter(function (a) {
      if (!_inChain(a.status)) return false;
      const chain = ApprovalService.parse(a.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      return step && step.role === 'PM' && myProjectIds.indexOf(a.projectId) !== -1;
    });
    // Phase 2e — Budget requests where I'm the PM.
    const pmBrqInbox = (s.budgetRequests || []).filter(function (r) {
      if (r.isDeleted) return false;
      if (r.status !== BUDGET_REQUEST_STATUS.PENDING_PM) return false;
      const chain = ApprovalService.parse(r.approvalChain);
      const step = chain ? _currentStep(chain) : null;
      return step && step.role === 'PM' && myProjectIds.indexOf(r.projectId) !== -1;
    });

    // Overdue milestones on my projects.
    const myOverdue = _overdueMilestones(s.milestones).filter(function (m) {
      return myProjectIds.indexOf(m.projectId) !== -1;
    });

    // Phase 2c — Issues on my projects.
    const myProjectIssues = (s.issues || []).filter(function (i) {
      return !i.isDeleted && myProjectIds.indexOf(i.projectId) !== -1;
    });
    const myOpenIssues = myProjectIssues.filter(function (i) {
      return i.status === ISSUE_STATUS.OPEN || i.status === ISSUE_STATUS.IN_PROGRESS;
    });
    const myEscalatedIssues = myOpenIssues.filter(function (i) { return i.escalated === true; });

    // Phase 3a — Timesheets pending my approval. A PM sees any
    // Submitted timesheet whose primaryProjectId is one of theirs.
    // We approximate the full "any entry on my project" check here
    // (dashboard-only view) with primaryProjectId — the accurate
    // check runs in TimesheetService.list.
    const pmTimesheetInbox = (s.timesheets || []).filter(function (t) {
      if (t.isDeleted) return false;
      if (t.status !== TIMESHEET_STATUS.SUBMITTED) return false;
      return t.primaryProjectId && myProjectIds.indexOf(t.primaryProjectId) !== -1;
    });
    const pmTimesheetIsOn = !!(Config.FEATURES && Config.FEATURES.TIMESHEET);

    view.cards = [
      _card('my_projects', 'My active projects', activeMyProjects.length, 'folder_special',
        myProjects.length + ' total across all statuses', '#/projects'),
      _card('team_size', 'Team headcount', teamHeadcount, 'group',
        'Unique employees across my projects'),
      _card('pm_inbox', 'Awaiting my approval',
        pmInbox.length + pmAdvanceInbox.length + pmBrqInbox.length + (pmTimesheetIsOn ? pmTimesheetInbox.length : 0),
        'rule_folder',
        pmInbox.length + ' expenses · ' + pmAdvanceInbox.length + ' advances · ' +
          pmBrqInbox.length + ' budget requests' +
          (pmTimesheetIsOn ? ' · ' + pmTimesheetInbox.length + ' timesheets' : ''),
        '#/approvals'),
      _card('my_overdue', 'Overdue milestones', myOverdue.length, 'schedule',
        myOverdue.length ? 'Attention needed' : 'On track'),
      _card('my_issues', 'Open issues on my projects', myOpenIssues.length, 'report_problem',
        myEscalatedIssues.length + ' escalated', '#/issues'),
    ];

    view.tables.escalatedIssues = myEscalatedIssues.slice(0, 8).map(function (i) {
      return {
        id: i.id,
        issueNumber: i.issueNumber,
        title: i.title,
        priority: i.priority,
        projectId: i.projectId,
        projectName: _lookupName(s.projects, i.projectId),
        reportedAt: i.reportedAt,
        assignedTo: i.assignedTo,
        status: i.status,
      };
    });

    view.tables.budgetRequestsInbox = pmBrqInbox
      .sort(function (a, b) { return String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')); })
      .slice(0, 8)
      .map(function (r) {
        return {
          id: r.id,
          number: r.requestNumber,
          projectName: _lookupName(s.projects, r.projectId),
          maCode: r.maCode,
          type: r.type,
          amount: Number(r.amount) || 0,
          submittedAt: r.submittedAt,
        };
      });

    view.charts.teamAllocation = _teamAllocation(teamAssignments, myProjects, s.employees);

    view.tables.myProjects = activeMyProjects
      .slice(0, 8)
      .map(function (p) {
        const projMilestones = s.milestones.filter(function (m) { return m.projectId === p.id; });
        const done = projMilestones.filter(function (m) { return m.status === MILESTONE_STATUS.COMPLETED; }).length;
        return {
          id: p.id,
          number: p.projectNumber,
          name: p.name,
          progress: Number(p.progress) || 0,
          milestonesDone: done,
          milestonesTotal: projMilestones.length,
          endDate: p.endDate,
        };
      });
  }

  // -----------------------------------------------------------------
  // Employee / Supervisor — my day view
  // -----------------------------------------------------------------

  function _buildEmployee(view, s, ctx) {
    const employee = _employeeForUser(ctx.userId, s.employees);
    if (!employee) {
      view.cards = [_card('no_link', 'No employee profile linked', 0, 'error',
        'Ask an admin to link your user to an employee record.')];
      return;
    }
    const myAssignments = s.assignments.filter(function (a) {
      return a.employeeId === employee.id
        && a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE;
    });
    const myProjectIds = _uniq(myAssignments.map(function (a) { return a.projectId; }));

    const myExpenses = s.expenses.filter(function (e) { return e.requesterId === ctx.userId; });
    const inFlight = myExpenses.filter(function (e) { return _inChain(e.status); });
    const drafts = myExpenses.filter(function (e) { return e.status === EXPENSE_STATUS.DRAFT; });
    const reimbursed = myExpenses.filter(function (e) { return e.status === EXPENSE_STATUS.PAID; });

    const myAdvances = (s.cashAdvances || []).filter(function (a) { return a.requesterId === ctx.userId; });
    const myOpenAdvances = myAdvances.filter(function (a) {
      return a.status === CASH_ADVANCE_STATUS.DISBURSED
          || a.status === CASH_ADVANCE_STATUS.PENDING_SETTLEMENT;
    });
    const myOverdueAdvances = myOpenAdvances.filter(function (a) {
      if (a.status !== CASH_ADVANCE_STATUS.DISBURSED) return false;
      const t = Date.parse(a.expectedSettlementDate);
      return !isNaN(t) && t < Date.now();
    });

    // Milestones on my projects due in the next 30 days (or already overdue).
    const horizon = Date.now() + 30 * 86400 * 1000;
    const upcoming = s.milestones.filter(function (m) {
      if (myProjectIds.indexOf(m.projectId) === -1) return false;
      if (m.status === MILESTONE_STATUS.COMPLETED) return false;
      const t = Date.parse(m.dueDate);
      return !isNaN(t) && t <= horizon;
    }).sort(function (a, b) {
      return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
    });

    // Phase 2c — issues where I'm the reporter or assignee.
    const myIssues = (s.issues || []).filter(function (i) {
      return !i.isDeleted
        && (i.reportedBy === ctx.userId || i.assignedTo === ctx.userId);
    });
    const myOpenIssues = myIssues.filter(function (i) {
      return i.status === ISSUE_STATUS.OPEN || i.status === ISSUE_STATUS.IN_PROGRESS;
    });
    const myAssignedIssues = myIssues.filter(function (i) {
      return i.assignedTo === ctx.userId
        && (i.status === ISSUE_STATUS.OPEN || i.status === ISSUE_STATUS.IN_PROGRESS);
    });
    const myResolvedAwaitingVerify = myIssues.filter(function (i) {
      return i.reportedBy === ctx.userId && i.status === ISSUE_STATUS.RESOLVED;
    });

    // Assemble cards permission-first so a role that lacks
    // expense / cashAdvance grants (e.g. bare EMPLOYEE post Phase 3g
    // matrix cleanup) doesn't get dead cards linking to modules the
    // sidebar has hidden. Supervisor keeps them because their matrix
    // still carries the submitter grants.
    view.cards = [
      _card('my_assignments', 'Active assignments', myAssignments.length, 'group_work',
        myProjectIds.length + ' project' + (myProjectIds.length === 1 ? '' : 's'), '#/assignments'),
    ];

    if (PermissionService.can(ctx, 'expense', 'read', 'own')) {
      view.cards.push(
        _card('my_in_flight', 'Expenses in flight', inFlight.length, 'receipt_long',
          drafts.length + ' still in Draft', '#/expenses')
      );
    }

    if (PermissionService.can(ctx, 'cashAdvance', 'read', 'own')) {
      view.cards.push(
        _card('my_advances', 'Cash advances open', myOpenAdvances.length, 'account_balance_wallet',
          myOverdueAdvances.length
            ? myOverdueAdvances.length + ' overdue — settle now'
            : (myOpenAdvances.length ? 'Waiting for settlement' : 'None outstanding'),
          '#/cash-advances')
      );
    }

    view.cards.push(
      _card('my_upcoming', 'Milestones · next 30d', upcoming.length, 'flag',
        'Includes anything overdue', '#/projects'),
      _card('my_issues', 'Issues on my plate', myOpenIssues.length, 'report_problem',
        myAssignedIssues.length + ' assigned to me · ' + myResolvedAwaitingVerify.length + ' awaiting my verify',
        '#/issues')
    );

    // Phase 3a — Timesheet card. Only rendered if the feature is on
    // and the employee has at least one submitted-or-later timesheet
    // ever OR is currently in the middle of the week (so brand-new
    // employees don't get a card cluttering their first day).
    if (Config.FEATURES && Config.FEATURES.TIMESHEET) {
      const currentIso = DateUtil.formatDate(DateUtil.startOfWeek(new Date(), Config.TIMESHEET.WEEK_START));
      const myWeek = (s.timesheets || []).find(function (t) {
        return t.employeeId === employee.id && t.weekStartDate === currentIso;
      });
      const status = myWeek ? myWeek.status : 'NotStarted';
      const hoursSoFar = myWeek ? (Number(myWeek.totalHours) || 0) : 0;
      const statusLabel = status === 'NotStarted' ? 'Not started yet' : status;
      view.cards.push(
        _card('my_timesheet', 'This week timesheet', hoursSoFar, 'schedule',
          statusLabel + ' · ' + currentIso, '#/timesheets')
      );
    }

    // Phase 2d — Petty Cash custodian surface. Two gates: (a) the caller
    // actually holds a fund, and (b) their role still carries the
    // pettyCash:read grant. Employees post the Phase 3g matrix cleanup
    // no longer have (b) and skip this even if legacy custodian rows
    // still name them.
    const myFunds = (s.pettyCashFunds || []).filter(function (f) {
      return !f.isDeleted && f.custodianUserId === ctx.userId;
    });
    if (myFunds.length && PermissionService.can(ctx, 'pettyCash', 'read', 'own')) {
      const myLow = myFunds.filter(function (f) {
        const threshold = Number(f.replenishThreshold) || 0;
        return threshold > 0 && (Number(f.currentBalance) || 0) < threshold;
      });
      const myBalance = myFunds.reduce(function (a, f) { return a + (Number(f.currentBalance) || 0); }, 0);
      view.cards.push(
        _card('my_petty_cash', 'Petty cash I hold', myBalance, 'payments',
          myFunds.length + ' fund' + (myFunds.length === 1 ? '' : 's') +
            (myLow.length ? ' · ' + myLow.length + ' below threshold' : ''),
          '#/petty-cash', 'currency')
      );
      view.tables.myPettyCashFunds = myFunds.map(function (f) {
        return {
          id: f.id,
          number: f.fundNumber,
          name: f.name,
          currentBalance: Number(f.currentBalance) || 0,
          replenishThreshold: Number(f.replenishThreshold) || 0,
          isBelowThreshold: (Number(f.replenishThreshold) || 0) > 0 &&
            (Number(f.currentBalance) || 0) < (Number(f.replenishThreshold) || 0),
        };
      });
    }

    view.tables.myAssignments = myAssignments.slice(0, 8).map(function (a) {
      const p = _findById(s.projects, a.projectId);
      return {
        id: a.id,
        role: a.role,
        allocationPercentage: Number(a.allocationPercentage) || 0,
        projectId: a.projectId,
        projectName: p ? p.name : '—',
        projectNumber: p ? p.projectNumber : null,
        startDate: a.startDate,
        endDate: a.endDate,
      };
    });
    view.tables.myUpcoming = upcoming.slice(0, 8).map(function (m) {
      return {
        id: m.id,
        name: m.name,
        dueDate: m.dueDate,
        status: m.status,
        projectName: _lookupName(s.projects, m.projectId),
      };
    });
    view.tables.myExpenses = inFlight
      .sort(function (a, b) { return String(b.expenseDate || '').localeCompare(String(a.expenseDate || '')); })
      .slice(0, 6)
      .map(function (e) {
        return {
          id: e.id,
          number: e.expenseNumber,
          amount: Number(e.amount) || 0,
          status: e.status,
          expenseDate: e.expenseDate,
          projectName: _lookupName(s.projects, e.projectId),
        };
      });
    view.tables.myAdvances = myOpenAdvances
      .sort(function (a, b) {
        return String(a.expectedSettlementDate || '').localeCompare(String(b.expectedSettlementDate || ''));
      })
      .slice(0, 6)
      .map(function (a) {
        const overdue = a.status === CASH_ADVANCE_STATUS.DISBURSED
          && Date.parse(a.expectedSettlementDate) < Date.now();
        return {
          id: a.id,
          number: a.advanceNumber,
          amount: Number(a.amount) || 0,
          status: a.status,
          expectedSettlementDate: a.expectedSettlementDate,
          projectName: _lookupName(s.projects, a.projectId),
          isOverdue: overdue,
        };
      });

    // Phase 2c — issues awaiting my action (either mine to work, or mine to verify).
    const myIssueQueue = myOpenIssues.concat(myResolvedAwaitingVerify);
    view.tables.myIssues = myIssueQueue
      .slice(0, 8)
      .map(function (i) {
        return {
          id: i.id,
          issueNumber: i.issueNumber,
          title: i.title,
          priority: i.priority,
          status: i.status,
          projectName: _lookupName(s.projects, i.projectId),
          reportedAt: i.reportedAt,
          escalated: i.escalated === true,
          role: i.assignedTo === ctx.userId ? 'assignee' : 'reporter',
        };
      });

    // Phase 2e — Budget requests I raised, sorted by activity.
    const myBrq = (s.budgetRequests || []).filter(function (r) {
      return !r.isDeleted && r.requesterId === ctx.userId;
    });
    const myBrqInFlight = myBrq.filter(function (r) {
      return r.status === BUDGET_REQUEST_STATUS.DRAFT
        || r.status === BUDGET_REQUEST_STATUS.PENDING_PM
        || r.status === BUDGET_REQUEST_STATUS.PENDING_FINANCE
        || r.status === BUDGET_REQUEST_STATUS.PENDING_DIRECTOR;
    });
    if (myBrq.length) {
      view.cards.push(
        _card('my_budget_requests', 'My budget requests', myBrqInFlight.length, 'edit_note',
          myBrqInFlight.length + ' in flight · ' + (myBrq.length - myBrqInFlight.length) + ' closed',
          '#/budget-requests')
      );
      view.tables.myBudgetRequests = myBrq
        .sort(function (a, b) { return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')); })
        .slice(0, 6)
        .map(function (r) {
          return {
            id: r.id,
            number: r.requestNumber,
            projectName: _lookupName(s.projects, r.projectId),
            maCode: r.maCode,
            type: r.type,
            amount: Number(r.amount) || 0,
            status: r.status,
            submittedAt: r.submittedAt,
          };
        });
    }
  }

  // -----------------------------------------------------------------
  // Helpers — cards, charts, lookups
  // -----------------------------------------------------------------

  function _card(id, label, value, icon, subtitle, linkTo, format) {
    return {
      id: id,
      label: label,
      value: value,
      icon: icon || 'info',
      subtitle: subtitle || null,
      linkTo: linkTo || null,
      format: format || 'number', // 'number' | 'currency' | 'percent'
    };
  }

  function _inChain(status) {
    return status === EXPENSE_STATUS.SUBMITTED
        || status === EXPENSE_STATUS.PENDING_PM
        || status === EXPENSE_STATUS.PENDING_FINANCE
        || status === EXPENSE_STATUS.PENDING_DIRECTOR;
  }

  function _currentStep(chain) {
    if (!chain || chain.terminal || !chain.steps) return null;
    return chain.steps[chain.currentIndex] || null;
  }

  function _utilisation(budgets, predicate) {
    let planned = 0, realized = 0;
    budgets.forEach(function (b) {
      if (predicate && !predicate(b)) return;
      planned += Number(b.totalPlanned) || 0;
      realized += Number(b.totalRealized) || 0;
    });
    const pct = planned > 0 ? Math.min(100, Math.round((realized / planned) * 100)) : 0;
    return { planned: planned, realized: realized, pct: pct };
  }

  function _overdueMilestones(all) {
    const today = _todayIso();
    return all.filter(function (m) {
      if (m.status === MILESTONE_STATUS.COMPLETED) return false;
      if (!m.dueDate) return false;
      return String(m.dueDate) < today;
    }).sort(function (a, b) {
      return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
    });
  }

  function _expenseByMonth(expenses, monthsBack) {
    const now = new Date();
    const buckets = [];
    for (let i = monthsBack - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({
        key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'),
        label: d.toLocaleString('en-US', { month: 'short' }) + ' ' + String(d.getFullYear()).slice(2),
        total: 0,
      });
    }
    const map = {};
    buckets.forEach(function (b) { map[b.key] = b; });
    expenses.forEach(function (e) {
      if (e.status !== EXPENSE_STATUS.PAID) return;
      const t = Date.parse(e.paidAt || e.expenseDate);
      if (isNaN(t)) return;
      const dt = new Date(t);
      const key = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
      if (map[key]) map[key].total += Number(e.amount) || 0;
    });
    return {
      labels: buckets.map(function (b) { return b.label; }),
      values: buckets.map(function (b) { return Math.round(b.total); }),
    };
  }

  /**
   * Phase 3a — hours-per-day bar chart data for the current week.
   * Sums entries whose parent timesheet is Approved or Locked (i.e.
   * definitive billable data). Draft/Submitted are excluded so the
   * chart doesn't fluctuate with in-flight edits.
   */
  function _timesheetHoursByDayThisWeek(timesheets, entries, weekStartIso) {
    const approvedIds = {};
    (timesheets || []).forEach(function (t) {
      if (t.weekStartDate !== weekStartIso) return;
      if (t.status === TIMESHEET_STATUS.APPROVED || t.status === TIMESHEET_STATUS.LOCKED) {
        approvedIds[t.id] = true;
      }
    });
    const labels = [];
    const values = [];
    for (let i = 0; i < 7; i++) {
      const d = DateUtil.addDays(weekStartIso, i);
      const iso = DateUtil.formatDate(d);
      labels.push(iso.substring(5)); // 'MM-dd'
      values.push(0);
    }
    (entries || []).forEach(function (e) {
      if (!approvedIds[e.timesheetId]) return;
      if (!e.billable) return;
      const iso = DateUtil.formatDate(DateUtil.parse(e.date));
      const idx = DateUtil.diffDays(weekStartIso, iso);
      if (idx >= 0 && idx < 7) values[idx] += Number(e.hours) || 0;
    });
    return { labels: labels, values: values.map(function (v) { return Math.round(v * 100) / 100; }) };
  }

  function _expenseByCategory(expenses) {
    const totals = {};
    expenses.forEach(function (e) {
      if (e.status !== EXPENSE_STATUS.PAID) return;
      const key = e.categoryId || 'unknown';
      totals[key] = (totals[key] || 0) + (Number(e.amount) || 0);
    });
    const cats = BudgetCategoryRepository.findAll();
    const catByeId = {};
    cats.forEach(function (c) { catByeId[c.id] = c; });
    const entries = Object.keys(totals).map(function (k) {
      const c = catByeId[k];
      return {
        label: c ? c.name : k,
        code: c ? c.code : k,
        value: Math.round(totals[k]),
      };
    }).sort(function (a, b) { return b.value - a.value; });
    return {
      labels: entries.map(function (e) { return e.label; }),
      values: entries.map(function (e) { return e.value; }),
      codes: entries.map(function (e) { return e.code; }),
    };
  }

  function _projectStatusBreakdown(projects) {
    const buckets = {};
    projects.forEach(function (p) {
      const k = p.status || 'Unknown';
      buckets[k] = (buckets[k] || 0) + 1;
    });
    const labels = Object.keys(buckets);
    return { labels: labels, values: labels.map(function (k) { return buckets[k]; }) };
  }

  function _teamAllocation(assignments, projects, employees) {
    // Sum allocation% per project so the PM can see where the team is loaded.
    const byProject = {};
    assignments.forEach(function (a) {
      byProject[a.projectId] = (byProject[a.projectId] || 0) + (Number(a.allocationPercentage) || 0);
    });
    const entries = projects.map(function (p) {
      return { label: p.name, value: Math.round(byProject[p.id] || 0) };
    }).sort(function (a, b) { return b.value - a.value; });
    return {
      labels: entries.map(function (e) { return e.label; }),
      values: entries.map(function (e) { return e.value; }),
    };
  }

  function _employeeForUser(userId, employees) {
    const user = UserRepository.findById(userId);
    if (!user || !user.employeeId) return null;
    return _findById(employees, user.employeeId);
  }

  function _lookupName(collection, id) {
    const rec = _findById(collection, id);
    return rec ? (rec.name || rec.title || '—') : '—';
  }

  function _findById(arr, id) {
    if (!id) return null;
    for (let i = 0; i < arr.length; i++) { if (arr[i].id === id) return arr[i]; }
    return null;
  }

  function _uniq(arr) {
    const seen = {};
    const out = [];
    arr.forEach(function (v) { if (!seen[v]) { seen[v] = true; out.push(v); } });
    return out;
  }

  function _todayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
      '-' + String(d.getDate()).padStart(2, '0');
  }

  function _yearStart() {
    return new Date(new Date().getFullYear(), 0, 1).getTime();
  }

  function _daysBetween(a, b) {
    const ta = Date.parse(a), tb = Date.parse(b);
    if (isNaN(ta) || isNaN(tb)) return 0;
    return Math.round((tb - ta) / 86400000);
  }

  function _fmtCurrency(n) {
    return (Config.DEFAULT_CURRENCY || 'IDR') + ' ' + (Number(n) || 0).toLocaleString();
  }

  return {
    load: load,
  };
})();
