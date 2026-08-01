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

## 7B. Cash Advance (Phase 2b)

### 7B.1 Request + draft
| # | Step | ✅ Expected |
|---|---|---|
| 7B.1.1 | Cash advances → New → pick project + MA | Form pre-populates category + maCode + shows remaining vs outstanding advances |
| 7B.1.2 | Amount = 0 | Validation error (min IDR 0.01) |
| 7B.1.3 | Purpose < 5 chars | Validation error |
| 7B.1.4 | expectedSettlementDate in the past | Validation error at submit time |
| 7B.1.5 | Save draft | Status = Draft; advance appears in list with edit / delete |

### 7B.2 Approval chain thresholds
| # | Step | ✅ Expected |
|---|---|---|
| 7B.2.1 | Submit advance IDR 1M | Chain = `[Finance]` (below PM threshold 2M) |
| 7B.2.2 | Submit advance IDR 10M | Chain = `[PM, Finance]` |
| 7B.2.3 | Submit advance IDR 50M | Chain = `[PM, Finance, Director]` |
| 7B.2.4 | Submit advance where requester IS the PM | PM step auto-approved with note "self-approved (PM = requester)" |

### 7B.3 Approve / reject
| # | Step | ✅ Expected |
|---|---|---|
| 7B.3.1 | PM approves 10M advance | Status → PendingFinance; requester + Finance get notification |
| 7B.3.2 | Finance rejects with reason | Status → Rejected; chain frozen; requester gets notification |
| 7B.3.3 | Requester revises rejected advance | Status → Draft; can re-submit |

### 7B.4 Disburse
| # | Step | ✅ Expected |
|---|---|---|
| 7B.4.1 | After final approval, Finance clicks "Disburse" with payment method + reference | Status → Disbursed; `BudgetDetails.outstandingAdvanceAmount` +amount; requester notified |
| 7B.4.2 | Disburse without payment method | Validation error |
| 7B.4.3 | 🔒 As non-Finance, try `cashAdvance.disburse` | `PERMISSION_DENIED` |

### 7B.5 Settlement (exact / underspend)
| # | Step | ✅ Expected |
|---|---|---|
| 7B.5.1 | Requester uploads settlement receipt PDF | File in Drive, thumbnail visible |
| 7B.5.2 | Requester submits settlement with `actualAmount = amount` | Status → PendingSettlement |
| 7B.5.3 | Requester submits settlement with `actualAmount < amount` | `settlementExcessAmount` shows surplus to return |
| 7B.5.4 | Finance finalizes | Status → Settled; `outstandingAdvanceAmount` −amount; `realizedAmount` +min(actual, amount) |

### 7B.6 Settlement (overspend → auto-reimbursement)
| # | Step | ✅ Expected |
|---|---|---|
| 7B.6.1 | Requester submits settlement with `actualAmount > amount` | `settlementShortAmount` = actual − amount |
| 7B.6.2 | Finance finalizes | Status → Settled; a new Expense (Draft, status = Draft) is auto-created with linked receipt refs; `Expenses.cashAdvanceId` = advance id; `CashAdvances.linkedExpenseId` = new expense id |
| 7B.6.3 | Requester goes to Expenses → sees auto-drafted reimbursement | Can submit through the normal expense approval chain |

### 7B.7 Overdue reminder
| # | Step | ✅ Expected |
|---|---|---|
| 7B.7.1 | Create + disburse an advance; set `expectedSettlementDate` = yesterday (test seed) | Advance appears in Finance "Overdue" list |
| 7B.7.2 | Run `ReminderService.runDailyReminders()` manually | `CASH_ADVANCE_OVERDUE` notification fired to requester + project PMs; not re-fired if run again same day |

### 7B.8 Attachments hygiene
| # | Step | ✅ Expected |
|---|---|---|
| 7B.8.1 | Attach `.exe` receipt | Rejected (MIME allow-list) |
| 7B.8.2 | Attach 60 MB file | Rejected (max 25 MB default) |
| 7B.8.3 | Attach 21st receipt | Rejected (max 20 per advance) |

---

## 7C. Project Issues (Phase 2c)

### 7C.1 Reporting + edit
| # | Step | ✅ Expected |
|---|---|---|
| 7C.1.1 | Log in as Employee → Issues nav → New issue with title < 3 chars | Blocked (VALIDATION_ERROR) |
| 7C.1.2 | Report a Bug on Project A, priority=High | Row appears in list; `escalated=false`; email/bell notification fires to project PM(s) |
| 7C.1.3 | Edit description on own Open issue | Persists; audit log records old/new |
| 7C.1.4 | Attempt to edit someone else's issue as Employee | PERMISSION_DENIED |

### 7C.2 Assign + start + resolve + close
| # | Step | ✅ Expected |
|---|---|---|
| 7C.2.1 | PM opens issue → Assign to a user | `assignedTo` set; assignee gets `ISSUE_ASSIGNED` notification |
| 7C.2.2 | Assignee clicks Start work (without being assigned first) | Blocked (state guard) |
| 7C.2.3 | Assignee clicks Start work when assigned | Open → InProgress; `startedAt` set |
| 7C.2.4 | Assignee clicks Resolve with 5-char resolution | Blocked (min 10 chars) |
| 7C.2.5 | Assignee clicks Resolve with proper resolution | InProgress → Resolved; reporter gets `ISSUE_RESOLVED` notification |
| 7C.2.6 | Reporter clicks Close on the Resolved issue | Resolved → Closed; assignee gets `ISSUE_CLOSED` notification |

### 7C.3 Reopen
| # | Step | ✅ Expected |
|---|---|---|
| 7C.3.1 | Reporter clicks Reopen on Closed issue without a reason | Blocked (VALIDATION_ERROR) |
| 7C.3.2 | Reporter clicks Reopen with a valid reason | Closed → Open; `escalated` reset to false; assignee gets `ISSUE_ASSIGNED` re-notification |

### 7C.4 Escalation
| # | Step | ✅ Expected |
|---|---|---|
| 7C.4.1 | PM clicks Escalate on an Open Critical issue with reason | `escalated=true`; escalation banner appears; recipients get `ISSUE_ESCALATED` notification |
| 7C.4.2 | Set a Critical issue's `reportedAt` to 2d ago (via sheet edit) then run `runDailyReminders()` | Issue flipped to `escalated=true`; SLA email fires; re-run: no double-notify |
| 7C.4.3 | Reopen the escalated issue then run `runDailyReminders()` immediately | No re-fire (flag was cleared but SLA hasn't been re-breached from the reopen instant) |
| 7C.4.4 | Advance reportedAt again past SLA + rerun sweep | Re-fires exactly once |

### 7C.5 Attachments
| # | Step | ✅ Expected |
|---|---|---|
| 7C.5.1 | Attach a PDF screenshot on an Open issue | Row appears in attachments panel; audit log records `attachmentAdded` |
| 7C.5.2 | Attach `.exe` file | Rejected (MIME allow-list) |
| 7C.5.3 | Attach 21st file | Rejected (max 20 per issue) |
| 7C.5.4 | Remove attachment | Drive file trashed; row soft-deleted |

### 7C.6 SLA breach labeling
| # | Step | ✅ Expected |
|---|---|---|
| 7C.6.1 | Create High issue and edit `reportedAt` to 4d ago via sheet | List row shows Age in red (4d / 3d cap) even before the daily sweep runs |
| 7C.6.2 | Verify `isBreachingSla=true` on `issue.get` response | ✓ |

### 7C.7 Milestone linkage
| # | Step | ✅ Expected |
|---|---|---|
| 7C.7.1 | Report new issue with milestoneId pointing to a milestone on the same project | Persists; detail card shows "Milestone: X" |
| 7C.7.2 | Report issue with milestoneId belonging to a different project | Blocked (VALIDATION_ERROR) |

---

## 7D. Petty Cash (Phase 2d)

### 7D.1 Fund lifecycle
| # | Step | Expected |
|---|---|---|
| 7D.1.1 | Login as Employee -> attempt `pettyCash.openFund` via console | PERMISSION_DENIED |
| 7D.1.2 | Login as Finance -> Petty cash nav -> Open fund -> openingBalance = 0 | Blocked (VALIDATION_ERROR: openingBalance must be > 0) |
| 7D.1.3 | Open fund: name "Test Site", custodian = Fajar, project = Sinar Jaya, openingBalance = 3,000,000 | Row appears with status=Active, currentBalance = openingBalance, replenishThreshold auto-set to 30% |
| 7D.1.4 | Open a second Active fund for the same custodian+project | Blocked (VALIDATION_ERROR: only one Active fund per custodian+project) |
| 7D.1.5 | Suspend fund with 3-char reason | Blocked (VALIDATION_ERROR) |
| 7D.1.6 | Suspend fund with 20-char reason | status -> Suspended; audit log records old/new |
| 7D.1.7 | Attempt to post a new entry against Suspended fund | Blocked (INVALID_STATE) |
| 7D.1.8 | Resume the fund | status -> Active |
| 7D.1.9 | Close fund while balance > 0 | Blocked (VALIDATION_ERROR: balance must be 0) |

### 7D.2 Entry lifecycle - sub-threshold auto-approve
| # | Step | Expected |
|---|---|---|
| 7D.2.1 | Custodian (Fajar) -> New entry -> Spend 200,000, description "Site refreshments" | Draft row appears with entryNumber |
| 7D.2.2 | Submit the entry | Auto-advances to Approved (under IDR 500K threshold); Finance gets `PETTY_CASH_ENTRY_APPROVED` notification |
| 7D.2.3 | Post the entry | status -> Posted; fund.currentBalance decreases by 200,000; `balanceAfter` recorded on entry |
| 7D.2.4 | Attempt to edit a Posted entry | Blocked (INVALID_STATE) |

### 7D.3 Entry lifecycle - over-threshold Finance review
| # | Step | Expected |
|---|---|---|
| 7D.3.1 | Custodian -> Spend 900,000, description "Emergency parts" without receipt | Blocked on Submit (Config.PETTY_CASH.RECEIPT_REQUIRED_ABOVE 100K -> receipt required) |
| 7D.3.2 | Attach PDF receipt, re-submit | status -> Submitted; Finance notified `PETTY_CASH_ENTRY_SUBMITTED` |
| 7D.3.3 | Finance clicks Approve | status -> Approved; submitter notified `PETTY_CASH_ENTRY_APPROVED` |
| 7D.3.4 | Finance/custodian clicks Post | Fund balance decreases; notified `PETTY_CASH_ENTRY_POSTED` |
| 7D.3.5 | Finance clicks Reject with 3-char reason | Blocked (VALIDATION_ERROR) |
| 7D.3.6 | Finance clicks Reject with valid reason | status -> Rejected; submitter notified `PETTY_CASH_ENTRY_REJECTED`; fund balance unchanged |

### 7D.4 Spend hard cap
| # | Step | Expected |
|---|---|---|
| 7D.4.1 | Custodian -> Spend 6,000,000 | Blocked on save (Config.PETTY_CASH.MAX_SPEND_AMOUNT default IDR 5M) |
| 7D.4.2 | Adjust the amount to exactly MAX_SPEND_AMOUNT | Allowed |

### 7D.5 Project-scoped budget realization
| # | Step | Expected |
|---|---|---|
| 7D.5.1 | Spend on a project-linked fund without budgetDetailId | Blocked (VALIDATION_ERROR: budget triad required) |
| 7D.5.2 | Spend on project-linked fund -> Approved -> Post | `BudgetDetails.realizedAmount` on the target line increases by the spend amount; budget dashboard updates |

### 7D.6 Replenishment + low-balance sweep
| # | Step | Expected |
|---|---|---|
| 7D.6.1 | Post spends until currentBalance drops below replenishThreshold | Fund flagged low; on `runDailyReminders()` custodian + Finance get `PETTY_CASH_REPLENISH_NEEDED` |
| 7D.6.2 | Re-run `runDailyReminders()` same day | No duplicate notify (freshness filter) |
| 7D.6.3 | Custodian creates Replenishment entry for 2,000,000 -> Submit -> Approve -> Post | Fund.currentBalance INCREASES by 2,000,000; entry.balanceAfter recorded |

### 7D.7 Attachments
| # | Step | Expected |
|---|---|---|
| 7D.7.1 | Attach a PDF receipt on a Draft entry | Row appears; audit log records `attachmentAdded` |
| 7D.7.2 | Attach `.exe` file | Rejected (MIME allow-list) |
| 7D.7.3 | Attach 6th file | Rejected (Config.PETTY_CASH.MAX_ATTACHMENTS_PER_ENTRY = 5) |
| 7D.7.4 | Attach an 11 MB PDF | Rejected (size cap 10 MB) |
| 7D.7.5 | Remove an attachment | Drive file trashed; row soft-deleted |

### 7D.8 Reconciliation
| # | Step | Expected |
|---|---|---|
| 7D.8.1 | Custodian -> Fund detail -> Reconcile -> periodEnd < periodStart | Blocked (VALIDATION_ERROR) |
| 7D.8.2 | Reconcile with physicalBalance = ledgerBalance | Draft recon created; variance = 0 |
| 7D.8.3 | Submit; Finance clicks Approve | status -> Approved; fund.lastReconciledAt updated |
| 7D.8.4 | Reconcile with physicalBalance = ledgerBalance - 50,000 (outside tolerance) with no varianceReason | Blocked on save (VALIDATION_ERROR) |
| 7D.8.5 | Add varianceReason -> Submit -> Approve | Approved; an Adjustment entry auto-posts against the fund for the variance amount; balanceAfter updated |
| 7D.8.6 | Set fund.lastReconciledAt to 45d ago via sheet, run `runDailyReminders()` | Custodian + Finance get `PETTY_CASH_RECON_OVERDUE`; re-run same day = no duplicate |

### 7D.9 Dashboards
| # | Step | Expected |
|---|---|---|
| 7D.9.1 | Director dashboard | "Petty cash on hand" KPI shows sum of all fund currentBalance |
| 7D.9.2 | Finance dashboard | "Petty cash to action" (pending approve + pending post) KPI + "Funds below threshold" table + full funds table |
| 7D.9.3 | Employee (custodian) dashboard | "Petty cash I hold" KPI + funds-I-hold table |

### 7D.10 RBAC guards
| # | Step | Expected |
|---|---|---|
| 7D.10.1 | Employee attempts to Approve their own entry | PERMISSION_DENIED |
| 7D.10.2 | PM attempts `pettyCash.fund.open` | PERMISSION_DENIED |
| 7D.10.3 | Non-custodian Employee tries to see a fund not linked to their project | Filtered out of listFunds; direct getFund returns PERMISSION_DENIED |

---

## 7E. Budget Requests (Phase 2e)

### 7E.1 Draft lifecycle
| # | Step | Expected |
|---|---|---|
| 7E.1.1 | Login as Employee → Budget requests → New | Modal opens; Project select lists all projects the user can read |
| 7E.1.2 | Pick a project that has NO Approved budget | Source-MA select shows "No Approved budget on this project"; save blocked |
| 7E.1.3 | Pick a project with an Approved budget, type=Increase, source MA=TOOLS, amount 3,500,000, 30-char justification | Draft row appears in list with requestNumber `BRQ-YYYY-####`; projected-impact banner shows planned + amount |
| 7E.1.4 | Attempt to save Draft with 5-char justification | Blocked (VALIDATION_ERROR: min 15 chars) |
| 7E.1.5 | Edit the Draft → change amount, save | Row updated; audit log records old/new; `warnings` returned when amount ≥ 25% of source planned (`LARGE_SWING`) |
| 7E.1.6 | Delete the Draft | Row soft-deleted; a subsequent list call no longer returns it |
| 7E.1.7 | Attempt to delete a non-Draft row | Blocked (INVALID_STATE_TRANSITION) |

### 7E.2 Type branching
| # | Step | Expected |
|---|---|---|
| 7E.2.1 | Type = Increase | Only source MA select is visible |
| 7E.2.2 | Switch to Transfer | Target MA select appears; only MAs on the same budget as source appear; source MA is excluded from target options |
| 7E.2.3 | Save a Transfer with target MA on a different budget (via crafted RPC) | Blocked (VALIDATION_ERROR: Transfer target must belong to the same budget) |
| 7E.2.4 | Save Decrease with amount that would push planned below `realized + outstanding` | Blocked (VALIDATION_ERROR: below floor); preview banner already flagged it |

### 7E.3 Approval chain routing (5M / 50M thresholds)
| # | Step | Expected |
|---|---|---|
| 7E.3.1 | Submit an Increase for 3,500,000 (< PM threshold) | Chain = Finance only; status = PendingFinance |
| 7E.3.2 | Submit an Increase for 10,000,000 (PM≤amount<Director) | Chain = PM → Finance; status = PendingPM |
| 7E.3.3 | Submit an Increase for 75,000,000 (≥ Director threshold) | Chain = PM → Finance → Director; status = PendingPM |
| 7E.3.4 | PM (of the project) submits a 10M Increase on their own project | Chain PM step auto-skipped; status = PendingFinance; `AUTO_APPROVED_SELF` warning surfaces |
| 7E.3.5 | Login as Finance → Approvals inbox | Row appears with the correct current-step badge |
| 7E.3.6 | Approve step-by-step through the ladder | Each approval advances status and fans out `_STEP_PENDING` to the next approver; requester gets `_APPROVED` on final step |

### 7E.4 Apply transaction
| # | Step | Expected |
|---|---|---|
| 7E.4.1 | Final Director approves a 30,000,000 Increase | Row status transitions Approved → Applied in the same call; `BudgetDetails.plannedAmount` on the source MA increases by 30M; `Budgets.totalPlanned` rolls up; audit card in the detail view shows before/after |
| 7E.4.2 | Approve a Transfer of 20,000,000 from MARKETING to TRAVEL | Source planned drops by 20M, target rises by 20M, `Budgets.totalPlanned` unchanged; audit card shows both deltas |
| 7E.4.3 | Approve a Decrease of 10,000,000 that leaves source above `realized + outstanding` | Source planned drops by 10M; `Budgets.totalPlanned` drops by 10M |
| 7E.4.4 | Approve a Decrease that would land source below `realized + outstanding` (race — someone paid a big expense between submit and final approve) | Row parks in Approved with an error toast; Finance can retry once the underlying block is fixed |
| 7E.4.5 | Notification fan-out on Apply | Requester gets `BUDGET_REQUEST_APPLIED`; project PMs on the same project also notified |

### 7E.5 Reject + revise
| # | Step | Expected |
|---|---|---|
| 7E.5.1 | Approver clicks Reject with 3-char reason | Blocked (VALIDATION_ERROR) |
| 7E.5.2 | Approver clicks Reject with valid reason | Status = Rejected; reason appears at top of notes with `[Rejected on …]`; requester gets `BUDGET_REQUEST_REJECTED` notification |
| 7E.5.3 | Requester clicks "Revise & reopen" on the Rejected row | Row returns to Draft; chain cleared; requester can edit + resubmit |
| 7E.5.4 | Non-owner clicks Revise | PERMISSION_DENIED |

### 7E.6 Stale sweep
| # | Step | Expected |
|---|---|---|
| 7E.6.1 | Backdate a PendingFinance row's `submittedAt` (or `lastNudgeAt`) to > `Config.BUDGET_REQUEST.STALE_DAYS` (default 4) ago and run `runDailyReminders()` | Current approvers + requester receive `BUDGET_REQUEST_STALE`; `lastNudgeAt` bumps to today |
| 7E.6.2 | Re-run the sweep same day | No duplicate notification (freshness filter) |

### 7E.7 Dashboards
| # | Step | Expected |
|---|---|---|
| 7E.7.1 | Director dashboard | "Budget requests pending" card shows total pending count + applied YTD net delta |
| 7E.7.2 | Finance dashboard | "Budget requests to review" KPI + inbox table (project · MA · type · amount) |
| 7E.7.3 | PM dashboard | Awaiting-my-approval count folds in budget requests pending PM on their projects; matching table |
| 7E.7.4 | Employee dashboard | "My budget requests" KPI + table split into in-flight vs closed |

### 7E.8 RBAC guards
| # | Step | Expected |
|---|---|---|
| 7E.8.1 | Employee attempts to approve their own request | PERMISSION_DENIED |
| 7E.8.2 | PM attempts to approve a request on a project they're NOT assigned to | PERMISSION_DENIED |
| 7E.8.3 | Non-owner Employee attempts to edit someone else's Draft | PERMISSION_DENIED |
| 7E.8.4 | Employee lists → sees only their own requests unless they have `budgetRequest.read.all` | Correct scope filtering |

---

## 7F. Reports Export (Phase 2f)

### 7F.1 Catalogue + visibility
| # | Step | ✅ Expected |
|---|---|---|
| 7F.1.1 | Log in as Employee → Reports nav | Catalogue lists Expense Register / Cash Advance Register / Petty Cash Statement (own scope); BudgetVsActual and Project Portfolio hidden |
| 7F.1.2 | Log in as PM | All 6 reports listed; scope badge shows "my projects" |
| 7F.1.3 | Log in as Finance | All 6 reports listed; scope badge shows "organisation-wide" |
| 7F.1.4 | Log in as Director | All 6 reports listed; scope badge shows "organisation-wide" |

### 7F.2 Budget vs Actual
| # | Step | ✅ Expected |
|---|---|---|
| 7F.2.1 | Pick BudgetVsActual → select project + fiscal year with an Approved budget → Preview | Table renders with MA / Category / Planned / Realized / Outstanding / Remaining / Util. columns + total row |
| 7F.2.2 | Export PDF | Drive URL opens A4 landscape PDF matching preview layout; audit `report.EXPORT` written |
| 7F.2.3 | Export XLSX | Downloaded XLSX opens in Excel/Google Sheets with number formats + header row frozen |
| 7F.2.4 | Export CSV | Browser downloads .csv; Drive copy also saved |
| 7F.2.5 | Pick a fiscal year with NO budget on that project | NOT_FOUND error surfaced as friendly toast |
| 7F.2.6 | PM tries to run BvA on a project they DO NOT manage / are assigned to | PERMISSION_DENIED |

### 7F.3 Registers (Expense / Cash Advance / Budget Request)
| # | Step | ✅ Expected |
|---|---|---|
| 7F.3.1 | Set from=today-30, to=today, no project filter → Preview | All expenses/CAs/BRQs from last 30 days rendered; total row correct |
| 7F.3.2 | Add a project filter | Table filtered to that project only |
| 7F.3.3 | Add a status filter (`Paid` for expenses, `Settled` for CAs, `Applied` for BRQs) | Only rows in that state |
| 7F.3.4 | Employee runs Expense Register → sees only own expenses | Rows are scoped by requesterId |
| 7F.3.5 | Set from > to | ValidationError before render |
| 7F.3.6 | Set range > 366 days | ValidationError "range too wide" |

### 7F.4 Petty Cash Statement
| # | Step | ✅ Expected |
|---|---|---|
| 7F.4.1 | Custodian picks their fund + last 30 days → Preview | Opening balance + posted entries in order + closing balance |
| 7F.4.2 | Employee picks another custodian's fund | PERMISSION_DENIED (fund not visible) |
| 7F.4.3 | Export PDF | Landscape PDF; entries table has running balance column |

### 7F.5 Project Portfolio
| # | Step | ✅ Expected |
|---|---|---|
| 7F.5.1 | Director → Project Portfolio → Preview | All non-deleted projects with client / PM / status / contract / planned / realized / util / progress |
| 7F.5.2 | Filter by status = "Active" | Only Active projects shown |
| 7F.5.3 | PM → Project Portfolio | Only projects they manage or are assigned to |

### 7F.6 Deep-links from other modules
| # | Step | ✅ Expected |
|---|---|---|
| 7F.6.1 | Open an Approved Budget detail → "Budget vs Actual" button | Navigates to `#/reports/BudgetVsActual?projectId=…&fiscalYear=…` with fields pre-filled and preview button enabled |
| 7F.6.2 | Open a Draft/Rejected Budget detail | Export button hidden |
| 7F.6.3 | Open Expense list → "Export register" button | Navigates to `#/reports/ExpenseRegister` with sensible date defaults |
| 7F.6.4 | Open Cash Advance list → "Export register" button | Navigates to `#/reports/CashAdvanceRegister` with defaults |
| 7F.6.5 | Open a Petty Cash fund detail → "Statement" button | Navigates to `#/reports/PettyCashStatement?fundId=…&from=…&to=…` |

### 7F.7 Renderer resilience + retention
| # | Step | ✅ Expected |
|---|---|---|
| 7F.7.1 | Export a report → check Drive `<root>/reports/<YYYY>-<MM>/` | File saved with the sensible filename; MIME correct |
| 7F.7.2 | Check `<root>/reports/_tmp/` after several exports | No temp Sheets remain (trashed inline) |
| 7F.7.3 | Kill the export midway (close tab during PDF render) | Nightly `runDailyBackup()` sweep trashes the orphaned temp Sheet the next morning |
| 7F.7.4 | Wait > `Config.REPORT.RETENTION_DAYS` (30 default) | Nightly sweep trashes the export file; Drive still retains it in Trash for 30 days |
| 7F.7.5 | Run a report that would produce > 5000 rows | ValidationError "over_cap" with hint to tighten filters; no file rendered |

### 7F.8 RBAC + audit
| # | Step | ✅ Expected |
|---|---|---|
| 7F.8.1 | Any user with `report.read` runs a report | Preview works |
| 7F.8.2 | User without `report.export` (custom role) sees the picker | Export buttons disabled with tooltip explaining preview-only |
| 7F.8.3 | Every successful export writes one `AuditLogs` row with `action=EXPORT`, `module=report` | Row includes `entityId` (report type) + `newValue` with format, params, rowCount, fileId, fileUrl |

---

## 7G. Advanced Filter builder (Phase 2g)

### 7G.1 Toolbar + builder modal

| # | Step | ✅ Expected |
|---|---|---|
| 7G.1.1 | Open Expenses list | Toolbar appears above the table: **Advanced filter** + **Saved filters** buttons; no chips yet |
| 7G.1.2 | Click **Advanced filter** → builder opens | Modal titled "Advanced filter — Expenses"; "Match: All conditions (AND)" pre-selected; empty conditions area |
| 7G.1.3 | Click **Add condition** | Row with Field / Operator / Value dropdowns appears |
| 7G.1.4 | Pick `Status` → operator dropdown shows enum-appropriate options only (`equals`, `is any of`, etc.) | Confirmed |
| 7G.1.5 | Pick `Amount` → operator dropdown shows numeric ops (`>`, `≥`, `between`, ...) — `contains` NOT present | Confirmed |
| 7G.1.6 | Pick `Expense date` → operators include `in the` (relative date window); select it → value picker becomes a dropdown of TODAY / YESTERDAY / LAST_7D / … / LAST_YEAR | Confirmed |
| 7G.1.7 | Pick `Project` (ref) → value picker asynchronously loads and populates with project labels (`PRJ-01 — Sinar Jaya HQ`) | Confirmed |
| 7G.1.8 | Add 21+ conditions | ValidationError "Too many conditions" at save/apply time |

### 7G.2 Preview / Apply / Save

| # | Step | ✅ Expected |
|---|---|---|
| 7G.2.1 | Build `Status equals Draft` + `Expense date in the LAST_30D` → click **Preview count** | Footer text updates to "N of M rows match" |
| 7G.2.2 | Click **Apply once** | Modal closes; list re-runs with filter; chips appear above table; **Clear filter** button visible |
| 7G.2.3 | Set name to "My drafts this month" → **Save & apply** | Filter persists; new row appears in Saved filters offcanvas; toast "Filter saved." |
| 7G.2.4 | **Save & apply** without a name | Toast warns "Give the filter a name" — no filter is saved |
| 7G.2.5 | Reload the browser → open Saved filters | The saved filter is still listed |

### 7G.3 Saved-filters offcanvas

| # | Step | ✅ Expected |
|---|---|---|
| 7G.3.1 | Click **Saved filters** on Expenses | Right drawer opens with (a) my saved filters, (b) starter filters ("My drafts", "Awaiting approval", "Paid this month") tagged **Starter** |
| 7G.3.2 | Click ▶ on a starter filter | Drawer closes; filter is applied; chips show conditions |
| 7G.3.3 | Click ⭐ on a user filter | Row now tagged **Default**; open Expenses in a new tab → filter is auto-applied |
| 7G.3.4 | Click ⭐ on a second user filter | Prior default is unset (invariant holds) |
| 7G.3.5 | Click 🗑 on a user filter | Confirm dialog → filter removed |
| 7G.3.6 | Try to delete a starter filter | No delete button rendered — starter filters are read-only |

### 7G.4 Per-resource wiring

| # | Step | ✅ Expected |
|---|---|---|
| 7G.4.1 | Cash Advances list | Toolbar present; field list includes `Status`, `Requested date`, `Amount`, ... |
| 7G.4.2 | Budget Requests list | Toolbar present; field list includes `Type` (Increase/Decrease/Transfer) with `is any of` operator |
| 7G.4.3 | Projects list | Toolbar present; can filter `priority in [Critical, High]` |
| 7G.4.4 | Employees list | Toolbar present; can filter `availabilityStatus equals Available` |
| 7G.4.5 | Apply an advanced filter on Expenses, then switch to Cash Advances | Two toolbars are independent — Cash Advance chips are empty |

### 7G.5 Chip strip interaction

| # | Step | ✅ Expected |
|---|---|---|
| 7G.5.1 | With active 3-condition filter, click × on the middle chip | List refreshes; that condition is removed; other two chips remain |
| 7G.5.2 | Click × on the last chip | Chips cleared; **Clear filter** button hidden |
| 7G.5.3 | Click **Clear filter** | Same behaviour as removing every chip |
| 7G.5.4 | Reopen the builder | Modal shows the (now empty) draft — user can re-edit |

### 7G.6 Server enforcement + edge cases

| # | Step | ✅ Expected |
|---|---|---|
| 7G.6.1 | Craft a payload via DevTools that sets `field: "passwordHash"` | ValidationError "not filterable on this resource"; no row leaked |
| 7G.6.2 | Craft `{ operator: "contains" }` on a `number` field | ValidationError "operator not allowed for a number field" |
| 7G.6.3 | Craft `in` with an empty value array | ValidationError "cannot be an empty array" |
| 7G.6.4 | Craft `in` with 101+ values | ValidationError "too many entries" |
| 7G.6.5 | Craft `combinator: "XOR"` | ValidationError "must be AND or OR" |
| 7G.6.6 | As Employee, apply an advanced filter to `expense.list` | Server still enforces `read.own` — filter can only narrow to my expenses, never surface someone else's |
| 7G.6.7 | Have Employee create 21 filters for `expense` | 21st save fails "You already have 20 saved filters for this list. Delete one first." |
| 7G.6.8 | Delete a field from `FilterFieldRegistry.RESOURCES.expense.fields` in code, redeploy, then reload a saved filter that referenced it | Filter still saves + loads; when applied, condition evaluates false for every row (fail-closed) — no server crash |

### 7G.7 RBAC + audit

| # | Step | ✅ Expected |
|---|---|---|
| 7G.7.1 | Every save writes an `AuditLogs` row `action=CREATE`, `module=savedFilter` | Row `newValue` includes the resource + full DSL |
| 7G.7.2 | Every update writes an `UPDATE` row with `oldValue` + `newValue` | Confirmed |
| 7G.7.3 | Every delete writes a `DELETE` row | Confirmed |
| 7G.7.4 | User A tries to `filter.get` a filter owned by User B | PERMISSION_DENIED |
| 7G.7.5 | Both users see the same starter filters | Confirmed (shareScope=org) |

---

## 7H. Bulk import CSV (Phase 2h)

### 7H.1 Sidebar + catalogue

| # | Step | ✅ Expected |
|---|---|---|
| 7H.1.1 | Login as Admin → sidebar shows "Bulk import" | Present between Reports and Settings |
| 7H.1.2 | Login as OM → sidebar shows "Bulk import" | Present; catalogue offers Employees, Clients, Projects, Petty Cash |
| 7H.1.3 | Login as Finance → sidebar shows "Bulk import" | Present; catalogue offers Budget, Expenses, Petty Cash |
| 7H.1.4 | Login as PM → sidebar shows "Bulk import" | Present; catalogue offers Projects only |
| 7H.1.5 | Login as Supervisor / Employee → sidebar entry visible if feature flag on | Catalogue empty ("Not available for your role"); history strip empty |
| 7H.1.6 | `Config.FEATURES.BULK_IMPORT = false` | Sidebar entry hidden for every role |

### 7H.2 Template download + column reference

| # | Step | ✅ Expected |
|---|---|---|
| 7H.2.1 | Pick a resource → column reference table shows every column | Type badges for `string`/`email`/`ref`/etc.; required chips visible |
| 7H.2.2 | Click "Download template" | Browser downloads `<resource>-template.csv`; headers row + one example row present |
| 7H.2.3 | Notes panel renders resource-specific caveats | e.g. Budget: "Whole grid is replaced"; Expense: "Requester is set to importer" |
| 7H.2.4 | Switch resource → column reference + notes update; upload state resets | Correct |

### 7H.3 Dry-run preview

| # | Step | ✅ Expected |
|---|---|---|
| 7H.3.1 | Upload a valid CSV → click "Dry-run preview" | Preview panel shows Total / OK / Errors stats + "No row-level errors" success alert |
| 7H.3.2 | Upload a CSV with 3 bad rows (bad email, unknown code, missing required) | Preview shows OK count + Errors table with row/stage/column/message |
| 7H.3.3 | Dry-run writes a `DryRun` history row | Recent imports strip shows a new row with status badge `DryRun` |
| 7H.3.4 | Dry-run does not create any target rows | Employees/Clients/etc. count unchanged in respective list views |
| 7H.3.5 | Preview clamps at `Config.IMPORT.MAX_ERRORS_TO_REPORT` (default 100) | Preview shows first 100 errors; message hints to open Drive errors CSV for the rest (after real run) |

### 7H.4 Run import

| # | Step | ✅ Expected |
|---|---|---|
| 7H.4.1 | Click "Run import" → confirm dialog → confirm | Status transitions Running → Completed |
| 7H.4.2 | Successful all-rows import | Toast: "Import complete: N rows"; target list view shows the new rows |
| 7H.4.3 | Partially-successful import | Toast: warning "N rows failed — download errors CSV"; status = `CompletedWithErrors`; errors CSV link appears in history strip |
| 7H.4.4 | Entirely-failed import (e.g. wrong header names) | Status = `Failed`; toast: danger "Import failed — no rows saved" |
| 7H.4.5 | Cancel confirm dialog | No RPC call fired; buttons re-enabled |
| 7H.4.6 | Import 501 rows (over `MAX_ROWS_PER_FILE`) | Rejected before writing any row; error surfaces via alert |
| 7H.4.7 | Import a > 5 MB file | Rejected client-side (label reason) OR server-side ValidationError |

### 7H.5 Per-resource wiring

| # | Step | ✅ Expected |
|---|---|---|
| 7H.5.1 | Import 3 employees with valid department + position codes | Rows created; Employee list reflects them; auto `employeeNumber` assigned; Drive folder auto-created per employee |
| 7H.5.2 | Import 2 clients | Rows created; Client list reflects them; auto `clientCode` assigned |
| 7H.5.3 | Import 2 projects with a valid `clientCode` + `managerNumber` | Rows created; auto `projectNumber` assigned; Drive folder auto-created |
| 7H.5.4 | Import a budget grid (5 line items on same project+FY) | New Draft budget created OR existing Draft/Revised budget replaced with the grid; MA codes auto-assigned |
| 7H.5.5 | Import a budget grid onto an Approved budget | Fails per row with `INVALID_STATE_TRANSITION` — service refuses; user gets errors CSV |
| 7H.5.6 | Import 3 expenses (Draft) matching (project, fiscalYear, maCode) | Rows created in Draft; requester = importer; MA line's realized total unchanged (only Paid moves realized) |
| 7H.5.7 | Import 3 expenses with an unknown MA code | Fails per row: "No BudgetDetail found for project X + fiscal year Y + MA code Z"; errors CSV lists them |
| 7H.5.8 | Import petty cash entries against an Active fund | Rows created in Draft; balance NOT moved until Post |
| 7H.5.9 | Import petty cash entries against a Closed fund | Fails per row: fund state check refuses |
| 7H.5.10 | Import petty cash entries with partial triad (projectNumber only) | Fails per row: "Budget triad is all-or-nothing" |

### 7H.6 Errors CSV + history strip

| # | Step | ✅ Expected |
|---|---|---|
| 7H.6.1 | Any failing import writes `<resource>-errors-<jobId>.csv` to `<DRIVE_ROOT>/imports/<YYYY-MM>/` | File present, "Anyone with link" sharing (or private if domain policy forbids) |
| 7H.6.2 | Errors CSV row shape: original columns + `__rowNumber` + `__stage` + `__errors` | Confirmed |
| 7H.6.3 | Click "Open in Drive" from history strip | Opens the errors CSV in a new tab |
| 7H.6.4 | Click "download" link | Browser downloads the errors CSV inline (via `import.downloadErrors` RPC) |
| 7H.6.5 | Refresh history strip | Reloads with the latest rows |
| 7H.6.6 | Admin/Finance/OM sees everyone's jobs (`history.read.all`) | Confirmed |
| 7H.6.7 | Employee/Supervisor sees only their own jobs (`history.read.own`) | Confirmed |
| 7H.6.8 | `runDailyBackup()` sweep trashes errors CSVs older than `Config.IMPORT.RETENTION_DAYS` | Confirmed after manual invocation |

### 7H.7 Server enforcement + edge cases

| # | Step | ✅ Expected |
|---|---|---|
| 7H.7.1 | Craft an RPC to `import.run` with a resource key the caller can't import | PERMISSION_DENIED before any parse |
| 7H.7.2 | CSV with duplicate headers | ValidationError before per-row validation |
| 7H.7.3 | CSV with blank data rows | Silently skipped (not counted against row cap) |
| 7H.7.4 | CSV with UTF-8 BOM (Excel "Save As CSV UTF-8") | Parsed correctly; first header not mangled |
| 7H.7.5 | CSV with quoted cells containing commas / newlines / double-quotes | Parsed correctly (RFC-4180) |
| 7H.7.6 | Cell starts with `=SUM(A:A)` | Written as a string, NOT executed as a formula on the target sheet |
| 7H.7.7 | Craft an RPC to `import.getJob` for a job owned by another user (as Employee) | PERMISSION_DENIED |
| 7H.7.8 | Craft an RPC to `import.run` while `Config.FEATURES.BULK_IMPORT = false` | The RPC surface stays live (deliberately) — the sidebar hides it but a crafted RPC still executes; a future release may hard-gate this |
| 7H.7.9 | Every import writes `AuditLogs` rows on start (`CREATE`) and completion (`UPDATE`) | Confirmed |

## 7I. Google Calendar sync (Phase 2i)

### 7I.1 Sidebar + first-boot bootstrap

| # | Step | ✅ Expected |
|---|---|---|
| 7I.1.1 | Fresh install → `runInstall()` → open sidebar as Admin | "Calendar sync" entry visible between "Bulk import" and "Settings" |
| 7I.1.2 | First open of `#/calendar` | Status page loads; if no calendar exists yet, "Open calendar" is hidden until the first sync completes |
| 7I.1.3 | Create a project via wizard with `syncCalendar=on` | Google Calendar auto-created; `ScriptProperties.CALENDAR_ID` populated; event appears on the org calendar |
| 7I.1.4 | Existing workspace → `migrateAll()` | `CalendarSyncMap` sheet created; `syncCalendar` column appended to `Projects`; no data loss |
| 7I.1.5 | `Config.FEATURES.CALENDAR_SYNC = false` | Sidebar entry hidden; project mutations skip sync entirely |
| 7I.1.6 | `ScriptProperties.CALENDAR_SYNC_ENABLED = "false"` | Sidebar entry visible but page shows "Calendar sync is currently disabled"; sync hooks skip |

### 7I.2 Project + milestone sync

| # | Step | ✅ Expected |
|---|---|---|
| 7I.2.1 | Create a project with startDate 2026-08-01, endDate 2026-08-15 | All-day event created on calendar, title `[PRJ-XXXX-####] Project Name`, spans 8/1–8/15 (inclusive) |
| 7I.2.2 | Add a milestone with dueDate 2026-08-10 | Milestone event created on 2026-08-10; title `Milestone · PRJ-#### · Milestone Name` |
| 7I.2.3 | Update project name | Event title changes on next `project.update`; `CalendarSyncMap` row `lastSyncedAt` refreshed |
| 7I.2.4 | Update project startDate / endDate | Event range updated; `CalendarSyncMap` snapshot of `startDate`/`endDate` matches |
| 7I.2.5 | Change project status to `Cancelled` | Event stays but description reflects status; row remains `Synced` |
| 7I.2.6 | Soft-delete a project | Project event AND every milestone event on that project are removed from the calendar; map rows switch to `Skipped` |
| 7I.2.7 | Restore the project | Events re-created; map rows switch back to `Synced` |
| 7I.2.8 | Complete a milestone | Event description reflects `Status: Completed`; date unchanged |
| 7I.2.9 | Delete a milestone | Event removed from calendar; map row status = `Skipped` |
| 7I.2.10 | Update a milestone dueDate | Event date shifts to the new date |

### 7I.3 Per-project opt-out

| # | Step | ✅ Expected |
|---|---|---|
| 7I.3.1 | Create a project with `syncCalendar` toggle off | No events created on the calendar; no `CalendarSyncMap` row is written |
| 7I.3.2 | Toggle an existing synced project's `syncCalendar` to false → save | Existing project event AND every milestone event are removed; map rows switch to `Skipped` |
| 7I.3.3 | Toggle it back on → save | Events re-created; map rows switch back to `Synced` |
| 7I.3.4 | Confidential project stays opted-out through milestone create/update | No events pushed |

### 7I.4 Attendees + reminders

| # | Step | ✅ Expected |
|---|---|---|
| 7I.4.1 | Project with a `managerId` + 2 active `PROJECT_MANAGER` assignments | 3 attendees on event (deduped by email) |
| 7I.4.2 | Add an `OPERATION_MANAGER` assignment | On next sync, OM's email added to attendees |
| 7I.4.3 | Cancel an assignment (status ≠ Active) | On next sync, that email removed from attendees |
| 7I.4.4 | Employee with role EMPLOYEE assigned to the project | NOT added — only PM/OM roles become attendees |
| 7I.4.5 | Project with > `Config.CALENDAR.MAX_ATTENDEES` PM/OM | Attendee list capped at the config value |
| 7I.4.6 | Employee with missing email | Silently skipped (not added, not errored) |
| 7I.4.7 | Employee with malformed email | Silently skipped |
| 7I.4.8 | `Config.CALENDAR.REMINDER_MINUTES = [60, 1440]` (default) | Event has 2 popup reminders (1h, 1d) |
| 7I.4.9 | Change `REMINDER_MINUTES` to `[]` | Next sync clears all popup reminders |
| 7I.4.10 | `Config.CALENDAR.SEND_INVITES = true` | On first insert, Google sends invitation email to attendees |

### 7I.5 Best-effort semantics

| # | Step | ✅ Expected |
|---|---|---|
| 7I.5.1 | Revoke calendar OAuth → attempt project.create | Project write succeeds; `CalendarSyncMap` row written with `status=Failed` + `errorMessage`; audit log warns |
| 7I.5.2 | Delete the calendar out-of-band → `project.update` | Sync fails silently; next `bootstrap` call re-creates calendar; sweep re-pushes events |
| 7I.5.3 | `CalendarService` throws unexpectedly | Parent write NOT rolled back; failure logged; row transitions to `Failed` |
| 7I.5.4 | Manual edit event title on Google side → run reconciliation | Title reverts to ERP-owned value; server-authoritative confirmed |
| 7I.5.5 | Manual edit event date on Google side → run reconciliation | Date reverts to ERP-owned value |
| 7I.5.6 | Attendee's personal reminder on their calendar copy | Preserved on their side — ERP only owns the org-calendar-side reminders |

### 7I.6 Nightly reconciliation

| # | Step | ✅ Expected |
|---|---|---|
| 7I.6.1 | Manually invoke `runDailyReminders()` | `summary.calendar = { checked, synced, failed, skipped, errors }` present |
| 7I.6.2 | `Config.CALENDAR.SWEEP_BATCH_SIZE = 5` → 20 Pending rows | Sweep processes 5 per invocation, least-retried first |
| 7I.6.3 | Row with high `retryCount` still failing | Stays in queue; row's `retryCount` bumped again; `errorMessage` refreshed |
| 7I.6.4 | Row corresponding to a soft-deleted project | Sweep sees `isDeleted`, deletes the event, marks map row `Skipped` |
| 7I.6.5 | Feature disabled runtime → sweep runs | Returns `{ ok: false, reason: 'disabled' }`; no calendar calls made |
| 7I.6.6 | Trigger admin: `installNotificationTriggers()` (calendar rides the same nightly trigger) | Calendar sweep fires nightly along with the reminder sweeps |

### 7I.7 UI: status page

| # | Step | ✅ Expected |
|---|---|---|
| 7I.7.1 | Open `#/calendar` as Admin | 4 stat cards (Synced / Pending / Failed / Skipped); "Open calendar" link visible; "Run reconciliation" enabled |
| 7I.7.2 | Filter by status = Failed | Table shows only Failed rows; error preview visible under subject |
| 7I.7.3 | Click "Sync" on a project row | Toast "Resynced: 1 project + N milestone(s)"; stats + table refresh |
| 7I.7.4 | Click "Run reconciliation" | Toast summary; stats + table refresh |
| 7I.7.5 | Open `#/calendar` as PM (own scope) | Only rows for projects they're assigned to OR manage; no "Sync" button for other projects |
| 7I.7.6 | Open `#/calendar` as Employee (own scope) | Only rows for projects they're assigned to; no `sync` action; "Run reconciliation" disabled |
| 7I.7.7 | Refresh button reloads status + list | Confirmed |

### 7I.8 Server enforcement + edge cases

| # | Step | ✅ Expected |
|---|---|---|
| 7I.8.1 | Craft RPC to `calendar.resyncProject` for a project the caller can't touch | PERMISSION_DENIED |
| 7I.8.2 | Craft RPC to `calendar.setEnabled` as Employee | PERMISSION_DENIED (needs `calendar.sync` scope `all`) |
| 7I.8.3 | Craft RPC to `calendar.runDailySync` as Employee | PERMISSION_DENIED |
| 7I.8.4 | Craft RPC to `calendar.list` as any authenticated user | Returns only rows the caller's scope allows |
| 7I.8.5 | Project with `syncCalendar='false'` (string) | Treated as opt-out (case-insensitive comparison) |
| 7I.8.6 | Empty `Projects.syncCalendar` cell on a legacy row | Treated as opt-IN (default true) |
| 7I.8.7 | Every sync writes `AuditLogs` row with `module=calendar` | Confirmed |

---

## 7J. Dark mode (Phase 2j)

### 7J.1 Migration & first paint

| # | Step | ✅ Expected |
|---|---|---|
| 7J.1.1 | Fresh install → `runInstall()` → open `Users` sheet | New `theme` column present at the end of the header row |
| 7J.1.2 | Existing install → `migrateUserTheme()` on a workspace missing the column | Column appended, no data reshuffle, existing rows keep their values (blank in `theme`) |
| 7J.1.3 | Open app with no prior theme choice on a browser whose OS is set to dark mode | Page paints in dark theme immediately; no white flash |
| 7J.1.4 | Open app with `localStorage.erp.theme = 'light'` on a dark-OS browser | Page paints in light theme immediately (user choice wins over OS) |
| 7J.1.5 | Open app with `localStorage.erp.theme = 'auto'` and toggle the OS between dark and light while the tab is open | Effective theme flips live without reload; navbar toggle icon stays on `brightness_auto` |
| 7J.1.6 | Corrupt `localStorage.erp.theme` (set to `banana`) | Head script defaults to light, no exception in console |

### 7J.2 Top-bar toggle

| # | Step | ✅ Expected |
|---|---|---|
| 7J.2.1 | Click the navbar theme button | Cycle proceeds light → dark → auto → light; icon + tooltip update to reflect the CURRENT preference |
| 7J.2.2 | Click through the cycle while on the dashboard | Chart.js palette and legend text flip on every click; no dangling canvas |
| 7J.2.3 | Set to dark, refresh the page | Dark theme reapplied via the FOUC-prevention script; no white flash |
| 7J.2.4 | Set to dark, log out, land on Login page | Login page renders in dark theme (auth pages share the shell) |
| 7J.2.5 | Set to dark, log in as a different user whose server-side `theme='light'` | On login response, theme flips to light — the server value wins |

### 7J.3 Preferences → Appearance

| # | Step | ✅ Expected |
|---|---|---|
| 7J.3.1 | Open `#/preferences`, scroll to "Appearance" card | Three radios: Light / Dark / Auto; the currently-applied preference is pre-selected |
| 7J.3.2 | Pick a different radio | Theme applies instantly; toast is silent, status text shows "Theme set to ... Saved to your account." |
| 7J.3.3 | Simulate `auth.setTheme` failure (kill network) then pick a radio | Local theme still applies, `ERP.toast` shows soft warning "Theme saved locally, but the server could not persist it." |
| 7J.3.4 | Cycle the navbar toggle while on the preferences page | The radio group updates to match via the `themechange` listener |

### 7J.4 Palette + a11y

| # | Step | ✅ Expected |
|---|---|---|
| 7J.4.1 | With dark theme active, sample body text on card background via DevTools | Contrast ratio ≥ 4.5:1 (WCAG AA normal-text) — measured ≈ 14.2:1 |
| 7J.4.2 | Sample `.text-muted` on card background | Contrast ratio ≥ 4.5:1 — measured ≈ 7.3:1 |
| 7J.4.3 | Open a modal, submit a form, trigger validation errors | Bootstrap `.is-invalid` styling, `.invalid-feedback`, and `.alert-danger` still readable in dark |
| 7J.4.4 | Open every module page (Employees, Projects, Assignments, Budgets, Expenses, Cash Advances, Issues, Petty Cash, Budget Requests, Reports, Approvals, Import, Calendar sync) in dark theme | No obvious contrast failures, no hard-coded white boxes, no unreadable badges |
| 7J.4.5 | Toasts (success / warning / danger / info) | All four variants readable in dark theme |
| 7J.4.6 | Empty-state icons + text on any list page | Muted grey remains legible on the dark card |

### 7J.5 Charts

| # | Step | ✅ Expected |
|---|---|---|
| 7J.5.1 | Open the dashboard in dark theme | Line-chart accent, area fill, tick + grid colours all pulled from the dark palette |
| 7J.5.2 | Toggle to light via the navbar with the dashboard open | Charts destroy + recreate; colours flip; no console warnings |
| 7J.5.3 | Reload dashboard after theme change | Same rendering — no state drift |
| 7J.5.4 | Doughnut / bar charts | Category palette uses the dark-mode variant when applicable |

### 7J.6 Print stylesheet

| # | Step | ✅ Expected |
|---|---|---|
| 7J.6.1 | Set dark theme, open a data-heavy view (e.g. Reports), open Chrome Print Preview | Preview shows light palette (`#ffffff` background, dark text); no dark cards printed |
| 7J.6.2 | Print preview any modal / form | Sidebar, navbar, theme toggle, toasts, page loader, and button rows are hidden |
| 7J.6.3 | Cards + tables in print preview | Borders visible, no shadows, readable at A4 |

### 7J.7 Server-side enforcement

| # | Step | ✅ Expected |
|---|---|---|
| 7J.7.1 | Craft RPC to `auth.setTheme` with `theme='banana'` | ValidationError from `AuthValidator.validateSetTheme` — server rejects |
| 7J.7.2 | Craft RPC to `auth.setTheme` without a session token | UNAUTHENTICATED |
| 7J.7.3 | Successful `auth.setTheme` | Audit row written on module `user` with `oldValue.theme` and `newValue.theme` |
| 7J.7.4 | Set `Users.theme` to `dark` directly in the sheet, then `auth.me` | Response includes `user.theme='dark'`; client applies it on next reload |
| 7J.7.5 | Blank the `Users.theme` cell | `auth.me` normalises to `auto`; client falls back to OS |

### 7J.8 Feature flag

| # | Step | ✅ Expected |
|---|---|---|
| 7J.8.1 | Set `Config.FEATURES.DARK_MODE = false` and redeploy | Navbar theme button is still present in DOM (currently unenforced client-side; server-side theme still persists) |
| 7J.8.2 | If the future adds a client gate on `data-feature="DARK_MODE"` | Both the navbar toggle and the Preferences → Appearance card would hide together |

---

## 7K. Timesheet & billable hours (Phase 3a)

### 7K.1 Migration

| # | Step | ✅ Expected |
|---|---|---|
| 7K.1.1 | Fresh install (`runInstall()`) | `Timesheets` + `TimesheetEntries` sheets are created with the columns from `SCHEMA` (§3.4.17h / §3.4.17i) plus the standard audit columns |
| 7K.1.2 | Upgrading an existing workspace (`migrateAll()` or `migrateTimesheet()`) | Both sheets are created idempotently; running again is a no-op |
| 7K.1.3 | `Config.FEATURES.TIMESHEET` OFF | Sidebar `#/timesheets` link is hidden; server RPCs (`timesheet.*`) throw `Timesheet feature is disabled.` |
| 7K.1.4 | Toggle feature ON without a migration | If sheets don't exist yet, first save fails cleanly (repository throws sheet-not-found) — run `migrateTimesheet()` and retry |

### 7K.2 Employee — Draft / Save / Submit

| # | Step | ✅ Expected |
|---|---|---|
| 7K.2.1 | Login as Employee → sidebar → Timesheets → "My current week" | Weekly grid opens with 7 day columns headed by short-day label + date; one empty project row; Total = 0 |
| 7K.2.2 | Pick a project on the first row + enter 4 hours on Monday | Row total → 4, Day-total row → 4, Total card → 4, Billable card → 4 (billable defaults on) |
| 7K.2.3 | Add row → different project → 4 hours on Tuesday | Both rows visible; totals recompute |
| 7K.2.4 | Try to enter 25 hours on any day | Save is refused with "Total hours on YYYY-MM-DD (25) exceed the daily cap of 24" |
| 7K.2.5 | Enter 4.10 hours | Save is refused with "Hours must be a multiple of 0.25" |
| 7K.2.6 | Click Save draft | Toast "Saved."; URL becomes `#/timesheets/<id>`; status badge stays Draft |
| 7K.2.7 | Reload the page → same URL | Grid is restored from the server; totals match |
| 7K.2.8 | Click Submit for approval | Toast "Submitted for approval."; status badge → Submitted; Save / Submit / Delete buttons hidden |
| 7K.2.9 | List view now shows the row with Submitted badge | Metric card "This week · submitted" += 1 |

### 7K.3 Employee — Edit gates

| # | Step | ✅ Expected |
|---|---|---|
| 7K.3.1 | Open a Submitted week | Grid inputs are disabled; "Add project row" is disabled |
| 7K.3.2 | Try `timesheet.upsertWeek` on a Submitted week from the console | Throws `StateTransitionError` — "Cannot transition Submitted to edit." |
| 7K.3.3 | Open an Approved week | Grid inputs are disabled; only the "Save" button is absent (or disabled) |
| 7K.3.4 | Open a Locked week | No action buttons rendered; grid is read-only |

### 7K.4 PM — Approve / Reject

| # | Step | ✅ Expected |
|---|---|---|
| 7K.4.1 | Login as PM who owns Project X; Employee submitted a week with Project X entries | List view → filter "Awaiting my approval" → row appears |
| 7K.4.2 | Sidebar Approvals badge count includes the timesheet | Number matches |
| 7K.4.3 | Approval Inbox → filter "Timesheets" → the row is present with "12.5 h" amount cell | Approve inline button works |
| 7K.4.4 | Approve from the detail view | Status → Approved; employee gets an in-app notification and email |
| 7K.4.5 | Reject from the detail view with reason "Please split the Wed hours between projects" | Status → Rejected; employee sees a red banner "Rejected — please revise: …" on next open |
| 7K.4.6 | PM tries to approve another employee's timesheet whose entries touch NO PM-managed project | RPC throws `You cannot approve this timesheet.` (403) |

### 7K.5 OM / Admin — Approve / Lock

| # | Step | ✅ Expected |
|---|---|---|
| 7K.5.1 | Login as OM; open any Submitted timesheet | Approve / Reject buttons are visible regardless of which projects the entries touch |
| 7K.5.2 | Open an Approved timesheet | "Lock" button visible; click → status → Locked; employee gets the "Timesheet locked" notification |
| 7K.5.3 | Open the Locked timesheet | "Unlock" button visible for OM; regular Employee sees no editing controls |
| 7K.5.4 | Unlock → Approved | Status transitions back; audit log records both CLOSE (lock) and REOPEN (unlock) rows on module `timesheet` |
| 7K.5.5 | `timesheet.lock` with `ids: [id1, id2, badId, alreadyLockedId]` | `results[]` returns per-id status: `ok:true`, `ok:true`, `ok:false, error:'not-found'`, `ok:false, error:'invalid-state', status:'Locked'` |

### 7K.6 Finance — Read + billable-hours dashboard

| # | Step | ✅ Expected |
|---|---|---|
| 7K.6.1 | Login as Finance; open Dashboard | New "Billable hours · this week" card shows the sum from Approved-or-Locked timesheets |
| 7K.6.2 | Chart `billableHoursThisWeek` renders per-day bars (Mon..Sun) | Values match the sum of `entries.billable * hours` for Approved/Locked rows |
| 7K.6.3 | Finance cannot approve / reject a timesheet | Detail view hides those buttons |

### 7K.7 Director — Compliance card

| # | Step | ✅ Expected |
|---|---|---|
| 7K.7.1 | Login as Director; open Dashboard | "Timesheets this week" card shows Draft / Submitted / Approved counts |
| 7K.7.2 | Director cannot approve or edit | Only Read access; RPCs return 403 on attempts |

### 7K.8 Weekly reminder

| # | Step | ✅ Expected |
|---|---|---|
| 7K.8.1 | Simulate Friday 15:00 with `TimesheetService.runWeeklyReminderSweep()` while employees have Draft rows | Each employee with a Draft week receives a `TIMESHEET_WEEKLY_REMINDER` notification |
| 7K.8.2 | Run on any other day / time | Sweep no-ops (`skipped++`) |
| 7K.8.3 | `Config.TIMESHEET.REMINDER_ENABLED = false` | Sweep no-ops even on Friday |

### 7K.9 Auto-lock

| # | Step | ✅ Expected |
|---|---|---|
| 7K.9.1 | `Config.TIMESHEET.AUTO_LOCK_AFTER_DAYS = 0` (default) | `runAutoLockSweep()` no-ops |
| 7K.9.2 | Set to 14 → run against a workspace with Approved timesheets whose `weekEndDate` was > 14 days ago | Rows transition to Locked; `lockedBy = 'system'`; audit log records CLOSE with `reason: 'auto-lock'` |

### 7K.10 Feature flag

| # | Step | ✅ Expected |
|---|---|---|
| 7K.10.1 | `Config.FEATURES.TIMESHEET = false` | Sidebar entry hidden (via `data-feature="TIMESHEET"`); Approval-inbox filter chip hidden; RPC calls throw the disabled error |
| 7K.10.2 | Approval Inbox aggregator | Skips timesheet fanout when flag is off; other kinds still work |

### 7K.11 Notifications

| # | Step | ✅ Expected |
|---|---|---|
| 7K.11.1 | Preferences → Timesheet category | Toggle in-app + email; both default ON |
| 7K.11.2 | Turn email off, submit a new week | Approvers still see the bell notification; no email is sent to them for TIMESHEET_SUBMITTED |

---

## 7L. Client Portal (Phase 3c-α)

### 7L.1 Migration

| # | Step | ✅ Expected |
|---|---|---|
| 7L.1.1 | Run `migrateClientPortal()` on a fresh Sheet | Creates `ClientUsers` sheet with the full 12-column schema (id, clientId, email, passwordHash, displayName, status, lastLoginAt, failedLoginCount, passwordResetToken, passwordResetExpiry, invitedBy, invitedAt) + audit columns |
| 7L.1.2 | Run again on an existing Sheet | Idempotent — no duplicate rows; `_ensureColumns` no-ops |
| 7L.1.3 | Verify `Roles` sheet | Contains new `CLIENT` row after migration |
| 7L.1.4 | Verify `Permissions` sheet | Contains `portal.*` rows for the CLIENT role (`portal.read.own`, `portal.project.read.own`, `portal.milestone.read.own`, `portal.files.read.own`, `portal.profile.read.own`, `portal.profile.update.own`) |
| 7L.1.5 | `migrateAll()` includes `migrateClientPortal` | Runs in order after `migrateTimesheet` |

### 7L.2 Provision a client portal user

| # | Step | ✅ Expected |
|---|---|---|
| 7L.2.1 | Manually insert a `ClientUsers` row (via Sheet or a future admin UI) | `clientId` FK to an existing `Clients` row; `passwordHash` via `Hasher.hash`; `status=Active` |
| 7L.2.2 | Open `<script-url>/exec?app=portal` in a private browser | Portal shell paints with "Sign in to view your projects" login card |
| 7L.2.3 | Verify network tab | Only `portal.js.html` (+ Head + PortalTopBar) inline, zero staff module JS loaded |

### 7L.3 Login / logout / me

| # | Step | ✅ Expected |
|---|---|---|
| 7L.3.1 | Login with valid credentials | Redirect to `#/dashboard`; user menu shows `displayName + clientName`; session token stored under `localStorage['erp.portal.session']` (staff session under `erp.session` is untouched) |
| 7L.3.2 | Reload page while signed in | `portal.auth.me` bootstraps; user + permissions rehydrated; dashboard renders |
| 7L.3.3 | Login with wrong password 8 times | Row flips to `status=Locked`; next attempt returns "Account locked after too many failed attempts." |
| 7L.3.4 | Login while the linked `Clients` row has `isDeleted=true` | Denied with "Client account is no longer available." |
| 7L.3.5 | Sign out via user menu | `portal.auth.logout` audits the event; localStorage cleared; redirected to `#/login` |
| 7L.3.6 | Sign in to portal + sign in to staff app in the same browser (two tabs) | Both sessions coexist — `erp.session` (staff) and `erp.portal.session` (client) do not collide |

### 7L.4 Password reset

| # | Step | ✅ Expected |
|---|---|---|
| 7L.4.1 | Forgot → enter email → submit | Toast + email with a reset link containing `?app=portal&route=reset&token=…&email=…`; link opens the portal reset page (not the staff one) |
| 7L.4.2 | Reset with expired token (> 30 min old) | "Invalid or expired reset link." |
| 7L.4.3 | Reset succeeds | All live sessions for the user are destroyed; email confirmation is sent; user is bounced to `#/login` |
| 7L.4.4 | Change password from Profile | Requires old + new; on success signs out and prompts re-login |

### 7L.5 Dashboard

| # | Step | ✅ Expected |
|---|---|---|
| 7L.5.1 | Dashboard KPI cards | Counts scope to the caller's `clientId` only — never shows any other tenant's project |
| 7L.5.2 | Next milestone | Displays the earliest not-Completed milestone across the tenant's active projects; badge "Overdue" if `dueDate < today` |
| 7L.5.3 | Upcoming table | Truncated to 5; sorted by `dueDate` asc |
| 7L.5.4 | Client has zero projects | Dashboard renders with 0 counts + "No upcoming milestones yet." (no crash) |

### 7L.6 Project list + detail

| # | Step | ✅ Expected |
|---|---|---|
| 7L.6.1 | Projects page | Only projects where `Project.clientId === session.clientId` appear; sorted Active-first then start-date desc |
| 7L.6.2 | Card fields | Shows projectNumber, name, description (truncated), status badge, progress bar, milestoneCount, endDate/startDate |
| 7L.6.3 | Card omits staff fields | No manager name, no contract value, no notes, no internal drive folder ID |
| 7L.6.4 | Click card → project detail | Shows sanitised project + full milestone list; renders progress % |
| 7L.6.5 | Enter a foreign project ID in the URL hash (`#/project/<other-tenant-project-id>`) | Server returns `NotFound` (not `PermissionDenied` — that would leak existence); UI shows the error alert |

### 7L.7 Documents

| # | Step | ✅ Expected |
|---|---|---|
| 7L.7.1 | Documents page loads project selector | Populated with only the caller's own projects |
| 7L.7.2 | Select a project with files under `contracts/`, `photos/`, `reports/` | Files listed grouped by subfolder, newest first; each row shows filename, size, mimeType icon, updated date, and opens Drive URL in a new tab |
| 7L.7.3 | Project has files only in `receipts/` | Documents page shows the empty state — receipts subfolder is intentionally hidden |
| 7L.7.4 | Set `Config.PORTAL.VISIBLE_SUBFOLDERS = ['photos']` and reload | Only `photos/` files appear; other subfolders vanish |
| 7L.7.5 | Set `Config.PORTAL.ALLOW_DOCUMENTS = false` | `portal.files.list` returns `{rows: [], disabled: true}`; page shows an empty state |
| 7L.7.6 | Project has no `driveFolderId` (project failed folder creation at insert time) | Empty state, no crash |

### 7L.8 Tenant isolation invariants

| # | Step | ✅ Expected |
|---|---|---|
| 7L.8.1 | Payload smuggling — send `portal.project.list` with a forged `clientId` in the payload | Server ignores it; response contains only the caller's own projects |
| 7L.8.2 | Payload smuggling — send `portal.project.get` with a foreign `id` | `NotFound` (not `PermissionDenied`) |
| 7L.8.3 | Payload smuggling — send `portal.files.list` with a foreign `projectId` | `NotFound` |
| 7L.8.4 | Session forgery — take a staff session token and hit `portal.dashboard` | Denied by `_clientOnly` guard with `PermissionError` |
| 7L.8.5 | Session forgery — take a CLIENT session token and hit a staff `expense.list` RPC | Denied by `PermissionService.require` — CLIENT holds no `expense.*` grants |

### 7L.9 Feature flag

| # | Step | ✅ Expected |
|---|---|---|
| 7L.9.1 | `Config.FEATURES.CLIENT_PORTAL = false` | `Router.doGet(?app=portal)` falls back to staff shell (no portal HTML served); every `portal.*` RPC throws "Client Portal is disabled." from `_requireFeature` |
| 7L.9.2 | Flip back to true | All portal routes work again without re-migration |

### 7L.10 Session TTL + lock-out isolation

| # | Step | ✅ Expected |
|---|---|---|
| 7L.10.1 | Sign in without "Remember me" | Session expires after `Config.PORTAL.SESSION_IDLE_MINUTES` idle (default 2 h) — much shorter than staff 8 h |
| 7L.10.2 | Sign in with "Remember me" | Session lives up to `Config.PORTAL.SESSION_REMEMBER_DAYS` (default 7 d) — much shorter than staff 30 d |
| 7L.10.3 | Trigger 8 bad passwords for a portal user | Portal user's `failedLoginCount` hits `Config.PORTAL.LOGIN_MAX_ATTEMPTS`; row goes Locked; a staff user with an unrelated email is NOT affected |

### 7L.11 Audit

| # | Step | ✅ Expected |
|---|---|---|
| 7L.11.1 | Verify `AuditLogs` sheet after login / logout / bad password | Rows land under module `clientAuth` with correct `action` (`LOGIN`, `LOGOUT`, `LOGIN_FAILED`) |
| 7L.11.2 | Failed login reasons distinguishable | Bad email → reason `unknown_email`; bad password → `bad_password`; locked account → `locked`; deleted client → `client_deleted` |
| 7L.11.3 | Password reset flow | `PASSWORD_RESET` audits with `stage: 'requested'` then `stage: 'completed'` |

---

## 7M. Notifications multi-channel — Telegram + Google Chat (Phase 3g)

### 7M.1 Migration & schema

| # | Step | ✅ Expected |
|---|---|---|
| 7M.1.1 | Run `migrateAll()` (or `migrateNotificationChannels()`) on an existing workspace | Console reports `NotificationChannel migration:` with columns added on `Notifications` + `UserPreferences` and `UserNotificationChannels` sheet created (if missing) |
| 7M.1.2 | Re-run the migration | Second run is a no-op — no columns / sheets duplicated |
| 7M.1.3 | Inspect `Notifications` header row | 8 new columns present at the end: `telegramStatus`, `telegramAttempts`, `telegramSentAt`, `telegramError`, `chatStatus`, `chatAttempts`, `chatSentAt`, `chatError` |
| 7M.1.4 | Inspect `UserPreferences` header row | `telegramEnabled` + `chatEnabled` present |
| 7M.1.5 | Inspect `UserNotificationChannels` header row | Matches the schema in `docs/02` §3.4.18b (`id`, `userId`, `channel`, `identifier`, `displayName`, `verificationCode`, `verificationExpiresAt`, `status`, `verifiedAt`, `lastSendAt`, `lastError`, + audit columns) |

### 7M.2 Feature flag gating

| # | Step | ✅ Expected |
|---|---|---|
| 7M.2.1 | With `Config.FEATURES.TELEGRAM = false` AND `Config.FEATURES.GOOGLE_CHAT = false`, open Preferences | The category table shows only In-app + Email columns; the two "Connected channels" cards are hidden entirely |
| 7M.2.2 | Emit any notification (e.g. submit an expense) | `Notifications` row lands with `telegramStatus = ''` and `chatStatus = ''`; workers ignore the row |
| 7M.2.3 | Enable `Config.FEATURES.TELEGRAM = true` but do NOT set `TELEGRAM_BOT_TOKEN` | Preferences page still hides the Telegram column (because `channels.getStatus.features.telegram === false`); calling `channels.telegram.generateCode` from a console throws "Telegram is not enabled" |
| 7M.2.4 | Set `TELEGRAM_BOT_TOKEN` via `setupTelegramBot('<token>')` | `getMe` round-trip succeeds; token persisted; `channels.getStatus.features.telegram = true` |

### 7M.3 Telegram — bot setup

| # | Step | ✅ Expected |
|---|---|---|
| 7M.3.1 | Run `setupTelegramBot('bad-token')` | Throws `Telegram token rejected: <description>`; nothing persisted |
| 7M.3.2 | Run `setupTelegramBot('<real-token>')` | Returns `{ ok: true, tokenPreview, botName: '@…' }`; `ScriptProperties.TELEGRAM_BOT_TOKEN` set |
| 7M.3.3 | Run `setupTelegramBot('')` | Clears the property; `channels.getStatus.features.telegram = false` |
| 7M.3.4 | Run `installNotificationChannelTriggers()` | Three triggers appear in Apps Script UI: `processTelegramQueue` (every 15 min), `processGoogleChatQueue` (every 15 min), `pollTelegramUpdates` (every 5 min) |
| 7M.3.5 | Re-run the installer | Existing triggers are skipped — no duplicates |

### 7M.4 Telegram — link flow

| # | Step | ✅ Expected |
|---|---|---|
| 7M.4.1 | On Preferences page click "Generate link code" | An `alert()` shows `Telegram link code: 123456` + instructions; card flips to "Awaiting /link" with expiry countdown |
| 7M.4.2 | In the actual Telegram bot, send `/start` | Bot replies with welcome + `/help` instructions |
| 7M.4.3 | Send `/link 123456` | Bot confirms "Linked successfully"; Preferences card shows "Linked" badge + `@handle`; `UserNotificationChannels` row now has `status = Active`, `identifier = <chatId>`, `verifiedAt` set, `verificationCode = ''` |
| 7M.4.4 | Send `/link 999999` (wrong code) | Bot replies "Code not recognised or expired"; no row updated |
| 7M.4.5 | Wait `> LINK_CODE_TTL_MINUTES` (default 15 min) then send `/link <original>` | Bot replies "Code expired"; user must regenerate |
| 7M.4.6 | Click "Test send" | Bot delivers a "Test message" to the chat; toast confirms |
| 7M.4.7 | Click "Unlink" in the UI | Confirm dialog → row flips to `Disabled`; Preferences card back to "Not linked"; a courtesy notice arrives in Telegram |
| 7M.4.8 | Alternate: in Telegram send `/unlink` | Same outcome server-side; UI reflects Disabled on next `channels.getStatus` |

### 7M.5 Telegram — outbound queue

| # | Step | ✅ Expected |
|---|---|---|
| 7M.5.1 | With an Active Telegram binding, toggle `Approvals → Telegram` ON in Preferences and Save | `UserPreferences` row for `Approval` category has `telegramEnabled = true` |
| 7M.5.2 | Submit an expense that routes to the current user | `Notifications` row for the current user has `telegramStatus = 'pending'`; in-app row also lands |
| 7M.5.3 | Wait until the next `processTelegramQueue` tick (or run manually) | Row flips to `telegramStatus = 'sent'`, `telegramSentAt` populated; Telegram chat receives the message with title + body + "Open in ERP" link |
| 7M.5.4 | Simulate a transient failure (temporarily set an invalid bot token) then run the worker | Row stays `pending` with `telegramError` filled + `telegramAttempts += 1` |
| 7M.5.5 | Restore the token and run the worker until success OR the 5th attempt | Success flips to `sent`; 5th attempt exhausts → `failed` |
| 7M.5.6 | Toggle Approval → Telegram OFF and save; submit another expense | New Notifications row has `telegramStatus = ''` (never queued) |
| 7M.5.7 | Simulate no binding (delete row / set Disabled), toggle back ON, submit expense | Row's `telegramStatus = ''` (channel disabled at the emit layer since binding is not Active) |

### 7M.6 Google Chat — bind flow

| # | Step | ✅ Expected |
|---|---|---|
| 7M.6.1 | With `Config.FEATURES.GOOGLE_CHAT = true`, open Preferences | "Google Chat" card visible; Chat column visible in the table |
| 7M.6.2 | Paste an invalid URL (`https://example.com/webhook`) and click "Save + test" | Toast shows `Webhook URL must be hosted on chat.googleapis.com.`; nothing persisted |
| 7M.6.3 | Paste a webhook URL missing `key=` and `token=` params | Toast shows `Webhook URL must include key= and token= query parameters.` |
| 7M.6.4 | Paste a valid personal webhook URL from a Google Chat space | Test message posts to the space; card shows "Verified" badge; row `status = Active`, `verifiedAt` set |
| 7M.6.5 | Click "Test send" | Second test message arrives; `lastSendAt` updated |
| 7M.6.6 | Click "Unlink" | Row `status = Disabled`, `identifier` cleared; card back to unbound state |

### 7M.7 Google Chat — outbound queue

| # | Step | ✅ Expected |
|---|---|---|
| 7M.7.1 | Toggle `System → Chat` ON in Preferences and Save | `UserPreferences.chatEnabled = true` for `System` |
| 7M.7.2 | Trigger any `System`-category notification (e.g. `NotificationService.emit* System` via a controller test) | `chatStatus = 'pending'` on the row |
| 7M.7.3 | Run `processGoogleChatQueue()` | Row flips to `sent`; Chat space receives markdown-formatted message with `*bold*` + `<URL|Open in ERP>` link |
| 7M.7.4 | Corrupt the webhook URL server-side (edit sheet) and run the worker | Non-retryable (403/404) → row flips to `failed` immediately (attempts = 1); no infinite retry loop |
| 7M.7.5 | Restore URL; verify subsequent notifications resume successfully | Yes, next tick delivers |

### 7M.8 Audit + observability

| # | Step | ✅ Expected |
|---|---|---|
| 7M.8.1 | Inspect `AuditLogs` after `generateLinkCode` | Row on module `notificationChannel`, action `LINK`, `newValue` carries `status: 'code_issued'` |
| 7M.8.2 | Inspect `AuditLogs` after `/link CODE` succeeds | Row on module `notificationChannel`, action `LINK`, `newValue.identifier` set |
| 7M.8.3 | Inspect `AuditLogs` after `/unlink` | Row on module `notificationChannel`, action `UNLINK`, `oldValue.identifier` present |
| 7M.8.4 | Inspect `AuditLogs` after a successful outbound send | Row on module `notificationChannel`, action `SEND`, `newValue` carries `channel`, `userId`, `bindingId`, `category`, `type`, `ok: true` |
| 7M.8.5 | Inspect `AuditLogs` after a terminal-failed send (attempts exhausted) | Row on module `notificationChannel`, action `SEND`, `newValue.ok: false`, `newValue.error` populated |
| 7M.8.6 | Trigger 3 retryable failures then success | Only ONE `SEND` audit row (the final success) — retries do NOT audit per attempt |

### 7M.9 Security invariants

| # | Step | ✅ Expected |
|---|---|---|
| 7M.9.1 | Inspect any RPC response for a raw bot token or webhook URL from another user | No response ever contains someone else's identifier or the raw bot token; `identifierPreview` truncates Chat URLs |
| 7M.9.2 | Attempt to call `channels.telegram.generateCode` while unauthenticated | Returns `PERMISSION_DENIED` (session guard) |
| 7M.9.3 | Attempt to bind a webhook URL for a different `userId` via a crafted payload | Server ignores payload's `userId`; binding always operates on `ctx.userId` |
| 7M.9.4 | Confirm `appsscript.json` still has `access: DOMAIN` | No change from Phase 3c — no `doPost`, no `ANYONE_ANONYMOUS` |
| 7M.9.5 | Confirm bot token never appears in `console.log` output during setup / poll / send | Only preview form (`1234…:AA…`) is ever logged |

---

## 8. Approval Inbox

| # | Step | ✅ Expected |
|---|---|---|
| 8.1 | Login as Finance → Approvals nav | Inbox lists all items where current step = user's role |
| 8.2 | Click item → opens detail modal with approve/reject buttons | Both actions work; row leaves inbox |
| 8.3 | Bell badge shows unread count | Updates on refresh |
| 8.4 | Filter by module (Budget vs Expense vs Cash Advance vs Petty Cash) | Correct subset shown |
| 8.5 | Empty state | "Nothing to approve" with inbox icon |

---

## 9. Dashboards

### 9.1 Director
| # | Step | ✅ Expected |
|---|---|---|
| 9.1.1 | Login as Director → Dashboard | KPI tiles (total contract, active projects, pending approvals, monthly burn, outstanding cash advances, open issues) |
| 9.1.2 | Chart 1: projects by status (donut) | Renders |
| 9.1.3 | Chart 2: monthly expense trend (line) | Renders |
| 9.1.4 | Table: top 5 over-budget projects | Renders with No. column |
| 9.1.5 | Table: escalated issues (Phase 2c) | Rows for `escalated=true` items with priority + age |
| 9.1.6 | KPI: Petty cash on hand (Phase 2d) | Sum of currentBalance across all Active funds |

### 9.2 PM
| # | Step | ✅ Expected |
|---|---|---|
| 9.2.1 | Login as PM (budi.santoso) | KPIs: my active projects, team headcount, awaiting my approval, overdue milestones, open issues on my projects |
| 9.2.2 | Table: my projects with progress bars | Shows only assigned projects |
| 9.2.3 | Chart: team allocation | Renders |
| 9.2.4 | Table: escalated issues on my projects (Phase 2c) | Filtered to my portfolio |

### 9.3 Finance
| # | Step | ✅ Expected |
|---|---|---|
| 9.3.1 | Login as Finance | KPIs: pending approvals, cash out this month, YTD expense, outstanding cash advances, advances-ready-to-disburse |
| 9.3.2 | Chart: expense by category | Renders |
| 9.3.3 | Table: pending expenses | Rows |
| 9.3.4 | Table: outstanding cash advances (Phase 2b) | Rows with days-since-disburse + overdue badge for advances past `expectedSettlementDate` |
| 9.3.5 | KPI: Petty cash to action (Phase 2d) | Count of entries in Submitted + Approved-pending-Post statuses |
| 9.3.6 | Table: Funds below threshold (Phase 2d) | Only funds where currentBalance <= replenishThreshold |

### 9.4 Employee
| # | Step | ✅ Expected |
|---|---|---|
| 9.4.1 | Login as Employee | KPIs: my active assignments, my utilization, my pending expenses, my cash advances open, issues on my plate |
| 9.4.2 | Table: my current assignments | Shows only own |
| 9.4.3 | Table: my cash advances awaiting settlement (Phase 2b) | Rows with expected-settlement date + overdue flag |
| 9.4.4 | Table: my issues (Phase 2c) | Rows for assigned-to-me + reported-and-awaiting-my-verify |
| 9.4.5 | KPI: Petty cash I hold (Phase 2d) | Sum of currentBalance for funds where user is custodian |
| 9.4.6 | Table: funds I hold (Phase 2d) | Row per fund with balance vs. threshold |
| 9.4.5 | 🔒 No pending-approvals tile shown (Employee has no approval scope) |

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

## 13. Responsive & cross-device

**Purpose.** The app renders in a single-page HtmlService dialog with
Bootstrap 5. It's designed desktop-first but the sidebar collapses and
tables scroll horizontally on narrow viewports. Run this pass on every
release; a broken layout on tablet is a P1 for internal deployment and a
P0 if we open to external users.

### 13.1 Test matrix

Test each `viewport` at each `zoom`. Any table showing horizontal overflow
without a scroll gesture, any text truncated to 0 width, any button hidden
under the bottom bar, or any modal breaking out of the viewport is a fail.

| Class | Viewport (CSS px) | Representative device | Zoom levels |
|---|---|---|---|
| Mobile-S | 360 × 640 | Small Android | 100% |
| Mobile-M | 390 × 844 | iPhone 14/15 | 100%, 150% |
| Mobile-L | 428 × 926 | iPhone 14 Pro Max | 100% |
| Tablet-P | 768 × 1024 | iPad portrait | 100% |
| Tablet-L | 1024 × 768 | iPad landscape | 100% |
| Desktop-S | 1280 × 800 | 13" laptop | 100%, 125% |
| Desktop-L | 1920 × 1080 | Full HD | 100% |

**How to test:** Chrome DevTools → Toggle device toolbar (`Ctrl/⌘ + Shift + M`)
→ choose viewport. Or resize the browser window and use `document.documentElement.clientWidth`
in the console to confirm.

### 13.2 Layout checklist per viewport

Run once on **Mobile-M** and once on **Tablet-P** at minimum; the desktop
sizes are covered by daily development.

| # | Screen | ✅ Expected |
|---|---|---|
| 13.2.1 | Login | Form horizontally centered, inputs 100% width up to 480 px cap, no horizontal scroll |
| 13.2.2 | AppShell — first paint | Sidebar collapses to a hamburger; navbar shows role badge + bell only (no side padding gap) |
| 13.2.3 | Sidebar (opened via hamburger) | Slides in from left as an overlay; taps outside close it; scrollable if the item list is longer than viewport |
| 13.2.4 | Dashboard KPI tiles | Stack vertically (1 column) on Mobile; 2×2 on Tablet-P |
| 13.2.5 | Dashboard charts | Charts resize to container; no chart escapes its card |
| 13.2.6 | Employee list table | Table has a horizontal scroll wrapper (`.table-responsive`); first column (No.) is readable without scroll |
| 13.2.7 | Project detail tabs | Tab bar wraps to a second row if it overflows; no tab is cut off |
| 13.2.8 | Assignment modal | Modal fits within the viewport with 16 px margin; scrolls internally if content is tall; footer buttons visible |
| 13.2.9 | Budget detail with 8+ MA rows | Table scrolls horizontally; sticky header not required (nice-to-have) |
| 13.2.10 | Expense create with 3 attachments | Thumbnails wrap into a grid; per-thumbnail delete "×" reachable by tap |
| 13.2.11 | Approval inbox | Row card layout stacks amount + date below the title on Mobile; single-column on Mobile, two-column on Tablet |
| 13.2.12 | Bell dropdown | Opens as a full-width sheet on Mobile; anchored to the bell on Tablet+ |
| 13.2.13 | Toast notification | Positioned bottom-center on Mobile, bottom-right on Tablet+; auto-dismisses; readable |
| 13.2.14 | Preferences page | Two-column checkbox grid collapses to one column on Mobile; save button sticky-bottom on Mobile is nice-to-have |
| 13.2.15 | Empty state | Icon + text centered in the empty row; not clipped |
| 13.2.16 | Error state | Error text + retry link visible without horizontal scroll |
| 13.2.17 | Long employee name (40+ chars) | Truncates with ellipsis; full name available on tap/hover (title attribute) |
| 13.2.18 | Big money (Rp 1.250.000.000) | Renders on one line inside its cell OR wraps cleanly; no overflow into next column |

### 13.3 Interaction checklist

| # | Test | ✅ Expected |
|---|---|---|
| 13.3.1 | Tap a table row on Mobile | Opens detail; no accidental select of adjacent element |
| 13.3.2 | Swipe scroll a table horizontally | Smooth; no rubber-band clipping |
| 13.3.3 | Pinch-zoom | Browser default enabled (no meta viewport `user-scalable=no`) — allows accessibility zoom |
| 13.3.4 | Keyboard opens (Mobile) | Modal / form scrolls so the active input stays visible |
| 13.3.5 | Rotate device portrait ↔ landscape | Layout re-flows in ≤ 300 ms without visual jank |

### 13.4 Known limits

- Google Apps Script HtmlService cannot install a service worker or manifest; no PWA / offline / add-to-home for Phase 1.
- CSP is Google-controlled; custom `meta[http-equiv="Content-Security-Policy"]` tags are stripped.
- Some enterprise MDMs prevent iframe embedding; if a user reports "blank screen on mobile" and dev-tools shows an X-Frame-Options block, escalate to their IT.

Any failing row here is a follow-up ticket, not a ship-blocker unless it
prevents completing a business-critical flow on the majority target
(Tablet-P — the assumed deploy target for site supervisors).

---

## 14. Regression sign-off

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
| 13. Responsive & cross-device | | | |

A P0 in any 🔒 row blocks the release. A P1 in any ⚠️ row is a follow-up
ticket but does not block.
