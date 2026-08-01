/**
 * ReminderService — the daily "look at what's due soon" worker.
 *
 * Two responsibilities:
 *   1. Milestone reminders — for every non-completed milestone whose
 *      dueDate is at an offset in `Config.REMINDERS.MILESTONE_OFFSETS_DAYS`
 *      (default: H-3, H-1, day-of, +1d overdue) fire a notification
 *      to every active PM on the project.
 *   2. Assignment-ending reminders — for every active assignment
 *      whose endDate is at an offset in
 *      `Config.REMINDERS.ASSIGNMENT_OFFSETS_DAYS` (default: 7d before
 *      and day-of endDate) fire a notification to the assignee's
 *      user (if they have a login) and to every project PM.
 *
 * Idempotency
 *   The worker MUST be safe to re-run any number of times per day
 *   (Apps Script sometimes fires the same trigger twice in a row).
 *   For each (recipient × subject × dayBucket) we skip emit if a
 *   matching notification row already exists.
 *
 * Every emit path is via NotificationService, so user preferences
 * automatically gate whether the reminder lands in-app / email.
 */

const ReminderService = (function () {

  // -----------------------------------------------------------------
  // Public entry
  // -----------------------------------------------------------------

  /**
   * Runs both sweeps back-to-back and returns a summary object suitable
   * for logging. Never throws — one broken subject shouldn't stop the
   * others.
   */
  function runDailyReminders() {
    const summary = {
      startedAt: DateUtil.nowIso(),
      milestones: { checked: 0, notified: 0, skipped: 0, errors: 0 },
      assignments: { checked: 0, notified: 0, skipped: 0, errors: 0 },
      cashAdvances: { checked: 0, notified: 0, skipped: 0, errors: 0 },
    };
    try {
      _runMilestoneSweep(summary.milestones);
    } catch (e) {
      summary.milestones.errors++;
      console.warn('Milestone reminder sweep failed: ' + e.message);
    }
    try {
      _runAssignmentSweep(summary.assignments);
    } catch (e) {
      summary.assignments.errors++;
      console.warn('Assignment reminder sweep failed: ' + e.message);
    }
    try {
      _runCashAdvanceOverdueSweep(summary.cashAdvances);
    } catch (e) {
      summary.cashAdvances.errors++;
      console.warn('Cash-advance overdue sweep failed: ' + e.message);
    }
    summary.issues = { checked: 0, escalated: 0, skipped: 0, errors: 0 };
    try {
      _runIssueSlaSweep(summary.issues);
    } catch (e) {
      summary.issues.errors++;
      console.warn('Issue SLA sweep failed: ' + e.message);
    }
    summary.pettyCash = {
      lowBalanceChecked: 0, lowBalanceNotified: 0, lowBalanceSkipped: 0,
      reconChecked: 0, reconNotified: 0, reconSkipped: 0,
      errors: 0,
    };
    try {
      _runPettyCashLowBalanceSweep(summary.pettyCash);
    } catch (e) {
      summary.pettyCash.errors++;
      console.warn('Petty-cash low-balance sweep failed: ' + e.message);
    }
    try {
      _runPettyCashReconOverdueSweep(summary.pettyCash);
    } catch (e) {
      summary.pettyCash.errors++;
      console.warn('Petty-cash recon overdue sweep failed: ' + e.message);
    }
    summary.budgetRequests = { checked: 0, notified: 0, skipped: 0, errors: 0 };
    try {
      _runBudgetRequestStaleSweep(summary.budgetRequests);
    } catch (e) {
      summary.budgetRequests.errors++;
      console.warn('Budget-request stale sweep failed: ' + e.message);
    }
    summary.calendar = { checked: 0, synced: 0, failed: 0, skipped: 0, errors: 0 };
    try {
      _runCalendarSweep(summary.calendar);
    } catch (e) {
      summary.calendar.errors++;
      console.warn('Calendar sweep failed: ' + e.message);
    }
    summary.employeeContracts = { checked: 0, notified: 0, skipped: 0, errors: 0 };
    try {
      _runEmployeeContractEndingSweep(summary.employeeContracts);
    } catch (e) {
      summary.employeeContracts.errors++;
      console.warn('Employee-contract sweep failed: ' + e.message);
    }
    // Phase 3a — Timesheet weekly reminder + auto-lock. The service
    // guards internally on `Config.TIMESHEET.REMINDER_DAY` /
    // `AUTO_LOCK_AFTER_DAYS`, so calling every day is safe and the
    // sweep no-ops on non-matching days.
    summary.timesheet = {
      reminderChecked: 0, reminderSent: 0, reminderSkipped: 0,
      lockChecked: 0, locked: 0, lockSkipped: 0,
      errors: 0,
    };
    try {
      if (typeof TimesheetService !== 'undefined') {
        const rBucket = { checked: 0, reminded: 0, skipped: 0, errors: 0 };
        TimesheetService.runWeeklyReminderSweep(rBucket);
        summary.timesheet.reminderChecked = rBucket.checked;
        summary.timesheet.reminderSent = rBucket.reminded;
        summary.timesheet.reminderSkipped = rBucket.skipped;
        summary.timesheet.errors += rBucket.errors;

        const lBucket = { checked: 0, locked: 0, skipped: 0, errors: 0 };
        TimesheetService.runAutoLockSweep(lBucket);
        summary.timesheet.lockChecked = lBucket.checked;
        summary.timesheet.locked = lBucket.locked;
        summary.timesheet.lockSkipped = lBucket.skipped;
        summary.timesheet.errors += lBucket.errors;
      }
    } catch (e) {
      summary.timesheet.errors++;
      console.warn('Timesheet sweeps failed: ' + e.message);
    }
    summary.finishedAt = DateUtil.nowIso();
    console.log('ReminderService: ' + JSON.stringify(summary));
    return summary;
  }

  // -----------------------------------------------------------------
  // Milestone sweep
  // -----------------------------------------------------------------

  function _runMilestoneSweep(stats) {
    const offsets = (Config.REMINDERS && Config.REMINDERS.MILESTONE_OFFSETS_DAYS) || [3, 1, 0, -1];
    const today = _today();
    const milestones = MilestoneRepository.findAll().filter(function (m) {
      return m.status !== MILESTONE_STATUS.COMPLETED && !m.isDeleted && m.dueDate;
    });

    // Pre-index projects and assignments so we don't refetch per row.
    const projectsById = {};
    ProjectRepository.findAll().forEach(function (p) { projectsById[p.id] = p; });
    const assignmentsByProject = {};
    AssignmentRepository.findAll().forEach(function (a) {
      (assignmentsByProject[a.projectId] = assignmentsByProject[a.projectId] || []).push(a);
    });
    const usersByEmployee = _usersByEmployee();

    milestones.forEach(function (m) {
      stats.checked++;
      const daysUntil = _daysBetween(today, _asDate(m.dueDate));
      if (offsets.indexOf(daysUntil) === -1) return;

      const project = projectsById[m.projectId];
      // Recipients: every active PM on the project.
      const pmUserIds = _pmUserIdsForProject(m.projectId,
        assignmentsByProject[m.projectId] || [], usersByEmployee);
      if (!pmUserIds.length) { stats.skipped++; return; }

      const kind = daysUntil < 0 ? 'overdue' : 'upcoming';
      const type = daysUntil < 0
        ? NOTIFICATION_TYPE.MILESTONE_OVERDUE
        : NOTIFICATION_TYPE.MILESTONE_UPCOMING;

      const fresh = _filterFreshRecipients(pmUserIds, type, m.id, today);
      if (!fresh.length) { stats.skipped++; return; }

      NotificationService.emitMilestoneReminder(m, project, fresh, kind, _systemCtx());
      stats.notified += fresh.length;
    });
  }

  // -----------------------------------------------------------------
  // Assignment sweep
  // -----------------------------------------------------------------

  function _runAssignmentSweep(stats) {
    const offsets = (Config.REMINDERS && Config.REMINDERS.ASSIGNMENT_OFFSETS_DAYS) || [7, 0];
    const today = _today();

    const assignments = AssignmentRepository.findAll().filter(function (a) {
      return a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE
        && !a.isDeleted
        && a.endDate;
    });

    const projectsById = {};
    ProjectRepository.findAll().forEach(function (p) { projectsById[p.id] = p; });
    const assignmentsByProject = {};
    AssignmentRepository.findAll().forEach(function (a) {
      (assignmentsByProject[a.projectId] = assignmentsByProject[a.projectId] || []).push(a);
    });
    const usersByEmployee = _usersByEmployee();

    assignments.forEach(function (a) {
      stats.checked++;
      const daysUntil = _daysBetween(today, _asDate(a.endDate));
      if (offsets.indexOf(daysUntil) === -1) return;

      const project = projectsById[a.projectId];
      // Recipients:
      //   - the assignee (if they have a user account),
      //   - and every active PM on the project (they oversee resourcing).
      const recipients = {};
      const assigneeUserId = usersByEmployee[a.employeeId];
      if (assigneeUserId) recipients[assigneeUserId] = true;
      _pmUserIdsForProject(a.projectId,
        assignmentsByProject[a.projectId] || [],
        usersByEmployee
      ).forEach(function (uid) { recipients[uid] = true; });
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.skipped++; return; }

      const kind = daysUntil === 0 ? 'today' : 'soon';
      const type = daysUntil === 0
        ? NOTIFICATION_TYPE.ASSIGNMENT_ENDING_TODAY
        : NOTIFICATION_TYPE.ASSIGNMENT_ENDING_SOON;

      const fresh = _filterFreshRecipients(userIds, type, a.id, today);
      if (!fresh.length) { stats.skipped++; return; }

      NotificationService.emitAssignmentEndingReminder(a, project, fresh, kind, _systemCtx());
      stats.notified += fresh.length;
    });
  }

  // -----------------------------------------------------------------
  // Cash advance overdue sweep (Phase 2b)
  //
  // Fires a daily reminder to the requester + project PMs for every
  // Disbursed advance whose expectedSettlementDate has passed. Uses
  // the same freshness filter as milestones so re-runs on the same
  // day are safe.
  // -----------------------------------------------------------------

  function _runCashAdvanceOverdueSweep(stats) {
    const today = _today();
    const todayStr = _todayStr();

    const outstanding = CashAdvanceRepository.findOutstanding().filter(function (a) {
      return a.status === CASH_ADVANCE_STATUS.DISBURSED && a.expectedSettlementDate;
    });

    // Pre-index for O(1) project + PM lookup per row.
    const projectsById = {};
    ProjectRepository.findAll().forEach(function (p) { projectsById[p.id] = p; });
    const assignmentsByProject = {};
    AssignmentRepository.findAll().forEach(function (a) {
      (assignmentsByProject[a.projectId] = assignmentsByProject[a.projectId] || []).push(a);
    });
    const usersByEmployee = _usersByEmployee();

    outstanding.forEach(function (adv) {
      stats.checked++;
      const daysUntil = _daysBetween(today, _asDate(adv.expectedSettlementDate));
      // Fire only after the due date has passed. daysUntil < 0 = overdue.
      if (isNaN(daysUntil) || daysUntil >= 0) return;

      const project = projectsById[adv.projectId] || null;
      const pmUserIds = _pmUserIdsForProject(adv.projectId,
        assignmentsByProject[adv.projectId] || [], usersByEmployee);
      const recipients = {};
      if (adv.requesterId) recipients[adv.requesterId] = true;
      pmUserIds.forEach(function (uid) { recipients[uid] = true; });
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.skipped++; return; }

      const fresh = _filterFreshRecipients(userIds, NOTIFICATION_TYPE.CASH_ADVANCE_OVERDUE, adv.id, todayStr);
      if (!fresh.length) { stats.skipped++; return; }

      NotificationService.emitCashAdvanceOverdue(adv, project, fresh, _systemCtx());
      stats.notified += fresh.length;
    });
  }

  // -----------------------------------------------------------------
  // Issue SLA sweep (Phase 2c)
  //
  // For every open/in-progress issue whose age (from reportedAt) exceeds
  // the SLA for its priority, flip `escalated=true` on the row and fire
  // an ISSUE_ESCALATED notification.
  //
  // Idempotent by design: we skip any issue that already has
  // `escalated === true` so the sweep can run any number of times.
  // If the issue is Reopened by a user, ProjectIssueService clears
  // `escalated` so a re-breach will fire again.
  // -----------------------------------------------------------------

  function _runIssueSlaSweep(stats) {
    const slaByPriority = (Config.ISSUE && Config.ISSUE.SLA_DAYS_BY_PRIORITY) || {
      Critical: 1, High: 3, Medium: 7, Low: 14,
    };
    const today = _today();
    const sysCtx = _systemCtx();
    sysCtx.systemActor = 'sla-sweep';

    const open = ProjectIssueRepository.findOpen().filter(function (i) {
      return !i.escalated && !i.isDeleted && i.reportedAt;
    });

    // Pre-index projects + PM users for O(1) recipient lookup per row.
    const projectsById = {};
    ProjectRepository.findAll().forEach(function (p) { projectsById[p.id] = p; });
    const assignmentsByProject = {};
    AssignmentRepository.findAll().forEach(function (a) {
      (assignmentsByProject[a.projectId] = assignmentsByProject[a.projectId] || []).push(a);
    });
    const usersByEmployee = _usersByEmployee();

    open.forEach(function (issue) {
      stats.checked++;
      const priority = issue.priority || ISSUE_PRIORITY.MEDIUM;
      const slaDays = slaByPriority[priority];
      if (!slaDays) return;

      const ageDays = _daysBetween(_asDate(issue.reportedAt), today);
      if (isNaN(ageDays) || ageDays < slaDays) { stats.skipped++; return; }

      // Persist the escalation flag first so we don't double-fire even
      // if the notification step throws.
      try {
        ProjectIssueRepository.update(issue.id, {
          escalated: true,
          escalatedAt: DateUtil.nowIso(),
          escalatedBy: 'system',
          escalationReason: 'SLA breach: ' + priority + ' issue open for ' + ageDays + 'd (limit ' + slaDays + 'd).',
        }, sysCtx);
      } catch (e) {
        stats.errors++;
        console.warn('Failed to flag issue ' + issue.id + ' escalated: ' + e.message);
        return;
      }

      // Reload the row so notification body reflects the freshly-set fields.
      const fresh = ProjectIssueRepository.findById(issue.id) || issue;
      const pmUserIds = _pmUserIdsForProject(issue.projectId,
        assignmentsByProject[issue.projectId] || [], usersByEmployee);
      const recipients = {};
      if (fresh.reportedBy) recipients[fresh.reportedBy] = true;
      if (fresh.assignedTo) recipients[fresh.assignedTo] = true;
      if (fresh.escalatedTo) recipients[fresh.escalatedTo] = true;
      pmUserIds.forEach(function (uid) { recipients[uid] = true; });
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.skipped++; return; }

      NotificationService.emitIssueEscalated(fresh, userIds, sysCtx);
      stats.escalated++;
    });
  }

  // -----------------------------------------------------------------
  // Petty Cash sweeps (Phase 2d)
  //
  // - Low balance: for every Active fund whose currentBalance sits
  //   below replenishThreshold, ping Finance + custodian. Deduped per
  //   (fund × day) via _filterFreshRecipients so it fires at most once
  //   per fund per day even if the trigger double-fires.
  //
  // - Recon overdue: for every Active fund whose most-recent approved
  //   reconciliation ended more than RECON_OVERDUE_DAYS ago (or is
  //   missing altogether AND the fund is older than the same window),
  //   ping Finance + custodian.
  // -----------------------------------------------------------------

  function _runPettyCashLowBalanceSweep(stats) {
    const todayStr = _todayStr();
    const funds = PettyCashFundRepository.findActive().filter(function (f) {
      const threshold = Number(f.replenishThreshold) || 0;
      const balance = Number(f.currentBalance) || 0;
      return !f.isDeleted && threshold > 0 && balance < threshold;
    });
    const financeUserIds = _usersWithRoleCode(ROLE_CODES.FINANCE);
    const sysCtx = _systemCtx();

    funds.forEach(function (fund) {
      stats.lowBalanceChecked++;
      const recipients = {};
      financeUserIds.forEach(function (uid) { recipients[uid] = true; });
      if (fund.custodianUserId) recipients[fund.custodianUserId] = true;
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.lowBalanceSkipped++; return; }

      const fresh = _filterFreshRecipients(
        userIds,
        NOTIFICATION_TYPE.PETTY_CASH_REPLENISH_NEEDED,
        fund.id,
        todayStr
      );
      if (!fresh.length) { stats.lowBalanceSkipped++; return; }
      NotificationService.emitPettyCashReplenishNeeded(fund, sysCtx);
      stats.lowBalanceNotified += fresh.length;
    });
  }

  function _runPettyCashReconOverdueSweep(stats) {
    const overdueDays = Number(Config.PETTY_CASH.RECON_OVERDUE_DAYS) || 3;
    const today = _today();
    const todayStr = _todayStr();
    const financeUserIds = _usersWithRoleCode(ROLE_CODES.FINANCE);
    const sysCtx = _systemCtx();

    const funds = PettyCashFundRepository.findActive().filter(function (f) { return !f.isDeleted; });
    funds.forEach(function (fund) {
      stats.reconChecked++;
      const latest = PettyCashReconciliationRepository.findLatestByFund(fund.id);
      let considerFrom;
      if (latest && latest.status === PETTY_CASH_RECON_STATUS.APPROVED) {
        considerFrom = _asDate(latest.periodEnd);
      } else if (fund.openedAt) {
        considerFrom = _asDate(String(fund.openedAt).substring(0, 10));
      } else {
        stats.reconSkipped++;
        return;
      }
      const daysSince = _daysBetween(considerFrom, today);
      if (isNaN(daysSince) || daysSince < overdueDays) {
        stats.reconSkipped++;
        return;
      }

      const recipients = {};
      financeUserIds.forEach(function (uid) { recipients[uid] = true; });
      if (fund.custodianUserId) recipients[fund.custodianUserId] = true;
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.reconSkipped++; return; }

      const fresh = _filterFreshRecipients(
        userIds,
        NOTIFICATION_TYPE.PETTY_CASH_RECON_OVERDUE,
        fund.id,
        todayStr
      );
      if (!fresh.length) { stats.reconSkipped++; return; }
      NotificationService.emitPettyCashReconOverdue(fund, fresh, sysCtx);
      stats.reconNotified += fresh.length;
    });
  }

  // -----------------------------------------------------------------
  // Budget Request stale-sweep (Phase 2e)
  //
  // For every request stuck in a Pending* status past
  // `Config.BUDGET_REQUEST.STALE_DAYS`, ping the current approver(s) +
  // requester so the row doesn't rot silently in the chain. Idempotent
  // per (recipient × request × day) via _filterFreshRecipients.
  // -----------------------------------------------------------------

  function _runBudgetRequestStaleSweep(stats) {
    const brqConfig = (Config && Config.BUDGET_REQUEST) || {};
    const staleDays = Number(brqConfig.STALE_DAYS) || 5;
    const today = _today();
    const todayStr = _todayStr();
    const sysCtx = _systemCtx();

    const pending = BudgetRequestRepository.findPending().filter(function (r) { return !r.isDeleted; });

    const projectsById = {};
    ProjectRepository.findAll().forEach(function (p) { projectsById[p.id] = p; });
    const assignmentsByProject = {};
    AssignmentRepository.findAll().forEach(function (a) {
      (assignmentsByProject[a.projectId] = assignmentsByProject[a.projectId] || []).push(a);
    });
    const usersByEmployee = _usersByEmployee();
    const financeUserIds = _usersWithRoleCode(ROLE_CODES.FINANCE);
    const directorUserIds = _usersWithRoleCode(ROLE_CODES.DIRECTOR);

    pending.forEach(function (rec) {
      stats.checked++;
      const anchor = rec.submittedAt || rec.createdAt;
      if (!anchor) { stats.skipped++; return; }
      const anchorDate = _asDate(String(anchor).substring(0, 10));
      if (!anchorDate) { stats.skipped++; return; }
      const daysPending = _daysBetween(anchorDate, today);
      if (isNaN(daysPending) || daysPending < staleDays) { stats.skipped++; return; }

      const recipients = {};
      if (rec.requesterId) recipients[rec.requesterId] = true;
      if (rec.status === BUDGET_REQUEST_STATUS.PENDING_PM) {
        _pmUserIdsForProject(rec.projectId,
          assignmentsByProject[rec.projectId] || [], usersByEmployee)
          .forEach(function (uid) { recipients[uid] = true; });
      } else if (rec.status === BUDGET_REQUEST_STATUS.PENDING_FINANCE) {
        financeUserIds.forEach(function (uid) { recipients[uid] = true; });
      } else if (rec.status === BUDGET_REQUEST_STATUS.PENDING_DIRECTOR) {
        directorUserIds.forEach(function (uid) { recipients[uid] = true; });
      }
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.skipped++; return; }

      const fresh = _filterFreshRecipients(userIds, NOTIFICATION_TYPE.BUDGET_REQUEST_STALE, rec.id, todayStr);
      if (!fresh.length) { stats.skipped++; return; }

      NotificationService.emitBudgetRequestStale(rec, fresh, sysCtx);

      try {
        BudgetRequestRepository.update(rec.id, { lastNudgeAt: DateUtil.nowIso() }, sysCtx);
      } catch (_e) { /* best effort */ }

      stats.notified += fresh.length;
    });
  }

  // -----------------------------------------------------------------
  // Calendar sync sweep (Phase 2i)
  //
  // Delegates entirely to CalendarService — this reminder-hook exists
  // only so the nightly trigger's stats object gets a `calendar` block
  // alongside every other daily sweep. If CalendarService is missing
  // (feature disabled) the call is a no-op.
  // -----------------------------------------------------------------

  function _runCalendarSweep(stats) {
    if (typeof CalendarService === 'undefined' || !CalendarService.runDailySync) return;
    const result = CalendarService.runDailySync(null, _systemCtx()) || {};
    stats.checked += Number(result.checked) || 0;
    stats.synced += Number(result.synced) || 0;
    stats.failed += Number(result.failed) || 0;
    stats.skipped += Number(result.skipped) || 0;
  }

  // -----------------------------------------------------------------
  // Employee contract/probation/intern-ending sweep
  //
  // Sweeps every non-deleted employee whose `employmentStatus` is
  // anything OTHER than 'Permanent' (i.e. Contract / Probation / Intern)
  // AND has an `endDate` set. Computes days-until-endDate and emits a
  // reminder when the offset matches Config.REMINDERS.EMPLOYEE_CONTRACT_OFFSETS_DAYS.
  //
  // Recipients (deduped per row):
  //   - HR/Admin users (ADMIN role — HR sits under Admin in this org)
  //   - the employee themselves, if they have a linked active user account
  //   - the manager of the employee's department, if the manager has an
  //     active user account
  //
  // Freshness: `_filterFreshRecipients` guarantees at most one row per
  // (recipient × employee × day) so Apps Script's occasional double-fire
  // is a no-op.
  //
  // Design choice: we do NOT use `contractReminderState` to gate emits.
  // The per-day dedup via _filterFreshRecipients is enough for correctness
  // and keeps the sweep stateless — a future admin who bumps the offsets
  // in Config gets immediate coverage instead of being locked into
  // whatever state was persisted last month.
  // -----------------------------------------------------------------

  function _runEmployeeContractEndingSweep(stats) {
    const offsets = (Config.REMINDERS && Config.REMINDERS.EMPLOYEE_CONTRACT_OFFSETS_DAYS)
      || [30, 14, 7, 1, 0, -1];
    const today = _today();
    const todayStr = _todayStr();

    const contracts = EmployeeRepository.findAll().filter(function (e) {
      return !e.isDeleted
        && e.employmentStatus
        && e.employmentStatus !== EMPLOYMENT_STATUS.PERMANENT
        && e.endDate;
    });
    if (!contracts.length) return;

    // Pre-index departments + users → employees so we can attach the
    // employee's login and their department manager's login without an
    // extra sheet round-trip per row.
    const departmentsById = {};
    DepartmentRepository.findAll().forEach(function (d) { departmentsById[d.id] = d; });
    const usersByEmployee = _usersByEmployee();
    const hrAdminUserIds = _usersWithRoleCode(ROLE_CODES.ADMIN);

    const sysCtx = _systemCtx();

    contracts.forEach(function (emp) {
      stats.checked++;
      const endDate = _asDate(String(emp.endDate).substring(0, 10));
      if (!endDate) { stats.skipped++; return; }
      const daysUntil = _daysBetween(today, endDate);
      if (isNaN(daysUntil)) { stats.skipped++; return; }
      if (offsets.indexOf(daysUntil) === -1) return;

      // Compose recipient set.
      const recipients = {};
      hrAdminUserIds.forEach(function (uid) { recipients[uid] = true; });
      const empUserId = usersByEmployee[emp.id];
      if (empUserId) recipients[empUserId] = true;

      const dept = emp.departmentId ? departmentsById[emp.departmentId] : null;
      if (dept && dept.managerId) {
        // department.managerId points at an EMPLOYEE id, not a user id.
        // Resolve one hop via usersByEmployee so the manager receives
        // the row on the same channel as everyone else.
        const managerUserId = usersByEmployee[dept.managerId];
        if (managerUserId) recipients[managerUserId] = true;
      }
      const userIds = Object.keys(recipients);
      if (!userIds.length) { stats.skipped++; return; }

      // Kind mapping matches emitEmployeeContractEnding's contract.
      let kind;
      if (daysUntil < 0) kind = 'expired';
      else if (daysUntil === 0) kind = 'today';
      else kind = 'soon';

      // The three notification types share a subject (this employee) but
      // are distinct types, so `_filterFreshRecipients` must check the
      // specific type of the day — otherwise switching from 'soon' to
      // 'today' at the boundary would silently drop the day-of ping.
      const type = kind === 'expired'
        ? NOTIFICATION_TYPE.EMPLOYEE_CONTRACT_EXPIRED
        : (kind === 'today'
          ? NOTIFICATION_TYPE.EMPLOYEE_CONTRACT_ENDING_TODAY
          : NOTIFICATION_TYPE.EMPLOYEE_CONTRACT_ENDING_SOON);

      const fresh = _filterFreshRecipients(userIds, type, emp.id, todayStr);
      if (!fresh.length) { stats.skipped++; return; }

      NotificationService.emitEmployeeContractEnding(emp, dept, fresh, kind, daysUntil, sysCtx);
      stats.notified += fresh.length;
    });
  }

  function _usersWithRoleCode(roleCode) {
    try {
      const role = RoleRepository.findByCode(roleCode);
      if (!role) return [];
      const users = UserRepository.findAll().filter(function (u) {
        return u.roleId === role.id
          && u.status === USER_STATUS.ACTIVE
          && !u.isDeleted;
      });
      return users.map(function (u) { return u.id; });
    } catch (_e) { return []; }
  }

  function _todayStr() {
    const d = _today();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + dd;
  }

  // -----------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------

  /**
   * Given a set of candidate user ids, filter down to those who don't
   * already have a matching notification row for THIS subject today.
   * Handles Apps Script's occasional double-fire on triggers.
   */
  function _filterFreshRecipients(userIds, type, relatedId, todayStr) {
    return userIds.filter(function (uid) {
      // A user might have opted out; the repo cache will still be
      // fresh here. Skip the fetch if there's simply nothing there.
      const existing = NotificationRepository.findByUser(uid);
      if (!existing || !existing.length) return true;
      const already = existing.some(function (n) {
        return n.type === type
          && n.relatedId === relatedId
          && String(n.createdAt || '').substring(0, 10) === todayStr;
      });
      return !already;
    });
  }

  function _pmUserIdsForProject(projectId, projectAssignments, usersByEmployee) {
    const seen = {};
    const out = [];
    (projectAssignments || []).forEach(function (a) {
      if (a.assignmentStatus !== ASSIGNMENT_STATUS.ACTIVE) return;
      const isPm = a.role === ASSIGNMENT_ROLE.PROJECT_MANAGER
                || a.role === ASSIGNMENT_ROLE.OPERATION_MANAGER;
      if (!isPm) return;
      const uid = usersByEmployee[a.employeeId];
      if (!uid || seen[uid]) return;
      seen[uid] = true;
      out.push(uid);
    });
    return out;
  }

  function _usersByEmployee() {
    const map = {};
    UserRepository.findAll().forEach(function (u) {
      if (u.employeeId
        && u.status === USER_STATUS.ACTIVE
        && !u.isDeleted) {
        map[u.employeeId] = u.id;
      }
    });
    return map;
  }

  function _asDate(iso) {
    if (!iso) return null;
    const t = Date.parse(iso);
    if (isNaN(t)) return null;
    return new Date(t);
  }

  function _today() {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function _daysBetween(fromDate, toDate) {
    if (!fromDate || !toDate) return NaN;
    // Anchor both dates to midnight so daylight-saving transitions
    // don't shift the result by a day.
    const a = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
    const b = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function _systemCtx() {
    return {
      userId: 'system',
      userLabel: 'ERP Reminders',
      userEmail: Config.SUPPORT_EMAIL,
      roleCode: 'SYSTEM',
    };
  }

  return {
    runDailyReminders: runDailyReminders,
  };
})();

// Top-level wrapper so the "Run" dropdown in the Apps Script editor
// can trigger the sweep manually. The scheduled trigger points here
// too (via installNotificationTriggers). Wrapped in RequestCache.begin()
// so the sweep — which scans milestones, assignments, users, and
// notification history — reads each sheet from Google Sheets exactly
// once instead of once per lookup.
function runDailyReminders() {
  RequestCache.begin();
  return ReminderService.runDailyReminders();
}
