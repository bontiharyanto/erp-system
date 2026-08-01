/**
 * Global configuration for the ERP system.
 *
 * Values that MUST be customized before deployment are marked with @todo.
 * Sensitive values (PASSWORD_PEPPER) MUST be set via
 *   PropertiesService.getScriptProperties().setProperty('PASSWORD_PEPPER', '...')
 * and NEVER committed to source control.
 */
const Config = Object.freeze({
  /** Human-readable company name, used in emails and UI. */
  COMPANY_NAME: 'LA ITPS',

  /** Support/admin email shown to users. */
  SUPPORT_EMAIL: 'bontih.haryanto@gmail.com',

  /**
   * Spreadsheet acting as the primary database.
   * @todo Replace after running OnInstall.setupSpreadsheet() for the first time.
   *       The install script prints the ID; paste it here and redeploy.
   */
  SPREADSHEET_ID: '1IGKDzh_3tuw2Erwk-61SwJI7sERKTQRKOZqZ-B3WpoI',

  /**
   * Drive folder where per-project subfolders (contracts, receipts, photos) live.
   * @todo Replace after running OnInstall.setupDriveRoot() for the first time.
   */
  DRIVE_ROOT_FOLDER_ID: '1PMygBRanFnnGBwfo7YWHpawyLIh6Q0An',

  /** Default locale + timezone. */
  DEFAULT_LOCALE: 'id-ID',
  DEFAULT_TIMEZONE: 'Asia/Jakarta',
  DEFAULT_CURRENCY: 'IDR',

  /** Session lifetime (sliding). */
  SESSION_IDLE_MINUTES: 480, // 8 hours
  SESSION_REMEMBER_DAYS: 30,

  /** Login lockout policy. */
  LOGIN_MAX_ATTEMPTS: 5,
  LOGIN_ATTEMPT_WINDOW_MINUTES: 15,

  /**
   * Approval thresholds for expense routing (in IDR). Finance is always in
   * the chain; PM and Director are added based on amount.
   *
   *  amount < EXPENSE_PM_THRESHOLD                 → Finance only
   *  EXPENSE_PM_THRESHOLD ≤ amount < EXPENSE_DIRECTOR_THRESHOLD
   *                                                → PM → Finance
   *  amount ≥ EXPENSE_DIRECTOR_THRESHOLD           → PM → Finance → Director
   *
   * Budget chain: single-step Finance; when totalPlanned exceeds
   * BUDGET_DIRECTOR_THRESHOLD it becomes Finance → Director.
   *
   * Cash advance chain (Phase 2b) mirrors the Expense shape but with
   * intentionally lower thresholds — advances are money moving OUT of the
   * company before a receipt is on hand, so we err toward more approvers.
   *
   * Chosen profile: CONSERVATIVE.
   */
  APPROVAL: {
    EXPENSE_PM_THRESHOLD: 5000000,       // IDR 5,000,000
    EXPENSE_DIRECTOR_THRESHOLD: 50000000, // IDR 50,000,000
    BUDGET_DIRECTOR_THRESHOLD: 50000000, // IDR 50,000,000
    CASH_ADVANCE_PM_THRESHOLD: 2000000,       // IDR 2,000,000
    CASH_ADVANCE_DIRECTOR_THRESHOLD: 20000000, // IDR 20,000,000
    PETTY_CASH_APPROVAL_THRESHOLD: 200000,     // IDR 200,000 — spends below auto-approve
    // Phase 2e — Budget Request routing.
    //   amount < BUDGET_REQUEST_PM_THRESHOLD       → Finance only
    //   ≤ amount < BUDGET_REQUEST_DIRECTOR_THRESH  → PM → Finance
    //   ≥ BUDGET_REQUEST_DIRECTOR_THRESHOLD        → PM → Finance → Director
    //
    // Thresholds match the Expense ladder because a budget-line increase
    // effectively pre-approves that much future spend.
    BUDGET_REQUEST_PM_THRESHOLD: 5000000,      // IDR 5,000,000
    BUDGET_REQUEST_DIRECTOR_THRESHOLD: 50000000, // IDR 50,000,000
    // Phase 3j — Field Ops cash advance (Supervisor always at rung 0).
    //   Supervisor (always)
    //     → PM     (≥ FIELD_OPS_PM_THRESHOLD)
    //     → OM     (≥ FIELD_OPS_OM_THRESHOLD)
    //     → Finance (always — money is leaving the company)
    //     → Head of Ops (≥ FIELD_OPS_DIRECTOR_THRESHOLD)
    //
    // Thresholds mirror the Standard cash-advance ladder but shift PM
    // upward so smaller field visits (under IDR 5M — the everyday
    // engineer bensin+toll+parkir kind of visit) go straight from the
    // Supervisor to Finance without waiting on a Manager On-site.
    FIELD_OPS_PM_THRESHOLD: 5000000,       // IDR 5,000,000
    FIELD_OPS_OM_THRESHOLD: 20000000,       // IDR 20,000,000
    FIELD_OPS_DIRECTOR_THRESHOLD: 50000000, // IDR 50,000,000
    // Phase 3k — Field Ops settlement SLA.
    //   settlementDueDate = disbursedAt + FIELD_OPS_SETTLEMENT_SLA_DAYS
    //   Value is calendar days (not business days) per policy choice.
    //   Reminders fire at the offsets in FIELD_OPS_SETTLEMENT_REMINDERS
    //   — negatives = warnings before due, positives = overdue nags.
    FIELD_OPS_SETTLEMENT_SLA_DAYS: 10,
    FIELD_OPS_SETTLEMENT_REMINDERS: [-3, 0, 1, 3, 7],
  },

  /** Password hashing parameters. */
  PASSWORD: {
    SALT_BYTES: 16,
    HASH_ITERATIONS: 10000,
    MIN_LENGTH: 8,
    REQUIRE_UPPERCASE: true,
    REQUIRE_DIGIT: true,
    REQUIRE_SYMBOL: true,
  },

  /**
   * Staffing policy — which assignment roles are allowed to be on more
   * than one active project at the same time. Everyone else triggers a
   * soft warning (SINGLE_PROJECT_VIOLATION) when they're double-booked,
   * so the user can either back out or knowingly override.
   *
   * Kept in sync with ASSIGNMENT_ROLE (Enums.gs). Values must match
   * enum values verbatim.
   */
  MULTI_PROJECT_ROLES: ['ProjectManager', 'OperationManager'],

  /** Notification retention (days). */
  NOTIFICATION_RETENTION_DAYS: 90,

  /**
   * Email delivery — Gmail quotas apply.
   *   - Consumer Gmail: 100 recipients/day
   *   - Google Workspace: 1500 recipients/day
   *
   * The retry worker respects MAX_ATTEMPTS to avoid burning quota
   * on permanently-broken addresses.
   */
  EMAIL: {
    MAX_ATTEMPTS: 5,
    // Rows in Notifications with emailStatus='pending' become eligible
    // for delivery after this delay (min). Gives the emitter's parent
    // transaction time to commit before we fetch the row.
    QUEUE_MIN_AGE_MINUTES: 0,
    // How many rows to send per worker invocation. Keep well under
    // the Gmail quota so ad-hoc emails (password resets) still work.
    MAX_PER_RUN: 40,
  },

  /**
   * Reminder cadence. Each entry is a number of days relative to the
   * subject's due-date/end-date. Positive = before, 0 = day-of,
   * negative = overdue.
   *
   * Idempotency window: the reminder worker only emits one row per
   * (recipient × subject × day-bucket) so re-running the same day is
   * a no-op.
   */
  REMINDERS: {
    MILESTONE_OFFSETS_DAYS: [3, 1, 0, -1],
    ASSIGNMENT_OFFSETS_DAYS: [7, 0],
    /*
     * Employee employment-term expiry reminders (only fires for rows
     * whose employmentStatus !== 'Permanent' AND endDate is set —
     * i.e. Contract, Probation, or Intern).
     *
     * Chosen cadence:
     *   30 → HR has time to draft renewal / off-boarding paperwork
     *   14 → escalate to manager if there's no decision yet
     *    7 → last-week reminder to employee + HR
     *    1 → day-before nudge
     *    0 → day-of endDate
     *   -1 → grace-period ping — contract has expired but the account
     *        is still active (HR should either extend or off-board)
     */
    EMPLOYEE_CONTRACT_OFFSETS_DAYS: [30, 14, 7, 1, 0, -1],
  },

  /**
   * Expense-attachment limits (Doc 05 §10.3, audit control 10.3.6).
   *
   * `MAX_ATTACHMENT_BYTES` — server-side cap enforced by ExpenseValidator
   *   for each individual receipt in the attachments[] array. Real-world
   *   receipts: photo (~2–8 MB), multi-page scanned PDF (up to ~20 MB).
   *   Default 25 MB gives comfortable headroom without inviting abuse.
   * `MAX_UPLOAD_PAYLOAD_BYTES` — cap on the base64-encoded upload payload
   *   accepted by ExpenseController.attachReceipt (base64 is ~1.33× the
   *   raw file size). Should be at least ⌈MAX_ATTACHMENT_BYTES × 1.33⌉.
   * `MAX_ATTACHMENTS_PER_EXPENSE` — number of separate receipt files
   *   allowed per expense.
   *
   * Operators can lower these to comply with a stricter policy; raising
   * them requires an explicit doc-05 update.
   */
  EXPENSE: {
    MAX_ATTACHMENT_BYTES: 25 * 1024 * 1024,       // 25 MB
    MAX_UPLOAD_PAYLOAD_BYTES: 34 * 1024 * 1024,   // ~25 MB × 1.33 (base64)
    MAX_ATTACHMENTS_PER_EXPENSE: 20,
  },

  /**
   * Project Issues (Phase 2c).
   *
   * `SLA_DAYS_BY_PRIORITY` drives the daily escalation sweep in
   * ReminderService: any issue still in `Open` or `InProgress` past its
   * priority-defined SLA (measured from `reportedAt`) is marked
   * `escalated = true`, its `escalatedAt` timestamp set, and the
   * reporter + project PM(s) + `escalatedTo` user get an
   * `ISSUE_ESCALATED` notification. The sweep is idempotent — an issue
   * can only escalate once per lifetime unless it's reopened.
   *
   * Attachment caps mirror `EXPENSE` on purpose — same Drive folder
   * hygiene and MIME allow-list applies (see IssueValidator).
   */
  ISSUE: {
    SLA_DAYS_BY_PRIORITY: {
      Critical: 1,
      High: 3,
      Medium: 7,
      Low: 14,
    },
    MAX_ATTACHMENT_BYTES: 25 * 1024 * 1024,
    MAX_UPLOAD_PAYLOAD_BYTES: 34 * 1024 * 1024,
    MAX_ATTACHMENTS_PER_ISSUE: 20,

    // ---------------------------------------------------------------
    // Auto-escalation ladder (Phase 3h).
    //
    // Every issue starts assigned at a level in the ladder. If the
    // assignee doesn't move it out of `Open` before the deadline,
    // the escalation worker (setupIssueEscalationTrigger, runs every
    // ESCALATION_SWEEP_MINUTES) reassigns to the next level up.
    //
    // Times are in BUSINESS hours (Mon–Fri 08:00–17:00, TZ =
    // Config.DEFAULT_TIMEZONE). An issue raised on Friday 16:30
    // Critical (1h SLA) escalates Friday 17:00 → skip weekend →
    // Monday 08:30.
    //
    // The trigger sweep interval SHOULD be smaller than the tightest
    // SLA to keep drift bounded — with Critical=1h, a 15-min sweep
    // means worst-case 75 min from missed SLA to escalation.
    // ---------------------------------------------------------------
    ESCALATION: {
      ENABLED: true,
      SWEEP_MINUTES: 15,
      LADDER: ['Supervisor', 'PM', 'OM', 'Director'],
      // SLA per priority, measured in BUSINESS hours from
      // assignedAt (or from the previous escalation, whichever is
      // later).
      SLA_BUSINESS_HOURS_BY_PRIORITY: {
        Critical: 1,
        High: 4,
        Medium: 8,   // 1 business day
        Low: 24,     // 3 business days
      },
      BUSINESS_HOURS: {
        START_HOUR: 8,           // 08:00
        END_HOUR: 17,            // 17:00 (9 business hours per day)
        WORKING_DAYS: [1, 2, 3, 4, 5],  // Mon=1, Sun=0 (JS Date.getDay)
      },
    },
  },

  /**
   * Petty Cash (Phase 2d).
   *
   * `MAX_SPEND_AMOUNT` is the hard ceiling per single Spend entry — the
   * point of a petty-cash float is small values; anything larger belongs
   * on an Expense with proper approval. Enforced by validator.
   * `RECEIPT_REQUIRED_ABOVE` — spends over this amount MUST attach a
   *   receipt before Submit. Below it, receipt is nice-to-have.
   * `LOW_BALANCE_RATIO` — daily sweep flags `PETTY_CASH_REPLENISH_NEEDED`
   *   when `currentBalance < openingBalance × ratio`.
   * `RECON_OVERDUE_DAYS` — days after `periodEnd` a submitted-or-later
   *   reconciliation is expected; the daily sweep pings the custodian
   *   + Finance if unreconciled past this.
   * `VARIANCE_TOLERANCE` — absolute IDR delta between counted-physical
   *   and ledger balance below which reconciliation auto-passes without
   *   a written explanation. Above, `varianceReason` is mandatory.
   *
   * Attachment caps mirror Expense on purpose.
   */
  PETTY_CASH: {
    MAX_SPEND_AMOUNT: 2000000,           // IDR 2,000,000 hard ceiling per Spend entry
    RECEIPT_REQUIRED_ABOVE: 100000,      // IDR 100,000
    LOW_BALANCE_RATIO: 0.2,              // trip at 20 % of opening float
    RECON_OVERDUE_DAYS: 3,               // days past periodEnd before overdue notification
    VARIANCE_TOLERANCE: 5000,            // IDR 5,000 auto-pass window
    MAX_ATTACHMENT_BYTES: 15 * 1024 * 1024,       // 15 MB — receipts, not scans of contracts
    MAX_UPLOAD_PAYLOAD_BYTES: 20 * 1024 * 1024,   // ~15 MB × 1.33 (base64)
    MAX_ATTACHMENTS_PER_ENTRY: 5,
  },

  /**
   * Budget Request (Phase 2e).
   *
   * `STALE_DAYS` — number of days a Pending* request can sit in the chain
   *   before ReminderService fires a `BUDGET_REQUEST_STALE` daily nudge to
   *   the current approver + requester (idempotent per fund × day-bucket).
   * `MAX_DECREASE_HEADROOM` — safety buffer subtracted from
   *   `realized + outstanding` when validating a Decrease/Transfer source
   *   line, so a request can't leave a MA line with zero headroom against
   *   in-flight spend. Set to 0 to disable.
   * `MIN_JUSTIFICATION_CHARS` — enforced on `justification` field so the
   *   audit trail carries a real rationale, not "asdf".
   */
  BUDGET_REQUEST: {
    STALE_DAYS: 5,
    MAX_DECREASE_HEADROOM: 0,
    MIN_JUSTIFICATION_CHARS: 15,
    MAX_JUSTIFICATION_CHARS: 2000,
  },

  /**
   * Report exports (Phase 2f).
   *
   * Rendering pipeline: `ReportService` builds a structured report
   * (headers + rows + meta), `ReportRenderer` writes it to a **temporary**
   * Google Sheet under `DRIVE_ROOT_FOLDER_ID / <FOLDER_NAME> / _tmp`, exports
   * via `docs.google.com/spreadsheets/{id}/export?format=<pdf|xlsx>` using
   * `UrlFetchApp` with the caller's OAuth token, saves the resulting Blob
   * under `<FOLDER_NAME> / <YYYY>-<MM>`, and immediately trashes the temp
   * sheet. CSV bypasses the temp sheet entirely (Blob assembled in-memory).
   *
   * `MAX_ROWS_PER_REPORT` guards against wall-clock timeouts (30s Apps
   * Script hard cap on `UrlFetchApp`). Reports above the cap must be
   * paginated (fiscal year, month-by-month, or per-project).
   *
   * `RETENTION_DAYS` — a nightly sweep trashes report files older than
   * this. Set to 0 to disable auto-cleanup (files retained forever).
   *
   * `TEMP_SHEET_TTL_MINUTES` — if a temp sheet is orphaned by a crash mid
   * render, the same sweep trashes it after this age.
   */
  REPORT: {
    FOLDER_NAME: 'reports',
    TEMP_SUBFOLDER: '_tmp',
    MAX_ROWS_PER_REPORT: 5000,
    RETENTION_DAYS: 30,
    TEMP_SHEET_TTL_MINUTES: 60,
    PDF_PAGE_SIZE: 'A4',
    PDF_ORIENTATION_DEFAULT: 'portrait',
    PDF_MARGINS_INCHES: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 },
    NAME_PREFIX: 'Report',
  },

  /**
   * Advanced Filter builder (Phase 2g).
   *
   * The saved-filter engine is a pure JavaScript walker over each list
   * service's already-scoped result set — it never opens a fresh Sheet
   * connection and never bypasses `PermissionService.require()`. Rows are
   * matched in memory by `FilterEngine.apply(rows, filter, fields, ctx)`
   * *after* the service's row-level ACL has trimmed the list.
   *
   * `MAX_CONDITIONS_PER_FILTER` — hard cap enforced in
   * `SavedFilterValidator.validate()`. Users hitting the cap should split
   * the query into two saved filters instead of nesting deeper. This also
   * bounds the per-row eval cost when a list is large.
   *
   * `MAX_FILTERS_PER_USER_PER_RESOURCE` — soft cap enforced when creating
   * a new filter. Users trying to save the 21st filter for the same
   * resource must delete an existing one first. Prevents unbounded sidebar
   * clutter and one-user-fills-the-sheet abuse.
   *
   * `MAX_VALUE_ARRAY_LENGTH` — hard cap on the `value` array for `in` /
   * `notIn` operators. A user selecting 500 projects in an `in` picker is
   * almost certainly abuse.
   *
   * `NAME_MAX_LENGTH` / `DESCRIPTION_MAX_LENGTH` — display safety caps.
   *
   * `SYSTEM_FILTER_MARKER` — seed filters are marked with
   * `isSystem = true` so they appear for every user in the "Starter
   * filters" section of the sidebar, and cannot be edited/deleted from
   * the UI (only re-seeded).
   */
  FILTERS: {
    MAX_CONDITIONS_PER_FILTER: 20,
    MAX_FILTERS_PER_USER_PER_RESOURCE: 20,
    MAX_VALUE_ARRAY_LENGTH: 100,
    NAME_MAX_LENGTH: 100,
    DESCRIPTION_MAX_LENGTH: 500,
    SYSTEM_FILTER_MARKER: '__system__',
  },

  /**
   * Daily backup policy — Phase 1g-α.
   *
   * `runDailyBackup()` copies the primary spreadsheet into a "Backups"
   * subfolder of DRIVE_ROOT_FOLDER_ID and prunes any copy older than
   * RETENTION_DAYS. The copy name embeds the ISO timestamp so historical
   * versions are trivially sortable by name in Drive.
   */
  BACKUP: {
    FOLDER_NAME: 'backups',
    RETENTION_DAYS: 14,
    NAME_PREFIX: 'ERP DB backup',
  },

  /**
   * Bulk import CSV (Phase 2h).
   *
   * `MAX_ROWS_PER_FILE` caps a single upload so a run stays comfortably
   * inside the 6-minute execution deadline — each row calls the target
   * service's create/upsert path (validation + audit + notifications
   * intact), so headroom is important. 500 is generous for master data,
   * conservative for transactional rows.
   *
   * `MAX_FILE_SIZE_BYTES` caps the base64 payload the client can POST.
   * At 5 MB pre-base64, a typical CSV comfortably holds ~30–40 kB of
   * text, or ~1000 rows of 40-char cells.
   *
   * `MAX_ERRORS_TO_REPORT` limits the size of the errors preview kept
   * in memory during dry-run. The full errors CSV written to Drive on
   * an actual run is uncapped.
   *
   * `DRIVE_FOLDER_NAME` is where per-job error reports and stale CSV
   * uploads land under DRIVE_ROOT_FOLDER_ID.
   *
   * `RETENTION_DAYS` — nightly `runDailyBackup()` trashes error reports
   * older than this window. Set to 0 to keep forever.
   */
  IMPORT: {
    MAX_ROWS_PER_FILE: 500,
    MAX_FILE_SIZE_BYTES: 5 * 1024 * 1024,
    MAX_ERRORS_TO_REPORT: 100,
    DRIVE_FOLDER_NAME: 'imports',
    RETENTION_DAYS: 30,
  },

  /**
   * Google Calendar sync (Phase 2i).
   *
   * The ERP maintains a **single org-level secondary calendar** owned by
   * the deployer account. `CALENDAR_ID` is auto-populated on first
   * `runInstall()` (or from a manual "Sync now" click) via
   * `CalendarService.bootstrap()` — the id is written back to
   * ScriptProperties (`CALENDAR_ID`) so subsequent boots pick it up
   * without recreating the calendar. Leave the constant blank; runtime
   * reads the property first.
   *
   * Sync is **server-authoritative & one-way**: the ERP writes events
   * to the calendar and reconciles on the nightly sweep. Manual edits
   * users make on the Google Calendar side are overwritten on the next
   * reconciliation for the fields the ERP owns (title, start/end,
   * description, attendees). Users can still add their own reminders
   * on their personal-calendar copy of the invite — those live on the
   * attendee's calendar and are unaffected.
   *
   * `SYNC_PROJECTS` / `SYNC_MILESTONES` are per-type kill switches on
   * top of `Config.FEATURES.CALENDAR_SYNC`.
   *
   * `SEND_INVITES` toggles whether attendees receive Google's email
   * invitation on event create. If the org already lives inside the
   * calendar (shared with everyone), invitations are noisy — turn off.
   *
   * `REMINDER_MINUTES` — popup reminder offsets applied to every event
   * the ERP creates. Empty array → no popup reminders.
   *
   * `MAX_ATTENDEES` — soft cap so a project with hundreds of assignees
   * doesn't blow past Google's per-event limits.
   *
   * `SWEEP_BATCH_SIZE` — the nightly reconciliation walks pending +
   * failed map rows in batches to stay inside the trigger's execution
   * budget.
   */
  CALENDAR: {
    CALENDAR_NAME: 'ERP — Projects & Milestones',
    CALENDAR_ID: '', // resolved at runtime from ScriptProperties.CALENDAR_ID
    SYNC_PROJECTS: true,
    SYNC_MILESTONES: true,
    SEND_INVITES: false,
    REMINDER_MINUTES: [60, 1440], // 1 hour and 1 day before, in popup form
    MAX_ATTENDEES: 25,
    SWEEP_BATCH_SIZE: 100,
  },

  /**
   * Weekly timesheet (Phase 3a).
   *
   * Every knob here can be tuned without a code change.
   *
   *   WEEK_START:                 1 (Monday) — ISO week convention.
   *   MAX_HOURS_PER_DAY:          Cap on any single day's hours. Guards
   *                               against typos (e.g. "80" for a shift).
   *   SUBMISSION_DEADLINE_DAY:    Day-of-week (0=Sun..6=Sat) after which
   *                               a draft is considered "late" and the
   *                               dashboard highlights it. NOT enforced
   *                               server-side — late submissions are
   *                               allowed, just flagged.
   *   REMINDER_DAY / _HOUR:       When the weekly nag runs. Default is
   *                               Friday 15:00 local. Fires from
   *                               `runDailyReminders` on the matching
   *                               weekday so no separate trigger is
   *                               needed.
   *   REMINDER_ENABLED:           Kill switch for the nag if the org
   *                               doesn't want the extra email cadence.
   *   DEFAULT_BILLABLE:           New entries default this flag; user
   *                               can override per entry.
   *   ALLOW_INTERNAL_HOURS:       When true, entries with a blank
   *                               `projectId` are permitted (recorded as
   *                               internal / overhead). When false, all
   *                               entries must attach to a project.
   *   AUTO_LOCK_AFTER_DAYS:       Days after `weekEndDate` where any
   *                               Approved timesheet is auto-Locked by
   *                               the daily sweep. 0 disables the sweep.
   */
  TIMESHEET: {
    WEEK_START: 1,
    MAX_HOURS_PER_DAY: 24,
    HOURS_STEP: 0.25,
    SUBMISSION_DEADLINE_DAY: 5, // Friday
    REMINDER_DAY: 5,
    REMINDER_HOUR: 15,
    REMINDER_ENABLED: true,
    DEFAULT_BILLABLE: true,
    ALLOW_INTERNAL_HOURS: true,
    AUTO_LOCK_AFTER_DAYS: 0,
  },

  /**
   * Client Portal (Phase 3c-α).
   *
   * Knobs:
   *   SESSION_IDLE_MINUTES : client sessions expire faster than staff
   *                          (2 h default vs 8 h) — clients typically
   *                          just check status and log out.
   *   SESSION_REMEMBER_DAYS : "Remember me" TTL. Kept short (7 d) since
   *                          the portal only exposes read data but is
   *                          still an external attack surface.
   *   LOGIN_MAX_ATTEMPTS   : lock-out threshold for CLIENT users.
   *                          Independent from staff so an attacker
   *                          hitting the portal can't lock staff logins.
   *   ALLOW_DOCUMENTS      : master switch for the "Documents" tab.
   *                          When false, only Projects + Milestones are
   *                          reachable through the portal.
   *   VISIBLE_SUBFOLDERS   : Drive subfolders under each project that
   *                          are exposed to CLIENT users. Any subfolder
   *                          not listed here is filtered out — e.g.
   *                          `receipts` is hidden because it may leak
   *                          per-expense IDs and internal numbers.
   */
  PORTAL: {
    SESSION_IDLE_MINUTES: 120,
    SESSION_REMEMBER_DAYS: 7,
    LOGIN_MAX_ATTEMPTS: 8,
    ALLOW_DOCUMENTS: true,
    VISIBLE_SUBFOLDERS: ['contracts', 'photos', 'reports'],
  },

  /**
   * Notification multi-channel delivery (Phase 3g).
   *
   * Two additional side-channels alongside the existing Email queue:
   *
   *   • TELEGRAM — outbound via `sendMessage` on the Telegram Bot API;
   *     inbound via long-polling `getUpdates` (avoids exposing a
   *     public webhook, which would require flipping the deployment
   *     access from DOMAIN to ANYONE_ANONYMOUS).
   *   • CHAT — outbound only via per-user Google Chat Incoming
   *     Webhook URL. Users create a "personal notifications" space
   *     in Chat, add an Incoming Webhook app, and paste the webhook
   *     URL into their Preferences page. No OAuth, no Chat App
   *     deployment. Fully user-owned identifier.
   *
   * All queues mirror the EmailService pattern: the Notifications row
   * carries `<channel>Status`, `<channel>Attempts`, `<channel>SentAt`,
   * `<channel>Error` columns; a scheduled worker (`processTelegramQueue`,
   * `processGoogleChatQueue`) sweeps rows whose status = 'pending' and
   * flips to 'sent' / 'failed'.
   *
   * Feature flags default OFF — both channels only "turn on" once the
   * admin has (a) set the Telegram bot token in ScriptProperties, or
   * (b) at least one user has bound a Chat webhook URL.
   */
  NOTIFICATION_CHANNELS: {
    TELEGRAM: {
      /** Max delivery attempts before flipping status → 'failed'. */
      MAX_ATTEMPTS: 5,
      /** Rows in Notifications with telegramStatus='pending' become
       *  eligible for delivery after this delay (min). */
      QUEUE_MIN_AGE_MINUTES: 0,
      /** How many rows per worker invocation. Telegram Bot API limits
       *  1 msg/sec per chat and 30 msg/sec globally; a batch of 30
       *  sleeps ~1 s between messages, well inside the 6-min ceiling. */
      MAX_PER_RUN: 30,
      /** HTTP timeout for the Bot API call. Bot API is usually <1 s. */
      HTTP_TIMEOUT_MS: 10000,
      /** Long-polling cadence for /link, /unlink, /help commands.
       *  Trigger runs `pollTelegramUpdates` every N minutes. */
      POLL_EVERY_MINUTES: 5,
      /** Max updates fetched per poll. */
      POLL_LIMIT: 100,
      /** Long-poll timeout in seconds (0 = short poll — safest for
       *  Apps Script's 6-min execution ceiling). */
      POLL_TIMEOUT_SECONDS: 0,
      /** How long a user-issued link code stays valid before it must be
       *  regenerated. Codes are one-time and single-use. */
      LINK_CODE_TTL_MINUTES: 15,
      /** Base delay for retry backoff (ms). Applied linearly per
       *  attempt: attempt 2 = 1×base, attempt 3 = 2×base, etc. */
      RETRY_BASE_DELAY_MS: 1000,
    },
    CHAT: {
      MAX_ATTEMPTS: 5,
      QUEUE_MIN_AGE_MINUTES: 0,
      /** Chat Incoming Webhook is per-space at ~60 msg/min. Cap runs
       *  well under so bursty runs don't get throttled. */
      MAX_PER_RUN: 30,
      HTTP_TIMEOUT_MS: 10000,
      RETRY_BASE_DELAY_MS: 1000,
      /** Webhook URL regex — matches the official Chat incoming
       *  webhook host `chat.googleapis.com/v1/spaces/…/messages`. */
      WEBHOOK_URL_HOST: 'chat.googleapis.com',
    },
    /** How often to sweep pending rows for each channel (minutes).
     *  Uses `everyMinutes()` which requires one of 1, 5, 10, 15, 30. */
    WORKER_INTERVAL_MINUTES: 15,
  },

  /** Audit log retention (days). Set to 0 for indefinite. */
  AUDIT_LOG_RETENTION_DAYS: 0,

  /** Cache TTLs (seconds). */
  CACHE_TTL: {
    LOOKUP: 3600, // 1 hour for by-key lookups
    LIST: 900, // 15 minutes for aggregate lists
    SESSION: 480 * 60, // matches SESSION_IDLE_MINUTES
  },

  /** Feature flags — toggle modules on/off without code removal. */
  FEATURES: {
    AUTH: true,
    EMPLOYEE: true,
    CLIENT: true,
    PROJECT: true,
    ASSIGNMENT: true,
    BUDGET: true,
    EXPENSE: true,
    CASH_ADVANCE: true, // Phase 2b
    DASHBOARD: true,
    NOTIFICATION: true,
    ISSUES: true, // Phase 2c
    PETTY_CASH: true, // Phase 2d
    BUDGET_REQUEST: true, // Phase 2e
    REPORT_EXPORT: true, // Phase 2f
    ADVANCED_FILTER: true, // Phase 2g
    BULK_IMPORT: true, // Phase 2h
    CALENDAR_SYNC: true, // Phase 2i
    DARK_MODE: true, // Phase 2j
    TIMESHEET: true, // Phase 3a
    CLIENT_PORTAL: true, // Phase 3c-α — Client-facing read-only portal
    // Phase 3g — Multi-channel notification delivery. Both flags OFF
    // by default; admin flips on after setting bot token (Telegram)
    // or after documenting the per-user webhook flow (Chat).
    TELEGRAM: true,
    GOOGLE_CHAT: false,
  },

  /** Environment: 'dev' | 'staging' | 'prod'. Read from ScriptProperties at boot. */
  ENV: (function () {
    try {
      return PropertiesService.getScriptProperties().getProperty('ENV') || 'dev';
    } catch (_) {
      return 'dev';
    }
  })(),

  /** App version — bumped per release. */
  VERSION: '0.1.0',
});

/**
 * Read a script property with a default fallback.
 * @param {string} key
 * @param {string=} defaultValue
 * @returns {string}
 */
function getScriptProperty(key, defaultValue) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  return value !== null && value !== undefined ? value : defaultValue || '';
}

/**
 * Convenience getter for the primary spreadsheet.
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getSpreadsheet() {
  if (!Config.SPREADSHEET_ID || Config.SPREADSHEET_ID.startsWith('REPLACE_')) {
    throw new Error(
      'Config.SPREADSHEET_ID is not set. Run OnInstall.setupSpreadsheet() first, ' +
        'copy the printed ID into Config.gs, then redeploy.'
    );
  }
  return SpreadsheetApp.openById(Config.SPREADSHEET_ID);
}

/**
 * Convenience getter for the Drive root folder.
 * @returns {GoogleAppsScript.Drive.Folder}
 */
function getDriveRoot() {
  if (!Config.DRIVE_ROOT_FOLDER_ID || Config.DRIVE_ROOT_FOLDER_ID.startsWith('REPLACE_')) {
    throw new Error(
      'Config.DRIVE_ROOT_FOLDER_ID is not set. Run OnInstall.setupDriveRoot() first.'
    );
  }
  return DriveApp.getFolderById(Config.DRIVE_ROOT_FOLDER_ID);
}
