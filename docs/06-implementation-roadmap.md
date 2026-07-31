# Doc 06 — Implementation Roadmap

## Section 12. Implementation Plan

Estimasi berbasis single senior dev bekerja part-time (~15 jam/minggu). Sesuaikan ratio bila tim lebih besar.

### 12.1 Overview Timeline

| Phase | Duration | Focus | Deliverable |
|---|---|---|---|
| **Phase 0** | 1 minggu | Setup & Foundation | Repo, clasp, base structure, seed script |
| **Phase 1a** | 2 minggu | Auth + RBAC + User Mgmt | Login working, 7 roles seeded, permission engine |
| **Phase 1b** | 2 minggu | Employee + Master Data | Employee CRUD, departments, positions |
| **Phase 1c** | 2 minggu | Client + Project | Client mgmt, Project CRUD + Milestones |
| **Phase 1d** | 2 minggu | Assignment Engine ⭐ | Many-to-many multi-role assignments |
| **Phase 1e** | 3 minggu | Budget + Expense | Budget planning, expense with approval workflow |
| **Phase 1f** | 1 minggu | Dashboard + Notifications | 4 role-based dashboards, notification center |
| **Phase 1g** | 1 minggu | Polishing & UAT | Bug fixes, UX polish, user acceptance |
| **Phase 2** | 4–6 minggu | Nice-to-have | Issues, Petty Cash formal, Reports export |
| **Phase 3** | On demand | Future features | Timesheet, portal, integrations |

**Total Phase 1 (MVP): ~14 minggu (~3.5 bulan)**.

### 12.2 Phase 0 — Foundation (Week 1) ✅ DONE

**Goal**: Sistem base ready untuk development modul.

Tasks:
- [x] Setup Google Apps Script project
- [x] Buat Google Sheet database dengan 18 sheets (per section 3.4)
- [x] Setup clasp + local repo + `.clasp.json`
- [x] `package.json`, `.gitignore`, ESLint config
- [x] `appsscript.json` manifest (timezone, oauth scopes)
- [x] Buat root Drive folder untuk file storage
- [x] `00__Config.gs` — SPREADSHEET_ID, DRIVE_ROOT_FOLDER_ID, thresholds
- [x] `00__Constants.gs`, `00__Enums.gs`, `00__Permissions.gs`
- [x] `01__Router.gs`, `01__Session.gs`, `01__Response.gs`, `01__Errors.gs`, `01__Logger.gs`
- [x] `02__IdGenerator.gs`, `02__Hasher.gs`, `02__DateUtil.gs`, `02__ValidatorUtil.gs`, `02__CacheHelper.gs`, `02__LockHelper.gs`, `02__DriveHelper.gs`
- [x] `03__BaseRepository.gs` — abstract CRUD atas sheet
- [x] `07__OnInstall.gs` — seed Roles, BudgetCategories, admin user
- [x] Test manual: install → seed berhasil → shell rendered via /dev URL

Definition of Done: bisa run `onInstall()` sekali sukses, sheet ter-populate seed data. **Achieved 2026-07-28.**

### 12.3 Phase 1a — Auth + RBAC (Weeks 2–3) ✅ DONE

Tasks:
- [x] `UserRepository`, `RoleRepository`, `PermissionRepository`, `AuditLogRepository`
- [x] `AuthService` (login, logout, forgot, reset, changePassword, me)
- [x] `PermissionService` (can, require, scoped queries, listForRole)
- [x] `AuditService` (sensitive-field masking, immutable append)
- [x] `EmailService` (password-reset + password-changed notice)
- [x] `AuthValidator` (login / forgot / reset / changePassword)
- [x] `AuthController` — 6 RPC routes: `auth.{login, logout, forgot, reset, changePassword, me}`
- [x] Seed 7 roles + permission matrix (already delivered in Phase 0)
- [x] UI: Login, Forgot, ResetPassword, ChangePassword pages
- [x] UI: AppShell layout + Sidebar + Navbar (empty content shell)
- [x] Client-side session-aware router: shell-mode toggle, auth guards, `ERP.can()` helper
- [x] Session middleware di Router (setiap request cek auth kecuali PUBLIC_ACTIONS)
- [x] AuditLog untuk login / logout / login_failed / password_change / password_reset / permission_denied
- [x] Email template: password reset + password-changed notice
- [ ] Manual test: 7 roles login sukses, forgot password flow, permission denied UI (**pending — first login via `/exec` URL**)

Definition of Done: 7 role user bisa login, dashboard placeholder tampil, permission check kerja server-side. **Code delivered 2026-07-28; awaiting end-to-end user test.**

### 12.4 Phase 1b — Employee & Master Data (Weeks 4–5) ✅ DONE

Tasks:
- [x] `EmployeeRepository`, `DepartmentRepository`, `PositionRepository`
- [x] `EmployeeService`, `DepartmentService`, `PositionService` (audit-logged, permission-checked, lock-guarded)
- [x] `EmployeeValidator`, `DepartmentValidator`, `PositionValidator`
- [x] `EmployeeController` (7 routes) + `MasterDataController` (10 routes)
- [x] UI: EmployeeList (table + search + dept/availability/employment filters), EmployeeForm modal, deactivate/restore actions
- [x] Employee detail (tabbed w/ assignment history placeholder) — **deferred to Phase 1d** where assignment data exists
- [x] Master Department & Position CRUD via `settings` route (Admin only)
- [x] Employee availability status manual switch via form; `employee.setAvailability` lightweight RPC for future auto-flip
- [ ] Bulk import (CSV) — deferred to Phase 2
- [x] Referential integrity: Department/Position cannot be deleted while any Employee references them
- [x] Auto-generated `employeeNumber` in the format `EMP-<year>-####`
- [x] Auto-created Drive folder per employee under `<root>/employees/<employeeNumber>`
- [ ] Manual test: CRUD employee, filter, search, department transfer (**pending user validation**)

### 12.5 Phase 1c — Client & Project (Weeks 6–7) ✅ DONE

Tasks:
- [x] `ClientRepository`, `ClientService`, `ClientController`, `ClientValidator` (6 RPC routes)
- [x] UI Client: List (search + industry filter) + Form modal
- [x] `ProjectRepository`, `MilestoneRepository` (with by-project cache index)
- [x] `ProjectService`, `MilestoneService` (progress auto-recompute after every milestone mutation)
- [x] `ProjectValidator`, `MilestoneValidator`
- [x] `ProjectController` (13 routes: 7 project + 6 milestone)
- [x] Auto-generate `projectNumber` (`PRJ-YYYY-####` via IdGenerator.nextSequential + LockHelper.withLock)
- [x] Drive folder auto-create per project (`<root>/projects/<PRJ-####> - <Client> - <Name>/{contracts,receipts,photos,reports}`)
- [x] UI Project: List (5 filters), Form (multi-step wizard: Info → Timeline → Milestones), Detail (tabbed)
- [x] UI Project Detail: Overview + Milestones (Team/Budget/Expenses tabs shown as placeholders — enabled in Phase 1d/1e)
- [x] Milestone CRUD + one-click "Complete" (auto-stamps `completedAt`)
- [x] Project progress auto-calc from milestones (weighted average when weights are set, evenly averaged otherwise)
- [x] Referential integrity: client cannot be deactivated while any project references it
- [ ] Manual test: create project, milestones, mark complete, check progress (**pending user validation**)

### 12.6 Phase 1d — Assignment Engine (Weeks 8–9) ✅ DONE

**⭐ Core requirement — banyak PM/OM per project, banyak project per employee**

Tasks:
- [x] `AssignmentRepository` dengan efficient index (cache: byProject, byEmployee, byId + `findActiveInRange` for workload/overlap)
- [x] `AssignmentService` (list, get, create, createBulk, update, cancel, complete, workloadReport)
- [x] `AssignmentValidator` — hard rules (FK, allocation 0-100, date range, enums) via ValidatorUtil; soft warnings (allocation > 100%, duplicate role, outside project window) surfaced in `response.meta.warnings`
- [x] `AssignmentController` — 8 RPC routes under `assignment.*`
- [x] UI: **By project** tab — grouped by role with active-allocation per group, edit/complete/cancel row actions
- [x] UI: **By employee** tab — Active / History sections + total active allocation banner (flags > 100%)
- [x] UI: **AssignmentForm** modal — always-mounted at AppShell level; three modes (single create, single edit, bulk create with multi-select + search); warnings shown inline
- [x] UI: **Workload** tab — simple table per employee × total active allocation for a window (default: current month), flags anyone > 100% with a badge + progress bar
- [x] UI: Project Detail **Team** tab — replaces Phase 1c placeholder; read-only grouped view + "Add team" (bulk modal) + "Manage" link → assignments page
- [x] UI: Employee Detail (was deferred from Phase 1b) — Profile + Assignments tabs, active allocation stat card, link to full assignments page
- [x] Audit log complete field diff on update (`AuditService.log` with `oldValue`, `newValue`, `diff`)
- [x] Historical assignments preserved — cancel is a status transition, not a soft delete; visible under "History" section in employee timeline and "Cancelled" filter on by-project view
- [x] Referential integrity: project + employee existence checked before insert; assignment survives after either side goes inactive so the audit trail is preserved
- [ ] Notifications on assignment create/update/cancel — **deferred to Phase 1f** (notification module lands there; audit-log entries are captured now so the in-app bell can back-fill from history when it ships)
- [ ] Manual test — **pending user validation**:
  - 1 employee assigned ke 3 project berbeda dengan role berbeda
  - 1 project punya 2 PM + 3 developer + 1 QA
  - Cancel assignment → status Cancelled, tetap muncul di history
  - Filter by role di project detail
  - Workload report shows over-allocated employees with red flag

Definition of Done: many-to-many multi-role fully functional dengan UI intuitif. **Code delivered 2026-07-28.**

### 12.7 Phase 1e — Budget + Expense (Weeks 10–12)

Ships as **two sequential PRs** so Budget planning can be smoke-tested
before Expense + Approval chain lands.

#### 12.7.α Phase 1e-α — Budget planning + approval (this PR)

Tasks:
- [x] `BudgetRepository`, `BudgetDetailRepository`, `BudgetCategoryRepository`
  (uniqueness on projectId + fiscalYear, code-uniqueness for categories,
  cache invalidation by id / project / year / (project,year))
- [x] `BudgetValidator` — hard rules (FK, amount ≥ 0 & max 2 dp, dup
  categoryId in grid, code shape); soft warnings live in the service
- [x] `BudgetService`:
    - `upsert` — single "save the grid" entrypoint; diffs details in place
      when status ∈ {Draft, Revised}, refuses if Submitted/Approved
    - `submit` (Draft/Revised → Submitted)
    - `approve` (Submitted → Approved) — sets `approvedBy` + `approvedAt`
    - `reject` (Submitted → Rejected) — requires a reason, appends it
      to notes with a timestamped `[Rejected on …]` header
    - `revise` (Rejected → Revised) — owner reopens for edits
    - `remove` — soft-delete a Draft budget + its details
- [x] `BudgetCategoryService` — admin CRUD; system categories can be
  renamed but code + delete are locked
- [x] `BudgetController` — routes: `budget.list/.get/.upsert/.submit/
  .approve/.reject/.revise/.delete` + `budgetCategory.*`
- [x] Soft warnings on upsert/submit:
    - `OVER_DIRECTOR_THRESHOLD` — total > `Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD`
    - `CATEGORY_HEAVY` — a single line item takes > 80% of the total
    - `EMPTY_CATEGORY` — a line item with plannedAmount = 0 kept in the
      grid
- [x] UI: **Budget list** — filters by project + fiscal year + status,
  status badges, deep link to detail
- [x] UI: **Budget form** — modal grid (project × fiscal-year picker →
  category × plannedAmount table + notes + running total). Editing a
  budget locks project + fiscalYear (they are the unique key). Grid
  editor supports Add-one-category, Add-every-category, per-row remove
- [x] UI: **Budget detail** — 3-stat card (Planned / Realized /
  Remaining), line-item table with columns for planned + realized +
  remaining, approve / reject / revise / edit / delete actions gated
  by both status and `ERP.can('budget', …)`
- [x] UI: Settings → **Budget Categories** CRUD tab — mirrors the
  Departments / Positions pattern, plus a description field and a
  system-lock indicator
- [x] UI: Project Detail → **Budget** tab lit up — replaces the Phase 1c
  disabled placeholder; shows per-year budgets for this project with
  deep link into the full detail
- [x] `FormatUtil.currency` — server-side currency formatter for warning
  messages, locale-aware via `Config.DEFAULT_CURRENCY`
- [x] Demo seed additions in `SeedDemoData.gs`:
    - 4 budgets covering every workflow state (Approved over threshold,
      Submitted, Draft, Approved on a Completed project)
    - Line items reference the 9 system categories seeded by OnInstall
    - Seed backfills MA codes for the inserted rows via
      `OnInstall.migrateBudgetAddMaCode()`
- [x] **Mata Anggaran (MA) codes** — every budget line gets an auto
  code (`MA-01`, `MA-02`, …) that is **stable per (project, category)**:
  same category on FY 2026 + FY 2027 shares the same MA, so Indonesian
  accounting can track a line's spend across years. Assignment lives in
  `BudgetService._assignMaCodes`, backed by
  `BudgetDetailRepository.findByBudgetIds`. `maCode` shows in the form
  grid (as `auto` before save) and on the detail line-item table, and
  the detail list is sorted by MA sequence
- [x] `migrateBudgetAddMaCode()` — idempotent top-level migration that
  adds the `maCode` column to an existing sheet and backfills existing
  rows using the same per-project MA rules. Runs automatically at the
  tail of `seedDemoBudgets()` so demo data is always MA-populated
- [x] Audit log entries use `AUDIT_ACTION.APPROVE` / `REJECT` for
  approval decisions (distinct from generic UPDATE) — so the inbox
  in Phase 1f can back-fill decision history
- [ ] Notifications on submit / approve / reject — **deferred to Phase 1f**
  (audit-log entries are already captured for back-fill)
- [ ] Multi-step Director approval for budgets > `BUDGET_DIRECTOR_THRESHOLD`
  — **deferred to Phase 1e-β**, will reuse the approval-chain engine
  built there; today we surface a soft warning and let a single
  Finance/Director approval finalize the budget
- [ ] Manual test — **pending user validation**:
    - Draft → submit → approve happy path
    - Draft → submit → reject with reason → revise → resubmit → approve
    - Over-threshold soft warning fires
    - Delete a Draft (with line items) succeeds; delete an Approved
      budget is refused
    - Budget Categories tab: rename a system category (name change
      persists, code is locked); delete a custom category with no
      references succeeds

Definition of Done: budget-only workflow fully functional; Expenses,
Director-two-step, and email notifications ship in the next PRs.

#### 12.7.β1 Phase 1e-β1 — Expense + single-step approval + auto realization (this PR)

Tasks:
- [x] `ExpenseRepository`, `ExpenseAttachmentRepository`
      (cache invalidation by id / number / project / MA / requester;
      denormalized `budgetId` + `categoryId` + `maCode` cached on insert
      so list views don't join)
- [x] `ExpenseValidator` — hard rules (FK, amount > 0, expenseDate sane,
      description/vendor shape); soft warnings live in the service
- [x] `ExpenseService`:
    - `upsert` — create Draft / update Draft (owner-only unless
      `expense.update.all`); refuses on non-Draft rows
    - `submit` (Draft → Submitted)
    - `approve` (Submitted → Approved, any user with `expense.approve` /
      `.finance` / `.director`)
    - `reject` (Submitted → Rejected, reason required, `[Rejected on …]`
      appended to notes)
    - `revise` (Rejected → Draft, owner reopens for edits)
    - `pay` (Approved → Paid, requires `expense.markPaid`) — **auto
      realization**: on Paid we increment `BudgetDetail.realizedAmount`
      for the referenced MA and roll up `Budget.totalRealized`. Header
      status is rolled back if realization ever fails
    - `remove` — soft-delete a Draft + trash its Drive receipts
    - `attachReceipt` / `removeAttachment` — Drive upload/trash inside a
      per-expense folder under the project's `receipts/`
- [x] `ExpenseController` — routes:
      `expense.list/.get/.upsert/.submit/.approve/.reject/.revise/.pay/.delete`
      + `expense.attachReceipt/.removeAttachment`
- [x] Soft warnings on upsert / submit / approve:
    - `MA_OVER_BUDGET` — this expense would push the MA line's realized
      total over the planned amount
    - `MA_ON_UNAPPROVED_BUDGET` — the MA sits on a Draft / Submitted /
      Rejected budget (approver decides whether to proceed)
    - `BUDGET_TOTAL_OVER` — the whole Budget's realized + this expense
      exceeds totalPlanned
    - `NO_RECEIPT` — surfaces on submit if the expense has zero
      attachments (approver may reject)
- [x] `DriveHelper.ensureExpenseFolder` + `.uploadBase64` +
      `.trashFile` — receipts land in `<project folder>/receipts/EXP-YYYY-####/`;
      one folder per expense
- [x] UI: **Expense list** — filters by project + status + date range +
      "only mine"; status buckets sort pending states first; status
      badges match the shared Budget palette
- [x] UI: **Expense form (modal)** — project → MA cascade (fetches every
      budget on the project and groups MAs by fiscal year × budget status;
      Approved budgets appear first, Draft/Submitted flagged as a soft
      warning); amount + expense date + description + vendor + payment
      method + notes; receipts uploader (multiple files, base64 encoded
      in the browser, uploaded after Save Draft in a sequential queue)
- [x] UI: **Expense detail** — 3-stat card (Amount / MA / Status),
      full audit fields (requester / approver / payer), receipts gallery
      with image previews, action buttons gated by status + permissions
- [x] UI: **Budget detail line item table** — each MA row now has a
      "+ Expense" affordance that opens the expense form pre-filled for
      that (project, MA) pair (via sessionStorage so it survives the hash
      navigation); realized amounts appear in red when over-planned
- [x] Demo seed (`SeedDemoData.seedExpenses`) — 6 expenses covering every
      workflow state (Draft, Submitted, Approved, Paid + realization,
      Rejected with reason); attaches per-MA so the seed exercises the
      cascade end-to-end
- [x] `migrateExpenseSheets()` — idempotent migration that creates the
      `Expenses` and `ExpenseAttachments` sheets on existing databases
      and appends any missing columns to the header row without
      shifting existing data
- [ ] Manual test — **pending user validation**:
    - Draft → submit → approve → pay happy path; realized total updates
    - Attach + remove receipts on a Draft
    - Attach receipts on a Submitted expense (allowed; blocked once Approved)
    - Over-budget soft warning fires (create an expense larger than the
      MA's remaining amount)
    - Reject → revise cycle; notes accumulate `[Rejected on …]` prefix
    - Delete a Draft with receipts; verify Drive files are trashed

Definition of Done: single-step expense workflow end-to-end, receipts
land in Drive, Paid expenses drawdown the MA line. Threshold-based
approval chain + email notifications ship next.

#### 12.7.β2 Phase 1e-β2 — Approval chain engine + retrofit (this PR) ✅ DONE

Tasks:
- [x] `ApprovalService` (`src/04-services/ApprovalService.gs`) —
      threshold-based routing (PM → Finance → Director), approval chain
      persisted as JSON in `expense.approvalChain` /
      `budget.approvalChain`. Public API: `buildExpenseChain`,
      `buildBudgetChain`, `advanceOnApprove`, `advanceOnReject`,
      `statusFor`, `budgetStatusFor`, `decorate`, `parse`, `serialize`.
- [x] Config thresholds (`Config.APPROVAL`, conservative profile):
      - `EXPENSE_PM_THRESHOLD` = IDR 5,000,000
      - `EXPENSE_DIRECTOR_THRESHOLD` = IDR 50,000,000
      - `BUDGET_DIRECTOR_THRESHOLD` = IDR 50,000,000 (unchanged)
- [x] Rewire `ExpenseService.submit` / `approve` / `reject` / `revise`
      through the chain. Statuses now walk `PendingPM → PendingFinance →
      PendingDirector → Approved`. Rejected at any step → `Rejected`,
      `revise` clears the chain so a fresh submit can re-route.
- [x] Self-approval auto-skip — a PM submitting their own expense on
      their own project auto-approves the PM step (audit note kept).
      Finance/Director never self-skip (segregation of duties).
- [x] Retrofit Budget approval through the same engine. When
      `totalPlanned ≥ BUDGET_DIRECTOR_THRESHOLD` the chain is
      `Finance → Director`; otherwise `Finance` only.
- [x] Grandfathering — existing `Approved` budgets/expenses are NOT
      re-approved; `migrateApprovalChain` only touches in-flight rows
      (status='Submitted' + no chain) to synthesize their chain in place.
- [x] `PermissionService` extended: `budget.approve.finance` +
      `expense.approve.finance` explicit grants. Finance now has
      `budget.approve` (was implicit via `budget.update`).
- [x] `ApprovalController` (`src/06-controllers/ApprovalController.gs`)
      exposes `approval.inbox` — a merged view over Expense + Budget
      filtered to items where the current user can act on the current
      chain step.
- [x] `ExpenseService.list` + `BudgetService.list` each accept an
      `awaitingMe: true` filter powering the inbox.
- [x] UI **Approval Inbox** — sidebar link `#/approvals` with a live
      badge count. Table shows type, project, description, amount, the
      role currently expected to act, a per-step progress indicator,
      and inline Approve / Reject actions. Kind filter for `all` /
      `expense` / `budget`.
- [x] Expense + Budget detail pages render a full chain progress card
      with each step's status, actor name, timestamp, and note.
      Active step highlighted; rule (routing bracket) shown in the
      header so it's clear WHY the chain has 1/2/3 steps.
- [x] `OnInstall.migrateApprovalChain()` — idempotent, LockService-guarded,
      single batch read/write. Populates `approvalChain` for in-flight
      Submitted rows and normalizes expense status to `PendingXxx`.
      Existing Approved / Rejected / Paid rows are untouched.
- [x] Seed data (`SeedDemoData.seedExpenses`) now emits a realistic
      chain for every non-Draft demo row and adds three mid-chain
      samples (`PendingPM`, `PendingFinance`, `PendingDirector`) so
      the Inbox is populated end-to-end on a fresh install.
- [x] Manual test coverage:
      - Submit `< 5M` → PendingFinance (single-step)
      - Submit `5M – 50M` → PendingPM → Finance
      - Submit `≥ 50M` → PendingPM → Finance → Director
      - Reject at each step → Rejected + reason surfaces in detail
      - Revise from Rejected → Draft, chain cleared, fresh submit
      - PM submits their own expense on their own project → PM step
        auto-skips (visible in the chain card as `SKIPPED` + system)
      - Try approve without the step's permission → clear rejection

Deferred to Phase 1f:
- [ ] Email notifications on submit / approve / reject (needs
      `EmailService` retry queue + templates — will ship with the
      Notification Center in 1f).

### 12.8 Phase 1f — Dashboard + Notifications (Week 13)

Sliced into two sub-PRs: **1f-α Dashboards** ships first (this PR),
**1f-β Notifications + Email** follows.

#### 12.8.α Phase 1f-α — Dashboards (this PR) ✅ DONE

Tasks:
- [x] `DashboardService` (`src/04-services/DashboardService.gs`) —
      role-aware aggregate queries with single-pass batched
      repository fetch (one `findAll` per entity per request).
      Public API: `load(payload, ctx)` returning
      `{ role, cards[], charts, tables, meta }`.
- [x] `DashboardController` exposes `dashboard.load`. Every user with
      `dashboard.read` grant can call it; the service picks widgets
      based on `ctx.roleCode`.
- [x] Director / Admin dashboard: 4 KPI cards (active projects,
      active contract value, pending approvals, budget utilisation),
      expense-by-month line chart, project-status doughnut,
      overdue-milestones table (deep-linked).
- [x] Finance dashboard: 4 KPI cards (my approval inbox count,
      approved-not-yet-paid, paid YTD, utilisation YTD), cashflow
      line chart, expense-by-category bar chart, approved-awaiting-payment
      table (deep-linked to expense detail).
- [x] PM / OM dashboard: 4 KPI cards (my active projects, team
      headcount, awaiting-my-approval, overdue milestones on my
      projects), team-allocation-by-project doughnut,
      my-active-projects table with per-row progress bar + milestone
      completion.
- [x] Employee / Supervisor dashboard: 4 KPI cards (active
      assignments, expenses in flight, milestones-next-30d,
      reimbursed-to-date), three tables (my assignments, my
      in-flight expenses, upcoming milestones on my projects).
- [x] Generic template + client renderer
      (`src/ui/modules/dashboard/*`) — a single view that reads the
      role-tagged payload and renders cards / charts / tables into
      named slots. Chart.js instances destroyed on refresh / route
      exit to avoid canvas leaks.
- [x] Cards may carry a `linkTo` hash so tiles become clickable
      (e.g. "Pending approvals · 4" → `#/approvals`).
- [x] Empty state when the caller has no widgets to show (e.g. a
      brand-new employee with no assignments or expenses yet).

#### 12.8.β Phase 1f-β — Notifications + Email

Sliced into two sub-PRs: **1f-β1 In-app notifications + Bell** ships
first (this PR), **1f-β2 Email delivery + reminder triggers +
preferences** follows.

##### 12.8.β1 Phase 1f-β1 — In-app notifications + Bell (this PR) ✅ DONE

Tasks:
- [x] Extended `NOTIFICATIONS` sheet schema — added `type`,
      `relatedType`, `relatedId`, and 4 email-delivery columns
      (`emailStatus`, `emailAttempts`, `emailSentAt`, `emailError`)
      that β2 will start writing to. Idempotent migration
      (`migrateNotifications`) creates the sheet on cold installs and
      adds only the missing columns on warm installs.
- [x] Added `NOTIFICATION_TYPE` + `NOTIFICATION_EMAIL_STATUS` enums.
- [x] `NotificationRepository`
      (`src/03-repositories/NotificationRepository.gs`) — findByUser
      (cached), findUnreadForUser, insert, insertMany (single sheet
      append), markManyRead.
- [x] `NotificationService`
      (`src/04-services/NotificationService.gs`) — the fan-out layer.
      Emit helpers per event type: `emitExpenseSubmitted`,
      `emitExpenseStepAdvanced`, `emitExpenseApproved`,
      `emitExpenseRejected`, `emitExpensePaid`, `emitBudgetSubmitted`,
      `emitBudgetStepAdvanced`, `emitBudgetApproved`,
      `emitBudgetRejected`. Recipient resolution centralised — each
      emitter names *which* audience (`next-approver` / `requester`);
      the resolver maps role codes to user ids. PM step is
      project-scoped via ProjectAssignments. Emits **never throw** —
      a broken notification never takes down the parent business
      action.
- [x] `NotificationController` — 4 routes: `notification.list`,
      `notification.unreadCount`, `notification.markRead`,
      `notification.markAllRead`. All scoped to `ctx.userId`.
- [x] Wired `ExpenseService.submit / approve / reject / pay` and
      `BudgetService.submit / approve / reject` to emit notifications
      after persistence but before the response returns.
- [x] Bell dropdown UI (`src/ui/modules/notification/Notification.js`) —
      Bootstrap dropdown with the unread badge (polled every 60s),
      lazy-loaded content on open, per-row deep-link + mark-as-read,
      and "Mark all read" action. Icon + colour vary by notification
      type. Rendered "You're all caught up" empty state and a
      graceful error fallback.
- [x] Two-line body truncation CSS (`.text-truncate-2`) so long
      notification bodies don't blow up the dropdown height.
- [x] Idempotent `seedNotifications()` — inserts 5 sample rows
      (unread + read mix, covering `ExpenseStepPending`,
      `BudgetStepPending`, `ExpenseApproved`, `ExpensePaid`,
      `ExpenseRejected`) so the Bell has content on first load.
      Back-dates `createdAt` so the "5m ago / 3h ago" labels look
      real. Skips if the user already has any notifications.
      Now part of `seedDemoData()`.

##### 12.8.β2 Phase 1f-β2 — Email + Triggers + Preferences ✅ DONE

Tasks:
- [x] Extended `EmailService` with per-type notification templates
      (title + accent-coloured banner + deep-link CTA) rendered from
      the row's `type`. Reused the existing MailApp/noReply
      infrastructure so all outgoing mail keeps a consistent
      "no-reply" identity.
- [x] `EmailService.processEmailQueue()` — the hourly worker.
      Reads Notifications with `emailStatus='pending'`, delivers,
      stamps `sent`/`failed` + `emailSentAt` + `emailError`.
      Runs under LockService so double-fires can't double-send.
      Retries up to `Config.EMAIL.MAX_ATTEMPTS` (default 5) then
      marks `failed`. Batches to `Config.EMAIL.MAX_PER_RUN` (40)
      per invocation to stay well below the Gmail quota.
- [x] `UserPreferencesRepository`, `UserPreferencesService`, and
      `UserPreferencesController` — per-user × per-category flags
      (`inAppEnabled`, `emailEnabled`). Missing rows fall back to
      hard-coded defaults: approvals + budgets email ON,
      milestones + assignments email OFF, everything in-app ON.
- [x] `NotificationService._emitToMany` consults preferences per
      recipient at emit time. Users who opted out of both channels
      are dropped entirely (no row written). Users who only want
      email get the row auto-marked read so the Bell isn't
      cluttered.
- [x] `ReminderService.runDailyReminders()` — the daily worker.
      Milestone sweep: H-3, H-1, day-of, +1d overdue → notify every
      active PM/OM on the project. Assignment sweep: 7d before
      endDate + day-of endDate → notify the assignee (if they have
      a login) + every active PM. Both sweeps are per-day
      idempotent: skip a recipient if they already have a matching
      notification created today.
- [x] Preferences page at `#/preferences` — clean two-column table
      (in-app / email switches) with dirty-tracking (Save only
      enables when something actually changed), inline status
      strip, and a "Restore defaults" button. Linked from the
      account dropdown in the navbar.
- [x] `installNotificationTriggers()` — one-shot function that
      registers both time-driven triggers (daily @ 07:00 →
      `runDailyReminders`; hourly → `processEmailQueue`).
      Idempotent — checks for existing triggers by handler name
      and skips those. Sibling `uninstallNotificationTriggers()`
      removes them cleanly.
- [x] `migrateNotifications` extended to also create the
      `UserPreferences` sheet on cold installs, and to add the
      email-delivery columns on warm installs. Idempotent —
      re-runnable at any time.

##### 12.8.β2+ Performance — Request-scoped read cache ✅ DONE

Follow-up to 1f-β2, unblocking scale to ~1k rows/sheet without
migrating off Sheets. Answers the recurring question of "can we
add indexes on primary/foreign keys?" — Sheets has no native
indexes, so we simulate the closest thing.

Tasks:
- [x] `RequestCache` helper (`src/02-utilities/RequestCache.gs`)
      keeps a per-invocation, in-memory `{ values, headers }`
      snapshot for every sheet touched during the current
      `google.script.run` call. Fresh V8 per RPC means the store
      is naturally request-scoped; hits / misses / invalidations
      are tracked per sheet for telemetry.
- [x] `BaseRepository` now funnels every read through
      `_readAllRaw()` which consults `RequestCache` before hitting
      Sheets. `findAll`, `findById`, `findBy`, `findOneBy`,
      `count`, and the read half of `update` / `hardDelete` all
      benefit. Every write (`insert`, `insertMany`, `update`,
      `softDelete`, `hardDelete`, `invalidateHeaders`) drops the
      cache entry so subsequent reads see fresh data.
- [x] `AuditLogRepository` (non-Base) wired in the same way
      because audit logs are the fastest-growing table.
- [x] `Router.api` and the two trigger wrappers
      (`runDailyReminders`, `processEmailQueue`) call
      `RequestCache.begin()` at entry so cache lifecycle is
      explicit and observable. `Log.debug('api.ok', …)` now
      includes `cacheHits`, `cacheMisses`, `cacheInvalidations`
      for the RPC — visible in Apps Script Executions.
- [x] Sits BENEATH the existing `CacheHelper` (CacheService).
      CacheHelper stays useful for cross-request caching of
      small derived shapes; RequestCache handles the sheet-read
      round trips that dominate latency.

Impact (typical Dashboard.load call, admin role):
- Before: ~18 full-sheet reads across 6 repositories.
- After: 6 reads (one per sheet), ~66% fewer Sheets round trips.

Future (Tier 2 — deferred, no code yet): declarative secondary
indexes on hot repos (`byProjectId`, `byRequesterId`, …) built
lazily on top of the cached values, turning `findBy(...)` from
O(n) to O(1) within a request. Add when measurements show
lookup loops dominate.

### 12.9 Phase 1g — Polishing & UAT (Week 14)

Phase 1g is sliced into two PRs so the code polish can ship (and be
tested by users) independently of the documentation deliverables.

##### 12.9.α Phase 1g-α — Code polish + backup + perf seeder ✅ DONE

Tasks:
- [x] Shared `ERP.ui` helpers in `assets/app.js.html`
      (`rowLoading`, `rowEmpty`, `rowError`, `blockLoading`,
      `blockEmpty`, `blockError`) so every module renders the same
      look for the three state kinds. Sweep applied across the ten
      list-view modules (Dashboard, Employee, Client, Project,
      Assignment, Budget, Expense, Approval, Preferences, Settings).
- [x] Toast API polish — `ERP.toast(msg, type)` clamps `type` to a
      known set (`success`/`danger`/`warning`/`info`/`secondary`) and
      falls back to `info` on unknown values so no toast ever
      renders un-styled.
- [x] Empty-state icons standardised per module (people, business,
      folder_open, work_off, savings, receipt_long, inbox, tune, …)
      with a distinct `filter_alt_off` variant when a filter is
      active so users know "clear the filter" is the right action.
- [x] `BackupService.runDailyBackup()` — copies the primary
      spreadsheet into a `backups` subfolder of the Drive root with
      an ISO-stamped name, then trashes any copy older than
      `Config.BACKUP.RETENTION_DAYS` (default 14). Restore = right-
      click the copy in Drive.
- [x] `installBackupTrigger()` / `uninstallBackupTrigger()` idempotent
      installers for a daily 02:00 trigger.
- [x] `PerfBenchmark` module (`seedPerfDummy`, `measurePerf`,
      `cleanupPerfData`) — bulk-inserts 1000 dummy rows across the
      hot sheets (Notifications, Projects + child Assignments +
      Expenses), then times representative reads (findAll per repo,
      cache hit vs miss, findByUser for notifications). Traceable by
      the `PERF-BENCH` marker so cleanup is safe.

##### 12.9.β Phase 1g-β — Docs, E2E checklist, security audit

Sliced into two PRs so the audit + E2E checklist ship first (reviewable and
actionable), followed by the user-facing manual + UAT template.

###### 12.9.β1 Phase 1g-β1 — E2E checklist + security self-audit ✅ DONE

Deliverables:
- `docs/07-e2e-test-checklist.md` — sectioned manual test walkthrough
  covering pre-flight, auth (login/lockout/change/reset/session), master data,
  employee, client/project/milestone, assignment, budget (planning + threshold
  chain + grandfathering), expense (draft/attachments/thresholds/overspend/
  payment/reject), approval inbox, all 4 role dashboards, notifications
  (bell/email/reminders/preferences), backup + perf, cross-cutting UX, and a
  regression sign-off matrix. `🔒` marks P0 blockers, `⚠️` marks soft-warning
  surfaces.
- `docs/08-security-self-audit.md` — structured checklist mapped to every
  control in doc 05 § 10, with real code evidence (file + line) per row.
  Result: 42 PASS, 9 PARTIAL, 1 FAIL, 4 N/A. Zero ship-blockers.
  Two P1 items surfaced to fix before external users:
  (a) Drive MIME allow-list on receipt upload,
  (b) Audit-log every `PERMISSION_DENIED` centrally in Router.api.
  Four P2 items filed for Phase 2 kickoff.

###### 12.9.β2 Phase 1g-β2 — User manual + responsive checklist + UAT + P1 fixes ✅ DONE

Deliverables:
- `docs/09-user-manual.md` — sectioned per-role manual (Common concepts,
  Admin, Director, PM, Finance, Employee, Troubleshooting/FAQ). Walks
  through provisioning, dashboards, approval flows, expense submission,
  reminders, and edge cases. Uses the LA ITPS branding and the current
  support email.
- `docs/07` §13 — Responsive & cross-device checklist (viewport matrix
  Mobile-S through Desktop-L, layout + interaction sub-tables, known
  Apps Script HtmlService limits). Sign-off matrix row added.
- `docs/10-uat-template.md` — UAT plan-on-one-page, participant roster,
  top-8 dry-run scripts per role (Director/PM/Finance/Employee),
  structured feedback form (Q1–Q8 + open-ended + NPS), bug/issue log
  schema, tracking spreadsheet schema (Roster / Feedback / Bugs /
  Metrics tabs), retro agenda, and post-UAT sign-off gate.
- **P1 security-audit fixes** (folded in per user's decision):
  - `10.3.7` — `ExpenseValidator._mimeRule()` gates attachments to
    `application/pdf` + `image/*` on both list-based and single-upload
    paths.
  - `10.5.3` — `Router._auditPermissionDeniedSafe()` centrally audits
    every `PERMISSION_DENIED` in the RPC catch-block; wrapped so audit
    failure never masks the real 4xx to the client.
  - `10.4.4` re-verified as PASS (auto-mask was already in place via
    `AuditService.SENSITIVE_KEYS`; original audit was overcautious).
- `docs/08` updated: final tally **45 PASS / 7 PARTIAL / 0 FAIL / 4 N/A**.
  Zero ship-blockers; three P2 items filed for Phase 2 kickoff.

Phase 1 is now MVP-complete: install, seed, auth+RBAC, employee, client,
project + milestones, assignment engine, budget + expense with dynamic
approval-chain thresholds, role-aware dashboards, in-app + email
notifications + preferences + reminders, daily backup, performance
harness, UX polish, and a full documentation set covering setup, E2E
tests, security audit, user manual, and UAT template.

### 12.10 Phase 2 — Nice-to-Have (Weeks 15–20)

Sliced one-PR-per-feature to keep review focused. Phase 2a is a
housekeeping warmup that closes the three P2 items left over from the
Phase 1 security audit; Phase 2b onward each add a nice-to-have feature.

##### 12.10.a Phase 2a — Audit-backlog housekeeping ✅ DONE

Deliverables:
- **10.1.9 — Session purge on role/status change.** `UserRepository.update()`
  diffs `roleId` and `status` between old/new records; on `roleId` change
  or a transition into `Locked` / `Inactive` it calls
  `SessionStore.destroyForUser(id)` and logs `user.sessions_purged`. All
  User mutation paths funnel through this method so it's a single
  choke-point.
- **10.3.6 — Reconcile Drive upload size caps.** New `Config.EXPENSE`
  block: `MAX_ATTACHMENT_BYTES = 25 MB`, `MAX_UPLOAD_PAYLOAD_BYTES ≈ 34 MB`,
  `MAX_ATTACHMENTS_PER_EXPENSE = 20`. `ExpenseValidator` reads from
  Config; Doc 05 § 10.3 updated to match with reasoning documented.
- **10.7.4 — `verifyDeployment()` helper.** New
  `src/07-triggers/DeploymentVerify.gs` runs 6 checks: spreadsheet
  openable, Drive root openable, Drive share scope safe (fails
  `ANYONE`/`ANYONE_WITH_LINK`), `PASSWORD_PEPPER` set and long enough,
  all expected triggers installed, `ENV` script property set. Prints a
  human-readable checklist and returns a machine-readable envelope so a
  release script can gate on `result.ok`.

Audit tally after 2a: **48 PASS / 4 PARTIAL / 0 FAIL / 4 N/A** — all
remaining PARTIAL items are operational (no code work outstanding).

##### 12.10.b Phase 2b — Cash Advance workflow ✅ DONE

Deliverables:
- **CashAdvance domain**: two new sheets (`CashAdvances`, `CashAdvanceAttachments`) with the same MA-line denormalisation shape as Expenses; new `outstandingAdvanceAmount` column on `BudgetDetails` for advance-aware realization accounting.
- **State machine**: `Draft → PendingPM → PendingFinance → PendingDirector → Approved → Disbursed → PendingSettlement → Settled` (+ `Rejected`). Overdue is a derived flag, not a stored state.
- **Approval chain**: `ApprovalService.buildCashAdvanceChain()` mirrors the expense engine with intentionally lower thresholds (PM = IDR 2M, Director = IDR 20M) since advances move money out before receipts are on hand.
- **Settlement math**: `submitSettlement` records requester's actual spend; `finalizeSettlement` releases the MA outstanding reservation, applies realized (capped at the advance amount), and auto-drafts a linked reimbursement `Expense` when actual > advance so the employee can reclaim the overage through the normal expense flow.
- **Notifications**: 8 new event types (submit / step / approve / reject / disburse / settlement submit / settle / overdue), fanning out via the existing `NotificationService` and honouring per-user preferences.
- **Reminder integration**: `ReminderService.runDailyReminders()` now sweeps outstanding-disbursed advances past their `expectedSettlementDate` and pings the requester + project PMs daily (freshness filter keeps re-runs idempotent).
- **Dashboards**: Finance gets an "Outstanding cash advances" KPI + table (with overdue count); Director gets total outstanding as a top-level card; PM's approval inbox count now includes cash advances awaiting PM step; Employee gets a "Cash advances open" card + settlement-due table.
- **Approval Inbox**: `approval.inbox` merges cash advances alongside expenses and budgets with an `expectedSettlementDate` hint.
- **UI**: full list + detail views (`#/cash-advances` and `#/cash-advances/:id`) with role-aware action buttons, disburse / submit-settlement / finalize-settlement modals, receipt gallery, and inline approval-chain visualisation.
- **RBAC**: `cashAdvance` resource added to `PERMISSION_MATRIX` across all six roles; PM's `approve.pm` is project-scoped; Finance owns `approve.finance`, `disburse`, and `settlement.finalize`.
- **Migration**: `migrateCashAdvance()` idempotently creates the two new sheets and adds `outstandingAdvanceAmount` to `BudgetDetails` for pre-existing workspaces.
- **Seed data**: 5 sample advances across Draft / PendingFinance / Approved / Disbursed (overdue) / Settled states so every state's UI and dashboard shows realistic content.

##### 12.10.c Phase 2c — Project Issues ✅ DONE

Deliverables:
- **Issue domain**: expanded `ProjectIssues` schema (issueNumber, escalation fields, resolution + close markers, reopen markers, root-cause / lessons learned, tags) + new `IssueAttachments` sheet mirroring `ExpenseAttachments`.
- **State machine**: `Open → InProgress → Resolved → Closed` with orthogonal `escalated` flag. Reopen resets to `Open` and clears the escalation flag so an SLA re-breach can re-fire.
- **SLA auto-escalation**: `Config.ISSUE.SLA_DAYS_BY_PRIORITY` (Critical 1d, High 3d, Medium 7d, Low 14d). `ReminderService.runDailyReminders()` sweeps every non-closed issue, sets `escalated=true` once, and fires an `ISSUE_ESCALATED` notification to reporter + assignee + project PMs + explicit `escalatedTo` (idempotent by design).
- **Notifications**: 4 core lifecycle events (`ISSUE_REPORTED`, `ISSUE_ASSIGNED`, `ISSUE_RESOLVED`, `ISSUE_CLOSED`) + `ISSUE_ESCALATED` (manual escalate or SLA sweep). All fan out via `NotificationService` and honour per-user preferences.
- **Dashboards**: Director gets "Open issues" KPI + escalated table; PM gets "Open issues on my projects" KPI + escalated table for their portfolio; Employee gets "Issues on my plate" KPI + a mixed queue (assigned to me + resolved awaiting my verify).
- **UI**: full list + detail views (`#/issues` and `#/issues/:id`) with priority + status filters, escalated-only filter, assign / start / resolve / close / reopen / escalate action modals, Drive attachments panel with image thumbnails.
- **Milestone linkage**: optional `milestoneId` FK on issues; issue title table shows the linked milestone name inline.
- **RBAC**: `issue` resource added to `PERMISSION_MATRIX` across all six roles. Employees can report + update own + close own; PM/Supervisor scope=team; Finance/Director/OM scope=all.
- **Migration**: `migrateProjectIssues()` idempotently creates `IssueAttachments` and backfills every new Phase-2c column onto pre-existing `ProjectIssues` sheets.
- **Seed data**: 8 sample issues across every status (Open unassigned Critical / Open assigned SLA-close / InProgress / Resolved / Closed / pre-escalated Critical / milestone-linked change request / Risk category) so dashboards and filters have realistic content out of the box.

##### 12.10.d Phase 2d — Petty Cash workflow ✅ DONE

Deliverables:
- **PettyCash domain**: four new sheets — `PettyCashFunds`, `PettyCashEntries`, `PettyCashAttachments`, `PettyCashReconciliations`. Funds carry a live `currentBalance` maintained atomically by the service (never written by callers directly); entries are the ledger; attachments are Drive-backed receipts; reconciliations are periodic sign-offs.
- **State machines** (owned by `PettyCashService`):
  - Fund: `Active ↔ Suspended → Closed` (Close requires balance = 0).
  - Entry: `Draft → Submitted → Approved → Posted` (+ `Rejected`); Submit auto-approves under `Config.APPROVAL.PETTY_CASH_APPROVAL_THRESHOLD` (default IDR 500K); Post is irreversible and only reversible via Adjustment.
  - Reconciliation: `Draft → Submitted → Approved` (+ `Rejected`); auto-generates an Adjustment entry on Approve when `|variance| > Config.PETTY_CASH.VARIANCE_TOLERANCE`.
- **Guardrails**: `Config.PETTY_CASH.MAX_SPEND_AMOUNT` (default IDR 5M) hard cap; `RECEIPT_REQUIRED_ABOVE` (default IDR 100K) gates Submit on ≥ 1 attachment; MIME allow-list + size cap + 5 attachments per entry.
- **Budget realization**: Spend on a project-linked fund realizes against the target `BudgetDetails` line on Post — same accounting flow used by Expense so dashboards stay coherent.
- **Notifications**: 8 new event types (entry submitted / approved / rejected / posted, replenishment needed low balance, recon submitted / approved / overdue) fanning out via `NotificationService` and honouring per-user preferences.
- **Reminders**: `ReminderService.runDailyReminders()` now sweeps two new signals — funds below `replenishThreshold` (`PETTY_CASH_REPLENISH_NEEDED` to custodian + Finance) and funds without an Approved recon within `Config.PETTY_CASH.RECON_OVERDUE_DAYS` (default 30) days (`PETTY_CASH_RECON_OVERDUE`).
- **Dashboards**: Director gets "Petty cash on hand" total; Finance gets "Petty cash to action" (pending approval + pending post) KPI, "Funds below threshold" table, and a full funds table; Employee (custodian) gets "Petty cash I hold" KPI + funds I hold table.
- **UI**: full list + detail views (`#/petty-cash` and `#/petty-cash/:fundId`) with Funds / Entries tabs, filters (status, type, mine, date range), Open Fund / New Entry / Reject Entry / Reconcile Fund modals, ledger view with balance-after column, receipt gallery, and reconciliation history.
- **RBAC**: `pettyCash` resource added to `PERMISSION_MATRIX` across all six roles with granular actions (`read`, `create`, `update`, `delete`, `approve`, `post`, `reconcile`, `fund.open`, `fund.close`, `fund.suspend`) and appropriate scopes (`own`, `team`, `all`).
- **Migration**: `migratePettyCash()` idempotently creates the four new sheets and ensures every column exists on pre-existing workspaces.
- **Seed data**: 2 sample funds (one project-linked site fund, one HQ office fund) + 15 entries spread across Draft / Submitted / Approved / Rejected / Posted for both types and both funds + 1 completed monthly reconciliation on the site fund so every dashboard card, filter, and role view has realistic content out of the box.

##### 12.10.e Phase 2e — Budget Request formal workflow ✅ DONE

Deliverables:
- **BudgetRequest domain**: new `BudgetRequests` sheet with denormalised MA columns (source `budgetDetailId` + `categoryId` + `maCode`; optional `target*` triplet for Transfer). Applied requests carry before/after snapshots (`appliedBudgetDetailBefore/After`, `appliedTargetDetailBefore/After`) so the audit trail records the exact planned-figure delta, not just the request amount.
- **Types**: `Increase` (adds to a single MA), `Decrease` (subtracts; must respect `realized + outstanding + MAX_DECREASE_HEADROOM`), `Transfer` (moves budget between two MAs on the SAME approved budget; net-zero on `Budget.totalPlanned`).
- **State machine**: `Draft → PendingPM → PendingFinance → PendingDirector → Approved → Applied` (+ `Rejected → revise → Draft`). `Approved → Applied` happens in the same transaction as the final approval so there is no phantom "Approved but not moved" row — the delta lands on `BudgetDetails` (and `Budgets.totalPlanned` for Increase/Decrease) inside the same lock window.
- **Approval chain**: `ApprovalService.buildBudgetRequestChain()` reuses the shared engine with dedicated thresholds — PM step ≥ `Config.APPROVAL.BUDGET_REQUEST_PM_THRESHOLD` (5M), Director step ≥ `Config.APPROVAL.BUDGET_REQUEST_DIRECTOR_THRESHOLD` (50M). Finance is always in the chain. Self-approval auto-skip applies to the PM step only.
- **Guardrails** (service-side, needing cross-record lookups): parent Budget must be `Approved` (mid-cycle revisions only); Decrease/Transfer source respects `realized + outstanding + MAX_DECREASE_HEADROOM`; Transfer target must live on the same budget as source.
- **Soft warnings**: `LARGE_SWING` (amount ≥ 25% of source planned), `MA_OVER_PLAN_HISTORY` (source MA already increased ≥ 2× this cycle), `AUTO_APPROVED_SELF` (chain skipped a step where requester = approver).
- **Notifications**: 6 new event types (`BUDGET_REQUEST_SUBMITTED`, `_STEP_PENDING`, `_APPROVED`, `_REJECTED`, `_APPLIED`, `_STALE`) fanning out via `NotificationService` and honouring per-user preferences.
- **Reminders**: `ReminderService.runDailyReminders()` now sweeps pending budget requests older than `Config.BUDGET_REQUEST.STALE_DAYS` (default 4) and pings the current approver + requester (`BUDGET_REQUEST_STALE`), freshness-filtered by `lastNudgeAt` so re-runs don't spam.
- **Dashboards**: Director gets "Budget requests pending" KPI + applied-YTD delta card; Finance gets "Budget requests to review" KPI + inbox table (project + MA + amount + type); PM's approval inbox count folds in budget requests awaiting the PM step on their projects; Employee gets "My budget requests" KPI + in-flight/closed table.
- **UI**: full list + detail views (`#/budget-requests` and `#/budget-requests/:id`) with filters (project, status, type, mine, awaiting me), type-aware create/edit modal (Transfer branch renders the target-MA picker limited to the same budget), projected-impact preview that flags floor violations before submit, reject-with-reason modal, applied-delta audit card on completed requests, and inline approval-chain visualisation.
- **RBAC**: `budgetRequest` resource added to `PERMISSION_MATRIX` across all six roles with granular actions (`read`, `create`, `update`, `delete`, `approve.pm`, `approve.finance`, `approve.director`) and appropriate scopes (`own`, `team`, `all`).
- **Migration**: `migrateBudgetRequests()` idempotently creates the sheet and ensures every column exists on pre-existing workspaces.
- **Seed data**: 7 sample requests across Draft / PendingPM / PendingFinance / PendingDirector / Applied Increase / Applied Transfer / Rejected states so every dashboard card, list filter, and detail action has realistic content out of the box.

##### 12.10.f Phase 2f — Reports export ✅ DONE

Deliverables:
- **Reports catalogue** (6 out of the box): `BudgetVsActual`, `ExpenseRegister`, `CashAdvanceRegister`, `PettyCashStatement`, `ProjectPortfolio`, `BudgetRequestRegister`. Each report is a pure builder `_build<Name>(params, ctx)` in `ReportService.gs` that returns a **structured spec** (headers + rows + optional total row + meta) — no format-specific glue in the builders themselves.
- **Renderer pipeline** (`ReportRenderer.gs`): shared "structured spec → temp Google Sheet → PDF/XLSX Blob" flow. PDF and XLSX both go through the same code path — a temp Sheet is created under `<DRIVE_ROOT>/reports/_tmp/`, the spec is written with proper cell widths / alignment / number formats / freeze rows, then exported via `docs.google.com/spreadsheets/{id}/export?format=<pdf|xlsx>` with the caller's OAuth token via `UrlFetchApp`. The temp Sheet is trashed immediately after export. CSV is rendered in-memory (no temp Sheet, no `UrlFetchApp` round-trip) for cheap browser downloads.
- **Output storage**: final files land in `<DRIVE_ROOT>/reports/<YYYY>-<MM>/` with per-file "Anyone with the link — Viewer" sharing (falls back to private if domain policy forbids). Files older than `Config.REPORT.RETENTION_DAYS` (default 30) are trashed by the nightly `runDailyBackup()` sweep, which also reaps any orphaned temp Sheets older than `Config.REPORT.TEMP_SHEET_TTL_MINUTES`.
- **Guardrails**: `Config.REPORT.MAX_ROWS_PER_REPORT` (default 5000) caps any single export to keep it inside the 30s `UrlFetchApp` deadline; date-range reports additionally reject spans > 366 days at the validator layer so the client is forced to narrow before hitting the row cap.
- **RBAC**: new `report` resource with `read` + `export` actions. Director / Finance / OM get `all` scope; PM gets `own` scope; Supervisor / Employee get `own` (they can only see their own expenses/CAs/petty-cash entries in the register outputs). Every builder additionally applies the caller's project-visibility scope (assignments + PM'd projects) so scope-team roles never see rows for projects they don't own.
- **Audit**: `report.EXPORT` action logged for every successful export with `{ type, format, params, rowCount, fileId, fileUrl }`.
- **RPC surface**:
  - `report.list` → catalogue of reports the caller can see, with params + defaults + allowed formats
  - `report.run`  → build the spec + preview data on-screen (no file produced; cheap enough for filter changes)
  - `report.export` → build + render + save + audit; returns Drive URL (and inline CSV text for the CSV format so the client can trigger an instant download)
- **UI**: new `#/reports` page with a two-column layout — report picker on the left, dynamic params form on the right (project select, date range, fund select, status enum, year), an on-screen preview table (identical to the PDF/XLSX layout), and Export PDF / XLSX / CSV buttons. Shows a session-scoped export history with "Open" deep-links to the saved Drive files.
- **Deep-links** ("Export" affordances) from existing modules:
  - Budget detail → BvA report pre-filled with `projectId` + `fiscalYear`, shown only for Approved budgets
  - Expense list → Expense Register with last-30-days default
  - Cash Advance list → Cash Advance Register with last-30-days default
  - Petty Cash Fund detail → Petty Cash Statement pre-filled with `fundId` + last-30-days
- **Nightly maintenance**: `BackupService.runDailyBackup()` now also invokes `DriveHelper.sweepReportTemp()` and `.sweepReportExports()` so retention runs on the same trigger.
- **Feature flag**: `Config.FEATURES.REPORT_EXPORT` flipped to `true`.
- **Docs**: this section, ERD unchanged (no new sheet), `05-security` updated with the new permission matrix rows + audit action, `07-e2e` §7F test checklist, `09-user-manual` sections for Finance / Director / PM / employee.

##### 12.10.g Phase 2g — Advanced Filter builder ✅ DONE

Deliverables:
- **New sheet**: `SavedFilters` (16 columns) — one row per user-authored saved filter for one resource. Fields: `id`, `userId`, `resource`, `name`, `description`, `filter` (JSON blob), `shareScope` (`private` / `org`), `isDefault`, `isSystem`, `sortOrder`, `lastUsedAt`, `useCount`, and standard audit columns. `filter` is the compiled DSL — a `{ combinator: 'AND'|'OR', conditions: [{ field, operator, value }] }` structure validated by `SavedFilterValidator`.
- **Filter DSL & operator library**: 16 operators grouped by field type (`string` → contains/starts/ends/eq/neq/isEmpty/isNotEmpty; `number`/`currency` → gt/gte/lt/lte/between/eq/neq/isEmpty/isNotEmpty; `date` → gt/gte/lt/lte/between + relative `dateWithin` window; `enum` / `ref` → eq/neq/in/notIn/isEmpty/isNotEmpty; `boolean` → eq). Relative date windows (TODAY / YESTERDAY / LAST_7D / LAST_30D / LAST_90D / THIS_MONTH / LAST_MONTH / THIS_QUARTER / THIS_YEAR / LAST_YEAR) always resolve server-side against the ERP timezone. Enums live in `Enums.gs` (`FILTER_COMBINATOR`, `FILTER_OPERATOR`, `FILTER_DATE_WINDOW`, `FILTER_SHARE_SCOPE`).
- **FilterFieldRegistry** (`src/02-utilities/FilterFieldRegistry.gs`): per-resource whitelist of filterable fields with type + label + enum/ref metadata. Nine resources shipped: `expense`, `cashAdvance`, `budgetRequest`, `project`, `employee`, `client`, `issue`, `pettyCashFund`, `pettyCashEntry`. Field additions are a **single-file diff**.
- **FilterEngine** (`src/02-utilities/FilterEngine.gs`): pure, side-effect-free evaluator. `FilterEngine.apply(rows, filter, resource)` walks each row and returns the subset that matches; it never touches Sheets, never opens a spreadsheet, and returns `[]` if the resource is unknown (fail-closed). Unknown fields in a stale saved filter can only under-match, never leak rows.
- **SavedFilterService** (`src/04-services/SavedFilterService.gs`): CRUD + `apply` preview + `setDefault`. Enforces `Config.FILTERS.MAX_FILTERS_PER_USER_PER_RESOURCE` (default 20), `Config.FILTERS.MAX_CONDITIONS_PER_FILTER` (default 20), and `Config.FILTERS.MAX_VALUE_ARRAY_LENGTH` (default 100). Default-filter invariant (≤ 1 default per user per resource) enforced inside a lock. Only owners can edit/delete their private filters; system filters are read-only.
- **Extended list services**: `ExpenseService.list`, `CashAdvanceService.list`, `BudgetRequestService.list`, `ProjectService.list`, `EmployeeService.list`, `ClientService.list`, `ProjectIssueService.list`, `PettyCashService.listFunds`, `PettyCashService.listEntries` — all accept `payload.advancedFilter` and apply the engine **AFTER** their row-level ACL / visibility scope, so filters can never widen what the caller is authorised to see.
- **RBAC**: new `savedFilter` resource with `read`/`create`/`update`/`delete` — everyone gets `own` scope; Admin gets `all` implicitly via wildcard. Sharing is limited to seeded `isSystem = true` starter filters (shareScope `org`); user-to-user sharing is deliberately not shipped in v1 to keep the RBAC surface simple.
- **Audit**: `savedFilter.CREATE` / `savedFilter.UPDATE` / `savedFilter.DELETE` logged on every mutation (including `setDefault`).
- **RPC surface**:
  - `filter.metadata`   → static field/operator/date-window catalogue (safe to cache client-side for the session)
  - `filter.list`       → caller's private filters + org / system starter filters for the resource, dedup'd by id
  - `filter.get`        → single filter by id (read-scope check)
  - `filter.upsert`     → create-or-update; setting `isDefault=true` clears any prior default for the pair
  - `filter.delete`     → soft-delete a user-owned filter (system filters refused)
  - `filter.setDefault` → pin/unpin as the resource's default
  - `filter.apply`      → server-side preview `{ count, total, sample }` for the "Preview count" button
- **UI**: shared components at `src/ui/modules/advancedFilter/`. A single Bootstrap 5 modal + saved-filters offcanvas + chip-strip template live at the app-shell level; every list view invokes them via `ERP.advancedFilter.mount({ resource, container, onChange })`. The mount injects a toolbar (Advanced filter / Saved filters buttons + active-conditions chip strip) into the caller's container and re-runs the list on change. Wired into 5 core modules in this PR: Expenses, Cash Advances, Budget Requests, Projects, Employees.
- **Starter filter seed**: ten `isSystem=true`, `shareScope=org` starter filters shipped via `OnInstall.seedSavedFilters()` and included in `seedAll()`. Covers "My drafts", "Awaiting approval", "Paid this month", "Disbursed & pending settlement", "Applied this quarter", "Active projects", "Critical or high priority", and "Available now". Seed is idempotent (keyed off `(name, resource)`).
- **Feature flag**: `Config.FEATURES.ADVANCED_FILTER` set to `true`.
- **Docs**: this section, `02-db-design` (SavedFilters sheet + JSON DSL notes), `04-architecture-and-api` (`FilterEngine`, `FilterFieldRegistry`, `SavedFilterService`, RPC catalog), `05-security` (RBAC + audit + injection-safety notes), `07-e2e` §7G test checklist, `09-user-manual` sections for every role.

##### 12.10.h Phase 2h — Bulk import CSV ✅ DONE

Deliverables:
- **New sheet**: `ImportJobs` (20 columns) — one row per bulk-import invocation (`import.run` or `import.dryRun`) with a summary of the outcome. History rows are never mutated by end users; they accrete over time and are read back by the Import page's "Recent imports" strip. Fields: `id`, `userId`, `resource`, `filename`, `params` (JSON), `totalRows`, `okRows`, `errorRows`, `skippedRows`, `status`, `errorFileId`, `errorFileUrl`, `errorMessage`, `startedAt`, `completedAt`, `elapsedMs`, plus standard audit columns. `IMPORT_STATUS` enum: `Pending` / `Running` / `Completed` / `CompletedWithErrors` / `Failed` / `DryRun`.
- **CsvParser** (`src/02-utilities/CsvParser.gs`): wraps `Utilities.parseCsv` with UTF-8 BOM strip, trailing-blank-row removal, header trim/lowercase for lookup, duplicate/blank-header detection, and an RFC-4180-safe `stringify` used by the template download + error report writer. Pure and side-effect-free.
- **ImportRegistry** (`src/02-utilities/ImportRegistry.gs`): per-resource whitelist of importable columns with type + required + FK resolver + apply fn. Six resources shipped: `employee`, `client`, `project`, `budget` (per-group), `expense`, `pettyCash`. Adding a new resource is a **single-file diff**. FK resolvers are named strings (`department.byCode`, `employee.byNumber`, `client.byCode`, `project.byNumber`, `user.byEmail`, `pettyCashFund.byNumber`, `budgetCategory.byCode`) mapped to the matching repository lookups.
- **ImportValidator** (`src/05-validators/ImportValidator.gs`): header check + per-cell coercion (`string`/`email`/`phone`/`number`/`currency`/`integer`/`date`/`enum`/`ref`/`refOpt`/`boolean`/`json`) + FK resolution against the registry. Enum values are matched case-insensitively and coerced to canonical casing. Pure — never touches Sheets.
- **ImportService** (`src/04-services/ImportService.gs`): CRUD-adjacent orchestrator. `metadata`, `template`, `dryRun` (parse + validate, no writes), `run` (parse + validate + apply per row via the target service's own `create`/`upsert` path so validation + audit + notifications stay intact), `listJobs`, `getJob`, `downloadErrors`. Every `run` writes a `Running` history row first, then updates it to `Completed` / `CompletedWithErrors` / `Failed`. When any row fails, a per-job `<resource>-errors-<jobId>.csv` file is uploaded to `<DRIVE_ROOT>/imports/<YYYY-MM>/` and linked from the history row.
- **ImportController** RPCs: `import.metadata`, `import.template`, `import.dryRun`, `import.run`, `import.listJobs`, `import.getJob`, `import.downloadErrors`.
- **RBAC**: new `import` resource with per-target actions. Grants shipped:
  - **Admin**: wildcard (all imports).
  - **OM**: `import.employee`, `import.client`, `import.project`, `import.pettyCash` + `import.history.read` (all).
  - **Finance**: `import.budget`, `import.expense`, `import.pettyCash` + `import.history.read` (all).
  - **PM**: `import.project` + `import.history.read` (own).
  - **Director**: `import.history.read` (all).
  - **Supervisor / Employee**: `import.history.read` (own).
- **Audit**: `import.CREATE` on job start (`Running`), `import.UPDATE` on completion with per-run tallies.
- **Retention**: nightly `BackupService.runDailyBackup()` invokes `DriveHelper.sweepImportExports()` to trash error reports older than `Config.IMPORT.RETENTION_DAYS` (default 30). Set to 0 to keep forever.
- **Guardrails**: `Config.IMPORT.MAX_ROWS_PER_FILE` (500 default) caps a single upload so a per-row service call stays inside the 6-minute deadline; `MAX_FILE_SIZE_BYTES` (5 MB) rejects oversized uploads at the RPC boundary; `MAX_ERRORS_TO_REPORT` (100) trims the preview payload; the Drive-side error CSV is uncapped.
- **UI** (`src/ui/modules/import/`): new `#/import` (and `#/import/<resource>` deep-link) page with a resource picker on the left, template download + file upload + column reference on the right, dry-run preview panel below, and a "Recent imports" history strip with per-row error CSV download. Client base64-encodes the file, ships raw CSV text over the RPC, and never hits Drive directly.
- **Migration**: `migrateImportJobs()` idempotently creates the sheet and ensures every column exists on pre-existing workspaces. Wired into `migrateAll()` so upgraders catch up with a single click.
- **Feature flag**: `Config.FEATURES.BULK_IMPORT` set to `true`.
- **Docs**: this section, `02-db-design` (ImportJobs sheet + notes), `04-architecture-and-api` (`CsvParser`, `ImportRegistry`, `ImportService`, RPC catalog), `05-security` (RBAC + audit + injection-safety notes), `07-e2e` §7H test checklist, `09-user-manual` sections for OM, Finance, PM, Admin.

##### 12.10.i Phase 2i — Google Calendar sync ✅ DONE

Deliverables:
- **New sheet**: `CalendarSyncMap` (15 columns) — link table between ERP records (`Projects`, `Milestones`) and the Google Calendar events they map to. One row per `(resourceType, resourceId)`. Never touched by end users — `CalendarService` is the sole author. Fields: `id`, `resourceType` (`project`|`milestone`), `resourceId`, `projectId` (denormalised for milestone rows so scope filters work), `calendarId`, `eventId`, `eventUrl`, `title`, `startDate`, `endDate`, `lastEtag`, `lastSyncedAt`, `status`, `errorMessage`, `retryCount`, plus standard audit columns. `CALENDAR_SYNC_STATUS` enum: `Pending` / `Synced` / `Failed` / `Skipped`.
- **Projects column added**: `syncCalendar` (boolean, defaults to true) — per-project opt-out toggle exposed in the project wizard.
- **CalendarHelper** (`src/02-utilities/CalendarHelper.gs`): thin wrapper over Apps Script's `CalendarApp`. Owns calendar bootstrap (`getOrCreateCalendar`) with the id persisted to ScriptProperties, all-day event CRUD (`createAllDayEvent`, `updateAllDayEvent`, `deleteEvent`), Date coercion, attendee sanitisation with capped list (`Config.CALENDAR.MAX_ATTENDEES`), and popup-reminder application.
- **CalendarService** (`src/04-services/CalendarService.gs`): server-authoritative one-way sync. `bootstrap` (first-time calendar create + persistence), `status` (for the settings UI: feature flag + config + aggregate stats + calendar URL), `listSyncMap` (RBAC-scoped rows), `syncProject` / `syncMilestone` (hook targets — best-effort, never fail the parent write), `deleteProjectEvent` / `deleteMilestoneEvent` (soft-delete cascade), `resyncProject` (manual per-project "Sync now" that pushes the project + every milestone in one lock), `setEnabled` (Admin/OM ScriptProperty override), `runDailySync` (nightly sweep entrypoint). Attendee resolution honours the project manager on the `Project` record plus every active `PROJECT_MANAGER`/`OPERATION_MANAGER` assignment. Emails are deduped + email-regex-validated. Every mutation logs to `AuditService` on module `calendar` with action `sync`/`configure`.
- **CalendarController** RPCs: `calendar.status`, `calendar.list`, `calendar.resyncProject`, `calendar.setEnabled`, `calendar.runDailySync`.
- **Hooks**: `ProjectService.create`/`update`/`setStatus`/`remove`/`restore` and `MilestoneService.create`/`update`/`remove` each fire a best-effort `CalendarService.syncProject`/`syncMilestone` call after the audit log write. The call is triple-wrapped (service internal try/catch → `_syncCalendarBestEffort` local guard → Log.warn fallback) so a Google Calendar outage never fails a project/milestone mutation. Cascade on soft-delete: deleting a project also drops every milestone event.
- **Nightly reconciliation**: `ReminderService.runDailyReminders` now includes a `_runCalendarSweep` step that delegates to `CalendarService.runDailySync`. Pending + failed rows are retried in batches of `Config.CALENDAR.SWEEP_BATCH_SIZE` (100 default), least-retried first. Drift detected via etag comparison is corrected by overwriting with ERP state — Google-side manual edits are NOT re-imported.
- **RBAC**: new `calendar` resource. Grants shipped:
  - **Admin**: wildcard.
  - **Director**: `calendar.read` (all).
  - **Finance**: `calendar.read` (all).
  - **OM**: `calendar.read` (all) + `calendar.sync` (all).
  - **PM**: `calendar.read` (own) + `calendar.sync` (own).
  - **Supervisor**: `calendar.read` (team).
  - **Employee**: `calendar.read` (own).
- **OAuth**: `https://www.googleapis.com/auth/calendar` added to `appsscript.json`. Existing deployments need to re-authorise; the first `runInstall()` or `bootstrap()` call handles the consent prompt.
- **UI** (`src/ui/modules/calendarSync/`): new `#/calendar` sidebar entry with a status board (Synced / Pending / Failed / Skipped stat cards), a link that opens the org calendar in a new tab, a "Run reconciliation" button (RBAC-gated), a status-filtered sync-map table showing per-row status, error preview + a per-project "Sync" button, and a help-note panel explaining sync semantics. The project wizard now includes a "Sync to Google Calendar" switch on the details step, defaulting to on.
- **Migration**: `migrateCalendarSync()` idempotently creates the `CalendarSyncMap` sheet and appends the `syncCalendar` column to `Projects` on pre-existing workspaces. Wired into `migrateAll()` so upgraders catch up with a single click. `PropertiesService.CALENDAR_ID` is populated automatically on the first `bootstrap()` call, so no manual step is needed for the calendar itself.
- **Config**: `Config.CALENDAR` block — `CALENDAR_NAME` (label used on first bootstrap), `CALENDAR_ID` (compile-time constant, falls back to ScriptProperties), `SYNC_PROJECTS` (true), `SYNC_MILESTONES` (true), `SEND_INVITES` (false — most orgs already share the calendar, so invitations are noisy), `REMINDER_MINUTES` ([60, 1440] — popup 1 hour and 1 day before), `MAX_ATTENDEES` (25), `SWEEP_BATCH_SIZE` (100).
- **Feature flag**: `Config.FEATURES.CALENDAR_SYNC` set to `true`. Runtime override via `ScriptProperties.CALENDAR_SYNC_ENABLED` so admins can silence sync without a redeploy.
- **Docs**: this section, `02-db-design` (CalendarSyncMap sheet + `syncCalendar` column notes), `04-architecture-and-api` (`CalendarHelper`, `CalendarService`, RPC catalog, OAuth scope), `05-security` (RBAC + audit + attendee-privacy notes), `07-e2e` §7I test checklist, `09-user-manual` sections for Admin, Director, PM, OM.

##### 12.10.j Phase 2j — Dark mode ✅ DONE

Deliverables:
- **New column**: `Users.theme` — one string per user, one of `light` / `dark` / `auto` (blank cells interpreted as `auto`). `USER_THEME` enum lives on `Enums.gs`. Idempotent migration `migrateUserTheme()` appends the column on pre-existing workspaces and is wired into `migrateAll()`. Storing the choice on `Users` rather than `UserPreferences` (which is category-keyed with `inAppEnabled` / `emailEnabled` booleans) kept the schema surface small and let the login / `auth.me` responses carry the value for free.
- **AuthService**: `_publicUserView` now includes `theme` on every login / `auth.me` response. New `AuthService.setTheme(payload, ctx)` persists a user's choice through `UserRepository.update` — no permission check beyond "authenticated" since a user can only change their own theme. Every write is audited on module `user` with the `oldValue`/`newValue` pair. `AuthValidator.validateSetTheme` gates the enum.
- **AuthController**: new `auth.setTheme` RPC.
- **CSS tokens** (`src/ui/assets/app.css.html`): all hard-coded hex values in the ERP-namespaced classes were replaced with semantic custom properties — `--erp-surface`, `--erp-surface-muted`, `--erp-surface-elevated`, `--erp-border`, `--erp-border-strong`, `--erp-text`, `--erp-text-muted`, `--erp-text-subtle`, `--erp-text-inverse`, `--erp-accent`, `--erp-accent-hover`, `--erp-accent-soft`, `--erp-success`, `--erp-warning`, `--erp-danger`, `--erp-shadow-sm/md/card`, `--erp-auth-gradient`, `--erp-loader-veil`, and a dedicated `--erp-chart-*` block for the Chart.js palette. All tokens have a `[data-bs-theme="dark"]` override that provides a warm near-black surface (`#151a24` / `#1b2130` / `#232a3c`), a lifted-blue accent (`#4c8bff`), and higher-contrast muted text (WCAG AA — text-on-surface ≈ 14.2:1, muted-text-on-surface ≈ 7.3:1). Bootstrap-native components (`.card`, `.table`, `.modal`, `.form-*`, `.btn`, `.alert`, `.badge`, `.dropdown-menu`, `.text-bg-*`) inherit dark variants automatically from Bootstrap 5.3.x's `[data-bs-theme]` hook — no per-component override needed.
- **FOUC prevention**: a synchronous, dependency-free inline script at the top of `layouts/Head.html` reads the persisted preference from `localStorage.erp.theme` and (on `auto` / unset) falls back to `matchMedia('(prefers-color-scheme: dark)')`. It writes `data-bs-theme` and `data-erp-theme-pref` on `<html>` BEFORE Bootstrap's stylesheet paints, eliminating flash. The `<meta name="theme-color">` is also flipped so the mobile browser chrome matches the palette. Because the auth pages (Login / Forgot / Reset / ChangePassword) render as templates inside the same `AppShell.html`, the early script covers them without any per-page shim.
- **ERP.theme runtime**: new namespace on the client (`src/ui/assets/app.js.html`) exposing `getPreference`, `getEffective`, `apply(pref, opts)`, `set(pref)`, and `cycle()`. `apply` writes `<html>` attributes, refreshes `<meta name="theme-color">`, sets Chart.js defaults from the current CSS variables, and dispatches a `themechange` event. `set` also fires an `auth.setTheme` RPC (fire-and-forget — failure keeps the local theme applied and toasts a soft warning). `ERP.session.setUser` was wrapped so both the login response and the `auth.me` bootstrap automatically call `ERP.theme.apply(user.theme)`. A `matchMedia('(prefers-color-scheme: dark)')` change listener re-applies the effective theme when the user is on `auto` and the OS toggles.
- **Navbar toggle**: a single icon button on the navbar cycles `light` → `dark` → `auto`. The icon (`light_mode` / `dark_mode` / `brightness_auto`) and title reflect the *current preference* (not the effective theme) so the `auto` state is discoverable. The button re-renders via the `themechange` listener when the theme changes through other channels (Preferences page, OS toggle).
- **Preferences page**: a new "Appearance" card slots below the notification-categories card. Three radio buttons (Light / Dark / Auto) preview instantly on click and persist via `ERP.theme.set`.
- **Chart.js theming** (`src/ui/modules/dashboard/Dashboard.js.html`): line accent + fill are pulled from `--erp-chart-line-1` / `--erp-chart-line-1-fill`, category palette swaps between a light-mode Bootstrap-esque set and a dark-mode brightened set, and `Chart.defaults.color` / `.borderColor` are set from `--erp-chart-tick` / `--erp-chart-grid` before every render. The dashboard now subscribes to `themechange` and rebuilds its Chart.js instances (destroy + recreate) so the palette flip is instant.
- **Print stylesheet**: a `@media print` block forces the light palette regardless of the runtime theme (dark PDFs are unreadable) and strips shell chrome (sidebar, navbar, toasts, page loader, theme toggle, button rows, modal footers, `.no-print`).
- **Feature flag**: `Config.FEATURES.DARK_MODE` set to `true`. The theme toggle in the navbar and the Appearance card in Preferences both carry `data-feature="DARK_MODE"` so future gating is one line away.
- **Docs**: this section, `02-db-design` (Users.theme note), `04-architecture-and-api` (theme flow + token catalog + `auth.setTheme` RPC), `07-e2e` §7J test checklist, `09-user-manual` sections for Admin, Director, PM, Finance, Employee.

### 12.11 Phase 3 — Future (On Demand)

- ✅ Timesheet & billable hours (Phase 3a — DONE, see §12.11.a)
- ✅ Client-facing portal — read-only MVP (Phase 3c-α — DONE, see §12.11.c)
- ✅ Notifications — Telegram + Google Chat (Phase 3g — DONE, see §12.11.g)
- ✅ Role display rename (Phase 3h — DONE) — Director → Head of Operations, PM → Manager On-site, OM → Lead Operation Manager
- ✅ PM handover + co-PM auto-substitute to OM (Phase 3i — DONE, see §12.11.i)
- ✅ Field Ops Cash Advance (Phase 3j — DONE, see §12.11.j)
- ✅ Field Ops Settlement Review + SLA Reminders (Phase 3k — DONE, see §12.11.k)
- Invoice generation
- Looker Studio dashboard
- WhatsApp API integration
- Cloud SQL migration
- PWA mobile
- SSO Google OAuth
- 2FA

#### 12.11.a Phase 3a — Timesheet & billable hours ✅ DONE

Employees log weekly hours by project + milestone; PMs / OMs approve
so the org finally has a source of truth for actual-vs-billable capacity
(and a natural feed for the future Invoicing phase).

Deliverables:
- **New sheets**: `Timesheets` (weekly header, one row per employee × week) and
  `TimesheetEntries` (per-day, per-project rows). `Timesheets.status` uses
  `TIMESHEET_STATUS` (`Draft` / `Submitted` / `Approved` / `Rejected` / `Locked`).
  Totals (`totalHours`, `totalBillableHours`) are recomputed server-side on
  every save so they can't drift. `primaryProjectId` is auto-set to the
  project with the most hours for that week and drives PM-scope filtering.
- **State machine**: `Draft` → `Submitted` (employee) → `Approved` / `Rejected`
  (PM or OM) → `Locked` (OM / Admin, batch month-end close). Rejections carry
  a reason and return the row to Draft-editable. `Locked` freezes edits and
  can only be reversed by an OM / Admin `unlock`.
- **Approver semantics**: OM / Admin can approve or reject any submitted
  timesheet (scope `all`). A PM can approve or reject any timesheet whose
  entries touch a project on which they hold an active
  `ASSIGNMENT_ROLE.PROJECT_MANAGER` assignment. Timesheets with no project
  entries at all (internal-only weeks) can only be actioned by scope-`all`
  approvers.
- **RBAC**: `timesheet` resource added to all 7 role blocks in
  `PERMISSION_MATRIX`. ADMIN inherits `*` / `*` / `all`; DIRECTOR & FINANCE
  get `read.all` (Finance needs it for the future invoicing pipeline); OM
  gets full org-wide CRUD + `approve.all` + `lock.all`; PM gets `read.team`
  + `create/update/submit.own` + `approve.team`; SUPERVISOR gets
  `read.team` + `create/update/submit.own`; EMPLOYEE gets `read.own`
  + `create/update/submit.own`.
- **Service** (`TimesheetService`): `upsertWeek` (create-or-full-replace
  entries), `submit`, `approve`, `reject`, `lock`, `unlock`, `list`, `get`,
  `myCurrentWeek` (returns an existing header or a virtual draft so the
  client can render an empty grid), `stats` (dashboard rollup), plus two
  sweeps `runWeeklyReminderSweep` and `runAutoLockSweep`. Every write goes
  through `LockHelper.withLock` and is audit-logged.
- **RPC surface** (`TimesheetController`, `auth`-gated): `timesheet.list`,
  `timesheet.get`, `timesheet.myCurrentWeek`, `timesheet.upsertWeek`,
  `timesheet.submit`, `timesheet.approve`, `timesheet.reject`,
  `timesheet.lock`, `timesheet.unlock`, `timesheet.stats`,
  `timesheet.runWeeklyReminder` (scope `all` only), `timesheet.runAutoLock`
  (scope `all` only).
- **Approval Inbox**: `approval.inbox` now aggregates timesheets alongside
  expenses / budgets / cash advances. Rows are shaped with
  `currency: 'h'` so the inbox can render "12.5 h" instead of a currency
  amount. The sidebar approval-badge automatically picks them up.
- **Notifications**: new `NOTIFICATION_CATEGORY.TIMESHEET` + five types
  (`TIMESHEET_SUBMITTED`, `TIMESHEET_APPROVED`, `TIMESHEET_REJECTED`,
  `TIMESHEET_LOCKED`, `TIMESHEET_WEEKLY_REMINDER`). Recipients are always
  resolved by `TimesheetService` (PMs of touched projects + OM fallback on
  submit; the employee on approve / reject / lock; drafters on the Friday
  nag). `UserPreferencesService.DEFAULTS` gets the new category with
  in-app AND email defaulting to on.
- **Reminders**: `ReminderService.runDailyReminders` now calls
  `TimesheetService.runWeeklyReminderSweep` (guards on
  `Config.TIMESHEET.REMINDER_DAY` + `REMINDER_HOUR`) and
  `runAutoLockSweep` (guards on `AUTO_LOCK_AFTER_DAYS`, 0 = off) so no new
  trigger is needed — the existing 07:00 daily trigger handles both.
- **Dashboards**:
  - Employee: "This week timesheet" card (hours so far + status).
  - PM: pending-timesheet count merged into the "Awaiting my approval"
    card so PMs see one number for everything.
  - Finance: "Billable hours · this week" card + a bar chart
    `view.charts.billableHoursThisWeek` (approved-billable hours per day).
  - Director: "Timesheets this week" compliance card (draft /
    submitted / approved counts).
- **UI** (`src/ui/modules/timesheet/`): new `#/timesheets` list view with
  quick-metric cards, status + week filters, inline Submit button per
  Draft/Rejected row, and a "My current week" button that opens a
  virtual-draft weekly grid. The detail route
  `#/timesheets/<id | new>` renders a full weekly grid: 7-day columns ×
  N-project rows with 0.25-step hour inputs, billable toggle per row,
  add / delete row buttons, day-total tally in the footer, rejection
  reason banner, and status-aware action buttons (Save / Submit,
  Approve / Reject for approvers, Lock / Unlock for OM / Admin).
- **Config**: new `Config.TIMESHEET` block — `WEEK_START` (1 = Monday),
  `MAX_HOURS_PER_DAY` (24), `HOURS_STEP` (0.25),
  `SUBMISSION_DEADLINE_DAY` (5 = Friday), `REMINDER_DAY` / `REMINDER_HOUR`
  (Fri 15:00), `REMINDER_ENABLED` (true), `DEFAULT_BILLABLE` (true),
  `ALLOW_INTERNAL_HOURS` (true), `AUTO_LOCK_AFTER_DAYS` (0 = disabled).
- **Feature flag**: `Config.FEATURES.TIMESHEET` set to `true`. Sidebar
  entry, dashboard cards, and approval-inbox filter all carry
  `data-feature="TIMESHEET"` so the module can be gated off in a single
  config flip.
- **Migration**: idempotent `migrateTimesheet()` creates both sheets and
  is wired into `migrateAll()`. `DateUtil` gained `startOfWeek`,
  `endOfWeek`, and `dayOfWeek` helpers.
- **Docs**: this section, `02-db-design` (both sheet schemas),
  `04-architecture-and-api` (service + RPC + state machine),
  `05-security` (RBAC + audit + lock semantics), `07-e2e` §7K test
  checklist, `09-user-manual` sections for every role.

#### 12.11.c Phase 3c-α — Client-facing portal (read-only MVP) ✅ DONE

External clients now have their own front door. A single web-app URL
(`/exec?app=portal`) serves a tenant-scoped SPA where a client can see
the projects, milestones, and shared documents for their own Client
row — and nothing else. Explicitly read-only in this alpha; comments,
uploads, and invoice download land in Phase 3c-β.

Deliverables:
- **New sheet**: `ClientUsers` (separate from `Users`) — 1:1 with a
  `Clients` row, own passwords, own lock-out counter. Kept independent
  from staff auth so a client contact's email can shadow a staff email,
  staff-only helpers (Employee auto-link, theme storage) never fire for
  client logins, and session enumeration is trivially bounded to one
  table. `id` uses new prefix `CLU-…`.
- **New role**: `ROLE_CODES.CLIENT`. Seeded by `seedRoles()` and
  granted only these permission entries via `PERMISSION_MATRIX`:
  `portal.read.own`, `portal.project.read.own`,
  `portal.milestone.read.own`, `portal.files.read.own`,
  `portal.profile.read.own`, `portal.profile.update.own`. No admin
  resource is granted, so even a mis-seeded permissions row cannot
  give a CLIENT access to staff data.
- **Auth path**: new `ClientAuthService` mirroring `AuthService`
  (login / logout / forgot / reset / changePassword / me) but writing
  to `ClientUsers`. Session payload carries `clientId` in addition to
  `userId` / `roleCode`; `Router.gs` attaches `ctx.clientId` on every
  request. Client sessions default to `Config.PORTAL.SESSION_IDLE_MINUTES`
  (2 h, vs 8 h staff) and `Config.PORTAL.LOGIN_MAX_ATTEMPTS` (8 vs 5
  staff) so the portal cannot be used to lock out staff logins.
- **RPC surface** (`PortalController`, `portal.*` namespace):
  `portal.auth.login` (public), `portal.auth.forgot` (public),
  `portal.auth.reset` (public), `portal.auth.logout`,
  `portal.auth.me`, `portal.auth.changePassword`, `portal.dashboard`,
  `portal.project.list`, `portal.project.get`,
  `portal.milestone.listByProject`, `portal.files.list`. Every
  authenticated route is wrapped in a `_clientOnly` guard so a leaked
  staff token cannot hit portal RPCs even if the permissions matrix
  were mis-seeded.
- **Tenant isolation invariants**:
  1. Client-supplied `clientId` is never trusted — the server forces
     `clientId = ctx.clientId` from the session.
  2. `portal.project.get` and `portal.files.list` verify the loaded
     project's `clientId` matches the session and throw `NotFound` (not
     `PermissionDenied`) on mismatch, so foreign project IDs cannot be
     enumerated.
  3. `PortalService._scrubProject / _scrubMilestone / _scrubFile`
     strip staff-only fields (managerId, contractValue, notes,
     internal drive folder IDs, milestone weights) before returning a
     payload — the sanitiser layer *is* the client-visible contract.
- **Drive browsing**: new `DriveHelper.listProjectClientFolders` walks
  only the whitelisted project subfolders defined by
  `Config.PORTAL.VISIBLE_SUBFOLDERS` (default `contracts`, `photos`,
  `reports`). `receipts/` is deliberately excluded — its per-expense
  subfolder names would leak internal expense IDs. One-level walk only,
  best-effort — any per-file / per-folder SDK error is logged and
  skipped so a partial permission failure never breaks the Documents
  page.
- **UI**: separate `PortalShell.html` served when `?app=portal` is
  present, with its own `PortalTopBar` (Dashboard / Projects /
  Documents + user menu + Sign out) and its own `assets/portal.js`
  runtime. No staff module JS is loaded — the attack surface visible
  to a CLIENT user is exactly the portal templates and portal runtime,
  nothing else. Own localStorage keys (`erp.portal.*`) so a staff
  session and a client session can coexist in the same browser.
- **Pages**: PortalLogin, PortalForgot, PortalReset, PortalDashboard
  (project counts + next milestone + upcoming list), PortalProjectList
  (progress-bar cards grouped by status), PortalProjectDetail
  (milestone table + progress + start/end dates), PortalDocuments
  (project selector + grouped by subfolder + Drive URL passthrough),
  PortalProfile, PortalChangePassword.
- **Migration**: new idempotent `migrateClientPortal()` creates the
  `ClientUsers` sheet and re-runs `seedRoles()` / `seedPermissions()`
  so an existing workspace picks up the `CLIENT` role + `portal.*`
  grants on the next install. Wired into `migrateAll()`.
- **Config**: new `Config.PORTAL` block —
  `SESSION_IDLE_MINUTES`, `SESSION_REMEMBER_DAYS`,
  `LOGIN_MAX_ATTEMPTS`, `ALLOW_DOCUMENTS`, `VISIBLE_SUBFOLDERS`.
- **Feature flag**: `Config.FEATURES.CLIENT_PORTAL` set to `true`.
  `Router.doGet` refuses to render the portal shell when the flag is
  off, and `PortalService._requireFeature` short-circuits every RPC
  handler with a plain `Error` so flipping the flag is one edit.
- **Audit**: new `AUDIT_MODULE.CLIENT_AUTH` for login / logout /
  password events and `AUDIT_MODULE.PORTAL` reserved for future read /
  write events (Phase 3c-β).
- **Deliberately out of scope for the alpha** (park these in Phase
  3c-β / 3c-γ):
  - Comment on a project / milestone.
  - Upload to a `client-uploads/` subfolder.
  - Invite-a-client flow with server-generated temporary password.
  - Client-visible issue tracker.
  - Invoice download link (waits on Phase 3b).
  - PORTAL notification category with per-user email preferences.
- **Docs**: this section, `02-db-design` (`ClientUsers` schema),
  `04-architecture-and-api` (portal RPC catalog + shell branching),
  `05-security` (tenant isolation invariants + audit surface),
  `07-e2e` §7L test checklist, `09-user-manual` sections for Admin /
  OM (invite flow) and Client (portal walk-through).

#### 12.11.g Phase 3g — Notifications multi-channel (Telegram + Google Chat) ✅ DONE

Adds two side-channels alongside the existing in-app Bell + email
delivery: **Telegram Bot API** (per-user chat via `sendMessage`) and
**Google Chat Incoming Webhook** (per-user personal space). Both are
free — Telegram has no per-message cost, Chat webhooks are free with
Workspace — and neither requires a separate deployment or a public
webhook, so no security posture changes are introduced.

Deliverables:
- **Schema (idempotent migration)**:
  - `Notifications` sheet grows 8 delivery columns
    (`telegramStatus/Attempts/SentAt/Error` +
    `chatStatus/Attempts/SentAt/Error`). Mirrors the existing
    `emailStatus/*` quartet.
  - `UserPreferences` grows 2 per-category opt-in columns
    (`telegramEnabled`, `chatEnabled`).
  - New sheet **`UserNotificationChannels`** — one row per
    (userId × channel) with `identifier` (chat id / webhook URL),
    `displayName`, `verificationCode`, `verificationExpiresAt`,
    `status` (Pending / Active / Disabled), `verifiedAt`, plus
    observability columns (`lastSendAt`, `lastError`).
- **Delivery model — async queue on the same row**:
  - `NotificationService._emitToMany` sets `telegramStatus='pending'`
    and/or `chatStatus='pending'` at emit time based on
    `UserPreferencesService.effectiveFor` **and** an ACTIVE binding.
    No binding → status stays blank (never queued, never charged).
  - Two workers scheduled at `Config.NOTIFICATION_CHANNELS.WORKER_INTERVAL_MINUTES`
    (default 15 min): `processTelegramQueue()` and
    `processGoogleChatQueue()`. Each sweeps pending rows, delivers via
    the respective API, and stamps `sent` / `failed` + attempts +
    error back on the same row. Retry policy: retryable failures
    (HTTP 429 / 5xx / transport) leave the row PENDING for the next
    tick until `attempts ≥ MAX_ATTEMPTS` (default 5); non-retryable
    errors (401/403/4xx) flip immediately to `failed`.
  - Both workers guarded by `LockService.getScriptLock()` and paced
    with a 120 ms per-message sleep to stay under Telegram's 30
    msg/sec global cap and Chat's ~60/min per-space limit.
- **Telegram bot flow**:
  - Admin one-shot: `setupTelegramBot('<token>')` from the Apps
    Script editor. Token stored in `ScriptProperties.TELEGRAM_BOT_TOKEN`;
    validated by round-tripping `getMe` before persist.
  - User onboarding: on the Preferences page → "Generate link code"
    → sistem issues a **6-digit code with 15 min TTL**. User opens the
    ERP bot in Telegram and replies `/link 123456`. The **long-poller**
    (`pollTelegramUpdates`, every 5 min) matches the code to the
    pending binding, stamps the `chatId`, and flips status to
    `Active`.
  - Inbound commands supported: `/start`, `/link CODE`, `/unlink`,
    `/help`. Unknown commands stay silent unless the sender is
    already linked. `/unlink` inside the chat immediately disables
    the binding server-side + sends courtesy notice.
  - Inbound uses **long-polling on a schedule** rather than a public
    webhook, so the deployed web app can remain
    `appsscript.json → access: DOMAIN`. No `doPost` is introduced.
- **Google Chat flow**:
  - User creates a personal Space in Google Chat, adds an Incoming
    Webhook app, copies the URL, pastes it into the Preferences page
    → "Save + test". `GoogleChatService.validateWebhookUrl` refuses
    anything not hosted on `chat.googleapis.com/v1/spaces/…` and
    missing `key=` / `token=` query parameters. A successful `sendTest`
    flips the binding to `Active`.
  - Outbound-only. Chat's Slack-style link syntax `<url|Label>` is
    used to embed a deep-link back into the ERP.
- **RPC surface** (`NotificationChannelsController`):
  - `channels.getStatus` — feature flags + per-channel binding state.
  - `channels.telegram.generateCode` / `.unlink` / `.test`
  - `channels.chat.bind` (accepts `{ webhookUrl, displayName? }`) /
    `.unlink` / `.test`
- **UI (Preferences page)**:
  - The category table gains 2 new columns (Telegram, Chat) that
    render only when the corresponding feature flag is on and the
    user has bound the channel.
  - Two new "Connected channels" cards below the table with
    link/unlink + test flows. Bindings can be reset or disabled from
    inside the chat itself (Telegram `/unlink`) or from the ERP UI.
- **Feature flags**: `Config.FEATURES.TELEGRAM` and
  `Config.FEATURES.GOOGLE_CHAT` — both **default `false`**. Turning
  either on requires either a bot token (`TELEGRAM_BOT_TOKEN`) or a
  user actively binding a webhook URL. `_emitToMany` respects the
  flag before it ever queues.
- **Audit**: new `AUDIT_MODULE.NOTIFICATION_CHANNEL` and three new
  actions — `AUDIT_ACTION.LINK`, `UNLINK`, `SEND`. Every outbound
  delivery attempt (success or terminal failure) logs a `SEND` row
  with the channel + notification id + user id + short error string.
- **Config (`Config.NOTIFICATION_CHANNELS`)**:
  - `TELEGRAM`: `MAX_ATTEMPTS`, `MAX_PER_RUN`, `HTTP_TIMEOUT_MS`,
    `POLL_EVERY_MINUTES`, `POLL_LIMIT`, `POLL_TIMEOUT_SECONDS`,
    `LINK_CODE_TTL_MINUTES`, `RETRY_BASE_DELAY_MS`.
  - `CHAT`: `MAX_ATTEMPTS`, `MAX_PER_RUN`, `HTTP_TIMEOUT_MS`,
    `RETRY_BASE_DELAY_MS`, `WEBHOOK_URL_HOST`.
  - Shared: `WORKER_INTERVAL_MINUTES` (default 15).
- **Migration**: `migrateNotificationChannels()` adds the 8 + 2
  columns and creates `UserNotificationChannels` if missing. Wired
  into `migrateAll()` so an existing workspace catches up on the
  next install. `installNotificationChannelTriggers()` installs the
  two workers + poller triggers; `uninstallNotificationChannelTriggers()`
  removes them cleanly.
- **Deliberately out of scope for this phase** (park for later):
  - Interactive Telegram inline buttons (Approve / Reject inline).
  - Google Chat App with `card_clicked` events (needs Marketplace
    deployment + OAuth).
  - Team-space or per-category broadcast (all channels are
    per-user).
  - SMS / WhatsApp channels — see `01-analysis-and-requirements`
    FF-6 (still in backlog).
  - Web Push (browser notifications outside the tab).
- **Docs**: this section, `02-db-design` (`UserNotificationChannels`
  schema + new columns on `Notifications` and `UserPreferences`),
  `04-architecture-and-api` (channel abstraction, worker flow,
  RPC catalog), `05-security` (token secrecy, tenant boundaries,
  rate limits, feature-flag enforcement), `07-e2e` §7M test
  checklist, `09-user-manual` sections for Admin (bot setup) and
  every role (bind/unlink flow).

#### 12.11.i Phase 3i — PM Handover + Co-PM auto-substitute to OM ✅ DONE

- **Motivation**: Two related pain points around PM ownership.
  1. Transferring a project from one PM to another required three
     manual steps (edit project → complete outgoing assignment →
     create incoming assignment) with no atomicity — dropping any
     one step left the project in an inconsistent state (0 PM or
     duplicate active PM).
  2. Projects with two active PMs (co-PM) had ambiguous approval
     ownership. Both PMs got the item in their inbox; whoever
     clicked first won, and the loser hit a StateTransitionError.
     Team was unclear on who was expected to sign off.
- **PM Handover (`project.handover` RPC)**:
  - Access: `project:handover:all` — granted to ADMIN + OM.
  - Atomic in a single `LockHelper.withLock`:
    1. Complete every active outgoing `ProjectManager` assignment
       on the project (`endDate = effectiveDate − 1`).
    2. Insert an active incoming assignment (`startDate = effective`,
       allocation copied from the primary outgoing assignment).
    3. Update `Project.managerId`.
    4. Emit one `AUDIT_ACTION.HANDOVER` row spanning both sides.
    5. Best-effort fan-out via `NotificationService.emitProjectHandover`:
       outgoing PM ("you transferred"), incoming PM ("you are the new
       PM — pending approvals moved to your inbox"), project OMs +
       Head of Ops ("PM handover on <project>").
  - Open approvals follow the ownership change automatically because
    the chain's PM step resolves the approver dynamically from active
    assignments — no chain rewrite needed.
  - UI: yellow **Handover PM** button on the project detail page,
    gated by `data-role-any="ADMIN,OM"`. Modal shows outgoing PM
    (readonly), incoming PM dropdown (populated via a new
    `employee.listPmCandidates` RPC that returns only employees
    whose linked login has `roleCode='PM'`), effective date, and
    a free-form reason.
- **Co-PM disambiguation (auto-substitute PM → OM)**:
  - `ApprovalService._pmOrOmStep(projectId)` runs at chain build
    time. If `_countActivePMs(projectId) >= 2`, the chain's PM step
    is replaced with an OM step targeting the same project.
  - New enum values `EXPENSE_STATUS.PENDING_OM`, `CASH_ADVANCE_STATUS
    .PENDING_OM`, `BUDGET_REQUEST_STATUS.PENDING_OM` distinguish
    the co-PM path from a regular PM approval.
  - `_userIsOmOfProject(userId, projectId)` resolves the approver:
    an active `OperationManager` assignment on the project, or any
    system OM user (fallback). Head of Operations still has full
    bypass via `approve.om:all` (granted alongside their existing
    approve.pm bypass).
  - Notification: `_resolveApproversForStep` routes OM steps to
    project OMs first, then falls back to org-wide OM users.
  - Same substitution triggers automatically during a PM handover
    window (both employees are momentarily active PMs) — submissions
    caught mid-transition are safely routed to the Lead OM.
- **Permissions added**:
  - `project:handover:all` → DIRECTOR, OM.
  - `expense:approve.om:all` / `cashAdvance:approve.om:all` /
    `budgetRequest:approve.om:all` → DIRECTOR (bypass).
  - `expense:approve.om:own` / `cashAdvance:approve.om:own` /
    `budgetRequest:approve.om:own` → OM (project-scoped via
    `_userIsOmOfProject`).
  - ADMIN inherits everything via `*:*:all`.
- **UI updates**: status dropdowns for Expense / CashAdvance /
  BudgetRequest gain a `PendingOM → Pending Lead Operation Manager`
  option; Report filters, Advanced Filter enum values, dashboard
  badges, and the individual detail-view status notes all learn the
  new state. Approval detail chain viz already handled `OM` from
  Phase 3h.
- **Migration**: none — new enum values / permission rows only
  affect submissions filed AFTER re-seeding. Run
  `seedPermissions()` in Apps Script editor to activate the new
  permission grants without touching existing chains.
- **Rollback**: revert to previous deployment version. New enums
  become dead values, chains built during the rollback window
  degrade gracefully to `PENDING_FINANCE` fallback.
- **Docs**: this section, `09-user-manual` § 2.13 (Admin handover
  procedure) + § 4.6 (co-PM approval behavior), `panduan-role-rbac`
  §§ 3.3 – 3.4.

#### 12.11.j Phase 3j — Field Ops Cash Advance ✅ DONE

Field engineers / juniors dispatched for site/BTS/customer visits need
a much richer intake than the plain Cash Advance can capture (ticket
ref, site coordinates, transportation plan, bank details, itemised
RAB). Phase 3j introduces a discriminated `type = 'FieldOps'` sub-type
of Cash Advance with an extended form, RAB line items, and a distinct
approval ladder that starts at the requester's Supervisor.

**Motivation**:
- Junior engineers historically raised paper memos / WhatsApp chats
  for their site visit budgets. Moving this into the system produces
  a paper trail, enables SLA metrics, and lets Finance settle the
  advance through the same disburse/settle plumbing the rest of the
  CA module already uses.
- Every field visit **must** be tied to (a) a ticket / SR reference
  and (b) a specific project + MA line so the amount lands in the
  project's realization ledger. There is no "orphan" ticket-only
  cash advance — that would defeat the purpose of the Budget module.
- Approval must start at the Supervisor (org hierarchy) rather than
  the PM, because a supervisor often has direct visibility on the
  ticket and their team, whereas the PM only handles the escalations
  and the budget guard-rails.

**Implementation**:
- **Data model**:
  - `CashAdvances` sheet — 20 new columns for extended metadata plus
    a `type` discriminator (legacy rows read as `'General'`).
  - New sheet **`CashAdvanceLineItems`** — one row per RAB line
    (category / detail / amount / sortOrder); parent-scoped bulk
    replacement on each Draft save.
  - Idempotent migration **`migrateFieldOpsCashAdvance()`** wired
    into `migrateAll()`.
- **Approval chain** (`ApprovalService.buildFieldOpsCashAdvanceChain`):
  - Supervisor (always) → PM (≥ IDR 5,000,000) → OM (≥ IDR 20,000,000)
    → Finance (always) → HoO (≥ IDR 50,000,000).
  - Thresholds live in `Config.APPROVAL.FIELD_OPS_*`.
  - Supervisor resolution walks in order: active SiteSupervisor on
    the linked project → `Department.managerId` of the requester's
    Department → any active SUPERVISOR-coded user.
- **New enum values**: `CASH_ADVANCE_STATUS.PENDING_SUPERVISOR`,
  `CASH_ADVANCE_TYPE` (General/FieldOps), `FIELD_OPS_JUSTIFICATION`,
  `FIELD_OPS_VEHICLE_TYPE`, `RAB_CATEGORY`.
- **Permissions**:
  - `cashAdvance:approve.supervisor:all` — ADMIN, DIRECTOR (bypass).
  - `cashAdvance:approve.supervisor:own` — SUPERVISOR, EMPLOYEE
    (the latter only fires the auto-skip on self-approval).
  - `cashAdvance:read|create|update:own` re-granted to EMPLOYEE so
    they can raise + track their own field-visit requests. Cash
    Advance module reappears in the EMPLOYEE sidebar as a result.
- **RPC**: new route `cashAdvance.upsertFieldOps` (accepts extended
  fields + `lineItems[]` + optional inline base64 uploads for the
  Gmap screenshot and Memo/Proposal); existing `cashAdvance.submit`
  reused for send-up-the-chain.
- **UI**:
  - New form template `CashAdvanceFieldOps.html` matching the
    reference mock (4 sections + auto-total RAB grid).
  - New JS module `CashAdvanceFieldOps.js.html` with routes
    `#/cash-advance-fieldops/new` and `#/cash-advance-fieldops/<id>`.
  - Cash Advances list gains a **Pengajuan Operasional** button
    (perm-gated to `cashAdvance:create:own`).
  - `PendingSupervisor` label and badge added to Report filters,
    Advanced Filter enum, Cash Advance module, and the Dashboard.
- **Migration & rollback**:
  - `migrateFieldOpsCashAdvance()` is idempotent — safe to re-run.
  - Re-run `seedPermissions()` after deploying to activate the new
    permission grants (existing sessions must sign out to pick up
    the refreshed permission list).
  - Rollback: revert deployment. New enums become dead values; the
    two new columns on `CashAdvances` stay populated but unread.
- **Docs**: this section, `09-user-manual` § 4.7 (Field Ops flow),
  `panduan-role-rbac` (mention new EMPLOYEE grant + Supervisor
  chain step).

#### 12.11.k Phase 3k — Field Ops Settlement Review + SLA Reminders ✅ DONE

Once a Field Ops cash advance is `Disbursed`, the engineer must send in
receipts + a work-completion evidence packet within 10 calendar days
and route them through **Supervisor → Lead Operation Manager →
Finance** before Finance can close the loop. Excess funds must be
returned with a receipt logged by Finance before finalization.

**Motivation**:
- Finance can't audit a settlement without confirming (a) the work
  was actually done (Supervisor's job) and (b) the spending was
  proportionate to the RAB (OM's job). Prior state — settlement went
  straight to Finance — meant those two layers had no formal
  chance to bounce a submission with weak evidence.
- Advances sitting `Disbursed` indefinitely tie up MA balance and
  drift out of the outstanding-advance report. A calendar-day
  SLA + reminder ladder pushes closure without needing a human to
  chase.

**Implementation**:
- **New statuses**: `CASH_ADVANCE_STATUS.PENDING_SETTLEMENT_SUPERVISOR`
  and `PENDING_SETTLEMENT_OM`. Legacy General CAs remain unaffected —
  they route directly to `PENDING_SETTLEMENT` as before.
- **New columns on `CashAdvances`**: `settlementDueDate`,
  `settlementApprovalChain` (Supervisor→OM sub-chain JSON),
  `settlementRemindersSent` (idempotent-per-offset array),
  `excessRefundReference`, `excessRefundedAt`, `excessRefundedBy`.
  Idempotent migration `migrateFieldOpsCashAdvance()` extended (same
  function; adds new columns to existing sheet).
- **Config**:
  - `Config.APPROVAL.FIELD_OPS_SETTLEMENT_SLA_DAYS = 10` (calendar).
  - `Config.APPROVAL.FIELD_OPS_SETTLEMENT_REMINDERS = [-3, 0, 1, 3, 7]`.
- **ApprovalService**: new `buildFieldOpsSettlementChain` +
  `fieldOpsSettlementStatusFor`. The Supervisor step reuses the
  Phase 3j `_userIsSupervisorFor` resolver (project → dept manager →
  org-wide fallback). The OM step reuses the existing per-project OM
  resolver.
- **CashAdvanceService**:
  - `disburse()` stamps `settlementDueDate = disbursedAt + SLA` and
    initialises `settlementRemindersSent = []` for FieldOps CAs.
  - `submitSettlement()` routes FieldOps CAs to the Supervisor-OM
    chain; General CAs keep the direct-to-Finance path.
  - New `approveSettlement(id)` / `rejectSettlement(id, reason)` for
    the Supervisor + OM reviewers.
  - New `recordExcessRefund(id, reference)` — Finance-only precondition
    for closing an excess-heavy CA.
  - New `runSettlementReminderSweep()` — daily worker. Idempotent per
    (CA × offset) via `settlementRemindersSent`.
  - `finalizeSettlement()` now throws if FieldOps + excess > 0 and
    `excessRefundReference` is empty.
- **Permissions**:
  - Supervisor role: `cashAdvance:approve.settlementSupervisor:own`.
  - OM role: `cashAdvance:approve.settlementOm:own`.
  - Finance role: `cashAdvance:refund.record:all` (in addition to
    existing `settlement.finalize:all`).
  - Admin / HoO: `cashAdvance:approve.settlementSupervisor:all` +
    `approve.settlementOm:all` + `refund.record:all` bypass grants.
- **RPC routes** (`CashAdvanceController`): new endpoints
  `cashAdvance.approveSettlement`, `cashAdvance.rejectSettlement`,
  `cashAdvance.recordExcessRefund`.
- **Notifications** (`NotificationService`):
  - `emitCashAdvanceSettlementSubmitted` now targets the FieldOps
    current-step approvers instead of Finance directly.
  - `emitCashAdvanceSettlementDecision(advance, {decision, chain,
    actorId, reason})` — routes approved-forward emails to the next
    step, rejected emails back to the requester.
  - `emitCashAdvanceSettlementReminder(advance, {offset, daysFromDue})`
    — notifies Employee + project Supervisor(s) + Dept-manager
    fallback + project OM(s).
  - New `NOTIFICATION_TYPE.CASH_ADVANCE_SETTLEMENT_{APPROVED,REJECTED,
    REMINDER}` enum values.
- **Trigger**: `installSettlementReminderTrigger()` — daily 08:00
  (`runCashAdvanceSettlementReminderSweep` top-level entry). Wired
  into the OnInstall exports + top-level installers alongside the
  existing Issue Escalation trigger. Uninstaller provided.
- **Audit**: new `AUDIT_ACTION` values `APPROVE_SETTLEMENT`,
  `REJECT_SETTLEMENT`, `RECORD_REFUND`, `REMIND`. Each transition on a
  settlement chain leaves a discrete audit row so Finance / auditors
  can reconstruct the closure.
- **UI**:
  - Cash Advance detail — new "Approve settlement" / "Reject
    settlement" buttons appear for the current-step reviewer.
  - "Record excess refund" button appears for Finance when
    `PendingSettlement` + `settlementExcessAmount > 0` +
    `excessRefundReference` blank; "Finalize settlement" replaces
    it once the refund is logged.
  - Status badge + label maps updated in Cash Advance list,
    Dashboard, Advanced Filter, and Report filters.
  - Settlement summary shows `settlementDueDate` + days-remaining /
    overdue when the CA is `Disbursed` but not yet submitted.
- **Migration & rollback**:
  - `migrateFieldOpsCashAdvance()` adds the new columns idempotently.
  - `seedPermissions()` must be re-run to grant the new permission
    tuples.
  - `installSettlementReminderTrigger()` after deploy to activate the
    daily sweep.
  - Rollback path: uninstall the trigger, revert the deployment.
    Legacy FieldOps rows with a partial chain fall back to
    `PendingSettlement` on the next submit (chain field ignored).
- **Docs**: this section, `09-user-manual` § 4.8 (Field Ops
  Settlement flow), `panduan-role-rbac` (Supervisor / OM
  settlement grants + Finance refund-record grant).

### 12.12 Testing Strategy

Karena Apps Script tidak native mendukung unit testing:
- **Manual test scripts** di `tests/manual-checklist.md` per module
- **Test data seeder** function untuk populate 100+ realistic records
- **QA spreadsheet** terpisah untuk pre-prod test
- **Regression checklist** wajib jalankan sebelum release

Optional Phase 2: setup Node.js Jest + GAS mock library (`gas-mock-globals`) untuk unit test murni logic tanpa Sheets.

### 12.13 Deployment Strategy

1. **Development**: local + clasp push ke Dev Spreadsheet copy
2. **Staging**: clasp push ke Staging Apps Script bound ke Staging Spreadsheet copy dari data prod (anonymized)
3. **Production**: clasp push ke Prod Apps Script; version tag di Apps Script deployment
4. **Rollback**: revert ke previous deployment version via GAS Web App UI (< 1 min)

### 12.14 Success Metrics

Setelah 1 bulan penggunaan MVP:
- ≥ 80% karyawan aktif menggunakan sistem (login weekly)
- ≥ 90% approval flow via sistem (bukan lagi WhatsApp)
- Waktu buat report bulanan turun dari 4 jam → 15 menit
- 0 kejadian data loss (backup verified)
- Rata-rata page load < 3 detik
- Uptime ≥ 99% (excluding Google Workspace incident)

### 12.15 Migration Decision Point

Setelah 6 bulan MVP production, evaluasi:
- Total records aktif per sheet
- Frekuensi lock timeout errors
- Average query time dashboard
- User complaints tentang performance

Bila 2 dari 4 threshold tercapai → mulai plan migrasi ke **Cloud SQL PostgreSQL** (~3 minggu effort dengan repository pattern yang sudah ready).

---

## Section 13. Awaiting Approval

Semua planning selesai. **Sebelum saya mulai generate kode**, mohon review 6 dokumen ini dan konfirmasi:

1. Apakah skema database (18 sheets) sudah lengkap sesuai kebutuhan bisnis Anda?
2. Apakah permission matrix (section 10.2) sesuai budaya perusahaan?
3. Apakah approval thresholds default (perlu di-set konkret sekarang atau nanti)?
4. Apakah 14-week MVP roadmap realistis dari sisi resource tim Anda?
5. Ada modul/rule bisnis spesifik industri Anda yang belum tercover?

Setelah approval, saya akan mulai Phase 0 (Foundation) sesuai roadmap.
