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

Tasks:
- [ ] `BudgetRepository`, `BudgetDetailRepository`, `BudgetCategoryRepository`
- [ ] `BudgetService` (upsert, submit, approve, reject, revise)
- [ ] `BudgetValidator`
- [ ] `BudgetController`
- [ ] UI Budget: BudgetForm (category × amount grid), BudgetList
- [ ] `ExpenseRepository`, `ExpenseService`, `ExpenseValidator`, `ExpenseController`
- [ ] Approval workflow engine: threshold-based routing, approval chain in JSON
- [ ] `ApprovalService` (routeNext, approve, reject)
- [ ] UI Expense: ExpenseList (filter by status, project, date), ExpenseForm (with Drive receipt upload)
- [ ] UI Approval Inbox (per user role)
- [ ] Realtime remaining budget update on expense pay
- [ ] Email notification untuk approval chain
- [ ] Audit log semua approval decision
- [ ] Manual test: 
  - Submit expense < PM threshold → langsung ke Finance
  - Submit expense > Director threshold → PM → Finance → Director
  - Reject di step manapun → notif requester
  - Pay approved expense → budget remaining update
  - Try approve without permission → denied

### 12.8 Phase 1f — Dashboard + Notifications (Week 13)

Tasks:
- [ ] `DashboardService` — aggregate queries per role
- [ ] `NotificationService` + `NotificationRepository`
- [ ] `EmailService` (template render + Gmail send + retry queue)
- [ ] `DashboardController`, `NotificationController`
- [ ] UI Dashboard Director: 4 KPI + 2 chart + late projects table
- [ ] UI Dashboard PM: my projects, team allocation donut
- [ ] UI Dashboard Finance: pending approval, cash flow, expense by category
- [ ] UI Dashboard Employee: my assignments
- [ ] Bell icon dengan unread count + dropdown notification list
- [ ] Notification preferences page
- [ ] Trigger daily: assignment expire, milestone reminder (H-3, H-1, overdue)
- [ ] Trigger hourly: email queue retry
- [ ] Manual test semua dashboard per role

### 12.9 Phase 1g — Polishing & UAT (Week 14)

Tasks:
- [ ] End-to-end test scenarios (manual checklist)
- [ ] UX polish: empty states, loading states, error states, toast consistency
- [ ] Responsive test (mobile, tablet)
- [ ] Performance test dengan 1000 dummy records per sheet
- [ ] Security review self-audit (per doc 05)
- [ ] Documentation: user manual per role (Google Doc)
- [ ] Backup script setup (daily copy spreadsheet)
- [ ] UAT dengan 2-3 real user, gather feedback, iterate

### 12.10 Phase 2 — Nice-to-Have (Weeks 15–20)

Prioritas urutan implementasi:
1. Project Issues (issue register, escalation, resolution tracking)
2. Petty Cash formal workflow (terpisah dari Expense)
3. Budget Request formal workflow
4. Reports export (PDF via HtmlService → Blob, XLSX via Sheets copy)
5. Advanced Filter builder
6. Bulk import CSV
7. Google Calendar sync milestone
8. Dark mode

### 12.11 Phase 3 — Future (On Demand)

- Timesheet & billable hours
- Client-facing portal
- Invoice generation
- Looker Studio dashboard
- WhatsApp API integration
- Google Chat bot
- Cloud SQL migration
- PWA mobile
- SSO Google OAuth
- 2FA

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
