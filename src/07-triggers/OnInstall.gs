/**
 * Bootstrap the ERP database and Drive folder structure.
 *
 * FRESH INSTALL — run each of these ONCE from the Apps Script editor
 * after a fresh clasp push. The order below is intentional; each step
 * logs its output ID so you can paste it into Config.gs.
 *
 *   1. setupSpreadsheet()   → creates the DB spreadsheet + all sheets
 *   2. setupDriveRoot()     → creates root Drive folder
 *   3. Paste the two IDs into src/00-config/Config.gs and clasp push again.
 *   4. setupScriptProperties({ pepper: '...' }) → set PASSWORD_PEPPER
 *   5. seedAll()            → runs every migration then seeds roles,
 *                              permissions, categories, default admin,
 *                              and starter saved filters.
 *
 * UPGRADE (existing workspace that pre-dates a new phase) — after
 * clasp push simply run:
 *
 *   migrateAll()             → idempotent; creates any missing sheets
 *                              and backfills columns for every phase.
 *
 * Every migration and every seed helper is idempotent — running them
 * twice will not duplicate rows or overwrite user-authored data.
 */

const OnInstall = (function () {
  /**
   * Column definitions for every table. Order matters: it determines the
   * physical column layout of the sheet. AUDIT_COLUMNS are appended after
   * the domain columns.
   */
  const SCHEMA = {
    [SHEETS.USERS]: [
      'id', 'email', 'passwordHash', 'roleId', 'employeeId',
      'status', 'lastLoginAt', 'failedLoginCount',
      'passwordResetToken', 'passwordResetExpiry',
      'theme', // Phase 2j — 'light' | 'dark' | 'auto' (blank = 'auto')
    ],
    [SHEETS.ROLES]: ['id', 'code', 'name', 'description', 'isSystem'],
    [SHEETS.PERMISSIONS]: ['id', 'roleId', 'resource', 'action', 'scope'],

    [SHEETS.EMPLOYEES]: [
      'id', 'employeeNumber', 'firstName', 'lastName', 'email', 'phone',
      'departmentId', 'positionId', 'joinDate',
      // Employment-term end date + reminder bookkeeping. Meaningful
      // for any non-Permanent row (Contract / Probation / Intern).
      // contractReminderState is an opaque JSON string maintained by
      // ReminderService so it can record which offsets have already
      // been notified for this row.
      'endDate',
      'contractReminderState',
      'employmentStatus', 'availabilityStatus',
      'skills', 'certificates',
      'emergencyContactName', 'emergencyContactPhone',
      'driveFolderId', 'notes',
    ],
    [SHEETS.DEPARTMENTS]: ['id', 'code', 'name', 'managerId'],
    [SHEETS.POSITIONS]: ['id', 'code', 'name', 'level'],

    [SHEETS.CLIENTS]: [
      'id', 'clientCode', 'companyName', 'industry',
      'address', 'city', 'country',
      'contactPersonName', 'contactPersonEmail', 'contactPersonPhone',
      'contractInfo', 'driveFolderId', 'notes',
    ],

    [SHEETS.PROJECTS]: [
      'id', 'projectNumber', 'name', 'clientId', 'projectType', 'priority',
      'status', 'location', 'startDate', 'endDate',
      'contractValue', 'currency', 'progress', 'managerId',
      'driveFolderId', 'description', 'notes',
      'syncCalendar', // Phase 2i — per-project Google Calendar sync opt-out
    ],
    [SHEETS.MILESTONES]: [
      'id', 'projectId', 'name', 'description', 'dueDate',
      'completedAt', 'status', 'weight', 'order',
    ],
    [SHEETS.ASSIGNMENTS]: [
      'id', 'projectId', 'employeeId', 'role', 'assignmentStatus',
      'allocationPercentage', 'startDate', 'endDate', 'remarks',
    ],
    // Phase 2c — Project Issues (issue register + SLA escalation).
    // Kept a compact-but-complete layout; new columns after the initial
    // Phase-0 stub live behind `migrateProjectIssues()`.
    [SHEETS.ISSUES]: [
      'id', 'issueNumber',
      'projectId', 'milestoneId',
      'title', 'description',
      'category', 'priority', 'riskLevel',
      'status',
      'reportedBy', 'reportedAt',
      'assignedTo', 'assignedAt', 'assignedBy',
      'startedAt',
      'dueDate',
      'resolvedAt', 'resolvedBy', 'resolution',
      'closedAt', 'closedBy',
      'reopenedAt', 'reopenedBy', 'reopenReason',
      'rootCause', 'lessonsLearned',
      'escalated', 'escalatedAt', 'escalatedBy', 'escalatedTo', 'escalationReason',
      'tags', 'notes',
    ],
    [SHEETS.ISSUE_ATTACHMENTS]: [
      'id', 'issueId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],

    [SHEETS.BUDGET_CATEGORIES]: ['id', 'code', 'name', 'description', 'isSystem'],
    [SHEETS.BUDGETS]: [
      'id', 'projectId', 'fiscalYear',
      'totalPlanned', 'totalRealized',
      'status', 'approvalChain', 'approvedBy', 'approvedAt', 'notes',
    ],
    [SHEETS.BUDGET_DETAILS]: [
      'id', 'budgetId', 'categoryId', 'maCode',
      'plannedAmount', 'realizedAmount', 'remainingAmount',
      'outstandingAdvanceAmount', // Phase 2b — disbursed cash advances awaiting settle
      'notes',
    ],
    [SHEETS.EXPENSES]: [
      'id', 'expenseNumber',
      'projectId', 'budgetId', 'budgetDetailId', 'categoryId', 'maCode',
      'requesterId',
      'amount', 'currency', 'expenseDate',
      'description', 'vendor', 'paymentMethod',
      'status', 'approvalChain',
      'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'paidBy', 'paidAt', 'paymentReference',
      'notes',
    ],
    [SHEETS.EXPENSE_ATTACHMENTS]: [
      'id', 'expenseId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],

    // Phase 2b — Cash advances (advance-before-spend workflow).
    // Shares approval-chain shape with expenses so ApprovalService can
    // route both. Settlement fields fill in after Disbursed.
    [SHEETS.CASH_ADVANCES]: [
      'id', 'advanceNumber',
      'projectId', 'budgetId', 'budgetDetailId', 'categoryId', 'maCode',
      'requesterId',
      'amount', 'currency',
      'purpose', 'expectedSettlementDate',
      'status', 'approvalChain',
      'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'disbursedBy', 'disbursedAt', 'paymentMethod', 'paymentReference',
      'settlementSubmittedAt',
      'settlementActualAmount', 'settlementExcessAmount', 'settlementShortAmount',
      'settledBy', 'settledAt',
      'linkedExpenseId',
      'notes',
    ],
    [SHEETS.CASH_ADVANCE_ATTACHMENTS]: [
      'id', 'cashAdvanceId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],

    // Phase 2d — Petty cash (custodian-held floats + entries + monthly recon).
    // See PettyCashService for the state machine and MA realization pipeline.
    [SHEETS.PETTY_CASH_FUNDS]: [
      'id', 'fundNumber',
      'name',
      'custodianUserId',
      'departmentId', 'projectId',
      'openingBalance', 'currentBalance',
      'replenishThreshold',
      'currency',
      'status',
      'openedAt', 'openedBy',
      'suspendedAt', 'suspendedBy', 'suspendReason',
      'closedAt', 'closedBy', 'closeReason',
      'lastReconciledAt',
      'notes',
    ],
    [SHEETS.PETTY_CASH_ENTRIES]: [
      'id', 'entryNumber',
      'fundId',
      'type', 'status',
      'amount', 'amountSigned', 'currency',
      'entryDate',
      'description',
      'categoryId',
      'projectId', 'budgetId', 'budgetDetailId', 'maCode',
      'vendor',
      'submittedBy', 'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'postedBy', 'postedAt',
      'balanceAfter',
      'sourceExpenseId',
      'reconciliationId',
      'notes',
    ],
    [SHEETS.PETTY_CASH_ATTACHMENTS]: [
      'id', 'entryId',
      'driveFileId', 'filename', 'mimeType', 'sizeBytes', 'thumbnailUrl',
      'uploadedBy', 'uploadedAt',
    ],
    [SHEETS.PETTY_CASH_RECONS]: [
      'id', 'reconciliationNumber',
      'fundId',
      'periodStart', 'periodEnd',
      'openingBalance', 'ledgerBalance', 'physicalBalance', 'variance',
      'varianceReason',
      'status',
      'submittedBy', 'submittedAt',
      'approvedBy', 'approvedAt',
      'adjustmentEntryId',
      'notes',
    ],

    // Phase 2e — Budget Request (mid-cycle revision to an Approved budget).
    // For Transfer, `targetBudgetDetailId` names the receiving MA line.
    // For Increase/Decrease, `targetBudgetDetailId` stays blank.
    [SHEETS.BUDGET_REQUESTS]: [
      'id', 'requestNumber',
      'projectId', 'budgetId',
      'budgetDetailId', 'categoryId', 'maCode',
      'targetBudgetDetailId', 'targetCategoryId', 'targetMaCode',
      'type', 'amount', 'currency',
      'justification',
      'status', 'approvalChain',
      'requesterId',
      'submittedAt',
      'approvedBy', 'approvedAt',
      'rejectedBy', 'rejectedAt', 'rejectReason',
      'appliedAt', 'appliedBy',
      'appliedBudgetDetailBefore', 'appliedBudgetDetailAfter',
      'appliedTargetDetailBefore', 'appliedTargetDetailAfter',
      'lastNudgeAt',
      'notes',
    ],

    // Phase 2g — Advanced Filter builder.
    //
    // Each row is one user-authored saved filter for one resource. The
    // `filter` column stores the compiled DSL as a JSON blob (see
    // FILTER_COMBINATOR / FILTER_OPERATOR / FILTER_DATE_WINDOW enums for
    // the accepted shape). Rows are private by default (shareScope =
    // 'private'); `shareScope = 'org'` makes them visible to everyone
    // (used exclusively by seeded "Starter" filters, isSystem=true).
    //
    // `isDefault` is scoped per (userId, resource). At most one row per
    // pair may carry isDefault=true; SavedFilterService.setDefault()
    // enforces the invariant by clearing prior defaults inside a lock.
    //
    // `sortOrder` orders filters in the sidebar; ties break by name.
    //
    // `lastUsedAt` / `useCount` are updated by the .apply RPC so the
    // sidebar can offer "recently used" hints in a future revision.
    [SHEETS.SAVED_FILTERS]: [
      'id',
      'userId',
      'resource',
      'name',
      'description',
      'filter',
      'shareScope',
      'isDefault',
      'isSystem',
      'sortOrder',
      'lastUsedAt',
      'useCount',
      'createdAt', 'createdBy',
      'updatedAt', 'updatedBy',
      'isDeleted',
    ],

    // Phase 2h — Bulk import CSV.
    //
    // One row per import invocation (`import.run` OR `import.dryRun`)
    // with a summary of the outcome. Rows are NEVER deleted so the
    // history table on the Import page can walk them chronologically.
    //
    // `status` values live in the IMPORT_STATUS enum (Pending / Running /
    // Completed / CompletedWithErrors / Failed / DryRun). `DryRun` is a
    // terminal status — no rows were persisted, but the parse/validate
    // pass is recorded so the caller can compare an actual run to its
    // dry-run precursor.
    //
    // `resource` matches a key in `ImportRegistry.RESOURCES` (employee,
    // client, project, budget, expense, pettyCash). The value must be
    // stable — the UI reads it back to render the resource label.
    //
    // `params` holds the JSON-stringified additional parameters the
    // caller supplied (for budget imports: the target `(projectNumber,
    // fiscalYear)` context; for petty cash: the target `fundNumber`).
    // Kept as text so we can extend the shape without a migration.
    //
    // `errorFileId` / `errorFileUrl` point to the per-job errors CSV
    // written to `<DRIVE_ROOT>/imports/<YYYY-MM>/`. Empty when there
    // were no errors.
    //
    // `startedAt` / `completedAt` are ISO timestamps; `elapsedMs` is a
    // pre-computed integer for the history table's sort/filter.
    [SHEETS.IMPORT_JOBS]: [
      'id',
      'userId',
      'resource',
      'filename',
      'params',
      'totalRows',
      'okRows',
      'errorRows',
      'skippedRows',
      'status',
      'errorFileId',
      'errorFileUrl',
      'errorMessage',
      'startedAt',
      'completedAt',
      'elapsedMs',
      'createdAt', 'createdBy',
      'updatedAt', 'updatedBy',
      'isDeleted',
    ],

    // Phase 2i — Google Calendar sync.
    //
    // Link table between ERP records (projects, milestones) and the
    // Google Calendar events the server pushed to represent them. One
    // row per (resourceType, resourceId). The event id is stored so
    // subsequent updates patch instead of duplicating; if a manual
    // Google Calendar edit is detected via etag drift, the ERP still
    // owns the event — the sweep re-applies ERP state on the next run.
    //
    // `status` values live in the CALENDAR_SYNC_STATUS enum:
    //
    //   Pending  — a mutation was recorded, the push has not run yet
    //              (or is queued for the nightly sweep after a failure).
    //   Synced   — last push succeeded; `lastSyncedAt` is fresh and
    //              `errorMessage` is blank.
    //   Failed   — last push threw. `errorMessage` captures the reason
    //              for operator visibility. Nightly sweep retries.
    //   Skipped  — per-project `syncCalendar=false` was toggled after
    //              a Synced event already existed. The event has been
    //              deleted from Google Calendar but the row is kept for
    //              audit continuity.
    //
    // `calendarId` snapshots the target calendar at the time of the
    // last push. If an admin later moves the org to a new calendar,
    // stale rows are trashed and rewritten on the next sweep.
    //
    // `lastEtag` is the etag / lastUpdated timestamp Google returned
    // for the most recent push, used to short-circuit no-op updates.
    [SHEETS.CALENDAR_SYNC_MAP]: [
      'id',
      'resourceType', // 'project' | 'milestone'
      'resourceId',
      'projectId', // denormalised for milestone rows so scope filters work
      'calendarId',
      'eventId',
      'eventUrl',
      'title',
      'startDate',
      'endDate',
      'lastEtag',
      'lastSyncedAt',
      'status',
      'errorMessage',
      'retryCount',
    ],

    // Phase 3a — Timesheet header (one row per employee × week).
    // The `weekStartDate` is always the Monday of the week (ISO week
    // convention, `Config.TIMESHEET.WEEK_START` = 1). `weekEndDate` is
    // derived (Sunday) but stored so lookups can filter without date
    // arithmetic. `totalHours` and `totalBillableHours` are recomputed
    // by `TimesheetService` on every save and are the source of truth
    // for dashboard rollups — do NOT edit them by hand.
    [SHEETS.TIMESHEETS]: [
      'id',
      'number',            // TS-YYYY-Wnn-#### e.g. TS-2026-W31-0001
      'employeeId',
      'weekStartDate',     // ISO date, always a Monday
      'weekEndDate',       // ISO date, always a Sunday, derived
      'weekLabel',         // '2026-W31' — for grouping / display
      'status',            // TIMESHEET_STATUS enum
      'totalHours',        // sum(entries.hours)
      'totalBillableHours',
      'notes',             // free-form weekly note by employee
      'primaryProjectId',  // project with the most hours; used for approver routing
      'submittedAt',
      'submittedBy',
      'approvedAt',
      'approvedBy',
      'rejectedAt',
      'rejectedBy',
      'rejectionReason',
      'lockedAt',
      'lockedBy',
    ],

    // Phase 3a — one row per (timesheet, date, project?, milestone?).
    // `employeeId` is denormalised so scope filters can hit this sheet
    // directly without joining Timesheets. `hours` is stored in the
    // `Config.TIMESHEET.HOURS_STEP` (default 0.25) grid — validation
    // enforces the step. `billable` is copied from
    // `Config.TIMESHEET.DEFAULT_BILLABLE` on insert but can be
    // overridden per row.
    [SHEETS.TIMESHEET_ENTRIES]: [
      'id',
      'timesheetId',
      'employeeId',
      'date',           // ISO date; must fall within [weekStartDate, weekEndDate]
      'projectId',      // nullable when Config.TIMESHEET.ALLOW_INTERNAL_HOURS=true
      'milestoneId',    // nullable
      'hours',          // number, multiple of HOURS_STEP
      'billable',       // boolean
      'description',    // free-form, per-entry
    ],

    // Phase 3c-α — Client Portal auth.
    //
    // A ClientUser is 1:1 with a Client row and can only sign in through
    // the portal (`?app=portal`). It is intentionally a *separate* sheet
    // from Users so:
    //   - a Client's contact email can shadow a staff email without
    //     colliding on the login flow;
    //   - staff-only helpers (Employee auto-link, theme, etc.) never
    //     accidentally fire for a client login;
    //   - session enumeration by userId is trivially bounded to one
    //     table when tracing lock-out or password-reset issues.
    //
    // `email` is unique within this sheet (enforced by
    // ClientUserRepository.findByEmail + insert). `passwordHash` mirrors
    // the Users schema; the same Hasher/AuditService pipeline is reused.
    // `invitedBy` / `invitedAt` record which staff member provisioned the
    // account so an OM can audit whether a client login is legitimate.
    [SHEETS.CLIENT_USERS]: [
      'id',
      'clientId',        // FK → Clients.id (immutable after insert)
      'email',           // unique within ClientUsers, lowercased on write
      'passwordHash',
      'displayName',     // e.g. "Ibu Sari (PT MediCare)"
      'status',          // Active | Inactive | Locked (reuses USER_STATUS)
      'lastLoginAt',
      'failedLoginCount',
      'passwordResetToken',
      'passwordResetExpiry',
      'invitedBy',       // Users.id of the staff who created the account
      'invitedAt',
    ],

    [SHEETS.NOTIFICATIONS]: [
      'id', 'userId', 'category', 'type',
      'title', 'body', 'link',
      'relatedType', 'relatedId',
      'isRead', 'readAt',
      // Email delivery columns written by Phase 1f-β2's EmailService.
      // NotificationService sets emailStatus='pending' if the user opted
      // in for the category; the hourly worker flips it to 'sent'/'failed'.
      'emailStatus', 'emailAttempts', 'emailSentAt', 'emailError',
      // Phase 3g — Multi-channel delivery. Populated by NotificationService
      // when the user has (a) opted in via UserPreferences AND (b) bound
      // an active channel identifier in UserNotificationChannels. The
      // per-channel worker (`processTelegramQueue`, `processGoogleChatQueue`)
      // sweeps rows whose status='pending'.
      'telegramStatus', 'telegramAttempts', 'telegramSentAt', 'telegramError',
      'chatStatus', 'chatAttempts', 'chatSentAt', 'chatError',
    ],

    // One row per (userId, category). Missing rows fall back to the
    // hard-coded defaults in UserPreferencesService.
    [SHEETS.USER_PREFERENCES]: [
      'id', 'userId', 'category',
      'inAppEnabled', 'emailEnabled',
      // Phase 3g — per-category channel opt-in. Even if the user has
      // an ACTIVE binding in UserNotificationChannels for the channel,
      // we still respect these flags so users can selectively silence
      // categories (e.g. everything but System over Telegram).
      'telegramEnabled', 'chatEnabled',
    ],

    // Phase 3g — Per-user bindings between a user and an external
    // channel identifier. Single row per (userId × channel).
    //
    //   channel          → NOTIFICATION_CHANNEL.{TELEGRAM,CHAT}
    //   identifier       → for TELEGRAM: numeric chat id string. Empty
    //                      until the /link flow verifies it.
    //                      for CHAT: full webhook URL under
    //                      https://chat.googleapis.com/...
    //   displayName      → free-form label shown to the user in the
    //                      Preferences page (e.g. "@yourhandle" or
    //                      "Personal notif space").
    //   verificationCode → one-time link code emitted for TELEGRAM;
    //                      the user echoes it in the chat via
    //                      `/link <code>` and the poller reconciles.
    //                      CHAT bindings skip this (URL entry only).
    //   verificationExpiresAt → ISO timestamp when the code expires.
    //   status           → NOTIFICATION_CHANNEL_LINK_STATUS.
    //   verifiedAt       → set once the identifier is confirmed.
    //   lastSendAt       → for observability + future rate-limit logic.
    //   lastError        → most recent send error (short; audit trail is
    //                      the authoritative log).
    [SHEETS.USER_NOTIFICATION_CHANNELS]: [
      'id', 'userId', 'channel',
      'identifier', 'displayName',
      'verificationCode', 'verificationExpiresAt',
      'status', 'verifiedAt',
      'lastSendAt', 'lastError',
    ],

    [SHEETS.AUDIT_LOGS]: [
      'id', 'timestamp', 'userId', 'userEmail', 'action', 'module',
      'entityId', 'oldValue', 'newValue', 'ipAddress', 'userAgent',
    ],

    [SHEETS.SETTINGS]: ['id', 'key', 'value', 'scope', 'description'],
  };

  /** Sheets whose rows are append-only (no update/delete allowed). */
  const APPEND_ONLY = [SHEETS.AUDIT_LOGS];

  function columnsFor(sheetName) {
    const domain = SCHEMA[sheetName].slice();
    if (APPEND_ONLY.indexOf(sheetName) !== -1) {
      // AuditLogs already includes timestamp; only add createdBy/at style?
      // For traceability we still stamp created* on all rows.
      return domain;
    }
    return domain.concat(AUDIT_COLUMNS);
  }

  /**
   * Create the primary spreadsheet and all 18 sheets with headers.
   * @returns {string} the spreadsheet ID (also logged).
   */
  function setupSpreadsheet() {
    const ss = SpreadsheetApp.create(Config.COMPANY_NAME + ' ERP — Database');
    const id = ss.getId();

    // Delete the default "Sheet1"
    const defaultSheet = ss.getSheetByName('Sheet1');

    Object.keys(SCHEMA).forEach(function (name) {
      const sheet = ss.insertSheet(name);
      const headers = columnsFor(name);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#f1f3f5');
      sheet.autoResizeColumns(1, headers.length);
    });

    if (defaultSheet) ss.deleteSheet(defaultSheet);

    console.log('==========================================================');
    console.log('SPREADSHEET CREATED');
    console.log('URL: ' + ss.getUrl());
    console.log('ID:  ' + id);
    console.log('==========================================================');
    console.log('Next: paste this ID into src/00-config/Config.gs');
    console.log("        Config.SPREADSHEET_ID = '" + id + "';");
    console.log('==========================================================');
    return id;
  }

  /**
   * Create the root Drive folder with the standard subfolder layout.
   * @returns {string} the folder ID (also logged).
   */
  function setupDriveRoot() {
    const root = DriveApp.createFolder(Config.COMPANY_NAME + ' ERP — Files');
    root.createFolder('projects');
    root.createFolder('clients');
    root.createFolder('employees');
    root.createFolder('backups');
    const id = root.getId();

    console.log('==========================================================');
    console.log('DRIVE ROOT FOLDER CREATED');
    console.log('URL: ' + root.getUrl());
    console.log('ID:  ' + id);
    console.log('==========================================================');
    console.log('Next: paste this ID into src/00-config/Config.gs');
    console.log("        Config.DRIVE_ROOT_FOLDER_ID = '" + id + "';");
    console.log('==========================================================');
    return id;
  }

  /**
   * Store the password pepper and any other script properties. Run this
   * once. The pepper is generated for you if not provided; save it
   * somewhere safe (e.g. a password manager) — losing it invalidates every
   * stored password hash.
   *
   * @param {{pepper?: string, env?: string}=} opts
   */
  function setupScriptProperties(opts) {
    const props = PropertiesService.getScriptProperties();
    let pepper = opts && opts.pepper;
    if (!pepper) {
      const uuid1 = Utilities.getUuid().replace(/-/g, '');
      const uuid2 = Utilities.getUuid().replace(/-/g, '');
      pepper = uuid1 + uuid2;
      console.log('Generated new PASSWORD_PEPPER: ' + pepper);
      console.log('SAVE THIS SOMEWHERE SAFE. It cannot be recovered later.');
    }
    props.setProperty('PASSWORD_PEPPER', pepper);
    props.setProperty('ENV', (opts && opts.env) || 'dev');
    console.log('Script properties set. PASSWORD_PEPPER length=' + pepper.length);
  }

  // ---------- Seeding ----------

  function _findByCode(sheetName, code) {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(sheetName);
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 2) return null;
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const codeIdx = headers.indexOf('code');
    const idIdx = headers.indexOf('id');
    if (codeIdx === -1 || idIdx === -1) return null;
    const values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    for (let i = 0; i < values.length; i++) {
      if (values[i][codeIdx] === code) return values[i][idIdx];
    }
    return null;
  }

  function seedRoles() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.ROLES);
    const rolesDef = [
      { code: 'ADMIN', name: 'Administrator', description: 'Full system access' },
      { code: 'DIRECTOR', name: 'Head of Operations', description: 'Executive read + high-value approvals (previously labelled "Director"; code kept for backward compatibility)' },
      { code: 'FINANCE', name: 'Finance', description: 'Budget, expense, payment operations' },
      { code: 'PM', name: 'Manager On-site', description: 'Manage own projects and teams (previously labelled "Project Manager"; code kept as PM)' },
      { code: 'OM', name: 'Lead Operation Manager', description: 'Cross-project oversight (previously labelled "Operation Manager"; code kept as OM)' },
      { code: 'SUPERVISOR', name: 'Site Supervisor', description: 'Field / on-site supervision' },
      { code: 'EMPLOYEE', name: 'Employee', description: 'View own assignments' },
      // Phase 3c-α — Client Portal role. Belongs to an external tenant
      // (a Clients row), not to staff.
      { code: 'CLIENT', name: 'Client', description: 'External client-portal user (read-only own tenant)' },
    ];
    const now = DateUtil.nowIso();
    const created = [];
    rolesDef.forEach(function (r) {
      if (_findByCode(SHEETS.ROLES, r.code)) return;
      const id = IdGenerator.generate(ID_PREFIX.ROLE);
      sheet.appendRow([
        id, r.code, r.name, r.description, true,
        now, 'system', now, 'system', false,
      ]);
      created.push(r.code);
    });
    console.log('Roles seeded: ' + created.join(', ') || '(no new roles)');
    return { created: created.length };
  }

  /**
   * Sync display `name` + `description` for existing Roles rows from the
   * current seed definitions above. Existing role IDs, codes, and every
   * downstream reference (Users.roleId, Permissions.roleId) are left
   * untouched — this is a display-only refresh.
   *
   * Run this once after changing a role's `name` in seedRoles(). Idempotent.
   * Example: renaming DIRECTOR → "Head of Operations" without disturbing
   * the code the RBAC engine keys on.
   */
  function syncRoleDisplayLabels() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.ROLES);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return { updated: 0, skipped: [] };
    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const codeIdx = headers.indexOf('code');
    const nameIdx = headers.indexOf('name');
    const descIdx = headers.indexOf('description');
    const updatedAtIdx = headers.indexOf('updatedAt');
    const updatedByIdx = headers.indexOf('updatedBy');
    if (codeIdx === -1 || nameIdx === -1) {
      throw new Error('Roles sheet missing required columns.');
    }
    const rolesDef = {
      ADMIN:      { name: 'Administrator',    description: 'Full system access' },
      DIRECTOR:   { name: 'Head of Operations', description: 'Executive read + high-value approvals (previously labelled "Director"; code kept for backward compatibility)' },
      FINANCE:    { name: 'Finance',          description: 'Budget, expense, payment operations' },
      PM:         { name: 'Manager On-site',        description: 'Manage own projects and teams (previously labelled "Project Manager"; code kept as PM)' },
      OM:         { name: 'Lead Operation Manager', description: 'Cross-project oversight (previously labelled "Operation Manager"; code kept as OM)' },
      SUPERVISOR: { name: 'Site Supervisor',  description: 'Field / on-site supervision' },
      EMPLOYEE:   { name: 'Employee',         description: 'View own assignments' },
      CLIENT:     { name: 'Client',           description: 'External client-portal user (read-only own tenant)' },
    };
    const values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    const now = DateUtil.nowIso();
    const updated = [];
    values.forEach(function (row, i) {
      const code = row[codeIdx];
      const def = rolesDef[code];
      if (!def) return;
      let changed = false;
      if (row[nameIdx] !== def.name) {
        sheet.getRange(2 + i, nameIdx + 1).setValue(def.name);
        changed = true;
      }
      if (descIdx !== -1 && def.description && row[descIdx] !== def.description) {
        sheet.getRange(2 + i, descIdx + 1).setValue(def.description);
        changed = true;
      }
      if (changed) {
        if (updatedAtIdx !== -1) sheet.getRange(2 + i, updatedAtIdx + 1).setValue(now);
        if (updatedByIdx !== -1) sheet.getRange(2 + i, updatedByIdx + 1).setValue('system');
        updated.push(code);
      }
    });
    try { CacheHelper && CacheHelper.flush && CacheHelper.flush(); } catch (_e) { /* noop */ }
    console.log('syncRoleDisplayLabels: ' + JSON.stringify({ updated: updated }));
    return { updated: updated.length, codes: updated };
  }

  function seedPermissions() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.PERMISSIONS);
    const now = DateUtil.nowIso();
    // Clear any existing permissions (idempotent full replace).
    // deleteRows() throws "not possible to delete all non-frozen rows"
    // when the sheet has maxRows == lastRow with no frozen header
    // (typical for freshly-migrated sheets). Fall back to clearContent
    // in that case — same end-state, just doesn't compact the grid.
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const lastCol = Math.max(1, sheet.getLastColumn());
      try {
        sheet.deleteRows(2, lastRow - 1);
      } catch (_e) {
        sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
      }
    }

    const roleCodeToId = {};
    ['ADMIN', 'DIRECTOR', 'FINANCE', 'PM', 'OM', 'SUPERVISOR', 'EMPLOYEE', 'CLIENT'].forEach(function (code) {
      roleCodeToId[code] = _findByCode(SHEETS.ROLES, code);
    });

    const rows = [];
    flattenPermissionMatrix().forEach(function (p) {
      const roleId = roleCodeToId[p.roleCode];
      if (!roleId) return;
      rows.push([
        IdGenerator.generate(ID_PREFIX.PERM),
        roleId, p.resource, p.action, p.scope,
        now, 'system', now, 'system', false,
      ]);
    });
    if (rows.length) {
      // Force flush to make getLastRow() reflect the clearContent
      // fallback above; without this, the insert can double-count
      // ghosted rows on a shared spreadsheet.
      SpreadsheetApp.flush();
      const startRow = Math.max(2, sheet.getLastRow() + 1);
      sheet.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);
    }
    console.log('Permissions seeded: ' + rows.length + ' rows.');
    return { created: rows.length };
  }

  function seedDepartments() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.DEPARTMENTS);
    const departments = [
      { code: 'EXEC', name: 'Executive', description: 'Directors and executive leadership' },
      { code: 'FINANCE', name: 'Finance', description: 'Accounting, budgeting, and treasury' },
      { code: 'ENG', name: 'Engineering', description: 'Software and systems engineering' },
      { code: 'PM', name: 'Project Management', description: 'Project managers and coordinators' },
      { code: 'OPS', name: 'Operations', description: 'Operational excellence and field ops' },
      { code: 'HR', name: 'Human Resources', description: 'People operations, recruiting, training' },
      { code: 'SALES', name: 'Sales & Marketing', description: 'Business development and marketing' },
    ];
    const now = DateUtil.nowIso();
    const created = [];
    departments.forEach(function (d) {
      if (_findByCode(SHEETS.DEPARTMENTS, d.code)) return;
      sheet.appendRow([
        IdGenerator.generate(ID_PREFIX.DEPARTMENT),
        d.code, d.name, '',
        now, 'system', now, 'system', false,
      ]);
      created.push(d.code);
    });
    console.log('Departments seeded: ' + (created.join(', ') || '(no new departments)'));
  }

  function seedPositions() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.POSITIONS);
    const positions = [
      { code: 'DIRECTOR', name: 'Director', level: 'Executive' },
      { code: 'FIN_MGR', name: 'Finance Manager', level: 'Head' },
      { code: 'FIN_STAFF', name: 'Finance Staff', level: 'Mid' },
      { code: 'PM_LEAD', name: 'Lead Project Manager', level: 'Lead' },
      { code: 'PM', name: 'Project Manager', level: 'Senior' },
      { code: 'OM', name: 'Operation Manager', level: 'Senior' },
      { code: 'SUPERVISOR', name: 'Site Supervisor', level: 'Mid' },
      { code: 'SR_ENG', name: 'Senior Engineer', level: 'Senior' },
      { code: 'ENG', name: 'Engineer', level: 'Mid' },
      { code: 'JR_ENG', name: 'Junior Engineer', level: 'Junior' },
      { code: 'DEVOPS', name: 'DevOps Engineer', level: 'Senior' },
      { code: 'QA', name: 'QA Engineer', level: 'Mid' },
      { code: 'DESIGNER', name: 'UI/UX Designer', level: 'Mid' },
      { code: 'HR_MGR', name: 'HR Manager', level: 'Head' },
      { code: 'ADMIN_STAFF', name: 'Admin Staff', level: 'Junior' },
    ];
    const now = DateUtil.nowIso();
    const created = [];
    positions.forEach(function (p) {
      if (_findByCode(SHEETS.POSITIONS, p.code)) return;
      sheet.appendRow([
        IdGenerator.generate(ID_PREFIX.POSITION),
        p.code, p.name, p.level,
        now, 'system', now, 'system', false,
      ]);
      created.push(p.code);
    });
    console.log('Positions seeded: ' + (created.join(', ') || '(no new positions)'));
  }

  function seedBudgetCategories() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.BUDGET_CATEGORIES);
    const cats = [
      { code: 'SALARY', name: 'Salary & Contractor', description: 'Team salaries and contractor fees' },
      { code: 'TOOLS', name: 'Tools & Software', description: 'Licences, SaaS, IDE, plugins' },
      { code: 'CLOUD', name: 'Cloud & Infrastructure', description: 'AWS, GCP, hosting, CDN' },
      { code: 'TRAVEL', name: 'Travel', description: 'Client visits, offsites' },
      { code: 'MARKETING', name: 'Marketing', description: 'Campaigns, materials' },
      { code: 'TRAINING', name: 'Training', description: 'Courses, certifications, books' },
      { code: 'EQUIPMENT', name: 'Equipment', description: 'Hardware, laptops, peripherals' },
      { code: 'CONTINGENCY', name: 'Contingency', description: 'Unplanned expenses buffer' },
      { code: 'OTHER', name: 'Other', description: 'Miscellaneous' },
    ];
    const now = DateUtil.nowIso();
    const created = [];
    cats.forEach(function (c) {
      if (_findByCode(SHEETS.BUDGET_CATEGORIES, c.code)) return;
      sheet.appendRow([
        IdGenerator.generate(ID_PREFIX.BUDGET_CATEGORY),
        c.code, c.name, c.description, true,
        now, 'system', now, 'system', false,
      ]);
      created.push(c.code);
    });
    console.log('BudgetCategories seeded: ' + created.join(', ') || '(no new categories)');
  }

  /**
   * Seed "starter" saved filters (Phase 2g).
   *
   * These rows live in `SavedFilters` with `isSystem = true` and
   * `shareScope = 'org'` so every user sees them in their sidebar. The
   * seeded set covers the five most common on-boarding tasks per
   * resource: "My drafts", "Pending my approval", "This month",
   * "Recently paid", etc.
   *
   * Idempotent: keyed off (name, resource). If a filter with the same
   * (name, resource) already exists, we skip; we never mutate an
   * existing row here so administrators can safely tweak or delete
   * starter filters in the sheet without them coming back on next
   * install. To *reset* starters, delete them and re-run this function.
   */
  function seedSavedFilters() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.SAVED_FILTERS);
    if (!sheet) {
      console.log('SavedFilters sheet missing — run migrateSavedFilters() first.');
      return { created: 0 };
    }

    const starters = [
      // Expenses
      { resource: 'expense', name: 'My drafts', description: 'Draft expenses I have not yet submitted.',
        filter: { combinator: 'AND', conditions: [{ field: 'status', operator: 'eq', value: 'Draft' }] } },
      { resource: 'expense', name: 'Awaiting approval', description: 'Expenses moving through the chain.',
        filter: { combinator: 'AND', conditions: [{ field: 'status', operator: 'in', value: ['PendingPM', 'PendingFinance', 'PendingDirector'] }] } },
      { resource: 'expense', name: 'Paid this month',
        filter: { combinator: 'AND', conditions: [
          { field: 'status', operator: 'eq', value: 'Paid' },
          { field: 'expenseDate', operator: 'dateWithin', value: 'THIS_MONTH' },
        ] } },

      // Cash advances
      { resource: 'cashAdvance', name: 'Awaiting approval',
        filter: { combinator: 'AND', conditions: [{ field: 'status', operator: 'in', value: ['PendingPM', 'PendingFinance', 'PendingDirector'] }] } },
      { resource: 'cashAdvance', name: 'Disbursed & pending settlement',
        filter: { combinator: 'AND', conditions: [{ field: 'status', operator: 'in', value: ['Disbursed', 'PendingSettlement'] }] } },

      // Budget requests
      { resource: 'budgetRequest', name: 'Awaiting approval',
        filter: { combinator: 'AND', conditions: [{ field: 'status', operator: 'in', value: ['PendingPM', 'PendingFinance', 'PendingDirector'] }] } },
      { resource: 'budgetRequest', name: 'Applied this quarter',
        filter: { combinator: 'AND', conditions: [
          { field: 'status', operator: 'eq', value: 'Applied' },
          { field: 'appliedAt', operator: 'dateWithin', value: 'THIS_QUARTER' },
        ] } },

      // Projects
      { resource: 'project', name: 'Active projects',
        filter: { combinator: 'AND', conditions: [{ field: 'status', operator: 'eq', value: 'Active' }] } },
      { resource: 'project', name: 'Critical or high priority',
        filter: { combinator: 'AND', conditions: [{ field: 'priority', operator: 'in', value: ['Critical', 'High'] }] } },

      // Employees
      { resource: 'employee', name: 'Available now',
        filter: { combinator: 'AND', conditions: [
          { field: 'availabilityStatus', operator: 'eq', value: 'Available' },
          { field: 'employmentStatus', operator: 'eq', value: 'Active' },
        ] } },
    ];

    const now = DateUtil.nowIso();
    let created = 0;

    // Load existing (name, resource) pairs once for idempotency.
    const existing = {};
    if (sheet.getLastRow() > 1) {
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      const iName = headers.indexOf('name');
      const iRes = headers.indexOf('resource');
      const iSys = headers.indexOf('isSystem');
      if (iName >= 0 && iRes >= 0) {
        const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
        rows.forEach(function (r) {
          if (iSys >= 0 && r[iSys] !== true && r[iSys] !== 'true') return;
          existing[r[iRes] + '::' + r[iName]] = true;
        });
      }
    }

    starters.forEach(function (s) {
      const key = s.resource + '::' + s.name;
      if (existing[key]) return;
      const id = IdGenerator.generate(ID_PREFIX.SAVED_FILTER);
      sheet.appendRow([
        id,
        'system',                    // userId
        s.resource,
        s.name,
        s.description || '',
        JSON.stringify(s.filter),
        'org',                       // shareScope
        false,                       // isDefault
        true,                        // isSystem
        0,                           // sortOrder
        '',                          // lastUsedAt
        0,                           // useCount
        now, 'system', now, 'system', false,
      ]);
      created++;
    });

    console.log('SavedFilters starter set: ' + created + ' new (starters covered: ' + starters.length + ').');
    return { created: created };
  }

  function seedDefaultAdmin() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const userSheet = ss.getSheetByName(SHEETS.USERS);
    const now = DateUtil.nowIso();

    // Check if any admin already exists (idempotency)
    const lastRow = userSheet.getLastRow();
    const lastCol = userSheet.getLastColumn();
    if (lastRow > 1) {
      const values = userSheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
      const headers = userSheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const emailIdx = headers.indexOf('email');
      for (let i = 0; i < values.length; i++) {
        if (values[i][emailIdx] === Config.SUPPORT_EMAIL) {
          console.log('Default admin already exists: ' + Config.SUPPORT_EMAIL);
          return;
        }
      }
    }

    const adminRoleId = _findByCode(SHEETS.ROLES, 'ADMIN');
    if (!adminRoleId) {
      throw new Error('ADMIN role not found. Run seedRoles() first.');
    }

    const tempPassword = _generateTempPassword();
    const passwordHash = Hasher.hash(tempPassword);
    userSheet.appendRow([
      IdGenerator.generate(ID_PREFIX.USER),
      Config.SUPPORT_EMAIL,
      passwordHash,
      adminRoleId,
      '', // employeeId (admin has no employee record initially)
      USER_STATUS.ACTIVE,
      '', // lastLoginAt
      0, // failedLoginCount
      '', // passwordResetToken
      '', // passwordResetExpiry
      now, 'system', now, 'system', false,
    ]);

    console.log('==========================================================');
    console.log('DEFAULT ADMIN CREATED');
    console.log('Email:    ' + Config.SUPPORT_EMAIL);
    console.log('Password: ' + tempPassword);
    console.log('==========================================================');
    console.log('CHANGE THIS PASSWORD IMMEDIATELY AFTER FIRST LOGIN.');
    console.log('==========================================================');
  }

  function _generateTempPassword() {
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

  function seedAll() {
    if (!Config.SPREADSHEET_ID || Config.SPREADSHEET_ID.indexOf('REPLACE_') === 0) {
      throw new Error(
        'Config.SPREADSHEET_ID not set. Run setupSpreadsheet() and paste the ID into Config.gs.'
      );
    }

    // Belt-and-braces: run every idempotent migration first so that a
    // workspace created against an earlier phase catches up to the
    // current schema before any seed helper touches those sheets.
    try {
      migrateAll();
    } catch (e) {
      console.log('migrateAll during seedAll failed: ' + String(e));
    }

    seedRoles();
    seedPermissions();
    seedDepartments();
    seedPositions();
    seedBudgetCategories();
    seedDefaultAdmin();

    try {
      seedSavedFilters();
    } catch (e) {
      console.log('Skipping seedSavedFilters: ' + String(e));
    }
    console.log('----------------------------------------------------------');
    console.log('SEED COMPLETE. Deploy the Web App and log in with the admin.');
    console.log('----------------------------------------------------------');
  }

  // -------------------------------------------------------------------------
  // Migration: add `maCode` (Mata Anggaran) column to BudgetDetails and
  // backfill any existing rows. Idempotent — safe to run multiple times.
  //
  // Assignment rule (matches BudgetService._assignMaCodes):
  //   MA codes are stable per (project, category). Every distinct
  //   category on a project gets its own MA-01 / MA-02 / … sequence.
  //   The same category across multiple fiscal years shares the same MA.
  // -------------------------------------------------------------------------

  function migrateBudgetAddMaCode() {
    // Guard against a live app session writing to BudgetDetails while we
    // migrate. Wait up to 30 s for the script lock before giving up.
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(30 * 1000);
    } catch (e) {
      throw new Error(
        'Could not acquire script lock — another operation is holding it. ' +
        'Close any open browser sessions of the app and try again.'
      );
    }

    try {
      return _migrateBudgetAddMaCodeLocked();
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* best effort */ }
    }
  }

  function _migrateBudgetAddMaCodeLocked() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEETS.BUDGET_DETAILS);
    if (!sheet) {
      console.log('BudgetDetails sheet missing — run setupSpreadsheet() first.');
      return { addedColumn: false, backfilledRows: 0 };
    }

    let lastCol = sheet.getLastColumn();
    let headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    let maCol = headers.indexOf('maCode') + 1; // 1-based
    let addedColumn = false;

    if (maCol === 0) {
      // Insert BEFORE the audit block ("createdAt" onwards) so the audit
      // trail stays trailing. If audit columns don't exist yet, append.
      let insertBefore = headers.indexOf('createdAt') + 1;
      if (insertBefore === 0) insertBefore = lastCol + 1;
      sheet.insertColumnBefore(insertBefore);
      sheet.getRange(1, insertBefore).setValue('maCode');
      maCol = insertBefore;
      addedColumn = true;
      // Refresh cached values after the structural change.
      lastCol = sheet.getLastColumn();
      headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
      console.log('BudgetDetails: added "maCode" column at position ' + maCol + '.');
    }

    const lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      console.log('BudgetDetails empty — nothing to backfill.');
      return { addedColumn: addedColumn, backfilledRows: 0 };
    }

    const idIdx = headers.indexOf('id');
    const budgetIdIdx = headers.indexOf('budgetId');
    const categoryIdIdx = headers.indexOf('categoryId');
    const maIdx = headers.indexOf('maCode');
    const deletedIdx = headers.indexOf('isDeleted');

    if (idIdx < 0 || budgetIdIdx < 0 || categoryIdIdx < 0 || maIdx < 0) {
      console.warn('BudgetDetails: missing expected columns; aborting backfill.');
      return { addedColumn: addedColumn, backfilledRows: 0 };
    }

    // ONE batch read of every detail row.
    const values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();

    // Build budget → project map so we can group detail rows by project.
    const budgetSheet = ss.getSheetByName(SHEETS.BUDGETS);
    const budgetToProject = {};
    if (budgetSheet && budgetSheet.getLastRow() > 1) {
      const bLastCol = budgetSheet.getLastColumn();
      const bHeaders = budgetSheet.getRange(1, 1, 1, bLastCol).getValues()[0].map(String);
      const bIdIdx = bHeaders.indexOf('id');
      const bProjectIdx = bHeaders.indexOf('projectId');
      if (bIdIdx >= 0 && bProjectIdx >= 0) {
        const bVals = budgetSheet.getRange(2, 1, budgetSheet.getLastRow() - 1, bLastCol).getValues();
        bVals.forEach(function (bRow) {
          const bid = bRow[bIdIdx];
          if (bid) budgetToProject[bid] = bRow[bProjectIdx];
        });
      }
    }

    // Group active detail rows by projectId → collect indices into `values`.
    const byProject = {};
    values.forEach(function (row, i) {
      if (deletedIdx >= 0 && row[deletedIdx] === true) return;
      const rid = row[idIdx];
      if (!rid) return;
      const bid = row[budgetIdIdx];
      const projectId = budgetToProject[bid];
      if (!projectId) return;
      if (!byProject[projectId]) byProject[projectId] = [];
      byProject[projectId].push({
        arrayIndex: i, // index into `values`
        categoryId: row[categoryIdIdx],
        existingMa: row[maIdx],
      });
    });

    const MA_RE = /^MA-(\d+)$/;

    // Assign MA codes into `values` in-memory. We do NOT write to the sheet
    // inside this loop — everything lands in a single setValues() batch
    // below so we never trigger a Sheets service timeout.
    Object.keys(byProject).forEach(function (projectId) {
      const rows = byProject[projectId];
      const byCategory = {};
      let maxSeq = 0;

      // First pass: reuse existing MA codes when already assigned.
      rows.forEach(function (r) {
        const m = MA_RE.exec(String(r.existingMa || ''));
        if (m) {
          const seq = Number(m[1]);
          if (seq > maxSeq) maxSeq = seq;
          if (!byCategory[r.categoryId]) byCategory[r.categoryId] = r.existingMa;
        }
      });

      // Fresh assignments follow **sheet row order** — the order the user
      // (or seed) actually added the categories. This matches how
      // Indonesian budget reports are laid out (SALARY on top → MA-01,
      // contingency near the bottom → higher MA) and stays stable across
      // repeated migration runs because sheet order is stable.
      rows.filter(function (r) {
        return !byCategory[r.categoryId] && !MA_RE.exec(String(r.existingMa || ''));
      }).sort(function (a, b) {
        return a.arrayIndex - b.arrayIndex;
      }).forEach(function (r) {
        if (byCategory[r.categoryId]) return; // covered by a sibling row
        maxSeq += 1;
        byCategory[r.categoryId] = 'MA-' + (maxSeq < 10 ? '0' + maxSeq : String(maxSeq));
      });

      // Apply resolved codes back into `values`.
      rows.forEach(function (r) {
        const target = byCategory[r.categoryId];
        if (target) values[r.arrayIndex][maIdx] = target;
      });
    });

    // Count actual changes so the log tells the truth.
    const originalMas = sheet.getRange(2, maIdx + 1, values.length, 1).getValues();
    let changed = 0;
    for (let i = 0; i < values.length; i++) {
      if (String(originalMas[i][0] || '') !== String(values[i][maIdx] || '')) changed++;
    }

    // SINGLE batch write of the entire MA column. This is the whole point
    // of the refactor — one setValues() call scales linearly with row count
    // and never hits the per-cell timeout.
    const maColumn = values.map(function (row) { return [row[maIdx] || '']; });
    sheet.getRange(2, maIdx + 1, maColumn.length, 1).setValues(maColumn);

    console.log('BudgetDetails: backfilled ' + changed + ' row(s) with MA codes (single batch write).');
    return { addedColumn: addedColumn, backfilledRows: changed };
  }

  // -------------------------------------------------------------------------
  // Migration: create the Phase 1e-β1 Expense sheets (Expenses +
  // ExpenseAttachments) on an existing database. Idempotent.
  //
  // Handles three cases:
  //   1. Neither sheet exists → creates both with the current schema headers
  //   2. Expenses exists with an old (pre-β1) schema → appends any missing
  //      columns to the end of the header row so BaseRepository can read/write
  //      new fields. Existing rows keep their data intact.
  //   3. Both sheets exist and up-to-date → no-op, safe to re-run
  // -------------------------------------------------------------------------

  function migrateExpenseSheets() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { created: [], addedColumns: {} };

    function ensureSheet(name) {
      let sheet = ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
        const headers = columnsFor(name);
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
        sheet.setFrozenRows(1);
        sheet.getRange(1, 1, 1, headers.length)
          .setFontWeight('bold')
          .setBackground('#f1f3f5');
        try { sheet.autoResizeColumns(1, headers.length); } catch (_e) { /* ignore */ }
        result.created.push(name);
        return sheet;
      }
      return sheet;
    }

    function reconcileColumns(sheet, name) {
      const expected = columnsFor(name);
      const lastCol = sheet.getLastColumn() || 1;
      const existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
      const existingSet = {};
      existing.forEach(function (h) { existingSet[h] = true; });

      const missing = expected.filter(function (h) { return !existingSet[h]; });
      if (!missing.length) return;

      // Append missing columns at the far right so existing data isn't shifted.
      const startCol = lastCol + 1;
      sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
      sheet.getRange(1, startCol, 1, missing.length)
        .setFontWeight('bold')
        .setBackground('#f1f3f5');
      result.addedColumns[name] = missing;
    }

    const expenses = ensureSheet(SHEETS.EXPENSES);
    reconcileColumns(expenses, SHEETS.EXPENSES);

    const attachments = ensureSheet(SHEETS.EXPENSE_ATTACHMENTS);
    reconcileColumns(attachments, SHEETS.EXPENSE_ATTACHMENTS);

    console.log('Expense sheets migration:');
    console.log('  created: ' + (result.created.join(', ') || '(none)'));
    Object.keys(result.addedColumns).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.addedColumns[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateApprovalChain — Phase 1e-β2 retrofit
  //
  // Populates the `approvalChain` column for in-flight rows on Budgets +
  // Expenses so the multi-step engine has real data to walk. Idempotent:
  // rows that already have a chain (β2-native) or that are terminal
  // (Approved/Rejected/Paid, i.e. no longer in-chain) are left alone.
  //
  // Behavior:
  //   Expenses:
  //     status='Submitted', no chain →
  //       build a chain matching the row's current amount (β1's
  //       single-step Finance is captured as the whole chain by design;
  //       β2's builder may add PM + Director if amount is above threshold).
  //       Also normalize status to PendingPM/Finance/Director to match.
  //   Budgets:
  //     status='Submitted', no chain →
  //       build a chain matching totalPlanned (Finance-only or
  //       Finance+Director). Budget status stays 'Submitted' — the chain
  //       carries which step is currently active.
  //
  // Existing Approved budgets/expenses are GRANDFATHERED — we don't
  // re-approve them, we don't create backfilled chains, they remain
  // exactly as they were.
  // -------------------------------------------------------------------------

  function migrateApprovalChain() {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(60 * 1000)) {
      throw ConflictError('migrateApprovalChain', 'Another migration is already running.');
    }
    try {
      return _migrateApprovalChainLocked();
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* ignore */ }
    }
  }

  function _migrateApprovalChainLocked() {
    const result = { expensesUpdated: 0, budgetsUpdated: 0, skipped: 0, columnsAdded: {} };
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);

    // Reconcile missing columns first so both sheets have `approvalChain`
    // available before we try to write to it. Idempotent — silently
    // skips sheets that already have every expected column.
    _ensureColumns(ss, SHEETS.BUDGETS, ['approvalChain'], result);
    _ensureColumns(ss, SHEETS.EXPENSES, ['approvalChain'], result);

    // --- Expenses -----------------------------------------------------------
    const expSheet = ss.getSheetByName(SHEETS.EXPENSES);
    if (expSheet && expSheet.getLastRow() > 1) {
      const headers = expSheet.getRange(1, 1, 1, expSheet.getLastColumn()).getValues()[0];
      const H = _headerIndex(headers);
      const range = expSheet.getRange(2, 1, expSheet.getLastRow() - 1, headers.length);
      const values = range.getValues();
      let touched = false;

      for (let i = 0; i < values.length; i++) {
        const row = values[i];
        const status = row[H.status];
        const rawChain = H.approvalChain != null ? row[H.approvalChain] : '';
        // Only in-chain, unmigrated rows.
        if (status !== 'Submitted' || rawChain) { result.skipped++; continue; }

        const rec = {
          id: row[H.id],
          amount: Number(row[H.amount]) || 0,
          projectId: row[H.projectId],
          requesterId: row[H.requesterId],
        };
        const chain = ApprovalService.buildExpenseChain(rec, rec.requesterId || 'system');
        const newStatus = ApprovalService.statusFor(chain);

        row[H.approvalChain] = ApprovalService.serialize(chain);
        row[H.status] = newStatus;
        // If the chain skipped straight to approved (self-approval), also
        // stamp legacy approved-by so later markPaid still works.
        if (chain.terminal && chain.terminalReason === 'approved') {
          if (H.approvedBy != null) row[H.approvedBy] = rec.requesterId || '';
          if (H.approvedAt != null) row[H.approvedAt] = DateUtil.nowIso();
        }
        touched = true;
        result.expensesUpdated++;
      }
      if (touched) {
        range.setValues(values);
        // CacheService entries expire on their own; nothing else to
        // invalidate here (repositories don't hold in-process caches
        // across function invocations in Apps Script).
      }
    }

    // --- Budgets ------------------------------------------------------------
    const budSheet = ss.getSheetByName(SHEETS.BUDGETS);
    if (budSheet && budSheet.getLastRow() > 1) {
      const headers = budSheet.getRange(1, 1, 1, budSheet.getLastColumn()).getValues()[0];
      const H = _headerIndex(headers);
      const range = budSheet.getRange(2, 1, budSheet.getLastRow() - 1, headers.length);
      const values = range.getValues();
      let touched = false;

      for (let i = 0; i < values.length; i++) {
        const row = values[i];
        const status = row[H.status];
        const rawChain = H.approvalChain != null ? row[H.approvalChain] : '';
        if (status !== 'Submitted' || rawChain) { result.skipped++; continue; }

        const rec = {
          id: row[H.id],
          totalPlanned: Number(row[H.totalPlanned]) || 0,
          createdBy: H.createdBy != null ? row[H.createdBy] : '',
        };
        const chain = ApprovalService.buildBudgetChain(rec, rec.createdBy || 'system');
        // Budget status stays 'Submitted'; the chain carries the active step.
        row[H.approvalChain] = ApprovalService.serialize(chain);
        touched = true;
        result.budgetsUpdated++;
      }
      if (touched) {
        range.setValues(values);
      }
    }

    console.log('Approval-chain migration: expenses updated=' + result.expensesUpdated +
      ', budgets updated=' + result.budgetsUpdated + ', skipped=' + result.skipped);
    return result;
  }

  // -------------------------------------------------------------------------
  // Phase 1f-β2 — Notification triggers installer
  //
  // Registers two time-driven triggers on the current script:
  //   - Daily @ 07:00 → `runDailyReminders` (milestones + assignments)
  //   - Hourly       → `processEmailQueue` (send pending notif emails)
  //
  // Idempotent — checks for existing triggers targeting the same
  // handler function and skips those. Safe to re-run after
  // deployments so triggers survive script republish (Apps Script
  // preserves triggers by handler name across redeploys, but this
  // still lets us fix trigger drift without editing by hand).
  //
  // Deployment tip: whoever runs this function becomes the trigger
  // owner. Run as the same account you want appearing in the "From"
  // field of outbound emails.
  // -------------------------------------------------------------------------

  function installNotificationTriggers() {
    const installed = { created: [], skipped: [] };
    const existing = ScriptApp.getProjectTriggers();
    const byHandler = {};
    existing.forEach(function (t) {
      byHandler[t.getHandlerFunction()] = true;
    });

    if (!byHandler['runDailyReminders']) {
      ScriptApp.newTrigger('runDailyReminders')
        .timeBased()
        .atHour(7)
        .everyDays(1)
        .create();
      installed.created.push('runDailyReminders (daily @ 07:00)');
    } else {
      installed.skipped.push('runDailyReminders (already installed)');
    }

    if (!byHandler['processEmailQueue']) {
      ScriptApp.newTrigger('processEmailQueue')
        .timeBased()
        .everyHours(1)
        .create();
      installed.created.push('processEmailQueue (hourly)');
    } else {
      installed.skipped.push('processEmailQueue (already installed)');
    }

    console.log('installNotificationTriggers: ' + JSON.stringify(installed));
    return installed;
  }

  /**
   * Sibling of the installer: removes both notification triggers.
   * Useful when moving a deployment between accounts or when
   * dropping the whole notification subsystem for a test run.
   */
  function uninstallNotificationTriggers() {
    const targets = { runDailyReminders: true, processEmailQueue: true };
    const removed = [];
    ScriptApp.getProjectTriggers().forEach(function (t) {
      const fn = t.getHandlerFunction();
      if (targets[fn]) {
        ScriptApp.deleteTrigger(t);
        removed.push(fn);
      }
    });
    console.log('uninstallNotificationTriggers: ' + JSON.stringify(removed));
    return { removed: removed };
  }

  // -------------------------------------------------------------------------
  // Phase 1g-α — Backup trigger installer
  //
  // Registers a daily @ 02:00 trigger for runDailyBackup(). Idempotent —
  // checks for existing triggers by handler name. Run as the account
  // that OWNS the spreadsheet (or has Editor access to the Drive root).
  // -------------------------------------------------------------------------

  function installBackupTrigger() {
    const installed = { created: [], skipped: [] };
    const existing = ScriptApp.getProjectTriggers();
    const already = existing.some(function (t) {
      return t.getHandlerFunction() === 'runDailyBackup';
    });
    if (already) {
      installed.skipped.push('runDailyBackup (already installed)');
    } else {
      ScriptApp.newTrigger('runDailyBackup')
        .timeBased()
        .atHour(2)
        .everyDays(1)
        .create();
      installed.created.push('runDailyBackup (daily @ 02:00)');
    }
    console.log('installBackupTrigger: ' + JSON.stringify(installed));
    return installed;
  }

  function uninstallBackupTrigger() {
    const removed = [];
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'runDailyBackup') {
        ScriptApp.deleteTrigger(t);
        removed.push('runDailyBackup');
      }
    });
    console.log('uninstallBackupTrigger: ' + JSON.stringify(removed));
    return { removed: removed };
  }

  // -------------------------------------------------------------------------
  // Phase 3h — Issue escalation ladder trigger
  //
  // Schedules `runIssueEscalationSweep` every N minutes (default 15).
  // The sweep worker looks at every Open issue whose SLA deadline has
  // passed and promotes it one rung up the ladder
  // (Supervisor → PM → OM → Director).
  //
  // Idempotent — checks for an existing trigger by handler name.
  //
  // Run after `clasp push` from the Apps Script editor:
  //   installIssueEscalationTrigger()
  //
  // To pause the feature: either set
  //   Config.ISSUE.ESCALATION.ENABLED = false (worker no-ops), or
  //   uninstallIssueEscalationTrigger() to remove the schedule entirely.
  // -------------------------------------------------------------------------

  function installIssueEscalationTrigger() {
    const installed = { created: [], skipped: [] };
    const already = ScriptApp.getProjectTriggers().some(function (t) {
      return t.getHandlerFunction() === 'runIssueEscalationSweep';
    });
    if (already) {
      installed.skipped.push('runIssueEscalationSweep (already installed)');
    } else {
      const mins = (Config.ISSUE && Config.ISSUE.ESCALATION
        && Config.ISSUE.ESCALATION.SWEEP_MINUTES) || 15;
      // Apps Script only accepts specific interval buckets for
      // .everyMinutes(): 1, 5, 10, 15, 30. Snap to nearest allowed.
      const allowed = [1, 5, 10, 15, 30];
      let snap = allowed[0];
      allowed.forEach(function (v) { if (v <= mins) snap = v; });
      ScriptApp.newTrigger('runIssueEscalationSweep')
        .timeBased()
        .everyMinutes(snap)
        .create();
      installed.created.push('runIssueEscalationSweep (every ' + snap + 'm)');
    }
    console.log('installIssueEscalationTrigger: ' + JSON.stringify(installed));
    return installed;
  }

  function uninstallIssueEscalationTrigger() {
    const removed = [];
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'runIssueEscalationSweep') {
        ScriptApp.deleteTrigger(t);
        removed.push('runIssueEscalationSweep');
      }
    });
    console.log('uninstallIssueEscalationTrigger: ' + JSON.stringify(removed));
    return { removed: removed };
  }

  /**
   * Phase 3k — daily 08:00 sweep that emails settlement SLA reminders
   * for Field Ops CAs. Runs `runCashAdvanceSettlementReminderSweep`
   * once per day; the sweep is idempotent per CA × offset so
   * re-running doesn't produce duplicate emails.
   */
  function installSettlementReminderTrigger() {
    const installed = { created: [], skipped: [] };
    const already = ScriptApp.getProjectTriggers().some(function (t) {
      return t.getHandlerFunction() === 'runCashAdvanceSettlementReminderSweep';
    });
    if (already) {
      installed.skipped.push('runCashAdvanceSettlementReminderSweep (already installed)');
    } else {
      ScriptApp.newTrigger('runCashAdvanceSettlementReminderSweep')
        .timeBased()
        .atHour(8) // 08:00 local (Apps Script uses script timezone)
        .everyDays(1)
        .create();
      installed.created.push('runCashAdvanceSettlementReminderSweep (daily 08:00)');
    }
    console.log('installSettlementReminderTrigger: ' + JSON.stringify(installed));
    return installed;
  }

  function uninstallSettlementReminderTrigger() {
    const removed = [];
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'runCashAdvanceSettlementReminderSweep') {
        ScriptApp.deleteTrigger(t);
        removed.push('runCashAdvanceSettlementReminderSweep');
      }
    });
    console.log('uninstallSettlementReminderTrigger: ' + JSON.stringify(removed));
    return { removed: removed };
  }

  // -------------------------------------------------------------------------
  // Phase 1f-β1 migration
  //
  // Ensures the Notifications sheet exists (older installs stubbed it with
  // 9 columns; β1 uses 15) and adds any missing columns. Idempotent —
  // safe to re-run any number of times.
  //
  // Note: existing rows in an older schema keep their values; the newly
  // added columns are simply left blank, which the Bell renders as
  // "unknown type / no link" gracefully.
  // -------------------------------------------------------------------------

  function migrateNotifications() {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30 * 1000)) {
      throw ConflictError('migrateNotifications', 'Another migration is already running.');
    }
    try {
      const result = { columnsAdded: {}, sheetsCreated: [] };
      const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);

      _ensureSheet(ss, SHEETS.NOTIFICATIONS, [
        'type', 'relatedType', 'relatedId',
        'emailStatus', 'emailAttempts', 'emailSentAt', 'emailError',
      ], result);
      _ensureSheet(ss, SHEETS.USER_PREFERENCES, [], result);

      console.log('Notifications migration: sheets created=' +
        JSON.stringify(result.sheetsCreated) +
        ', columns added=' + JSON.stringify(result.columnsAdded));
      return result;
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* ignore */ }
    }
  }

  /**
   * Ensures a sheet exists with its full schema. If the sheet is
   * missing it's built from the SCHEMA + AUDIT_COLUMNS. If it exists
   * but is missing new columns, those are appended in place.
   */
  function _ensureSheet(ss, sheetName, columnsToEnsure, result) {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      const created = ss.insertSheet(sheetName);
      const cols = columnsFor(sheetName);
      created.getRange(1, 1, 1, cols.length).setValues([cols]);
      created.getRange(1, 1, 1, cols.length)
        .setFontWeight('bold')
        .setBackground('#f1f3f5');
      created.setFrozenRows(1);
      if (result && result.sheetsCreated) result.sheetsCreated.push(sheetName);
      return;
    }
    if (columnsToEnsure && columnsToEnsure.length) {
      _ensureColumns(ss, sheetName, columnsToEnsure, result);
    }
  }

  function _headerIndex(headers) {
    const idx = {};
    for (let i = 0; i < headers.length; i++) {
      idx[String(headers[i])] = i;
    }
    return idx;
  }

  function _ensureColumns(ss, sheetName, wantedColumns, result) {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    const lastCol = sheet.getLastColumn() || 1;
    const existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
    const seen = {};
    existing.forEach(function (h) { seen[h] = true; });
    const missing = wantedColumns.filter(function (h) { return !seen[h]; });
    if (!missing.length) return;
    const startCol = lastCol + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    sheet.getRange(1, startCol, 1, missing.length)
      .setFontWeight('bold')
      .setBackground('#f1f3f5');
    if (result && result.columnsAdded) {
      result.columnsAdded[sheetName] = missing;
    }
  }

  // -------------------------------------------------------------------------
  // migrateCashAdvance — Phase 2b retrofit
  //
  // Ensures the two CashAdvance sheets exist and that BudgetDetails has the
  // new `outstandingAdvanceAmount` column. Idempotent — safe to run on a
  // fresh workspace (nothing to migrate) or on an existing workspace that
  // pre-dates Phase 2b (creates sheets + backfills columns).
  //
  // No row-level data mutation is performed: existing budgets/expenses
  // don't need touching, and there are no CashAdvance rows yet to migrate.
  // -------------------------------------------------------------------------
  function migrateCashAdvance() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.CASH_ADVANCES, [], result);
    _ensureSheet(ss, SHEETS.CASH_ADVANCE_ATTACHMENTS, [], result);

    // Backfill BudgetDetails with the new outstanding-advance column so
    // BudgetService can compute MA remaining correctly on old workspaces.
    _ensureColumns(ss, SHEETS.BUDGET_DETAILS, ['outstandingAdvanceAmount'], result);

    console.log('CashAdvance migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateFieldOpsCashAdvance — Phase 3j retrofit.
  //
  // Adds the Field Ops discriminator + 20 extended metadata columns to
  // CashAdvances and creates the CashAdvanceLineItems child sheet
  // (RAB / Rincian Anggaran).
  //
  // Legacy rows are unaffected — existing General cash advances read
  // `type` as null which the service defaults to 'General' at expand.
  // Idempotent — safe to run repeatedly.
  // -------------------------------------------------------------------------
  function migrateFieldOpsCashAdvance() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { sheetsCreated: [], columnsAdded: {} };

    _ensureColumns(ss, SHEETS.CASH_ADVANCES, [
      'type',
      'unitPengajuId', 'costCenterId',
      'ticketRef', 'justification',
      'clientCid', 'areaRegional', 'destination',
      'picName', 'picPhone', 'btsKeyPickup',
      'vehicleType', 'distanceKm', 'gmapDuration', 'driverPhone',
      'gmapScreenshotId', 'supportingDocId',
      'bankAccountName', 'bankName', 'bankAccountNumber',
      // Phase 3k — settlement workflow columns.
      'settlementDueDate', 'settlementApprovalChain',
      'settlementRemindersSent',
      'excessRefundReference', 'excessRefundedAt', 'excessRefundedBy',
    ], result);

    _ensureSheet(ss, SHEETS.CASH_ADVANCE_LINE_ITEMS, [
      'id', 'cashAdvanceId',
      'category', 'detail', 'amount', 'sortOrder',
      'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'isDeleted',
    ], result);

    console.log('FieldOpsCashAdvance migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateProjectIssues — Phase 2c retrofit
  //
  // Ensures the ProjectIssues sheet has the expanded Phase-2c schema
  // (issueNumber, escalation fields, resolution/close fields, etc.) and
  // creates the new IssueAttachments sheet. Idempotent — safe to run on
  // a fresh workspace (nothing to add) or on a workspace that pre-dates
  // Phase 2c (backfills missing columns onto the existing ProjectIssues
  // sheet without touching row data).
  //
  // No row-level data mutation. Existing issue rows (if any) will simply
  // have empty cells for the new columns — that's fine because
  // ProjectIssueRepository treats missing values as defaults.
  // -------------------------------------------------------------------------
  function migrateProjectIssues() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.ISSUES, [], result);
    _ensureSheet(ss, SHEETS.ISSUE_ATTACHMENTS, [], result);

    // Backfill the ProjectIssues sheet with any Phase-2c columns that
    // weren't part of the original Phase-0 stub schema.
    _ensureColumns(ss, SHEETS.ISSUES, [
      'issueNumber', 'milestoneId',
      'reportedAt', 'assignedAt', 'assignedBy',
      'startedAt',
      'resolvedBy',
      'closedAt', 'closedBy',
      'reopenedAt', 'reopenedBy', 'reopenReason',
      'escalated', 'escalatedAt', 'escalatedBy', 'escalationReason',
      'tags', 'notes',
    ], result);

    console.log('ProjectIssue migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateIssueEscalation — Phase 3h retrofit
  //
  // Adds three columns to the ProjectIssues sheet used by the auto-
  // escalation ladder:
  //
  //   escalationLevel     — current rung: Supervisor|PM|OM|Director|Terminal
  //   escalationDeadline  — ISO timestamp; sweep worker escalates when past
  //   escalationChain     — JSON string, per-hop history for audit
  //
  // Idempotent. Safe to run before or after `setupIssueEscalationTrigger()`
  // — the worker no-ops on rows without a level (open issues raised before
  // this migration remain manually-managed until they get re-assigned).
  // -------------------------------------------------------------------------
  function migrateIssueEscalation() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };
    _ensureColumns(ss, SHEETS.ISSUES, [
      'escalationLevel', 'escalationDeadline', 'escalationChain',
    ], result);
    console.log('IssueEscalation migration:');
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateEmployeeContract
  //
  // Adds `endDate` and `contractReminderState` to the Employees sheet on
  // workspaces that pre-date the contract-expiry reminder. Idempotent —
  // _ensureColumns only appends columns that aren't already present.
  //
  // No row-level backfill is needed: existing employees will simply have
  // an empty endDate, which the ReminderService's sweep treats as "not a
  // fixed-term contract" and skips.
  // -------------------------------------------------------------------------
  function migrateEmployeeContract() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { sheetsCreated: [], columnsAdded: {} };
    _ensureColumns(ss, SHEETS.EMPLOYEES,
      ['endDate', 'contractReminderState'], result);
    console.log('EmployeeContract migration:');
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migratePettyCash — Phase 2d retrofit
  //
  // Creates the four petty-cash sheets (funds, entries, attachments, recons)
  // on workspaces that pre-date Phase 2d. Idempotent — safe to run repeatedly.
  //
  // No row-level data touched. Because the module is green-field, there is
  // no legacy schema to reconcile — just make sure the sheets and headers
  // exist so PettyCashRepository stops throwing "sheet not found".
  // -------------------------------------------------------------------------
  function migratePettyCash() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.PETTY_CASH_FUNDS, SCHEMA[SHEETS.PETTY_CASH_FUNDS], result);
    _ensureSheet(ss, SHEETS.PETTY_CASH_ENTRIES, SCHEMA[SHEETS.PETTY_CASH_ENTRIES], result);
    _ensureSheet(ss, SHEETS.PETTY_CASH_ATTACHMENTS, SCHEMA[SHEETS.PETTY_CASH_ATTACHMENTS], result);
    _ensureSheet(ss, SHEETS.PETTY_CASH_RECONS, SCHEMA[SHEETS.PETTY_CASH_RECONS], result);

    // Belt-and-braces: backfill columns on workspaces where the sheet
    // already existed with an earlier column set.
    _ensureColumns(ss, SHEETS.PETTY_CASH_FUNDS, SCHEMA[SHEETS.PETTY_CASH_FUNDS], result);
    _ensureColumns(ss, SHEETS.PETTY_CASH_ENTRIES, SCHEMA[SHEETS.PETTY_CASH_ENTRIES], result);
    _ensureColumns(ss, SHEETS.PETTY_CASH_ATTACHMENTS, SCHEMA[SHEETS.PETTY_CASH_ATTACHMENTS], result);
    _ensureColumns(ss, SHEETS.PETTY_CASH_RECONS, SCHEMA[SHEETS.PETTY_CASH_RECONS], result);

    console.log('PettyCash migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateBudgetRequests — Phase 2e retrofit
  //
  // Creates the single BudgetRequests sheet if missing and backfills any
  // Phase-2e columns onto existing sheets (belt-and-braces for workspaces
  // that pre-date the release). Idempotent — safe to re-run.
  //
  // No row-level mutation. There is no legacy schema — Phase 2e is
  // green-field and reuses BudgetDetails as the target of Applied changes.
  // -------------------------------------------------------------------------
  function migrateBudgetRequests() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.BUDGET_REQUESTS, SCHEMA[SHEETS.BUDGET_REQUESTS], result);
    _ensureColumns(ss, SHEETS.BUDGET_REQUESTS, SCHEMA[SHEETS.BUDGET_REQUESTS], result);

    console.log('BudgetRequest migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateSavedFilters — Phase 2g retrofit
  //
  // Creates the single SavedFilters sheet if missing and backfills every
  // Phase-2g column onto existing sheets (belt-and-braces for workspaces
  // that pre-date the release). Idempotent — safe to re-run.
  //
  // No row-level mutation. Seeded starter filters are written separately
  // by `SavedFilterSeed.seed()` so callers can re-seed without affecting
  // user-authored rows.
  // -------------------------------------------------------------------------
  function migrateSavedFilters() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.SAVED_FILTERS, SCHEMA[SHEETS.SAVED_FILTERS], result);
    _ensureColumns(ss, SHEETS.SAVED_FILTERS, SCHEMA[SHEETS.SAVED_FILTERS], result);

    console.log('SavedFilter migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateImportJobs — Phase 2h retrofit
  //
  // Creates the single ImportJobs sheet if missing and backfills every
  // Phase-2h column onto existing sheets (belt-and-braces for workspaces
  // that pre-date the release). Idempotent — safe to re-run.
  //
  // No row-level mutation. History rows written by ImportService accrete
  // over time and are only touched via `softDelete` when an admin cleans
  // out ancient runs.
  // -------------------------------------------------------------------------
  function migrateImportJobs() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.IMPORT_JOBS, SCHEMA[SHEETS.IMPORT_JOBS], result);
    _ensureColumns(ss, SHEETS.IMPORT_JOBS, SCHEMA[SHEETS.IMPORT_JOBS], result);

    console.log('ImportJob migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateCalendarSync — Phase 2i retrofit
  //
  // Creates the CalendarSyncMap sheet if missing and appends the
  // `syncCalendar` column to Projects (default cell value stays blank →
  // treated as truthy opt-in by ProjectService.create defaulting). Idempotent.
  // -------------------------------------------------------------------------
  function migrateCalendarSync() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = {
      sheetsCreated: [],
      columnsAdded: {},
    };

    _ensureSheet(ss, SHEETS.CALENDAR_SYNC_MAP, SCHEMA[SHEETS.CALENDAR_SYNC_MAP], result);
    _ensureColumns(ss, SHEETS.CALENDAR_SYNC_MAP, SCHEMA[SHEETS.CALENDAR_SYNC_MAP], result);
    _ensureColumns(ss, SHEETS.PROJECTS, SCHEMA[SHEETS.PROJECTS], result);

    console.log('CalendarSync migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateTimesheet — Phase 3a retrofit
  //
  // Ensures the two Timesheet sheets exist. Idempotent — safe to run on
  // a fresh workspace (creates the sheets) or on an existing workspace
  // that pre-dates Phase 3a. Also re-runs the seed of the new
  // `timesheet` permission rows since role permissions are frozen in
  // the sheet and won't pick up matrix additions until re-seeded.
  // -------------------------------------------------------------------------
  function migrateTimesheet() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { sheetsCreated: [], columnsAdded: {} };

    _ensureSheet(ss, SHEETS.TIMESHEETS, SCHEMA[SHEETS.TIMESHEETS], result);
    _ensureColumns(ss, SHEETS.TIMESHEETS, SCHEMA[SHEETS.TIMESHEETS], result);
    _ensureSheet(ss, SHEETS.TIMESHEET_ENTRIES, SCHEMA[SHEETS.TIMESHEET_ENTRIES], result);
    _ensureColumns(ss, SHEETS.TIMESHEET_ENTRIES, SCHEMA[SHEETS.TIMESHEET_ENTRIES], result);

    console.log('Timesheet migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateClientPortal — Phase 3c-α retrofit
  //
  // Provisioning for the Client Portal MVP:
  //   1. Ensure the `ClientUsers` sheet exists with the full schema.
  //   2. Re-seed roles so the new `CLIENT` role gets a row in `Roles`
  //      (idempotent — seedRoles skips any code already present).
  //   3. Re-seed permissions so the new `portal.*` grants land in the
  //      `Permissions` sheet. Existing rows are left untouched;
  //      seedPermissions is additive.
  //
  // Safe to run repeatedly. No data backfill needed — `ClientUsers`
  // is populated by staff via a future "invite" UI (Phase 3c-β) or by
  // pasting rows manually into the sheet.
  // -------------------------------------------------------------------------
  function migrateClientPortal() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { sheetsCreated: [], columnsAdded: {}, rolesSeeded: 0, permsSeeded: 0 };

    _ensureSheet(ss, SHEETS.CLIENT_USERS, SCHEMA[SHEETS.CLIENT_USERS], result);
    _ensureColumns(ss, SHEETS.CLIENT_USERS, SCHEMA[SHEETS.CLIENT_USERS], result);

    // Re-run the role + permission seeds so CLIENT role and its portal.*
    // grants land in the Roles / Permissions sheets. Both seeds are
    // idempotent — they inspect what's already there and only insert
    // missing rows.
    try {
      const seedRolesResult = seedRoles({ userId: 'system.migrate' });
      result.rolesSeeded = (seedRolesResult && seedRolesResult.created) || 0;
    } catch (e) {
      console.warn('migrateClientPortal.seedRoles failed: ' + e.message);
    }
    try {
      const seedPermsResult = seedPermissions({ userId: 'system.migrate' });
      result.permsSeeded = (seedPermsResult && seedPermsResult.created) || 0;
    } catch (e) {
      console.warn('migrateClientPortal.seedPermissions failed: ' + e.message);
    }

    console.log('Client Portal migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    console.log('  roles seeded (new): ' + result.rolesSeeded);
    console.log('  permissions seeded (new): ' + result.permsSeeded);
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateNotificationChannels — Phase 3g retrofit
  //
  // Wires Telegram + Google Chat side-channels into the existing
  // notification stack. Three schema touches:
  //
  //   1. Notifications  — append 8 delivery columns
  //                       (telegramStatus/Attempts/SentAt/Error +
  //                        chatStatus/Attempts/SentAt/Error)
  //   2. UserPreferences — append 2 opt-in columns
  //                        (telegramEnabled, chatEnabled)
  //   3. UserNotificationChannels — brand-new sheet, per-user × channel
  //                                 binding + verification metadata.
  //
  // Idempotent — every column-add is a no-op when already present, and
  // the sheet insert only runs when missing. No row-level backfill is
  // required: existing Notifications rows leave the new status columns
  // blank, which the worker interprets as "disabled — skip".
  // -------------------------------------------------------------------------
  function migrateNotificationChannels() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { sheetsCreated: [], columnsAdded: {} };

    _ensureColumns(ss, SHEETS.NOTIFICATIONS, [
      'telegramStatus', 'telegramAttempts', 'telegramSentAt', 'telegramError',
      'chatStatus', 'chatAttempts', 'chatSentAt', 'chatError',
    ], result);
    _ensureColumns(ss, SHEETS.USER_PREFERENCES, [
      'telegramEnabled', 'chatEnabled',
    ], result);
    _ensureSheet(ss, SHEETS.USER_NOTIFICATION_CHANNELS,
      SCHEMA[SHEETS.USER_NOTIFICATION_CHANNELS], result);
    _ensureColumns(ss, SHEETS.USER_NOTIFICATION_CHANNELS,
      SCHEMA[SHEETS.USER_NOTIFICATION_CHANNELS], result);

    console.log('NotificationChannel migration:');
    console.log('  sheets created: ' + (result.sheetsCreated.join(', ') || '(none)'));
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // Phase 3g — Notification channel trigger installers
  //
  // Three time-based triggers are needed once TELEGRAM / GOOGLE_CHAT are
  // enabled in Config.FEATURES:
  //
  //   - processTelegramQueue     (every N min, N=Config.NOTIFICATION_CHANNELS.WORKER_INTERVAL_MINUTES)
  //   - processGoogleChatQueue   (every N min, same knob)
  //   - pollTelegramUpdates      (every Config.NOTIFICATION_CHANNELS.TELEGRAM.POLL_EVERY_MINUTES min)
  //
  // `everyMinutes(N)` accepts N ∈ {1, 5, 10, 15, 30}. The config default
  // (15 min) fits.
  //
  // Idempotent — checks handler names before creating. Safe to run
  // multiple times.
  // -------------------------------------------------------------------------
  function installNotificationChannelTriggers() {
    const installed = { created: [], skipped: [] };
    const existing = ScriptApp.getProjectTriggers();
    const byHandler = {};
    existing.forEach(function (t) {
      byHandler[t.getHandlerFunction()] = true;
    });

    const workerMin = (Config.NOTIFICATION_CHANNELS
      && Config.NOTIFICATION_CHANNELS.WORKER_INTERVAL_MINUTES) || 15;
    const pollMin = (Config.NOTIFICATION_CHANNELS
      && Config.NOTIFICATION_CHANNELS.TELEGRAM
      && Config.NOTIFICATION_CHANNELS.TELEGRAM.POLL_EVERY_MINUTES) || 5;

    if (!byHandler['processTelegramQueue']) {
      ScriptApp.newTrigger('processTelegramQueue')
        .timeBased()
        .everyMinutes(workerMin)
        .create();
      installed.created.push('processTelegramQueue (every ' + workerMin + ' min)');
    } else {
      installed.skipped.push('processTelegramQueue (already installed)');
    }

    if (!byHandler['processGoogleChatQueue']) {
      ScriptApp.newTrigger('processGoogleChatQueue')
        .timeBased()
        .everyMinutes(workerMin)
        .create();
      installed.created.push('processGoogleChatQueue (every ' + workerMin + ' min)');
    } else {
      installed.skipped.push('processGoogleChatQueue (already installed)');
    }

    if (!byHandler['pollTelegramUpdates']) {
      ScriptApp.newTrigger('pollTelegramUpdates')
        .timeBased()
        .everyMinutes(pollMin)
        .create();
      installed.created.push('pollTelegramUpdates (every ' + pollMin + ' min)');
    } else {
      installed.skipped.push('pollTelegramUpdates (already installed)');
    }

    console.log('installNotificationChannelTriggers: ' + JSON.stringify(installed));
    return installed;
  }

  function uninstallNotificationChannelTriggers() {
    const targets = {
      processTelegramQueue: true,
      processGoogleChatQueue: true,
      pollTelegramUpdates: true,
    };
    const removed = [];
    ScriptApp.getProjectTriggers().forEach(function (t) {
      const fn = t.getHandlerFunction();
      if (targets[fn]) {
        ScriptApp.deleteTrigger(t);
        removed.push(fn);
      }
    });
    console.log('uninstallNotificationChannelTriggers: ' + JSON.stringify(removed));
    return { removed: removed };
  }

  // -------------------------------------------------------------------------
  // migrateUserTheme — Phase 2j retrofit
  //
  // Appends the `theme` column to `Users`. Blank cells are interpreted
  // by the client as `auto` (follow OS `prefers-color-scheme`), so no
  // row-level backfill is needed. Idempotent — the underlying
  // `_ensureColumns` no-ops when the column already exists.
  // -------------------------------------------------------------------------
  function migrateUserTheme() {
    const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
    const result = { sheetsCreated: [], columnsAdded: {} };
    _ensureColumns(ss, SHEETS.USERS, SCHEMA[SHEETS.USERS], result);
    console.log('User theme migration:');
    Object.keys(result.columnsAdded).forEach(function (name) {
      console.log('  ' + name + ' — added columns: ' + result.columnsAdded[name].join(', '));
    });
    return result;
  }

  // -------------------------------------------------------------------------
  // migrateAll — one-shot upgrade for existing workspaces.
  //
  // Runs every per-phase migration in chronological order. Every step is
  // idempotent, so this is safe to re-run: sheets that already exist stay
  // untouched and only missing sheets/columns are added. No row-level data
  // is mutated.
  //
  // Use this after a `clasp push` when a new phase ships. Fresh installs
  // should still start with `setupSpreadsheet()` — this function only
  // catches up an existing spreadsheet to the current schema.
  // -------------------------------------------------------------------------
  function migrateAll() {
    const steps = [
      ['migrateBudgetAddMaCode', migrateBudgetAddMaCode],
      ['migrateExpenseSheets',   migrateExpenseSheets],
      ['migrateApprovalChain',   migrateApprovalChain],
      ['migrateNotifications',   migrateNotifications],
      ['migrateCashAdvance',     migrateCashAdvance],
      ['migrateProjectIssues',   migrateProjectIssues],
      ['migratePettyCash',       migratePettyCash],
      ['migrateBudgetRequests',  migrateBudgetRequests],
      ['migrateSavedFilters',    migrateSavedFilters],
      ['migrateImportJobs',      migrateImportJobs],
      ['migrateCalendarSync',    migrateCalendarSync],
      ['migrateUserTheme',       migrateUserTheme],
      ['migrateTimesheet',       migrateTimesheet],
      ['migrateClientPortal',    migrateClientPortal],
      ['migrateNotificationChannels', migrateNotificationChannels],
      ['migrateIssueEscalation', migrateIssueEscalation],
      ['migrateFieldOpsCashAdvance', migrateFieldOpsCashAdvance],
      ['migrateEmployeeContract', migrateEmployeeContract],
    ];
    const summary = { ok: [], failed: [] };
    steps.forEach(function (pair) {
      const name = pair[0];
      const fn = pair[1];
      try {
        console.log('---- ' + name + ' ----');
        fn();
        summary.ok.push(name);
      } catch (e) {
        console.log(name + ' FAILED: ' + String(e));
        summary.failed.push({ name: name, error: String(e) });
      }
    });
    console.log('==========================================================');
    console.log('migrateAll COMPLETE');
    console.log('  ok:     ' + summary.ok.join(', '));
    console.log('  failed: ' + (summary.failed.map(function (f) { return f.name; }).join(', ') || '(none)'));
    console.log('==========================================================');
    return summary;
  }

  /**
   * Force-authorize every OAuth scope declared in appsscript.json.
   *
   * Apps Script consent is scoped: even when the manifest lists a
   * scope, the *deploying user* only actually consents to it the
   * first time a function invokes an API in that scope from the
   * editor. If a phase adds a brand-new scope (e.g. Phase 2i added
   * Calendar), the deployed web app will fail with
   *   "The script does not have permission to perform that action.
   *    Required permissions: (…/calendar || …/feeds)"
   * until the deployer runs *some* function that statically references
   * that API — because Apps Script's scope detection is static
   * per-invocation.
   *
   * This helper touches every sensitive service the ERP declares
   * so that a single run from the editor (Run → authorizeAllScopes)
   * covers everything at once and the deployed web app immediately
   * regains full functionality. All calls are read-only and safe.
   *
   * Idempotent — safe to re-run after any future scope addition.
   */
  function authorizeAllScopes() {
    const results = { ok: [], failed: [] };

    function step(name, fn) {
      try {
        fn();
        results.ok.push(name);
        console.log('authorize.ok: ' + name);
      } catch (e) {
        results.failed.push({ name: name, err: String(e && e.message ? e.message : e) });
        console.warn('authorize.failed: ' + name + ' — ' + e.message);
      }
    }

    step('spreadsheets', function () {
      SpreadsheetApp.openById(Config.SPREADSHEET_ID).getName();
    });
    step('drive', function () {
      DriveApp.getRootFolder().getName();
    });
    step('gmail.send', function () {
      MailApp.getRemainingDailyQuota();
    });
    step('script.scriptapp', function () {
      ScriptApp.getProjectTriggers().length;
    });
    step('script.container.ui', function () {
      HtmlService.createHtmlOutput('<b>ok</b>').getContent();
    });
    step('userinfo.email', function () {
      Session.getActiveUser().getEmail();
    });
    step('script.storage', function () {
      PropertiesService.getScriptProperties().getKeys();
    });
    step('script.locale', function () {
      Session.getScriptTimeZone();
    });
    step('calendar', function () {
      CalendarApp.getAllOwnedCalendars();
    });

    console.log('authorizeAllScopes summary: ' + JSON.stringify(results));
    return results;
  }

  return {
    setupSpreadsheet: setupSpreadsheet,
    setupDriveRoot: setupDriveRoot,
    setupScriptProperties: setupScriptProperties,
    seedRoles: seedRoles,
    syncRoleDisplayLabels: syncRoleDisplayLabels,
    seedPermissions: seedPermissions,
    seedDepartments: seedDepartments,
    seedPositions: seedPositions,
    seedBudgetCategories: seedBudgetCategories,
    seedSavedFilters: seedSavedFilters,
    seedDefaultAdmin: seedDefaultAdmin,
    seedAll: seedAll,
    migrateBudgetAddMaCode: migrateBudgetAddMaCode,
    migrateExpenseSheets: migrateExpenseSheets,
    migrateApprovalChain: migrateApprovalChain,
    migrateNotifications: migrateNotifications,
    migrateCashAdvance: migrateCashAdvance,
    migrateProjectIssues: migrateProjectIssues,
    migrateIssueEscalation: migrateIssueEscalation,
    migratePettyCash: migratePettyCash,
    migrateBudgetRequests: migrateBudgetRequests,
    migrateSavedFilters: migrateSavedFilters,
    migrateImportJobs: migrateImportJobs,
    migrateCalendarSync: migrateCalendarSync,
    migrateUserTheme: migrateUserTheme,
    migrateTimesheet: migrateTimesheet,
    migrateClientPortal: migrateClientPortal,
    migrateNotificationChannels: migrateNotificationChannels,
    migrateFieldOpsCashAdvance: migrateFieldOpsCashAdvance,
    migrateEmployeeContract: migrateEmployeeContract,
    migrateAll: migrateAll,
    authorizeAllScopes: authorizeAllScopes,
    installNotificationTriggers: installNotificationTriggers,
    uninstallNotificationTriggers: uninstallNotificationTriggers,
    installNotificationChannelTriggers: installNotificationChannelTriggers,
    uninstallNotificationChannelTriggers: uninstallNotificationChannelTriggers,
    installBackupTrigger: installBackupTrigger,
    uninstallBackupTrigger: uninstallBackupTrigger,
    installIssueEscalationTrigger: installIssueEscalationTrigger,
    uninstallIssueEscalationTrigger: uninstallIssueEscalationTrigger,
    installSettlementReminderTrigger: installSettlementReminderTrigger,
    uninstallSettlementReminderTrigger: uninstallSettlementReminderTrigger,
    _SCHEMA: SCHEMA,
  };
})();

// ---------------------------------------------------------------------------
// Top-level wrappers exposed to the Apps Script "Run" dropdown.
//
// Apps Script's Run menu only lists top-level function declarations, not
// methods returned from an IIFE. These thin wrappers make the OnInstall entry
// points invokable directly from the editor without exposing the module's
// private helpers.
// ---------------------------------------------------------------------------

function setupSpreadsheet() {
  return OnInstall.setupSpreadsheet();
}

function setupDriveRoot() {
  return OnInstall.setupDriveRoot();
}

function setupScriptProperties() {
  return OnInstall.setupScriptProperties();
}

function seedRoles() {
  return OnInstall.seedRoles();
}

function syncRoleDisplayLabels() {
  return OnInstall.syncRoleDisplayLabels();
}

function seedPermissions() {
  return OnInstall.seedPermissions();
}

function seedDepartments() {
  return OnInstall.seedDepartments();
}

function seedPositions() {
  return OnInstall.seedPositions();
}

function seedBudgetCategories() {
  return OnInstall.seedBudgetCategories();
}

function seedSavedFilters() {
  return OnInstall.seedSavedFilters();
}

function seedDefaultAdmin() {
  return OnInstall.seedDefaultAdmin();
}

function seedAll() {
  return OnInstall.seedAll();
}

function migrateBudgetAddMaCode() {
  return OnInstall.migrateBudgetAddMaCode();
}

function migrateExpenseSheets() {
  return OnInstall.migrateExpenseSheets();
}

function migrateNotifications() {
  return OnInstall.migrateNotifications();
}

function installNotificationTriggers() {
  return OnInstall.installNotificationTriggers();
}

function uninstallNotificationTriggers() {
  return OnInstall.uninstallNotificationTriggers();
}

function migrateApprovalChain() {
  return OnInstall.migrateApprovalChain();
}

function migrateCashAdvance() {
  return OnInstall.migrateCashAdvance();
}

function migrateProjectIssues() {
  return OnInstall.migrateProjectIssues();
}

function migrateIssueEscalation() {
  return OnInstall.migrateIssueEscalation();
}

function migrateFieldOpsCashAdvance() {
  return OnInstall.migrateFieldOpsCashAdvance();
}

function migrateEmployeeContract() {
  return OnInstall.migrateEmployeeContract();
}

function migrateBudgetRequests() {
  return OnInstall.migrateBudgetRequests();
}

function migrateSavedFilters() {
  return OnInstall.migrateSavedFilters();
}

function migratePettyCash() {
  return OnInstall.migratePettyCash();
}

function migrateImportJobs() {
  return OnInstall.migrateImportJobs();
}

function migrateCalendarSync() {
  return OnInstall.migrateCalendarSync();
}

function migrateUserTheme() {
  return OnInstall.migrateUserTheme();
}

function migrateTimesheet() {
  return OnInstall.migrateTimesheet();
}

function migrateClientPortal() {
  return OnInstall.migrateClientPortal();
}

function migrateNotificationChannels() {
  return OnInstall.migrateNotificationChannels();
}

function installNotificationChannelTriggers() {
  return OnInstall.installNotificationChannelTriggers();
}

function uninstallNotificationChannelTriggers() {
  return OnInstall.uninstallNotificationChannelTriggers();
}

function migrateAll() {
  return OnInstall.migrateAll();
}

/**
 * Force-authorize every OAuth scope declared in appsscript.json.
 *
 * Run this ONCE from the Apps Script editor (Run → authorizeAllScopes)
 * as the deploying user whenever a new phase adds a scope that the
 * deployer has not previously consented to (e.g. Phase 2i's Calendar
 * scope). Without it the deployed web app hits
 *   "The script does not have permission to perform that action.
 *    Required permissions: (…/calendar || …/feeds)"
 * when RPC handlers actually call the new API.
 *
 * All calls inside are read-only and side-effect-free.
 */
function authorizeAllScopes() {
  return OnInstall.authorizeAllScopes();
}

function installBackupTrigger() {
  return OnInstall.installBackupTrigger();
}

function uninstallBackupTrigger() {
  return OnInstall.uninstallBackupTrigger();
}

function installIssueEscalationTrigger() {
  return OnInstall.installIssueEscalationTrigger();
}

function uninstallIssueEscalationTrigger() {
  return OnInstall.uninstallIssueEscalationTrigger();
}

/**
 * Time-driven trigger entry point. Do not call directly — call
 * ProjectIssueService.runEscalationSweep() from the editor if you
 * want to run the sweep on-demand.
 */
function runIssueEscalationSweep() {
  try {
    return ProjectIssueService.runEscalationSweep();
  } catch (err) {
    console.error('runIssueEscalationSweep failed: ' + (err && err.stack || err));
    throw err;
  }
}

// Phase 3k — settlement reminder trigger top-level bindings.
function installSettlementReminderTrigger() {
  return OnInstall.installSettlementReminderTrigger();
}
function uninstallSettlementReminderTrigger() {
  return OnInstall.uninstallSettlementReminderTrigger();
}

/**
 * Time-driven trigger entry point for the Field Ops settlement SLA
 * reminders. Invoked daily at 08:00 local. Idempotent per CA × offset.
 */
function runCashAdvanceSettlementReminderSweep() {
  try {
    return CashAdvanceService.runSettlementReminderSweep();
  } catch (err) {
    console.error('runCashAdvanceSettlementReminderSweep failed: ' + (err && err.stack || err));
    throw err;
  }
}
