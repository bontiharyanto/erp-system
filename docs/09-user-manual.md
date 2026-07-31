# Doc 09 — LA ITPS ERP User Manual

Welcome. This manual is organized **by role** so you can jump straight to the
sections that matter to you. If you use multiple roles (e.g. a PM who also
approves budgets as Finance), read both sections — the app enforces role
scope automatically.

> **Support:** [bontih.haryanto@gmail.com](mailto:bontih.haryanto@gmail.com)
> **First login help:** see `SETUP.md` § "Demo login accounts" for temp
> credentials, or ask an Admin to seed you an account.

---

## Contents

1. [Common concepts (all roles)](#1-common-concepts-all-roles)
2. [Admin manual](#2-admin-manual)
3. [Director manual](#3-director-manual)
4. [Project Manager (PM) manual](#4-project-manager-pm-manual)
5. [Finance manual](#5-finance-manual)
6. [Employee manual](#6-employee-manual)
7. [Troubleshooting & FAQ](#7-troubleshooting--faq)

---

## 1. Common concepts (all roles)

### 1.1 Logging in

1. Open the app URL your admin sent you.
2. Enter your **email** and **password**.
3. First-time users: you'll be prompted to change the temp password.

If you get "Account locked" after several failed tries, ask an Admin to
unlock. Waiting 15 minutes does **not** auto-unlock (this is deliberate).

### 1.2 Navigating

- **Left sidebar** — main modules (Dashboard, Projects, Employees, …). What
  you see depends on your role.
- **Top-right bell** — in-app notifications. Click to read; the badge
  clears as you view.
- **Top-right user menu** — Preferences (notification settings), Change
  password, Logout.

### 1.3 Approvals inbox

Any item that needs your action shows up under **Approvals** in the sidebar.
The badge tells you how many items are waiting. Empty means you're clear.

### 1.4 Warnings vs. errors

The system distinguishes:

- **Red toast (error)** — hard rule violation. Fix and retry.
- **Yellow toast (warning)** — soft flag. Data was saved; the warning is
  informational (e.g. "Employee now 120% allocated"). You can proceed but
  should be aware.

### 1.5 Data conventions

- **MA (Mata Anggaran)** — every budget line item has a stable code like
  `BC-2026-001`, unique inside its budget. You'll pick the MA when logging
  expenses.
- **Currency** — IDR everywhere. Numbers show like `Rp 1.250.000` or
  `Rp 1,25 M` for large values.
- **Dates** — displayed as your local time zone (defaults to Asia/Jakarta).

---

## 2. Admin manual

You are responsible for provisioning users, master data, and keeping the
system healthy.

### 2.1 Provisioning a new user

1. Sidebar → **Employees** → **New**
2. Fill first/last name, email, phone, department, position, join date.
3. Save. The system generates an `EMP-…` number.
4. Sidebar → **Settings → Users** (Admin-only tab). Create the login row,
   link it to the employee, assign a **role**, and set a **temporary
   password** — the user changes it on first login.

### 2.2 Users (Settings → Users)

Sidebar → **Settings → Users** (Admin-only tab). All day-to-day login
account management happens here — no more editing the `Users` sheet by
hand.

**What you can do from the row:**

| Action | Icon | What it does |
|---|:---:|---|
| Change role | `▾ dropdown` | Swap role code. Auto-invalidates the target's live sessions so the new permission surface takes effect on their next request. |
| Send password reset | 🔒↻ | Emails them a fresh 30-min reset link. If the mail queue fails, the token is still generated — check Audit log for `PASSWORD_RESET`. |
| Unlock | 🔓 | Resets `failedLoginCount` to 0 and flips `Locked → Active`. Shown only for locked accounts or accounts with a non-zero counter. |
| Deactivate | 🚫 | Flips to `Inactive`. Signs the target out immediately and blocks all future logins until you reactivate. |
| Reactivate | 👤 | The reverse. Also clears any stale lockout counter. |

**Safe-guards** (backend-enforced, not just UI):
- You cannot **demote your own ADMIN role** — you'd lock the system out
  of its own admin surface until another admin (or the sheet itself)
  intervenes.
- You cannot **deactivate your own account** for the same reason.
- **Role change and deactivate** both auto-purge the target's server
  sessions via `SessionStore.destroyForUser` — you don't need to ask
  them to sign out; they simply can't make another request.

**Creating a new user:**

Click **New user** (top-right). Provide:

- **Email** — must be unique (case-insensitive). Not editable after
  creation.
- **Role** — pick from the seeded matrix (`Permissions.gs`).
- **Link to employee record** *(optional)* — required only if the user
  should be assignable to projects, submit timesheets, or receive
  employee-scoped notifications. The dropdown only shows employees that
  aren't already linked.

On save, the system generates a **temporary password** and shows it
once in a modal. Copy it, send it to the user through a secure channel
(NOT email — the temp password shouldn't share the channel it grants
access to). The user will be prompted to change it on first login.

**Role summary** (see [`Permissions.gs`](../src/00-config/Permissions.gs)
for the full matrix):

| Role | Sidebar surface | Typical fit |
|---|---|---|
| ADMIN | Everything + Settings | You, the IT/ops person |
| DIRECTOR | Everything read-only + org-wide dashboards | C-level |
| FINANCE | Approvals (finance line), Expenses/CA/PettyCash, Reports, Import | Finance manager/staff |
| OM | Everything project-related, all-project scope | Operations manager |
| PM | Their projects, their team, submit their own expense/CA | Project manager |
| SUPERVISOR | Their team members + their own expense/CA/petty cash | Site supervisor |
| EMPLOYEE | Dashboard, Assignments, Issues, Timesheets (all `own` scope) | Assigned resource |
| CLIENT | Client portal (separate app) | External stakeholder |

### 2.3 Master data (Departments / Positions / Budget categories)

Same Settings page has three other tabs — curate them before onboarding
real projects:

- **Departments** — org units employees belong to.
- **Positions** — job titles with min/max salary bands.
- **Budget categories** — the taxonomy that budget line items and expenses
  bucket into (SALARY, TOOLS, TRAVEL, CLOUD, …).

Rules:
- Codes must be **unique** and are **immutable after creation** (rename the
  human label freely; the code is a stable key).
- Soft-delete is blocked if the category is still referenced by a budget
  line or by an employee.

### 2.3a Changing the permission matrix itself

The **Users** tab lets you change *who is what role*. Changing what a
role *can do* (add / remove a permission tuple) is still a code change —
by design. To do it:

1. Edit [`src/00-config/Permissions.gs`](../src/00-config/Permissions.gs).
2. `clasp push`; deploy a **new version** of the Web App.
3. In the Apps Script editor, run `seedPermissions()` — this is a
   full-replace, idempotent op that rewrites the entire Permissions
   sheet from the matrix.
4. Ask any currently-signed-in users to sign out + sign back in so
   their cached permission list refreshes.

Why not a UI editor? See
[`docs/05-validation-security-risks.md`](05-validation-security-risks.md) —
runtime-editable permissions widen the blast radius of a compromised
admin credential without a compensating audit control. The matrix
lives in version control on purpose.

### 2.4 Reseeding demo data

For a training environment: run `SeedDemoData.seedAll()` from the Apps
Script editor. It's **idempotent** — safe to re-run; it only inserts rows
that don't yet exist.

### 2.5 Backups

`installBackupTrigger()` (Apps Script → Run) sets up a daily 02:00 copy of
the primary spreadsheet into `Drive → backups/`, keeping 14 days. To
inspect what's there: `listBackups()` in the Apps Script log.

### 2.6 Health checks

Once a week:
- Run `system.health` from the deployed URL — should return `{ok: true}`.
- Review recent **Audit Log** rows (`AuditLogs` sheet) for repeated
  `PERMISSION_DENIED` events — those indicate either a legit user with the
  wrong role or a scan against your app.
- Check the `EmailQueue`-style `emailStatus` column on the `Notifications`
  sheet: a growing `failed` count means the daily quota is being exhausted
  or an SMTP-side issue.

### 2.7 Bulk import (Phase 2h)

The Admin role can bulk-import every resource: **Employees**, **Clients**,
**Projects**, **Budget line items**, **Expenses**, and **Petty Cash
entries**. The workflow is the same for every resource:

1. Sidebar → **Bulk import**.
2. Pick the resource on the left. The right pane shows the required
   columns, types, and per-resource caveats.
3. Click **Download template** to get a CSV with the correct headers and
   one example row. Edit in Google Sheets / Excel and **Save As CSV UTF-8**.
4. Click **Choose CSV file** and select your file. The row cap per file
   is 500 (`Config.IMPORT.MAX_ROWS_PER_FILE`).
5. Click **Dry-run preview**. The preview panel shows Total / OK / Errors.
   Any per-cell validation failures are listed with row number, stage,
   column, and message. Nothing is written yet.
6. Fix the file (a common workflow: download the errors CSV from the
   history strip, correct the flagged rows, re-upload) and re-run the
   dry-run until it comes back clean.
7. Click **Run import**. Each row invokes the exact same create/upsert
   path as the corresponding module's UI, so validation, audit logging,
   and notifications all fire per row. On completion the history strip
   updates with `Completed` / `CompletedWithErrors` / `Failed`, and any
   per-job errors CSV is linked from the row.

Tips:
- Every import writes at least two audit-log rows (`CREATE` on start,
  `UPDATE` on completion) — useful for post-hoc review.
- Errors CSVs auto-delete from Drive after 30 days
  (`Config.IMPORT.RETENTION_DAYS`); the `ImportJobs` history rows themselves
  are kept forever.
- Import history is visible to Admin, Finance, OM, Director, and PM
  (`import.history.read.all`); Employees and Supervisors can only see
  their own imports.

### 2.8 Google Calendar sync (Phase 2i)

Every project and milestone is automatically pushed to a single
ERP-owned Google Calendar. As Admin you own the calendar's config,
lifecycle, and troubleshooting.

**First-time setup:**
1. Run `runInstall()` (or `migrateAll()` if upgrading). The
   `CalendarSyncMap` sheet is created and `syncCalendar` is appended
   to `Projects`. Existing rows default to opted-in.
2. The very first project/milestone save (or a click on **Calendar
   sync → Run reconciliation**) auto-creates the org calendar under
   your deployer account. The id is persisted to `ScriptProperties.CALENDAR_ID`.
3. Share the calendar with your team on the Google Calendar side —
   the ERP does NOT automatically share it, so you retain full
   control over who sees the org schedule.

**Day-to-day:**
- Sidebar → **Calendar sync**. The dashboard shows Synced / Pending /
  Failed / Skipped counts, the last sync timestamp, and a link that
  opens the calendar in a new tab.
- **Run reconciliation** re-processes every Pending + Failed row in
  batches of `Config.CALENDAR.SWEEP_BATCH_SIZE` (default 100). Also
  runs automatically once every 24h via the nightly reminder trigger.
- **Sync** on a specific row re-pushes just that project (plus every
  milestone under it) inside a single lock.
- Filter the table by status to focus on Failed rows during triage.
  The row's error preview is shown inline; the full error is stored
  in `CalendarSyncMap.errorMessage` (max 500 chars).

**Config knobs (`Config.CALENDAR`):**
- `CALENDAR_NAME` — label used on first bootstrap.
- `SYNC_PROJECTS` / `SYNC_MILESTONES` — per-type kill switches.
- `SEND_INVITES` — `false` by default (most orgs share the calendar,
  so email invites are noisy). Flip to `true` to email attendees on
  first insert.
- `REMINDER_MINUTES` — popup reminder offsets applied to every
  ERP-created event. `[]` for none.
- `MAX_ATTENDEES` — per-event attendee cap. Guards against Google's
  hard limits on projects with hundreds of team members.
- `SWEEP_BATCH_SIZE` — nightly sweep chunk size.

**Runtime kill switch:** set `ScriptProperties.CALENDAR_SYNC_ENABLED = "false"`
to silence sync organisation-wide without a redeploy. Set to `"true"`
or delete the property to re-enable.

**Troubleshooting:**
- **All rows Failed** — usually an OAuth revocation. Open Apps Script,
  re-authorise the calendar scope, then click Run reconciliation.
- **One project's event date drifting** — the ERP is server-authoritative.
  If a user edited on the Google side, the next reconciliation reverts.
  If ERP's `startDate` / `endDate` is wrong, edit the project in the ERP.
- **Confidential project accidentally on calendar** — open the project,
  turn the "Sync to Google Calendar" switch **off**, save. All events
  are removed and the map rows switch to `Skipped`.
- **Feature disabled banner shown** — check `Config.FEATURES.CALENDAR_SYNC`
  and `ScriptProperties.CALENDAR_SYNC_ENABLED`. The property takes precedence.

### 2.9 Dark mode (Phase 2j)

The ERP has a light theme, a dark theme, and an Auto mode that follows
the user's operating system. Every user picks their own — you don't
force a theme organisation-wide.

**How users toggle.**
- The navbar has a sun / moon / auto icon that cycles Light → Dark → Auto.
- Preferences → Appearance offers the same three radios with a longer
  description.
- Both places save through `auth.setTheme`, which writes the value to
  `Users.theme`. The value flows back to the client on every login and
  `auth.me` bootstrap.

**Migration.** Fresh installs get the `theme` column automatically.
On existing workspaces, run `migrateUserTheme()` (or `migrateAll()`)
to append it. Rows keep whatever they had — blank cells default to
`auto` on the client.

**Server-side controls.**
- `Config.FEATURES.DARK_MODE` — feature flag. Toggling it to `false`
  is currently soft (the toggle in the navbar and the Appearance card
  are wrapped in `data-feature="DARK_MODE"` for future client-side
  gating; the server still accepts `auth.setTheme` writes and mirrors
  values back). Leave at `true` unless you want to prepare for a
  future rollback.
- No `ScriptProperties` runtime override — theme is purely a UX
  preference and cannot break other modules, so we didn't add a
  kill switch.

**Manually setting a user's theme.** Edit the `Users.theme` cell for
that user (`light` / `dark` / `auto` or blank). The change picks up
on their next `auth.me` refresh (usually the next page reload).

**Support tickets.**
- **"Buttons / cards look wrong on my dark background"** — Ask the
  user which OS + browser they're on. The dark palette is tuned for
  Chrome/Safari/Firefox on macOS + Windows + Linux; Edge on older
  Windows can render Material Icons slightly off.
- **"I want the app to always be dark for everyone"** — Not currently
  supported org-wide; each user sets their own. If needed we can add
  a `Config.THEME_DEFAULT` in a future patch.
- **"My theme doesn't survive reload"** — Check that `Users.theme` has
  a value for the user. If it's blank, the client falls back to
  `auto` which follows the OS.

**Print behaviour.** Printing (any browser Print / Save-as-PDF) always
uses the light palette, regardless of the on-screen theme, so reports
and receipts remain legible on paper.

### 2.10 Timesheets (Phase 3a)

Employees log weekly hours by project + milestone. PMs / OMs approve
so the org has a source of truth for actual-vs-billable capacity.

**Feature flag.** `Config.FEATURES.TIMESHEET` — on by default in Phase 3a.
Set to `false` to hide the sidebar entry, the "Appearance"-style
compliance card on the Director dashboard, and the "Timesheets" chip
on the Approval Inbox. Server-side RPCs also refuse writes when the
flag is off (`ValidationError('Timesheet feature is disabled.')`) so a
rogue client cannot bypass the UI.

**Migration.** `migrateTimesheet()` creates both sheets idempotently
and is wired into `migrateAll()`. Existing installs upgrade with a
single run.

**Configuration.** `Config.TIMESHEET`:
- `WEEK_START: 1` — Monday. The client sends any day and the server
  normalises to the Monday of that week; changing this to 0 (Sunday)
  is possible but requires re-tuning client labels.
- `MAX_HOURS_PER_DAY: 24` — global cap on the sum of hours per day
  across all entries. Refused server-side.
- `HOURS_STEP: 0.25` — the grid step. Any non-multiple is refused.
- `SUBMISSION_DEADLINE_DAY: 5` — day-of-week (0=Sun..6=Sat) after
  which a Draft is considered "late". Only used to colour the
  compliance card; late submissions are still allowed.
- `REMINDER_DAY: 5`, `REMINDER_HOUR: 15`, `REMINDER_ENABLED: true` —
  when the Friday-EOD nag runs. The nag fires from the same 07:00
  daily trigger via `TimesheetService.runWeeklyReminderSweep`, which
  guards on day + hour internally. To move the timing, either flip
  the config or install a second trigger for the ad-hoc RPC
  `timesheet.runWeeklyReminder`.
- `DEFAULT_BILLABLE: true` — new entries default their billable flag
  to on.
- `ALLOW_INTERNAL_HOURS: true` — permits entries with a blank
  `projectId` (recorded as internal / overhead). Flip to `false` to
  refuse them.
- `AUTO_LOCK_AFTER_DAYS: 0` — 0 disables. Set to e.g. `14` to have
  the daily sweep auto-Lock every Approved timesheet whose
  `weekEndDate` is ≥ 14 days ago. The auto-locker records itself as
  `lockedBy: 'system'` and audit-logs `AUDIT_ACTION.CLOSE` with
  `reason: 'auto-lock'`.

**RBAC seed.** Re-run `OnInstall.seedPermissions()` (or its
equivalent) after upgrading — the matrix picks up new `timesheet`
grants across all seven roles but the runtime reads from the
Permissions sheet, so a re-seed is what actually applies them.

**Notifications.** Users get a new `Timesheet` category in
Preferences → Notifications. Defaults: in-app + email both on for
every role.

**Auditing.** Every state transition writes an `AuditLogs` row on
module `timesheet` with the old and new status. Approvals write
`APPROVE`, rejections write `REJECT`, locks write `CLOSE`, unlocks
write `REOPEN`. The auto-locker's rows carry `userId: 'system'`.

**Common tickets.**
- **"I can see the sidebar entry but every page throws Timesheet feature disabled"** — Flag is off. Flip `Config.FEATURES.TIMESHEET = true`.
- **"The sheets aren't there yet"** — Run `migrateTimesheet()`.
- **"My PM can't approve a submitted timesheet"** — The employee's
  entries don't touch any project the PM manages. Confirm the PM
  has an active `ASSIGNMENT_ROLE.PROJECT_MANAGER` assignment on
  ≥ one project in the entries, or approve via OM.

### 2.11 Client Portal (Phase 3c-α)

External-tenant, read-only front door. A client can see the projects,
milestones, and shared documents for their own tenant only — nothing
else.

**Feature flag.** `Config.FEATURES.CLIENT_PORTAL` — on by default.
When off, `Router.doGet(?app=portal)` falls back to the staff shell
(so the client can no longer reach the portal) and every `portal.*`
RPC throws "Client Portal is disabled." from `_requireFeature`.
Flipping the flag off is a single edit that closes the entire portal
attack surface.

**Migration.** `migrateClientPortal()` — idempotent:
1. Creates the `ClientUsers` sheet.
2. Re-runs `seedRoles()` so the new `CLIENT` role appears in `Roles`.
3. Re-runs `seedPermissions()` so `portal.*` grants land in
   `Permissions`.
Wired into `migrateAll()` — new installs get everything on the first run.

**Configuration.** `Config.PORTAL`:
- `SESSION_IDLE_MINUTES: 120` — how long a client session lives with
  no activity (staff is 480). Kept short because the portal only
  exposes read data but is still an external surface.
- `SESSION_REMEMBER_DAYS: 7` — "Remember me" cap. Staff is 30.
- `LOGIN_MAX_ATTEMPTS: 8` — bad-password lock-out threshold. Lives on
  `ClientUsers.failedLoginCount` so an attacker hitting the portal
  cannot lock a staff user out.
- `ALLOW_DOCUMENTS: true` — master switch. When false, `portal.files.list`
  returns an empty list with `disabled: true`.
- `VISIBLE_SUBFOLDERS: ['contracts', 'photos', 'reports']` — the Drive
  subfolders under each project that clients can browse. `receipts/`
  is deliberately excluded because its per-expense subfolder names
  embed internal expense IDs.

**Provisioning a client user.** Alpha ships without an in-UI invite
form. To onboard a client:
1. Verify the target `Clients` row exists and is not soft-deleted.
2. In the `ClientUsers` sheet, insert a row with:
   - `id` — auto-generated by the repo on API insert. If pasting
     manually, use `CLU_<12+ chars uppercase>`.
   - `clientId` — the target Clients row's `id` (immutable after insert).
   - `email` — lowercased.
   - `passwordHash` — call `Hasher.hash('desired password')` from the
     Apps Script editor and paste the returned string. Give the
     password to the client via a secure channel.
   - `displayName` — free-form (e.g. "Ibu Sari (PT MediCare)").
   - `status: Active`.
   - `invitedBy` — your own `Users.id`.
   - `invitedAt` — today ISO.
3. Email the client `<your-exec-url>?app=portal` and their credentials.
4. The client can rotate the password via Forgot on first login.

**Portal URL.** `<your-exec-url>/exec?app=portal`. The `app=portal`
param is what Router.doGet uses to pick the portal shell — bookmark
this URL for clients. Anything else (including the plain `/exec`
URL) serves the staff shell.

**RBAC seed.** After upgrading an existing workspace, run
`migrateClientPortal()` from the Apps Script editor so the new CLIENT
role and its `portal.*` permissions land in the sheets. The runtime
reads permissions from the sheet, so a re-seed is what actually
applies them.

**Audit.** New `AUDIT_MODULE.CLIENT_AUTH` scopes every login /
logout / password event on the portal. Failed logins record a
reason (`unknown_email`, `bad_password`, `locked`, `client_deleted`)
so a post-incident audit can tell password spraying from account
takeover.

**Common tickets.**
- **"Client says the URL shows the staff login"** — They opened
  `/exec` without `?app=portal`. Send them the portal URL.
- **"Client got a reset link but the page looks wrong"** — The link
  must include `?app=portal`. `ClientAuthService.forgot` builds it
  that way; if you see a link missing the param, `ScriptApp.getService().getUrl()`
  returned an empty string on that Sheet — check the deployment
  binding.
- **"CLIENT can't see a project they should see"** — Confirm the
  `Clients.id` matches `Projects.clientId` and that the project is not
  soft-deleted.
- **"Client cannot see a specific file"** — The file lives outside
  `Config.PORTAL.VISIBLE_SUBFOLDERS`. Move it to `contracts/`,
  `photos/`, or `reports/`.

### 2.12 Notifications multi-channel (Phase 3g)

Two additional delivery channels alongside the existing Bell dropdown
and email:

- **Telegram** — free, official Bot API. Each staff user links their
  personal Telegram chat to the ERP bot; approval requests, milestone
  reminders, timesheet nags land in that chat.
- **Google Chat** — free with Workspace. Each user creates a
  personal Space, adds an Incoming Webhook, pastes the URL into the
  ERP Preferences page. Notifications post to that Space.

No public webhook is exposed, so the ERP deployment stays
`access: DOMAIN` unchanged. Telegram inbound (link commands) uses
long-polling via a scheduled trigger.

**Feature flags.** `Config.FEATURES.TELEGRAM` and
`Config.FEATURES.GOOGLE_CHAT` — both **default `false`**. Turning
either on is admin-only:
- **Telegram**: create a bot via `@BotFather` on Telegram
  (`/newbot` → give it a name → save the `<numeric>:<secret>` token).
  Then from the Apps Script editor run:
  ```
  setupTelegramBot('<the-token-from-BotFather>')
  ```
  This validates the token by calling Bot API `getMe` before
  persisting to `ScriptProperties.TELEGRAM_BOT_TOKEN`. Once
  persisted, flip `Config.FEATURES.TELEGRAM = true` and redeploy.
- **Google Chat**: no admin action needed beyond flipping
  `Config.FEATURES.GOOGLE_CHAT = true`. Each user handles their own
  webhook URL binding.

**Migration.** `migrateNotificationChannels()` — idempotent:
1. Adds 8 delivery columns to `Notifications`
   (`telegramStatus/Attempts/SentAt/Error` +
   `chatStatus/Attempts/SentAt/Error`).
2. Adds `telegramEnabled` + `chatEnabled` columns to `UserPreferences`.
3. Creates the `UserNotificationChannels` sheet if missing.
Wired into `migrateAll()` — new installs get everything on the first run.

**Trigger installation.** After the migration, run:
```
installNotificationChannelTriggers()
```
This installs three time-based triggers:
- `processTelegramQueue` — every 15 min (worker).
- `processGoogleChatQueue` — every 15 min (worker).
- `pollTelegramUpdates` — every 5 min (long-poller for inbound
  `/link`, `/unlink`, `/help` commands).

To remove them cleanly: `uninstallNotificationChannelTriggers()`.

**Configuration.** `Config.NOTIFICATION_CHANNELS`:
- `TELEGRAM.MAX_ATTEMPTS`, `MAX_PER_RUN`, `LINK_CODE_TTL_MINUTES` (15).
- `CHAT.MAX_ATTEMPTS`, `MAX_PER_RUN`, `WEBHOOK_URL_HOST` (fixed to
  `chat.googleapis.com`).
- `WORKER_INTERVAL_MINUTES` (15) — controls the every-N-minute
  cadence of both queue workers.

**Onboarding a staff user.** Instructions to share with employees:

*Telegram*:
1. Open the ERP → Preferences page.
2. Under **Connected channels → Telegram**, click "Generate link code"
   — a 6-digit code appears in a popup (visible only once).
3. Open Telegram, search for your bot (e.g. `@LaItpsErpBot`), press
   Start.
4. Send `/link 123456` (replace with your code).
5. Bot confirms "Linked successfully" — done.
6. Back on the Preferences page, tick the categories you want
   delivered to Telegram (default: Approvals + Budget + Issues +
   System).
7. Optional: click "Send test" to confirm delivery.

*Google Chat*:
1. In Google Chat, click **+** next to Spaces → Create a space.
   Name it (e.g. "ERP notifications"), keep it private.
2. In the space, click the space name → **Apps & integrations** →
   **Webhooks** → **Add webhook**.
3. Give the webhook a name (e.g. "ERP") and save. Copy the URL that
   appears.
4. Open the ERP → Preferences page → Google Chat card.
5. Paste the URL into the "Webhook URL" field and click "Save + test".
   A test message should arrive in the space.
6. Tick the categories you want delivered to Chat.

**Auditing channel deliveries.** Every LINK / UNLINK / SEND event
lands in `AuditLogs` under `AUDIT_MODULE.NOTIFICATION_CHANNEL`. To
answer "why didn't Alice get the approval?" grep:
```
module=notificationChannel action=SEND
   newValue.userId=<alice-user-id>
   newValue.category=Approval
```

**Rotating a compromised Telegram bot token**:
1. Message `@BotFather` on Telegram → `/mybots` → select bot → API
   Token → Revoke current token.
2. Copy the new token.
3. From Apps Script editor: `setupTelegramBot('<new-token>')`.
4. All existing user bindings continue to work — the chat IDs are
   unchanged; only the bot's server-side auth token rotated.

**Common tickets.**
- **"I generated a link code but never saw it"** — Codes are shown
  once in an `alert()`. Click "Regenerate code" on the Preferences
  page to issue a new one. The old code stays valid until the TTL
  expires but there's no way to re-fetch it.
- **"Bot doesn't respond to /link"** — Check the poller is
  installed (`installNotificationChannelTriggers()`), the
  `TELEGRAM_BOT_TOKEN` is set, and `FEATURES.TELEGRAM = true`. The
  poller runs every 5 min so a fresh `/link` can take up to 5 min to
  reflect. Inspect `ScriptProperties.TELEGRAM_LAST_UPDATE_ID` — if
  it never changes, the poller isn't running.
- **"Chat webhook rejects with 401 / 403"** — The webhook was
  deleted or its space was archived. The user must add a fresh
  webhook and re-paste the URL.
- **"User is spammed by too many Telegram messages"** — Untick the
  categories they don't want in Preferences, or send `/unlink` in
  the chat itself. Both flip the binding to Disabled server-side.
- **"An admin wants to disable a user's binding without their
  cooperation"** — Edit the `UserNotificationChannels` row directly
  in the sheet: set `status = Disabled`, `identifier = ''`. Cache is
  auto-invalidated on the next sheet write.

### 2.13 PM Handover (Phase 3i)

**What it is:** Atomically transfer a project from one *Manager
On-site* to another in a single lock. The old three-step manual
workflow (edit project → complete outgoing assignment → create
incoming assignment) is replaced by a single button + modal.

**Who can trigger it:** Admin, Lead Operation Manager.

**How to do it:**

1. Sidebar → **Projects** → open the project detail.
2. Click **Handover PM** (yellow button top-right, next to *Edit*).
3. Pick the incoming PM from the dropdown (only employees whose linked
   login has role Manager On-site are listed; the current PM is
   excluded automatically).
4. Adjust **Effective date** if the transfer is future-dated (default
   is today). The outgoing assignment ends the day before this date.
5. Optional but recommended: write a short **reason** (max 500 chars).
6. Confirm.

**What happens under the hood (all in one lock):**

1. Every active `ProjectManager` assignment for the outgoing PM on this
   project is marked `Completed` with `endDate = effective − 1`.
2. A fresh `ProjectManager` assignment is inserted for the incoming
   PM (`startDate = effective`, allocation copied from the outgoing
   assignment).
3. `Project.managerId` is updated to the incoming PM.
4. A single `HANDOVER` audit row is written spanning both sides.
5. Notifications fan out to outgoing PM, incoming PM, all active OMs
   assigned to the project, and Head of Operations users.

**Open approvals**: they follow the ownership change automatically —
the chain resolves the PM step dynamically from active assignments,
so any `PendingPM` items on this project move to the incoming PM's
inbox at the same moment. If a new submission happens during the
brief overlap window (both employees are momentarily active PMs),
the co-PM disambiguation kicks in (see § 4.6) and routes it to the
Lead OM instead — safe by design.

**Rollback**: if a handover was done in error, re-run the modal in
the reverse direction (Charlie → Budi). This is symmetric — the same
audit trail, same notifications, same lock. No manual sheet edits.

---

## 3. Director manual

You have read-across-the-org access plus final approval on large budgets
and expenses.

### 3.1 Your dashboard

Four KPI tiles at the top:
- **Total contract value** — sum of active project contracts
- **Active projects** — count in `Active` status
- **Pending approvals** — items awaiting **your** action (includes cash advances ≥ IDR 20 M since Phase 2b)
- **Monthly burn** — current-month realized expense
- **Outstanding cash advances** — total disbursed-not-settled (Phase 2b)

Below that:
- **Projects by status** donut
- **Monthly expense trend** line
- **Top 5 over-budget projects** table with variance

Click any KPI or row to drill into the underlying data.

### 3.2 Approving budgets

Budgets over `Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD` (default
**IDR 50 M**) come to you *after* Finance approves.

1. Sidebar → **Approvals** — items where "next step" is Director
2. Open the row → review the budget detail (line items, MA codes,
   totals)
3. Click **Approve** or **Reject** — a reject requires a reason (≥ 3
   chars) which is recorded in the audit log.

### 3.3 Approving expenses

Expenses ≥ `Config.APPROVAL.EXPENSE_DIRECTOR_THRESHOLD` (default
**IDR 50 M**) arrive at your inbox after PM and Finance have already
approved.

The **overspend banner** at the top of the detail modal flags if the
expense pushes the MA over the planned budget — that's a soft warning, not
a block. Use judgment: an approved expense over MA will be included in the
budget's realization total but reported as variance.

### 3.4 Approving cash advances (Phase 2b)

Advances ≥ `Config.APPROVAL.CASH_ADVANCE_DIRECTOR_THRESHOLD` (default
**IDR 20 M**) arrive at your inbox after PM and Finance have approved.
Because you're gating money leaving the company *before* receipts
exist, spend an extra beat on:

- **Purpose** — is it a legitimate business need?
- **MA remaining vs outstanding advances** — is this stacking on top of
  other advances on the same MA?
- **Expected settlement date** — is it soon enough that you'll actually
  see receipts back?

Approve or reject with reason. Rejected advances are stopped cold — the
requester will need to revise and resubmit.

### 3.5 Escalated issues oversight (Phase 2c)

The dashboard shows a top-level KPI for **Open issues** (with "escalated"
and "Critical" counts baked into the subtitle) and a table listing every
escalated open item across the company. Click any row to open the issue.
As Director you have `issue.escalate` scope=all — use it sparingly when
you want to attach yourself to a chain by naming yourself as
`escalatedTo` and giving the PMs a rationale in the reason field.

### 3.6 Approving budget requests (Phase 2e)

Budget requests are mid-cycle revisions to an *already Approved* budget:
someone asks to Increase, Decrease, or Transfer a specific MA line.
Amounts ≥ `Config.APPROVAL.BUDGET_REQUEST_DIRECTOR_THRESHOLD` (default
**IDR 50 M**) arrive at your inbox after PM and Finance have already
approved.

The detail page shows:
- **Type + Amount** card — Increase, Decrease, or Transfer;
- **Source MA** — code, planned, realized;
- **Target MA** (Transfer only) — code, planned, realized;
- **Approval chain** with the routing rule (PM → Finance → Director);
- **Applied delta (audit)** card — appears once you click Approve; it
  captures the exact planned figure on the source (and target) before
  and after your approval, so the audit trail can reconstruct the
  history months later.

Your click is the moment the budget actually moves. The final Approve
mutates `BudgetDetails.plannedAmount` (and rolls up `Budget.totalPlanned`
for Increase / Decrease) in the same transaction — there is no
"Approved but not moved" phantom state. Reject with a clear reason if
the request needs revision; the requester can revise-and-reopen from
the Rejected row.

### 3.7 Reviewing dashboards without approving

Everything visible on the dashboard is **read-only** from the Director
seat except the approvals module — you cannot edit projects or employees.
For master-data changes, ask Admin.

### 3.8 Running executive reports (Phase 2f)

**Sidebar → Reports** gives you organisation-wide access to six reports.
The two most useful for a Director:

- **Project Portfolio** — one row per project with client, PM, contract
  value, planned/realized/remaining, utilisation and progress. Filter
  by status ("Active" is the common one) and export PDF. Great for
  quarterly board packs.
- **Budget vs Actual** — pick a project + fiscal year and get the
  full MA breakdown with utilisation. Useful when a PM asks for a
  budget change — pull the BvA first, then decide on the request.

Every export is audit-logged so you can prove which figures were shared
with which stakeholders. Files land in Drive under `<ERP root>/reports/`
and auto-delete after 30 days — download and archive anything you need
to keep long-term.

### 3.9 Advanced filters and saved views (Phase 2g)

Every list view (Expenses, Cash Advances, Budget Requests, Projects,
Employees) has an **Advanced filter** button above the table. Use it
when the built-in quick filters are not enough:

- Click **Advanced filter** to open the builder. Pick a field
  (e.g. "Amount", "Status", "Project"), pick an operator (`>`, `is any of`,
  `in the LAST_30D`, ...), enter the value, and add more conditions.
  Choose **All (AND)** if every condition must match or **Any (OR)** if
  matching any one is enough.
- Click **Preview count** to see how many rows match without applying
  yet.
- Click **Save & apply** with a name to add the filter to your **Saved
  filters** drawer for one-click reuse.
- Tick **Set as default for this list** and every future visit to that
  list opens with the filter already applied.
- The **Starter** filters shown at the top of the drawer are
  organisation-wide presets — you can apply them but not edit them.

Filters are private to your account. Directors typically save queries
like "Projects with utilisation > 90%" or "Approved budget requests
this quarter" for at-a-glance monitoring.

### 3.10 Bulk import (Phase 2h)

Directors do not usually import CSV files themselves — that's typically
done by OM (master data), Finance (financial data), or PM (own projects).
Directors have **read access to the import history** so they can audit
who imported what and when:

1. Sidebar → **Bulk import**
2. Scroll to **Recent imports** — see every user's job with row counts,
   status, and links to the errors CSV where applicable.
3. Click the errors CSV link to see which rows failed and why — useful
   when reviewing whether a large data load ran cleanly.

If Finance or OM asks Directors to review a bulk load before it goes
live, they run a **Dry-run preview** first; the history strip will show
the row with status `DryRun` and no data is written yet.

### 3.11 Google Calendar sync (Phase 2i)

Every project and milestone in the ERP is pushed to a shared Google
Calendar. As Director you have **read access** to the sync map so
you can see what's on the calendar without needing to trigger syncs
yourself.

- Sidebar → **Calendar sync** — dashboard of Synced / Pending /
  Failed / Skipped counts across every project in the org.
- Click **Open calendar** to view the actual events in Google
  Calendar. Directors are typically invited as attendees on every
  project via the PM/OM assignment chain, so the events also appear
  on your personal calendar automatically.
- **Failed rows** appear in the table with the last SDK error
  inline. If you see a cluster of failures, ping Admin — they own
  the OAuth authorisation and the calendar itself.

Directors do NOT have the `calendar.sync` permission — resyncs and
runtime toggles are Admin/OM territory. The read-only view is enough
to confirm the calendar is healthy.

### 3.12 Dark mode (Phase 2j)

The ERP UI has a light theme and a dark theme, plus an Auto mode
that follows the OS you're on. Change it any time — the choice is
personal and doesn't affect anyone else.

- Top-right of the navbar: click the sun/moon/auto icon to cycle
  Light → Dark → Auto.
- Preferences → Appearance for the same choice with a longer label.

Your theme is remembered on this browser AND against your account,
so any browser you sign in from picks up the same theme.

Printing and PDF exports (Reports → Export PDF) always use the light
palette — dark PDFs are unreadable — so you don't need to switch
back before generating a board deck.

### 3.13 Timesheets (Phase 3a)

The dashboard shows a **"Timesheets this week"** compliance card with
three numbers — Draft, Submitted, Approved. A high Draft count near
end-of-week means employees haven't submitted yet; a high Submitted
count means PMs are behind on approvals.

You have read-only access to the Timesheet module (`#/timesheets`)
in case you want to inspect who is behind. You can filter by status,
week, or employee. You cannot approve, reject, or lock — those are
OM / PM / Admin actions.

Payroll cadence is unaffected by this module; timesheets are for
capacity planning and (in a future phase) invoicing.

---

## 4. Project Manager (PM) manual

You own one or more projects end-to-end: scope, budget, team, and expense
gatekeeping.

### 4.1 Your dashboard

- **Active projects (mine)** — count
- **Team headcount** — unique employees currently assigned to your
  projects
- **Budget health** — projects whose realized > 80% of planned
- **My projects** table with progress bars
- **Team allocation** chart — who's booked at what percent

### 4.2 Creating a project

1. Sidebar → **Projects** → **New**
2. Fill:
   - Client (from the master list — ask Admin if missing)
   - Project name, description
   - Start / end dates (start ≤ end)
   - Contract value (IDR)
   - Type, priority, currency (IDR default)
3. Save → the project detail opens with tabs: **Overview**, **Milestones**,
   **Team**, **Budget**.

### 4.3 Milestones

On the **Milestones** tab:
- Add each phase (name, weight %, due date).
- Weights should sum to ~100. Off by a lot triggers a soft warning; the
  progress calculation normalizes anyway.
- When work completes, click a row → mark **Completed**. The project
  progress bar updates automatically.

### 4.4 Team (assignments)

On the **Team** tab:
- Click **Add assignment** → pick employee, role, allocation %, start /
  end date.
- Soft warnings you may see (all non-blocking):
  - **Over-allocated** — sum of active allocations > 100% across all
    projects for that employee.
  - **Overlap** — same employee, same role, same project, overlapping
    dates.
  - **Multi-project** — only ProjectManager and OperationManager are
    silently allowed on multiple projects; others trigger a soft warning.

### 4.5 Budget planning

On the **Budget** tab:
1. Click **New budget** → pick fiscal year (typically the current year).
2. Add **line items**: one per budget category. Each auto-generates a
   stable **MA code** (e.g. `BC-2026-001`, `BC-2026-002`, …). MAs never
   change even if you edit the amount or reorder rows.
3. Click **Submit for approval** when done.

Approval chain:
- **Total < IDR 50 M** → Finance only.
- **Total ≥ IDR 50 M** → Finance → Director.

You'll see the status advance (`Submitted` → `PendingFinance` →
`PendingDirector` → `Approved`) as each step completes.

### 4.6 Approving expenses (as project PM)

For expenses **IDR 5 M – IDR 50 M** in your project, you are the first
approver. Sidebar → **Approvals** → open item → **Approve** / **Reject**.

**Self-approval**: if the expense requester is *you* (PM = requester), the
PM step auto-approves with an audit note "self-approved (PM = requester)"
and the chain advances directly to Finance. This is by design so you don't
approve your own request twice.

**Co-PM projects (Phase 3i)**: If your project has **two or more active
Managers On-site** (co-PM), the PM approval step is auto-substituted
with a **Lead Operation Manager** step to remove any "who signs off?"
ambiguity between co-PMs. You won't see the item in your Approvals
inbox — the Lead OM does. Status shows as `PendingOM` / *Pending Lead
Operation Manager*.

The substitution also fires automatically during a **PM handover
window** (see § 2.13) — if a submission is caught mid-transition it is
safely routed to the Lead OM rather than either outgoing/incoming PM.

### 4.7 Approving cash advances (Phase 2b)

Cash advances have their own (lower) thresholds because they move money
*before* receipts exist:

| Amount | Chain |
|---|---|
| < IDR 2 M | Finance only |
| IDR 2 – 20 M | **PM** → Finance |
| ≥ IDR 20 M | **PM** → Finance → Director |

For advances IDR 2 – 20 M in your project you're the first approver.
Sidebar → **Approvals** → filter *Cash advance*. Same self-approval rule
applies. Look at:
- Requester + purpose
- MA line + its **outstanding advances** balance (shown next to remaining)
- `expectedSettlementDate` — is it realistic?

If the advance overlaps a soon-to-close project, reject with reason
instead of approving.

### 4.8 Managing project issues (Phase 2c)

Sidebar → **Issues** shows every issue across projects you're assigned
to. You can filter by project, status, priority, category, "mine",
and "escalated only". Row age is highlighted red once the SLA window
has been exceeded (Critical 1d, High 3d, Medium 7d, Low 14d from
`reportedAt`).

Typical PM actions:

- **Triage** — for any newly reported issue on your project, click into
  the detail view and either edit / re-prioritise, assign to a team
  member, or resolve directly if the fix is trivial.
- **Assign** → notifies the assignee via bell + email (per prefs).
- **Escalate** → sets the `escalated` flag manually; use when the fix
  is going to blow the milestone. Pick an `escalatedTo` user if you
  want to loop in the Director or another PM specifically.
- **Verify + close** — once an assignee marks the issue **Resolved**,
  the reporter (usually the person who filed it) is the one who closes
  it. As PM you also have close permission on your project's issues.
- **Reopen** — if a fix regresses, reopen with a reason. This clears
  the escalation flag so a re-breach can re-fire the SLA notification.

Overdue-SLA issues auto-escalate once via the daily sweep — no user
action required. The escalation banner on the detail view shows exactly
why (SLA breach vs. manual escalate).

### 4.9 Approving / raising budget requests (Phase 2e)

Two related workflows meet on the **Budget requests** page:

**Approving.** For requests IDR 5 M – 50 M on your project you're the
first approver. Sidebar → **Approvals** → filter *Budget request*, or
open **Budget requests** and turn on the "Awaiting me" checkbox. Same
self-approval auto-skip applies (if you're PM on the project AND the
requester, the PM step is skipped).

Before you approve, glance at:

- **Type** — Increase / Decrease / Transfer;
- **Source MA numbers** — planned + realized side-by-side with the
  projected new planned figure;
- **Justification** — reject with reason if it's vague ("need more
  budget" isn't enough);
- **`LARGE_SWING` warning** — the amount is ≥ 25% of the source MA's
  current planned. Not a block, just a nudge to look twice.

**Raising a request.** Sidebar → **Budget requests** → **New**. Pick
the project, choose Increase / Decrease / Transfer, pick the source MA
(only MAs on an Approved budget appear), enter amount + a real
justification. For Transfer, pick a target MA on the SAME budget. The
projected-impact banner shows the new planned figure and flags floor
violations before you submit. Save as Draft, then Submit.

### 4.10 Reports for your projects (Phase 2f)

**Sidebar → Reports** shows every report scoped to projects you manage
or are assigned to. Common flows:

- Before submitting a budget request or discussing with Finance, open
  **Budget vs Actual** for the project + fiscal year to see exact
  utilisation per MA. The BvA link is also on the Budget detail page
  once the budget is Approved.
- For monthly progress meetings, run the **Expense Register** filtered
  to your project and last 30 days.
- For status reports to the Director, export the **Project Portfolio**
  filtered to your active projects.

Every export is saved in Drive under `<ERP root>/reports/<YYYY>-<MM>/`
so you can attach the file straight into email or Slack.

### 4.11 Advanced filters and saved views (Phase 2g)

The **Advanced filter** button on every list view lets you go beyond
the built-in project/status filters. As a PM you will use it most on:

- **Expenses** — save "My project expenses awaiting my approval"
  (`project = <your project>` AND `status = PendingPM`) as your default
  and land straight on the approval queue.
- **Budget requests** — save "Applied this quarter" for board-prep or
  "Awaiting my approval" as your daily driver.
- **Projects** — save "Critical or high priority" if you juggle multiple
  portfolios.

Saved filters live per-user; only you see the ones you create. Set one
as the **Default** so opening the list picks up where you left off.

### 4.12 Bulk import for projects (Phase 2h)

You can onboard a batch of new **Projects** without clicking through the
wizard for each one:

1. Sidebar → **Bulk import** → pick **Projects** on the left.
2. Click **Download template** to get a starter CSV with the required
   headers and one example row. Fill in your rows in Google Sheets or
   Excel; keep the `clientCode` and `managerNumber` columns aligned
   with existing records.
3. **Save As CSV UTF-8** and use **Choose CSV file** to upload it.
4. Click **Dry-run preview** first — the preview panel shows how many
   rows will be created and lists any errors (missing client code,
   invalid manager number, wrong date format, etc.). Nothing is written.
5. Fix the file, re-upload, and repeat step 4 until the preview is
   clean.
6. Click **Run import** to write the rows for real. Each new project
   goes through the exact same validation as the create wizard, so
   client + manager references are checked and Drive folders are
   auto-created per project.

Tips:
- Leave `projectNumber` blank — the server assigns `PRJ-<year>-<seq>`.
- Milestones cannot be imported inline; use the project detail page's
  Milestones tab after import.
- The row cap per file is 500. Split larger files into batches.

### 4.13 Google Calendar sync (Phase 2i)

Your projects and every milestone under them are automatically pushed
to the shared Google Calendar. As the project's PM you're added as an
attendee — so the events appear on your personal calendar too, with
the popup reminders configured for the org (default: 1h and 1d before).

**In the project wizard**, near the bottom of the details step,
there's a **Sync to Google Calendar** switch. It defaults to **on**.
Turn it **off** for:
- Confidential engagements you don't want other PM/OM's calendars to
  surface;
- Personal reference projects (planning docs, R&D placeholders) that
  don't need calendar noise.

Turning the switch off after events already exist trashes them from
the calendar on the next save and preserves an audit trail in the
sync map.

**On the Calendar sync page** (Sidebar → Calendar sync) you can see
the sync status of your own projects. If any row is `Failed`, click
**Sync** on that row to trigger a manual retry. If the failure
persists, ping Admin — the OAuth authorisation might have expired.

**Important:** the ERP is server-authoritative. If you edit the event
directly on Google Calendar (title, date, attendees), your changes
will be **overwritten** on the next reconciliation. Edit the project
or milestone in the ERP instead — those changes flow to the calendar.
Personal reminders on your OWN copy of the invite are unaffected.

### 4.14 Dark mode (Phase 2j)

You've got Light, Dark, and Auto (follow OS) themes. Toggle via:
- The sun/moon/auto icon top-right of the navbar (click to cycle), or
- Preferences → Appearance.

The choice is per-user, saved locally AND against your account, so
it follows you between browsers. Printing (Reports → PDF export,
Chrome print preview, etc.) always uses the light palette so your
client-facing outputs stay readable on paper regardless of what
you have on screen.

If you find any specific screen uncomfortable to read in dark mode
(bad contrast, illegible badges), tell Admin — the palette can be
tuned in a future release.

### 4.15 Timesheets (Phase 3a)

You're one of the two roles that approves timesheets (OM is the
other). Sidebar → Timesheets to see the list; filter "Awaiting my
approval" to see only rows on your plate.

**Who can you approve?**  Any submitted timesheet where at least one
entry touches a project on which you're the active Project Manager.
A week with only internal-hours or with entries on projects you
don't manage can only be approved by OM / Admin.

**Approving.** Open the week → review the grid → click Approve.
The employee gets notified and the row moves to Approved. You
cannot edit hours; if a week looks wrong, click Reject and give
a clear reason — the employee sees your reason verbatim and revises.

**Where else the pending count shows.**
- Sidebar Approvals badge — merged count across all inbox types.
- Dashboard → "Awaiting my approval" card — one number for
  expenses + advances + budget requests + timesheets.
- Approval Inbox → filter "Timesheets" for just the timesheet rows.

Approving is a one-click action; the state machine refuses double
approvals if two PMs race for the same row.

---

## 4.7 Field Ops Cash Advance (Phase 3j)

Engineers, field engineers, and juniors requesting money to travel to
a site/BTS/customer submit a dedicated form — "Form Pengajuan Dana
Operasional Lapangan" — instead of the plain Cash Advance.

- **Access**: Cash Advances list → **Pengajuan Operasional** button
  (visible to anyone with `cashAdvance:create:own`, including the
  Employee role).
- **Ticket-based & project-charged** — the form enforces:
  - `No Tiket / SR` is mandatory (every visit is traceable to a
    ticket).
  - `Project` is mandatory (Supervisor + Manager On-site are resolved
    from that project's active assignments).
  - `Budget Line (MA / Cost Center)` is mandatory — pick the MA the
    request will be charged against. The dropdown filters to MAs of
    the selected project only, showing remaining balance inline. The
    total flows through the same MA outstanding-advance /
    realized-amount pipeline as a General cash advance, so the
    project's Budget page always reflects committed field-ops spend.
- **Form sections**: Pekerjaan & Site, Transportasi & Lokasi,
  Rekening Pencairan, and Rincian Anggaran (RAB, multi-row).
- **Attachments**: Screenshot Gmap + Memo/Proposal (both uploaded to
  the same Drive CA folder used by other CA attachments).
- **Total amount**: computed as sum of RAB line-item nominals; the
  `amount` field on the CashAdvance row is set to this sum. A soft
  warning fires on save if `total > MA remaining`, prompting the
  requester to file a Budget Request first.
- **Approval chain** — threshold-gated:
  - Supervisor (always) — active Site Supervisor on the linked
    project, or the requester's Department manager, or any system
    Supervisor user (fallback).
  - Manager On-site — added when total ≥ IDR 5,000,000.
  - Lead Operation Manager — added when total ≥ IDR 20,000,000.
  - Finance (always).
  - Head of Operations — added when total ≥ IDR 50,000,000.
- **Draft & edit**: request stays Draft until submitted. Owner (or an
  admin) can edit; each save replaces all RAB rows. Once submitted,
  the record follows the standard CA lifecycle (Disburse → Settle),
  and the MA line's realized amount is updated at settlement time
  exactly like a General cash advance.

Thresholds live in `Config.APPROVAL.FIELD_OPS_*`; adjust and re-deploy
if the ladder needs tuning.

## 4.8 Field Ops Settlement (Phase 3k)

Setelah dana dicairkan (`Disbursed`), field engineer wajib menyelesaikan
laporan pertanggung-jawaban dalam **10 hari kalender**. Alur closure-nya
lewat 3 pintu (Supervisor → Lead Operation Manager → Finance) — bukan
langsung Finance seperti General Cash Advance.

### Timeline & SLA

- **Hari 0** — CA di-`Disburse`. Sistem menyimpan `settlementDueDate =
  disbursedAt + 10 hari`.
- **Hari -3 / 0 / +1 / +3 / +7** — daily worker
  `runCashAdvanceSettlementReminderSweep` mengirim email + in-app
  notification ke Employee + Supervisor project + Lead Operation
  Manager project. Cadence + offset dapat diubah lewat
  `Config.APPROVAL.FIELD_OPS_SETTLEMENT_REMINDERS`. Idempoten — satu
  offset hanya dikirim sekali per CA.

### Alur Settlement

1. **Employee — "Submit settlement"** dari detail CA `Disbursed`. Isi
   `actualAmount`, upload nota + foto bukti kerja (via `attachReceipt`).
   Untuk Field Ops → status jadi `PendingSettlementSupervisor`.
2. **Supervisor** cek foto/nota kerja (kesesuaian pekerjaan). Klik
   *Approve settlement* → status naik ke `PendingSettlementOM`. Kalau
   *Reject settlement*, isi alasan, CA kembali ke `Disbursed` untuk
   di-revisi employee. Reason di-log ke `notes` + audit trail.
3. **Lead Operation Manager** cek kepatuhan biaya vs RAB awal. Sama
   dengan step 2 — Approve atau Reject.
4. **Finance** — Setelah OM approve, status jadi `PendingSettlement`
   dan masuk ke inbox Finance. Bila `actualAmount < amount`
   (kelebihan / excess), Finance **wajib** klik *Record excess
   refund* dengan referensi transfer balik sebelum bisa *Finalize
   settlement*. Bila `actualAmount > amount` (overspend), Finance
   klik Finalize — sistem otomatis draft Expense reimbursement untuk
   selisihnya (di-assign ke MA yang sama).
5. Status akhir: `Settled`. Realisasi MA di-update, outstanding
   advance dibersihkan.

### RBAC — permission yang di-seed

- Supervisor role: `cashAdvance:approve.settlementSupervisor:own`.
- OM role: `cashAdvance:approve.settlementOm:own`.
- Finance role: `cashAdvance:refund.record:all` +
  `cashAdvance:settlement.finalize:all` (existing).

### Instalasi trigger reminder

```javascript
installSettlementReminderTrigger()   // daily 08:00, idempotent
runCashAdvanceSettlementReminderSweep()  // manual dry-run
uninstallSettlementReminderTrigger() // remove trigger
```

### Kolom baru pada sheet `CashAdvances`

| Kolom | Isi |
|---|---|
| `settlementDueDate` | ISO date — `disbursedAt + SLA_DAYS` (FieldOps only) |
| `settlementApprovalChain` | JSON — sub-chain Supervisor→OM khusus settlement |
| `settlementRemindersSent` | JSON array of offsets yang sudah di-kirim (idempotency) |
| `excessRefundReference` | Bank ref / receipt id dari setoran balik |
| `excessRefundedAt` | ISO ts saat refund direkam |
| `excessRefundedBy` | userId Finance yang record refund |


---

## 5. Finance manual

You're the final gate on money out — approvals for every expense, and the
one who marks bills paid.

### 5.1 Your dashboard

- **Pending approvals** — items waiting on Finance (includes budgets,
  expenses, cash advances)
- **Cash out this month** — realized expense sum, current month
- **YTD expense** — realized sum, current fiscal year
- **Outstanding cash advances** — sum of disbursed-not-settled (Phase 2b)
- **Advances ready to disburse** — approved-but-not-disbursed
- **Advances ready for settlement** — settlement submitted, awaiting Finance finalize
- **Expense by category** donut
- **Pending expenses** table
- **Outstanding cash advances** table with overdue flag

### 5.2 Approving a budget

1. Sidebar → **Approvals** → filter to *Budget*
2. Open → review line items (MAs), totals, over-contract flag
3. **Approve** or **Reject with reason**

If total ≥ IDR 50 M the chain forwards to Director after your approval.

### 5.3 Approving an expense

Every expense passes through Finance. The routing:

| Amount | Chain |
|---|---|
| < IDR 5 M | Finance only |
| IDR 5–50 M | PM → **Finance** |
| ≥ IDR 50 M | PM → **Finance** → Director |

Check on the expense detail:
- **Project** and **MA** — is it the right budget bucket?
- **Attachment thumbnail** — click to open the receipt in Drive. Only PDFs
  and images are accepted at upload time; if you see anything else, that's
  a bug — report it.
- **Overspend banner** — soft warning if this expense pushes the MA over
  planned. Approve if authorized, reject otherwise.

### 5.4 Marking Paid

After the full approval chain completes, the expense goes to `Approved`.
**Only Finance can mark it Paid**:

1. Open the expense → **Mark paid** button.
2. Choose payment method (bank transfer, cash, card).
3. Optional payment reference (bank transaction ID).
4. Save.

The moment you mark Paid:
- Expense status → `Paid`
- The realized total on the MA's budget line updates
- The requester gets a notification

### 5.5 Rejecting

Rejects always require a reason (≥ 3 chars). The reason is stored in the
audit trail and shown on the frozen approvalChain view. The requester can
edit and resubmit.

### 5.6 Cash advances (Phase 2b)

Cash advances are money you hand out **before** receipts exist. Every
advance passes through Finance twice: once at approval, once at
settlement.

#### 5.6.1 Approving an advance

Sidebar → **Approvals** → filter *Cash advance*. Same thresholds as in
§ 4.7 (PM 2 M / Director 20 M) apply, only Finance is always in the
chain. Approve or reject with a reason — the requester + PM are notified.

#### 5.6.2 Disbursing

After the chain approves the advance, its status is `Approved` and it
shows a **Disburse** button in its detail page:

1. Choose payment method (Transfer / Cash / CorporateCard).
2. Optional payment reference (bank transaction ID).
3. Optional actual disbursement date.
4. Save.

The advance goes to `Disbursed`, `BudgetDetails.outstandingAdvanceAmount`
for the MA is bumped by the advance amount, and the requester is
notified. Do **not** disburse cash outside the app and skip this step —
the MA outstanding accounting depends on it.

#### 5.6.3 Finalizing settlement

When the requester submits their receipts the advance goes to
`PendingSettlement`. Open the detail:

- **Actual amount** vs **advance amount** — the delta is highlighted.
- **Receipts** — verify PDFs / images.
- Click **Finalize settlement**.

Three post-finalize outcomes:
| Case | System behavior |
|---|---|
| actual = advance | Status → `Settled`; MA outstanding −amount; MA realized +amount. |
| actual < advance | Status → `Settled`; `settlementExcessAmount` recorded for physical return; MA realized += actual. |
| actual > advance | Status → `Settled`; a new **Expense** is auto-drafted for the overage (linked via `linkedExpenseId`). The employee submits that reimbursement expense through the normal expense flow. |

#### 5.6.4 Overdue

Advances past their `expectedSettlementDate` but still `Disbursed` get a
daily reminder to the requester and project PMs, and appear in your
"Outstanding cash advances" table with an overdue badge. Chase these to
close the loop.

### 5.7 Project issues visibility (Phase 2c)

Finance has read-only access to all issues (`issue.read` scope=all). This
is intentional — if a critical issue is likely to blow a project's budget
you'll want to see it *before* the change-request expense arrives at your
inbox. Sidebar → **Issues**, filter by "escalated only" to focus on the
ones that already jumped the SLA.

### 5.8 Petty cash (Phase 2d)

Petty cash is a **standing float** you hand to a designated custodian
(site supervisor, front-desk employee) so they can pay small,
out-of-band expenses on the spot. It sits between full-blown Expense
approvals (multi-step, PM/Director involved) and Cash Advance (money
handed out for a specific trip). Two people own the workflow: the
**custodian** operates the float; **Finance** governs it.

#### 5.8.1 Opening a fund

Sidebar → **Petty cash** → **Open fund**. Only Finance and Admin see
this button.

1. **Name** — human-readable label, e.g. "Sinar Jaya Site Petty Cash".
2. **Custodian** — the user who will physically hold the cash.
3. **Project** — optional. Leave blank for a general HQ float; set it
   to scope the fund to a specific project (spends then also realize
   against that project's budget on Post).
4. **Opening balance** — how much cash you're seeding.
5. **Replenishment threshold** — the app defaults to 30% of opening;
   raise it if you want earlier top-up nudges.
6. **Notes** — optional.

The system enforces **one Active fund per (custodian, project)** pair —
if the same person needs two funds, use two different projects (or one
project + one HQ fund).

#### 5.8.2 Approving entries

Custodians file entries as they spend. Two flows:

- **Under IDR 500K** (configurable via `Config.APPROVAL.PETTY_CASH_APPROVAL_THRESHOLD`):
  auto-approved on Submit; you'll see them in the "Approved awaiting
  Post" queue. Nothing needed unless you want to audit them.
- **IDR 500K – IDR 5M**: shows up in your Approvals inbox filtered
  by *Petty cash*. Verify receipt (required for spends > IDR 100K),
  approve or reject with a reason (5–500 chars).
- **> IDR 5M** — hard-blocked at Submit; the custodian must route
  those through the normal Expense workflow instead. This is by
  design — petty cash is for small stuff.

#### 5.8.3 Posting entries

Approving is only the second-to-last step. **Posting** is when the
money actually moves the ledger. Either you post (via the Approvals
inbox → the fund detail → **Post**) or the custodian posts from their
end. On Post:

- Fund `currentBalance` moves atomically by the signed amount.
- If the fund is project-linked and the entry is a Spend, the
  target `BudgetDetails.realizedAmount` line also increases.
- Entry gets a `balanceAfter` snapshot and is immutable.

To reverse a mistakenly Posted entry, create a new **Adjustment**
entry against the same fund with the opposite sign — do not delete.

#### 5.8.4 Replenishment

When a fund's balance drops below its threshold, custodian + Finance
get a **PETTY_CASH_REPLENISH_NEEDED** notification (daily sweep,
idempotent). Two ways to top up:

- **Recommended**: custodian files a **Replenishment** entry for the
  amount you handed them; you approve + post it. The ledger stays
  clean and the top-up appears in the fund history.
- **Alternative**: hand cash without an entry — but then the recon
  variance will flag the gap and you'll have to explain it. Don't.

#### 5.8.5 Reconciliation

Every fund needs an **Approved** reconciliation within
`Config.PETTY_CASH.RECON_OVERDUE_DAYS` (default 30 days). Overdue funds
raise `PETTY_CASH_RECON_OVERDUE` to custodian + Finance.

Custodians draft the recon (they know the physical count); Finance
approves. On Approve:

- Fund's `lastReconciledAt` is updated.
- If `|variance| > Config.PETTY_CASH.VARIANCE_TOLERANCE` (default IDR
  5,000), an **Adjustment** entry is auto-posted to align the ledger
  with the physical count.

If the variance is unexplained, **reject** the recon — that forces
the custodian to investigate rather than paper over the gap.

#### 5.8.6 Closing a fund

When a project ends or a custodian leaves, close the fund:

1. Custodian returns any remaining cash physically to Finance.
2. Finance posts a Spend (or Adjustment) that brings `currentBalance`
   to zero.
3. Approve the final reconciliation.
4. Click **Close fund** (reason required).

Closing is terminal — the fund becomes read-only.

### 5.9 Budget requests (Phase 2e)

Budget requests are formal, audit-trailed changes to an *already
Approved* budget — Increase, Decrease, or Transfer against a specific
MA line. Finance is always in the chain, so every mid-cycle move
crosses your desk.

**Reviewing.** Sidebar → **Approvals** → filter *Budget request*, or
open **Budget requests** and turn on "Awaiting me". For each row:

- Confirm the **type** matches the intent — Transfer keeps
  `Budget.totalPlanned` flat, Increase/Decrease shift it;
- Sanity check the **projected planned figure** against what the
  project can actually realize this cycle;
- If the row has a **`MA_OVER_PLAN_HISTORY`** warning, that MA has
  already been Increased ≥ 2× this cycle — flag to the PM that a
  re-plan may be healthier than another patch;
- Reject with a clear reason on anything vague or unjustified.

**Once you approve.** The chain either advances to Director (for ≥
IDR 50 M) or, if you were the final step, immediately Applies the
delta to the underlying MA line and (for Increase/Decrease) rolls it
up to the budget header. If the Apply fails (e.g. someone raced the
budget into a non-Approved state), the row parks in `Approved` and
you retry from the detail view once the block is cleared.

### 5.10 Reports (Phase 2f)

**Sidebar → Reports** opens a single-page picker with six built-in
reports (list is scoped by your permissions):

| Report | What it shows | Common use |
|---|---|---|
| Budget vs Actual | Planned / Realized / Outstanding / Remaining per MA line for one project × fiscal year, with utilisation % and totals | Monthly close, quarterly Director review |
| Expense Register | Every expense in a date range with vendor, MA, requester, amount, status | Tax filings, audit prep |
| Cash Advance Register | CAs with disbursement, expected/actual settlement, variance | Chase-list for un-settled advances |
| Petty Cash Statement | Opening → posted entries → closing balance for a specific fund and period | Custodian month-end statement, audit trail |
| Project Portfolio | Snapshot of all visible projects with client, PM, status, contract, budget health, progress % | Director monthly portfolio review |
| Budget Request Register | All mid-cycle revisions in a period: type, source/target MA, before → after | Audit trail of budget changes |

**Workflow for any report**:

1. Pick the report on the left → the parameter form appears on the
   right.
2. Set the parameters (project, date range, fund, etc.). Reports with a
   date range default to the last 30 days.
3. Click **Preview** to render the exact table + totals on-screen.
4. Click **PDF**, **XLSX**, or **CSV** to export. The file is saved
   under Google Drive `<ERP root>/reports/<YYYY>-<MM>/` and is
   automatically link-shared so you can forward it. CSV additionally
   triggers a browser download.
5. **Recent exports** shows the last ~10 files you generated in this
   session with quick "Open" buttons.

**Deep-links from other pages**:
- Budget detail (Approved only) → "Budget vs Actual" button opens the
  BvA report pre-filled with that project + fiscal year.
- Expense list → "Export register" opens the Expense Register.
- Cash Advance list → "Export register" opens the Cash Advance
  Register.
- Petty Cash fund detail → "Statement" opens the Petty Cash Statement
  pre-filled with that fund and the last 30 days.

**Caps to be aware of**:
- Any report with > 5,000 rows is rejected before rendering — tighten
  the date range or add filters. The error message tells you the row
  count.
- Date-range reports reject spans > 366 days.
- Exports are auto-deleted from Drive after 30 days (`Config.REPORT.RETENTION_DAYS`);
  save a copy yourself if you need long-term retention.

### 5.11 Advanced filters and saved views (Phase 2g)

Finance lives in the Expenses / Cash Advances / Budget Requests lists,
so the **Advanced filter** button is designed for you:

- Save **"Awaiting Finance"** (`status = PendingFinance`) as your
  default on both Expenses and Cash Advances — the list opens
  pre-filtered every time.
- Save **"Overdue > 30 days"** for chasing outstanding CAs (`status =
  Disbursed` AND `expectedSettlementDate < today` — the built-in
  Overdue toggle covers the common case, but the advanced filter lets
  you tune the threshold).
- Save **"Paid this month"** for reconciliation with the bank
  statement.
- Save **"MA code starts with SAL"** to slice by category prefix
  without adding a category filter.

Filters combine (AND) with the built-in quick filters (project /
status / date range), so you can layer them without losing the simple
controls. Only you see the filters you create.

### 5.12 Bulk import for financial data (Phase 2h)

Finance can bulk-import three resources: **Budget line items**,
**Expenses**, and **Petty Cash entries**. All three land as Draft/Editable
rows so the normal approval chain still applies — the importer only saves
you the click work.

**Budget line items** (per-group import)

1. Sidebar → **Bulk import** → pick **Budget line items**.
2. Each CSV represents ONE budget grid: one project + one fiscal year,
   with N line items. The whole grid is replaced on import.
3. The parent budget must be in **Draft** or **Revised** status. To bulk-
   edit an Approved budget's line items, use **Budget Requests** instead.
4. MA codes can be left blank — the server auto-assigns
   (`MA-01`, `MA-02`, …) stably per (project, category).
5. Category codes must exist (Settings → Budget Categories).

**Expenses** (per-row import)

1. Sidebar → **Bulk import** → pick **Expenses**.
2. Each row is one expense. Required references: `projectNumber` +
   `fiscalYear` + `maCode` — the trio resolves to the target BudgetDetail.
3. Imported expenses land in **Draft** with the importer as requester.
   Submit them through the normal Expense list (bulk multi-select or
   individually) so the approval chain fires normally.
4. Receipt attachments cannot be imported via CSV — attach them from
   the expense detail page after import.

**Petty Cash entries** (per-row import)

1. Sidebar → **Bulk import** → pick **Petty Cash entries**.
2. `fundNumber` must reference an **Active** fund.
3. Type = `Spend` / `Replenishment` / `Adjustment`. For Adjustment, also
   supply `signedAmount` (positive or negative). For Spend and
   Replenishment, the sign is derived automatically.
4. Budget triad is optional: either supply `projectNumber` + `fiscalYear` +
   `maCode` together (for project-linked spend) or leave all three blank.
5. Entries land in **Draft**. Submit them through the normal Petty Cash
   flow so the balance moves only on Post.

Always run a **Dry-run preview** first — the preview shows how many rows
will succeed and lists every failing row with a per-cell error message.
Fix the file and re-upload until the preview is clean before clicking
Run import.

### 5.13 Google Calendar sync (Phase 2i)

Finance doesn't own projects, so you don't trigger calendar syncs
directly. But you have **read access** to the sync dashboard for
audit purposes:

- Sidebar → **Calendar sync** — see how many project + milestone
  events the ERP has pushed, plus any Failed rows.
- If a project has budget events that look wrong (dates don't match
  the fiscal year, description missing the approved contract value),
  the fix is on the **project side** — ask the PM/OM to update the
  project, and the event will re-sync automatically.
- Finance is NOT invited as an attendee by default. If you want the
  project schedule on your personal calendar, ask Admin to share the
  org calendar with you on the Google Calendar side.

### 5.14 Dark mode (Phase 2j)

Two themes plus Auto (follow OS) — pick whichever is easier on your
eyes during long ledger sessions. Toggle from the navbar icon or
from Preferences → Appearance.

**Financial reports print in light** regardless of your on-screen
theme, so exported PDFs for external auditors always look the same.
That's `@media print` overriding the runtime theme; nothing you need
to configure.

### 5.15 Timesheets (Phase 3a)

You have **read access** to every timesheet in the org. Sidebar →
Timesheets. Use filters to narrow by employee, week, or status.

You do NOT approve or reject timesheets — that's PM / OM. Your
purpose in this module is capacity planning + invoicing prep:

- **Dashboard → "Billable hours · this week"** — sum of Approved
  or Locked timesheets' billable hours for the current Monday.
- **Dashboard → "Billable hours" chart** — per-day bar chart across
  the current week. Numbers are Approved-only so they don't shift
  as new submissions come in.
- When invoicing goes live (Phase 3b), billable-timesheet hours
  will be the primary driver for time-based line items.

If a project's billable hours look wrong, ask the PM to review the
approved timesheets for that week — you can't unlock or edit
retroactively.

---

## 6. Employee manual

You track your own assignments, submit reimbursement expenses, and
generally use the app more read-only than mutating.

### 6.1 Your dashboard

- **My active assignments** — count and detail table
- **My utilization** — allocation % across the current period
- **My pending expenses** — expenses you submitted that aren't yet Paid

### 6.2 Viewing your assignments

Sidebar → **Assignments** shows only assignments where you are the
employee. You cannot create or modify assignments — ask your PM. When an
assignment nears its `endDate` (7 days out and again on the day-of), you
get an in-app + email reminder.

### 6.3 Submitting an expense (reimbursement)

1. Sidebar → **Expenses** → **New**
2. Pick a project you're assigned to (only your projects appear).
3. Pick the **MA** (budget line) — the dropdown shows approved budget
   lines with their remaining balance.
4. Enter amount, date, description, vendor.
5. **Attach receipt** — PDF or image only, up to 50 MB per file, up to 20
   files per expense.
6. Click **Submit**.

The chain advances automatically based on amount and returns to you as
each step completes.

### 6.4 Requesting a cash advance (Phase 2b)

Use cash advances when you need money **before** you spend — for
example travel, on-site purchases, or supplier down-payments. If you
already paid out of pocket, submit a normal Expense (§ 6.3) instead.

1. Sidebar → **Cash advances** → **New**.
2. Pick a project you're assigned to.
3. Pick the **MA** — the dropdown shows approved budget lines with
   remaining balance **and current outstanding advances** on the line.
4. Enter amount, purpose (≥ 5 chars), and `expectedSettlementDate`
   (when you plan to return with receipts — must not be in the past).
5. **Submit**.

The approval chain runs automatically:

| Amount | Chain |
|---|---|
| < IDR 2 M | Finance only |
| IDR 2 – 20 M | PM → Finance |
| ≥ IDR 20 M | PM → Finance → Director |

You'll get notifications as each step advances.

Once Finance disburses, the advance shows `Disbursed`. You now owe the
company receipts by `expectedSettlementDate`.

#### 6.4.1 Submitting settlement

When you're back with receipts:

1. Open your advance → **Attach receipts** (PDF or image, up to 20).
2. Click **Submit settlement**.
3. Enter your **actual amount spent** (from receipts total).
4. Save.

The advance goes to `PendingSettlement` for Finance to finalize.

- If your actual ≤ advance, you return the surplus in cash to Finance
  (they'll reconcile physically; the app records the amount).
- If your actual > advance, the app **auto-drafts a reimbursement
  Expense** for the difference and links it to the advance. Sidebar →
  **Expenses** → find the draft → review + **Submit**; it runs through
  the normal expense chain.

#### 6.4.2 Overdue

If your `expectedSettlementDate` passes and you haven't submitted
settlement, you'll get a daily reminder (in-app + email if you have
approval emails on). Your PM and Finance also see it in their overdue
list — close it out to avoid nagging.

### 6.5 Reporting project issues (Phase 2c + escalation ladder in 3h)

Anything that blocks or threatens work — a bug in a deliverable, a
supplier delay, a risk you've spotted, or a change request from the
client — belongs in **Issues**, not chat.

1. Sidebar → **Issues** → **New issue**.
2. Pick the **Project** (only projects you're assigned to appear).
3. Optional: pick a **Milestone** to link this issue to a specific
   deliverable — the milestone detail will surface a "related issues"
   badge.
4. Fill in **Title** (≥ 3 chars) and **Description** (≥ 10 chars).
5. Set **Category** (Bug / Blocker / Risk / Change request /
   Documentation / Other) and **Priority** (Low / Medium / High /
   Critical).
6. Set **Risk level** (Low / Medium / High) if it's a risk item.
7. Optional: attach screenshots or logs (PDF / image, up to 20).
8. **Assign to** — the dropdown is filtered to just the people you
   can escalate to:
   - As an EMPLOYEE, you see only the **Supervisor** (and PM) on
     this project — the escalation ladder will walk it up if needed.
   - Leave it unassigned only if the project has no supervisor —
     the sweep will still promote it up the ladder.
9. Save.

**Auto-escalation ladder (Phase 3h).** Once the issue is assigned,
the system tracks a business-hours deadline based on priority:

| Priority | SLA (business hours) |
|:---|:---|
| Critical | 1h |
| High | 4h |
| Medium | 8h (1 business day) |
| Low | 24h (3 business days) |

Business hours = Monday–Friday 08:00–17:00 Asia/Jakarta; weekend and
after-hours pause the clock. If the assignee doesn't move the issue
out of **Open** before the deadline, the sweep worker (every 15 min)
reassigns one rung up the ladder:

```
Supervisor  →  PM  →  OM  →  Director
```

Each hop clears the deadline again with the same priority-based SLA
until the issue is picked up (**Start work** → `InProgress`) or
reaches Director (terminal — no further auto-escalation, but the
`escalated` flag stays true so it stands out in the Issues list).

**After you filed it:**
- If someone else resolves it, the issue shows up on your dashboard
  under "resolved awaiting my verify". Open it, confirm the fix is
  good, then click **Close**.
- If the fix regressed, click **Reopen** (reason required, ≥ 5 chars).
- If it was assigned to you, click **Start work** to move it into
  `InProgress`, then **Resolve** when the fix is done (resolution
  ≥ 10 chars).

### 6.6 Petty cash — you're a custodian (Phase 2d)

If Finance designated you as the **custodian** of a petty-cash fund
(site supervisor, front-desk owner, etc.), the **Petty cash** module
appears in your sidebar. If you don't see it, you're not on any fund.

#### 6.6.1 Your dashboard cards

- **Petty cash I hold** — sum of `currentBalance` across every fund
  where you're the custodian.
- **Funds I hold** — one row per fund with balance vs. threshold and a
  quick link to the fund detail.

#### 6.6.2 Filing an entry (spend)

You paid for something out of the fund. File it **the same day** so
the ledger stays honest.

1. Sidebar → **Petty cash** → **Entries** tab → **New entry**.
2. Fund → pick the fund the money came from.
3. Type → **Spend**.
4. Amount, entry date, description (5–500 chars), vendor.
5. If the fund is **project-linked**: pick the MA (budget line) —
   dropdown shows approved lines with remaining balance.
6. **Attach receipt** — PDF or image. Required for spends
   over IDR 100K; without one you cannot Submit.
7. **Save Draft** while you gather info, or **Submit** to send it to
   Finance.

Rules to know:
- **Hard cap IDR 5M** per Spend entry. Larger items go through the
  regular Expense workflow, not petty cash.
- Spends **under IDR 500K** auto-approve on Submit (Finance still
  reviews the audit trail, but you don't wait).
- Spends **IDR 500K – 5M** wait for Finance approval.

#### 6.6.3 Posting

Approved doesn't yet touch the balance — **Posting** does. Depending
on how your Finance team works, either you post yourself (from the
entry detail → **Post**) or they do. Post is irreversible: reversing
a mistake means filing an **Adjustment** entry with the opposite
sign, not deleting.

After Post, the entry gets a `balanceAfter` snapshot and the fund
balance moves accordingly.

#### 6.6.4 Replenishment (topping up)

When the fund runs low, you'll get an in-app + email
**PETTY_CASH_REPLENISH_NEEDED** notification (Finance gets one too).
Ask Finance for cash; when they hand it over, file a
**Replenishment** entry:

1. **New entry** → Type = **Replenishment**.
2. Amount = what Finance handed you.
3. Description = what date/why (e.g. "Weekly top-up from Ekaputri").
4. Submit → Approve → Post; balance goes back up.

Don't just take cash without an entry — the next reconciliation
variance will surface it and you'll have to explain.

#### 6.6.5 Reconciliation (monthly count)

Every fund needs a monthly reconciliation. Fund detail →
**Reconciliations** tab → **New reconciliation**.

1. **Period start / end** — usually the calendar month.
2. **Physical balance** — count the actual cash in your tin/wallet.
   The system shows you the ledger balance for the period; enter
   what's physically there.
3. **Variance reason** — required whenever physical ≠ ledger by more
   than IDR 5,000 (tolerance is configurable).
4. Submit.

Finance reviews and either **approves** (fund's
`lastReconciledAt` updates; if variance > tolerance an Adjustment
entry auto-posts to align the ledger) or **rejects** (fix, then
resubmit).

If you skip a month, the app will nag you daily via
`PETTY_CASH_RECON_OVERDUE` — and Finance too.

### 6.7 Raising a budget request (Phase 2e)

If a project's Approved budget doesn't match reality anymore — a
category needs more room, a category has slack you'd like to move,
or a category can be trimmed — the formal path is a **Budget
request**, not editing the budget directly (which locks after
approval).

1. Sidebar → **Budget requests** → **New**.
2. Pick a project (only those with an *Approved* budget appear).
3. Choose the type:
   - **Increase** — add money to one MA;
   - **Decrease** — take money out of one MA (cannot go below the MA's
     `realized + outstanding`);
   - **Transfer** — move money from one MA to another on the same
     budget (net-zero for the budget).
4. Pick the source MA. For Transfer, also pick a target MA (same
   budget, different MA).
5. Enter the amount and a real justification (≥ 15 chars). Reference
   change orders, scope changes, or the ticket that triggered the ask
   — a vague reason is the fastest way to a reject.
6. The **Projected impact** banner shows the new planned figure. If it
   goes red, the number would push the MA below realized+outstanding
   and Finance will reject; adjust before you submit.
7. Save as Draft first, review, then **Submit for approval**.

You'll get bell + email pings for every step (`_STEP_PENDING`,
`_APPROVED`, `_REJECTED`, `_APPLIED`). If it's rejected you can
click **Revise & reopen** to send it back to Draft, edit, and
resubmit.

### 6.8 Editing / resubmitting

If your expense **or cash advance** is `Rejected`:
1. Sidebar → **Expenses** / **Cash advances** → find the row → open
2. Read the rejection reason (top of the detail)
3. **Edit** the fields that were wrong (or attach a better receipt)
4. **Resubmit** — the chain starts over

### 6.9 Reports of your own activity (Phase 2f)

**Sidebar → Reports** gives you three reports scoped to your own
records:

- **Expense Register** — download all your expense submissions in a
  date range. Useful when you need a printable statement.
- **Cash Advance Register** — same idea for CAs, showing settlement
  status and any outstanding advances you still need to close.
- **Petty Cash Statement** — if you're a custodian, pick your fund
  and a date range to get an opening → posted entries → closing
  statement suitable for month-end.

Files land in Google Drive under `<ERP root>/reports/` — CSV also
downloads directly through your browser.

### 6.10 Advanced filters and saved views (Phase 2g)

Every list you can see has an **Advanced filter** button above the
table. Common employee uses:

- **My drafts** — one of the built-in starter filters. Applies
  `status = Draft`. Set it as default on the Expenses list and land
  straight on your unfinished submissions.
- **My paid expenses this year** — save
  `status = Paid` AND `expenseDate in the THIS_YEAR` on Expenses;
  handy for tax filings.
- **My unsettled CAs** — save `status in [Disbursed, PendingSettlement]`
  on Cash Advances so you don't lose track of open advances.

Click **Advanced filter**, build the query, and either **Apply once**
(one-off) or **Save & apply** with a name to keep it in your **Saved
filters** drawer. Filters are private — nobody else sees the ones you
create.

### 6.11 Notifications

The bell (top-right) shows updates on:
- Your expenses moving through approval / rejection / payment
- Your assignments ending soon
- Milestones on your projects (nice-to-know, not action items)
- Issues assigned to you, resolved on your reported items, or escalated
  on your projects (Phase 2c)
- Petty cash: your entries moving through Approve / Reject / Post,
  and low-balance / overdue-recon reminders when you're a custodian
  (Phase 2d)

Turn off email delivery per category under **Preferences** (user menu →
Preferences).

### 6.12 Google Calendar sync (Phase 2i)

If you're assigned to a project as a Project Manager or Operations
Manager, the ERP automatically adds you as an attendee on that
project's calendar event plus every milestone under it. The events
appear on your personal Google Calendar with the org-configured
popup reminders.

You have read-only access to the sync dashboard (Sidebar → Calendar
sync) to see which of your projects have events on the calendar. You
cannot manually trigger syncs; if an event looks wrong, ping the
project's PM or your OM.

**Adding your own reminders.** Google Calendar treats invitations as
copies — you can add your OWN popup reminders on the invitation on
your calendar, and those will NOT be overwritten when the ERP
reconciles. Only the event body (title / date / description / other
attendees) is server-authoritative.

### 6.13 Dark mode (Phase 2j)

The ERP ships with a light theme and a dark theme, plus an "Auto"
mode that follows your operating system.

**Toggling.** Look for the sun / moon / auto icon in the top-right of
the navbar, just before the notification bell. Click it to cycle
through Light → Dark → Auto. The icon and tooltip always show which
mode you've chosen — even in Auto mode you'll see the
`brightness_auto` badge so you know the app is deferring to your OS.

**Preferences page.** Sidebar user menu → **Preferences** → scroll
to the "Appearance" card. Three radios give the same three options,
plus a longer description of each.

**How it's saved.** Your choice is stored both on this browser
(so the theme applies before the app finishes loading — no flash of
the wrong colour) and against your ERP account (so the same theme
follows you to any other browser or device on the next login).

**Printing.** Reports and any other pages you print automatically
switch to the light palette on paper. Dark PDFs are almost never
readable, so we override the theme for `@media print` regardless of
what you've chosen on screen. You don't need to toggle back to
light before printing.

**Accessibility.** Both themes are tuned to WCAG AA contrast for
body text and muted labels. If you find any surface uncomfortable to
read, tell your PM or OM so we can adjust the palette in a future
release.

### 6.14 Timesheets (Phase 3a)

Log your weekly hours by project + milestone. Your PM (or OM)
approves. Approved hours feed capacity planning and — once
invoicing goes live — client billing.

**Weekly rhythm.**
1. Sidebar → **Timesheets** → click **"My current week"** to open
   the weekly grid for Monday-to-Sunday.
2. For each project you worked on, add a row with the project
   (and optional milestone), then enter hours per day. Rows can
   be duplicated per milestone if you split time within one
   project. Internal / overhead work uses the "Internal" project
   option.
3. Untick the **Billable** checkbox for admin work, internal
   meetings, or anything you shouldn't bill a client for. The
   default is Billable-on for external projects.
4. Click **Save draft** any time — as often as you like.
5. Click **Submit for approval** before end-of-day Friday. Your
   PM (or OM if no project entries) gets notified.
6. If your PM rejects, you'll see a red banner with the reason.
   Edit the grid and re-submit. The state machine resets to
   Draft automatically when you edit a Rejected week.

**Rules the server enforces.**
- Hours in 0.25-step increments (15-minute grid).
- Max 24 hours per day across all entries. The day-total row
  turns red if you exceed it and Save refuses.
- Weeks must start on Monday. The client hides the switcher on
  saved weeks so you can't accidentally scramble a submitted grid.
- Empty timesheets can't be submitted — add at least one entry.

**Friday nag.** If it's Friday 15:00 and your timesheet is still in
Draft, you'll get an in-app + email reminder. Turn the email off
under Preferences → Notifications → **Timesheets** if you don't
want the extra channel — the in-app bell keeps working.

**Approved / Locked.** Once approved you cannot edit; ask your PM
to reject if something needs to change. Once your OM Locks the
week (usually as part of month-end close), no further changes are
allowed at all — even a reject-approve loop is off the table.

**Printing.** The grid prints on paper as a normal timesheet.
Reports → Export can also produce a PDF (in future phases).

**Common issues.**
- **"Submit button greyed out"** — Your grid is empty. Add at
  least one entry.
- **"Cap exceeded on 2026-08-04"** — Total hours on that day
  exceed 24 across all projects. Trim before saving.
- **"You cannot approve this timesheet"** — You're trying to
  approve someone else's week and you're not a PM on any project
  they touched. Route it through your OM.

---

## 7. Troubleshooting & FAQ

### 7.1 "Session expired or invalid" and I just logged in

Your session token is fine for 8 hours of activity, but a **password
change on another device** kills every session for your account. Log in
again.

### 7.2 A file I attached won't upload

The upload validator only accepts:
- PDF (`application/pdf`)
- Any image (`image/*` — jpeg, png, gif, webp, heic, …)

Anything else (Word docs, ZIPs, executables) is rejected before hitting
Drive. Convert to PDF and try again.

Size cap: 50 MB per file, 30 MB per base64 upload payload. If you have a
larger scan, compress it first.

### 7.3 My expense is stuck at PendingPM

The chain waits on the human at the current step. Ping your PM directly.
The system does not auto-escalate today (Phase 2 backlog).

### 7.4 I don't see a project I should see

Check with Admin that you have an active **assignment** to that project.
Employees see only projects where they are on the roster.

### 7.5 The bell says I have 5 unread but the dropdown is empty

That's usually a stale badge. Click **Mark all read** or reload the page.
If it persists, ping [support](mailto:bontih.haryanto@gmail.com).

### 7.6 I want to change my email

Ask Admin. Emails are stable identifiers (they feed the audit trail) and
are not self-serviceable in Phase 1.

### 7.7 Feedback / bugs

Send a message to [bontih.haryanto@gmail.com](mailto:bontih.haryanto@gmail.com)
with:
- What you were trying to do
- What actually happened (screenshot ideal)
- Approximate date/time so we can find the right audit-log rows

We track feedback in the UAT tracking sheet (see `docs/10-uat-template.md`)
during the UAT period.
