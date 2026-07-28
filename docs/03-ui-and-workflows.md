# Doc 03 — UI Design & Business Workflows

## Section 5. UI/UX Design

### 5.1 Design Language

- **Framework**: Bootstrap 5.3 (CDN)
- **Icons**: Material Icons (CDN)
- **Charts**: Chart.js 4.x (CDN)
- **Font**: Inter (Google Fonts) — clean, ERP-appropriate
- **Palette**:
  - Primary: `#0d6efd` (Bootstrap primary) — buttons, links
  - Success: `#198754` — approved, on-track
  - Warning: `#ffc107` — pending, at-risk
  - Danger: `#dc3545` — rejected, overdue
  - Dark surface: `#212529` (dark mode Phase 2)
- **Density**: Compact table, comfortable form (16px input height)
- **Motion**: Subtle transition 150ms, no gratuitous animation

### 5.2 Global Layout

```
┌──────────────────────────────────────────────────────────────┐
│  Top Navbar: [Logo] [Search] .............. [Bell] [Avatar▼] │
├────────────┬─────────────────────────────────────────────────┤
│            │                                                 │
│  Sidebar   │           Content Area                          │
│  ─────     │  ┌───────────────────────────────────────────┐  │
│  Dashboard │  │  Breadcrumb: Home / Projects / Alpha      │  │
│  Employee  │  │                                           │  │
│  Client    │  │  Page Title    [Actions ...]              │  │
│  Project ▸ │  │                                           │  │
│  Assignmnt │  │  KPI Cards / Filters                      │  │
│  Budget  ▸ │  │                                           │  │
│  Expense   │  │  Data Table / Chart / Form                │  │
│  Report  ▸ │  │                                           │  │
│  Settings  │  │  Pagination                               │  │
│            │  └───────────────────────────────────────────┘  │
│  ─────     │                                                 │
│  User info │  Footer: Version · Copyright                    │
└────────────┴─────────────────────────────────────────────────┘
```

- Sidebar collapsible (hamburger di mobile → offcanvas)
- Top navbar sticky
- Content area padding 24px, max-width 1400px (readable)
- Bottom sheet dialog untuk mobile forms

### 5.3 Key Screens

#### 5.3.1 Login Page
- Centered card 400px
- Logo di atas
- Email + password + "Remember me" checkbox
- "Forgot password?" link
- Error alert inline

#### 5.3.2 Dashboard (Role-Based)

**Director / Executive**:
- 4 KPI cards: Active Projects, Total Contract Value YTD, Budget Utilization %, Pending Approvals
- Chart Bar: Budget vs Actual per project (top 10)
- Chart Line: Revenue trend 12 bulan
- Table: Top 5 late projects
- Recent activities feed (right sidebar)

**Project Manager**:
- KPI: My Projects, My Team Size, Pending Issues, Budget Remaining
- Table: My active projects dengan progress bar + due date
- Chart: Team allocation (donut)
- Quick actions: Create Project, Assign Team, Log Issue

**Finance**:
- KPI: Pending Expense, Pending Petty Cash, This Month Realization, Budget Overrun Alerts
- Table: Expenses pending approval
- Chart: Cash flow (line)
- Chart: Expense by category (donut)

**Employee**:
- KPI: My Active Projects, My Allocation %, My Pending Tasks
- Table: My assignments (project, role, allocation, endDate)
- Notifications summary

#### 5.3.3 Data Tables (Reusable Component)

Features:
- Server-side pagination (25/50/100)
- Column search + global search
- Sortable columns
- Column filter dropdown (per column jika enum)
- Row actions dropdown (View/Edit/Delete/…)
- Bulk selection + bulk action (Phase 2)
- Empty state illustration + CTA
- Loading skeleton
- Export button (Copy to Sheet / PDF — Phase 2)

#### 5.3.4 Forms

- Vertical layout, label di atas input
- Required fields marked `*`
- Inline validation (blur event)
- Server error banner di atas
- Sticky bottom actions (Cancel + Submit)
- Two-column layout untuk form panjang (Employee, Project)
- File upload widget → Drive picker
- Multi-select untuk assign team (searchable via employee)

#### 5.3.5 Project Detail Page (Tabbed)

```
Project: PRJ-2026-0012 — Alpha CRM Development
Status: [Active]  Progress: [██████░░░░ 62%]  [Actions ▼]

[Overview] [Team] [Milestones] [Budget] [Expenses] [Issues] [Documents] [Activity]
├──────────────────────────────────────────────────────────
│  Overview: Client info, contract, dates, KPI mini
│  Team: List assignments dengan filter role, [+ Assign]
│  Milestones: Gantt-like list dengan progress
│  Budget: Category breakdown, planned vs realized bar
│  Expenses: Table + [+ Add Expense]
│  Issues: (Phase 2)
│  Documents: Drive folder embed
│  Activity: Audit log feed
```

#### 5.3.6 Assignment Management

Dua view:
- **By Project**: Show semua employee di project X, group by role, dengan allocation bar
- **By Employee**: Show semua project X handle, timeline calendar view (Phase 2 basic list)

Multi-assign dialog:
- Select employees (multi-select searchable)
- Select role (single per batch, atau multi jika beda)
- Allocation % (default 100)
- Start/End date
- Warning banner bila akan menyebabkan over-allocation

### 5.4 Reusable Shared Components

| Component | Purpose |
|---|---|
| `<AppShell>` | Sidebar + Navbar layout wrapper |
| `<PageHeader>` | Title + breadcrumb + actions |
| `<KpiCard>` | Metric widget dengan icon + trend |
| `<DataTable>` | Table dengan pagination + search |
| `<FormField>` | Label + input + validation feedback |
| `<Modal>` | Bootstrap modal dengan header/body/footer slot |
| `<ConfirmDialog>` | "Are you sure?" pattern |
| `<Toast>` | Bottom-right notification |
| `<Loader>` | Spinner full-page atau inline |
| `<EmptyState>` | Illustration + message + CTA |
| `<ErrorState>` | Error illustration + retry |
| `<FilterBar>` | Search + filter chips |
| `<Pagination>` | Standard bootstrap pagination |
| `<AvatarStack>` | Team member avatars overlap |
| `<StatusBadge>` | Colored pill (Active/Draft/Rejected/…) |
| `<ProgressBar>` | With label & color coding |

### 5.5 Mobile Responsiveness

- < 768px: Sidebar → offcanvas
- Tables → convert to card view atau horizontal scroll
- Multi-column form → single column
- Modals → full-screen
- KPI cards → 2 kolom (bukan 4)

### 5.6 Accessibility Baseline

- WCAG 2.1 AA target
- Semantic HTML (`<nav>`, `<main>`, `<button>` real)
- Kontras rasio ≥ 4.5:1
- Keyboard nav: Tab order logical, focus visible
- ARIA labels untuk icon-only buttons
- Skip-to-content link

---

## Section 6. Business Workflows

### 6.1 Workflow: User Login

**Happy Path**
1. User buka aplikasi → redirect ke `/login` jika no session
2. Input email + password → submit
3. Server: hash password, compare dengan stored hash
4. Cek user status (Active); jika Locked → tolak
5. Generate session token, simpan di PropertiesService/UserProperties
6. Update `lastLoginAt`, reset `failedLoginCount`
7. Log ke AuditLogs (`LOGIN` action)
8. Redirect ke dashboard sesuai role

**Alt Flow — Remember me**
- Extend session ke 30 hari (opsional)

**Error Flow — Wrong Password**
1. Increment `failedLoginCount`
2. Jika ≥ 5 dalam 15 menit → set status `Locked`, notify Admin via email
3. Tampilkan pesan generic "Invalid credentials" (no user enumeration)
4. Log failed attempt

**Error Flow — Locked / Inactive**
- Show "Account locked, contact admin"

### 6.2 Workflow: Forgot Password

1. User input email
2. Server: generate reset token (random 32 char), simpan `passwordResetToken` + `passwordResetExpiry` (1 jam)
3. Kirim email via Gmail dengan reset link `/reset?token=xxx&email=yyy`
4. User klik link → form new password
5. Server validasi token + expiry, update passwordHash, clear token
6. Log ke AuditLogs
7. Kirim email konfirmasi

### 6.3 Workflow: Create Project + Assign Team

**Happy Path**
1. PM klik "New Project"
2. Fill form: name, client (select), type, dates, contract value
3. Server: validate, generate projectNumber (`PRJ-2026-NNNN`), create Project record
4. Auto-create Drive folder → simpan folderId
5. Redirect ke Project Detail → tab Team
6. PM klik "Assign Team" → multi-select employees + role + allocation
7. Server: validasi FK, buat ProjectAssignments (batch), notify each employee
8. Log ke AuditLogs

**Alt Flow — Save as Draft**
- Status `Draft`, tidak trigger notification, tidak require budget

**Error Flow — Duplicate Project Number** (should not happen dengan auto-gen, tapi safeguard)
- Regenerate & retry

**Error Flow — Employee sudah Full-Allocated**
- Warning banner, tetap boleh assign, log warning

### 6.4 Workflow: Budget Planning + Approval

**Happy Path**
1. Finance/PM buat Budget untuk project → status `Draft`
2. Add BudgetDetails per kategori (Salary, Cloud, dsb) dengan plannedAmount
3. Submit → status `Submitted`, notify Director bila total > threshold
4. Director review, approve → status `Approved`, log
5. Notify PM + Finance
6. Sekarang expense bisa di-submit terhadap budget ini

**Alt Flow — Reject**
- Status `Rejected` dengan komentar
- Notify submitter

**Alt Flow — Revise**
- Status `Revised`, kembali ke Draft/Submitted

**Error Flow — Total > Contract Value**
- Warning, tetap boleh dengan approval Director

### 6.5 Workflow: Expense Submission & Approval

**Happy Path**
1. Employee/PM submit Expense: project, category, amount, receipt (upload → Drive)
2. Server: buat record, status = `Submitted`
3. Determine approval chain berdasarkan amount vs thresholds:
   - < PM threshold → skip ke Finance
   - PM threshold ≤ amount < Finance threshold → PM approve
   - Finance threshold ≤ amount < Director threshold → PM + Finance
   - ≥ Director threshold → PM + Finance + Director
4. Set status ke `PendingPM` (atau langsung `PendingFinance`)
5. Notify next approver
6. Approver approve → advance status
7. Terakhir approved → status `Approved`
8. Finance mark as `Paid` → update `budgetDetail.realizedAmount`
9. Log setiap step

**Alt Flow — Reject di step manapun**
- Status `Rejected`, notify requester, log komentar

**Error Flow — Budget Exceeded**
- Warning, tetap boleh submit dengan flag `overBudget`, escalate ke Director

### 6.6 Workflow: Assignment Change

**Happy Path**
1. PM/OM edit existing assignment (allocation, endDate, status)
2. Server: capture old value, apply new value
3. Log to AuditLogs dengan oldValue + newValue
4. Notify employee via email + in-app

**Business Rule**
- Assignment status berubah ke `Completed` bila endDate < today (auto job daily)
- Assignment tidak boleh di-hard-delete; harus di-set `Cancelled`

### 6.7 Workflow: Milestone Completion

1. PM mark milestone `Completed` dengan `completedAt = now()`
2. Recalculate project.progress = sum(milestone.weight WHERE completed) / sum(weight) * 100
3. Notify stakeholders
4. Log

### 6.8 Workflow: Session Timeout

1. Setiap request cek session expiry
2. Jika expired → redirect ke login dengan `returnUrl`
3. Log ke AuditLogs (SESSION_EXPIRED)

### 6.9 Workflow: Notification Delivery

**In-App**
- Insert row ke `Notifications` sheet dengan userId recipient
- Client polling tiap 60 detik (Phase 2: use Apps Script realtime via ScriptProperties trigger)

**Email**
- Trigger via `MailApp.sendEmail()` async (queue-like via Trigger)
- Template HTML di-file `templates/email/*.html`
- Retry 3x jika gagal, log
