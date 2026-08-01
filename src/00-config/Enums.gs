/**
 * Enumerations used across the domain model.
 *
 * These strings are stored verbatim in Sheets, so renaming a value requires
 * a data migration. Prefer adding new values over renaming existing ones.
 */

const ROLE_CODES = Object.freeze({
  ADMIN: 'ADMIN',
  DIRECTOR: 'DIRECTOR',
  FINANCE: 'FINANCE',
  PROJECT_MANAGER: 'PM',
  OPERATION_MANAGER: 'OM',
  SITE_SUPERVISOR: 'SUPERVISOR',
  EMPLOYEE: 'EMPLOYEE',
  // Phase 3c-α — Client Portal role. Belongs to an external tenant (a
  // row in the Clients master), not to the org's payroll. CLIENT users
  // are stored in the separate ClientUsers sheet and can only reach the
  // portal.* RPC surface (all other resources are denied).
  CLIENT: 'CLIENT',
});

const USER_STATUS = Object.freeze({
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  LOCKED: 'Locked',
});

const EMPLOYMENT_STATUS = Object.freeze({
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  INTERN: 'Intern',
  PROBATION: 'Probation',
});

const AVAILABILITY_STATUS = Object.freeze({
  AVAILABLE: 'Available',
  BUSY: 'Busy',
  ON_LEAVE: 'OnLeave',
  UNAVAILABLE: 'Unavailable',
});

const PROJECT_TYPE = Object.freeze({
  FIXED_PRICE: 'FixedPrice',
  TIME_AND_MATERIALS: 'TimeAndMaterials',
  RETAINER: 'Retainer',
  INTERNAL: 'Internal',
});

const PROJECT_STATUS = Object.freeze({
  DRAFT: 'Draft',
  ACTIVE: 'Active',
  ON_HOLD: 'OnHold',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
});

const PROJECT_PRIORITY = Object.freeze({
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
});

const MILESTONE_STATUS = Object.freeze({
  PENDING: 'Pending',
  IN_PROGRESS: 'InProgress',
  COMPLETED: 'Completed',
  OVERDUE: 'Overdue',
});

const ASSIGNMENT_ROLE = Object.freeze({
  PROJECT_MANAGER: 'ProjectManager',
  OPERATION_MANAGER: 'OperationManager',
  SITE_SUPERVISOR: 'SiteSupervisor',
  TECH_LEAD: 'TechLead',
  DEVELOPER: 'Developer',
  ENGINEER: 'Engineer',
  QA: 'QA',
  DESIGNER: 'Designer',
  DEVOPS: 'DevOps',
  CONSULTANT: 'Consultant',
  SUPPORT: 'Support',
});

const ASSIGNMENT_STATUS = Object.freeze({
  ACTIVE: 'Active',
  COMPLETED: 'Completed',
  SUSPENDED: 'Suspended',
  CANCELLED: 'Cancelled',
});

const BUDGET_STATUS = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  REVISED: 'Revised',
});

const EXPENSE_STATUS = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  PENDING_PM: 'PendingPM',
  // Phase 3i — auto-substituted for PendingPM when the project has ≥ 2
  // active ProjectManager assignments (co-PM). The step is owned by the
  // Lead Operation Manager to resolve the "who approves?" ambiguity.
  PENDING_OM: 'PendingOM',
  PENDING_FINANCE: 'PendingFinance',
  PENDING_DIRECTOR: 'PendingDirector',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  PAID: 'Paid',
});

const PAYMENT_METHOD = Object.freeze({
  CASH: 'Cash',
  TRANSFER: 'Transfer',
  REIMBURSEMENT: 'Reimbursement',
  CORPORATE_CARD: 'CorporateCard',
});

/**
 * Cash Advance state machine (Phase 2b).
 *
 *   Draft ──submit──▶ PendingPM ──approve──▶ PendingFinance ──approve──▶ PendingDirector ──approve──▶ Approved
 *     │ (PM / Director steps skipped when the amount doesn't cross their thresholds)
 *     │
 *     │  reject at any step ─────▶ Rejected ──▶ Draft (revise + resubmit)
 *     │
 *   Approved ──disburse (Finance)──▶ Disbursed
 *                                      │
 *                                      │ employee submits settlement (receipts + actualAmount)
 *                                      ▼
 *                                PendingSettlement ──finalize (Finance)──▶ Settled
 *
 *   Disbursed + past expectedSettlementDate = "overdue" (derived flag, not a
 *   distinct status). ReminderService pings requester + PM until settled.
 */
const CASH_ADVANCE_STATUS = Object.freeze({
  DRAFT: 'Draft',
  // Phase 3j — Field Ops request. Supervisor is the first approver in
  // the field-ops chain (site visits raised by engineers/juniors). For
  // General cash advances this status is never used.
  PENDING_SUPERVISOR: 'PendingSupervisor',
  PENDING_PM: 'PendingPM',
  // Phase 3i — auto-substituted for PendingPM when the project has ≥ 2
  // active ProjectManager assignments (co-PM).
  PENDING_OM: 'PendingOM',
  PENDING_FINANCE: 'PendingFinance',
  PENDING_DIRECTOR: 'PendingDirector',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  DISBURSED: 'Disbursed',
  // Phase 3k — Field Ops settlement multi-step review.
  //   PendingSettlementSupervisor → Supervisor cek foto/nota kerja
  //   PendingSettlementOM         → OM cek kepatuhan biaya vs RAB
  //   PendingSettlement           → Finance audit final + realisasi MA
  // For a General CA the settlement lands directly in PendingSettlement.
  PENDING_SETTLEMENT_SUPERVISOR: 'PendingSettlementSupervisor',
  PENDING_SETTLEMENT_OM: 'PendingSettlementOM',
  PENDING_SETTLEMENT: 'PendingSettlement',
  SETTLED: 'Settled',
});

/**
 * Phase 3j — Cash Advance sub-type discriminator.
 *
 *   General  — plain request, existing chain (PM → Finance → HoO).
 *   FieldOps — engineer/junior on-site visit request with extended
 *              metadata (ticket ref, site, transport, RAB) and a
 *              dedicated chain (Supervisor → PM → OM → Finance → HoO).
 */
const CASH_ADVANCE_TYPE = Object.freeze({
  GENERAL: 'General',
  FIELD_OPS: 'FieldOps',
});

/** Phase 3j — reason a field-ops visit is being requested. */
const FIELD_OPS_JUSTIFICATION = Object.freeze({
  MAINTENANCE: 'Maintenance',
  INCIDENT: 'IncidentResponse',
  PREVENTIVE: 'PreventiveMaintenance',
  NEW_INSTALL: 'NewInstallation',
  INVESTIGATION: 'Investigation',
  SURVEY: 'SiteSurvey',
  OTHER: 'Other',
});

/** Phase 3j — transport mode for the field visit. */
const FIELD_OPS_VEHICLE_TYPE = Object.freeze({
  MOBIL_RENTCAR: 'MobilRentcar',
  MOBIL_KANTOR: 'MobilKantor',
  MOTOR: 'Motor',
  OJEK: 'Ojek',
  TAKSI: 'Taksi',
  PUBLIC: 'PublicTransport',
  KAPAL: 'Kapal',
  PESAWAT: 'Pesawat',
  OTHER: 'Other',
});

/** Phase 3j — RAB line item category (kolom Kategori di rincian). */
const RAB_CATEGORY = Object.freeze({
  MOBIL: 'Mobil',
  MOTOR: 'Motor',
  TOLL: 'Toll',
  PARKIR: 'Parkir',
  BENSIN: 'Bensin',
  MAKAN: 'Makan',
  MENGINAP: 'Menginap',
  KUNCI: 'Kunci',
  KOMUNIKASI: 'Komunikasi',
  MATERIAL: 'Material',
  LAIN: 'LainLain',
});

/**
 * Project Issue state machine (Phase 2c).
 *
 *   Open ──assign──▶ Open (assignedTo set) ──start──▶ InProgress ──resolve──▶ Resolved ──close──▶ Closed
 *                                                        │             │           │
 *                                                        └─reopen──────┴───────────┴──▶ Open
 *
 * - `Open` is the entry state; assignment is orthogonal (an issue can be Open+unassigned or Open+assigned).
 * - `InProgress` means the assignee is actively working; reporter/PM can revert.
 * - `Resolved` is a proposed fix — reporter or PM verifies and closes.
 * - `Closed` is terminal (can be reopened, restarting at Open).
 * - `escalated` flag (boolean + `escalatedAt` + `escalatedTo`) is orthogonal to status, driven by
 *   `ReminderService` SLA sweep (Critical 1d, High 3d, Med 7d, Low 14d from reportedAt).
 */
const ISSUE_STATUS = Object.freeze({
  OPEN: 'Open',
  IN_PROGRESS: 'InProgress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
});

const ISSUE_PRIORITY = Object.freeze({
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  CRITICAL: 'Critical',
});

const ISSUE_RISK_LEVEL = Object.freeze({
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
});

const ISSUE_CATEGORY = Object.freeze({
  BUG: 'Bug',
  BLOCKER: 'Blocker',
  CHANGE_REQUEST: 'ChangeRequest',
  QUESTION: 'Question',
  RISK: 'Risk',
});

/**
 * Petty Cash lifecycle (Phase 2d).
 *
 *   Fund:  Active ─suspend─▶ Suspended ─resume─▶ Active
 *          Active ─close──▶ Closed (terminal)
 *
 *   Entry (Spend / Replenishment / Adjustment):
 *          Draft ─submit─▶ Submitted ─approve─▶ Approved ─post─▶ Posted (updates ledger)
 *                                    └─reject──▶ Rejected ─┘
 *          - Small spends below `Config.PETTY_CASH.APPROVAL_THRESHOLD` skip Submitted and land Approved.
 *          - Only Posted entries move `PettyCashFunds.currentBalance`.
 *
 *   Reconciliation: Draft ─submit─▶ Submitted ─approve─▶ Approved (terminal).
 */
const PETTY_CASH_FUND_STATUS = Object.freeze({
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  CLOSED: 'Closed',
});

const PETTY_CASH_ENTRY_TYPE = Object.freeze({
  SPEND: 'Spend',
  REPLENISHMENT: 'Replenishment',
  ADJUSTMENT: 'Adjustment',
});

const PETTY_CASH_ENTRY_STATUS = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  POSTED: 'Posted',
});

const PETTY_CASH_RECON_STATUS = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
});

/**
 * Budget Request state machine (Phase 2e).
 *
 *   Draft ─submit─▶ PendingPM ─approve─▶ PendingFinance ─approve─▶ PendingDirector ─approve─▶ Approved ─(auto)─▶ Applied
 *     │  (PM / Director steps skipped when the amount doesn't cross their thresholds)
 *     │
 *     └─ reject at any step ────▶ Rejected ──(revise)──▶ Draft
 *
 *   `Applied` is the terminal state that actually mutates the target
 *   `BudgetDetails` line(s) and rolls up `Budgets.totalPlanned`. We keep
 *   Approved distinct from Applied only so we can log the two separately
 *   in the audit trail — the transition happens in the same transaction.
 */
const BUDGET_REQUEST_STATUS = Object.freeze({
  DRAFT: 'Draft',
  PENDING_PM: 'PendingPM',
  // Phase 3i — auto-substituted for PendingPM on co-PM projects.
  PENDING_OM: 'PendingOM',
  PENDING_FINANCE: 'PendingFinance',
  PENDING_DIRECTOR: 'PendingDirector',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  APPLIED: 'Applied',
});

/**
 * `Increase`  → add `amount` to source BudgetDetail's plannedAmount.
 * `Decrease`  → subtract from source (must stay ≥ realized + outstanding).
 * `Transfer`  → move `amount` from source line to target line WITHIN the
 *               same Approved Budget; net effect on totalPlanned is zero.
 */
const BUDGET_REQUEST_TYPE = Object.freeze({
  INCREASE: 'Increase',
  DECREASE: 'Decrease',
  TRANSFER: 'Transfer',
});

const NOTIFICATION_CATEGORY = Object.freeze({
  ASSIGNMENT: 'Assignment',
  APPROVAL: 'Approval',
  MILESTONE: 'Milestone',
  BUDGET: 'Budget',
  CASH_ADVANCE: 'CashAdvance',
  ISSUE: 'Issue',
  PETTY_CASH: 'PettyCash',
  TIMESHEET: 'Timesheet',
  PROJECT: 'Project',
  EMPLOYEE: 'Employee',
  SYSTEM: 'System',
});

/**
 * Fine-grained notification subtype. Drives the icon + accent colour
 * in the Bell dropdown and, in Phase 1f-β2, the email template.
 * Category tells you WHICH area of the app; type tells you WHAT happened.
 */
const NOTIFICATION_TYPE = Object.freeze({
  // Approvals — expenses
  EXPENSE_SUBMITTED: 'ExpenseSubmitted',
  EXPENSE_STEP_PENDING: 'ExpenseStepPending',
  EXPENSE_APPROVED: 'ExpenseApproved',
  EXPENSE_REJECTED: 'ExpenseRejected',
  EXPENSE_PAID: 'ExpensePaid',
  // Approvals — budgets
  BUDGET_SUBMITTED: 'BudgetSubmitted',
  BUDGET_STEP_PENDING: 'BudgetStepPending',
  BUDGET_APPROVED: 'BudgetApproved',
  BUDGET_REJECTED: 'BudgetRejected',
  // Approvals + lifecycle — cash advances (Phase 2b)
  CASH_ADVANCE_SUBMITTED: 'CashAdvanceSubmitted',
  CASH_ADVANCE_STEP_PENDING: 'CashAdvanceStepPending',
  CASH_ADVANCE_APPROVED: 'CashAdvanceApproved',
  CASH_ADVANCE_REJECTED: 'CashAdvanceRejected',
  CASH_ADVANCE_DISBURSED: 'CashAdvanceDisbursed',
  CASH_ADVANCE_SETTLEMENT_SUBMITTED: 'CashAdvanceSettlementSubmitted',
  CASH_ADVANCE_SETTLED: 'CashAdvanceSettled',
  // Phase 3k — settlement review + SLA reminders (Field Ops).
  CASH_ADVANCE_SETTLEMENT_APPROVED: 'CashAdvanceSettlementApproved',
  CASH_ADVANCE_SETTLEMENT_REJECTED: 'CashAdvanceSettlementRejected',
  CASH_ADVANCE_SETTLEMENT_REMINDER: 'CashAdvanceSettlementReminder',
  CASH_ADVANCE_OVERDUE: 'CashAdvanceOverdue',
  // Issue lifecycle — Phase 2c (core lifecycle events only per scope)
  ISSUE_REPORTED: 'IssueReported',
  ISSUE_ASSIGNED: 'IssueAssigned',
  ISSUE_RESOLVED: 'IssueResolved',
  ISSUE_CLOSED: 'IssueClosed',
  ISSUE_ESCALATED: 'IssueEscalated', // SLA breach or manual escalate
  // Petty Cash — Phase 2d
  PETTY_CASH_ENTRY_SUBMITTED: 'PettyCashEntrySubmitted',
  PETTY_CASH_ENTRY_APPROVED: 'PettyCashEntryApproved',
  PETTY_CASH_ENTRY_REJECTED: 'PettyCashEntryRejected',
  PETTY_CASH_ENTRY_POSTED: 'PettyCashEntryPosted',
  PETTY_CASH_REPLENISH_NEEDED: 'PettyCashReplenishNeeded', // fund balance < threshold
  PETTY_CASH_RECON_SUBMITTED: 'PettyCashReconSubmitted',
  PETTY_CASH_RECON_APPROVED: 'PettyCashReconApproved',
  PETTY_CASH_RECON_OVERDUE: 'PettyCashReconOverdue',
  // Budget Request — Phase 2e
  BUDGET_REQUEST_SUBMITTED: 'BudgetRequestSubmitted',
  BUDGET_REQUEST_STEP_PENDING: 'BudgetRequestStepPending',
  BUDGET_REQUEST_APPROVED: 'BudgetRequestApproved',
  BUDGET_REQUEST_REJECTED: 'BudgetRequestRejected',
  BUDGET_REQUEST_APPLIED: 'BudgetRequestApplied',
  BUDGET_REQUEST_STALE: 'BudgetRequestStale',      // pending > STALE_DAYS
  // Reminders — Phase 1f-β2
  MILESTONE_UPCOMING: 'MilestoneUpcoming',   // H-3 / H-1 / day-of
  MILESTONE_OVERDUE: 'MilestoneOverdue',      // any day past due
  ASSIGNMENT_ENDING_SOON: 'AssignmentEndingSoon', // 7d before endDate
  ASSIGNMENT_ENDING_TODAY: 'AssignmentEndingToday', // endDate = today
  // Timesheet — Phase 3a
  TIMESHEET_SUBMITTED: 'TimesheetSubmitted',       // → approver(s)
  TIMESHEET_STEP_PENDING: 'TimesheetStepPending',   // → assigned approver on step advance (unused today, kept for parity)
  TIMESHEET_APPROVED: 'TimesheetApproved',          // → employee
  TIMESHEET_REJECTED: 'TimesheetRejected',          // → employee (with reason)
  TIMESHEET_WEEKLY_REMINDER: 'TimesheetWeeklyReminder', // → employee, Fri EOD
  TIMESHEET_LOCKED: 'TimesheetLocked',              // → employee (period locked, no more edits)
  // Project — Phase 3i (PM handover). Emitted to both parties (outgoing
  // and incoming PM) plus OM + Head of Operations so the org has full
  // visibility of who owns which project at any point in time.
  PROJECT_HANDOVER: 'ProjectHandover',
  // Employee — contract reminder. Fires at the offsets configured in
  // Config.REMINDERS.EMPLOYEE_CONTRACT_OFFSETS_DAYS (default 30/14/7/1/0/-1
  // days from endDate). Recipients: HR/Admin users, the employee's user
  // account (if they have a login), and the department manager if set.
  // Idempotent per (recipient × employee × day) via _filterFreshRecipients.
  EMPLOYEE_CONTRACT_ENDING_SOON: 'EmployeeContractEndingSoon', // 30 / 14 / 7 / 1 days out
  EMPLOYEE_CONTRACT_ENDING_TODAY: 'EmployeeContractEndingToday', // endDate = today
  EMPLOYEE_CONTRACT_EXPIRED: 'EmployeeContractExpired',        // endDate has passed
});

/** Delivery status for the email side-channel (β2). */
const NOTIFICATION_EMAIL_STATUS = Object.freeze({
  DISABLED: '',        // user opted out or emails not enabled for this category
  PENDING: 'pending',  // queued; waiting for the hourly worker
  SENT: 'sent',
  FAILED: 'failed',    // final failure after retries exhausted
});

/**
 * Phase 3g — Notification channel enumerations.
 *
 * Each row in `Notifications` carries a delivery status column per
 * channel (`emailStatus`, `telegramStatus`, `chatStatus`). The status
 * enum is shared across channels — the semantics are identical:
 *
 *   ''         → user opted out OR the channel isn't bound → skip
 *   'pending'  → queued for the per-channel worker
 *   'sent'     → delivered successfully at least once
 *   'failed'   → delivery exhausted its retry budget
 */
const NOTIFICATION_CHANNEL = Object.freeze({
  EMAIL: 'email',
  TELEGRAM: 'telegram',
  CHAT: 'chat', // Google Chat (Incoming Webhook)
});

/** Same enum shape as NOTIFICATION_EMAIL_STATUS but channel-agnostic. */
const NOTIFICATION_CHANNEL_STATUS = Object.freeze({
  DISABLED: '',
  PENDING: 'pending',
  SENT: 'sent',
  FAILED: 'failed',
});

/**
 * Per-user channel binding lifecycle.
 *
 *   PENDING   → user requested a link code (Telegram) or is about to
 *               paste a webhook URL (Chat). No verified identifier
 *               stored yet — the row exists only to hold the code +
 *               expiry so the worker or the click-to-verify flow can
 *               reconcile the identifier later.
 *   ACTIVE    → identifier verified. Ready to receive notifications.
 *   DISABLED  → user unlinked or the identifier was disabled by admin.
 *               Row is retained for audit but no delivery is attempted.
 */
const NOTIFICATION_CHANNEL_LINK_STATUS = Object.freeze({
  PENDING: 'Pending',
  ACTIVE: 'Active',
  DISABLED: 'Disabled',
});

const AUDIT_ACTION = Object.freeze({
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  LOGIN: 'LOGIN',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT',
  APPROVE: 'APPROVE',
  REJECT: 'REJECT',
  DISBURSE: 'DISBURSE',
  SETTLE: 'SETTLE',
  ASSIGN: 'ASSIGN',
  RESOLVE: 'RESOLVE',
  CLOSE: 'CLOSE',
  REOPEN: 'REOPEN',
  ESCALATE: 'ESCALATE',
  POST: 'POST',
  REPLENISH: 'REPLENISH',
  RECONCILE: 'RECONCILE',
  SUSPEND: 'SUSPEND',
  RESUME: 'RESUME',
  APPLY: 'APPLY',
  REVISE: 'REVISE',
  EXPORT: 'EXPORT',
  PASSWORD_CHANGE: 'PASSWORD_CHANGE',
  PASSWORD_RESET: 'PASSWORD_RESET',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  // Phase 3g — Notification multi-channel. LINK/UNLINK trace channel
  // binding lifecycle (Telegram /link, Chat webhook paste, admin
  // unlink). SEND is emitted per outbound channel delivery — one
  // audit row per (notification × channel).
  LINK: 'LINK',
  UNLINK: 'UNLINK',
  SEND: 'SEND',
  // Phase 3i — PM handover. Atomically transfers project management
  // (complete outgoing assignment, create incoming, update managerId)
  // as a single audit event so both sides of the transition can be
  // traced from a single row.
  HANDOVER: 'HANDOVER',
  // Phase 3k — Field Ops settlement review actions.
  //   APPROVE_SETTLEMENT / REJECT_SETTLEMENT — supervisor+OM decisions
  //     on the evidence packet before Finance closes the CA.
  //   RECORD_REFUND — Finance logs bukti transfer balik for excess.
  //   REMIND — worker sends an SLA reminder (T-3/T0/T+1/T+3/T+7).
  APPROVE_SETTLEMENT: 'APPROVE_SETTLEMENT',
  REJECT_SETTLEMENT: 'REJECT_SETTLEMENT',
  RECORD_REFUND: 'RECORD_REFUND',
  REMIND: 'REMIND',
});

const AUDIT_MODULE = Object.freeze({
  AUTH: 'auth',
  USER: 'user',
  EMPLOYEE: 'employee',
  DEPARTMENT: 'department',
  POSITION: 'position',
  CLIENT: 'client',
  PROJECT: 'project',
  MILESTONE: 'milestone',
  ASSIGNMENT: 'assignment',
  BUDGET: 'budget',
  EXPENSE: 'expense',
  CASH_ADVANCE: 'cashAdvance',
  ISSUE: 'issue',
  PETTY_CASH: 'pettyCash',
  BUDGET_REQUEST: 'budgetRequest',
  REPORT: 'report',
  SAVED_FILTER: 'savedFilter',
  IMPORT: 'import',
  CALENDAR: 'calendar',
  TIMESHEET: 'timesheet',
  // Phase 3c-α — Client Portal MVP. `clientAuth` scopes CLIENT-side
  // login/logout/password events; `portal` scopes read events on
  // portal.* RPC handlers.
  CLIENT_AUTH: 'clientAuth',
  PORTAL: 'portal',
  // Phase 3g — Notification multi-channel. Scopes LINK/UNLINK/SEND
  // audit events for Telegram + Google Chat delivery.
  NOTIFICATION_CHANNEL: 'notificationChannel',
  SETTING: 'setting',
});

/**
 * Advanced Filter builder (Phase 2g).
 *
 * The saved-filter JSON persisted in `SavedFilters.filter` has shape:
 *
 *   {
 *     combinator: 'AND' | 'OR',
 *     conditions: [
 *       { field: 'status',    operator: 'in',    value: ['Draft', 'Submitted'] },
 *       { field: 'amount',    operator: 'gte',   value: 1000000 },
 *       { field: 'createdAt', operator: 'dateWithin', value: 'LAST_30D' }
 *     ]
 *   }
 *
 * `FilterEngine.apply(rows, filter, fields, ctx)` walks that structure and
 * returns the subset that matches. Fields the caller is not authorised to
 * see never reach the engine because it runs AFTER the service's own
 * visibility scope (assignments / PM'd projects / requesterId).
 *
 * Adding a new operator requires:
 *   1. Add the string here.
 *   2. Add the eval branch in `FilterEngine._testCondition`.
 *   3. Register it against the compatible field types in
 *      `FILTER_TYPE_OPERATORS`.
 *   4. (Optional) Expose it as a picker option in the client UI.
 */
const FILTER_COMBINATOR = Object.freeze({
  AND: 'AND',
  OR: 'OR',
});

const FILTER_OPERATOR = Object.freeze({
  EQ: 'eq',
  NEQ: 'neq',
  IN: 'in',
  NOT_IN: 'notIn',
  CONTAINS: 'contains',
  NOT_CONTAINS: 'notContains',
  STARTS_WITH: 'startsWith',
  ENDS_WITH: 'endsWith',
  GT: 'gt',
  GTE: 'gte',
  LT: 'lt',
  LTE: 'lte',
  BETWEEN: 'between',
  IS_EMPTY: 'isEmpty',
  IS_NOT_EMPTY: 'isNotEmpty',
  DATE_WITHIN: 'dateWithin',
});

/**
 * Relative date windows resolved server-side (never client-side) so a
 * "Last 30 days" filter always evaluates against the ERP's timezone.
 */
const FILTER_DATE_WINDOW = Object.freeze({
  TODAY: 'TODAY',
  YESTERDAY: 'YESTERDAY',
  LAST_7D: 'LAST_7D',
  LAST_30D: 'LAST_30D',
  LAST_90D: 'LAST_90D',
  THIS_MONTH: 'THIS_MONTH',
  LAST_MONTH: 'LAST_MONTH',
  THIS_QUARTER: 'THIS_QUARTER',
  THIS_YEAR: 'THIS_YEAR',
  LAST_YEAR: 'LAST_YEAR',
});

const FILTER_SHARE_SCOPE = Object.freeze({
  PRIVATE: 'private',
  ORG: 'org',
});

/**
 * Bulk import (Phase 2h).
 *
 * `ImportJobs.status` walks:
 *
 *   Pending → Running → Completed | CompletedWithErrors | Failed
 *
 * `DryRun` is a terminal marker written when the caller invoked
 * `import.dryRun` — no rows were persisted, but the parse/validate
 * pass is kept on record so the UI history table shows dry-run
 * previews alongside real runs.
 */
const IMPORT_STATUS = Object.freeze({
  PENDING: 'Pending',
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  COMPLETED_WITH_ERRORS: 'CompletedWithErrors',
  FAILED: 'Failed',
  DRY_RUN: 'DryRun',
});

/** Per-row outcome within a run. Used for the on-screen preview + errors CSV. */
const IMPORT_ROW_STATUS = Object.freeze({
  OK: 'Ok',
  ERROR: 'Error',
  SKIPPED: 'Skipped',
});

/**
 * Google Calendar sync (Phase 2i).
 *
 * `CalendarSyncMap.status` walks:
 *
 *   Pending → Synced | Failed | Skipped
 *
 * `Synced` means the last push succeeded and `lastSyncedAt` is set.
 * `Failed` retains the last `errorMessage` for operator visibility;
 * the nightly sweep retries it and clears `errorMessage` on success.
 * `Skipped` is written when the per-project `syncCalendar` opt-out
 * was toggled off after the row already existed — the event is
 * removed from Google Calendar but the map row is kept for audit.
 */
const CALENDAR_SYNC_STATUS = Object.freeze({
  PENDING: 'Pending',
  SYNCED: 'Synced',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
});

/** Which ERP entity the map row targets. Used as the discriminator on lookups. */
const CALENDAR_RESOURCE_TYPE = Object.freeze({
  PROJECT: 'project',
  MILESTONE: 'milestone',
});

/**
 * Weekly timesheet state machine (Phase 3a).
 *
 * A timesheet header (one row per employee × week) travels through:
 *   Draft ─────────► Submitted ──► Approved ──► Locked
 *      ▲                │
 *      └───────────  Rejected  (with reason; goes back to Draft-editable)
 *
 * `Locked` is a batch operation performed by OM / Admin to freeze a
 * closed period (typically month-end). No further edits, no unlock
 * without an explicit administrative action.
 */
const TIMESHEET_STATUS = Object.freeze({
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  LOCKED: 'Locked',
});

/**
 * User-visible UI theme (Phase 2j).
 *
 * `light` and `dark` are explicit choices. `auto` defers to the OS
 * (client-side `matchMedia('(prefers-color-scheme: dark)')`). Blank
 * / missing values default to `auto` — the server sends whatever the
 * user last saved and the client resolves `auto` on every render.
 */
const USER_THEME = Object.freeze({
  LIGHT: 'light',
  DARK: 'dark',
  AUTO: 'auto',
});

/**
 * Report catalogue (Phase 2f).
 *
 * Each type maps 1:1 to a builder in `ReportService` and a param schema in
 * `ReportValidator`. Values are the wire format used on the RPC surface and
 * persisted verbatim in `AuditLogs.entityId` for export events.
 */
const REPORT_TYPE = Object.freeze({
  BUDGET_VS_ACTUAL: 'BudgetVsActual',
  EXPENSE_REGISTER: 'ExpenseRegister',
  CASH_ADVANCE_REGISTER: 'CashAdvanceRegister',
  PETTY_CASH_STATEMENT: 'PettyCashStatement',
  PROJECT_PORTFOLIO: 'ProjectPortfolio',
  BUDGET_REQUEST_REGISTER: 'BudgetRequestRegister',
});

/**
 * Export formats. Both go through `ReportRenderer` — PDF via
 * `?format=pdf` on the temp Sheet export URL (A4 portrait, fit-to-width);
 * XLSX via `?format=xlsx` on the same URL. CSV kept for cheap browser
 * downloads without hitting the export URL at all.
 */
const REPORT_FORMAT = Object.freeze({
  PDF: 'pdf',
  XLSX: 'xlsx',
  CSV: 'csv',
});

/** Aggregation for validator whitelist checks. */
const ENUMS = Object.freeze({
  ROLE_CODES,
  USER_STATUS,
  EMPLOYMENT_STATUS,
  AVAILABILITY_STATUS,
  PROJECT_TYPE,
  PROJECT_STATUS,
  PROJECT_PRIORITY,
  MILESTONE_STATUS,
  ASSIGNMENT_ROLE,
  ASSIGNMENT_STATUS,
  BUDGET_STATUS,
  EXPENSE_STATUS,
  PAYMENT_METHOD,
  CASH_ADVANCE_STATUS,
  CASH_ADVANCE_TYPE,
  FIELD_OPS_JUSTIFICATION,
  FIELD_OPS_VEHICLE_TYPE,
  RAB_CATEGORY,
  ISSUE_STATUS,
  ISSUE_PRIORITY,
  ISSUE_RISK_LEVEL,
  ISSUE_CATEGORY,
  PETTY_CASH_FUND_STATUS,
  PETTY_CASH_ENTRY_TYPE,
  PETTY_CASH_ENTRY_STATUS,
  PETTY_CASH_RECON_STATUS,
  BUDGET_REQUEST_STATUS,
  BUDGET_REQUEST_TYPE,
  REPORT_TYPE,
  REPORT_FORMAT,
  FILTER_COMBINATOR,
  FILTER_OPERATOR,
  FILTER_DATE_WINDOW,
  FILTER_SHARE_SCOPE,
  IMPORT_STATUS,
  IMPORT_ROW_STATUS,
  CALENDAR_SYNC_STATUS,
  CALENDAR_RESOURCE_TYPE,
  USER_THEME,
  TIMESHEET_STATUS,
  NOTIFICATION_CATEGORY,
  NOTIFICATION_TYPE,
  NOTIFICATION_EMAIL_STATUS,
  NOTIFICATION_CHANNEL,
  NOTIFICATION_CHANNEL_STATUS,
  NOTIFICATION_CHANNEL_LINK_STATUS,
  AUDIT_ACTION,
  AUDIT_MODULE,
});

/**
 * @param {Object} enumObj An ENUMS entry, e.g. USER_STATUS.
 * @returns {string[]} Array of allowed string values.
 */
function enumValues(enumObj) {
  return Object.keys(enumObj).map(function (k) {
    return enumObj[k];
  });
}
