"""Generate Word file: 2. Administration Manual Guide (Bahasa Indonesia)."""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Panduan Administrasi",
    subtitle="Pedoman Operasional untuk Administrator IT LA ITPS ERP",
    doc_type="Administration Manual Guide",
)

# ------------------------------------------------------------------
# BAB 1 — Persiapan
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Persiapan Lingkungan Kerja")

h1(doc, "1.1  Peran dan Tanggung Jawab Administrator IT")
bullets(doc, [
    "Menjamin ketersediaan aplikasi (uptime, response time) sesuai SLA internal",
    "Melakukan deployment dan roll-back saat rilis fitur baru",
    "Mengelola user, peran, dan integrasi channel notifikasi",
    "Memantau audit log, error log, dan antrian notifikasi",
    "Menyusun rencana backup dan uji recovery secara berkala",
    "Menjadi eskalasi tier-2 untuk permasalahan pengguna",
])

h1(doc, "1.2  Kebutuhan Perangkat")
table(doc,
      ["Kebutuhan", "Spesifikasi Minimum", "Catatan"],
      [
          ["Akun Google Workspace", "Domain organisasi + hak Editor pada Spreadsheet ERP", "Wajib untuk deploy Apps Script"],
          ["Node.js + npm", ">= 18.x", "Untuk menjalankan clasp"],
          ["clasp CLI", ">= 2.4.x", "Instalasi: npm install -g @google/clasp"],
          ["Git", ">= 2.30", "Repository disimpan di GitHub"],
          ["Editor kode", "VS Code / Cursor", "Rekomendasi (ekstensi Apps Script tidak wajib)"],
          ["Peramban", "Chrome/Edge terbaru", "Wajib untuk Apps Script Editor & Web App"],
      ])

h1(doc, "1.3  Alur Sinkronisasi Kode ke Apps Script")
code(doc, (
    "# Autentikasi clasp (sekali saja)\n"
    "clasp login\n\n"
    "# Push perubahan ke Apps Script Editor\n"
    "clasp push -f\n\n"
    "# Buka editor untuk verifikasi\n"
    "clasp open\n\n"
    "# Deploy versi baru (setelah verifikasi)\n"
    "# Deploy dilakukan dari Apps Script Editor UI:\n"
    "#   Deploy → Manage Deployments → Edit → New version → Deploy\n"
))

callout(doc, "warning", "Jangan Modifikasi Langsung di Apps Script Editor",
  "Semua perubahan kode harus dilakukan di repository Git lalu di-push "
  "melalui clasp. Modifikasi langsung di Apps Script Editor akan tertimpa "
  "saat clasp push berikutnya.")


# ------------------------------------------------------------------
# BAB 2 — Instalasi Awal
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Instalasi Awal (First-Time Setup)")

h1(doc, "2.1  Membuat Spreadsheet Baru")
numbered(doc, [
    "Buat Google Spreadsheet baru pada Google Drive organisasi",
    "Beri nama sesuai konvensi: 'LA-ITPS ERP - <Environment>' (Prod / Staging / Dev)",
    "Buka Extensions → Apps Script untuk membuka editor terkait",
    "Salin scriptId (di URL editor) untuk konfigurasi clasp",
    "Buat file .clasp.json di root repository dengan scriptId tersebut",
])

h1(doc, "2.2  Konfigurasi Awal (Config.gs)")
p(doc,
  "Sebelum menjalankan migrasi awal, tinjau dan sesuaikan nilai pada "
  "src/00-config/Config.gs. Nilai berikut wajib dicek:")

table(doc,
      ["Konfigurasi", "Deskripsi", "Nilai Default"],
      [
          ["COMPANY_NAME", "Nama perusahaan yang ditampilkan di UI + email", "LA ITPS"],
          ["SUPPORT_EMAIL", "Email support untuk notifikasi keamanan", "support@example.com"],
          ["DEFAULT_CURRENCY", "Kode mata uang default", "IDR"],
          ["SESSION_TTL_MS", "Durasi session sebelum expired", "8 jam"],
          ["RESET_TOKEN_TTL_MS", "Durasi token reset password", "30 menit"],
          ["EXPENSE_PM_THRESHOLD", "Nilai batas PM approval Expense", "IDR 5.000.000"],
          ["CASH_ADVANCE_PM/OM/DIRECTOR_THRESHOLD", "Nilai batas approval CA General", "5jt / 20jt / 50jt"],
          ["FIELD_OPS_PM/OM/DIRECTOR_THRESHOLD", "Nilai batas approval CA Field Ops", "5jt / 20jt / 50jt"],
          ["FIELD_OPS_SETTLEMENT_SLA_DAYS", "Batas hari settlement Field Ops", "10 hari"],
          ["PETTY_CASH.RECON_OVERDUE_DAYS", "Batas hari rekonsiliasi kas kecil", "30 hari"],
          ["FEATURES.TELEGRAM", "Aktifkan Telegram channel", "false"],
          ["FEATURES.GOOGLE_CHAT", "Aktifkan Google Chat channel", "false"],
      ])

h1(doc, "2.3  Menjalankan Migrasi Awal")
numbered(doc, [
    "Buka Apps Script Editor melalui clasp open",
    "Pilih fungsi migrateAll pada dropdown fungsi",
    "Klik Run — otorisasi izin akses Sheets, Drive, Gmail, dan URL Fetch",
    "Tunggu hingga logger menampilkan pesan 'Migration completed'",
    "Verifikasi semua sheet ter-generate (17+ sheet)",
])

h1(doc, "2.4  Seeding Data Awal")
p(doc,
  "Data referensi (roles, permissions, departments contoh, positions contoh) "
  "dibuat dengan menjalankan seed function berikut secara berurutan:")

numbered(doc, [
    "seedRoles — membuat 8 role default dan displayName",
    "seedPermissions — mengisi matriks RBAC dari Permissions.gs",
    "SeedDemoData.seedAll (opsional, hanya untuk Dev/Staging) — membuat data demo",
    "createAdminAccount — panggil manual untuk membuat 1 akun ADMIN awal",
])

callout(doc, "warning", "Jangan Jalankan seedDemoData di Produksi",
  "Fungsi SeedDemoData memasukkan data contoh (Employees, Projects, Clients). "
  "Data ini bisa mengganggu integritas data produksi.")

h1(doc, "2.5  Deployment Web App")
numbered(doc, [
    "Di Apps Script Editor: Deploy → New deployment",
    "Pilih Type: Web app",
    "Description: 'LA-ITPS ERP Prod v<versi>'",
    "Execute as: Me (owner)",
    "Who has access: 'Anyone within <organization domain>'",
    "Klik Deploy dan salin Web app URL untuk dibagikan ke user",
])


# ------------------------------------------------------------------
# BAB 3 — Manajemen User
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Manajemen User dan RBAC")

h1(doc, "3.1  Akses Panel Users")
p(doc,
  "Panel manajemen user berada pada Settings → Users. Panel ini hanya "
  "dapat diakses oleh role ADMIN. Melalui panel ini administrator dapat "
  "mengelola akun tanpa perlu mengedit sheet secara manual.")

h1(doc, "3.2  Operasi yang Tersedia")
table(doc,
      ["Operasi", "Deskripsi", "Efek Samping"],
      [
          ["Create user", "Membuat akun baru + link ke Employee + set role awal", "Password sementara dikirim via email"],
          ["Update role", "Mengubah role user", "Semua session user yang bersangkutan otomatis di-invalidasi"],
          ["Activate / Deactivate", "Enable/disable login", "Deactivate mem-block login tanpa menghapus data"],
          ["Unlock account", "Membuka blokir akibat percobaan login gagal", "Reset rate-limit counter"],
          ["Send password reset", "Mengirim link reset ke email user", "TTL 30 menit, log tersimpan di audit"],
      ])

h1(doc, "3.3  Peran dan Pemetaan Display Name")
table(doc,
      ["Role Code", "Display Label", "Deskripsi Ringkas"],
      [
          ["ADMIN", "Administrator", "Kontrol penuh sistem"],
          ["DIRECTOR", "Head of Operations", "Persetujuan eksekutif + oversight"],
          ["OM", "Lead Operation Manager", "Mengelola banyak project + supervisi PM"],
          ["PM", "Manager On-site", "Manajer per project"],
          ["FINANCE", "Finance", "Pencairan + settlement + petty cash"],
          ["SUPERVISOR", "Supervisor", "Supervisor lapangan per project/team"],
          ["EMPLOYEE", "Employee", "Field engineer / staf lapangan"],
          ["CLIENT", "Client", "Portal pelanggan (read-only)"],
      ])

h1(doc, "3.4  Menyinkronkan Display Name")
p(doc,
  "Bila ada perubahan display name (misal PM → 'Manager On-site'), "
  "jalankan syncRoleDisplayLabels dari Apps Script Editor. Fungsi ini "
  "memperbarui label tanpa mengubah roleCode sehingga logic backend "
  "tetap kompatibel.")


# ------------------------------------------------------------------
# BAB 4 — Notifikasi & Integrasi Channel
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Notifikasi dan Integrasi Channel")

h1(doc, "4.1  Konfigurasi Email")
bullets(doc, [
    "Email dikirim menggunakan MailApp (No-Reply) atas nama akun deployer",
    "Kuota harian mengikuti kebijakan Google Workspace (biasanya 2.000/hari untuk Workspace, 100/hari untuk personal)",
    "Antrian email diproses oleh worker EmailService.processEmailQueue setiap 1 menit",
    "Bahasa email default: Bahasa Indonesia (register formal)",
])

h1(doc, "4.2  Konfigurasi Telegram Bot")
numbered(doc, [
    "Buat bot baru melalui @BotFather → /newbot",
    "Simpan bot token yang diberikan",
    "Simpan token via PropertiesService: setupTelegramBot(token) — jangan pernah commit token ke Git",
    "Aktifkan feature flag Config.FEATURES.TELEGRAM = true dan push ulang",
    "Install trigger via installTelegramInboundTrigger untuk polling /link commands",
    "Verifikasi dari Preferences → tab Telegram → generate link code, kirim /link <code> ke bot",
])

callout(doc, "danger", "Amankan Bot Token",
  "Bot token setara password. Jangan pernah menaruhnya di source code, "
  "commit ke Git, atau kirim melalui chat/email. Selalu simpan via "
  "PropertiesService atau secret manager.")

h1(doc, "4.3  Konfigurasi Google Chat Webhook")
numbered(doc, [
    "User membuat Space di Google Chat dan mengaktifkan 'Manage webhooks'",
    "User mendapatkan URL webhook privat",
    "Di UI ERP: Preferences → Google Chat → paste URL",
    "Aktifkan feature flag Config.FEATURES.GOOGLE_CHAT = true",
    "Test dengan tombol 'Kirim test' di Preferences",
])


# ------------------------------------------------------------------
# BAB 5 — Trigger Terjadwal
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Trigger Terjadwal dan Worker")

h1(doc, "5.1  Daftar Trigger Utama")
table(doc,
      ["Nama Trigger", "Frekuensi", "Fungsi Worker"],
      [
          ["installEmailQueueTrigger", "1 menit", "EmailService.processEmailQueue"],
          ["installTelegramQueueTrigger", "1 menit", "TelegramService.processQueue"],
          ["installTelegramInboundTrigger", "1 menit", "TelegramService.processInboundUpdates"],
          ["installGoogleChatQueueTrigger", "1 menit", "GoogleChatService.processQueue"],
          ["installReminderSweepTrigger", "Setiap hari 07:00", "ReminderService.runDailySweep (milestone, assignment, petty cash)"],
          ["installEscalationSweepTrigger", "10 menit", "IssueService.runEscalationSweep"],
          ["installSettlementReminderTrigger", "Setiap hari 07:00", "CashAdvanceService.runSettlementReminderSweep"],
          ["installTimesheetReminderTrigger", "Setiap Jumat 15:00", "TimesheetService.runWeeklyReminderSweep"],
          ["installBudgetRequestStaleTrigger", "Setiap hari 08:00", "BudgetRequestService.runStaleSweep"],
      ])

h1(doc, "5.2  Menonaktifkan Trigger")
p(doc,
  "Setiap installer memiliki pasangan uninstaller (uninstall<Name>Trigger). "
  "Uninstaller aman dijalankan berulang kali. Untuk melihat trigger yang "
  "sedang berjalan: Apps Script Editor → Triggers (ikon jam).")


# ------------------------------------------------------------------
# BAB 6 — Backup dan Recovery
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Backup dan Recovery")

h1(doc, "6.1  Strategi Backup")
bullets(doc, [
    "Spreadsheet secara otomatis di-versioning oleh Google Drive (Version History)",
    "Weekly snapshot: duplikasi spreadsheet ke folder Backup/YYYY-WW/",
    "Lampiran di Drive di-mirror dengan Backup Sync (Google Drive Enterprise)",
    "Konfigurasi + kode di-backup melalui Git remote (GitHub)",
])

h1(doc, "6.2  Prosedur Restore")
numbered(doc, [
    "Identifikasi timestamp yang perlu di-restore",
    "Untuk restore full: File → Version history → Restore this version",
    "Untuk restore parsial (satu sheet): copy sheet dari versi sebelumnya via 'See version history'",
    "Reset cache: jalankan flushCaches (Apps Script Editor)",
    "Verifikasi dengan menjalankan verifySchema (fungsi manual)",
])

callout(doc, "warning", "Konsistensi Foreign Key",
  "Restore parsial berisiko memutus referensi antar sheet. Selalu jalankan "
  "verifySchema setelah restore untuk mendeteksi orphaned reference.")


# ------------------------------------------------------------------
# BAB 7 — Monitoring
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Monitoring dan Observability")

h1(doc, "7.1  Sumber Sinyal")
table(doc,
      ["Sumber", "Isi", "Frekuensi Cek"],
      [
          ["Apps Script Executions", "Log eksekusi fungsi + error", "Harian (harian pagi)"],
          ["Sheet Notifications", "Antrian delivery + status", "Setiap 30 menit"],
          ["Sheet AuditLogs", "Jejak audit mutasi", "Mingguan"],
          ["Sheet Sessions", "Session aktif", "On-demand saat troubleshooting"],
          ["Google Drive quota", "Kapasitas + jumlah file", "Bulanan"],
          ["Email delivery rate", "Kuota harian MailApp", "Harian"],
      ])

h1(doc, "7.2  Metrik Kunci")
bullets(doc, [
    "Rata-rata durasi list endpoint (Cash Advance list target < 3 detik)",
    "Persentase notifikasi 'failed' pada Notifications (target < 1%)",
    "Jumlah error rate per hari (target < 0.5% dari total eksekusi)",
    "Backlog antrian notifikasi (target < 100 baris pending)",
    "Jumlah issue overdue SLA (target menurun tiap minggu)",
])

h1(doc, "7.3  Alert Manual")
p(doc,
  "Karena Apps Script tidak memiliki alerting native, administrator perlu "
  "mengonfigurasi rutinitas ceking manual atau membuat trigger custom yang "
  "mengirim ringkasan harian ke email admin.")


# ------------------------------------------------------------------
# BAB 8 — Prosedur Rilis
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Prosedur Rilis")

h1(doc, "8.1  Prasyarat Rilis")
bullets(doc, [
    "Semua test E2E manual (docs/07-e2e-test-checklist.md) berstatus PASS",
    "UAT untuk fitur baru sudah ditandatangani business owner",
    "Migration idempotent sudah teruji di Staging",
    "Rollback plan tertulis (fungsi + step)",
    "Communication plan ke user selesai (email + Bell notification)",
])

h1(doc, "8.2  Alur Rilis Baku")
numbered(doc, [
    "Merge branch fitur → main (via PR + approval)",
    "clasp push -f ke Spreadsheet Staging",
    "Jalankan migrateAll + seedPermissions di Staging",
    "Smoke test di Staging (15 menit)",
    "clasp push -f ke Spreadsheet Produksi (pertimbangkan freeze window)",
    "Jalankan migrateAll + seedPermissions di Produksi",
    "Deploy web app versi baru + salin URL baru bila berubah",
    "Kirim broadcast ke user via Bell dan email",
    "Monitor 30 menit pertama: Executions + Notifications sheet",
])

h1(doc, "8.3  Roll-back")
numbered(doc, [
    "Deploy → Manage Deployments → pilih versi sebelumnya → Deploy",
    "Roll back schema: jalankan reverseMigration_<version> bila tersedia",
    "Bila kolom baru sudah menampung data, jangan hapus kolomnya",
    "Komunikasikan roll-back ke user via Bell dan email",
])


# ------------------------------------------------------------------
# BAB 9 — Kepatuhan dan Tata Kelola
# ------------------------------------------------------------------
chapter_break(doc, "BAB 9", "Kepatuhan dan Tata Kelola")

h1(doc, "9.1  Data Sensitif")
bullets(doc, [
    "Nomor rekening bank karyawan di CashAdvances → visibility hanya Owner + Finance + Admin",
    "Password hash + salt → tidak boleh diekspor ke luar sheet Users",
    "Email pribadi karyawan → hanya visible ke ADMIN, DIRECTOR, OM, dan HR",
    "Bot token Telegram → hanya di PropertiesService, tidak pernah di sheet",
])

h1(doc, "9.2  Audit Reguler")
bullets(doc, [
    "Setiap bulan: review AuditLogs untuk aktivitas mencurigakan",
    "Setiap kuartal: rotasi bot token Telegram + review daftar user aktif",
    "Setiap tahun: review matriks RBAC bersama business owner",
    "Setiap perubahan role user: pastikan session di-invalidasi (otomatis)",
])

h1(doc, "9.3  Manajemen Kebocoran (Incident Response)")
numbered(doc, [
    "Isolasi: nonaktifkan akun terdampak melalui panel Users",
    "Rotasi kredensial: reset password + regenerate bot token",
    "Audit: ekspor AuditLogs 24 jam terakhir untuk investigasi",
    "Notifikasi: laporkan ke management + user terdampak dalam 24 jam",
    "Post-mortem: dokumentasikan root cause + langkah pencegahan",
])


path = save(doc, "2-Administration-Manual-Guide.docx")
print(f"[OK] Wrote: {path}")
