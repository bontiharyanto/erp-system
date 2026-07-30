# Doc 04 — Architecture, Folder Structure & Service/API Design

## Section 7. Folder Structure (Google Apps Script Project)

Karena Apps Script secara native "flat", kita simulasikan folder dengan **prefix penamaan file** dan gunakan **clasp** (Google Apps Script CLI) untuk pengembangan lokal dengan struktur folder sungguhan yang akan di-flatten saat deploy.

### 7.1 Local Development Structure (dengan clasp)

```
erp-system/
├── .clasp.json                        # clasp config
├── .claspignore
├── appsscript.json                    # manifest
├── package.json                       # dev dependencies (clasp, prettier, eslint)
├── README.md
├── docs/
│   ├── 01-analysis-and-requirements.md
│   ├── 02-database-and-relationships.md
│   ├── 03-ui-and-workflows.md
│   ├── 04-architecture-and-api.md
│   ├── 05-validation-security-risks.md
│   └── 06-implementation-roadmap.md
│
├── src/
│   ├── 00-config/
│   │   ├── Config.gs                  # SPREADSHEET_ID, threshold, feature flags
│   │   ├── Constants.gs               # magic strings, enum values
│   │   ├── Enums.gs                   # ROLE, STATUS, ACTION, MODULE enums
│   │   └── Permissions.gs             # RBAC matrix
│   │
│   ├── 01-core/
│   │   ├── Router.gs                  # doGet/doPost + include()
│   │   ├── Session.gs                 # session helpers
│   │   ├── Response.gs                # standardized response envelope
│   │   ├── Errors.gs                  # AppError, ValidationError, PermissionError
│   │   └── Logger.gs                  # structured logging wrapper
│   │
│   ├── 02-utilities/
│   │   ├── IdGenerator.gs             # ULID-style id
│   │   ├── Hasher.gs                  # password hashing (SHA-256 + salt v1; bcrypt via lib v2)
│   │   ├── DateUtil.gs
│   │   ├── StringUtil.gs
│   │   ├── ValidatorUtil.gs
│   │   ├── CacheHelper.gs
│   │   ├── LockHelper.gs              # withLock() wrapper
│   │   ├── DriveHelper.gs             # createFolder, uploadFile, moveFile
│   │   ├── FilterFieldRegistry.gs     # Phase 2g — per-resource filter whitelist
│   │   ├── FilterEngine.gs            # Phase 2g — pure filter evaluator
│   │   ├── CsvParser.gs               # Phase 2h — Utilities.parseCsv wrapper + BOM strip + header normalize
│   │   ├── ImportRegistry.gs          # Phase 2h — per-resource bulk-import whitelist + FK resolvers
│   │   └── CalendarHelper.gs          # Phase 2i — CalendarApp wrapper + event CRUD + attendee sanitisation
│   │
│   ├── 03-repositories/
│   │   ├── BaseRepository.gs          # abstract CRUD atas Sheet
│   │   ├── UserRepository.gs
│   │   ├── RoleRepository.gs
│   │   ├── PermissionRepository.gs
│   │   ├── EmployeeRepository.gs
│   │   ├── DepartmentRepository.gs
│   │   ├── PositionRepository.gs
│   │   ├── ClientRepository.gs
│   │   ├── ProjectRepository.gs
│   │   ├── MilestoneRepository.gs
│   │   ├── AssignmentRepository.gs
│   │   ├── BudgetRepository.gs
│   │   ├── BudgetDetailRepository.gs
│   │   ├── BudgetCategoryRepository.gs
│   │   ├── ExpenseRepository.gs
│   │   ├── ExpenseAttachmentRepository.gs
│   │   ├── CashAdvanceRepository.gs
│   │   ├── CashAdvanceAttachmentRepository.gs
│   │   ├── ProjectIssueRepository.gs
│   │   ├── IssueAttachmentRepository.gs
│   │   ├── PettyCashFundRepository.gs
│   │   ├── PettyCashEntryRepository.gs
│   │   ├── PettyCashAttachmentRepository.gs
│   │   ├── PettyCashReconciliationRepository.gs
│   │   ├── SavedFilterRepository.gs
│   │   ├── ImportJobRepository.gs
│   │   ├── CalendarSyncMapRepository.gs
│   │   ├── NotificationRepository.gs
│   │   ├── AuditLogRepository.gs
│   │   └── SettingRepository.gs
│   │
│   ├── 04-services/
│   │   ├── AuthService.gs
│   │   ├── UserService.gs
│   │   ├── EmployeeService.gs
│   │   ├── ClientService.gs
│   │   ├── ProjectService.gs
│   │   ├── AssignmentService.gs
│   │   ├── BudgetService.gs
│   │   ├── ExpenseService.gs
│   │   ├── CashAdvanceService.gs
│   │   ├── ProjectIssueService.gs
│   │   ├── PettyCashService.gs
│   │   ├── BudgetRequestService.gs
│   │   ├── ReportRenderer.gs
│   │   ├── ReportService.gs
│   │   ├── SavedFilterService.gs
│   │   ├── ImportService.gs
│   │   ├── CalendarService.gs
│   │   ├── ApprovalService.gs
│   │   ├── NotificationService.gs
│   │   ├── EmailService.gs
│   │   ├── AuditService.gs
│   │   ├── DashboardService.gs
│   │   └── PermissionService.gs
│   │
│   ├── 05-validators/
│   │   ├── UserValidator.gs
│   │   ├── EmployeeValidator.gs
│   │   ├── ProjectValidator.gs
│   │   ├── AssignmentValidator.gs
│   │   ├── BudgetValidator.gs
│   │   ├── ExpenseValidator.gs
│   │   ├── CashAdvanceValidator.gs
│   │   ├── IssueValidator.gs
│   │   ├── PettyCashValidator.gs
│   │   ├── BudgetRequestValidator.gs
│   │   ├── ReportValidator.gs
│   │   ├── SavedFilterValidator.gs
│   │   └── ImportValidator.gs
│   │
│   ├── 06-controllers/
│   │   ├── AuthController.gs
│   │   ├── EmployeeController.gs
│   │   ├── ClientController.gs
│   │   ├── ProjectController.gs
│   │   ├── AssignmentController.gs
│   │   ├── BudgetController.gs
│   │   ├── ExpenseController.gs
│   │   ├── CashAdvanceController.gs
│   │   ├── IssueController.gs
│   │   ├── PettyCashController.gs
│   │   ├── BudgetRequestController.gs
│   │   ├── ReportController.gs
│   │   ├── SavedFilterController.gs
│   │   ├── ImportController.gs
│   │   ├── CalendarController.gs
│   │   ├── DashboardController.gs
│   │   └── NotificationController.gs
│   │
│   ├── 07-triggers/
│   │   ├── DailyJob.gs                # expire assignments, purge notifications
│   │   ├── HourlyJob.gs               # email queue retry
│   │   └── OnInstall.gs               # seed data
│   │
│   └── ui/                            # HTML Service files
│       ├── layouts/
│       │   ├── AppShell.html
│       │   ├── Head.html              # <head> partial (CSS/JS CDN)
│       │   ├── Sidebar.html
│       │   ├── Navbar.html
│       │   └── Footer.html
│       ├── shared/
│       │   ├── DataTable.html         # macro-style include
│       │   ├── Modal.html
│       │   ├── Toast.html
│       │   ├── KpiCard.html
│       │   ├── FormField.html
│       │   ├── EmptyState.html
│       │   └── Loader.html
│       ├── modules/
│       │   ├── auth/
│       │   │   ├── Login.html
│       │   │   ├── Forgot.html
│       │   │   └── ResetPassword.html
│       │   ├── dashboard/
│       │   │   └── Dashboard.html
│       │   ├── employees/
│       │   │   ├── EmployeeList.html
│       │   │   ├── EmployeeForm.html
│       │   │   └── EmployeeDetail.html
│       │   ├── clients/
│       │   │   ├── ClientList.html
│       │   │   └── ClientForm.html
│       │   ├── projects/
│       │   │   ├── ProjectList.html
│       │   │   ├── ProjectForm.html
│       │   │   └── ProjectDetail.html
│       │   ├── assignments/
│       │   │   ├── AssignmentByProject.html
│       │   │   ├── AssignmentByEmployee.html
│       │   │   └── AssignmentForm.html
│       │   ├── budgets/
│       │   │   ├── BudgetList.html
│       │   │   └── BudgetForm.html
│       │   ├── expenses/
│       │   │   ├── ExpenseList.html
│       │   │   └── ExpenseForm.html
│       │   ├── cashAdvance/
│       │   │   ├── CashAdvance.html
│       │   │   ├── CashAdvanceDetail.html
│       │   │   └── CashAdvance.js.html
│       │   ├── pettyCash/
│       │   │   ├── PettyCash.html
│       │   │   ├── PettyCashFundDetail.html
│       │   │   └── PettyCash.js.html
│       │   └── settings/
│       │       ├── UserManagement.html
│       │       └── SystemConfig.html
│       └── assets/
│           ├── app.css.html            # inline critical CSS
│           └── app.js.html             # inline client-side helpers
│
└── tests/
    └── manual-checklist.md            # manual test scenarios (Apps Script tidak native unit test)
```

### 7.2 Deploy-Time Flattening

Karena Apps Script tidak mendukung folder, `clasp push` akan meratakan struktur. Untuk mempertahankan urutan load, gunakan **prefix numerik**: `00-config__Config.gs`, `03-repositories__UserRepository.gs`, dst.

**Naming convention final di project Apps Script**:
```
00__Config.gs
00__Constants.gs
00__Enums.gs
00__Permissions.gs
01__Router.gs
01__Session.gs
...
06__AuthController.gs
```

Double underscore memisahkan tier dari nama.

---

## Section 8. Service / API Design

### 8.1 Backend API Style

Apps Script tidak punya REST endpoint mudah. Kita gunakan **`google.script.run` RPC-style** dari client ke server.

Pola:

```javascript
// Client
google.script.run
  .withSuccessHandler(onSuccess)
  .withFailureHandler(onError)
  .api('employee.list', { page: 1, size: 25, search: 'john' });

// Server (Router.gs)
function api(action, payload) {
  return Router.dispatch(action, payload);
}
```

**Router** memetakan `action string` → controller method. Format action: `<module>.<method>`.

### 8.2 Standard Response Envelope

Semua controller return:

```javascript
// Success
{ ok: true, data: <any>, meta: { page, total, ... } }

// Error
{ ok: false, error: { code: 'VALIDATION_ERROR', message: '...', details: {...} } }
```

### 8.3 API Endpoint Catalog (MVP)

**Auth**
| Action | Payload | Return |
|---|---|---|
| `auth.login` | `{email, password, remember}` | `{sessionToken, user, role}` |
| `auth.logout` | `{}` | `{}` |
| `auth.forgot` | `{email}` | `{}` |
| `auth.reset` | `{token, email, newPassword}` | `{}` |
| `auth.changePassword` | `{oldPassword, newPassword}` | `{}` |
| `auth.me` | `{}` | `{user, role, permissions}` |
| `auth.setTheme` | `{theme: 'light' \| 'dark' \| 'auto'}` — Phase 2j UI-theme preference | `{user}` (echoes back with the updated `theme` field so the client can mirror it into localStorage) |

**Employee**
| Action | Payload | Return |
|---|---|---|
| `employee.list` | `{page, size, search, filters}` | `{items[], total}` |
| `employee.get` | `{id}` | `{employee, assignmentHistory}` |
| `employee.create` | `{...fields}` | `{id}` |
| `employee.update` | `{id, ...fields}` | `{}` |
| `employee.delete` | `{id}` | `{}` (soft) |
| `employee.availability` | `{id}` | `{allocations[], totalPct}` |

**Client**
| Action | Payload |
|---|---|
| `client.list` | pagination |
| `client.get` | `{id}` |
| `client.create` | `{...fields}` |
| `client.update` | `{id, ...fields}` |
| `client.delete` | `{id}` |

**Project**
| Action | Payload |
|---|---|
| `project.list` | pagination + filter (status, clientId, managerId) |
| `project.get` | `{id}` → include milestones, assignments summary |
| `project.create` | `{...fields}` |
| `project.update` | `{id, ...fields}` |
| `project.updateProgress` | `{id, progress}` |
| `project.milestones.create` | `{projectId, ...fields}` |
| `project.milestones.update` | `{id, ...fields}` |
| `project.milestones.complete` | `{id}` |

**Assignment**
| Action | Payload |
|---|---|
| `assignment.byProject` | `{projectId, includeHistory}` |
| `assignment.byEmployee` | `{employeeId, includeHistory}` |
| `assignment.create` | `{projectId, employeeId, role, allocation, startDate, endDate}` |
| `assignment.createBulk` | `{projectId, entries: [...]}` |
| `assignment.update` | `{id, ...fields}` |
| `assignment.cancel` | `{id, reason}` |
| `assignment.workloadReport` | `{filters}` |

**Budget**
| Action | Payload |
|---|---|
| `budget.get` | `{projectId, fiscalYear}` |
| `budget.upsert` | `{projectId, fiscalYear, details: [{categoryId, plannedAmount}]}` |
| `budget.submit` | `{id}` |
| `budget.approve` | `{id, comment}` |
| `budget.reject` | `{id, comment}` |

**Expense**
| Action | Payload |
|---|---|
| `expense.list` | pagination + filter (project, status, dateRange) |
| `expense.get` | `{id}` |
| `expense.create` | `{projectId, categoryId, amount, description, vendor, receiptDriveId}` |
| `expense.approve` | `{id, comment}` |
| `expense.reject` | `{id, comment}` |
| `expense.markPaid` | `{id, paymentMethod, paidAt}` |
| `expense.myPending` | `{}` |

**Cash Advance (Phase 2b)**
| Action | Payload |
|---|---|
| `cashAdvance.list` | `{status?, projectId?, requesterId?, awaitingMe?, page, pageSize}` |
| `cashAdvance.get` | `{id}` |
| `cashAdvance.upsert` | `{id?, projectId, budgetDetailId, amount, purpose, expectedSettlementDate, notes?}` |
| `cashAdvance.submit` | `{id, comment?}` |
| `cashAdvance.approve` | `{id, comment?}` |
| `cashAdvance.reject` | `{id, reason}` |
| `cashAdvance.revise` | `{id, comment?}` (requester bounces rejected back to Draft) |
| `cashAdvance.disburse` | `{id, paymentMethod, paymentReference?, disbursedAt?}` (Finance) |
| `cashAdvance.attachReceipt` | `{cashAdvanceId, filename, mimeType, dataBase64}` (settlement receipts) |
| `cashAdvance.removeAttachment` | `{attachmentId}` |
| `cashAdvance.submitSettlement` | `{id, actualAmount, notes?}` (requester) |
| `cashAdvance.finalizeSettlement` | `{id, comment?}` (Finance; auto-drafts overspend Expense) |
| `cashAdvance.delete` | `{id}` (Draft only) |
| `cashAdvance.listOutstanding` | `{}` (Finance dashboard) |

**Project Issues (Phase 2c)**
| Action | Payload |
|---|---|
| `issue.list` | `{projectId?, milestoneId?, status?, priority?, category?, assignedTo?, reportedBy?, mine?, openOnly?, escalatedOnly?}` |
| `issue.get` | `{id}` — returns issue + attachments |
| `issue.listOpen` | `{}` — Open/InProgress across visible projects (dashboards) |
| `issue.assignableUsers` | `{}` — active users for the assignee dropdown |
| `issue.upsert` | `{id?, projectId, milestoneId?, title, description?, category, priority, riskLevel?, dueDate?, assignedTo?, tags?, notes?}` |
| `issue.assign` | `{id, assignedTo, comment?}` |
| `issue.start` | `{id}` (Open → InProgress; requires assignee) |
| `issue.resolve` | `{id, resolution, rootCause?, lessonsLearned?}` |
| `issue.close` | `{id, comment?}` |
| `issue.reopen` | `{id, reopenReason}` (clears `escalated` flag) |
| `issue.escalate` | `{id, escalationReason, escalatedTo?}` |
| `issue.attach` | `{issueId, filename, mimeType, dataBase64}` |
| `issue.removeAttachment` | `{id}` |
| `issue.delete` | `{id}` (Open + unassigned only) |

**Petty Cash (Phase 2d)**
| Action | Payload |
|---|---|
| `pettyCash.listFunds` | `{status?, custodianId?, projectId?, mine?}` |
| `pettyCash.getFund` | `{id}` — fund + latest recon + entry count |
| `pettyCash.openFund` | `{name, custodianUserId, projectId?, openingBalance, replenishThreshold?, notes?}` (Finance) |
| `pettyCash.updateFund` | `{id, name?, replenishThreshold?, notes?}` |
| `pettyCash.suspendFund` | `{id, reason}` (Finance) |
| `pettyCash.resumeFund` | `{id}` (Finance) |
| `pettyCash.closeFund` | `{id, reason}` (Finance; requires balance === 0) |
| `pettyCash.listEntries` | `{fundId?, status?, type?, mine?, dateFrom?, dateTo?}` |
| `pettyCash.getEntry` | `{id}` — entry + attachments |
| `pettyCash.upsertEntry` | `{id?, fundId, type, amount, entryDate, description, vendor?, projectId?, budgetDetailId?, categoryId?, notes?}` (Draft only) |
| `pettyCash.submitEntry` | `{id}` — auto-approves under threshold |
| `pettyCash.approveEntry` | `{id, comment?}` (Finance) |
| `pettyCash.rejectEntry` | `{id, rejectReason}` (Finance) |
| `pettyCash.postEntry` | `{id}` (Finance / custodian; moves fund balance atomically) |
| `pettyCash.deleteEntry` | `{id}` (Draft or Rejected only) |
| `pettyCash.attach` | `{entryId, filename, mimeType, dataBase64}` |
| `pettyCash.removeAttachment` | `{id}` |
| `pettyCash.listRecons` | `{fundId}` |
| `pettyCash.upsertReconciliation` | `{id?, fundId, periodStart, periodEnd, physicalBalance, varianceReason?}` |
| `pettyCash.submitReconciliation` | `{id}` |
| `pettyCash.approveReconciliation` | `{id, comment?}` (Finance; auto-generates Adjustment if variance ≠ 0) |

**Budget Request (Phase 2e)**
| Action | Payload |
|---|---|
| `budgetRequest.list` | `{projectId?, budgetId?, budgetDetailId?, status?, type?, requesterId?, mine?, awaitingMe?}` |
| `budgetRequest.get` | `{id}` — request + source/target MA joins + decorated chain |
| `budgetRequest.upsert` | `{id?, projectId, budgetDetailId, type, amount, currency?, justification, targetBudgetDetailId?, notes?}` (Draft only) |
| `budgetRequest.submit` | `{id}` — builds chain via `ApprovalService.buildBudgetRequestChain`; auto-Applies if the chain lands terminal-Approved in the same call |
| `budgetRequest.approve` | `{id, note?}` — advances chain; final approver auto-Applies the delta to `BudgetDetails` and rolls up `Budgets.totalPlanned` |
| `budgetRequest.reject` | `{id, reason}` — any Pending* → Rejected |
| `budgetRequest.revise` | `{id}` — Rejected → Draft; owner only |
| `budgetRequest.delete` | `{id}` — Draft only |
| `budgetRequest.listPending` | `{}` — every row in a Pending* state (used by reminder sweep + dashboards) |

**Reports (Phase 2f)**
| Action | Payload |
|---|---|
| `report.list` | `{}` — catalogue of reports the caller can see, with params + defaults + allowed formats |
| `report.run` | `{type, params}` — build a structured spec + preview data (no file produced) |
| `report.export` | `{type, format, params}` where `format ∈ pdf|xlsx|csv` — renders via `ReportRenderer` (temp Sheet → export URL for PDF/XLSX; in-memory for CSV), saves under `<DRIVE_ROOT>/reports/<YYYY>-<MM>/`, and writes an `AUDIT_ACTION.EXPORT` row. Returns `{fileId, fileUrl, filename, mimeType, size, rowCount, csv?}` (CSV also inlined so the browser can trigger an instant download) |

**Advanced Filter builder (Phase 2g)**
| Action | Payload |
|---|---|
| `filter.metadata` | `{}` — static field/operator/date-window catalogue for every registered resource. Cache client-side for the session |
| `filter.list` | `{resource}` — caller's private filters + seeded org / system starter filters for the resource, dedup'd by id, ordered by `sortOrder` then `name` |
| `filter.get` | `{id}` |
| `filter.upsert` | `{id?, resource, name, description?, filter, isDefault?, sortOrder?}` — create or update. `filter` is the compiled DSL `{combinator, conditions}`. Setting `isDefault=true` clears any prior default for the same `(user, resource)` inside a lock |
| `filter.delete` | `{id}` — soft-delete a user-owned filter. System filters (isSystem=true) are refused |
| `filter.setDefault` | `{id, isDefault?}` — pin/unpin as the resource's default |
| `filter.apply` | `{resource, filter}` — server-side preview `{count, total, sample: rows.slice(0, 5)}` for the "Preview count" button in the builder. Not used by production list views (those pass `advancedFilter` directly to the resource's `list` RPC) |

Every list RPC (`expense.list`, `cashAdvance.list`, `budgetRequest.list`, `project.list`, `employee.list`, `client.list`, `issue.list`, `pettyCash.listFunds`, `pettyCash.listEntries`) accepts an optional `advancedFilter` payload with the same shape and applies it after row-level ACL scoping.

**Bulk import (Phase 2h)**
| Action | Payload |
|---|---|
| `import.metadata` | `{}` — catalogue of resources the caller may import (each with column definitions, notes, `aggregateMode`, and `canImport` flag) + per-file limits (`maxRowsPerFile`, `maxFileSizeBytes`, `maxErrorsToReport`). Safe to call on every page load |
| `import.template` | `{resource}` — returns a `text/csv` template for the resource (headers row + one example row) |
| `import.dryRun` | `{resource, csvText \| csvBase64, filename?, params?}` — parse + validate WITHOUT persisting; writes a `DryRun` history row and returns `{totalRows, okRows, errorRows, sample[], errors[]}` |
| `import.run` | `{resource, csvText \| csvBase64, filename?, params?}` — parse + validate + apply per row via the target service's own `create` / `upsert` path so validation + audit + notifications stay intact. Writes a `Running` history row first, updates it to `Completed` / `CompletedWithErrors` / `Failed`. On any failure, writes a per-job errors CSV to `<DRIVE_ROOT>/imports/<YYYY-MM>/<resource>-errors-<jobId>.csv` and links it from the history row |
| `import.listJobs` | `{limit?, resource?}` — user's own history (all history for callers with `import.history.read.all`) |
| `import.getJob` | `{id}` |
| `import.downloadErrors` | `{id}` — returns `{csv, filename}` so the browser can trigger a native download |

The importer never bypasses the target service. Each imported row invokes `EmployeeService.create` / `ClientService.create` / `ProjectService.create` / `BudgetService.upsert` / `ExpenseService.upsert` / `PettyCashService.upsertEntry` under the caller's `ctx`, so every server-side rule (permissions, referential integrity, state-machine constraints, audit logging, notifications) still fires per row.

**Google Calendar sync (Phase 2i)**
| Action | Payload |
|---|---|
| `calendar.status` | `{}` — feature-flag state, calendar id/name/URL, per-config toggles (`syncProjects`, `syncMilestones`, `sendInvites`, `reminderMinutes`, `maxAttendees`, `sweepBatchSize`), and aggregate `stats` `{ total, synced, pending, failed, skipped, lastSyncedAt }` computed over the map rows the caller is authorised to see. Safe to call on every settings page load |
| `calendar.list` | `{status?}` — CalendarSyncMap rows visible to the caller, expanded with `projectNumber` / `projectName` / `projectStatus` for project rows and `milestoneName` / `milestoneDueDate` / `milestoneStatus` for milestone rows. Optional `status` filter (`Synced` \| `Pending` \| `Failed` \| `Skipped`) |
| `calendar.resyncProject` | `{projectId}` — manual "Sync now" that re-pushes the project + every milestone in a single lock. Returns `{project, milestones[], errors[]}` |
| `calendar.setEnabled` | `{enabled: boolean}` — Admin/OM only. Writes `ScriptProperties.CALENDAR_SYNC_ENABLED` so sync can be silenced without a redeploy |
| `calendar.runDailySync` | `{}` — on-demand version of the nightly reconciliation trigger. Processes pending + failed rows in batches of `Config.CALENDAR.SWEEP_BATCH_SIZE`. Returns `{ok, checked, synced, failed, skipped}` |

The sync is **server-authoritative and one-way**: `CalendarService` writes to a single org-level Google Calendar (auto-bootstrapped on first use and persisted via `ScriptProperties.CALENDAR_ID`). Every project/milestone mutation triggers a best-effort push via internal hooks in `ProjectService` and `MilestoneService` — errors are swallowed so a Calendar outage cannot fail an ERP write, and the map row transitions to `Failed`. The nightly `ReminderService._runCalendarSweep` (delegating to `CalendarService.runDailySync`) retries pending + failed rows in batches. Attendees are resolved to email addresses from the project manager (`Project.managerId`) plus every active `PROJECT_MANAGER` / `OPERATION_MANAGER` assignment on the project, capped at `Config.CALENDAR.MAX_ATTENDEES` (default 25) and validated against `REGEX.EMAIL`.

**OAuth scope required**: `https://www.googleapis.com/auth/calendar` (added to `appsscript.json`). Existing deployments must re-authorise on next open.

**Dark mode (Phase 2j)**

The UI theme is a single field (`Users.theme`) with values `light`, `dark`, or `auto` (blank = `auto`). Persistence flows through `auth.setTheme` (see catalog above), and the login / `auth.me` responses now include `user.theme` so the client applies the correct theme on every session bootstrap.

Client architecture:

1. **FOUC prevention** — a small synchronous inline script at the top of `layouts/Head.html` reads `localStorage.erp.theme` and sets `data-bs-theme` on `<html>` BEFORE Bootstrap paints. On `auto` / unset, it consults `matchMedia('(prefers-color-scheme: dark)')`.
2. **`ERP.theme` runtime** (in `assets/app.js.html`) exposes `getPreference()`, `getEffective()`, `apply(pref, opts)`, `set(pref)`, and `cycle()`. `apply` writes `<html>` attributes, refreshes `<meta name="theme-color">`, resets `Chart.defaults.color` / `.borderColor` from the current CSS variables, and dispatches a `themechange` DOM event. `set` also fires an `auth.setTheme` RPC — fire-and-forget so a Calendar-style backend hiccup keeps the local theme applied.
3. **Session integration** — `ERP.session.setUser` is wrapped so both `auth.login` and `auth.me` automatically mirror the server's `user.theme` into `localStorage.erp.theme` and call `ERP.theme.apply`. Logout via `ERP.session.clear` drops the mirrored user object; the theme survives because it lives under its own storage key (`erp.theme`) so the login page still respects the last-picked palette.
4. **OS listener** — a `matchMedia('(prefers-color-scheme: dark)')` change listener re-applies the effective theme while the user is on `auto`.
5. **Chart.js** — the dashboard subscribes to `themechange` and rebuilds its Chart.js instances (destroy + recreate) so palette, ticks, and grid flip instantly. `chartPalette()` reads its accent from `--erp-chart-line-1` and swaps between a light-mode categorical palette and a brighter dark-mode variant.

CSS tokens (defined on `:root`, overridden under `[data-bs-theme="dark"]`):

- Surfaces: `--erp-surface`, `--erp-surface-muted`, `--erp-surface-elevated`
- Borders: `--erp-border`, `--erp-border-strong`
- Text: `--erp-text`, `--erp-text-muted`, `--erp-text-subtle`, `--erp-text-inverse`
- Accent: `--erp-accent`, `--erp-accent-hover`, `--erp-accent-soft`, `--erp-accent-on`
- Status: `--erp-success`, `--erp-warning`, `--erp-danger`
- Shadows / veils: `--erp-shadow-sm`, `--erp-shadow-md`, `--erp-shadow-card`, `--erp-loader-veil`
- Auth backdrop: `--erp-auth-gradient`
- Chart palette: `--erp-chart-line-1`, `--erp-chart-line-1-fill`, `--erp-chart-tick`, `--erp-chart-grid`

Bootstrap-native components (`.card`, `.table`, `.modal`, `.form-*`, `.btn`, `.alert`, `.badge`, `.dropdown-menu`, `.text-bg-*`) inherit dark variants automatically from Bootstrap 5.3.x's `[data-bs-theme]` hook — no per-component overrides.

A `@media print` block forces the light palette regardless of the runtime theme (dark PDFs are unreadable) and hides shell chrome (sidebar, navbar, toasts, page loader, theme toggle, button rows, modal footers, elements with `.no-print`).

**Timesheet (Phase 3a)**
| Action | Payload |
|---|---|
| `timesheet.list` | `{status?, employeeId?, weekStartDate?, mine?, awaitingMe?}` — scope-filtered (`own` for employees, `team` for PMs based on project-manager assignments, `all` for OM / Admin / Director / Finance). `awaitingMe` narrows to Submitted rows the caller can approve |
| `timesheet.get` | `{id}` — full header + entries + employee display fields |
| `timesheet.myCurrentWeek` | `{weekStartDate?}` — returns the existing header for the caller's current week (or the given week when passed a Monday ISO), or a virtual Draft (empty entries) if none exists yet. Never persists |
| `timesheet.upsertWeek` | `{id?, employeeId?, weekStartDate, notes?, entries: [{date, projectId?, milestoneId?, hours, billable?, description?}]}` — create-or-full-replace. Employees may only touch their own week; scope-`all` callers can edit anyone's. Any edit resets a previously Rejected week back to Draft |
| `timesheet.submit` | `{id}` — Draft/Rejected → Submitted; notifies every active PM of every project referenced in the entries plus all OM users as fallback |
| `timesheet.approve` | `{id}` — Submitted → Approved; PM must be the active PM of at least one project touched by the entries, or the caller must have scope `all` |
| `timesheet.reject` | `{id, reason}` — Submitted → Rejected; reason ≤ 500 chars |
| `timesheet.lock` | `{ids: [id, ...]}` — Approved → Locked; scope `all` only. Bulk-tolerant: returns a per-id `results[]` with `{id, ok, error?, status?}` |
| `timesheet.unlock` | `{ids: [id, ...]}` — Locked → Approved; scope `all` only |
| `timesheet.stats` | `{}` — current-vs-previous week rollup used by the module list-view metrics + dashboards |
| `timesheet.runWeeklyReminder` | `{}` — scope `all` only. Ad-hoc trigger for the Friday-nag sweep; normally invoked from `runDailyReminders` |
| `timesheet.runAutoLock` | `{}` — scope `all` only. Ad-hoc trigger for the auto-lock sweep; guards on `Config.TIMESHEET.AUTO_LOCK_AFTER_DAYS` |

State machine:

```
Draft ─────────► Submitted ──► Approved ──► Locked
   ▲                │
   └──────── Rejected  (with reason; edit returns to Draft)
```

Design notes:

- **Approver semantics** — timesheets don't run through `ApprovalService`'s multi-step chain. There's a single approval step routed to "any PM of any project touched by the week's entries, OR any OM/Admin". A user with `timesheet.approve` scope `all` can always act. `TimesheetService._canAct(record, 'approve', ctx)` is the single source of truth for the guard.
- **Employee week resolution** — `TimesheetService._selfEmployee(ctx)` looks up the caller's linked employee record via `ctx.employeeId`. Users without a linked employee cannot open a timesheet. Admins with no employee link can still approve on behalf of others because of scope `all`.
- **`weekStartDate` normalisation** — the server calls `DateUtil.startOfWeek(iso, Config.TIMESHEET.WEEK_START)` on every upsert so a caller passing "any day in the week" gets folded to the correct Monday. `TimesheetValidator.validateUpsertWeek` refuses non-Monday inputs before service logic runs to give a clean error message.
- **Full-replace entries** — the writer path deletes every existing entry for the timesheet and re-inserts. This trades a few extra writes per save for a dead-simple client contract (just PUT the whole grid). Because a week has ≤ 7 × ~5 entries in practice, the tradeoff is fine.
- **Approval Inbox integration** — `ApprovalController` fans out to `TimesheetService.list({ awaitingMe: true })` alongside expenses / budgets / cash advances. Timesheet rows carry `currency: 'h'` as a hint so the inbox UI renders "12.5 h" instead of a currency amount. `currentStepRole` is hard-coded to `'PM'` and `totalSteps` = 1 because the single-approval model has no chain.
- **Notifications** — new `NOTIFICATION_CATEGORY.TIMESHEET` (default in-app + email on for all roles). Emitters:
  - `emitTimesheetSubmitted(record, recipientUserIds, ctx)` — to PMs of touched projects + OM.
  - `emitTimesheetApproved(record, recipientUserIds, ctx)` — to the employee.
  - `emitTimesheetRejected(record, recipientUserIds, ctx, reason)` — to the employee.
  - `emitTimesheetLocked(record, recipientUserIds, ctx)` — to the employee (audit-style FYI).
  - `emitTimesheetReminder(record, recipientUserIds)` — Friday nag, fired by `runWeeklyReminderSweep`.
- **Reminders + auto-lock** — `TimesheetService.runWeeklyReminderSweep(bucket)` guards internally on `Config.TIMESHEET.REMINDER_DAY` / `REMINDER_HOUR`; `TimesheetService.runAutoLockSweep(bucket)` guards on `AUTO_LOCK_AFTER_DAYS` (0 disables). Both are called from `ReminderService.runDailyReminders` so no new trigger is needed — the existing 07:00 daily trigger picks them up. The Friday-15:00 timing means the daily 07:00 run misses the nag; the nag only fires on manual invocation from the ad-hoc RPCs unless orgs move the trigger later or invoke via the UI on Friday.
- **Feature flag** — `Config.FEATURES.TIMESHEET`. Sidebar entry, dashboard cards, and approval-inbox filter all carry `data-feature="TIMESHEET"`.

**Client Portal (Phase 3c-α)**

External-tenant, read-only front door. Everything under a single `portal.*` prefix so the client-facing attack surface is unambiguous. Public routes (session-optional) live in `Constants.PUBLIC_ACTIONS`; authenticated routes are all guarded by `_clientOnly` which requires `ctx.roleCode === 'CLIENT'` regardless of what the permissions matrix says.

| Action | Auth | Payload |
|---|---|---|
| `portal.auth.login` | public | `{email, password, remember?}` — issues a CLIENT session with `session.clientId` populated |
| `portal.auth.forgot` | public | `{email}` — silent on unknown email; emails a 30-min reset link with `?app=portal&route=reset&token=…&email=…` |
| `portal.auth.reset` | public | `{email, token, newPassword}` — constant-time token compare via `Hasher_.constantTimeEqual_`; destroys all active sessions for the user on success |
| `portal.auth.logout` | CLIENT | `{}` |
| `portal.auth.me` | CLIENT | `{}` — bootstraps the SPA with `{user, permissions}` |
| `portal.auth.changePassword` | CLIENT | `{oldPassword, newPassword}` — forces re-login |
| `portal.dashboard` | CLIENT | `{}` — `{counts: {active, completed, total}, nextMilestone, upcomingMilestones}` for the caller's own client only |
| `portal.project.list` | CLIENT | `{}` — projects for `ctx.clientId` only, sanitised via `_scrubProject` (no manager/contract value/notes) |
| `portal.project.get` | CLIENT | `{id}` — tenant-verified; returns `NotFound` (not `PermissionDenied`) on foreign IDs so nothing leaks |
| `portal.milestone.listByProject` | CLIENT | `{projectId}` — sanitised via `_scrubMilestone` (no weight) |
| `portal.files.list` | CLIENT | `{projectId}` — walks whitelisted Drive subfolders (`Config.PORTAL.VISIBLE_SUBFOLDERS`, default `contracts` + `photos` + `reports`); `receipts/` is excluded because per-expense subfolder names leak internal IDs |

Shell branching:

```
GET /exec?app=portal          → Router.doGet → PortalShell.html + portal.js runtime
GET /exec (default)           → AppShell.html (staff)
```

`doGet` also checks `Config.FEATURES.CLIENT_PORTAL` — if the flag is off, requests for `?app=portal` fall back to the staff shell.

Design notes:

- **Tenant isolation** — every `portal.*` handler reads `ctx.clientId` from the session and *ignores* any client-supplied `clientId` in the payload. `portal.project.get` and `portal.files.list` re-read the project record and refuse to answer when `project.clientId !== ctx.clientId`.
- **Sanitiser layer** — `PortalService._scrubProject / _scrubMilestone / _scrubFile` are the source of truth for the CLIENT-visible contract. Adding a new field to those functions is the *only* way to expose it to a client.
- **Session shape** — extended `SessionStore.create(userId, roleCode, employeeId, options, meta)` where `options` can be `{remember, clientId, ttlMs}`. Existing staff-side calls (`create(userId, role, empId, remember, meta)`) still work because the signature accepts a boolean or an object in position 4.
- **Own auth path** — `ClientAuthService` mirrors `AuthService` symbol-for-symbol but writes to `ClientUsers` and never invokes the staff-only Employee auto-link. This keeps the two flows fully separable so a future SSO / magic-link migration touches both in parallel.
- **Session TTL** — client sessions default to `Config.PORTAL.SESSION_IDLE_MINUTES` (2 h). "Remember me" caps at `SESSION_REMEMBER_DAYS` (7 d, vs staff 30 d). Rationale: the portal only exposes read data but is still an external attack surface — short expiry limits stolen-token blast radius.
- **Lock-out** — `Config.PORTAL.LOGIN_MAX_ATTEMPTS` (default 8) lives independently of `Config.LOGIN_MAX_ATTEMPTS`. An attacker enumerating passwords against the portal cannot lock a staff user out because the failed-login counter for staff lives on a different row in a different sheet.
- **Feature flag** — `Config.FEATURES.CLIENT_PORTAL`. `PortalService._requireFeature` throws when off; sidebar / topbar / server-side routing all gate on this one boolean.

**Notification Channels (Phase 3g — Telegram + Google Chat)**

Two side-channels bolted onto the existing Bell + email delivery
stack. Every emit passes through `NotificationService._emitToMany`
which now sets one `<channel>Status='pending'` column per opted-in +
bound channel; a per-channel worker sweeps the pending rows on a
schedule. The user-preferences layer, the `Notifications` row, and
the workers are the entire abstraction — adding a third channel
(Slack, Discord, LINE) is 1 new service + 4 sheet columns + 2 pref
booleans + 3 routes on this controller. No plumbing changes.

| Action | Auth | Payload |
|---|---|---|
| `channels.getStatus` | any | `{}` — returns `{features, telegram, chat}` — feature flags + per-binding state (`Pending` / `Active` / `Disabled`) |
| `channels.telegram.generateCode` | any | `{}` — returns `{code: '123456', expiresAt, ttlMinutes}` — a **one-shot** 6-digit code, only ever returned once |
| `channels.telegram.unlink` | any | `{}` — disables the binding + sends courtesy notice to the chat |
| `channels.telegram.test` | any | `{}` — sends "Test message" to the Active binding |
| `channels.chat.bind` | any | `{webhookUrl, displayName?}` — validates against `chat.googleapis.com/v1/spaces/…` with required `key=` + `token=` params, upserts binding in `Pending` |
| `channels.chat.unlink` | any | `{}` |
| `channels.chat.test` | any | `{}` — sends canned "Test message" via the webhook, flips binding to `Active` on success |

Channel delivery flow (outbound):

```
NotificationService.emit*  →  _emitToMany
   ├── UserPreferencesService.effectiveFor(user, category)
   │       → { inAppEnabled, emailEnabled, telegramEnabled, chatEnabled }
   ├── UserNotificationChannelRepository.findByUserAndChannel(user, TELEGRAM)
   │       → binding.status === Active ?  wantsTelegram = true
   └── NotificationRepository.insertMany([{
           ...body,
           emailStatus:    prefs.emailEnabled    ? 'pending' : '',
           telegramStatus: wantsTelegram         ? 'pending' : '',
           chatStatus:     wantsChat             ? 'pending' : '',
       }])
                     ↓ (async)
processTelegramQueue() [every 15 min]
   ├── LockService.getScriptLock()
   ├── NotificationRepository.findAll().filter(telegramStatus==='pending')
   └── per row:
         binding = UserNotificationChannelRepository.findByUserAndChannel(userId, TELEGRAM)
         result  = TelegramService._sendMessage(binding.identifier, text)
         NotificationRepository.update(id, {telegramStatus:'sent'|'failed', telegramAttempts++, telegramSentAt, telegramError})
         AuditService.log({action:'SEND', module:'notificationChannel', ...})
```

Same structure for `processGoogleChatQueue()`. Retryable failures
(HTTP 429 / 5xx / transport) leave the row `pending` for the next
sweep; non-retryable (401 / 403 / 4xx) flip to `failed` immediately.

Channel inbound flow (Telegram-only, long-polling):

```
pollTelegramUpdates()  [every 5 min]
   ├── LockService.getScriptLock()
   ├── PropertiesService.getProperty('TELEGRAM_LAST_UPDATE_ID') → offset
   ├── HTTP POST /getUpdates {offset+1, allowed_updates:['message']}
   └── per update:
         if '/start'  → send welcome
         if '/help'   → send command list
         if '/link 123456' →
             UserNotificationChannelRepository.findByPendingCode(code)
             .update({identifier: chatId, status: Active, verifiedAt})
             AuditService.log({action:'LINK'})
             send confirmation
         if '/unlink' → set status Disabled, audit UNLINK, send farewell
   └── PropertiesService.setProperty('TELEGRAM_LAST_UPDATE_ID', maxId)
```

Design notes:

- **No public webhook, no `doPost`**. The `appsscript.json` deployment
  stays `access: DOMAIN`. Long-polling with a 0-second `timeout`
  (short-poll) keeps every invocation well under Apps Script's 6-min
  ceiling. Trade-off: `/link` latency is bounded by
  `Config.NOTIFICATION_CHANNELS.TELEGRAM.POLL_EVERY_MINUTES` (default 5).
- **Feature-flag gating at three layers**: `_emitToMany` checks
  `Config.FEATURES.TELEGRAM/GOOGLE_CHAT` before queuing; workers
  early-return when the flag is off (also for missing bot token in
  Telegram's case); the UI hides the toggle columns and cards when
  the flag is off. Flipping either flag is a single-line edit + no
  redeploy.
- **Token secrecy** — `TELEGRAM_BOT_TOKEN` lives only in
  `ScriptProperties`. It is **never logged**, never sent to the
  client, never returned from an RPC. `setupTelegramBot('<token>')`
  validates via `getMe` before persist; passing `''` clears it.
- **Verification code is one-time-visible.** The 6-digit Telegram
  code is returned exactly once from `channels.telegram.generateCode`
  and never re-exposed by `channels.getStatus`. Losing the code =
  regenerate.
- **Chat URL is the credential.** Anyone with the webhook URL can
  post to the space. `GoogleChatService.validateWebhookUrl` enforces
  the `chat.googleapis.com` host + required `key=`/`token=` params so
  users can't paste a stolen URL from a look-alike domain by accident.
  Rotating = delete the Chat-side webhook + re-add + re-bind.
- **Rate-limit posture** — Telegram Bot API: 30 msg/sec global, 1/sec
  per chat. GC webhook: ~60/min per space. Workers cap
  `MAX_PER_RUN=30` at 15-min intervals + 120 ms sleep between sends,
  so a run tops out at ~4 msg/sec — an order of magnitude under
  either provider's ceiling. 429 responses respect the `retry_after`
  hint (Telegram) up to a per-call sleep cap of 5×`RETRY_BASE_DELAY_MS`.
- **Audit trail** — three new actions on `AUDIT_MODULE.NOTIFICATION_CHANNEL`:
  `LINK` (code issued, binding activated), `UNLINK` (from UI / chat /
  admin), `SEND` (one row per outbound attempt, success or terminal
  failure). Retryable failures are NOT audited per attempt to avoid
  noise — only the final `sent` or `failed` outcome is logged.
- **UI feature detection** — the Preferences page fetches
  `channels.getStatus` on load and toggles both the two extra table
  columns AND the two binding cards on/off based on the returned
  `features` map. No client-side check for the token or ScriptProperties.

**Dashboard**
| Action | Payload |
|---|---|
| `dashboard.director` | `{}` |
| `dashboard.pm` | `{}` |
| `dashboard.finance` | `{}` |
| `dashboard.employee` | `{}` |

**Notification**
| Action | Payload |
|---|---|
| `notification.list` | `{page, unreadOnly}` |
| `notification.markRead` | `{id}` |
| `notification.markAllRead` | `{}` |
| `notification.unreadCount` | `{}` |

**Settings / Admin**
| Action | Payload |
|---|---|
| `user.list` | pagination |
| `user.create` | `{email, roleId, employeeId, tempPassword?}` |
| `user.update` | `{id, roleId, status}` |
| `user.resetPassword` | `{id}` (admin action) |
| `setting.get` | `{key}` |
| `setting.set` | `{key, value}` |
| `role.list` | `{}` |
| `role.permissions` | `{roleId}` |

### 8.4 Layer Contracts

**Controller Responsibility**
- Parse & validate structural payload (shape only)
- Check permission (`PermissionService.can(user, resource, action)`)
- Call Service
- Wrap in standard response envelope
- Never touch Sheet directly

**Service Responsibility**
- Business logic
- Cross-repository orchestration
- Trigger notifications, audit logs
- Transaction management via LockService
- Cache invalidation

**Repository Responsibility**
- Pure data access
- CRUD only
- Return domain objects (not raw arrays)
- No business logic

**Validator Responsibility**
- Field-level validation (format, range, enum)
- Cross-field validation (endDate ≥ startDate)
- Return `{ok, errors}` object

### 8.5 Sample Layer Trace (Create Assignment)

```
Client → google.script.run.api('assignment.create', payload)
   ↓
Router.dispatch('assignment.create', payload)
   ↓
AssignmentController.create(payload, currentUser)
   ├── PermissionService.require(user, 'assignment', 'create', 'team')
   ├── AssignmentValidator.validateCreate(payload)
   └── AssignmentService.create(payload, currentUser)
        ├── LockHelper.withLock(() => {
        │     ├── ProjectRepository.findById(projectId) [verify exists & active]
        │     ├── EmployeeRepository.findById(employeeId) [verify exists & available]
        │     ├── AssignmentRepository.create(record)
        │     ├── NotificationService.enqueue({userId: employee.userId, ...})
        │     ├── AuditService.log({action: CREATE, module: 'assignment', ...})
        │     └── CacheHelper.invalidate(['asn:byProject:'+prjId, 'asn:byEmployee:'+empId])
        │   })
        └── return {id}
   ↓
Response.ok({id})
   ↓
Client onSuccess({ok: true, data: {id}})
```

### 8.6 Concurrency Model

- **All write operations** wajib `LockHelper.withLock(fn, timeoutMs)` (default 20s)
- Lock scope: Script-wide (`LockService.getScriptLock()`)
- Timeout → return error `LOCK_TIMEOUT` ke client, UI show toast retry
- Read operations non-locking (eventual consistency OK)

### 8.7 Batch Write Optimization

- Untuk operasi menulis > 5 rows: gunakan `sheet.getRange().setValues([...])` sekali, bukan loop
- Untuk operasi cross-sheet: kumpulkan dulu, commit di akhir dalam satu lock
