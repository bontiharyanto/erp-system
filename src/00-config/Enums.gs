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

const ISSUE_STATUS = Object.freeze({
  OPEN: 'Open',
  IN_PROGRESS: 'InProgress',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
});

const NOTIFICATION_CATEGORY = Object.freeze({
  ASSIGNMENT: 'Assignment',
  APPROVAL: 'Approval',
  MILESTONE: 'Milestone',
  BUDGET: 'Budget',
  ISSUE: 'Issue',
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
  // Reminders — Phase 1f-β2
  MILESTONE_UPCOMING: 'MilestoneUpcoming',   // H-3 / H-1 / day-of
  MILESTONE_OVERDUE: 'MilestoneOverdue',      // any day past due
  ASSIGNMENT_ENDING_SOON: 'AssignmentEndingSoon', // 7d before endDate
  ASSIGNMENT_ENDING_TODAY: 'AssignmentEndingToday', // endDate = today
});

/** Delivery status for the email side-channel (β2). */
const NOTIFICATION_EMAIL_STATUS = Object.freeze({
  DISABLED: '',        // user opted out or emails not enabled for this category
  PENDING: 'pending',  // queued; waiting for the hourly worker
  SENT: 'sent',
  FAILED: 'failed',    // final failure after retries exhausted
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
  PASSWORD_CHANGE: 'PASSWORD_CHANGE',
  PASSWORD_RESET: 'PASSWORD_RESET',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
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
  ISSUE: 'issue',
  SETTING: 'setting',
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
  ISSUE_STATUS,
  NOTIFICATION_CATEGORY,
  NOTIFICATION_TYPE,
  NOTIFICATION_EMAIL_STATUS,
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
