"""Generate Word file: 1. Technical Documentation (Bahasa Indonesia)."""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3, h4,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Dokumentasi Teknis",
    subtitle="Arsitektur, Model Data, dan Panduan Pengembangan LA ITPS ERP",
    doc_type="Technical Documentation",
)

# ========================================================================
# BAB 1 — PENDAHULUAN
# ========================================================================
chapter_break(doc, "BAB 1", "Pendahuluan")

h1(doc, "1.1  Ruang Lingkup Dokumen")
p(doc,
  "Dokumen ini merupakan referensi teknis utama untuk pengembang, "
  "arsitek perangkat lunak, dan administrator IT yang bertanggung jawab "
  "atas pemeliharaan, pengembangan lanjutan, dan integrasi sistem "
  "LA ITPS ERP. Dokumen ini menjelaskan arsitektur end-to-end, model "
  "data, kontrak antar-layer, mekanisme keamanan, dan pola-pola "
  "ekstensi yang wajib diikuti agar konsistensi dan integritas sistem "
  "tetap terjaga sepanjang siklus hidup produk.")

h1(doc, "1.2  Audiens")
bullets(doc, [
    "Pengembang perangkat lunak (backend Google Apps Script + frontend HTML/JS)",
    "Administrator IT dan DevOps yang menangani deployment serta operasional harian",
    "Arsitek solusi yang merancang integrasi dengan sistem eksternal",
    "Auditor internal untuk verifikasi kepatuhan keamanan dan tata kelola data",
])

h1(doc, "1.3  Konvensi Penulisan")
bullets(doc, [
    "Nama file/kode ditulis dengan huruf monospace (misal src/04-services/CashAdvanceService.gs)",
    "Nama sheet/tabel ditulis kapital pertama dan tanpa spasi (misal CashAdvances, Employees)",
    "Blok konfigurasi/perintah ditampilkan dalam blok kode berwarna latar abu-abu",
    "Istilah bisnis inti dipertahankan dalam bahasa Inggris apabila sudah familiar di internal (Cash Advance, Budget, Expense, MA)",
])


# ========================================================================
# BAB 2 — ARSITEKTUR SISTEM
# ========================================================================
chapter_break(doc, "BAB 2", "Arsitektur Sistem")

h1(doc, "2.1  Model Arsitektur Umum")
p(doc,
  "LA ITPS ERP dibangun di atas platform Google Apps Script dengan "
  "Google Sheets sebagai penyimpanan data utama. Arsitektur mengikuti "
  "pola tiga lapis (three-tier) yang dimodifikasi agar cocok dengan "
  "batasan platform serverless Apps Script:")

bullets(doc, [
    "Lapisan Presentasi — Web App HTMLService berbasis HTML, CSS, JavaScript, dan Bootstrap 5",
    "Lapisan Aplikasi — Kumpulan Service (business logic) yang dipanggil melalui RPC controller",
    "Lapisan Data — Repository pattern di atas SpreadsheetApp dengan CacheHelper untuk hot-path",
])

h1(doc, "2.2  Diagram Alur Permintaan")
code(doc, (
    "Browser Client (HTML/JS/Bootstrap)\n"
    "        │  google.script.run.api(action, payload, token)\n"
    "        ▼\n"
    "Entry Point  (Code.gs)  → RpcRouter\n"
    "        │  routing berdasarkan `action` (namespace.method)\n"
    "        ▼\n"
    "Controller (src/06-controllers/*.gs)\n"
    "        │  validasi payload + panggil Service\n"
    "        ▼\n"
    "Service (src/04-services/*.gs)\n"
    "        │  business rules + AuditService + NotificationService\n"
    "        ▼\n"
    "Repository (src/03-repositories/*.gs)\n"
    "        │  read/write Sheets + CacheHelper\n"
    "        ▼\n"
    "Google Sheets (source of truth) + Google Drive (attachments)\n"
))

h1(doc, "2.3  Struktur Folder Kode")
table(doc,
      ["Folder", "Isi", "Contoh"],
      [
          ["src/00-config", "Konfigurasi statis, enum, dan matriks RBAC", "Config.gs, Enums.gs, Permissions.gs, Constants.gs"],
          ["src/01-core", "Objek dasar (error class, response envelope)", "Errors.gs, Response.gs"],
          ["src/02-utilities", "Fungsi utilitas lintas modul (tanpa state)", "DateUtil.gs, StringUtil.gs, FormatUtil.gs, HttpClient.gs, DriveHelper.gs, Hasher.gs"],
          ["src/03-repositories", "Data-access per entitas dengan BaseRepository", "ProjectRepository.gs, EmployeeRepository.gs, CashAdvanceRepository.gs"],
          ["src/04-services", "Business logic (aturan bisnis, orkestrasi)", "ProjectService.gs, CashAdvanceService.gs, ApprovalService.gs, ScopeService.gs, NotificationService.gs"],
          ["src/05-validators", "Skema validasi per input service", "CashAdvanceValidator.gs, BudgetRequestValidator.gs"],
          ["src/06-controllers", "RPC controller (entry-point per resource)", "CashAdvanceController.gs, BudgetController.gs, AuthController.gs"],
          ["src/07-triggers", "Trigger installer + worker terjadwal", "OnInstall.gs, ReminderService.gs, EscalationSweep.gs, SeedDemoData.gs"],
          ["src/ui", "Frontend HTML template + JS module", "layouts/AppShell.html, modules/**/*.html, assets/app.js.html"],
      ],
      col_widths=None)

h1(doc, "2.4  Stack Teknologi")
table(doc,
      ["Komponen", "Teknologi", "Catatan"],
      [
          ["Runtime backend", "Google Apps Script V8", "ECMAScript 2019, script bounded ke Spreadsheet ERP"],
          ["Penyimpanan primer", "Google Sheets", "17+ sheet, koneksi via SpreadsheetApp"],
          ["Penyimpanan lampiran", "Google Drive", "Folder terstruktur per project & CA"],
          ["Cache", "PropertiesService + CacheService", "TTL pendek untuk lookup hot-path"],
          ["Session store", "Sheet Sessions + CacheService", "Token dengan expiry + auto-refresh"],
          ["Frontend framework", "Bootstrap 5 + vanilla JavaScript", "Tanpa build step; template HTMLService"],
          ["Autentikasi", "Email/password + reset token", "Hash SHA-256 + salt, tersimpan di sheet Users"],
          ["Notifikasi multi-channel", "Email (MailApp) + Telegram Bot API + Google Chat Webhook", "Antrian di sheet Notifications, worker terjadwal"],
      ])


# ========================================================================
# BAB 3 — MODEL DATA
# ========================================================================
chapter_break(doc, "BAB 3", "Model Data")

h1(doc, "3.1  Ringkasan Entitas Inti")
table(doc,
      ["Sheet", "Deskripsi Ringkas", "Kunci Utama"],
      [
          ["Users", "Akun login staf internal + link ke Employees", "id (USR-…)"],
          ["Employees", "Master pegawai + department + posisi", "id (EMP-…)"],
          ["Departments", "Unit kerja (bisnis unit)", "id (DPT-…)"],
          ["Positions", "Jabatan/level", "id (POS-…)"],
          ["Roles", "Master peran + displayName", "id (ROL-…)"],
          ["Permissions", "Matrix resource × action × scope per role", "komposit"],
          ["Clients", "Master pelanggan / mitra", "id (CLI-…)"],
          ["Projects", "Master project + manager + status", "id (PRJ-…), projectNumber"],
          ["Assignments", "Penugasan Employee ke Project + role", "id (ASN-…)"],
          ["Milestones", "Target penyelesaian per project", "id (MIL-…)"],
          ["Budgets", "Rencana anggaran per fiscal year × project", "id (BUD-…)"],
          ["BudgetDetails", "Rincian MA (mata anggaran) per Budget", "id (BDD-…)"],
          ["BudgetRequests", "Permintaan tambahan / transfer anggaran", "id (BRQ-…)"],
          ["Expenses", "Pengeluaran biaya + attachment", "id (EXP-…), expenseNumber"],
          ["CashAdvances", "Panjar kas (General + FieldOps)", "id (CAS-…), advanceNumber"],
          ["CashAdvanceLineItems", "RAB untuk Field Ops CA", "id (CAL-…)"],
          ["PettyCashFunds", "Master kas kecil per lokasi/custodian", "id (PCF-…)"],
          ["PettyCashEntries", "Transaksi kas kecil", "id (PCE-…)"],
          ["Issues", "Insiden / gangguan project + escalation", "id (ISS-…), issueNumber"],
          ["Timesheets", "Catatan jam kerja mingguan", "id (TSH-…)"],
          ["Notifications", "Antrian notifikasi multi-channel", "id (NTF-…)"],
          ["UserNotificationChannels", "Binding user × channel (Telegram/Chat)", "id (UNC-…)"],
          ["AuditLogs", "Jejak audit event mutasi", "id (AUD-…)"],
      ])

h1(doc, "3.2  Relasi Antar Entitas")
p(doc,
  "Diagram di bawah menampilkan relasi paling kritikal. Foreign key "
  "disimpan sebagai kolom biasa (bukan constraint database) sehingga "
  "referensi integritas dijaga oleh Repository dan Service, bukan oleh "
  "sheet.")

code(doc, (
    "Users (userId, employeeId, roleId) ── FK ──▶ Employees.id\n"
    "                                     ── FK ──▶ Roles.id\n\n"
    "Employees (employeeId, departmentId, positionId)\n"
    "                                     ── FK ──▶ Departments.id\n"
    "                                     ── FK ──▶ Positions.id\n\n"
    "Projects (id, clientId, managerId)   ── FK ──▶ Clients.id\n"
    "                                     ── FK ──▶ Employees.id (PM)\n\n"
    "Assignments (id, projectId, employeeId, role)\n"
    "Milestones (id, projectId)\n"
    "Budgets (id, projectId, fiscalYear)\n"
    "BudgetDetails (id, budgetId, categoryId, maCode)\n"
    "Expenses (id, projectId, budgetDetailId, requesterId)\n"
    "CashAdvances (id, projectId, budgetDetailId, requesterId, type)\n"
    "CashAdvanceLineItems (id, cashAdvanceId, category, amount)\n"
    "Issues (id, projectId, reportedBy, assignedTo, escalatedTo)\n"
    "Timesheets (id, employeeId, weekLabel)\n"
    "Notifications (id, userId, channel, type, status)\n"
))

h1(doc, "3.3  Kolom Standar & Konvensi Penamaan")
bullets(doc, [
    "Setiap sheet memiliki kolom id (dengan prefix per entitas: PRJ-, EMP-, CAS-, dll.)",
    "createdAt dan updatedAt dalam format ISO 8601 (UTC)",
    "createdBy dan updatedBy menyimpan userId pelaku",
    "Kolom status menggunakan Enum (huruf pertama kapital, misal Approved, PendingPM)",
    "Kolom currency selalu ISO 4217 (default IDR bila kosong)",
    "Kolom amount disimpan sebagai angka bulat tanpa pemisah",
    "Kolom bertipe JSON (approvalChain, escalationChain, settlementRemindersSent) disimpan sebagai string ter-serialisasi",
])

callout(doc, "warning", "Integritas Referensi Manual",
  "Karena Sheets tidak menegakkan foreign key, setiap mutasi yang "
  "mereferensikan record lain WAJIB menggunakan Repository (bukan langsung "
  "SpreadsheetApp.getRange().setValue()) supaya cache tetap konsisten dan "
  "audit log tercatat.")


# ========================================================================
# BAB 4 — LAPISAN APLIKASI (SERVICES)
# ========================================================================
chapter_break(doc, "BAB 4", "Lapisan Aplikasi — Services")

h1(doc, "4.1  Pola Umum Service")
p(doc,
  "Setiap Service diorganisasi sebagai Immediately Invoked Function "
  "Expression (IIFE) yang mengembalikan objek dengan fungsi publik. "
  "Pola ini menyediakan enkapsulasi private helper tanpa memerlukan "
  "kelas ES6.")

code(doc, (
    "const XxxService = (function () {\n"
    "  // 1. Alias untuk validator + repository lokal.\n"
    "  const R = ValidatorUtil.R;\n\n"
    "  // 2. Private helpers (nama diawali underscore).\n"
    "  function _expand(rec) { /* ... */ }\n\n"
    "  // 3. Public API — dipanggil oleh Controller.\n"
    "  function list(payload, ctx) { /* ... */ }\n"
    "  function get(payload, ctx) { /* ... */ }\n"
    "  function upsert(payload, ctx) { /* ... */ }\n\n"
    "  return { list, get, upsert };\n"
    "})();\n"
))

h1(doc, "4.2  Kontrak Fungsi Service")
p(doc,
  "Semua fungsi publik di Service mengikuti kontrak yang konsisten:")

bullets(doc, [
    "Parameter pertama adalah payload dari client (objek biasa)",
    "Parameter kedua adalah ctx (context) yang berisi userId, roleCode, dan sessionToken",
    "Return value dibungkus dengan Response.ok(data) atau Response.err(...)",
    "Setiap error yang bermakna bisnis harus melempar ValidationError, PermissionError, StateTransitionError, atau NotFoundError",
    "Setiap mutasi harus memanggil AuditService.log() setelah sukses",
    "Perubahan yang perlu di-broadcast harus memanggil NotificationService.emit*",
])

h1(doc, "4.3  Peta Service Utama")
table(doc,
      ["Service", "Tanggung Jawab", "Ketergantungan"],
      [
          ["AuthService", "Login, logout, reset password, session", "UserRepository, RoleRepository, EmailService"],
          ["PermissionService", "Cek RBAC (require, can) berbasis matriks", "PermissionRepository, RoleRepository"],
          ["ScopeService", "Filter data per-row (own/team/all)", "AssignmentRepository, ProjectRepository, EmployeeRepository"],
          ["ProjectService", "CRUD project, handover, progress recompute", "ProjectRepository, AssignmentService, NotificationService"],
          ["AssignmentService", "Penugasan employee ke project", "AssignmentRepository, ProjectRepository"],
          ["EmployeeService", "CRUD employee + link user", "EmployeeRepository, UserRepository"],
          ["BudgetService", "Manajemen anggaran + approval chain", "BudgetRepository, BudgetDetailRepository, ApprovalService"],
          ["BudgetRequestService", "Permintaan tambahan/transfer anggaran", "BudgetRequestRepository, ApprovalService, BudgetService"],
          ["ExpenseService", "Pengajuan expense + approval + payment", "ExpenseRepository, BudgetService, ApprovalService"],
          ["CashAdvanceService", "Panjar kas General + Field Ops + settlement", "CashAdvanceRepository, CashAdvanceLineItemRepository, ApprovalService, DriveHelper"],
          ["PettyCashService", "Kas kecil, replenishment, rekonsiliasi", "PettyCashFundRepository, PettyCashEntryRepository"],
          ["IssueService", "Insiden, assignment, resolve, close, escalate", "IssueRepository, NotificationService, EscalationService"],
          ["TimesheetService", "Timesheet mingguan, submit, approve, lock", "TimesheetRepository, ScopeService"],
          ["ApprovalService", "Membangun & memvalidasi rantai approval", "PermissionService, ProjectRepository, DepartmentRepository"],
          ["NotificationService", "Emit event → antrian multi-channel", "NotificationRepository, UserRepository, ApprovalService"],
          ["EmailService", "Delivery email + render template HTML", "MailApp"],
          ["TelegramService", "Delivery Telegram + inbound polling", "PropertiesService, HttpClient"],
          ["GoogleChatService", "Delivery Google Chat via webhook", "HttpClient"],
          ["AuditService", "Pencatatan jejak audit", "AuditLogRepository"],
          ["ReportService", "Laporan agregat dan ekspor", "Semua repository terkait"],
          ["DepartmentService", "Master department + auto-scope list", "DepartmentRepository, UserRepository, EmployeeRepository"],
      ])


# ========================================================================
# BAB 5 — KEAMANAN & KONTROL AKSES
# ========================================================================
chapter_break(doc, "BAB 5", "Keamanan dan Kontrol Akses")

h1(doc, "5.1  Autentikasi")
bullets(doc, [
    "Password disimpan sebagai SHA-256 + salt individual per user",
    "Reset password menggunakan token acak 32 byte hexadecimal dengan TTL 30 menit",
    "Session token disimpan di sheet Sessions dan dicache di CacheService untuk lookup cepat",
    "Session otomatis di-invalidasi bila role atau status user berubah (via _purgeSessionsIfSecurityRelevant)",
    "Rate limiting sederhana untuk login gagal (5 percobaan dalam 15 menit)",
])

h1(doc, "5.2  Model Otorisasi (RBAC)")
p(doc,
  "Otorisasi dijalankan pada dua lapis: (1) matriks peran-permisi statis "
  "di src/00-config/Permissions.gs yang di-seed ke sheet Permissions, dan "
  "(2) pengecekan per-fungsi di setiap Service via "
  "PermissionService.require(ctx, resource, action, scope).")

h1(doc, "5.3  Scope Data (Row-Level Access)")
p(doc,
  "ScopeService menyediakan row-level filter otomatis untuk endpoint "
  "list() dan get() sehingga user hanya melihat data sesuai lingkupnya. "
  "Scope diproses melalui hierarki:")

table(doc,
      ["Scope", "Arti", "Implementasi Filter"],
      [
          ["own", "Milik user (requester = self)", "Row.requesterId == ctx.userId"],
          ["team", "Milik tim (project yang di-supervisi/dikelola)", "Row.projectId ∈ project caller supervise/manage"],
          ["all", "Seluruh data", "Tanpa filter"],
      ])

h1(doc, "5.4  Audit Trail")
bullets(doc, [
    "Setiap mutasi berhasil memanggil AuditService.log({action, module, entityId, oldValue, newValue})",
    "AuditLog menyimpan userId + timestamp + IP-lite fingerprint (Apps Script tidak expose IP asli)",
    "Retention default: 365 hari; catatan lebih lama dapat diarsipkan ke Sheet terpisah",
    "AuditLog tidak boleh di-mutate; hanya read + insert",
])

callout(doc, "danger", "Jangan Melewati Service Layer",
  "Mengedit sheet langsung (misal via Google Sheets UI) TIDAK memicu audit log, "
  "invalidasi cache, atau notifikasi. Semua perubahan data operasional wajib "
  "melalui RPC / Service supaya konsistensi tetap terjaga.")


# ========================================================================
# BAB 6 — ALUR APPROVAL
# ========================================================================
chapter_break(doc, "BAB 6", "Alur Approval")

h1(doc, "6.1  Konsep Chain")
p(doc,
  "ApprovalService membangun rantai (chain) approval dinamis berdasarkan "
  "tipe dokumen, nilai transaksi, dan konteks project. Chain di-serialize "
  "menjadi JSON dan disimpan di kolom approvalChain pada masing-masing "
  "record.")

code(doc, (
    "{\n"
    '  "type": "cashAdvance",\n'
    '  "currentIndex": 1,\n'
    '  "terminal": false,\n'
    '  "steps": [\n'
    '    { "role": "SUPERVISOR", "status": "approved", "actorId": "USR-…", "actedAt": "..." },\n'
    '    { "role": "PM", "status": "pending" },\n'
    '    { "role": "OM", "status": "pending" },\n'
    '    { "role": "FINANCE", "status": "pending" }\n'
    '  ]\n'
    "}\n"
))

h1(doc, "6.2  Threshold Berbasis Nilai")
table(doc,
      ["Modul", "Batas", "Efek"],
      [
          ["Expense", "Config.EXPENSE_PM_THRESHOLD (IDR 5jt)", "≤ threshold: PM saja; > threshold: naik ke Finance/Director"],
          ["Cash Advance (General)", "Config.CASH_ADVANCE_PM/OM/DIRECTOR_THRESHOLD", "Rantai bertambah sesuai nominal"],
          ["Cash Advance (Field Ops)", "Config.FIELD_OPS_PM/OM/DIRECTOR_THRESHOLD", "Supervisor → PM → OM → Finance → HoO"],
          ["Budget Request", "Konfigurable per tipe (Addition/Transfer)", "PM → OM → Finance → HoO"],
      ])

h1(doc, "6.3  Kasus Khusus")
bullets(doc, [
    "PM Handover: transfer atomik project.handover memindahkan seluruh approval yang pending",
    "Co-PM (>= 2 PM aktif): step PM otomatis disubstitusi ke OM untuk hindari race condition",
    "Self-approval PM (Expense/CA yang requester-nya PM sendiri): step PM di-skip",
    "Field Ops Settlement: rantai settlement (Supervisor → OM → Finance) berbeda dengan rantai request",
])


# ========================================================================
# BAB 7 — NOTIFIKASI MULTI-CHANNEL
# ========================================================================
chapter_break(doc, "BAB 7", "Notifikasi Multi-Channel")

h1(doc, "7.1  Arsitektur Notifikasi")
p(doc,
  "Sistem notifikasi mengikuti pola producer-consumer dengan sheet "
  "Notifications sebagai antrian tahan-lama. Producer memanggil "
  "NotificationService.emit* (sinkron), sedangkan Consumer (worker "
  "terjadwal) mendeliver ke channel target sesuai preferensi user.")

code(doc, (
    "Producer  → NotificationService.emit*() → sheet Notifications (status='pending')\n"
    "Worker    → processEmailQueue / processTelegramQueue / processGoogleChatQueue\n"
    "Delivery  → sheet Notifications diperbarui (status='sent'|'failed', deliveredAt=...)\n"
))

h1(doc, "7.2  Channel yang Didukung")
table(doc,
      ["Channel", "Provider", "Trigger Delivery"],
      [
          ["In-app Bell", "Sheet Notifications", "Frontend polling /notification.list"],
          ["Email", "MailApp (No-Reply)", "processEmailQueue setiap 1 menit"],
          ["Telegram", "Telegram Bot API (long-polling untuk inbound)", "processTelegramQueue setiap 1 menit"],
          ["Google Chat", "Incoming Webhook per user", "processGoogleChatQueue setiap 1 menit"],
      ])

h1(doc, "7.3  Bahasa dan Nada")
p(doc,
  "Sejak Phase 3k, seluruh notifikasi (email + Bell) menggunakan Bahasa "
  "Indonesia dengan register formal-profesional ('Anda'). Istilah teknis "
  "yang sudah familiar di kantor (Cash Advance, Budget, MA, PO, Approval) "
  "dipertahankan sesuai gaya hybrid.")


# ========================================================================
# BAB 8 — CACHE, LOCK, DAN KINERJA
# ========================================================================
chapter_break(doc, "BAB 8", "Cache, Lock, dan Kinerja")

h1(doc, "8.1  Strategi Cache")
bullets(doc, [
    "CacheHelper membungkus CacheService dengan TTL yang ditetapkan di Config.CACHE_TTL",
    "Cache key mengikuti pola <entitas>:<index>:<value> agar mudah di-invalidate",
    "Lookup by-id pada entitas volume rendah (Departments, Roles, Positions) di-cache penuh",
    "Setiap operasi update wajib memanggil CacheHelper.remove atau invalidate yang sesuai",
])

h1(doc, "8.2  LockService")
p(doc,
  "LockHelper.withLock() digunakan setiap kali ada perubahan data yang "
  "bisa dieksekusi paralel (misal insert dengan auto-number, transfer "
  "anggaran, disbursement). Timeout default 30 detik.")

h1(doc, "8.3  Pola Optimasi List")
bullets(doc, [
    "List endpoint memakai flag isLight untuk mem-bypass lookup mahal (Drive URL, chain decoration)",
    "Detail view menggunakan opsi includeAttachments, includeChain, includeDetails",
    "Denormalisasi label (misal projectName di CashAdvance) menghindari N+1 pada UI",
    "Trigger reminder memakai pre-filter recipients agar re-run pada hari yang sama menjadi no-op",
])


# ========================================================================
# BAB 9 — EKSTENSIBILITAS
# ========================================================================
chapter_break(doc, "BAB 9", "Ekstensibilitas dan Panduan Kontribusi")

h1(doc, "9.1  Menambah Modul Baru")
numbered(doc, [
    "Definisikan entitas di src/00-config/Constants.gs (SHEETS + ID_PREFIX)",
    "Tambahkan enum status/tipe di src/00-config/Enums.gs",
    "Update matriks RBAC di src/00-config/Permissions.gs",
    "Buat Repository di src/03-repositories/ dengan BaseRepository",
    "Tambahkan validator di src/05-validators/",
    "Implementasikan Service di src/04-services/ dengan pola IIFE",
    "Buat Controller di src/06-controllers/ dengan registerRoute",
    "Tambahkan trigger installer/uninstaller di src/07-triggers/OnInstall.gs bila diperlukan",
    "Buat migration idempotent yang menambah sheet + kolom baru",
    "Buat modul UI di src/ui/modules/<nama>/ dengan template + JS",
    "Daftarkan route + include ke src/ui/layouts/AppShell.html dan Sidebar.html",
    "Tulis test E2E di docs/07-e2e-test-checklist.md",
    "Update dokumentasi teknis dan user manual",
])

h1(doc, "9.2  Aturan Backward Compatibility")
bullets(doc, [
    "Migration harus idempotent (bisa dijalankan berulang tanpa efek samping)",
    "Kolom lama tidak boleh dihapus; deprecated cukup ditandai di docs/02-database-and-relationships.md",
    "Nilai enum lama tetap diterima; hanya nilai baru yang ditambah",
    "Perubahan display label tanpa perubahan roleCode aman dilakukan via syncRoleDisplayLabels",
])

h1(doc, "9.3  Testing")
bullets(doc, [
    "Test unit dijalankan dengan clasp run atau via Apps Script debugger",
    "Test E2E terdokumentasi di docs/07-e2e-test-checklist.md — jalankan setiap merge",
    "UAT template tersedia di docs/10-uat-template.md",
    "Regression Cash Advance + Budget wajib dijalankan sebelum rilis besar",
])


path = save(doc, "1-Technical-Documentation.docx")
print(f"[OK] Wrote: {path}")
