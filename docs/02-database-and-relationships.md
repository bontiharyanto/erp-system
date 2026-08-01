# Doc 02 — Database Design & Data Relationships

## Section 3. Database Design (Google Sheets as RDB)

### 3.1 Design Philosophy

Karena Google Sheets **tidak native relational**, kita harus:

1. **Simulasi Primary Key** dengan ULID-style ID (26 char, sortable, no collision).
2. **Simulasi Foreign Key** dengan kolom `xxxId` yang me-referensikan ID di sheet lain.
3. **Simulasi Constraint** dengan validasi di service layer (server-side).
4. **Simulasi Index** dengan menyimpan lookup map di CacheService.
5. **Simulasi Transaction** dengan LockService + batch write + rollback-on-error di code.
6. **Immutable Audit** append-only sheet.

### 3.2 ID Generation Strategy

```javascript
// Utilities/idGenerator.js (contoh — akan diimplementasi di Phase 1)
function generateId(prefix) {
  const timestamp = Date.now().toString(36);         // sortable
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${timestamp}${random}`.toUpperCase();
  // Contoh: EMP_LX8K2H4A9M2F, PRJ_LX8K2HZP4X
}
```

Prefix per entitas: `USR`, `EMP`, `DEP`, `POS`, `CLI`, `PRJ`, `MIL`, `ASN`, `ISS`, `BCT` (BudgetCategory), `BDG`, `BDL` (BudgetDetail), `BRQ` (BudgetRequest, Phase 2e), `PCF` (PettyCashFund), `PCE` (PettyCashEntry), `PCA` (PettyCashAttachment), `PCR` (PettyCashReconciliation), `EXP`, `NTF`, `LOG`.

### 3.3 Sheet-per-Table Structure

**Setiap sheet punya row header standar** (row 1):
- Kolom pertama selalu `id` (Primary Key)
- Kolom terakhir selalu `createdAt`, `createdBy`, `updatedAt`, `updatedBy`, `isDeleted` (soft delete flag)
- Row 2 dan seterusnya adalah data
- Data validation applied via Apps Script setDataValidation di setup script

### 3.4 Table Definitions

Format kolom: `columnName : type : constraint`

#### 3.4.1 `Users`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `USR_*` |
| email | string | UNIQUE, NOT NULL, email format |
| passwordHash | string | NOT NULL (bcrypt-equivalent via custom impl or Utilities.computeDigest) |
| roleId | string | FK → Roles.id, NOT NULL |
| employeeId | string | FK → Employees.id, NULLABLE (admin bisa non-employee) |
| status | enum | Active, Inactive, Locked |
| lastLoginAt | datetime | nullable |
| failedLoginCount | number | default 0 |
| passwordResetToken | string | nullable, expires 1 jam |
| passwordResetExpiry | datetime | nullable |
| theme | enum | Phase 2j — `light` / `dark` / `auto`. Blank = `auto` (follow OS `prefers-color-scheme`). Written only by `AuthService.setTheme`; consumed on every login / `auth.me` response. |
| createdAt/By, updatedAt/By, isDeleted | audit | standard |

Index: email (in-memory cache map).

#### 3.4.2 `Roles`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `ROLE_*` (seeded, tidak generated) |
| code | string | UNIQUE (ADMIN, DIRECTOR, FINANCE, PM, OM, SUPERVISOR, EMPLOYEE) |
| name | string | Human-readable |
| description | string | |
| isSystem | boolean | true = tidak bisa dihapus |

Seeded on install.

#### 3.4.3 `Permissions`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK |
| roleId | string | FK → Roles.id |
| resource | string | mis. `project`, `employee`, `budget`, `assignment` |
| action | string | `create`, `read`, `update`, `delete`, `approve` |
| scope | string | `own`, `team`, `all` |

Composite unique: (roleId, resource, action, scope).

#### 3.4.4 `Employees`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `EMP_*` |
| employeeNumber | string | UNIQUE, format `EMP-YYYY-NNNN` |
| firstName | string | NOT NULL |
| lastName | string | NOT NULL |
| email | string | UNIQUE, email format |
| phone | string | |
| departmentId | string | FK → Departments.id |
| positionId | string | FK → Positions.id |
| joinDate | date | |
| employmentStatus | enum | Permanent, Contract, Intern, Probation |
| availabilityStatus | enum | Available, Busy, OnLeave, Unavailable |
| skills | string | comma-separated (Phase 1) or JSON array |
| certificates | string | JSON array |
| emergencyContactName | string | |
| emergencyContactPhone | string | |
| driveFolderId | string | Drive folder untuk dokumen |
| notes | text | |
| audit fields | | standard |

#### 3.4.5 `Departments`
`id (DEP_*)`, `code`, `name`, `managerId (FK Employees)`, `isDeleted`, audit.

#### 3.4.6 `Positions`
`id (POS_*)`, `code`, `name`, `level (Junior/Mid/Senior/Lead/Principal)`, `isDeleted`, audit.

#### 3.4.7 `Clients`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `CLI_*` |
| clientCode | string | UNIQUE, `CLI-NNNN` |
| companyName | string | NOT NULL |
| industry | string | |
| address | string | |
| city | string | |
| country | string | |
| contactPersonName | string | primary contact |
| contactPersonEmail | string | |
| contactPersonPhone | string | |
| contractInfo | text | ringkasan kontrak |
| driveFolderId | string | folder client di Drive |
| notes | text | |
| audit fields | | standard |

*Note: Untuk multi-contact-person, disediakan sheet `ClientContacts` (Phase 2). Di MVP satu contact primary sudah cukup untuk IT services.*

#### 3.4.8 `Projects`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `PRJ_*` |
| projectNumber | string | UNIQUE, `PRJ-YYYY-NNNN` |
| name | string | NOT NULL |
| clientId | string | FK → Clients.id, NOT NULL |
| projectType | enum | FixedPrice, TimeAndMaterials, Retainer, Internal |
| priority | enum | Low, Medium, High, Critical |
| status | enum | Draft, Active, OnHold, Completed, Cancelled |
| location | string | mostly Remote/Office untuk IT |
| startDate | date | |
| endDate | date | |
| contractValue | number | in local currency |
| currency | string | default IDR |
| progress | number | 0–100 (manual atau auto dari milestones) |
| managerId | string | FK → Employees.id (primary PM; multiple PM via Assignments) |
| driveFolderId | string | |
| description | text | |
| notes | text | |
| syncCalendar | boolean | Phase 2i — per-project Google Calendar sync opt-out. Empty/`true` means the project + all its milestones are pushed to the org calendar; `false` opts them out entirely (map rows become `Skipped` and events are deleted). |
| audit fields | | |

#### 3.4.9 `ProjectMilestones`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `MIL_*` |
| projectId | string | FK → Projects.id |
| name | string | NOT NULL |
| description | text | |
| dueDate | date | |
| completedAt | datetime | nullable |
| status | enum | Pending, InProgress, Completed, Overdue |
| weight | number | 0–100, sum per project = 100 (untuk progress calc) |
| order | number | sort order |
| audit fields | | |

#### 3.4.10 `ProjectAssignments` ⭐ (Many-to-Many core)
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `ASN_*` |
| projectId | string | FK → Projects.id, NOT NULL |
| employeeId | string | FK → Employees.id, NOT NULL |
| role | enum | ProjectManager, OperationManager, SiteSupervisor, TechLead, Developer, Engineer, QA, Designer, DevOps, Consultant, Support |
| assignmentStatus | enum | Active, Completed, Suspended, Cancelled |
| allocationPercentage | number | 0–100 |
| startDate | date | NOT NULL |
| endDate | date | nullable (open-ended) |
| remarks | text | |
| audit fields | | |

**Composite Unique**: (projectId, employeeId, role, startDate) — cegah duplicate exact.

**Business rule**: multiple entries dengan role sama diperbolehkan (multiple PM per project). Historical entries dengan status Completed/Cancelled tetap disimpan.

#### 3.4.11 `ProjectIssues` (Phase 2c)
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `ISS_*` |
| issueNumber | string | UNIQUE, `ISS-YYYY-NNNN` |
| projectId | string | FK → Projects.id |
| milestoneId | string | FK → ProjectMilestones.id (nullable — flags milestone risk) |
| title | string | required, 3..200 chars |
| description | text | ≤ 4000 chars |
| category | enum | Bug / Blocker / ChangeRequest / Question / Risk |
| priority | enum | Low / Medium / High / Critical (drives SLA) |
| riskLevel | enum | Low / Medium / High |
| status | enum | Open / InProgress / Resolved / Closed |
| reportedBy | string | FK → Users.id |
| reportedAt | datetime | required at insert |
| assignedTo | string | FK → Users.id (nullable while Open) |
| assignedAt | datetime | |
| assignedBy | string | FK → Users.id |
| startedAt | datetime | set on Open → InProgress |
| dueDate | date | optional target date |
| resolvedAt | datetime | set on Resolved |
| resolvedBy | string | FK → Users.id |
| resolution | text | required on Resolved, 10..2000 chars |
| closedAt | datetime | set on Closed |
| closedBy | string | FK → Users.id |
| reopenedAt | datetime | set on Reopen (Closed/Resolved → Open) |
| reopenedBy | string | FK → Users.id |
| reopenReason | text | required on Reopen, 5..500 chars |
| rootCause | text | optional post-mortem field |
| lessonsLearned | text | optional post-mortem field |
| escalated | boolean | true once SLA breached OR manually escalated; cleared by Reopen |
| escalatedAt | datetime | |
| escalatedBy | string | FK → Users.id ('system' for SLA sweep) |
| escalatedTo | string | FK → Users.id (nullable) |
| escalationReason | text | 5..500 chars |
| tags | string | comma-separated free text, ≤ 500 chars |
| notes | text | ≤ 2000 chars |
| audit fields | | |

**State transitions**:
```
Open ──assign──▶ Open (assignedTo set)
   │
   └── start ─▶ InProgress ─ resolve ─▶ Resolved ─ close ─▶ Closed
                     │             │           │
                     └── reopen ───┴───────────┴──▶ Open  (clears `escalated`)
```

**Escalation**: `Config.ISSUE.SLA_DAYS_BY_PRIORITY` (Critical 1d, High 3d, Medium 7d, Low 14d, from `reportedAt`). `ReminderService` sets `escalated = true` once when breached; PMs + reporter + assignee + `escalatedTo` receive `ISSUE_ESCALATED`.

#### 3.4.11a `IssueAttachments` (Phase 2c)
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `ISA_*` |
| issueId | string | FK → ProjectIssues.id |
| driveFileId | string | Drive file id in `<project>/issues/<issueNumber>/` |
| filename | string | ≤ 300 chars |
| mimeType | string | allow-list: `application/pdf` or `image/*` |
| sizeBytes | number | server-capped by `Config.ISSUE.MAX_ATTACHMENT_BYTES` (25 MB) |
| thumbnailUrl | string | populated by Drive when available |
| uploadedBy | string | FK → Users.id |
| uploadedAt | datetime | |
| audit fields | | |

Soft-deleting a row does NOT trash the Drive file directly — `ProjectIssueService.removeAttachment` owns both steps.

#### 3.4.12 `BudgetCategories` (seeded)
`id (BCT_*)`, `code`, `name`, `description`, `isSystem`, audit.

Seeded: Salary, Tools & Software, Cloud & Infrastructure, Travel, Marketing, Training, Equipment, Contingency, Other.

#### 3.4.13 `Budgets`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `BDG_*` |
| projectId | string | FK → Projects.id |
| fiscalYear | number | 2026 dst |
| totalPlanned | number | sum of BudgetDetails.plannedAmount |
| totalRealized | number | cached (recalculated on expense change) |
| status | enum | Draft, Submitted, Approved, Rejected, Revised |
| approvedBy | string | FK → Users.id |
| approvedAt | datetime | |
| notes | text | |
| audit fields | | |

#### 3.4.14 `BudgetDetails`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `BDL_*` |
| budgetId | string | FK → Budgets.id |
| categoryId | string | FK → BudgetCategories.id |
| plannedAmount | number | |
| realizedAmount | number | cached |
| remainingAmount | number | cached = planned − realized |
| outstandingAdvanceAmount | number | cached, sum of open cash advances against this MA (Phase 2b) |
| notes | text | |
| audit fields | | |

Composite Unique: (budgetId, categoryId).

#### 3.4.15 `Expenses`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `EXP_*` |
| expenseNumber | string | UNIQUE, `EXP-YYYY-NNNN` |
| projectId | string | FK → Projects.id |
| budgetDetailId | string | FK → BudgetDetails.id (agar auto-update remaining) |
| categoryId | string | FK → BudgetCategories.id |
| requesterId | string | FK → Users.id |
| amount | number | |
| currency | string | default IDR |
| description | text | |
| vendor | string | |
| receiptDriveId | string | Drive file ID |
| status | enum | Draft, Submitted, PendingPM, PendingFinance, PendingDirector, Approved, Rejected, Paid |
| approvalChain | text | JSON: `[{approver, decision, at, comment}]` |
| paidAt | datetime | |
| paidBy | string | FK → Users.id |
| paymentMethod | enum | Cash, Transfer, Reimbursement, CorporateCard |
| cashAdvanceId | string | FK → CashAdvances.id (nullable, set when this expense is an auto-drafted overspend reimbursement from a cash-advance settlement) |
| audit fields | | |

#### 3.4.16 `CashAdvances` (Phase 2b)

Cash paid to an employee **before** they spend, then reconciled with receipts.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `CA_*` |
| advanceNumber | string | UNIQUE, `CA-YYYY-NNNN` |
| projectId | string | FK → Projects.id |
| budgetId | string | FK → Budgets.id |
| budgetDetailId | string | FK → BudgetDetails.id (target MA line) |
| categoryId | string | FK → BudgetCategories.id (denormalized) |
| maCode | string | denormalized from BudgetDetails |
| requesterId | string | FK → Users.id |
| amount | number | requested advance amount |
| currency | string | default IDR |
| purpose | text | required, min 5 chars |
| expectedSettlementDate | date | required, cannot be in the past at submission |
| status | enum | Draft, PendingPM, PendingFinance, PendingDirector, Approved, Rejected, Disbursed, PendingSettlement, Settled |
| approvalChain | text | JSON: `[{approver, role, decision, at, comment}]` |
| submittedAt | datetime | set on first submit |
| approvedBy / approvedAt | | terminal-Approved metadata |
| rejectedBy / rejectedAt / rejectReason | | rejection metadata |
| disbursedBy / disbursedAt | | Finance disbursement |
| paymentMethod | enum | Cash, Transfer, CorporateCard |
| paymentReference | string | e.g. transfer receipt no. |
| settlementSubmittedAt | datetime | requester submitted receipts |
| settlementActualAmount | number | actual spend total (from receipts) |
| settlementExcessAmount | number | actual > advance → surplus returned to company |
| settlementShortAmount | number | actual < advance → overspend reimbursed via auto-drafted Expense |
| settledBy / settledAt | | Finance-finalized settlement |
| linkedExpenseId | string | FK → Expenses.id (nullable, points at auto-drafted reimbursement expense) |
| notes | text | |
| audit fields | | |

State transitions (owned by `CashAdvanceService`):

```
Draft → PendingPM → PendingFinance → PendingDirector → Approved → Disbursed
                                                                    ↓
                                                            PendingSettlement → Settled
                                                    (any pending step) → Rejected
```

`PendingPM` and `PendingDirector` are skipped when the amount is below the
`CASH_ADVANCE_PM_THRESHOLD` (default IDR 2M) or
`CASH_ADVANCE_DIRECTOR_THRESHOLD` (default IDR 20M) respectively.

#### 3.4.17 `CashAdvanceAttachments` (Phase 2b)

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `CAA_*` |
| cashAdvanceId | string | FK → CashAdvances.id |
| driveFileId | string | Drive file ID (in the CashAdvance receipts folder) |
| filename | string | |
| mimeType | string | must be in the MIME allow-list |
| sizeBytes | number | ≤ `Config.EXPENSE.MAX_ATTACHMENT_BYTES` |
| thumbnailUrl | string | |
| uploadedBy | string | FK → Users.id |
| uploadedAt | datetime | |

#### 3.4.17a `PettyCashFunds` (Phase 2d)

Standing petty-cash float held by a designated custodian, optionally scoped to a project.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `PCF_*` |
| fundNumber | string | UNIQUE, `PCF-YYYY-NNN` |
| name | string | required, 3..120 chars |
| custodianUserId | string | FK → Users.id (holder of the float) |
| projectId | string | FK → Projects.id (nullable → org-wide fund) |
| openingBalance | number | initial float top-up, > 0 |
| currentBalance | number | live ledger balance (auto-maintained by service) |
| replenishThreshold | number | low-balance trigger (default 30% of opening) |
| currency | string | default IDR |
| status | enum | Active / Suspended / Closed |
| openedAt / openedBy | | fund creation metadata |
| closedAt / closedBy / closeReason | | terminal metadata on Close |
| lastReconciledAt | datetime | mirrored from latest Approved Reconciliation |
| notes | text | ≤ 2000 chars |
| audit fields | | |

**Business rules**:
- One Active fund per (custodianUserId, projectId) pair — enforced by `PettyCashValidator`.
- `currentBalance` is never edited directly; it changes only via `adjustBalance()` called from `PettyCashService.postEntry` / `approveReconciliation`.
- Suspend blocks new entries but keeps history queryable; Close is terminal and requires `currentBalance === 0`.

#### 3.4.17b `PettyCashEntries` (Phase 2d)

Individual movements against a fund (spend, replenishment, or adjustment).

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `PCE_*` |
| entryNumber | string | UNIQUE, `PCE-YYYY-NNNN` |
| fundId | string | FK → PettyCashFunds.id |
| type | enum | Spend / Replenishment / Adjustment |
| status | enum | Draft / Submitted / Approved / Rejected / Posted |
| amount | number | absolute value (always positive) |
| amountSigned | number | signed: `−amount` for Spend, `+amount` for Replenishment, ± for Adjustment |
| currency | string | default IDR, must match fund |
| entryDate | date | date of actual expense/top-up |
| description | text | required, 5..500 chars |
| vendor | string | ≤ 200 chars (Spend only) |
| projectId | string | FK → Projects.id (nullable — inherits fund's project when applicable) |
| budgetId | string | FK → Budgets.id (Spend on project fund → required) |
| budgetDetailId | string | FK → BudgetDetails.id (Spend on project fund → required) |
| categoryId | string | FK → BudgetCategories.id (denormalized) |
| submittedBy / submittedAt | | first Submit metadata |
| approvedBy / approvedAt | | terminal-Approved metadata |
| rejectedBy / rejectedAt / rejectReason | | rejection metadata |
| postedBy / postedAt | | ledger-posting metadata (moves the fund balance) |
| balanceAfter | number | fund balance immediately after this entry was posted |
| notes | text | ≤ 2000 chars |
| audit fields | | |

**State transitions** (owned by `PettyCashService`):

```
Draft → Submitted → Approved → Posted
             │           │
             └──────────┴──▶ Rejected  (terminal)
```

**Approval routing**:
- `Config.APPROVAL.PETTY_CASH_APPROVAL_THRESHOLD` (default IDR 500K): amounts below it auto-approve on Submit; above it require Finance approval.
- `Config.PETTY_CASH.MAX_SPEND_AMOUNT` (default IDR 5M) hard cap per Spend entry — larger spends must go through the regular Expense workflow.
- `Config.PETTY_CASH.RECEIPT_REQUIRED_ABOVE` (default IDR 100K): Spend entries above this must have ≥1 attachment before Submit.
- Project-linked Spend entries realize against `BudgetDetails.realizedAmount` on Post.

#### 3.4.17c `PettyCashAttachments` (Phase 2d)

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `PCA_*` |
| entryId | string | FK → PettyCashEntries.id |
| driveFileId | string | Drive file id in `<project or HQ>/petty-cash/<entryNumber>/` |
| filename | string | ≤ 300 chars |
| mimeType | string | allow-list: `application/pdf` or `image/*` |
| sizeBytes | number | server-capped by `Config.PETTY_CASH.MAX_ATTACHMENT_BYTES` (10 MB) |
| thumbnailUrl | string | populated by Drive when available |
| uploadedBy | string | FK → Users.id |
| uploadedAt | datetime | |
| audit fields | | |

Soft-deleting an attachment row does NOT trash the Drive file directly — `PettyCashService.removeAttachment` owns both steps. Max `Config.PETTY_CASH.MAX_ATTACHMENTS_PER_ENTRY` (default 5) per entry.

#### 3.4.17d `PettyCashReconciliations` (Phase 2d)

Periodic sign-off comparing the ledger balance to the physical count.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `PCR_*` |
| reconciliationNumber | string | UNIQUE, `PCR-YYYY-NN` |
| fundId | string | FK → PettyCashFunds.id |
| periodStart | date | required |
| periodEnd | date | required, ≥ periodStart |
| openingBalance | number | fund balance at periodStart (from ledger replay) |
| ledgerBalance | number | opening + sum of Posted entries in period |
| physicalBalance | number | actual counted cash at periodEnd |
| variance | number | physicalBalance − ledgerBalance |
| varianceReason | text | required when `variance ≠ 0` (5..500 chars) |
| status | enum | Draft / Submitted / Approved / Rejected |
| submittedAt / submittedBy | | first Submit metadata |
| approvedAt / approvedBy | | Finance approval; also generates an Adjustment entry when variance ≠ 0 |
| rejectedAt / rejectedBy / rejectReason | | rejection metadata |
| audit fields | | |

**State transitions**:
```
Draft → Submitted → Approved  (Finance) → writes fund.lastReconciledAt
                └──▶ Rejected                └── if variance ≠ 0 → auto-post Adjustment entry
```

- `Config.PETTY_CASH.VARIANCE_TOLERANCE` (default IDR 5K) — variance within tolerance can be approved without an adjustment.
- `Config.PETTY_CASH.RECON_OVERDUE_DAYS` (default 30) — daily sweep raises `PETTY_CASH_RECON_OVERDUE` when a fund has no Approved recon within the window.

#### 3.4.17e `BudgetRequests` (Phase 2e)

Formal mid-cycle revisions against an already-Approved `Budget`. Every applied request mutates one (or two, for Transfer) `BudgetDetails` rows and — for Increase/Decrease — rolls the delta up to `Budgets.totalPlanned`.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `BRQ_*` |
| requestNumber | string | UNIQUE, `BRQ-YYYY-####` |
| projectId | string | FK → Projects.id (denormalised for filters) |
| budgetId | string | FK → Budgets.id (must be `Approved`) |
| budgetDetailId | string | FK → BudgetDetails.id (source MA) |
| categoryId | string | FK → BudgetCategories.id (denormalised from source detail) |
| maCode | string | denormalised MA code (source) |
| targetBudgetDetailId | string | FK → BudgetDetails.id (Transfer only; same budget as source) |
| targetCategoryId | string | denormalised target category |
| targetMaCode | string | denormalised target MA code |
| type | enum | Increase / Decrease / Transfer |
| amount | number | > 0 |
| currency | string | defaults to `Config.DEFAULT_CURRENCY` |
| justification | text | 15..2000 chars |
| status | enum | Draft / PendingPM / PendingFinance / PendingDirector / Approved / Applied / Rejected |
| approvalChain | text | JSON (ApprovalService shape) |
| requesterId | string | FK → Users.id |
| submittedAt | datetime | |
| approvedBy / approvedAt | | final approver metadata |
| rejectedBy / rejectedAt / rejectReason | | rejection metadata |
| appliedAt / appliedBy | | Apply-transaction metadata (Applied only) |
| appliedBudgetDetailBefore / After | number | source planned figures around the Apply |
| appliedTargetDetailBefore / After | number | target planned figures around the Apply (Transfer only) |
| lastNudgeAt | datetime | throttles daily stale-sweep notifications |
| notes | text | free-form; reject reason gets prepended with `[Rejected on …]` |
| audit fields | | |

**State transitions** (owned by `BudgetRequestService`):

```
Draft ─submit─▶ PendingPM ─approve─▶ PendingFinance ─approve─▶ PendingDirector ─approve─▶ Approved ─(auto)─▶ Applied
  │                │                    │                          │
  └─────────────── reject (any step) ──────────────────────────────┘  ──▶ Rejected ─revise─▶ Draft
```

- Chain is built by `ApprovalService.buildBudgetRequestChain()` — PM step above `Config.APPROVAL.BUDGET_REQUEST_PM_THRESHOLD` (5M), Director step above `_DIRECTOR_THRESHOLD` (50M), Finance always in the chain.
- `Approved → Applied` happens in the same transaction as the final approval; no phantom "Approved but not moved" row.
- `Decrease` / `Transfer` source cannot fall below `realized + outstanding + Config.BUDGET_REQUEST.MAX_DECREASE_HEADROOM` — enforced on submit and on the pre-Apply guard.
- `Transfer` target must belong to the same Approved budget as source.

Retention: never — every mutation to a budget line MUST leave an audit trail.

#### 3.4.17f `SavedFilters` (Phase 2g)

One row per user-authored (or seeded) saved filter for one resource. The compiled filter DSL is stored as a JSON blob in the `filter` column and evaluated by `FilterEngine` against the caller-visible rows produced by each list service.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `FLT_*` |
| userId | string | FK → Users.id (owner); `'system'` for seeded starter filters |
| resource | string | one of `expense` \| `cashAdvance` \| `budgetRequest` \| `project` \| `employee` \| `client` \| `issue` \| `pettyCashFund` \| `pettyCashEntry` |
| name | string | ≤ `Config.FILTERS.NAME_MAX_LENGTH` (default 100) |
| description | string | ≤ `Config.FILTERS.DESCRIPTION_MAX_LENGTH` (default 500), optional |
| filter | text | JSON: `{ combinator: 'AND'\|'OR', conditions: [{ field, operator, value }] }`; conditions capped at `Config.FILTERS.MAX_CONDITIONS_PER_FILTER` (default 20); `in`/`notIn` value arrays capped at `Config.FILTERS.MAX_VALUE_ARRAY_LENGTH` (default 100) |
| shareScope | enum | `private` (default) — visible only to `userId`; `org` — visible to every user (seeded starters only in v1) |
| isDefault | boolean | at most one `true` per `(userId, resource)`; enforced inside a lock by `SavedFilterService.setDefault` |
| isSystem | boolean | `true` for seeded starter filters — read-only from the UI |
| sortOrder | number | ties break by `name` |
| lastUsedAt | datetime | updated by `filter.apply` (nullable) |
| useCount | number | updated by `filter.apply` |
| audit fields | | createdAt / createdBy / updatedAt / updatedBy / isDeleted |

**Filter DSL invariants** (enforced by `SavedFilterValidator`):
- `combinator ∈ { AND, OR }` (top-level only; no nested groups in v1).
- `conditions[i].field` MUST be present in `FilterFieldRegistry.RESOURCES[resource].fields` — a stale filter referencing a since-removed column fails-closed (rows fail the condition) rather than fails-open.
- `conditions[i].operator` MUST be allowed for `field.type` per `FILTER_TYPE_OPERATORS`; e.g. `contains` on a numeric field is rejected at save time.
- Presence operators (`isEmpty` / `isNotEmpty`) ignore `value`; comparison operators require `value`.
- `dateWithin` value MUST be one of the `FILTER_DATE_WINDOW` tokens (server-side resolved).
- `in` / `notIn` require a non-empty array `value`; `between` requires a two-element array.

Retention: never (user preference).

**Per-user, per-resource cap**: `Config.FILTERS.MAX_FILTERS_PER_USER_PER_RESOURCE` (default 20). Creating the 21st filter throws `ValidationError` — user must delete an existing filter first.

#### 3.4.17g `ImportJobs` (Phase 2h)

One row per bulk-import invocation (`import.run` or `import.dryRun`). Rows are never mutated after `Completed` / `CompletedWithErrors` / `Failed` — they accrete over time and back the Import page's "Recent imports" strip. `params` is JSON-stringified for schema-free evolution.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `IMP_*` |
| userId | string | FK → Users.id (invoker); NOT NULL |
| resource | string | one of `employee` \| `client` \| `project` \| `budget` \| `expense` \| `pettyCash` |
| filename | string | source filename recorded verbatim; may be empty |
| params | text | JSON-stringified per-batch context (reserved for future) |
| totalRows | number | count of CSV data rows after parsing |
| okRows | number | rows that were persisted successfully |
| errorRows | number | rows that failed validation OR failed at apply-time |
| skippedRows | number | rows omitted (blank rows / unsupported); currently always 0 |
| status | enum | `Pending` \| `Running` \| `Completed` \| `CompletedWithErrors` \| `Failed` \| `DryRun` |
| errorFileId | string | Drive file id of the per-job errors CSV (empty when none) |
| errorFileUrl | string | Drive view URL for the errors CSV |
| errorMessage | text | fatal error message when `status = Failed` (empty otherwise) |
| startedAt | datetime | ISO timestamp; NOT NULL |
| completedAt | datetime | ISO timestamp; empty while `Running` |
| elapsedMs | number | pre-computed for the history strip's sort/filter |
| audit fields | | createdAt / createdBy / updatedAt / updatedBy / isDeleted |

**Invariants** (enforced by `ImportService`):
- Header-check failures write a terminal row directly to `Failed` (never `Running`) so the history strip reflects the outcome truthfully.
- Dry-runs write exactly one row with `status = DryRun` — no `Running` intermediate. Callers can identify dry-runs from real runs at a glance.
- `errorRows` covers both **validation-time** failures (bad cell coercion, unresolved FK, missing required column) and **apply-time** failures (target service throws). The per-row status column in the errors CSV distinguishes them via `__stage = validation | apply`.
- `okRows` in `per-group` imports (currently `budget`) counts every CSV row whose group succeeded — because the whole grid is replaced atomically, a group either succeeds entirely or fails entirely.

Retention: errors CSVs in Drive are trashed after `Config.IMPORT.RETENTION_DAYS` (default 30) by the nightly backup sweep; `ImportJobs` rows themselves are never trashed automatically (admins can soft-delete via the repo if needed).

**Per-file caps**: `Config.IMPORT.MAX_ROWS_PER_FILE` (default 500) rejects oversized uploads before applying; `Config.IMPORT.MAX_FILE_SIZE_BYTES` (default 5 MB) rejects them at the RPC boundary.

#### 3.4.17h `CalendarSyncMap` (Phase 2i)

Link table between ERP records and the Google Calendar events pushed to represent them. One row per `(resourceType, resourceId)`. Never touched by end users — `CalendarService` is the sole author. Rows accrete over time and are kept as `Skipped` markers when a per-project `syncCalendar` toggle is turned off, so we retain a complete audit trail of the sync lifecycle.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `CSM_*` |
| resourceType | enum | `project` \| `milestone` |
| resourceId | string | FK → Projects.id or ProjectMilestones.id |
| projectId | string | FK → Projects.id (denormalised for milestone rows so RBAC/scope queries can filter without a join) |
| calendarId | string | Snapshot of the Google Calendar id at last push; empty until first successful push |
| eventId | string | Google Calendar event id; empty when the initial insert failed |
| eventUrl | string | Deep link (`https://calendar.google.com/calendar/u/0/r/eventedit/...`) |
| title | string | Snapshot of the last-pushed event title |
| startDate | string | ISO date (yyyy-mm-dd) |
| endDate | string | ISO date; equals `startDate` for milestones |
| lastEtag | string | Google `getLastUpdated().getTime()` at last push — used to short-circuit no-op updates |
| lastSyncedAt | datetime | ISO timestamp of the last successful or failed push |
| status | enum | `Pending` \| `Synced` \| `Failed` \| `Skipped` |
| errorMessage | text | Last SDK error (truncated to 500 chars); cleared on success |
| retryCount | number | Incremented on every failure; reset to 0 on success. Nightly sweep sorts by this ascending. |
| audit fields | | createdAt / createdBy / updatedAt / updatedBy / isDeleted |

**Invariants** (enforced by `CalendarService`):
- `resourceType` + `resourceId` is unique across non-deleted rows. `CalendarSyncMapRepository.findByResource(type, id)` returns at most one row.
- `Synced` rows have a non-empty `eventId`. Rows without an `eventId` are always either `Pending` (never attempted) or `Failed` (attempted, insert threw).
- `Skipped` rows have their `eventId` cleared — the calendar event was deleted but the map row is preserved so future re-enable can re-push.
- Server-authoritative: manual edits to the calendar event on the Google side are NOT reflected here. The nightly sweep re-applies ERP state on the next run.
- `retryCount` is best-effort — the sweep processes least-retried rows first but there is no hard cap that quarantines a row after N failures. Operators can inspect the `Calendar sync` page's Failed column to spot rows that need attention.

Retention: never — map rows are cheap and form the audit trail.

**Related Config**: `Config.CALENDAR.CALENDAR_NAME` (label used the first time we bootstrap the calendar), `Config.CALENDAR.CALENDAR_ID` (compile-time constant; falls back to `ScriptProperties.CALENDAR_ID` populated on first bootstrap), `SYNC_PROJECTS` / `SYNC_MILESTONES` (per-type kill switches), `SEND_INVITES` (whether Google emails attendees on event create), `REMINDER_MINUTES` (popup reminder offsets applied to every ERP-created event), `MAX_ATTENDEES` (25), `SWEEP_BATCH_SIZE` (100).

**Runtime override**: `ScriptProperties.CALENDAR_SYNC_ENABLED` (`true`/`false`) overrides `Config.FEATURES.CALENDAR_SYNC` — lets Admins silence sync without a redeploy.

**Related column on `Projects`**: `syncCalendar` (boolean, defaults to true). Setting this to `false` opts the project (and all its milestones) out of sync. Existing map rows are switched to `Skipped` and their calendar events deleted on the next mutation or on manual resync.

#### 3.4.17h `Timesheets` (Phase 3a)

Weekly timesheet header. One row per (employeeId × weekStartDate). Every write recomputes `totalHours` and `totalBillableHours` from the entry rows below — do NOT edit them by hand.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `TS_*` |
| number | string | Unique, `TS-YYYY-Wnn-####` |
| employeeId | string | FK → Employees.id |
| weekStartDate | date | Always a Monday (ISO week convention, `Config.TIMESHEET.WEEK_START`) |
| weekEndDate | date | Derived; always weekStartDate + 6 |
| weekLabel | string | ISO week label, e.g. `2026-W31` |
| status | enum | `Draft` \| `Submitted` \| `Approved` \| `Rejected` \| `Locked` |
| totalHours | number | Recomputed from entries every write |
| totalBillableHours | number | Recomputed from entries every write |
| notes | text | Optional weekly note (≤ 2000 chars) |
| primaryProjectId | string | FK → Projects.id (nullable). Auto-set to the project with the most hours in the week; used for PM approver routing |
| submittedAt | datetime | Set on `submit` |
| submittedBy | string | FK → Users.id |
| approvedAt | datetime | Set on `approve` |
| approvedBy | string | FK → Users.id |
| rejectedAt | datetime | Set on `reject` (cleared on next submit) |
| rejectedBy | string | FK → Users.id |
| rejectionReason | text | Required on reject, ≤ 500 chars |
| lockedAt | datetime | Set on `lock` (batch, OM/Admin only) |
| lockedBy | string | FK → Users.id (may be `'system'` when the auto-lock sweep is enabled) |
| createdAt / createdBy / updatedAt / updatedBy / isDeleted | (audit columns) | |

Invariants:
- `weekStartDate` matches `Config.TIMESHEET.WEEK_START` (default Monday). Server-normalised on every upsert.
- `weekEndDate = weekStartDate + 6 days`.
- `status` transitions follow the state machine documented in §12.11.a and `04-architecture-and-api`. Approve / Reject only fire from `Submitted`; Lock only from `Approved`.

Retention: never — timesheets are part of the operational record.

**Related sheet**: `TimesheetEntries` (one-to-many by `timesheetId`).

#### 3.4.17i `TimesheetEntries` (Phase 3a)

Per-day, per-project line items. `employeeId` is denormalised so scope filters can hit this sheet directly. Writes are always full-replace per timesheet (i.e. `TimesheetService.upsertWeek` deletes every existing entry for the timesheet then re-inserts) — this keeps the client-side model as "send the whole grid" without a diff protocol.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `TSE_*` |
| timesheetId | string | FK → Timesheets.id (parent) |
| employeeId | string | FK → Employees.id (denormalised for scope filters) |
| date | date | Must fall within [weekStartDate, weekEndDate] of the parent |
| projectId | string | FK → Projects.id (nullable when `Config.TIMESHEET.ALLOW_INTERNAL_HOURS` is true) |
| milestoneId | string | FK → ProjectMilestones.id (nullable) |
| hours | number | > 0, ≤ `Config.TIMESHEET.MAX_HOURS_PER_DAY`, integer multiple of `HOURS_STEP` (default 0.25) |
| billable | boolean | Default from `Config.TIMESHEET.DEFAULT_BILLABLE` (true) |
| description | text | Optional (≤ 500 chars) |
| createdAt / createdBy / updatedAt / updatedBy / isDeleted | (audit columns) | |

Invariants:
- Sum of hours per (timesheetId, date) is ≤ `Config.TIMESHEET.MAX_HOURS_PER_DAY`. Enforced by `TimesheetValidator.validateEntries` — service will refuse the save.
- Multiple rows per (day, project) are allowed — same project, different milestones or billable flags coexist. The dashboard rollups treat them as siblings.
- Zero-hour rows are refused. The client is expected to drop empty cells before sending.

Retention: mirrors the parent — never auto-purged.

**Related enum**: `TIMESHEET_STATUS` (`Draft` / `Submitted` / `Approved` / `Rejected` / `Locked`). **Related Config**: `Config.TIMESHEET` block (see §12.11.a). **Feature flag**: `Config.FEATURES.TIMESHEET`.

#### 3.4.17j `ClientUsers` (Phase 3c-α)

External-tenant login records for the Client Portal. 1:1 with a
`Clients` row. Kept in a separate sheet from `Users` so:
- a client contact email can shadow a staff email without breaking either login,
- staff-only helpers (Employee auto-link, theme, notifications preferences) never fire for client logins,
- session enumeration by `userId` is trivially bounded to one table,
- portal lock-out thresholds are isolated from staff lock-out thresholds.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `CLU_*` |
| clientId | string | FK → Clients.id, immutable after insert |
| email | string | Unique within `ClientUsers`, lowercased on write |
| passwordHash | string | bcrypt-style (`Hasher.hash`) |
| displayName | string | Optional, ≤ 120 chars |
| status | enum | `Active` / `Inactive` / `Locked` (reuses `USER_STATUS`) |
| lastLoginAt | datetime | Set by `ClientAuthService.login` on success |
| failedLoginCount | int | Reset on success; triggers lock-out at `Config.PORTAL.LOGIN_MAX_ATTEMPTS` |
| passwordResetToken | string | 48-char opaque token; cleared on use |
| passwordResetExpiry | datetime | Reset link TTL (30 min) |
| invitedBy | string | FK → Users.id — staff who provisioned |
| invitedAt | datetime | |
| createdAt / createdBy / updatedAt / updatedBy / isDeleted | (audit columns) | |

Invariants:
- `clientId` is immutable — moving a portal user between tenants requires delete + re-invite.
- `email` uniqueness enforced at insert time by `ClientUserRepository.findByEmail`.
- Password change and status change (`→ Locked` / `→ Inactive`) automatically purge all live sessions for that user via `SessionStore.destroyForUser`.
- Rows are never hard-deleted; soft-delete (`isDeleted=true`) is used so audit chain survives.

Retention: kept indefinitely (external-tenant compliance).

**Related enum**: `ROLE_CODES.CLIENT`. **Related Config**: `Config.PORTAL` block (see §12.11.c). **Feature flag**: `Config.FEATURES.CLIENT_PORTAL`.

#### 3.4.18 `Notifications`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `NTF_*` |
| userId | string | FK → Users.id (recipient) |
| category | enum | Assignment, Approval, Milestone, Budget, CashAdvance, Issue, PettyCash, BudgetRequest, Timesheet, System |
| type | enum | Fine-grained subtype — see `NOTIFICATION_TYPE` |
| title | string | |
| body | text | |
| link | string | in-app deep link |
| relatedType | string | e.g. `expense`, `budget`, `milestone` |
| relatedId | string | FK to the related entity (soft — not enforced) |
| isRead | boolean | default false |
| readAt | datetime | |
| emailStatus | enum | `''` / `pending` / `sent` / `failed` — Phase 1f-β2 |
| emailAttempts | int | Delivery attempts (worker increments) |
| emailSentAt | datetime | |
| emailError | string | Last error message (≤ 250 chars) |
| telegramStatus | enum | `''` / `pending` / `sent` / `failed` — Phase 3g |
| telegramAttempts | int | Delivery attempts (worker increments) |
| telegramSentAt | datetime | |
| telegramError | string | Last error message (≤ 250 chars) |
| chatStatus | enum | `''` / `pending` / `sent` / `failed` — Phase 3g |
| chatAttempts | int | Delivery attempts (worker increments) |
| chatSentAt | datetime | |
| chatError | string | Last error message (≤ 250 chars) |
| createdAt / createdBy / updatedAt / updatedBy / isDeleted | (audit columns) | |

Retention: auto-purge > 90 hari (Phase 2 job).

Delivery contract: `<channel>Status='pending'` is set at emit time by
`NotificationService._emitToMany` when the user has opted in AND has
an ACTIVE binding for that channel. Blank status = "not queued for
this channel — never touched by the worker". Once a worker sends the
message it flips to `sent` and stamps `<channel>SentAt`; on terminal
failure it flips to `failed`. Retryable failures leave `pending` in
place for the next sweep until `<channel>Attempts >= MAX_ATTEMPTS`.

#### 3.4.18a `UserPreferences`
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `PRF_*` |
| userId | string | FK → Users.id |
| category | enum | `NOTIFICATION_CATEGORY` |
| inAppEnabled | boolean | Show in Bell dropdown (default varies by category) |
| emailEnabled | boolean | Queue for email worker (default varies) |
| telegramEnabled | boolean | Queue for Telegram worker (default varies) — Phase 3g |
| chatEnabled | boolean | Queue for Chat worker (default false) — Phase 3g |
| createdAt / createdBy / updatedAt / updatedBy / isDeleted | (audit columns) | |

Single row per `(userId, category)`. Missing rows fall back to the
hard-coded defaults in `UserPreferencesService`. Rendering the
Preferences UI joins with `UserNotificationChannels` — the Telegram
and Chat toggle columns only appear when the corresponding feature
flag is on AND the user has an ACTIVE binding.

#### 3.4.18b `UserNotificationChannels` (Phase 3g)

Per-user bindings between an ERP user and an external delivery
channel (Telegram / Google Chat). Kept in its own table so an admin
can trivially audit external identifiers without walking the whole
`Notifications` sheet.

| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `NCH_*` |
| userId | string | FK → Users.id |
| channel | enum | `NOTIFICATION_CHANNEL` (`telegram` / `chat`) |
| identifier | string | Telegram: numeric chat id (as string) — Chat: full webhook URL |
| displayName | string | Free-form label ("@handle", "Personal notif") |
| verificationCode | string | 6-digit code for Telegram `/link` flow — cleared on Active |
| verificationExpiresAt | datetime | Code TTL — default 15 min from issue |
| status | enum | `NOTIFICATION_CHANNEL_LINK_STATUS` (`Pending` / `Active` / `Disabled`) |
| verifiedAt | datetime | When `/link` succeeded (Telegram) or first successful send (Chat) |
| lastSendAt | datetime | For observability |
| lastError | string | Last send failure (short) |
| createdAt / createdBy / updatedAt / updatedBy / isDeleted | (audit columns) | |

Invariants:
- One row per `(userId, channel)`. `UserNotificationChannelRepository.upsert`
  enforces this at write time.
- `status = Active` is the only state that `NotificationService._emitToMany`
  fans out to. `Pending` (unresolved link code / not-yet-tested webhook)
  and `Disabled` (unlinked) are ignored.
- Telegram bindings can be disabled from inside the chat itself
  (user sends `/unlink`), from the Preferences page, or by admin
  directly editing the sheet — all three flip `status = Disabled` and
  a courtesy notice is best-effort sent to the chat.
- Chat bindings hold the webhook URL as the sole credential — anyone
  with the URL can post to the space. Rotating the webhook (delete +
  re-add on Google side, re-paste URL) is the mitigation.
- Rows are never hard-deleted — soft-delete (`isDeleted=true`) is
  used so audit chain survives (LINK / UNLINK / SEND events reference
  the same `entityId`).

Retention: kept indefinitely (audit-relevant).

**Related enums**: `NOTIFICATION_CHANNEL`, `NOTIFICATION_CHANNEL_STATUS`,
`NOTIFICATION_CHANNEL_LINK_STATUS`. **Related Config**:
`Config.NOTIFICATION_CHANNELS` block (see §12.11.g).
**Feature flags**: `Config.FEATURES.TELEGRAM`, `Config.FEATURES.GOOGLE_CHAT`.
**Secrets (ScriptProperties)**: `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_LAST_UPDATE_ID`.

#### 3.4.19 `AuditLogs` (append-only)
| Column | Type | Constraint |
|---|---|---|
| id | string | PK, `LOG_*` |
| timestamp | datetime | NOT NULL |
| userId | string | FK → Users.id |
| userEmail | string | denormalized untuk audit tetap valid meski user dihapus |
| action | string | CREATE, UPDATE, DELETE, LOGIN, LOGOUT, APPROVE, REJECT, PASSWORD_CHANGE |
| module | string | employee, project, assignment, budget, expense, user, auth |
| entityId | string | ID record yang berubah |
| oldValue | text | JSON (untuk UPDATE) |
| newValue | text | JSON |
| ipAddress | string | dari `Session.getActiveUser()` metadata bila tersedia |
| userAgent | string | dari client-sent header |

**No delete, no update**. Append-only.

#### 3.4.20 `Settings` & `Configurations`
Key-value store untuk konfigurasi global:
- `Settings`: user-configurable (theme default, timezone, dsb)
- `Configurations`: system-level (approval thresholds, retention policies)

Format: `id`, `key`, `value` (JSON), `scope`, `description`, audit.

Contoh Configuration keys:
- `approval.expense.pmThreshold`: 1000000 (di bawah ini bypass PM approval)
- `approval.expense.financeThreshold`: 5000000
- `approval.expense.directorThreshold`: 20000000
- `session.timeoutMinutes`: 480
- `notification.email.enabled`: true

---

## Section 4. Data Relationships

### 4.1 Entity-Relationship Diagram (Text)

```
Users ─┬─(1..1)─ Employees (optional)
       │
       └─(N..1)─ Roles ──(1..N)── Permissions

Employees ──(N..1)── Departments
          ──(N..1)── Positions
          ──(1..N)── ProjectAssignments ──(N..1)── Projects
                                                       │
Clients ──(1..N)── Projects ──(1..N)── ProjectMilestones ──(0..N)── ProjectIssues
                          ──(1..N)── ProjectIssues (Phase 2c) ──(1..N)── IssueAttachments
                          ──(1..1)── Budgets ──(1..N)── BudgetDetails
                                                        │
                                                        └─(N..1)─ BudgetCategories
                          ──(1..N)── Expenses ──(N..1)── BudgetDetails
                                             ──(N..1)── BudgetCategories
                          ──(1..N)── CashAdvances ──(N..1)── BudgetDetails
                                                 ──(0..1)── Expenses (linked overspend reimbursement)
                                                 ──(1..N)── CashAdvanceAttachments
                          ──(0..N)── PettyCashFunds (Phase 2d) ──(1..N)── PettyCashEntries ──(1..N)── PettyCashAttachments
                                                                              ──(N..1)── BudgetDetails (project-linked Spend)
                                                              ──(1..N)── PettyCashReconciliations

Budgets (Approved) ──(1..N)── BudgetRequests (Phase 2e) ──(N..1)── BudgetDetails (source)
                                                        ──(0..1)── BudgetDetails (target, Transfer only)

Users ──(1..N)── Notifications
Users ──(1..N)── AuditLogs
Users ──(1..N)── ProjectIssues (reporter / assignee / escalatedTo)
Users ──(1..N)── PettyCashFunds (custodian)
```

### 4.2 Cardinality Summary

| Relationship | Type | Notes |
|---|---|---|
| Client ↔ Project | 1:N | 1 klien punya banyak proyek |
| Project ↔ Milestone | 1:N | 1 proyek punya banyak milestone |
| Project ↔ Employee | **N:M via ProjectAssignments** | inti requirement |
| Employee ↔ Role di Project | N:M dengan attribute `role` | employee bisa punya banyak role di proyek berbeda |
| Project ↔ Budget | 1:1 | 1 project = 1 budget aktif per fiscal year |
| Budget ↔ BudgetDetail | 1:N | 1 budget banyak kategori |
| BudgetDetail ↔ Expense | 1:N | banyak expense akumulasi ke 1 budget detail |
| BudgetDetail ↔ CashAdvance | 1:N | 1 MA line bisa punya beberapa advance; `outstandingAdvanceAmount` = sum of Disbursed-not-Settled |
| CashAdvance ↔ CashAdvanceAttachment | 1:N | receipts on settlement |
| CashAdvance ↔ Expense | 0..1:1 | auto-drafted reimbursement Expense when actual > advance |
| Project ↔ ProjectIssue | 1:N | 1 project banyak issue (Phase 2c) |
| Milestone ↔ ProjectIssue | 0:N | optional linkage; issue can flag milestone risk |
| ProjectIssue ↔ IssueAttachment | 1:N | evidence uploads (screenshots, logs, PDFs) |
| User ↔ ProjectIssue | 1:N | reporter, assignee, escalatedTo are FK → Users |
| Project ↔ PettyCashFund | 0:N | 0..N project-scoped funds; nullable projectId → org-wide (Phase 2d) |
| User ↔ PettyCashFund | 1:N | custodian FK (Phase 2d) |
| PettyCashFund ↔ PettyCashEntry | 1:N | ledger of spend/replenishment/adjustments |
| PettyCashEntry ↔ PettyCashAttachment | 1:N | receipts (required for Spend > threshold) |
| PettyCashFund ↔ PettyCashReconciliation | 1:N | one per period, sign-off on physical count |
| BudgetDetail ↔ PettyCashEntry | 1:N | project-linked Spend realizes on Post |
| Budget ↔ BudgetRequest | 1:N | mid-cycle revisions (Phase 2e); parent must be Approved |
| BudgetDetail ↔ BudgetRequest | 1:N | source MA; Transfer requests also reference a target BudgetDetail on the same Budget |
| User ↔ BudgetRequest | 1:N | requester FK (Phase 2e) |
| User ↔ Notification | 1:N | |
| User ↔ AuditLog | 1:N | |

### 4.3 Referential Integrity Enforcement (Sheets Workaround)

Karena tidak ada FK constraint native, service layer WAJIB:

1. **On CREATE**: Validasi bahwa semua FK ID exist di sheet target (via cached lookup).
2. **On DELETE**: Cek dependent records — jika ada, tolak delete atau lakukan soft delete + cascade update.
3. **On UPDATE ID**: TIDAK DIPERBOLEHKAN. ID immutable.
4. **Orphan check job** (weekly): scan tiap FK, laporkan orphan ke AuditLog + email Admin.

### 4.4 Cache Strategy (Simulasi Index)

Gunakan `CacheService.getScriptCache()`:

- `emp:byEmail:{email}` → employeeId (TTL 1 jam)
- `usr:byEmail:{email}` → userId (TTL 1 jam)
- `prj:byNumber:{num}` → projectId (TTL 1 jam)
- `asn:byProject:{prjId}` → array of assignmentIds (TTL 15 menit)
- `asn:byEmployee:{empId}` → array of assignmentIds (TTL 15 menit)
- `bdg:byProject:{prjId}` → budgetId (TTL 1 jam)

Cache diinvalidate secara **surgical** ketika record berubah.

### 4.5 Data Validation Rules Summary (Sheet-Level + Service-Level)

| Rule | Where |
|---|---|
| Email format | Sheet Data Validation + Service regex |
| Enum values | Sheet Dropdown + Service whitelist |
| Number range | Service (Sheets validation kurang reliable saat programmatic write) |
| Date logic (startDate ≤ endDate) | Service only |
| Uniqueness (email, projectNumber) | Service only via cache lookup |
| FK exists | Service only |
| Allocation ≤ 100 (warning only) | Service |
| Required fields | Service |

### 4.6 Migration Blueprint ke Cloud SQL

Ketika threshold tercapai, tabel Sheets dipetakan 1:1 ke PostgreSQL:

```sql
-- Contoh skema PostgreSQL (nanti)
CREATE TABLE project_assignments (
  id                   VARCHAR(32) PRIMARY KEY,
  project_id           VARCHAR(32) NOT NULL REFERENCES projects(id),
  employee_id          VARCHAR(32) NOT NULL REFERENCES employees(id),
  role                 VARCHAR(32) NOT NULL,
  assignment_status    VARCHAR(16) NOT NULL,
  allocation_pct       SMALLINT CHECK (allocation_pct BETWEEN 0 AND 100),
  start_date           DATE NOT NULL,
  end_date             DATE,
  remarks              TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by           VARCHAR(32) NOT NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by           VARCHAR(32) NOT NULL,
  is_deleted           BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX idx_asn_project ON project_assignments(project_id) WHERE NOT is_deleted;
CREATE INDEX idx_asn_employee ON project_assignments(employee_id) WHERE NOT is_deleted;
CREATE INDEX idx_asn_role ON project_assignments(role);
```

Repository interface tetap sama, hanya implementasi ganti dari `SpreadsheetApp` calls ke JDBC calls.
