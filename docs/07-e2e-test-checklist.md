# Doc 07 — End-to-End Test Checklist

**Purpose.** A manual, reproducible walkthrough that exercises every
production-critical flow across all four business roles. Run it before every
release, after every major schema change, and once from scratch on a fresh
spreadsheet before UAT with real users.

**Convention.**
- ✅ Expected: what a passing run looks like.
- ⚠️ Watch for: soft-warning surfaces that should show but NOT block.
- 🔒 Security invariant: an outcome that MUST NOT be reachable — record any
  breach as a P0.

**Test data.** Assumes `seedAll()` has been run so demo employees, clients,
projects, budgets, and users exist. Demo login credentials are documented
in `SETUP.md` § "Demo login accounts".

---

## 0. Pre-flight

### 0.1 Fresh install (only when validating install script)
| # | Step | ✅ Expected |
|---|---|---|
| 0.1.1 | Run `OnInstall.setupSpreadsheet()` in a blank project | 18 sheets created; ID printed to Logs |
| 0.1.2 | Paste ID into `Config.SPREADSHEET_ID`, re-push, run `OnInstall.setupDriveRoot()` | Drive folder ID printed |
| 0.1.3 | Set Script Property `PASSWORD_PEPPER` (any 32+ char random) | No warning on next call |
| 0.1.4 | Run `OnInstall.seedAll()` | Roles, permissions, departments, positions, categories, admin user seeded |
| 0.1.5 | Run `SeedDemoData.seedAll()` | ≥ 8 employees, 4 clients, 5 projects, 2 budgets, ≥ 9 expenses, 8 demo users created |
| 0.1.6 | Deploy Web App (Execute as: Me, Access: Anyone in domain) | URL loads login screen |

### 0.2 Recurring triggers
| # | Step | ✅ Expected |
|---|---|---|
| 0.2.1 | Run `installNotificationTriggers()` | 2 triggers appear (hourly email queue, daily reminders) |
| 0.2.2 | Run `installBackupTrigger()` | 1 trigger appears (daily backup at ~02:00) |

---

## 1. Authentication

### 1.1 Login (happy path)
| # | Step | ✅ Expected |
|---|---|---|
| 1.1.1 | Load Web App URL | Login screen renders; navbar hidden |
| 1.1.2 | Enter admin email + temp password | Redirect to `/dashboard`; navbar shows role badge |
| 1.1.3 | Reload page | Session persists (URL preserves route); no re-login |

### 1.2 Login failure & lockout
| # | Step | ✅ Expected |
|---|---|---|
| 1.2.1 | Login with wrong password | Toast "Invalid credentials"; failed count increments |
| 1.2.2 | Repeat 5× consecutively | 6th attempt shows "Account locked"; row.status = `Locked` |
| 1.2.3 | Admin flips row.status back to `Active` | User can log in again |
| 1.2.4 | 🔒 Try to log in with the wrong password using the correct email casing changed | Still fails; email compare is case-insensitive but password compare is exact |

### 1.3 Change password
| # | Step | ✅ Expected |
|---|---|---|
| 1.3.1 | Navbar → user menu → Change password | Modal opens |
| 1.3.2 | Submit with weak password (< 8, no symbol) | Inline error listing all violations |
| 1.3.3 | Submit with mismatched confirm | "Passwords don't match" |
| 1.3.4 | Submit valid new password | Toast success; session terminates; login screen shown |
| 1.3.5 | Log in with new password | Success |
| 1.3.6 | 🔒 Try old password | Fails |

### 1.4 Forgot / reset password
| # | Step | ✅ Expected |
|---|---|---|
| 1.4.1 | Login → "Forgot password"; submit admin email | Toast "If the email exists, a reset link was sent"; no leak of user existence |
| 1.4.2 | Check inbox | Reset email arrives with link containing `?token=...&email=...` |
| 1.4.3 | Click link → new-password form | Form renders pre-filled with email |
| 1.4.4 | Submit new password | Toast success; redirect to login |
| 1.4.5 | 🔒 Click same reset link again | "Invalid or expired token" — single-use enforced |
| 1.4.6 | Forgot for unknown email | Same generic "If the email exists…" (no enumeration) |

### 1.5 Session lifecycle
| # | Step | ✅ Expected |
|---|---|---|
| 1.5.1 | Log in; wait > `SESSION_IDLE_MINUTES` idle | Next RPC returns 401-style envelope; UI redirects to login |
| 1.5.2 | Logout via user menu | Session token removed; next RPC returns 401 |
| 1.5.3 | 🔒 Manually delete session row, replay old token | Rejected |

---

## 2. Master Data (Admin only)

### 2.1 Departments
| # | Step | ✅ Expected |
|---|---|---|
| 2.1.1 | Settings → Departments → create "R&D" | Row appears; audit log entry |
| 2.1.2 | Update code with duplicate value | Validation error, no write |
| 2.1.3 | Soft-delete a department in use by ≥ 1 employee | Blocked with descriptive error |

### 2.2 Positions
| # | Step | ✅ Expected |
|---|---|---|
| 2.2.1 | Settings → Positions → create with min/max salary swapped | Validation error |
| 2.2.2 | Create valid position | Row appears |
| 2.2.3 | Soft-delete an in-use position | Blocked |

### 2.3 Budget categories
| # | Step | ✅ Expected |
|---|---|---|
| 2.3.1 | Settings → Categories → create "R&D-EXPERIMENT" | Row appears with unique code |
| 2.3.2 | Duplicate code | Validation error |

---

## 3. Employee CRUD (Admin)

| # | Step | ✅ Expected |
|---|---|---|
| 3.1 | Employees → New → fill required fields, save | Redirects to list; new row on top |
| 3.2 | Same form with duplicate email | Validation error before write |
| 3.3 | Update phone + address | ⚠️ Toast success; audit log shows old vs new |
| 3.4 | Filter by department + status | List filters correctly; No. column re-indexes |
| 3.5 | Empty-state after over-filtering | "No matches" empty state with filter-off icon |
| 3.6 | Soft delete an employee with an active assignment | Blocked with descriptive error |
| 3.7 | Soft delete an idle employee | Row disappears from default view; still queryable with `includeDeleted=true` |
| 3.8 | 🔒 As non-Admin user, POST `employee.create` via console | Response `PERMISSION_DENIED` |

---

## 4. Client + Project + Milestone

### 4.1 Client
| # | Step | ✅ Expected |
|---|---|---|
| 4.1.1 | Clients → New → save | Row appears with auto-generated `clientCode` |
| 4.1.2 | Update contact email to malformed | Validation error |
| 4.1.3 | 🔒 As Employee, try `client.create` | `PERMISSION_DENIED` |

### 4.2 Project
| # | Step | ✅ Expected |
|---|---|---|
| 4.2.1 | Projects → New → pick client + PM + dates + contract value | Row appears; project detail loads with tabs |
| 4.2.2 | Set startDate > endDate | Validation error |
| 4.2.3 | Set progress = 150 | Validation error (0–100) |
| 4.2.4 | Change status Draft → Active | Audit log records |
| 4.2.5 | Change status Active → Draft | Blocked by state machine |

### 4.3 Milestones
| # | Step | ✅ Expected |
|---|---|---|
| 4.3.1 | Project detail → Milestones tab → Add 3 milestones, weights 40/30/30 | Rows saved |
| 4.3.2 | Add 4th milestone bringing total to 130 | ⚠️ Soft warning "Weights sum to 130 (should be 100)" — still saves |
| 4.3.3 | dueDate > project.endDate | ⚠️ Soft warning; saved |
| 4.3.4 | Mark milestone Completed | Progress recalculates on project card |

---

## 5. Assignment

| # | Step | ✅ Expected |
|---|---|---|
| 5.1 | Project detail → Team tab → Add assignment (allocation 60%, role Developer) | Row appears |
| 5.2 | Add same employee to another project at 60% | ⚠️ Soft warning "Employee is 120% allocated"; saves |
| 5.3 | Add same employee to same project + same role with overlap | ⚠️ Soft warning "overlap"; saves |
| 5.4 | Add ProjectManager to two projects | No warning (multi-project role) |
| 5.5 | Assignment start < project.start | Validation error (hard) |
| 5.6 | Cancel assignment | Status flips; audit log |
| 5.7 | 🔒 As Employee, `assignment.create` for someone else | `PERMISSION_DENIED` |
| 5.8 | Workload view — Assignments → filter by role | Rows list correct; No. column present |

---

## 6. Budget

### 6.1 Planning
| # | Step | ✅ Expected |
|---|---|---|
| 6.1.1 | Budget → New → pick project + fiscal year | Draft budget created |
| 6.1.2 | Add 3 detail lines (categories) with amounts | Each row auto-generates a unique `maCode` in sequence (BC-YYYY-001, BC-YYYY-002…) |
| 6.1.3 | Re-open — MA codes are STABLE across saves | `maCode` unchanged |
| 6.1.4 | Add same category twice | Validation error (unique per budget) |

### 6.2 Approval chain
Assumes `Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD = 50000000`.

| # | Step | ✅ Expected |
|---|---|---|
| 6.2.1 | Submit budget with `totalPlanned` = IDR 20M | Chain = `[Finance]`; status Submitted → PendingFinance |
| 6.2.2 | Login as Finance → Approval Inbox | Budget appears; approve | Budget → Approved
| 6.2.3 | Submit budget with `totalPlanned` = IDR 250M | Chain = `[Finance, Director]` |
| 6.2.4 | Approve as Finance | Chain advances to Director; still PendingApproval |
| 6.2.5 | Approve as Director | Budget → Approved |
| 6.2.6 | Reject at any step | Budget → Rejected; approvalChain frozen showing reject reason |

### 6.3 Retrofit / grandfathering
| # | Step | ✅ Expected |
|---|---|---|
| 6.3.1 | Existing Approved budgets from earlier phases | Show in list as "Approved (legacy)" — no re-approval required |

---

## 7. Expense

### 7.1 Draft + attachments
| # | Step | ✅ Expected |
|---|---|---|
| 7.1.1 | Expense → New → pick project + MA (dropdown lists budget lines) | Form pre-populates category + maCode |
| 7.1.2 | Attach PDF receipt (< 10 MB) | File uploaded to Drive, thumbnail shown |
| 7.1.3 | Attach 21st receipt | Validation error (max 20) |
| 7.1.4 | Attach 60 MB file | Validation error (max 50 MB per attachment) |
| 7.1.5 | ⚠️ Attach `.exe` receipt (see gap in security audit — currently accepted) | Uploads; note as follow-up |

### 7.2 Approval chain thresholds
| # | Step | ✅ Expected |
|---|---|---|
| 7.2.1 | Submit expense IDR 3M | Chain = `[Finance]` |
| 7.2.2 | Submit expense IDR 20M | Chain = `[PM, Finance]` |
| 7.2.3 | Submit expense IDR 200M | Chain = `[PM, Finance, Director]` |
| 7.2.4 | Submit expense where requester IS the PM | PM step auto-approved with note "self-approved (PM = requester)" |

### 7.3 Overspend warning
| # | Step | ✅ Expected |
|---|---|---|
| 7.3.1 | Submit expense that exceeds MA remaining | ⚠️ Soft warning surfaced in response.meta.warnings; user can confirm; row saves |
| 7.3.2 | Approver sees same warning at approve time | Warning re-computed and shown |

### 7.4 Payment / realization
| # | Step | ✅ Expected |
|---|---|---|
| 7.4.1 | After final approval, Finance marks Paid | Status → Paid; expense.realizedAt set; budget realization total updates |
| 7.4.2 | Try to mark Paid an expense still PendingFinance | Blocked by state machine |
| 7.4.3 | 🔒 As non-Finance, try `expense.markPaid` | `PERMISSION_DENIED` |

### 7.5 Reject flow
| # | Step | ✅ Expected |
|---|---|---|
| 7.5.1 | Reject with no reason | Validation error (reason ≥ 3 chars required) |
| 7.5.2 | Reject with reason | Status → Rejected; chain frozen; notification fires |

---

## 8. Approval Inbox

| # | Step | ✅ Expected |
|---|---|---|
| 8.1 | Login as Finance → Approvals nav | Inbox lists all items where current step = user's role |
| 8.2 | Click item → opens detail modal with approve/reject buttons | Both actions work; row leaves inbox |
| 8.3 | Bell badge shows unread count | Updates on refresh |
| 8.4 | Filter by module (Budget vs Expense) | Correct subset shown |
| 8.5 | Empty state | "Nothing to approve" with inbox icon |

---

## 9. Dashboards

### 9.1 Director
| # | Step | ✅ Expected |
|---|---|---|
| 9.1.1 | Login as Director → Dashboard | 4 KPI tiles (total contract, active projects, pending approvals, monthly burn) |
| 9.1.2 | Chart 1: projects by status (donut) | Renders |
| 9.1.3 | Chart 2: monthly expense trend (line) | Renders |
| 9.1.4 | Table: top 5 over-budget projects | Renders with No. column |

### 9.2 PM
| # | Step | ✅ Expected |
|---|---|---|
| 9.2.1 | Login as PM (budi.santoso) | KPIs: my active projects, team headcount, budget health |
| 9.2.2 | Table: my projects with progress bars | Shows only assigned projects |
| 9.2.3 | Chart: team allocation | Renders |

### 9.3 Finance
| # | Step | ✅ Expected |
|---|---|---|
| 9.3.1 | Login as Finance | KPIs: pending approvals, cash out this month, YTD expense |
| 9.3.2 | Chart: expense by category | Renders |
| 9.3.3 | Table: pending expenses | Rows |

### 9.4 Employee
| # | Step | ✅ Expected |
|---|---|---|
| 9.4.1 | Login as Employee | KPIs: my active assignments, my utilization, my pending expenses |
| 9.4.2 | Table: my current assignments | Shows only own |
| 9.4.3 | 🔒 No pending-approvals tile shown (Employee has no approval scope) |

---

## 10. Notifications

### 10.1 In-app bell
| # | Step | ✅ Expected |
|---|---|---|
| 10.1.1 | Trigger a budget submit → login as approver | Bell shows +1 badge |
| 10.1.2 | Click bell → dropdown lists newest first | Clicking a row navigates to the target and marks read |
| 10.1.3 | "Mark all read" | All badges cleared |
| 10.1.4 | Poll interval passes (30s) | Badge refreshes without page reload |

### 10.2 Email delivery
| # | Step | ✅ Expected |
|---|---|---|
| 10.2.1 | Trigger notification → run `processEmailQueue()` manually | Email arrives at approver's mailbox |
| 10.2.2 | Email link opens correct deep-link | Route matches |
| 10.2.3 | Reject-with-invalid-email recipient | Row retries up to `Config.EMAIL.MAX_ATTEMPTS`, then status=`Failed` |

### 10.3 Reminders
| # | Step | ✅ Expected |
|---|---|---|
| 10.3.1 | Create milestone due in 3 days; run `runDailyReminders()` | Notification + email emitted |
| 10.3.2 | Same day, run again | Idempotent — no duplicate notification |
| 10.3.3 | Assignment ending in 7 days | Employee receives notification per preferences |

### 10.4 Preferences
| # | Step | ✅ Expected |
|---|---|---|
| 10.4.1 | User → Preferences → toggle "Approval emails" OFF | Save persists |
| 10.4.2 | Trigger a new approval | In-app notification appears; email NOT sent |
| 10.4.3 | Toggle back ON → trigger again | Both channels fire |

---

## 11. Backup & Perf

### 11.1 Backup
| # | Step | ✅ Expected |
|---|---|---|
| 11.1.1 | Run `runDailyBackup()` manually | New copy appears in Drive `backups/` folder with ISO name |
| 11.1.2 | Run 15 times (simulate 15 days by tampering timestamps) | Oldest is pruned; only 14 copies remain |
| 11.1.3 | `listBackups()` | Returns array sorted by date desc |

### 11.2 Performance (optional, pre-UAT sanity)
| # | Step | ✅ Expected |
|---|---|---|
| 11.2.1 | Run `seedPerfDummy({recordsPerSheet: 1000})` | Populates dummy rows; timing summary in logs |
| 11.2.2 | Run `measurePerf()` twice back-to-back | 2nd run shows cache-hit acceleration in cache stats |
| 11.2.3 | Run `cleanupPerfData()` | All PERF-BENCH rows removed |

---

## 12. Cross-cutting UX

- ⌘/Ctrl+K search opens command bar (if enabled — future).
- Every list shows: loading skeleton on entry → empty state OR data → error state on RPC failure with a retry link.
- Every mutation shows a toast (`success` | `danger` | `warning` | `info`) with consistent styling.
- Every form validates client-side first, then displays server errors mapped to fields.
- Mobile viewport (< 768 px): sidebar collapses to hamburger; tables scroll horizontally with sticky first column; no layout overflow.

---

## 13. Regression sign-off

Before tagging a release, an owner initials every row:

| Section | Owner | Date | Notes |
|---|---|---|---|
| 0. Pre-flight | | | |
| 1. Auth | | | |
| 2. Master Data | | | |
| 3. Employee | | | |
| 4. Client + Project | | | |
| 5. Assignment | | | |
| 6. Budget | | | |
| 7. Expense | | | |
| 8. Approval Inbox | | | |
| 9. Dashboards | | | |
| 10. Notifications | | | |
| 11. Backup & Perf | | | |
| 12. Cross-cutting UX | | | |

A P0 in any 🔒 row blocks the release. A P1 in any ⚠️ row is a follow-up
ticket but does not block.
