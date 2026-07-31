# Panduan Role & RBAC — ERP LA-ITPS

> Dokumen ini merangkum semua role, user demo, hierarki, dan matriks
> akses (RBAC) dalam sistem ERP dalam Bahasa Indonesia. Untuk audit
> teknis auto-generated, lihat [`RBAC-audit.md`](RBAC-audit.md).
> Untuk manual pengguna lengkap per role, lihat [`09-user-manual.md`](09-user-manual.md).

**Cakupan:** display label baru (Phase 3g/3h — Head of Operations,
Manager On-site, Lead Operation Manager) sudah diterapkan.

---

## 1. Daftar Role

Sistem memiliki **8 role**. Perhatikan bahwa **role code** (kolom
pertama) adalah identitas internal yang dipakai di seluruh backend
dan **tidak boleh berubah** — sedangkan **display name** boleh
di-rename kapan saja lewat `syncRoleDisplayLabels()`.

| Role Code | Display Name (UI) | Level | Fungsi Utama |
|:---|:---|:---:|:---|
| `ADMIN` | Administrator | Root | Full akses sistem, user management, settings |
| `DIRECTOR` | **Head of Operations** | Executive | Approval tertinggi, oversight lintas project |
| `FINANCE` | Finance | Cross-cut | Budget, expense, payment operations |
| `OM` | **Lead Operation Manager** | Executive-Ops | Cross-project oversight, monitor semua PM |
| `PM` | **Manager On-site** | Project Lead | Manage own projects + team assignment |
| `SUPERVISOR` | Site Supervisor | Field Lead | Field / on-site supervision |
| `EMPLOYEE` | Employee | Line Staff | View own assignments, submit timesheet & issue |
| `CLIENT` | Client | External | Portal read-only (project mereka sendiri) |

**Catatan naming:**
- Kolom "Role Code" (`DIRECTOR`, `PM`, `OM`, dst) tetap dipakai di
  code untuk backward compatibility. Semua permission matrix dan
  RBAC engine mengacu ke kode ini.
- Kolom "Display Name" adalah yang dilihat user di UI (dropdown role,
  badge topbar, workflow narrative, dsb).

---

## 2. Daftar User Demo (Seed)

Dijalankan lewat `seedDemoUsers()` di Apps Script editor. Semua
password awal adalah `TempPass!01` dan user dipaksa ganti password
pada login pertama.

| Email | Nama | Role | Employee Position |
|:---|:---|:---|:---|
| `bonti.haryanto@gmail.com` | Bonti Haryanto | Administrator | — |
| `andi.wijaya@acme.example` | Andi Wijaya | Head of Operations | Director |
| `eka.pratiwi@acme.example` | Eka Pratiwi | Finance | Finance Manager |
| `budi.santoso@acme.example` | Budi Santoso | Manager On-site | Lead Project Manager |
| `citra.dewi@acme.example` | Citra Dewi | Manager On-site | Project Manager |
| `deni.kurniawan@acme.example` | Deni Kurniawan | Lead Operation Manager | Operation Manager |
| `fajar.nugroho@acme.example` | Fajar Nugroho | Site Supervisor | Site Supervisor |
| `gita.rahayu@acme.example` | Gita Rahayu | Employee | Senior Engineer |
| `hendra.lesmana@acme.example` | Hendra Lesmana | Employee | Engineer |

> **Catatan:** Position (job title) dan Role adalah dua hal berbeda.
> Position adalah gelar organisasi (Director, Manager, dst) — statis
> dan bebas ganti. Role adalah RBAC scope (yang menentukan akses).

---

## 3. Hierarki Operasional (Chain of Command)

```
                       Head of Operations (Director)
                                  │
                    ┌─────────────┼──────────────┐
                    │             │              │
                Finance   Lead Operation Manager (OM)
                                  │
                    ┌─────────────┴──────────────┐
                    │                             │
              Manager On-site (PM)      Manager On-site (PM)
              [Project A]                [Project B]
                    │                             │
              Site Supervisor              Site Supervisor
                    │                             │
              Employees                    Employees
```

### 3.1 Alur Escalation Issue (Phase 3h)

Ketika Employee raise issue, ladder auto-escalate kalau assignee
tidak respons dalam SLA (business hours Sen-Jum 08:00-17:00 WIB):

```
Employee raises → Supervisor → Manager On-site → Lead Operation Manager → Head of Operations
```

**SLA per priority:**
| Priority | Deadline |
|:---|:---|
| Critical | 1 jam kerja |
| High | 4 jam kerja |
| Medium | 8 jam kerja (1 hari kerja) |
| Low | 24 jam kerja (3 hari kerja) |

### 3.2 Alur Approval (Budget / Expense / Cash Advance)

Chain approval dipilih berdasarkan **amount**:

| Amount | Alur |
|:---|:---|
| `< IDR 5.000.000` | Manager On-site auto-approve |
| `IDR 5M – 50M` | Manager On-site → Finance |
| `≥ IDR 50M` | Manager On-site → Finance → Head of Operations |

### 3.3 Auto-substitute PM → OM (Co-PM Rule, Phase 3i)

**Kondisi trigger:** project punya **≥ 2 active `ProjectManager`
assignments** (co-PM) saat submission.

**Perilaku:** step PM di chain otomatis dipindah ke step
**Lead Operation Manager** — bukan salah satu PM di project.

**Alasan design:**
- Menghilangkan ambiguitas "siapa yang approve" antar co-PM.
- Menghindari race condition dua PM klik Approve nyaris bersamaan.
- Meng-eskalasi keputusan satu tingkat lebih tinggi (senior lead).

**Alur resolve OM:**
1. Cari active `OperationManager` assignment di project tsb → jika ada, kirim ke mereka.
2. Fallback ke user dengan `roleCode='OM'` di sistem (semua Lead OM aktif).
3. Head of Operations tetap bisa bypass step ini (permission `approve.om:all`).

**Efek samping PM Handover:** Selama window handover (moment sesaat
Budi + Charlie dua-duanya jadi active PM), semua submission baru
otomatis routed ke OM — safe by design.

**Status baru:** `PendingOM` — muncul di dropdown filter Expense,
Cash Advance, dan Budget Request.

### 3.4 PM Handover (Phase 3i)

**Kebutuhan:** Transfer kepemilikan project dari satu PM ke PM lain
tanpa memerlukan 3 langkah manual terpisah (edit project, complete
assignment lama, buat assignment baru).

**Akses:** Admin + Lead Operation Manager.

**Aksi tunggal (`project.handover`) melakukan dalam 1 lock:**
1. **Complete** semua active `ProjectManager` assignment milik PM
   keluar (`endDate` = effectiveDate − 1).
2. **Insert** active `ProjectManager` assignment baru untuk PM masuk
   (`startDate` = effectiveDate, alokasi disalin).
3. **Update** `Project.managerId` ke PM masuk.
4. **Audit** `HANDOVER` — 1 row saja yang merangkum kedua sisi.
5. **Notif** ke: PM keluar, PM masuk, OM(s) project, Head of Ops.

**UI:** tombol "Handover PM" (warna kuning, ikon `swap_horiz`) di
halaman detail project — visible hanya untuk Admin + OM.

**Open approvals otomatis ikut pindah** karena chain builder me-
resolve PM step secara dinamis dari active assignments.

---

## 4. Matriks RBAC — Sidebar × Role

Legend:
- ✅ `all` = akses semua baris di seluruh sistem
- ✅ `team` = hanya baris pada project yang user assigned/manage
- ✅ `own` = hanya baris milik user itu sendiri
- `role` = allowlist berdasarkan role, bukan scope
- `—` = tidak muncul di sidebar

| Module | ADMIN | Head of Ops | FINANCE | Lead OM | Manager On-site | SUPERVISOR | EMPLOYEE | CLIENT |
|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **Dashboard** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Employees** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ team | — | — |
| **Clients** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ all | — | — | — |
| **Projects** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ team | — | — |
| **Assignments** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ team | ✅ own | — |
| **Budgets** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ own | — | — | — |
| **Expenses** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ own | — | — |
| **Cash Advances** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ own | — | — |
| **Petty Cash** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ own | — | — |
| **Issues** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ team | ✅ own | — |
| **Timesheets** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ team | ✅ team | ✅ own | — |
| **Budget Requests** | ✅ all | ✅ all | ✅ all | ✅ all | ✅ own | — | — | — |
| **Approvals inbox** | ✅ role | ✅ role | ✅ role | ✅ role | ✅ role | — | — | — |
| **Reports** | ✅ role | ✅ role | ✅ role | ✅ role | ✅ role | — | — | — |
| **Bulk Import** | ✅ role | — | ✅ role | ✅ role | ✅ role | — | — | — |
| **Calendar Sync** | ✅ all | — | — | ✅ all | ✅ own | — | — | — |
| **Settings (Users)** | ✅ role | — | — | — | — | — | — | — |
| **Portal (client)** | — | — | — | — | — | — | — | ✅ own tenant |
| **Sidebar count** | 17 | 14 | 12 | 13 | 13 | 7 | 5 | 1 |

---

## 5. Ringkasan Per Role

### 🔐 Administrator (17 module)

**Ruang lingkup:** Full akses seluruh sistem.

**Yang unik:**
- Settings → Users (create/edit user, ganti role, unlock, deactivate)
- Bulk Import (mass data upload)
- Calendar Sync semua project

**Login demo:** `bonti.haryanto@gmail.com`

### 🎯 Head of Operations (14 module, scope `all`)

**Ruang lingkup:** Executive read + high-value approvals.

**Approval chain:** Final approver untuk transaksi `≥ IDR 50M`.

**Yang unik:**
- Terminal step di issue escalation ladder
- Approve Budget besar
- Executive reports (P&L, project health)

**Tidak boleh:** Bulk Import, Settings, Calendar Sync

**Login demo:** `andi.wijaya@acme.example`

### 💰 Finance (12 module, scope `all` untuk data finansial)

**Ruang lingkup:** Middle approver + operations keuangan.

**Approval chain:** Step ke-2 di chain approval `IDR 5M – 50M` dan
step ke-2 di chain `≥ IDR 50M` (sebelum Head of Operations).

**Yang unik:**
- Petty Cash reconciliation
- Boleh Bulk Import
- Boleh setup Master Amount (MA) untuk budget lines

**Tidak boleh:** Calendar Sync, Settings

**Login demo:** `eka.pratiwi@acme.example`

### 🏢 Lead Operation Manager (13 module, scope `all`)

**Ruang lingkup:** Cross-project oversight, monitoring semua PM.

**Yang unik:**
- Lihat semua project (bukan hanya yang di-assign)
- Terlibat di issue escalation ladder (step ke-3)
- Calendar Sync semua project
- Multi-project assignment allowed (bisa di-assign ke banyak project sekaligus)

**Tidak boleh:** Settings

**Login demo:** `deni.kurniawan@acme.example`

### 📋 Manager On-site (13 module, scope `team` / `own`)

**Ruang lingkup:** Kepala project. Lihat data team-nya + own project.

**Yang unik:**
- Approver step ke-1 di semua chain approval
- Terlibat di issue escalation ladder (step ke-2)
- Multi-project assignment allowed
- Calendar Sync own project

**Tidak boleh:** Settings, lihat project lain di luar team

**Login demo:** `budi.santoso@acme.example` (multi-project),
`citra.dewi@acme.example` (single project)

### 🛠️ Site Supervisor (7 module, scope `team` / `own`)

**Ruang lingkup:** Field lead. Bisa lihat Project + Team-nya saja.

**Yang unik:**
- Terlibat di issue escalation ladder (step ke-1, langsung dari Employee)
- Boleh raise Expense/Cash Advance/Petty Cash sendiri (scope `own`)

**Tidak boleh:** Budget, Reports, Approvals inbox, Calendar Sync,
lihat project lain

**Login demo:** `fajar.nugroho@acme.example`

### 👤 Employee (5 module, scope `own` saja)

**Ruang lingkup:** Line staff. Hanya lihat data milik sendiri.

**Yang unik:**
- Dashboard (own project summary)
- Assignments (project yang di-assign)
- Issues (raise ke Supervisor — dropdown auto-scope ke Supervisor+PM own project)
- Timesheets (submit own hours)

**Tidak boleh:**
- Expenses / Cash Advance / Petty Cash — semua go through Supervisor
- Employees, Clients, Bulk Import, Reports
- Lihat data user lain

**Login demo:** `gita.rahayu@acme.example`, `hendra.lesmana@acme.example`

### 🌐 Client (1 module, own tenant)

**Ruang lingkup:** Portal terpisah untuk klien eksternal.

**Yang unik:**
- Access via `/portal` URL, bukan `/erp`
- Read-only dashboard project sendiri
- Tidak menyentuh RPC surface staff

---

## 6. Enforcement Backend (Defense-in-Depth)

Selain sidebar hiding di UI, **setiap endpoint backend** juga
memberlakukan row-level scoping via `ScopeService` — sehingga user
tidak bisa bypass dengan curl atau DevTools payload edit.

| Kategori | Enforcement | Contoh |
|:---|:---|:---|
| **Auto row-scoped** | 12 resource pakai `ScopeService.scopeRows()` di list() + `ScopeService.requireRowVisible()` di get() | project, expense, cashAdvance, assignment, employee, milestone, budget, budgetRequest, issue, pettyCash, timesheet, report |
| **Admin-only gate** | 6 resource cek `scope='all'` di PermissionService | department, position, client, budgetCategory, user, settings |
| **Auto per-user** | 5 resource filter langsung by `ctx.userId` | calendar, notification, savedFilter, import, portal |

**Referensi kode:**
- Row-level rules: [`src/04-services/ScopeService.gs`](../src/04-services/ScopeService.gs)
- Permission matrix: [`src/00-config/Permissions.gs`](../src/00-config/Permissions.gs)
- Audit tool: [`tools/verify_sidebar_rbac.py`](../tools/verify_sidebar_rbac.py)

---

## 7. How-to: Bikin User Baru

Sebelumnya harus edit sheet manual. Sejak Phase 3h ada UI khusus:

1. Login sebagai **Administrator** (`bonti.haryanto@gmail.com`)
2. Sidebar → **Settings** → tab **Users**
3. Klik tombol **New user** di kanan atas
4. Isi:
   - **Email** — akan jadi login user (harus unik)
   - **Role** — pilih dari dropdown (Head of Operations, Manager On-site, dsb)
   - **Link to employee record** — opsional, tapi wajib kalau user
     mau di-assign ke project, submit timesheet, atau butuh
     employee-scoped data
5. Klik **Create user**
6. Sistem generate temp password → **copy dan share via secure channel** (Telegram/Signal/dsb)
7. User login pertama kali → dipaksa ganti password

**Aksi lain di Users tab:**
- Ganti role (`Change role`)
- Unlock akun terkunci (`Unlock`)
- Kirim link reset password (`Send reset link`)
- Deactivate / reactivate user

---

## 8. How-to: Ganti Display Name Role

Kalau kelak mau ubah label lagi (misal "Manager On-site" → "Project Lead"):

1. Edit `src/07-triggers/OnInstall.gs`:
   - Update `seedRoles()` — field `name` untuk role yang bersangkutan
   - Update `syncRoleDisplayLabels()` — entry `rolesDef` untuk role
     yang bersangkutan
2. Update semua label maps di UI (grep `'Manager On-site'`):
   - `src/04-services/NotificationService.gs` — `_roleLabel`
   - `src/ui/modules/*/*.js.html` — `STEP_LABEL`, `CHAIN_STEP_LABEL`,
     `ROLE_LABELS`, `roleLabel()`, `stepLabel()`
   - `src/ui/modules/issue/Issue.js.html` — `LADDER_DISPLAY`
3. Update HTML narrative (kalau ada) di `src/ui/modules/*/*.html`
4. `clasp push` untuk sync ke Apps Script
5. Di Apps Script editor: jalankan **`syncRoleDisplayLabels`** sekali
6. Hard-refresh browser (Cmd+Shift+R)

**Kalau mau ganti ROLE CODE (bukan sekadar label):** proses lebih
kompleks — perlu edit `Enums.gs`, `Permissions.gs`, 19+ file backend,
6+ file UI, plus data migration untuk approval status
(`PendingDirector` → `PendingHoO`, dsb). Diskusikan dengan tim
dev dulu.

---

## 9. Referensi

- Manual pengguna lengkap: [`docs/09-user-manual.md`](09-user-manual.md)
- Audit RBAC auto-generated: [`docs/RBAC-audit.md`](RBAC-audit.md)
- Diagram RBAC interaktif (Canvas): [`rbac-audit.canvas.tsx`](../rbac-audit.canvas.tsx)
- Handbook PPTX end-user: `output/erp-handbook-*.pptx`
- Handbook PPTX admin IT: `output/erp-admin-handbook-*.pptx`
- Roadmap implementasi: [`docs/06-implementation-roadmap.md`](06-implementation-roadmap.md)

---

_Dokumen ini di-maintain manual. Kalau ada perubahan di
`Permissions.gs` atau `seedRoles()`, update juga file ini agar
tetap sinkron. Untuk audit teknis 100% akurat, andalkan output
`tools/verify_sidebar_rbac.py`._
