# Setup Guide (Phase 0)

End-to-end steps to get a fresh copy of the ERP running on your Google Workspace account. Estimated time: **30 minutes**.

Prerequisites:
- Node.js ≥ 18 (for clasp)
- A Google Workspace account (or personal Google account — the app will still work, just without domain restrictions)
- Google Apps Script "Google Apps Script API" enabled: https://script.google.com/home/usersettings

---

## 1. Clone & install tooling

```bash
git clone <your-repo-url> erp-system
cd erp-system
npm install
npx clasp login
```

`clasp login` opens a browser tab; sign in with the Google account that will own the Apps Script project.

## 2. Create the Apps Script project

```bash
npx clasp create --type webapp --title "LA ITPS ERP" --rootDir ./src
```

`clasp` creates two artifacts:
- A new Apps Script project (visible at https://script.google.com)
- A local `.clasp.json` with its `scriptId`

Copy `.clasp.json.example` values into the freshly-generated `.clasp.json` (specifically `filePushOrder` — clasp does not populate it automatically):

```bash
# Manually merge filePushOrder from .clasp.json.example into .clasp.json
```

## 3. Push the code

```bash
npm run push
```

Verify in the Apps Script editor (`npm run open`) that all files landed under the `src/*` folders.

## 4. Bootstrap the database

Open the Apps Script editor, select `OnInstall.setupSpreadsheet` from the function dropdown, click **Run**. Grant OAuth consent when prompted (this is a one-time approval).

The execution log (View → Logs) will print:

```
SPREADSHEET CREATED
URL: https://docs.google.com/spreadsheets/d/…
ID:  1abc…xyz
```

Copy the ID.

## 5. Bootstrap the Drive folder

Same editor, run `OnInstall.setupDriveRoot`. Copy the printed folder ID from the logs.

## 6. Update Config.gs

Edit `src/00-config/Config.gs`, replace the two placeholder constants with the IDs from steps 4 and 5:

```js
SPREADSHEET_ID: '1abc…xyz',
DRIVE_ROOT_FOLDER_ID: '1def…uvw',
```

Push again:

```bash
npm run push
```

## 7. Set the password pepper

In the Apps Script editor, run `OnInstall.setupScriptProperties`. This generates and stores a random `PASSWORD_PEPPER` in Script Properties. **Copy the printed pepper to a password manager immediately** — losing it invalidates every stored password hash and forces a rebuild.

## 8. Seed reference data + default admin

Run `OnInstall.seedAll`. This is idempotent (safe to re-run after upgrading) and seeds:
- 7 roles (ADMIN, DIRECTOR, FINANCE, PM, OM, SUPERVISOR, EMPLOYEE)
- The RBAC permission matrix (~120 rows)
- 7 default departments (EXEC, FINANCE, ENG, PM, OPS, HR, SALES)
- 15 default positions (Director → Junior Engineer)
- 9 budget categories (SALARY, TOOLS, CLOUD, etc.)
- 1 default admin user

The log will print:

```
DEFAULT ADMIN CREATED
Email:    bontih.haryanto@gmail.com
Password: <12-char temp password>
```

Save the temp password.

> **Upgrading from Phase 0/1a**: if your DB already has data, `seedAll()` will only insert the *new* seed rows (departments + positions in Phase 1b) — existing rows are skipped. You can also run `OnInstall.seedDepartments` and `OnInstall.seedPositions` individually.

> **Upgrading to Phase 1e-β1 (Expenses)**: your existing DB is missing
> the `Expenses` + `ExpenseAttachments` sheets and the permission matrix
> is missing the new expense permissions. Run these three functions from
> the Apps Script editor in order:
>
> 1. `migrateExpenseSheets` — creates the two sheets (idempotent; also
>    appends any missing columns to an old Expenses sheet without
>    disturbing existing rows)
> 2. `seedPermissions` — full-replace of the Permissions sheet;
>    picks up `expense.update`, `expense.delete`, `expense.approve`,
>    `expense.markPaid` for Finance / Director / Admin
> 3. `seedDemoExpenses` (optional) — inserts 6 sample expenses across
>    every workflow state, including one Paid expense that applies its
>    realization to the `MA-03 Travel` line on Sinar Jaya HQ Tower FY 2026

> **Upgrading to Phase 1e-β2 (Approval chain)**: your DB rows still use
> the β1 single-step statuses (`Submitted` / `Approved`). β2 introduces
> `PendingPM` / `PendingFinance` / `PendingDirector`, stores a
> multi-step `approvalChain` JSON on each Budget + Expense header, and
> adds an Approval Inbox at `#/approvals`. Run these functions in
> order:
>
> 1. `seedPermissions` — picks up the new `budget.approve.finance` +
>    `expense.approve.finance` explicit grants
> 2. `migrateApprovalChain` — for every in-flight `Submitted` row
>    (Budget or Expense) with no chain yet, builds a synthetic chain
>    matching the row's amount and normalizes expense status to the
>    matching `PendingXxx` state. Existing `Approved` / `Rejected` /
>    `Paid` rows are **grandfathered** — the migration does not touch
>    them. Idempotent; safe to re-run.
> 3. `seedDemoExpenses` (optional; only useful on a demo DB) — adds
>    three new mid-chain samples: a `PendingDirector` steel-delivery
>    expense (IDR 120M), a `PendingPM` consulting expense (IDR 18M),
>    and a `PendingFinance` device purchase (IDR 1.8M). Existing seeded
>    expenses are skipped by their unique key.

## 9. Deploy the Web App

In the Apps Script editor: **Deploy → New deployment** → *Type: Web app*:
- Description: `Phase 0 shell`
- Execute as: **User accessing the web app**
- Who has access: **Anyone within your organization** (or your account only for testing)

Click **Deploy**, authorize, and copy the Web App URL.

## 10. Verify

Open the Web App URL in a browser. You should see one of two states:

**If no session yet (fresh browser / cleared localStorage):**
- The **Sign in** page (from Phase 1a) with the ERP brand + email/password form.
- Sign in with the admin email you set as `Config.SUPPORT_EMAIL` and the temp password from step 8.
- On success you land on the empty dashboard; a toast confirms "Signed in as …".
- Click your avatar → **Change password** to set a permanent password (recommended).
- Click **Sign out** to test the logout flow.

**If you already have a session token in localStorage:**
- The ERP shell (sidebar, navbar, "Coming soon" placeholder).
- Open DevTools console: `[ERP] backend healthy { env: 'dev', version: '0.1.0', ... }` (skipped once auth.me succeeds).

Password recovery: from the sign-in page, click **Forgot?** → enter the admin email → check the inbox for a reset link → follow it to choose a new password.

If any of these fail, open the Apps Script editor's **Executions** view for the server-side error.

---

## Daily development loop

```bash
# Make changes locally
npm run format          # optional: format with Prettier
npm run push            # push to Apps Script
npm run open            # open the project in a browser
npm run logs            # tail Stackdriver logs
```

## Rolling back

Every deployment is versioned. If a push breaks production:

```bash
npx clasp versions      # list versions
```

In the Apps Script editor, **Deploy → Manage deployments → Edit → Version dropdown**, pick a known-good version, save. Takes <1 minute.

## What ships in Phase 0

- Config, Constants, Enums, RBAC matrix
- Router with a single `api(action, payload, sessionToken)` RPC endpoint
- Session store (Script Properties + Cache)
- Utilities: IdGenerator, Hasher, DateUtil, StringUtil, ValidatorUtil, CacheHelper, LockHelper, DriveHelper
- BaseRepository (abstract Sheet-backed CRUD)
- OnInstall (spreadsheet + Drive + seed)
- Base UI shell (sidebar, navbar, empty content root) served by `doGet`
- Health check route: `system.health`

## What ships in Phase 1a

- Repositories: `UserRepository`, `RoleRepository`, `PermissionRepository`, `AuditLogRepository`
- Services: `AuthService`, `PermissionService`, `AuditService`, `EmailService`
- Validators: `AuthValidator`
- Controllers: `AuthController` — 6 RPC routes:
  - `auth.login` (public) → `{ session, user, permissions }`
  - `auth.logout` (auth) → destroys session + audit
  - `auth.forgot` (public) → emails a 30-minute reset link
  - `auth.reset` (public) → validates token + resets password + invalidates all sessions
  - `auth.changePassword` (auth) → verifies old password + invalidates all sessions
  - `auth.me` (auth) → refreshes user + permissions from server
- UI pages: `Login`, `Forgot`, `ResetPassword`, `ChangePassword`
- Client-side session-aware SPA router in `assets/app.js.html`:
  - shell-mode toggle (auth vs. app), auth guards, deep-linking from email reset URL
  - `ERP.can(resource, action, scope)` helper for role-based UI affordances
- Audit logging for login / logout / login_failed / password_change / password_reset / permission_denied
- Password reset + password-changed notice emails

## What ships in Phase 1b

- Repositories: `EmployeeRepository`, `DepartmentRepository`, `PositionRepository`
- Services: `EmployeeService`, `DepartmentService`, `PositionService` (permission-checked, audited, lock-protected)
- Validators: `EmployeeValidator`, `DepartmentValidator`, `PositionValidator`
- Controllers: `EmployeeController` (7 routes) + `MasterDataController` (10 routes)
  - `employee.list / .get / .create / .update / .setAvailability / .delete / .restore`
  - `department.list / .get / .create / .update / .delete`
  - `position.list / .get / .create / .update / .delete`
- UI pages:
  - **Employees**: full CRUD table with search + dept/availability/employment filters, create/edit modal with all fields (skills + certificates as comma-separated tags), row-level Edit + Deactivate
  - **Settings** (admin-only): Departments and Positions tabs with inline create/edit/delete
- Referential integrity: Department + Position cannot be deleted if any Employee still references them
- Auto-generated `employeeNumber` in the format `EMP-<year>-####`
- Best-effort per-employee Drive folder (under `<root>/employees/<employeeNumber>`)
- Skills and certificates stored as JSON arrays in single cells; repository transparently parses on read and stringifies on write
- **Bug fix (BaseRepository)**: cell values that come back from Google Sheets as native `Date` objects (any date-like column) are normalized to ISO strings before leaving the repository. Without this, `google.script.run` silently returned `null` ("No response.") for any list response containing a `Date`.

## What ships in Phase 1c

- Repositories: `ClientRepository`, `ProjectRepository`, `MilestoneRepository` (per-project milestone cache index)
- Services: `ClientService`, `ProjectService`, `MilestoneService` (permission-checked, audited, lock-protected)
- Validators: `ClientValidator`, `ProjectValidator`, `MilestoneValidator`
- Controllers:
  - `ClientController` — 6 routes: `client.list / .get / .create / .update / .delete / .restore`
  - `ProjectController` — 13 routes:
    - Projects: `project.list / .get / .create / .update / .setStatus / .delete / .restore`
    - Milestones: `milestone.listByProject / .get / .create / .update / .complete / .delete`
- Auto-generated `clientCode` (`CLI-####`) and `projectNumber` (`PRJ-YYYY-####`) via `IdGenerator.nextSequential` under `LockHelper.withLock`
- Best-effort Drive folders per client and per project (project folder includes subfolders `contracts / receipts / photos / reports`)
- **Referential integrity**: a client cannot be deactivated while any project still references it
- **Progress auto-calc**: `project.progress` is recomputed after every milestone create / update / complete / delete — weighted average when any milestone has a non-zero weight, otherwise simple average of "Completed" milestones. Marking a milestone Completed automatically stamps `completedAt`.
- **List perf**: `client.list` and `project.list` fetch project/milestone counts in a single sheet read and dispatch by id, avoiding the N+1 pattern
- UI pages:
  - **Clients**: table with search + industry filter, create/edit modal, per-row deactivate. Project counts shown inline.
  - **Projects (list)**: table with search + client / status / priority / type filters, progress bar per row, deep link to detail
  - **Projects (form)**: 3-step wizard (Info → Timeline & budget → Milestones), inline milestone editor with weight, validation errors jump you back to the offending step
  - **Projects (detail)**: header cards (progress / timeline / contract value), status dropdown, tabbed body (Overview + Milestones; Team enabled in Phase 1d; Budget enabled in Phase 1e-α; Expenses in Phase 1e-β), inline "Complete milestone" action

## What ships in Phase 1d

**⭐ Core requirement — many-to-many multi-role assignments**

- Repositories: `AssignmentRepository` — separate caches for `byProject`, `byEmployee`, and `byId`; plus `findActiveInRange(from, to)` used by both the overlap-warning path and the workload report
- Services: `AssignmentService` — `list / get / create / createBulk / update / cancel / complete / workloadReport`
- Validators: `AssignmentValidator` — hard rules (FK ids, allocation 0–100, valid role/status enums, `endDate ≥ startDate`)
- Controllers: `AssignmentController` — 8 RPC routes under `assignment.*`
- **Soft warnings** (non-blocking, surfaced in `response.meta.warnings`):
  - `ALLOCATION_OVER_100` — employee already at N% during the window; adding this pushes them over 100%
  - `DUPLICATE_ROLE` — same employee already has an active assignment on this project + role in the same window
  - `OUTSIDE_PROJECT_WINDOW` — assignment dates fall outside the parent project's dates
  - `SINGLE_PROJECT_VIOLATION` — role is not in `Config.MULTI_PROJECT_ROLES` (default: `ProjectManager`, `OperationManager`) and the employee already has an active assignment on another project in the overlap window; matches "1 project at a time for line staff" — transfers stay explicit (complete/cancel the old assignment, then create the new one)
- **Historical assignments preserved**: `assignment.cancel` is a status transition to `Cancelled`, not a soft delete. The row stays visible under the "History" section on the employee timeline and the "Cancelled" filter on the by-project view. `assignment.complete` behaves the same way for the `Completed` status.
- **Bulk create**: staff a whole team on a project in one lock window — one shared role/allocation/date range applied to N selected employees; per-employee warnings are returned in a keyed map so the UI can show a per-row summary.
- **Audit log with field diff**: `AuditService.log` records both `oldValue` and `newValue` on update plus a computed `diff`, so anyone reading the AuditLogs sheet can reconstruct exactly which columns changed and when.
- **Referential integrity**: both `projectId` and `employeeId` are checked for existence before insert. Deletion of either side is *not* cascaded; assignments outlive their parents so the audit trail survives.
- UI pages:
  - **Assignments** — three-tab dashboard:
    - **By project**: pick a project, see its team grouped by role with active-allocation per group; row actions for edit/complete/cancel; "Add team" opens bulk mode
    - **By employee**: pick an employee, see all assignments split into Active + History with a total-allocation banner (turns red when over 100%)
    - **Workload**: date-range picker (default: current month); table sorted by total active allocation desc, with a red flag on anyone > 100%
  - **AssignmentForm modal** (mounted at AppShell level so it's reachable from any view): three modes — single create, single edit, bulk create with a searchable employee checklist
  - **Project Detail → Team tab** (replaces the Phase 1c placeholder): read-only grouped view + "Add team" (bulk modal) + "Manage" link that jumps to the Assignments page pre-focused on the project
  - **Employee Detail** (was deferred from Phase 1b): Profile + Assignments tabs, active-allocation stat card that flags over-allocation, and a "Manage" link into the Assignments page pre-focused on the employee
- **List perf**: repository caches by-project and by-employee separately, invalidated on every write; the workload report loops all active assignments in the window exactly once and pre-indexes employees by id.
- **Deferred to Phase 1f**: in-app notifications on assignment create/update/cancel — the audit-log entries are captured now so the notification bell can back-fill from history when it lands.

## What ships in Phase 1e-α

**⭐ Core requirement — Budget planning + approval (per project × fiscal year)**

Phase 1e is being shipped in two sequential PRs. This one — **1e-α** —
covers everything needed to plan, review, and approve a budget. Expense
entry, receipt uploads, the multi-step approval chain engine, and the
realtime remaining-budget drawdown all land in **1e-β**.

- Repositories:
  - `BudgetRepository` — caches by id / project / fiscalYear /
    (projectId, fiscalYear); enforces uniqueness of the (project × FY)
    pair on insert
  - `BudgetDetailRepository` — caches by parent budgetId and by id;
    supports `insertMany` for the first save and per-row diffing on
    subsequent saves
  - `BudgetCategoryRepository` — small master table cache pattern
    (mirrors Departments / Positions), plus an `isSystem` flag carried
    through from the OnInstall seed
- Services:
  - `BudgetService` — `list / get / upsert / submit / approve / reject /
    revise / remove`. `upsert` is the single "save the grid" entrypoint;
    it diffs `details` in place when status ∈ {Draft, Revised}, refuses
    if the budget is Submitted/Approved
  - `BudgetCategoryService` — admin CRUD gated by `budget.create.all` /
    `budget.update.all`; system categories can be renamed but their
    `code` is locked and delete is refused server-side
- Validators: `BudgetValidator` — hard rules for header (FK, fiscalYear
  2000–2100 integer, status ∈ `BUDGET_STATUS`) and each detail
  (categoryId + `plannedAmount ≥ 0` max 2 dp); duplicate categoryIds in
  a single grid are rejected before the service is even called
- Controllers: `BudgetController` — 8 `budget.*` routes + 5
  `budgetCategory.*` routes
- **Status transitions** are enforced centrally:
  `Draft → Submitted → Approved` (happy path);
  `Submitted → Rejected → Revised → Submitted` (revise cycle).
  Any illegal transition throws `INVALID_STATE_TRANSITION` — the UI
  keys off both `status` and `ERP.can('budget', …)` to gate action
  buttons, but the server never trusts the client
- **Soft warnings** (non-blocking, surfaced in `response.meta.warnings`):
  - `OVER_DIRECTOR_THRESHOLD` — total planned exceeds
    `Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD` (default: IDR 50,000,000).
    Director sign-off is expected out-of-band until the multi-step
    approval engine lands in 1e-β
  - `CATEGORY_HEAVY` — one category takes more than 80% of the total,
    a common sign of miscategorized amounts
  - `EMPTY_CATEGORY` — a line item with `plannedAmount = 0` is still in
    the grid; user should either fill or remove
- **Audit log**: `AUDIT_ACTION.APPROVE` / `REJECT` are used for approval
  decisions (distinct from generic `UPDATE`). The notification bell in
  Phase 1f can back-fill decision history from these entries
- **Currency formatting**: server-side `FormatUtil.currency(amount,
  code)` uses `Intl.NumberFormat` with the locale derived from the
  currency code (fallback: grouped digits). Used inside warning
  messages so users see e.g. "Rp 4.500.000.000" in their locale
- UI pages:
  - **Budgets** — list with filters (project + fiscal year + status),
    status badges, clear-filters shortcut, deep link to detail
  - **Budget form** — modal grid: project + fiscal year picker (locked
    on edit), Add-one-category picker, Add-every-category shortcut,
    running total, per-row remove; zero-amount rows are dropped on
    save; warnings surface inline instead of blocking the submit
  - **Budget detail** — three-card summary (Planned / Realized /
    Remaining) with a progress bar, line-item table (planned, realized
    placeholder, remaining), action buttons gated by status +
    permission (Edit / Submit for Draft/Revised; Approve / Reject for
    Submitted; Revise for Rejected; Delete for Draft only)
  - **Reject modal** — captures a required reason that is appended to
    the notes field with a `[Rejected on <iso>]` header for audit
  - **Settings → Budget Categories** — CRUD tab alongside Departments
    / Positions, plus a description field and a "System" badge that
    disables delete on seeded categories
  - **Project Detail → Budget tab** — lit up; shows per-fiscal-year
    budgets for that project with deep link into the full detail
- **Demo seed additions**: 4 budgets covering every state (Approved
  over threshold, Submitted, Draft, Approved on a Completed project),
  each referencing the 9 system categories seeded during OnInstall
- **Deferred to Phase 1e-β**: expense entry, receipt uploads, approval
  chain engine, realtime budget realization on Paid, email
  notifications through the approval chain, retrofit of multi-step
  Director approval to the Budget module

## What ships in Phase 1e-β1

**⭐ Core requirement — Expense entry, Drive receipts, single-step
approval, and automatic budget realization on Paid.**

Phase 1e-β is being shipped in two sub-PRs. This one — **1e-β1** —
covers the whole expense lifecycle end-to-end, plus the auto-drawdown
against the referenced MA line. The threshold-based approval chain
engine (PM → Finance → Director) + the retrofit of multi-step approval
onto the Budget module land in **1e-β2**.

- Repositories:
  - `ExpenseRepository` — cached by id / expenseNumber / project /
    budgetDetailId / requester. Denormalizes `budgetId`, `categoryId`,
    `maCode` on insert so list views never join
  - `ExpenseAttachmentRepository` — one row per receipt; sorted by
    uploadedAt on read
- Services:
  - `ExpenseService` — 11 methods: `list / get / upsert / submit /
    approve / reject / revise / pay / remove / attachReceipt /
    removeAttachment`. `pay` runs `_applyRealization` which increments
    the referenced MA's `realizedAmount` and rolls up the parent
    Budget's `totalRealized`; on realization failure it rolls the
    expense back from Paid → Approved
- Validator: `ExpenseValidator` — FK + amount > 0 (max 2 dp) + sane
  `expenseDate` (rejects >90 days in the future) + attachment shape
  (mimetype / filename / size ≤ 50MB); a separate `validateUploadPayload`
  gate runs before any Drive write so bad requests never create Drive
  files
- Controller: `ExpenseController` — 11 `expense.*` routes
- **Status transitions** enforced centrally:
  `Draft → Submitted → Approved → Paid` (happy path);
  `Submitted → Rejected → Draft (revise) → Submitted → …` (revise cycle);
  Paid is terminal in β1 (no un-pay). Illegal transitions throw
  `INVALID_STATE_TRANSITION`
- **Soft warnings** (non-blocking, surfaced in `response.meta.warnings`):
  - `MA_OVER_BUDGET` — this expense would push the MA line's realized
    total over the planned amount
  - `MA_ON_UNAPPROVED_BUDGET` — MA sits on a Draft / Submitted / Rejected
    budget (approver decides whether to proceed)
  - `BUDGET_TOTAL_OVER` — the whole Budget's realized + this expense
    exceeds `totalPlanned`
  - `NO_RECEIPT` — surfaces on submit if the expense has no attachments
- **Automatic realization on Paid**:
  `BudgetDetail.realizedAmount` += `expense.amount`;
  `BudgetDetail.remainingAmount` = `plannedAmount - realizedAmount`;
  `Budget.totalRealized` is rolled up accordingly. Cache invalidation is
  handled by the repository layer. Un-pay is deferred to a later phase
- **Drive receipts**: per-expense subfolder inside the project's
  `receipts/` folder, path `<root>/projects/<PRJ-####>/receipts/<EXP-YYYY-####>/`.
  Files upload via base64 encoded in the browser (`FileReader.readAsDataURL`);
  the server decodes with `Utilities.base64Decode` and creates the file
  with public "anyone with the link can view" sharing. Trashing a receipt
  from the UI moves the underlying Drive file to trash
- **New permissions on the matrix** (re-seed with `seedPermissions`):
  `expense.update`, `expense.delete`, `expense.approve` (single-step
  gate for β1), `expense.approve.finance`, `expense.approve.director`,
  `expense.markPaid`. FINANCE + DIRECTOR + ADMIN can approve; only
  FINANCE + ADMIN can mark Paid
- UI pages:
  - **Expenses** — list with filters (project + status + date range +
    "only mine"), status buckets ordered pending → done, per-row Open
    button; footer shows the result count
  - **Expense form (modal)** — project selector cascades into a grouped
    MA dropdown (Approved budgets first, then Draft/Submitted; grouped
    by fiscal year × budget status); amount + expense date + description
    + vendor + payment method + notes; multi-file receipt uploader with
    file-size / mimetype pill and queued-then-flushed upload after Save
    Draft; existing receipts are trashable inline
  - **Expense detail** — three-stat card (Amount / MA / Status),
    full audit fields (Requester / Approver / Payer with timestamps
    and reasons), receipts gallery with image previews + Drive open
    links, status-and-permission-gated action row (Edit / Submit /
    Delete for Draft; Approve / Reject for Submitted; Mark as Paid
    for Approved; Reopen for Rejected)
  - **Reject modal + Mark-as-Paid modal** — the reject captures a
    required reason appended to notes with `[Rejected on <iso>]`
    prefix; the pay modal captures an optional payment reference
    (transfer number, invoice #, …) for finance reconciliation
  - **Budget detail line-item table** — each MA row now shows a
    `+ Expense` button that opens the expense form pre-populated for
    that (project, MA) pair; realized amounts appear in red when they
    exceed the planned amount
- **Demo seed additions** (`SeedDemoData.seedExpenses`, wired into
  `seedDemoData`): 6 expenses across the four seeded budgets covering
  every workflow state — Paid (with realization applied), Approved,
  Submitted, Draft, and a Rejected one with a captured reason. Row 1
  is the Paid TRAVEL reimbursement on Sinar Jaya HQ Tower so the
  Budget detail's `MA-03 Travel` row lights up with a non-zero
  `realizedAmount` right after seed
- **Migration helper**: `migrateExpenseSheets()` — idempotent one-shot
  that creates the `Expenses` and `ExpenseAttachments` sheets on
  existing databases and appends any missing columns to the header row
  without shifting existing data. `seedDemoExpenses` calls it up-front
  so mixed environments just work
- **Deferred to Phase 1e-β2**: threshold-based approval chain (PM →
  Finance → Director), Approval Inbox view, retrofit of multi-step
  approval to the Budget module (grandfathering existing Approved
  budgets), email notifications through the approval chain

## What ships in Phase 1e-β2

**⭐ Core requirement — Threshold-based multi-step approval routing +
per-user Approval Inbox + Budget retrofit.**

- **`ApprovalService`** (`src/04-services/ApprovalService.gs`) — the
  shared engine. Builds a chain based on amount (or budget total),
  advances it on approve, terminates on reject, and auto-skips PM
  steps where the requester is the project's PM. Chain persisted as
  JSON in `approvalChain`. Reused by both Budget + Expense
- **Thresholds** (`Config.APPROVAL`, conservative profile):
  `EXPENSE_PM_THRESHOLD = IDR 5,000,000`,
  `EXPENSE_DIRECTOR_THRESHOLD = IDR 50,000,000`,
  `BUDGET_DIRECTOR_THRESHOLD = IDR 50,000,000`. Tune per environment
- **Expense status model** now walks
  `Draft → PendingPM → PendingFinance → PendingDirector → Approved →
  Paid`. Any active step can reject → `Rejected`. Revise clears the
  chain so the next submit re-evaluates thresholds against the
  (possibly edited) amount. `Submitted` remains a valid legacy state
  and is treated as PendingFinance implicitly for backward compat
- **Budget status model** stays `Draft/Revised → Submitted → Approved`;
  when Submitted, the chain carries which step (Finance or Director)
  is currently active
- **Self-approval auto-skip** — a PM submitting their own expense on
  their own project has the PM step auto-approved with an audit
  note. Finance and Director never self-skip (segregation of duties)
- **Grandfathering** — `migrateApprovalChain()` only fills in chains
  for in-flight `Submitted` rows. Existing Approved / Rejected / Paid
  rows are left exactly as they were
- **New permissions** (re-seed with `seedPermissions`):
  `budget.approve.finance` explicit for Finance + Director,
  `budget.approve` explicit on Finance
- **`approval.inbox` RPC** — merged Expense + Budget rows where the
  current user can act on the currently-active chain step. Powers
  the sidebar Approvals link + badge + `#/approvals` page
- UI pages:
  - **Approvals inbox** (`#/approvals`) — sidebar badge shows the
    live count. Table lists type (Expense / Budget), number, project,
    description, amount, "waiting for" role, per-step progress
    indicator, inline Approve / Reject actions. Kind filter for
    `all` / `expense` / `budget`
  - **Expense detail → Approval chain card** — every step listed
    with its status (pending / approved / rejected / skipped),
    actor name, timestamp, and note. Active step highlighted.
    Header shows the routing rule that applied (e.g.
    "PM → Finance → Director (≥ IDR 50M)")
  - **Budget detail → Approval chain card** — same shape as the
    Expense one, using the Budget-side routing rule
- **Demo seed additions**: three new mid-chain expenses land after
  `seedDemoExpenses` — one waiting on Director (IDR 120M steel),
  one waiting on PM (IDR 18M consulting), one waiting on Finance
  (IDR 1.8M devices). The Approvals inbox is populated end-to-end
  on a fresh install
- **Migration helper**: `migrateApprovalChain()` — idempotent,
  LockService-guarded single batch read/write. Builds a synthetic
  chain matching each in-flight row's current amount, and for
  expenses normalizes status from `Submitted` to the correct
  `PendingXxx`. Skips rows that already have a chain
- **Deferred to Phase 1f**: email notifications on approval events
  (needs `EmailService` retry queue + templates — will ship with
  the Notification Center)

## What ships in Phase 1f-α

**⭐ Core requirement — Role-aware dashboards for Director, Finance,
PM, and Employee.**

Phase 1f is split into two sub-PRs. This one (**1f-α**) ships the
dashboards for all four roles. The Notification Center + Bell icon +
Email delivery + reminder triggers land in **1f-β**.

- **`DashboardService`** (`src/04-services/DashboardService.gs`) —
  a single `load(payload, ctx)` that picks widgets based on
  `ctx.roleCode` and returns a uniform envelope: `{ role, cards[],
  charts, tables, meta }`. Reads only — no writes.
  - Batches every repository read once at the top so the four
    widgets don't re-fetch the same lists
  - Uses `ApprovalService.parse` to determine *which* chain step
    is currently active for the Finance / PM inboxes (so the
    dashboard mirrors the Approval Inbox exactly)
- **`DashboardController`** — exposes `dashboard.load`. Any user with
  a `dashboard.read` grant can call it
- **Role → widgets** (already-seeded permissions gate the call, the
  service picks what to compute):
  - **Director / Admin** — Active projects · Active contract value
    · Pending approvals · Budget utilisation. Charts: paid-expenses
    by month, projects by status. Table: overdue milestones (deep
    link into project detail)
  - **Finance** — My approval inbox · Approved-not-yet-paid ·
    Paid YTD · Utilisation YTD. Charts: cashflow by month,
    expense by category. Table: approved awaiting-payment (deep
    link to expense detail)
  - **PM / OM** — My active projects · Team headcount ·
    Awaiting-my-approval (PM step only) · Overdue milestones on
    my projects. Chart: team allocation by project. Table: my
    active projects with per-row progress bar
  - **Supervisor / Employee** — Active assignments · Expenses
    in-flight · Milestones next 30 days · Reimbursed to date.
    Tables: my assignments, my in-flight expenses, upcoming
    milestones on my projects
- **Client**: `src/ui/modules/dashboard/*` — a single template with
  named slots (`erp-dash-cards`, `erp-dash-charts`, `erp-dash-tables`)
  populated by the role-agnostic renderer. Chart.js instances are
  destroyed on refresh / route exit to prevent canvas leaks. Cards
  can carry a `linkTo` hash so tiles are clickable (e.g. Pending
  approvals → `#/approvals`)
- **KPI card CSS** — subtle hover elevation for clickable cards
  (`.dashboard-kpi-clickable`)
- **Deferred to Phase 1f-β**: `NotificationService`, `EmailService`
  retry queue + templates, Bell icon + unread count in the navbar,
  daily reminder triggers, notification preferences page

## Upgrading to Phase 1f-β1 (In-app notifications + Bell)

Phase 1f-β1 introduces the Notification Center's in-app half: the
Bell icon in the navbar with a live unread count, a dropdown list of
recent activity, and automatic emit from every approval action. Email
delivery, reminder triggers, and preferences land in **1f-β2**.

**Run these once after pulling this phase:**

1. `migrateNotifications()` — idempotent. Creates the `Notifications`
   sheet if it doesn't exist and adds the new columns (`type`,
   `relatedType`, `relatedId`, `emailStatus`, `emailAttempts`,
   `emailSentAt`, `emailError`) to existing installs. Older rows keep
   their values; missing values render as "unknown" in the Bell
   (never crashes).
2. *(Optional)* `seedDemoNotifications()` — inserts 5 sample rows for
   the default admin (unread + read mix, spanning
   `ExpenseStepPending`, `BudgetStepPending`, `ExpenseApproved`,
   `ExpensePaid`, `ExpenseRejected`) so the Bell has content on first
   load. Skips if any notifications already exist for the target
   user. Now also part of `seedDemoData()`.

**Verify:**

- Refresh `/dev`, log in, click the Bell in the top-right corner —
  the dropdown loads sample notifications and the red badge shows
  the unread count.
- Submit an expense — the requester and the current approver both
  receive rows. Approve it as the approver — the requester receives
  an "Approved" (if terminal) or the next approver receives a "Step
  advanced" row.
- Reject an expense — the requester receives a "Rejected" row with
  the reason.
- Mark one as paid — the requester receives a "Paid" row.
- Click any row → routes to the deep-link and marks it read
  (optimistically decrements the badge).
- "Mark all read" button on the dropdown header clears everything
  for the caller.

**What ships in Phase 1f-β1:**

- **Sheet schema**: `Notifications` grows from 9 → 15 columns. Email
  columns (`emailStatus` / `emailAttempts` / `emailSentAt` /
  `emailError`) are present but unused this PR — β2 wires them.
- **`NotificationRepository`** — `findByUser` cached per user; the
  Bell polls `unreadCount` every 60s and hits cache 99% of the time.
  `insertMany` is a single sheet append for fan-outs.
- **`NotificationService`** — the fan-out layer. Emit helpers are
  named by domain event (`emitExpenseApproved`, `emitBudgetSubmitted`,
  …) — the caller doesn't need to know which role is on the hook.
  Recipient resolution supports role-wide targets (Finance,
  Director) and project-scoped targets (PM via ProjectAssignments).
  **Emits never throw** — swallowed with `console.warn` so a broken
  notification can never take down the parent business action.
- **`NotificationController`** — 4 routes: `notification.list` /
  `notification.unreadCount` / `notification.markRead` /
  `notification.markAllRead`. Ownership is enforced — a user cannot
  read or mutate anyone else's rows.
- **Emitted events (this PR)**:
  - `ExpenseSubmitted` → next approver (or requester if the chain
    auto-approves on submit)
  - `ExpenseStepPending` → next approver on every step advance
  - `ExpenseApproved` → requester on terminal approve
  - `ExpenseRejected` → requester with the reason
  - `ExpensePaid` → requester after Finance marks paid
  - `BudgetSubmitted` / `BudgetStepPending` / `BudgetApproved` /
    `BudgetRejected` — same shape for budgets
- **Bell UI** — Bootstrap dropdown anchored on the existing bell
  button. Lazy-loads content on open (one RPC per open), badge polls
  every 60s while dropdown is closed. Row click routes to the
  deep-link + marks read optimistically (rollback on failure).
  "You're all caught up" empty state; graceful error fallback.
- **Deferred to Phase 1f-β2**: `EmailService` retry queue + Gmail
  delivery, reminder triggers (assignment-expire, milestone
  reminders), notification preferences page

## Demo login accounts (all roles)

The base `seedDefaultAdmin()` only creates the admin account. To
see the **role-aware** views (Employee dashboard vs PM dashboard vs
Finance dashboard, etc.) run:

```
seedDemoUsers()      // or just re-run seedDemoData() — it now includes it
```

This creates one login per role, all with password **`Demo1234!`**:

| Role        | Email                          | Persona                       |
|-------------|--------------------------------|-------------------------------|
| DIRECTOR    | `andi.wijaya@acme.example`     | Company director              |
| FINANCE     | `eka.pratiwi@acme.example`     | Finance manager               |
| PM          | `budi.santoso@acme.example`    | Multi-project PM              |
| PM          | `citra.dewi@acme.example`      | Healthcare-IT PM              |
| OM          | `deni.kurniawan@acme.example`  | Operations manager            |
| SUPERVISOR  | `fajar.nugroho@acme.example`   | Site supervisor               |
| EMPLOYEE    | `gita.rahayu@acme.example`     | Senior engineer               |
| EMPLOYEE    | `hendra.lesmana@acme.example`  | Engineer                      |

Idempotent — accounts already present are skipped. Change the
password after your first login. Each account is linked to its
seeded Employee record so the "my assignments / my in-flight
expenses / milestones next 30 days" widgets have real data.

## Upgrading to Phase 1f-β2 (Email + Preferences + Reminders)

Phase 1f-β2 completes the Notification Center: emails delivered via
Gmail on notification create, a preferences page for per-category
control, and a daily reminder worker for milestones and assignments.

**Run these once after pulling this phase:**

1. `migrateNotifications()` — idempotent; now also ensures the
   `UserPreferences` sheet exists. Safe to re-run.
2. `installNotificationTriggers()` — registers two time-driven
   triggers:
   - **Daily @ 07:00** → `runDailyReminders` (milestones +
     assignments)
   - **Hourly** → `processEmailQueue` (deliver pending
     notification emails)
   Idempotent — checks for existing triggers by handler name.
   **Run as the Gmail account you want appearing in the "From"
   field of outbound emails.**
3. *(Optional)* Run `processEmailQueue()` and `runDailyReminders()`
   manually from the Apps Script editor once to confirm they work
   before letting the scheduled triggers do it.

**Verify:**

- Sign in as any user, click the account dropdown → "Notification
  preferences" → the page loads with 5 categories (Approvals,
  Budgets, Milestones, Assignments, System) with two switches each.
  Default state matches the documentation (approvals/budgets/system
  email ON; milestones/assignments email OFF).
- Toggle a switch → "Save changes" becomes enabled → save →
  toast confirms.
- Submit an expense as one user, then run `processEmailQueue()`
  manually — the approver should receive an email in their Gmail
  inbox with the accent-coloured banner and a "Review and approve"
  CTA.
- Set a milestone's `dueDate` to today, then run
  `runDailyReminders()` — every active PM on the project receives
  an in-app notification (and an email if they opted in).
- Re-run `runDailyReminders()` the same day — no duplicate
  notifications (per-day idempotency).

**What ships in Phase 1f-β2:**

- **`EmailService`** extended with:
  - Per-type HTML templates (accent colour + CTA text vary by
    `notification.type` so users can eyeball at a glance whether
    something needs action vs is informational)
  - `sendNotification(notif, user)` for direct sends
  - `processEmailQueue()` — the hourly worker. Reads
    `emailStatus='pending'` rows, delivers via MailApp, stamps
    `sent`/`failed` + `emailSentAt` + `emailError`. Runs under
    LockService so double-fires can't double-send. Retries up to
    `Config.EMAIL.MAX_ATTEMPTS` (default 5) per row before marking
    it `failed`. Batches to `Config.EMAIL.MAX_PER_RUN` (default
    40) per run to stay well below the Gmail quota (100/day
    consumer, 1500/day Workspace)
  - Absolute deep-links: every email button + preference-link
    resolves via `ScriptApp.getService().getUrl() + '#/…'` so
    clicks land you back inside the deployed web-app.
- **`UserPreferences` sheet** — one row per (userId, category).
  Missing rows fall back to hard-coded defaults so users get
  reasonable behaviour on day one without touching anything.
  Cached per-user for fast repeat lookups during fan-out.
- **`UserPreferencesService`** — `list` / `update` / `reset` and
  an internal `effectiveFor(userId, category)` used by
  NotificationService at emit time. Missing rows return the
  default (opt-in for actionable events, opt-out for reminders).
- **`NotificationService._emitToMany`** now consults preferences
  per recipient. Users who opted out of BOTH channels are dropped
  entirely (no row written). Users who only want email get the
  row auto-marked read so it doesn't clutter the Bell.
- **`ReminderService.runDailyReminders()`** — sweeps the
  Milestones sheet (offsets: H-3, H-1, day-of, +1d overdue) and
  the Assignments sheet (offsets: 7d before endDate, day-of
  endDate). Recipients: every active PM/OM on the project;
  assignments additionally notify the assignee if they have a
  login. Idempotent per-day — checks existing notifications for
  the same `(userId, type, relatedId, day)` before emitting.
- **Preferences page** (`#/preferences`) — clean two-column table
  with in-app + email switches. Dirty-tracking so "Save" only
  enables on actual change. "Restore defaults" clears every custom
  row. Linked from the account dropdown.
- **`installNotificationTriggers()`** — one-shot installer for
  both time-driven triggers. Idempotent — skips existing triggers
  by handler name. Sibling `uninstallNotificationTriggers()`
  removes them.
- **Config knobs**:
  - `Config.EMAIL.MAX_ATTEMPTS` (5) — retry cap per notification
  - `Config.EMAIL.MAX_PER_RUN` (40) — batch size per worker tick
  - `Config.EMAIL.QUEUE_MIN_AGE_MINUTES` (0) — defensive age
    filter, primarily for future async use-cases
  - `Config.REMINDERS.MILESTONE_OFFSETS_DAYS` ([3, 1, 0, -1])
  - `Config.REMINDERS.ASSIGNMENT_OFFSETS_DAYS` ([7, 0])
- **New enums**: `NOTIFICATION_TYPE` gains `MilestoneUpcoming`,
  `MilestoneOverdue`, `AssignmentEndingSoon`, `AssignmentEndingToday`.

Phase 1f is now complete. Next up: **Phase 1g — Polishing & UAT**.

---

## Upgrading to Phase 1f-β2+ (Request-scoped read cache)

A performance follow-up that answers the recurring question of "can we
index primary/foreign keys?". Google Sheets has no native indexes, so
we simulate the closest useful thing: a request-scoped in-memory
snapshot so each sheet is fetched from Google Sheets **at most once
per RPC call**, regardless of how many services fan out through it.

**No migration required.** Pull the branch, run `clasp push`, redeploy
the web app. Everything is transparent — no schema change, no trigger
change, no client change. Reads are strictly faster; writes still
invalidate correctly.

**Verify (Apps Script Executions log):**

- Open any dashboard / list page → open Apps Script → Executions →
  click the most recent `api` row.
- The `api.ok` log line now includes `cacheHits`, `cacheMisses`, and
  `cacheInvalidations`. Typical dashboard load shows something like
  `hits=12, misses=6, invalidations=0` — 6 sheets fetched once,
  every subsequent lookup served from memory.
- If you see `misses` climbing per repeat lookup, something bypassed
  `BaseRepository` (unlikely — no repo currently does this).

**What ships:**

- **`RequestCache`** (`src/02-utilities/RequestCache.gs`) — per-RPC
  in-memory store keyed by sheet name. Holds the raw 2D `values` +
  `headers` snapshot returned by `Range.getValues()`. Tracks stats
  (hits / misses / invalidations, per-sheet) for observability.
- **`BaseRepository`** now routes every read through
  `_readAllRaw()` which checks `RequestCache` first. `findAll`,
  `findById`, `findBy`, `findOneBy`, `count`, and the internal
  read half of `update` / `hardDelete` all benefit. Every write
  path (`insert`, `insertMany`, `update`, `softDelete`,
  `hardDelete`, `invalidateHeaders`) invalidates the cache entry
  so subsequent reads see fresh data.
- **`AuditLogRepository`** wired in the same way. Audit logs are
  the fastest-growing table, so cache hits pay off proportionally.
- **`Router.api`** calls `RequestCache.begin()` at RPC entry.
  Trigger wrappers `runDailyReminders` and `processEmailQueue`
  do the same so scheduled jobs also benefit.
- **Log telemetry**: `Log.debug('api.ok', {..., cacheHits, cacheMisses,
  cacheInvalidations })` — no new dashboard needed, just tail the
  Executions log to see real hit rates.

**Impact (measured on typical Dashboard.load for admin):**

- Before: ~18 full-sheet reads across 6 repositories per call.
- After: 6 reads (one per sheet), ~66% fewer Sheets round trips.

**Layering with existing caches:**

- `RequestCache` (this layer) — per-RPC, in-memory, sheet-level.
- `CacheHelper` (existing) — cross-request, `CacheService`-backed,
  key-level. Still used for small derived shapes (unread counts,
  permission matrices, etc.).
- Both cooperate — `CacheHelper` avoids repeated sheet reads across
  requests; `RequestCache` avoids repeated sheet reads within one.

**Future (deferred until measured need):**

Tier 2 — declarative secondary indexes on hot repos
(`byProjectId`, `byRequesterId`, …) built lazily on top of the
cached values, turning `findBy(...)` from O(n) to O(1) within a
request. Add when timing logs show lookup loops dominate.

---

## Upgrading to Phase 1g-α (UX polish + backup + perf seeder)

Phase 1g-α closes out the code half of the MVP. No new schema, no
new sheets — just a UX polish sweep, a scheduled backup, and a
performance harness so we can measure real-world latency before
UAT.

**Run these once after pulling this phase:**

1. `installBackupTrigger()` — registers a daily 02:00 trigger for
   `runDailyBackup()`. **Run as the account that owns the primary
   spreadsheet and the Drive root** so the trigger has write access
   to both. Idempotent (safe to re-run).
2. *(Optional)* Run `runDailyBackup()` once manually from the Apps
   Script editor to confirm the first copy lands in
   `<Drive root>/backups/`.

**Verify (UX polish):**

- Sign in as any user; visit every list view (Employees, Clients,
  Projects, Assignments, Budgets, Expenses, Approvals, Preferences,
  Settings, and the Dashboard tables). While each list is fetching,
  the table row shows a Bootstrap spinner + "Loading…" — never a
  blank white cell.
- Empty state on any filter-heavy view: apply a filter that matches
  nothing → row shows a `filter_alt_off` icon and "clear filters"
  hint. Clear filters → the icon reverts to the module-specific
  icon (`people`, `business`, `folder_open`, `savings`, `receipt_long`,
  `inbox`, `tune`, …).
- Kill the network briefly (dev tools → "Offline") and refresh a list
  view → the row shows a red `error_outline` icon and the server
  message inline.

**Verify (backup):**

- Wait 24 hours for the first automatic run, or invoke
  `runDailyBackup()` manually.
- Check Drive → `<ERP root>` → `backups/` → a copy named
  `ERP DB backup YYYY-MM-DD HHmm` appears. Open it — it's a full
  live copy of the primary sheet.
- Run `runDailyBackup()` a few times → the folder never grows past
  RETENTION_DAYS. `listBackups()` returns the current inventory.

**Verify (perf harness):**

- Optional and dev-only. Order matters:
  1. `seedDemoData()` first — must exist so PerfBenchmark can
     reference real clients / categories / users.
  2. `seedPerfDummy()` — creates ~1000 notifications, ~50 perf
     projects, ~1000 assignments across those projects, ~1000
     dummy expenses. All rows are marked with the `PERF-BENCH`
     token in their `notes`/`body`/`remarks` field.
  3. `measurePerf()` — prints per-op timings for the hot repos
     plus a "2nd call, cache hit" comparison so you can see the
     `RequestCache` payoff in numbers. Look for `cacheHits > 0`
     in the Executions log.
  4. `cleanupPerfData()` — drops every `PERF-BENCH`-marked row.
     Safe to run any time; won't touch demo/production data.

**What ships in Phase 1g-α:**

- **`ERP.ui`** helper module in `assets/app.js.html` — six shared
  functions for loading/empty/error states, in both row-level and
  block-level flavours. Every list view now uses these so the look
  is identical across modules.
- **Toast polish** — `ERP.toast(msg, type)` clamps `type` to a known
  set (`success`, `danger`, `warning`, `info`, `secondary`) and
  falls back to `info` for anything else. No more `text-bg-undefined`.
- **`BackupService`** (`src/07-triggers/BackupService.gs`) — full
  spreadsheet copy to a Drive `backups` folder, ISO-timestamped
  name, automatic 14-day rotation via Drive trash (which itself has
  a 30-day grace window, so accidental deletion is recoverable for
  ~44 days total).
- **`installBackupTrigger()` / `uninstallBackupTrigger()`** —
  idempotent time-driven trigger management, matching the pattern
  used for notifications.
- **`PerfBenchmark`** (`src/07-triggers/PerfBenchmark.gs`) — bulk
  seeder + read benchmark + safe cleanup. Uses `insertMany` for the
  batch-friendly repos (Notifications, Assignments) and falls back
  to per-row `insert()` for those with per-row uniqueness checks.
- **`Config.BACKUP`** — new config block (`FOLDER_NAME`,
  `RETENTION_DAYS`, `NAME_PREFIX`).

**Not in this PR (deferred to Phase 1g-β):**

- End-to-end manual test checklist
- Security self-audit against `docs/05-security-model.md`
- Per-role user manual (Google Doc)
- Responsive test checklist (mobile, tablet)
- Actual UAT with 2-3 real users
