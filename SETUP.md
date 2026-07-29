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
npx clasp create --type webapp --title "ACME Corp ERP" --rootDir ./src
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
Email:    admin@example.com
Password: <12-char temp password>
```

Save the temp password.

> **Upgrading from Phase 0/1a**: if your DB already has data, `seedAll()` will only insert the *new* seed rows (departments + positions in Phase 1b) — existing rows are skipped. You can also run `OnInstall.seedDepartments` and `OnInstall.seedPositions` individually.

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
