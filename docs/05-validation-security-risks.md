# Doc 05 — Validation Rules, Security & Risks

## Section 9. Validation Rules

### 9.1 Validation Layer Principles

- **Client-side**: UX responsiveness only, TIDAK PERNAH dipercaya untuk security
- **Server-side**: Otoritas final untuk semua rules (di Validator + Service)
- **Sheet-level**: Data Validation dropdown/format hanya untuk safety net (bila ada manual edit di Sheets)

### 9.2 Common Validation Utilities

`ValidatorUtil.gs` menyediakan:

- `isRequired(v)`, `isString(v, {min, max})`, `isNumber(v, {min, max, integer})`
- `isEmail(v)`, `isPhone(v)`, `isDate(v)`, `isEnum(v, allowed[])`
- `isULID(v)` (ID format)
- `isCurrency(v)` (2 decimal max, non-negative)
- `matches(v, regex)`
- `dateAfter(a, b)`, `dateBetween(v, min, max)`

Semua return `{ok: boolean, message: string}`.

### 9.3 Per-Module Validation Rules

**User**
- email: required, unique, valid format, max 255
- password (create/change): required, min 8, min 1 uppercase, 1 digit, 1 symbol
- roleId: required, must exist in Roles
- status: enum {Active, Inactive, Locked}

**Employee**
- firstName, lastName: required, 1–100 char
- email: unique, valid format (bila ada)
- employeeNumber: auto-generated, unique
- phone: optional, valid phone (+62 pattern relaxed)
- departmentId, positionId: FK exists
- joinDate: valid date, ≤ today
- employmentStatus, availabilityStatus: enum

**Client**
- companyName: required, 2–200 char
- clientCode: auto-generated, unique
- contactPersonEmail: valid email (bila ada)
- contactPersonPhone: valid (bila ada)

**Project**
- name: required, 3–200 char
- clientId: FK exists, client isDeleted = false
- projectNumber: auto, unique
- projectType: enum
- startDate ≤ endDate
- contractValue: number ≥ 0
- currency: enum (IDR, USD, EUR) — default IDR
- progress: 0–100 integer
- status: enum
- managerId: FK exists (bila ada)

**Milestone**
- projectId: FK exists
- name: required
- weight: 0–100, sum per project akan divalidasi warning (bukan hard)
- dueDate: ≥ project.startDate & ≤ project.endDate (warning bila lewat)

**Assignment**
- projectId, employeeId: FK exists, both active
- role: enum (11 roles)
- allocationPercentage: 0–100 integer
- startDate: required, ≥ project.startDate
- endDate: nullable, jika ada ≥ startDate & ≤ project.endDate (warning bila lewat)
- assignmentStatus: enum
- **Warning-only** (bukan hard error):
  - Sum allocation aktif employee > 100 → warning
  - Overlap tanggal dengan assignment lain role sama di project sama → warning

**Budget**
- projectId: FK exists
- fiscalYear: 2020–2050 range
- totalPlanned: computed, ≥ 0
- BudgetDetail.plannedAmount ≥ 0
- BudgetDetail (budgetId, categoryId): unique

**Expense**
- projectId, categoryId, requesterId: FK exists
- amount: ≥ 1 (min IDR 1, tidak boleh 0)
- description: required, 3–500 char
- receiptDriveId: FK exists di Drive (Drive.Files.get bila memungkinkan; else skip)
- status transitions valid (state machine)
- Payment: hanya bila status = Approved

**Cash Advance (Phase 2b)**
- projectId, budgetDetailId, requesterId: FK exists
- amount: ≥ 0.01 (min IDR 1)
- purpose: required, 5–2000 char
- expectedSettlementDate: required, not in past at submission, not more than 12 months out
- status transitions valid (state machine below)
- Disburse: only when status = Approved
- Settlement submit: only when status = Disbursed; `actualAmount ≥ 0`
- Settlement finalize: only when status = PendingSettlement; if `actualAmount > amount`, auto-draft a reimbursement Expense linked back via `linkedExpenseId`; if `actualAmount < amount`, record the surplus in `settlementExcessAmount` (physical return handled outside the app)
- Attachments: MIME allow-list + size caps identical to Expense

**Project Issues (Phase 2c)**
- projectId: FK exists (not deleted)
- milestoneId: optional; if set, must belong to the same project
- title: required, 3–200 char
- description: ≤ 4000 char
- category, priority, riskLevel: enum values only (`ISSUE_CATEGORY`, `ISSUE_PRIORITY`, `ISSUE_RISK_LEVEL`)
- assign: assignedTo required; caller must have `issue.assign` scope covering the project
- resolve: resolution required, 10–2000 char
- reopen: reopenReason required, 5–500 char; clears the `escalated` flag
- escalate: escalationReason required, 5–500 char
- delete: only when status=Open AND unassigned (or requester is the sole owner)
- Attachments: MIME allow-list (`application/pdf` + `image/*`) + size caps from `Config.ISSUE.MAX_ATTACHMENT_BYTES` (25 MB default)

**Petty Cash (Phase 2d)**
- Fund open (Finance only): name required 3–120 char; custodianUserId FK exists + active; projectId optional; openingBalance > 0; replenishThreshold ≥ 0 (default 30% of opening); one Active fund per (custodianUserId, projectId).
- Fund close: `currentBalance` must equal 0; requires closeReason 5–500 char.
- Fund suspend/resume: only Active ↔ Suspended; requires 5–500 char reason on suspend.
- Entry create: fundId FK exists + not Closed; type ∈ Spend/Replenishment/Adjustment; amount > 0 (Spend/Replenishment) or ≠ 0 (Adjustment); currency must match fund; entryDate ≤ today; description 5–500 char; vendor ≤ 200 char (Spend only).
- Spend cap: `Config.PETTY_CASH.MAX_SPEND_AMOUNT` (default IDR 5M) — larger spends must route through Expense workflow.
- Receipt gate: Spend > `Config.PETTY_CASH.RECEIPT_REQUIRED_ABOVE` (default IDR 100K) requires ≥ 1 attachment before Submit.
- Project-scoped fund + Spend: budgetId, budgetDetailId, categoryId all required, all belong to the same project (BudgetDetail ∈ Budget ∈ Project).
- Reject: rejectReason required 5–500 char.
- Reconciliation: periodStart ≤ periodEnd; periodEnd ≤ today; physicalBalance ≥ 0; variance ≠ 0 → varianceReason 5–500 char.
- Attachments: MIME allow-list (`application/pdf` + `image/*`); size cap `Config.PETTY_CASH.MAX_ATTACHMENT_BYTES` (10 MB default); ≤ `Config.PETTY_CASH.MAX_ATTACHMENTS_PER_ENTRY` (5) per entry.

**Budget Request (Phase 2e)**
- projectId: FK exists (not deleted).
- budgetDetailId: FK exists (not deleted); parent Budget must be `Approved` (mid-cycle revisions only).
- type ∈ Increase / Decrease / Transfer.
- amount > 0.
- Transfer: `targetBudgetDetailId` required; must live on the SAME Budget as source; source ≠ target.
- justification: `Config.BUDGET_REQUEST.MIN_JUSTIFICATION_CHARS` (default 15) .. `MAX_JUSTIFICATION_CHARS` (default 2000).
- Decrease / Transfer floor: `sourceDetail.plannedAmount − amount ≥ realizedAmount + outstandingAdvanceAmount − Config.BUDGET_REQUEST.MAX_DECREASE_HEADROOM` — enforced on submit and re-checked at Apply time so we can't decrease a line below money that's already been spent or reserved.
- Reject: `rejectReason` required 5..500 char.
- Revise: only allowed from Rejected; owner (or `budgetRequest.update.all`) only.

**Report Export (Phase 2f)**
- `type` ∈ enum `REPORT_TYPE`; unknown types rejected.
- `format` ∈ enum `REPORT_FORMAT` (`pdf` | `xlsx` | `csv`).
- Per-report param rules (`ReportValidator`):
  - `BudgetVsActual`: `projectId` FK, `fiscalYear` 2000..2100.
  - `ExpenseRegister`, `CashAdvanceRegister`, `BudgetRequestRegister`: `from` + `to` valid dates with `to ≥ from`; span ≤ 366 days; optional `status` restricted to the module's own enum.
  - `PettyCashStatement`: `fundId` FK, `from` + `to` valid, `to ≥ from`, span ≤ 366 days.
  - `ProjectPortfolio`: optional `status` ∈ `PROJECT_STATUS`.
- **Row-count guardrail**: any report exceeding `Config.REPORT.MAX_ROWS_PER_REPORT` (default 5000) is rejected with a friendly "tighten your filters" error before rendering, so we never trip the `UrlFetchApp` 30s deadline.
- **Visibility**: every builder additionally applies the caller's project-scope filter (`_visibleProjectIdsFor`) so a PM's `own`-scope export can never leak data from projects they don't manage or aren't assigned to. `own`-scope requesters see only rows they authored (expense/CA/budget-request requester = ctx.userId, petty-cash entry submitter or fund custodian = ctx.userId).
- **Retention**: files auto-trashed after `Config.REPORT.RETENTION_DAYS` (default 30). Temp render Sheets trashed after `Config.REPORT.TEMP_SHEET_TTL_MINUTES` (default 60) by the nightly sweep.

### 9.4 State Machines

**Expense State Machine**
```
Draft ──submit──▶ PendingPM ──approve──▶ PendingFinance ──approve──▶ PendingDirector ──approve──▶ Approved ──markPaid──▶ Paid
  │                    │                        │                          │
  └──edit──▶ Draft    └─reject─▶ Rejected     └─reject─▶ Rejected        └─reject─▶ Rejected
```

**Cash Advance State Machine (Phase 2b)**
```
Draft ──submit──▶ PendingPM ──approve──▶ PendingFinance ──approve──▶ PendingDirector ──approve──▶ Approved
  │                    │                        │                          │                         │
  │                    └─reject─▶ Rejected     └─reject─▶ Rejected        └─reject─▶ Rejected         │
  │                                                                                                    │
  └──edit──▶ Draft                                                                                     ▼
                                                                                                Disbursed
                                                                                                    │
                                                                          submitSettlement ─────────▶ PendingSettlement
                                                                                                    │
                                                                                    finalizeSettlement ─▶ Settled
```
- `PendingPM` skipped if amount < `CASH_ADVANCE_PM_THRESHOLD` (default IDR 2,000,000).
- `PendingDirector` skipped if amount < `CASH_ADVANCE_DIRECTOR_THRESHOLD` (default IDR 20,000,000).
- `finalizeSettlement` with `actualAmount > amount` auto-drafts an `Expense` (linked back via `Expenses.cashAdvanceId` and `CashAdvances.linkedExpenseId`) so the employee reclaims the overspend through the normal Expense approval chain.

**Project Issue State Machine (Phase 2c)**
```
                     assign
        ┌─────────────────────────┐
        │                         │
        ▼        start            ▼        resolve            close
      Open ──────────────▶ InProgress ──────────────▶ Resolved ─────▶ Closed
        │                       │                        │              │
        │                       │       ── reopen ───────┴──────────────┘
        │                       └── resolve ─▶ Resolved (skipping InProgress if a fix is landed by the reporter)
        │
        └── delete (own, unassigned only)
```
- SLA escalation is orthogonal to status: `Config.ISSUE.SLA_DAYS_BY_PRIORITY` (Critical 1d, High 3d, Medium 7d, Low 14d from `reportedAt`) drives `ReminderService`; once breached, `escalated=true` is written and `ISSUE_ESCALATED` fires (idempotent — once per lifecycle, cleared by Reopen).
- Manual escalation uses the same flag and notification via `issue.escalate`; it can happen at any Open/InProgress state.

**Petty Cash Fund State Machine (Phase 2d)**
```
Active ──suspend──▶ Suspended ──resume──▶ Active
   │                                       │
   └── close (currentBalance === 0) ──▶ Closed
```

**Petty Cash Entry State Machine (Phase 2d)**
```
Draft ──submit──▶ Submitted ──approve──▶ Approved ──post──▶ Posted (moves fund balance)
  │                    │
  │                    └─reject─▶ Rejected  (terminal)
  │
  └──edit──▶ Draft   (owner only, while in Draft)
```
- If `amount < Config.APPROVAL.PETTY_CASH_APPROVAL_THRESHOLD` (default IDR 500K), Submit auto-advances Draft → Approved.
- Post is irreversible; a mistaken Posted entry must be reversed via an Adjustment entry.
- Post on Spend against a project-linked fund also increments `BudgetDetails.realizedAmount`.

**Petty Cash Reconciliation State Machine (Phase 2d)**
```
Draft ──submit──▶ Submitted ──approve──▶ Approved  (writes fund.lastReconciledAt;
              │                             │        if |variance| > tolerance → auto-post Adjustment entry)
              └─reject─▶ Rejected  (terminal)
```

**Budget State Machine**
```
Draft ──submit──▶ Submitted ──approve──▶ Approved
                       │
                       ├─reject─▶ Rejected ──revise──▶ Draft
                       └─revise─▶ Revised ──▶ Draft (loop)
```

**Budget Request State Machine (Phase 2e)**
```
Draft ──submit──▶ PendingPM ──approve──▶ PendingFinance ──approve──▶ PendingDirector ──approve──▶ Approved ─(auto)─▶ Applied
  │                    │                        │                          │
  └──edit──▶ Draft    └─reject─▶ Rejected     └─reject─▶ Rejected        └─reject─▶ Rejected
                                              (revise ──▶ Draft on any Rejected row)
```
- `PendingPM` skipped when amount < `Config.APPROVAL.BUDGET_REQUEST_PM_THRESHOLD` (default IDR 5M).
- `PendingDirector` skipped when amount < `Config.APPROVAL.BUDGET_REQUEST_DIRECTOR_THRESHOLD` (default IDR 50M).
- Self-approval auto-skip applies to the PM step only; Finance/Director never self-skip (segregation of duties).
- The `Approved → Applied` transition is not a separate user action — final approve mutates `BudgetDetails` (and rolls up `Budget.totalPlanned` for Increase/Decrease) in the same transaction. If the mutation fails, the row is left in `Approved` and Finance can retry manually.

**Assignment State Machine**
```
Active ──complete──▶ Completed
   ├──suspend──▶ Suspended ──resume──▶ Active
   └──cancel──▶ Cancelled
```

**Project State Machine**
```
Draft ──activate──▶ Active ──hold──▶ OnHold ──resume──▶ Active
                       ├──complete──▶ Completed
                       └──cancel──▶ Cancelled
```

Semua transition ilegal → `INVALID_STATE_TRANSITION` error.

---

## Section 10. Security Considerations

### 10.1 Authentication

- **Password storage**: bcrypt-equivalent. Phase 1 pakai SHA-256 + per-user salt (16 byte random) + pepper dari `PropertiesService.getScriptProperties().getProperty('PASSWORD_PEPPER')`. Iterasi 10.000x via HMAC-SHA-256 (PBKDF2-like custom impl). *Migration to bcrypt when Apps Script library available in Phase 2.*
- **Session**: token 32-byte random di UserProperties, expiry 8 jam idle
- **Session invalidation**: on logout, on password change, on role change
- **Account lockout**: 5 failed attempts / 15 menit → status Locked, admin unlock
- **Rate limiting**: 10 login attempts / IP / menit (simulated via ScriptProperties timestamped counter)

### 10.2 Authorization (RBAC)

**Permission Matrix (contoh MVP)**

| Resource / Action | Admin | Director | Finance | PM | OM | Employee |
|---|---|---|---|---|---|---|
| user.* | ✓ all | ✗ | ✗ | ✗ | ✗ | ✗ |
| employee.read | ✓ all | ✓ all | ✓ all | ✓ team | ✓ all | ✓ own |
| employee.create/update/delete | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| client.* | ✓ | ✓ read | ✓ read | ✓ | ✓ | ✗ |
| project.read | ✓ | ✓ all | ✓ all | ✓ own+team | ✓ all | ✓ assigned |
| project.create/update | ✓ | ✓ | ✗ | ✓ own | ✓ | ✗ |
| project.delete | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| assignment.read | ✓ | ✓ | ✓ | ✓ team | ✓ all | ✓ own |
| assignment.create/update | ✓ | ✗ | ✗ | ✓ own project | ✓ | ✗ |
| assignment.cancel | ✓ | ✗ | ✗ | ✓ own | ✓ | ✗ |
| budget.read | ✓ | ✓ | ✓ | ✓ own | ✓ | ✗ |
| budget.create/update | ✓ | ✗ | ✓ | ✓ own | ✗ | ✗ |
| budget.approve | ✓ | ✓ > threshold | ✓ ≤ threshold | ✗ | ✗ | ✗ |
| expense.create | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ own reimbursement |
| expense.approve.pm | ✓ | ✓ | ✗ | ✓ own project | ✗ | ✗ |
| expense.approve.finance | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| expense.approve.director | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| expense.markPaid | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| cashAdvance.create | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ own |
| cashAdvance.approve.pm | ✓ | ✓ | ✗ | ✓ own project | ✗ | ✗ |
| cashAdvance.approve.finance | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| cashAdvance.approve.director | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| cashAdvance.disburse | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| cashAdvance.settlement.submit | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ own advance |
| cashAdvance.settlement.finalize | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| issue.read | ✓ all | ✓ all | ✓ all | ✓ team | ✓ all | ✓ own (reporter/assignee) |
| issue.create | ✓ | ✓ | ✓ | ✓ own | ✓ | ✓ own project |
| issue.update | ✓ | ✓ | ✗ | ✓ own | ✓ | ✓ own (reporter) |
| issue.assign | ✓ | ✓ | ✗ | ✓ own project | ✓ | ✗ |
| issue.resolve | ✓ | ✗ | ✗ | ✓ own | ✓ | ✓ assignee |
| issue.close | ✓ | ✗ | ✗ | ✓ own | ✓ | ✓ reporter |
| issue.reopen | ✓ | ✗ | ✗ | ✓ own | ✓ | ✗ |
| issue.escalate | ✓ | ✓ | ✗ | ✓ own | ✓ | ✗ |
| issue.delete | ✓ | ✗ | ✗ | ✓ own draft | ✓ own | ✗ |
| pettyCash.read | ✓ all | ✓ all | ✓ all | ✓ own project | ✓ all | ✓ own fund/entry |
| pettyCash.fund.open | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| pettyCash.fund.close/suspend | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| pettyCash.create (entry) | ✓ | ✓ | ✓ | ✓ own project | ✓ | ✓ custodian |
| pettyCash.approve | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| pettyCash.post | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ custodian (auto-approved) |
| pettyCash.reconcile | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ custodian (submit only) |
| pettyCash.delete | ✓ | ✗ | ✓ | ✗ | ✗ | ✓ own draft |
| budgetRequest.read | ✓ all | ✓ all | ✓ all | ✓ own project | ✓ all | ✓ own |
| budgetRequest.create | ✓ | ✓ | ✓ | ✓ own project | ✓ | ✓ own |
| budgetRequest.update | ✓ | ✓ | ✓ own draft | ✓ own draft | ✓ own draft | ✓ own draft |
| budgetRequest.approve.pm | ✓ | ✓ | ✗ | ✓ own project | ✗ | ✗ |
| budgetRequest.approve.finance | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| budgetRequest.approve.director | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| budgetRequest.delete | ✓ | ✗ | ✗ | ✓ own draft | ✗ | ✓ own draft |
| report.read | ✓ | ✓ all | ✓ all | ✓ own project | ✓ all | ✓ own |
| report.export | ✓ | ✓ all | ✓ all | ✓ own project | ✓ all | ✓ own |
| savedFilter.read | ✓ | ✓ own | ✓ own | ✓ own | ✓ own | ✓ own |
| savedFilter.create | ✓ | ✓ own | ✓ own | ✓ own | ✓ own | ✓ own |
| savedFilter.update | ✓ | ✓ own | ✓ own | ✓ own | ✓ own | ✓ own |
| savedFilter.delete | ✓ | ✓ own | ✓ own | ✓ own | ✓ own | ✓ own |
| import.employee | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ |
| import.client | ✓ | ✗ | ✗ | ✗ | ✓ | ✗ |
| import.project | ✓ | ✗ | ✗ | ✓ own | ✓ | ✗ |
| import.budget | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| import.expense | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ |
| import.pettyCash | ✓ | ✗ | ✓ | ✗ | ✓ | ✗ |
| import.history.read | ✓ | ✓ all | ✓ all | ✓ all | ✓ all | ✓ own |
| calendar.read | ✓ | ✓ all | ✓ all | ✓ own | ✓ all | ✓ own |
| calendar.sync | ✓ | ✗ | ✗ | ✓ own | ✓ all | ✗ |
| auditLog.read | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| dashboard.* | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ own |

Scope:
- `all`: semua record
- `team`: record di project mana user assigned
- `own`: hanya record yang user create/assigned/manage
- `assigned`: hanya project di mana user is assigned (Employee)

### 10.3 Input Validation & Sanitization

- **All server input** melewati Validator sebelum service
- **HTML escape** semua text yang di-render di UI menggunakan `<?= ... ?>` (Apps Script auto-escape) — JANGAN pakai `<?!= ... ?>` kecuali untuk content trusted
- **SQL/Sheet injection**: N/A karena API Sheets sudah aman (bukan text-based query). Tapi hindari passing user input ke `Range.setFormula()`
- **Drive file upload**: MIME allow-list (`application/pdf` + `image/*`) enforced by `ExpenseValidator._mimeRule()` and `CashAdvanceValidator._mimeRule()`; size caps configurable via `Config.EXPENSE` — defaults 25 MB per attachment, ~34 MB per base64 upload payload, 20 attachments per expense/advance. Operators can lower these; raising them requires updating this doc.
- **XSS defense**: Content Security Policy via meta tag (limited di Apps Script sandbox, but set what we can)
- **Advanced-filter payload (Phase 2g)**: user-supplied filter DSL is treated as untrusted input. `SavedFilterValidator` enforces the following before either save or apply:
  - `combinator ∈ { AND, OR }` — no arbitrary strings passed through.
  - Every `field` MUST appear in `FilterFieldRegistry.RESOURCES[resource].fields` — the field allow-list is code-controlled, so a crafted payload cannot filter on `passwordHash`, `approvalChain`, or any other sensitive column that isn't explicitly filterable.
  - Every `operator` MUST be legal for the field's `type` per `FILTER_TYPE_OPERATORS` — no ad-hoc operators reach `FilterEngine`.
  - `conditions.length ≤ Config.FILTERS.MAX_CONDITIONS_PER_FILTER` and `value.length ≤ Config.FILTERS.MAX_VALUE_ARRAY_LENGTH` (for `in`/`notIn`) — DoS bound on per-row eval cost.
  - `dateWithin` values MUST be one of the fixed `FILTER_DATE_WINDOW` tokens; the actual date range is computed server-side against the ERP timezone.
  - `FilterEngine.apply()` runs AFTER the calling service's row-level ACL/visibility scope — a saved filter can never widen visibility, only narrow it.
  - Unknown fields (present in a stale saved filter but no longer in the registry) fail-closed: the condition evaluates `false` for every row.
- **Bulk import CSV (Phase 2h)**: user-supplied CSV is treated as untrusted input. The `ImportService` pipeline enforces the following before ANY row is applied:
  - **Field allow-list** — `ImportRegistry.RESOURCES[resource].columns` is a code-controlled whitelist. Columns absent from the registry are ignored (not written); columns present but non-required may be blank. A crafted CSV cannot smuggle in fields like `passwordHash`, `approvalChain`, `chain`, `createdBy`, or `isSystem` — those columns simply aren't in the registry.
  - **Per-cell coercion** — every value is coerced to its declared type (`string` / `email` / `phone` / `number` / `currency` / `integer` / `date` / `enum` / `ref` / `boolean` / `json`). Malformed cells become row-level errors, never partial writes.
  - **Enum canonicalisation** — enum values are matched case-insensitively against the server-side enum table and coerced to canonical casing; unknown values fail with the full allowed list surfaced back.
  - **FK resolution via named resolvers** — every reference (department code, client code, project number, employee number, category code, fund number, user email) is looked up through `ImportRegistry.RESOLVERS` at validation time. Unresolved refs become row-level errors; the target service is never called.
  - **Row cap** — `Config.IMPORT.MAX_ROWS_PER_FILE` (default 500) rejects oversized files before applying.
  - **File-size cap** — `Config.IMPORT.MAX_FILE_SIZE_BYTES` (default 5 MB) rejects the RPC payload at the boundary.
  - **Service-path preservation** — every row invokes the target service's own `create` / `upsert` (`EmployeeService.create`, `ClientService.create`, `ProjectService.create`, `BudgetService.upsert`, `ExpenseService.upsert`, `PettyCashService.upsertEntry`). Every server-side rule (`PermissionService.require`, validators, referential integrity, state-machine constraints, audit logging, notifications) still fires **per row**. The importer cannot bypass validation by writing directly to the repo.
  - **Formula-injection safety** — `Utilities.parseCsv` returns cell values as raw strings; there is no `Range.setFormula` call anywhere in the import pipeline, so a cell starting with `=`, `+`, `-`, or `@` cannot become an executable formula on any sheet.
  - **Audit** — every `import.run` writes `AUDIT_ACTION.CREATE` on start and `AUDIT_ACTION.UPDATE` on completion with `{ status, okRows, errorRows, elapsedMs }`.
- **Google Calendar sync (Phase 2i)**: the ERP writes to a single org-level secondary calendar. `CalendarService` enforces:
  - **Server-authoritative** — every push is a server-side call to `CalendarApp` under the deployer's identity. Users never obtain a direct handle to the calendar object.
  - **Attendee whitelist** — attendee emails resolve deterministically from `Project.managerId` (via `EmployeeRepository`) and every active `PROJECT_MANAGER` / `OPERATION_MANAGER` `Assignment`. Non-manager employees never receive invites, even if listed as project team members, unless they are also PM/OM elsewhere. Emails are deduped and validated against `REGEX.EMAIL`.
  - **Per-event attendee cap** — `Config.CALENDAR.MAX_ATTENDEES` (default 25) hard-caps the invitation list so a project with hundreds of assignees never trips Google's per-event limits.
  - **Per-project opt-out** — `Projects.syncCalendar = false` skips a project entirely (and cascade-deletes every milestone event). Set on confidential engagements or personal reference projects.
  - **Feature flag runtime override** — `ScriptProperties.CALENDAR_SYNC_ENABLED = "false"` silences sync organisation-wide without a redeploy.
  - **Best-effort semantics** — sync errors NEVER fail the parent write. Failures land as `Failed` map rows with the SDK error truncated to 500 chars; the nightly `CalendarService.runDailySync` sweep retries them.
  - **One-way drift resolution** — manual edits on the Google side are NOT re-imported. The nightly sweep re-applies ERP state, so the calendar cannot leak information that ERP hasn't been asked to share.
  - **Content sanitisation** — event `title`, `description`, and `location` come from ERP fields that have already been validated by `ProjectValidator` / `MilestoneValidator`; `attendees` are email-regex-checked; no user-supplied HTML reaches the calendar (Google Calendar strips HTML in event bodies anyway).
- **Dark mode (Phase 2j)**: `auth.setTheme` accepts a single enum value (`light` / `dark` / `auto`) validated by `AuthValidator.validateSetTheme`. The RPC has no scope check beyond "authenticated" because users can only change their own theme — there is no `userId` parameter and the write always targets `ctx.userId`. Every write is audit-logged on module `user` with `oldValue.theme` / `newValue.theme`. No sensitive data is exposed by the response (which only echoes back the caller's own public view).
- **Timesheet (Phase 3a)**: `TimesheetService` performs three layers of authorisation on every write:
  - **Structural** — every RPC calls `PermissionService.require(ctx, 'timesheet', <action>, <scope>)` before touching data. `upsertWeek` / `submit` require the caller to own the target employee id or hold scope `all`. `approve` / `reject` require either scope `all` or PM-of-a-touched-project (resolved via `AssignmentRepository.findByProject` + `ASSIGNMENT_ROLE.PROJECT_MANAGER` + `ASSIGNMENT_STATUS.ACTIVE`). `lock` / `unlock` require scope `all`.
  - **State machine** — every transition is guarded by `_assertIn(bag, from, action)` which throws `StateTransitionError` if the current status doesn't allow the requested verb. Buckets: `EDITABLE` (`Draft`, `Rejected`), `SUBMITTABLE` (`Draft`, `Rejected`), `APPROVABLE` (`Submitted`), `REJECTABLE` (`Submitted`), `LOCKABLE` (`Approved`), `UNLOCKABLE` (`Locked`). An employee cannot approve their own submission, and the state machine refuses double-approvals if two approvers race.
  - **Input** — `TimesheetValidator.validateUpsertWeek` enforces the Monday-of-week rule so a caller can't sneak in a half-week span. `validateEntries` refuses hours ≤ 0, hours > `MAX_HOURS_PER_DAY`, hours not on the `HOURS_STEP` grid, days outside `[weekStartDate, weekEndDate]`, and any day whose total exceeds `MAX_HOURS_PER_DAY` after aggregation.
  - **Concurrency** — every write goes through `LockHelper.withLock` so simultaneous save + submit + approve calls serialise.
  - **Audit** — every transition (`upsertWeek`, `submit`, `approve`, `reject`, `lock`, `unlock`, auto-lock) writes an `AuditLog` row on module `timesheet` with `oldValue.status` + `newValue.status` and a per-verb `AUDIT_ACTION` (`UPDATE`, `APPROVE`, `REJECT`, `CLOSE`, `REOPEN`). Auto-lock runs as `userId: 'system'` for traceability.
  - **Lock semantics** — `Locked` is the only status where edits, submits, and further approvals are refused. `unlock` is a separate scope-`all`-only RPC that returns the status to `Approved`. There is no "delete a locked timesheet" path — soft-delete is available on the repository but not exposed through the controller.
  - **Feature flag** — `Config.FEATURES.TIMESHEET` gates every service entry-point. When off, every RPC throws `ValidationError('Timesheet feature is disabled.')` so a rogue caller can't bypass the UI.
  - **Notification content** — timesheet notifications never include hours per day or per project; only totals and week label. This keeps hour-level detail behind the RBAC-gated `get` RPC.
- **Client Portal (Phase 3c-α)**: external-tenant read-only surface. Security is layered so no single misconfig breaks tenant isolation:
  - **Separate auth path** — `ClientAuthService` writes to the `ClientUsers` sheet (not `Users`). Email uniqueness holds per-table, so a client contact's email can shadow a staff email without cross-contamination on either login flow. The staff-only Employee auto-link helper never runs on a CLIENT login because `AuthService.login` is never reached.
  - **Structural — role guard** — every authenticated `portal.*` handler is wrapped in `_clientOnly` (in `PortalController`) that refuses any session whose `roleCode !== 'CLIENT'`. This is defense-in-depth: even if the permissions matrix were mis-seeded and a staff role picked up a `portal.*` grant, the controller would still throw before hitting the service.
  - **Structural — permissions** — `PERMISSION_MATRIX.CLIENT` holds *only* `portal.*` entries with scope `own`. No admin resource (project / expense / user / etc.) is granted, so `PermissionService.require(ctx, 'project', 'read', ...)` from any staff service will always deny a CLIENT session.
  - **Tenant isolation** — `PortalService` reads `ctx.clientId` from the session and treats it as the sole source of truth. Client-supplied `clientId` fields in payloads are ignored. `portal.project.get` and `portal.files.list` re-fetch the project and verify `project.clientId === ctx.clientId`, throwing `NotFound` (not `PermissionDenied`) on foreign IDs so nothing about existence leaks.
  - **Data sanitisation** — `_scrubProject`, `_scrubMilestone`, and `_scrubFile` are the exclusive contract for CLIENT-visible fields. Staff-only data — manager PII, contract value, notes, internal drive folder IDs, milestone weights — is deliberately omitted at the sanitiser boundary rather than at the UI layer, so any future new field defaults to server-invisible.
  - **Drive scoping** — `DriveHelper.listProjectClientFolders` walks only whitelisted subfolders (`Config.PORTAL.VISIBLE_SUBFOLDERS`, default `contracts`, `photos`, `reports`). `receipts/` is deliberately excluded because its per-expense subfolder names embed internal expense numbers (`EXP-YYYY-####`) that leak accounting shape. The walk is one level deep to keep the list bounded and predictable.
  - **Session TTL** — `Config.PORTAL.SESSION_IDLE_MINUTES` (default 2 h, vs staff 8 h) and `SESSION_REMEMBER_DAYS` (7 d, vs 30 d). Short expiry limits stolen-token blast radius, and clients typically just check a status and log out.
  - **Independent lock-out** — `Config.PORTAL.LOGIN_MAX_ATTEMPTS` (default 8) lives on the `ClientUsers` sheet's `failedLoginCount` column. An attacker hitting the portal cannot lock a staff user because the counters are on different rows in different sheets. On threshold hit, `ClientUserRepository` flips the row to `Locked` and destroys any live sessions.
  - **Password lifecycle** — same primitives as staff (`Hasher.hash` + `Hasher_.constantTimeEqual_`) so future crypto hardening lands in one place. Reset links carry 30-min TTL and include the `?app=portal` query so the reset flow lands on the portal shell rather than the staff shell.
  - **Referential integrity on login** — `ClientAuthService.login` refuses to issue a session when the linked `Clients` row is soft-deleted. Combined with `SessionStore.destroyForUser` firing on any status change, an OM revoking a client tenant kills every live portal session for that client on the next Sheet write.
  - **Audit** — new `AUDIT_MODULE.CLIENT_AUTH` scopes every portal login / logout / password event. `AUDIT_MODULE.PORTAL` is reserved for future write-side actions (Phase 3c-β). Failed logins always audit with a reason (`unknown_email`, `locked`, `bad_password`, `client_deleted`) so a post-incident audit can distinguish password spraying from account-take-over.
  - **Feature flag** — `Config.FEATURES.CLIENT_PORTAL` is checked by `Router.doGet` (refuses to render `PortalShell` when off) *and* by `PortalService._requireFeature` on every RPC. Flipping the flag off is a single edit that closes the entire attack surface.
- **Notification channels — Telegram + Google Chat (Phase 3g)**: outbound-heavy integration with a tightly-scoped inbound path. Security posture:
  - **No public webhook, no `doPost`** — the deployed web app stays `access: DOMAIN` and no `doPost` handler exists in the codebase. Telegram inbound is served by long-polling `getUpdates` on a scheduled trigger; Google Chat is outbound-only. This eliminates the "anyone on the internet can POST here" attack surface entirely.
  - **Token secrecy** — `TELEGRAM_BOT_TOKEN` is stored in `ScriptProperties` only. It is never returned from an RPC, never sent to the client, never logged. `setupTelegramBot('<token>')` validates via a Bot API `getMe` roundtrip before persisting; passing `''` clears the token. Compromise recovery = revoke via `@BotFather` (`/revoke`) → generate new token → `setupTelegramBot(newToken)`.
  - **URL secrecy for Chat** — Google Chat Incoming Webhook URLs are the sole credential for posting to a space. They are stored on the `UserNotificationChannels` row as `identifier`. `GoogleChatService.validateWebhookUrl` refuses any URL whose host ≠ `chat.googleapis.com` or whose path is missing `key=` / `token=` query params, so a user cannot accidentally paste a stolen URL from a look-alike domain. Rotation = delete the space-side webhook + re-add + re-bind on the Preferences page.
  - **One-shot verification code** — the 6-digit Telegram `/link` code is returned exactly once from `channels.telegram.generateCode` and never re-exposed by `channels.getStatus`. Codes expire in `Config.NOTIFICATION_CHANNELS.TELEGRAM.LINK_CODE_TTL_MINUTES` (default 15). `UserNotificationChannelRepository.findByPendingCode` filters out expired codes at read time, so a stolen code past its TTL is dead even if the row still exists.
  - **User-scoped binding** — every `channels.*` RPC operates on `ctx.userId` and never accepts a `userId` parameter. Users can only bind / unbind / test their own channels. No admin cross-user RPC surface exists yet (parking as a future enhancement).
  - **Tenant boundary on emit** — `NotificationService._emitToMany` only ever writes rows for the recipient's own user id. External channel bindings are per-user rows in `UserNotificationChannels`; there is no shared identifier that could cross-contaminate two users' deliveries.
  - **Feature flag layering** — `Config.FEATURES.TELEGRAM` and `Config.FEATURES.GOOGLE_CHAT` are checked at THREE layers of defense: `_emitToMany` refuses to queue when flag is off; both workers early-return when flag is off (Telegram also short-circuits on missing token); the UI hides the columns + cards when `channels.getStatus.features` reports off. Flipping either flag = single-line edit + no redeploy needed.
  - **Rate-limit posture** — workers pace with a 120 ms sleep between sends and cap `MAX_PER_RUN=30`, so a full run tops out at ~4 msg/sec — an order of magnitude under Telegram's 30 msg/sec global cap and Google Chat's ~60/min per-space cap. 429 responses respect Telegram's `retry_after` hint (bounded by a 5×`RETRY_BASE_DELAY_MS` per-call sleep cap so we never exceed the 6-min execution ceiling).
  - **Delivery observability without leakage** — the Notifications row carries `<channel>Error` (truncated at 250 chars) for the LAST failure per row. Repeated retryable failures don't spawn per-attempt audit rows (would flood `AuditLogs`); only the terminal outcome (success or `failed` after `MAX_ATTEMPTS`) is audited on `AUDIT_MODULE.NOTIFICATION_CHANNEL / AUDIT_ACTION.SEND`.
  - **Unlink authority** — a Telegram user can unilaterally sever the binding by typing `/unlink` in the chat. The server flips `status = Disabled`, clears the `identifier`, and best-effort sends a farewell notice. This gives a compromised-chat-owner or a bot-blocked user the fastest possible kill-switch without needing to log into the ERP.
  - **Independent worker lifecycle** — `installNotificationChannelTriggers()` installs three time-based triggers (`processTelegramQueue`, `processGoogleChatQueue`, `pollTelegramUpdates`). `uninstallNotificationChannelTriggers()` removes them cleanly. Emergency kill = uninstall triggers + flip feature flags to `false` → queue drains to `failed` on retry exhaustion → next emit stops queuing.
  - **Audit** — new `AUDIT_MODULE.NOTIFICATION_CHANNEL` with actions `LINK` (code issued or binding activated), `UNLINK` (any channel), `SEND` (per outbound delivery outcome). Every `SEND` row carries channel + user id + category + type + short error string, so a "why didn't Alice get the approval notification?" question is answerable in one grep.

### 10.4 Sensitive Data Handling

- Password **tidak pernah** di-log
- Password **tidak pernah** dikirim ke client (bahkan hash-nya)
- passwordResetToken hanya di-embed di email link, tidak di-log full value
- Field sensitif di AuditLog: masked (`old: "***"`, `new: "***"`)

### 10.5 Audit Logs (Requirement Detail)

Wajib log setiap kejadian:

| Event | Module | Notes |
|---|---|---|
| Login success/failed | auth | with email (denormalized) |
| Logout | auth | |
| Password change | auth | |
| Password reset request | auth | |
| Password reset complete | auth | |
| Session expired | auth | |
| Permission denied | auth | with resource/action attempted |
| Employee CRUD | employee | old/new |
| Client CRUD | client | |
| Project CRUD | project | |
| Project status change | project | especially → Completed/Cancelled |
| Milestone completion | project | |
| Assignment CRUD | assignment | especially role/allocation changes |
| Budget submit/approve/reject | budget | |
| Expense submit/approve/reject/pay | expense | |
| Cash advance submit/approve/reject/disburse/settle | cashAdvance | old/new status per action |
| Project issue create/update/assign/resolve/close/reopen/escalate | issue | includes status transition + escalation reason |
| Petty cash fund open/suspend/resume/close | pettyCash | includes reason on suspend/close |
| Petty cash entry submit/approve/reject/post/delete | pettyCash | balance impact captured on POST |
| Petty cash reconciliation submit/approve/reject | pettyCash | includes variance + adjustment entry id |
| Budget request create/update/submit/approve/reject/revise/apply/delete | budgetRequest | Apply captures source (and Transfer target) planned before/after in `appliedBudgetDetailBefore/After` + `appliedTargetDetailBefore/After` |
| Report export | report | `entityId` = report type, `newValue` = `{ type, format, params, rowCount, fileId, fileUrl, filename }` |
| Saved filter create/update/delete/setDefault | savedFilter | `entityId` = filter id; `newValue` includes the resource + full DSL — useful for auditing which crafted queries a user pinned |
| Bulk import start / complete | import | `entityId` = job id; start writes `{ resource, totalRows, status: Running }`; completion writes `{ status, okRows, errorRows, elapsedMs }` |
| Calendar event create / update / delete | calendar | `entityId` = ERP resource id (project/milestone); `newValue = { op: 'create'\|'update'\|'delete', eventId }` |
| Calendar manual resync | calendar | `entityId` = project id; `newValue = { projectStatus, milestoneCount, errorCount }` |
| Calendar sweep completion | calendar | `entityId` = `daily.sweep`; `newValue = { checked, synced, failed, skipped }` |
| Calendar feature toggle | calendar | `entityId` = `feature.calendar_sync`; `newValue = { enabled }` |
| User role change | user | |
| Setting change | setting | |

Format entry:
```json
{
  "id": "LOG_...",
  "timestamp": "2026-07-28T14:30:00+07:00",
  "userId": "USR_...",
  "userEmail": "haryanto@company.com",
  "action": "UPDATE",
  "module": "assignment",
  "entityId": "ASN_...",
  "oldValue": {"allocationPercentage": 50},
  "newValue": {"allocationPercentage": 80},
  "ipAddress": null,
  "userAgent": "Mozilla/5.0..."
}
```

### 10.6 Session Handling

- Session token generate: `Utilities.getUuid()` + additional 16 bytes random hex
- Storage: `PropertiesService.getUserProperties()` (per-user, per-script)
- Server-side session validation setiap request:
  ```
  1. Get sessionToken from client (via google.script.run automatic user context OR explicit header)
  2. Lookup di sessions map (in-memory + cache)
  3. Cek expiry
  4. Rotate expiry (sliding session)
  ```
- Note: Karena Apps Script Web App bisa berjalan sebagai "user accessing" mode, kita bisa manfaatkan `Session.getActiveUser().getEmail()` sebagai fallback identity. Namun untuk enforcement custom RBAC, kita tetap butuh custom session.

### 10.7 Deployment Security

- Web App deploy sebagai: **Execute as: Me** + **Access: Anyone with Google account in Workspace** (bila internal), ATAU **Execute as: User accessing** untuk lebih strict (butuh setiap user authorize once)
- Script Property `PASSWORD_PEPPER` set manual sekali, tidak di-commit
- Spreadsheet ID di `Config.gs` boleh commit (sheet di-protect ACL Google)
- Drive folder root: hanya shared ke Workspace domain, tidak public

### 10.8 GDPR / Privacy Considerations (Ready for Future)

- Data karyawan sensitive (emergency contact, salary implicit di budget) → hanya HR/Admin
- Ability to export/delete personal data on request (Phase 3)
- Retention policy configurable (default: audit log 7 tahun, notification 90 hari)

---

## Section 11. Risks & Edge Cases

### 11.1 Technical Risks (Google Sheets Backend)

| Risk | Severity | Mitigation |
|---|---|---|
| **6-menit execution limit** timeout | High | Batching, chunked processing, background triggers untuk long jobs |
| **10 juta cell limit** per spreadsheet | Medium | Monitor row count, alert saat > 70%, plan archive/split sheet |
| **Concurrent write collision** | High | `LockService` untuk semua writes; retry dengan exponential backoff |
| **Cache eviction unexpected** | Low | Fallback to sheet lookup jika cache miss |
| **Quota daily** (email 100–1500, script runtime 90 min/day) | Medium | Rate limiting, priority queue untuk notifications, alert admin di 80% quota |
| **Sheet manually edited by user** | High | Sheet protection (Range Protection API), critical sheets kunci untuk edit manual, snapshot backup daily |
| **Data corruption** | Medium | Daily backup via `DriveApp.getFileById().makeCopy()`; PropertiesService restore point |
| **ID collision** (astronomically low tapi mungkin) | Low | ULID collision handling: retry 3x with different random |
| **Cache poisoning bug** | Medium | Cache versioning, invalidate on schema change |

### 11.2 Business Logic Edge Cases

| Edge Case | Handling |
|---|---|
| Employee dihapus tapi masih ada assignment aktif | Soft delete only; block delete jika ada assignment `Active`. Force-close all assignments dulu |
| Project di-cancel dengan expense pending approval | Auto-reject pending expenses dengan reason "Project cancelled" |
| Budget disetujui, lalu contract value berkurang | Warning saja; budget tetap valid tapi flag `overContract` |
| Employee resign di tengah project | Set assignment `endDate = today`, status `Completed`, notify PM untuk re-assign |
| Milestone weight sum ≠ 100 | Warning UI, tapi progress calculation normalize otomatis |
| Assignment overlap (multiple PM aktif di project sama) | Diperbolehkan (per requirement multiple PM); UI show semua |
| User login dari 2 device | Boleh (session terpisah), tapi password change kill semua session |
| Approval chain skip karena approver resign | Fallback ke role level: cari user aktif dengan role sama, jika kosong escalate ke Admin |
| Expense currency ≠ project currency | Store both, use exchange rate config (Phase 2); Phase 1 assume IDR everywhere |
| Timezone (tim remote lintas timezone) | Server pakai UTC internal, display sesuai user timezone setting (default GMT+7) |
| Import bulk employee dengan email duplikat | Skip duplicate + report error CSV |
| Assignment start date di masa depan | Diperbolehkan (planned assignment), status `Active` tapi UI tampilkan "Upcoming" badge sebelum tanggal |
| Drive file receipt dihapus manual user | Cek existence saat view; jika 404 → tampil placeholder + audit log warning |
| Zero-value expense | Ditolak (min IDR 1) |
| Negative budget adjustment (revision downward setelah expense recorded) | Warning tapi diperbolehkan; recalculate remaining |
| Employee re-hired (returning) | Buat record baru (Employee ID baru), OR reactivate old (config choice) |
| Client name berubah (rebranding) | Update in place, audit log lama tetap show snapshot lama via oldValue |
| Project delete after approve (should not happen) | Hard block, hanya bisa cancel |
| Concurrent assignment update oleh 2 PM | LockService serialize; last-write wins with audit log full trace |
| Password reset link di-forward | Token single-use, invalidate after first successful use |
| User dihapus tapi punya audit trail | Denormalized `userEmail` di AuditLog tetap valid; user record set `isDeleted` |

### 11.3 UX Edge Cases

- Empty state di semua list (illustration + "No data yet" + CTA create)
- Loading state (skeleton screen bukan spinner-only)
- Long text (deskripsi, notes) → truncate + "read more"
- Very large numbers (contract value miliaran) → format `Rp 1.250.000.000` dengan short mode `Rp 1,25 M`
- Very long employee name / project name → truncate dengan tooltip full
- Slow network → toast "Request taking longer than usual..."
- Offline → detect + show banner (Phase 2)

### 11.4 Operational Risks

| Risk | Mitigation |
|---|---|
| **Admin lupa password** | Manual reset via Script Editor (procedure documented) |
| **Spreadsheet accidentally deleted** | Restore dari Drive trash within 30 hari; automated daily backup |
| **Wrong permission grant** | Audit log RBAC + weekly review procedure |
| **Bug produksi** | Feature flag di Config.gs untuk quickly disable module; rollback via clasp version |
| **Dev workflow tanpa staging** | Setup staging spreadsheet (STAGING_SPREADSHEET_ID env config toggle) |

### 11.5 Migration Risk (Sheets → Cloud SQL Future)

| Risk | Mitigation |
|---|---|
| Data type mismatch | Repository layer sudah konversi; type-safe di service |
| Downtime saat migrasi | Dual-write period (write to both), lalu switchover baca dari SQL |
| ID collision saat merge | ULID sudah collision-safe |
| Referential integrity broken data | Migration script include orphan cleanup phase |
