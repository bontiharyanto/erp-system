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
  - **Projects (detail)**: header cards (progress / timeline / contract value), status dropdown, tabbed body (Overview + Milestones; Team / Budget / Expenses stubs enabled in later phases), inline "Complete milestone" action
