# Doc 01 — Business Analysis & Functional Requirements

## Section 1. Business Analysis

### 1.1 Business Purpose

Internal ERP untuk perusahaan IT Services / Software House yang mengelola proyek development bagi klien. Sistem menggantikan spreadsheet ad-hoc, WhatsApp broadcast, dan email thread yang saat ini digunakan untuk mengelola siklus hidup proyek—mulai dari onboarding klien, alokasi developer, tracking progress, hingga kontrol budget & expense.

Tujuan utama:

1. **Single source of truth** untuk data proyek, karyawan, klien, dan finansial.
2. **Transparansi alokasi** developer ke proyek (siapa mengerjakan apa, di mana).
3. **Kontrol finansial** (budget vs actual, pending approval, cash flow).
4. **Reporting instan** untuk management review mingguan.
5. **Audit trail** untuk keputusan penting (assignment change, budget approval).

### 1.2 Business Process (High-Level)

```
Client Onboarding → Contract Signed → Project Created → Team Assigned
      ↓                                                       ↓
Budget Planned ←────────────────── Milestones Defined ← Sprint Started
      ↓                                                       ↓
Expenses Logged → Approved → Paid                    Progress Reported
      ↓                                                       ↓
Budget Realization ←──────────── Monthly Review ←──── Issues Tracked
      ↓                                                       ↓
                          Project Closure & Retrospective
```

### 1.3 Actors & Roles

| Role | Kewenangan Utama |
|---|---|
| **Administrator** | Full access, user management, konfigurasi sistem, master data |
| **Director** | Read-all + approve budget besar (> threshold), executive dashboard |
| **Finance** | Kelola budget, expense, petty cash, generate finance report |
| **Project Manager (PM)** | Manage proyek assigned, assign team, log issues, request budget |
| **Operation Manager** | Overview semua proyek, resource planning, escalation |
| **Site Supervisor** *(rare di IT services, tetap disediakan)* | Field supervision, laporan harian jika ada on-site work |
| **Employee (Developer/Engineer/QA)** | View proyek sendiri, log timesheet ringkas, view profil |

### 1.4 Detailed Workflow (Key Scenarios)

**Scenario A — Onboarding Proyek Baru**
1. Sales/PM membuat record Client (jika belum ada)
2. PM membuat Project dengan info: nama, client, tanggal, contract value, tipe engagement (Fixed/T&M/Retainer)
3. PM membuat Milestones (deliverables + due date)
4. PM assign team (multi-role, allocationPercentage per orang)
5. Finance membuat Budget Plan (per kategori: Salary, Tools, Cloud, Travel, Contingency)
6. Director approve budget bila > threshold
7. Notifikasi terkirim ke assignee & finance

**Scenario B — Expense Reimbursement**
1. Employee/PM submit Expense (attachment receipt di Drive)
2. Auto-route ke approver (PM → Finance → Director bila > threshold)
3. Approver approve/reject dengan komentar
4. Finance mark as Paid + record realization
5. Budget remaining ter-update otomatis
6. Notifikasi ke requester

**Scenario C — Assignment Change**
1. PM/OM ubah assignment (role, allocation, endDate)
2. System log old value & new value di AuditLog
3. Notifikasi ke employee & related PM
4. Historical assignment tetap tersimpan (soft change)

### 1.5 Inputs

- Master data: karyawan, klien, departemen, jabatan, kategori budget/expense
- Transaksi: proyek, assignment, milestone progress, issue, budget item, expense, petty cash request
- Dokumen: kontrak, receipt, invoice, foto (di Google Drive)
- Konfigurasi: role permission, approval threshold, notification rules

### 1.6 Outputs

- Executive dashboard: total revenue, active projects, budget utilization
- Project dashboard: progress %, team, milestones, issues, budget vs actual
- Finance dashboard: cash flow, pending approval, budget realization
- Reports: monthly project report, utilization report, expense report
- Notifications: dashboard bell, email (Gmail)
- Exports: PDF report, Sheets copy for pivot

### 1.7 KPIs

| KPI | Formula | Target |
|---|---|---|
| **Utilization Rate** | (assigned hours / capacity hours) × 100 | 70–85% |
| **Project On-Time Delivery** | (delivered on time / total delivered) × 100 | ≥ 80% |
| **Budget Variance** | (actual - planned) / planned × 100 | ≤ 10% |
| **Issue Resolution Time** | avg (resolvedAt - reportedAt) | ≤ 5 hari kerja |
| **Assignment Response Time** | avg (assignedAt - notifiedAt to acknowledged) | ≤ 1 hari |
| **Pending Approval Age** | avg age of pending requests | ≤ 2 hari |

### 1.8 Possible Future Expansion

- Timesheet & billable hours tracking (Phase 2)
- Client-facing portal (progress viewer)
- Invoice generation & AR aging
- Integrasi WhatsApp API untuk notifikasi
- Google Chat bot untuk approval quick action
- Looker Studio embed untuk BI
- Migration ke Cloud SQL bila threshold tercapai
- Multi-tenant (untuk holding company)
- Mobile app (PWA)

---

## Section 2. Functional Requirements

### 2.1 Must Have (MVP — Phase 1)

**Authentication**
- MH-A1 Login dengan email + password (hashed)
- MH-A2 Logout & session invalidation
- MH-A3 Forgot password via email reset link (Gmail)
- MH-A4 Change password
- MH-A5 Session timeout 8 jam idle

**RBAC**
- MH-R1 7 predefined roles (per section 1.3)
- MH-R2 Permission checking di server side untuk setiap operasi
- MH-R3 UI menyembunyikan menu/tombol sesuai role

**Employee Management**
- MH-E1 CRUD karyawan (soft delete)
- MH-E2 Master department & position (dropdown source)
- MH-E3 View employee profile dengan assignment history
- MH-E4 Filter by department, position, availability status

**Client Management**
- MH-C1 CRUD klien
- MH-C2 Contact person (nested, minimal 1)
- MH-C3 Contract information (attach file to Drive)

**Project Management**
- MH-P1 CRUD proyek dengan auto-generated Project Number (format: `PRJ-YYYY-NNNN`)
- MH-P2 Link ke Client
- MH-P3 Milestones (add/edit/mark complete)
- MH-P4 Status: Draft, Active, On Hold, Completed, Cancelled
- MH-P5 Progress % (manual atau auto dari milestone completion)
- MH-P6 Project type: Fixed Price, Time & Materials, Retainer, Internal

**Project Assignment (many-to-many)**
- MH-AS1 Assign 1 employee → banyak proyek
- MH-AS2 Assign 1 proyek → banyak employee (multiple PM/OM/Dev/QA)
- MH-AS3 Role per assignment (PM, OM, Site Supervisor, Engineer, Developer, QA, Designer, DevOps, Consultant, Support)
- MH-AS4 Allocation % (0–100, sum across active assignments per employee tidak wajib ≤ 100 tapi diberi warning)
- MH-AS5 Assignment status: Active, Completed, Suspended, Cancelled
- MH-AS6 History preserved (no hard delete)
- MH-AS7 View: semua team per project, semua project per employee, filter by role
- MH-AS8 Workload analysis: top 10 over-allocated employees

**Budget & Expense (unified finance module Phase 1)**
- MH-B1 Budget plan per project per category
- MH-B2 Budget categories master (Salary, Tools, Cloud, Travel, Marketing, Contingency, Other)
- MH-B3 Expense entry linked to project + category
- MH-B4 Approval workflow: Requester → PM → Finance (threshold-based bypass)
- MH-B5 Remaining budget calculation real-time
- MH-B6 Budget variance report

**Dashboard**
- MH-D1 Role-based dashboard (Director/PM/Finance/Employee views)
- MH-D2 KPI widgets (utilization, active projects, pending approvals, budget)
- MH-D3 Recent activities feed
- MH-D4 Chart: budget vs actual per project (top 10)

**Notifications**
- MH-N1 In-app notification (dashboard bell)
- MH-N2 Email notification untuk approval, assignment, milestone due
- MH-N3 Mark as read
- MH-N4 Notification preferences (email on/off per category)

**Audit Log**
- MH-AL1 Log CRUD sensitive: user, employee, project, assignment, budget, expense
- MH-AL2 Field-level diff (oldValue vs newValue)
- MH-AL3 Immutable (append-only sheet)
- MH-AL4 Admin-only view

### 2.2 Nice to Have (Phase 2)

- NH-1 Resource Management (capacity planning, forecast)
- NH-2 Project Issues module (issue register, escalation)
- NH-3 Petty Cash workflow terpisah
- NH-4 Budget Request formal workflow terpisah
- NH-5 Advanced Reports (PDF/Excel export)
- NH-6 Dark mode
- NH-7 Bulk import via CSV/Sheets
- NH-8 Milestone attachments
- NH-9 Google Calendar sync untuk milestone/deadline

### 2.3 Future Features (Phase 3+)

- FF-1 Timesheet & billable hours
- FF-2 Client-facing portal
- FF-3 Invoice generation
- FF-4 Looker Studio integration
- FF-5 Google Maps untuk multi-site projects
- FF-6 WhatsApp API notifications
- FF-7 Google Chat bot approvals
- FF-8 Migration ke Cloud SQL
- FF-9 Multi-tenant support
- FF-10 PWA mobile
- FF-11 SSO via Google OAuth
- FF-12 2FA (TOTP)

### 2.4 Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Performance** | Page load < 3s, API response < 2s untuk 95% request |
| **Availability** | Sesuai SLA Google Workspace (~99.9%) |
| **Scalability** | Support 50 users, 10.000 records/sheet tanpa degradasi berarti |
| **Security** | HTTPS enforced (auto by Apps Script), password bcrypt-equivalent, RBAC server-side |
| **Usability** | Mobile-responsive, keyboard-friendly, < 5 clicks untuk operasi umum |
| **Auditability** | Semua change sensitive terekam dengan user, timestamp, old/new value |
| **Maintainability** | Modular, code coverage manual test 80%+, dokumentasi per module |
| **Portability** | Repository pattern → migration ready ke Cloud SQL |
