/**
 * Application-wide constant strings.
 *
 * Keeps magic strings in one place so refactors touch a single file.
 */

/** Sheet name → logical table mapping. Must match sheets created by OnInstall. */
const SHEETS = Object.freeze({
  USERS: 'Users',
  CLIENT_USERS: 'ClientUsers',
  ROLES: 'Roles',
  PERMISSIONS: 'Permissions',
  EMPLOYEES: 'Employees',
  DEPARTMENTS: 'Departments',
  POSITIONS: 'Positions',
  CLIENTS: 'Clients',
  PROJECTS: 'Projects',
  MILESTONES: 'ProjectMilestones',
  ASSIGNMENTS: 'ProjectAssignments',
  ISSUES: 'ProjectIssues',
  ISSUE_ATTACHMENTS: 'IssueAttachments',
  BUDGET_CATEGORIES: 'BudgetCategories',
  BUDGETS: 'Budgets',
  BUDGET_DETAILS: 'BudgetDetails',
  EXPENSES: 'Expenses',
  EXPENSE_ATTACHMENTS: 'ExpenseAttachments',
  CASH_ADVANCES: 'CashAdvances',
  CASH_ADVANCE_ATTACHMENTS: 'CashAdvanceAttachments',
  // Phase 3j — Field Ops Cash Advance line items (RAB — Rincian Anggaran).
  // Child rows of a CashAdvance where type = 'FieldOps'.
  CASH_ADVANCE_LINE_ITEMS: 'CashAdvanceLineItems',
  PETTY_CASH_FUNDS: 'PettyCashFunds',
  PETTY_CASH_ENTRIES: 'PettyCashEntries',
  PETTY_CASH_ATTACHMENTS: 'PettyCashAttachments',
  PETTY_CASH_RECONS: 'PettyCashReconciliations',
  BUDGET_REQUESTS: 'BudgetRequests',
  SAVED_FILTERS: 'SavedFilters',
  IMPORT_JOBS: 'ImportJobs',
  CALENDAR_SYNC_MAP: 'CalendarSyncMap',
  TIMESHEETS: 'Timesheets',
  TIMESHEET_ENTRIES: 'TimesheetEntries',
  NOTIFICATIONS: 'Notifications',
  USER_PREFERENCES: 'UserPreferences',
  // Phase 3g — Notification multi-channel (Telegram + Google Chat).
  // Stores per-user bindings between a user and an external channel
  // identifier (Telegram chatId, Chat personal-space webhook URL).
  USER_NOTIFICATION_CHANNELS: 'UserNotificationChannels',
  AUDIT_LOGS: 'AuditLogs',
  SETTINGS: 'Settings',
});

/** ID prefixes per entity. */
const ID_PREFIX = Object.freeze({
  USER: 'USR',
  CLIENT_USER: 'CLU',
  ROLE: 'ROLE',
  PERM: 'PERM',
  EMPLOYEE: 'EMP',
  DEPARTMENT: 'DEP',
  POSITION: 'POS',
  CLIENT: 'CLI',
  PROJECT: 'PRJ',
  MILESTONE: 'MIL',
  ASSIGNMENT: 'ASN',
  ISSUE: 'ISS',
  ISSUE_ATTACHMENT: 'ISA',
  BUDGET_CATEGORY: 'BCT',
  BUDGET: 'BDG',
  BUDGET_DETAIL: 'BDL',
  EXPENSE: 'EXP',
  EXPENSE_ATTACHMENT: 'EXA',
  CASH_ADVANCE: 'CA',
  CASH_ADVANCE_ATTACHMENT: 'CAA',
  CASH_ADVANCE_LINE_ITEM: 'CAL', // Phase 3j
  PETTY_CASH_FUND: 'PCF',
  PETTY_CASH_ENTRY: 'PCE',
  PETTY_CASH_ATTACHMENT: 'PCA',
  PETTY_CASH_RECON: 'PCR',
  BUDGET_REQUEST: 'BRQ',
  SAVED_FILTER: 'FLT',
  IMPORT_JOB: 'IMP',
  CALENDAR_SYNC: 'CSM',
  TIMESHEET: 'TS',
  TIMESHEET_ENTRY: 'TSE',
  NOTIFICATION: 'NTF',
  USER_PREFERENCE: 'PRF',
  NOTIFICATION_CHANNEL: 'NCH',
  AUDIT_LOG: 'LOG',
  SETTING: 'SET',
});

/** Standardized column names present on every table. */
const AUDIT_COLUMNS = Object.freeze([
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
  'isDeleted',
]);

/** Response error codes returned to the client. */
const ERROR_CODES = Object.freeze({
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  LOCK_TIMEOUT: 'LOCK_TIMEOUT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
});

/** Regex library used by ValidatorUtil. */
const REGEX = Object.freeze({
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PHONE: /^\+?[\d\s\-()]{7,20}$/,
  ULID_LIKE: /^[A-Z]{3,5}_[A-Z0-9]{12,20}$/,
  PROJECT_NUMBER: /^PRJ-\d{4}-\d{4,}$/,
  EMPLOYEE_NUMBER: /^EMP-\d{4}-\d{4,}$/,
  CLIENT_CODE: /^CLI-\d{4,}$/,
  EXPENSE_NUMBER: /^EXP-\d{4}-\d{4,}$/,
  CASH_ADVANCE_NUMBER: /^CA-\d{4}-\d{4,}$/,
  ISSUE_NUMBER: /^ISS-\d{4}-\d{4,}$/,
  PETTY_CASH_FUND_NUMBER: /^PCF-\d{4}-\d{3,}$/,
  PETTY_CASH_ENTRY_NUMBER: /^PCE-\d{4}-\d{4,}$/,
  PETTY_CASH_RECON_NUMBER: /^PCR-\d{4}-\d{2,}$/,
  BUDGET_REQUEST_NUMBER: /^BRQ-\d{4}-\d{4,}$/,
  TIMESHEET_NUMBER: /^TS-\d{4}-W\d{2}-\d{3,}$/,
});

/** Public actions that skip session authentication. */
const PUBLIC_ACTIONS = Object.freeze([
  'auth.login',
  'auth.forgot',
  'auth.reset',
  'system.health',
  // Phase 3c-α — Client Portal MVP. Portal auth routes must be reachable
  // without a session because the visitor doesn't have one yet.
  'portal.auth.login',
  'portal.auth.forgot',
  'portal.auth.reset',
]);

/** Reasonable defaults for LockService. */
const LOCK = Object.freeze({
  WAIT_MS: 20000,
  MAX_RETRIES: 3,
  BACKOFF_MS: [200, 500, 1200],
});
