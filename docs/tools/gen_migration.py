"""Generate Word file: 4. Migration Guide (Bahasa Indonesia)."""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Panduan Migrasi",
    subtitle="Prosedur Migrasi Skema, Data, dan Antar-Versi LA ITPS ERP",
    doc_type="Migration Guide",
)

# ------------------------------------------------------------------
# BAB 1 — Pengantar
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Pengantar Migrasi")

h1(doc, "1.1  Tujuan Dokumen")
p(doc,
  "Dokumen ini memberikan pedoman lengkap untuk melakukan migrasi antar "
  "versi LA ITPS ERP, penambahan sheet/kolom baru, seeding data referensi, "
  "dan rollback bila terjadi kegagalan. Pedoman ditujukan bagi "
  "administrator IT dan pengembang yang bertanggung jawab atas rilis "
  "produksi.")

h1(doc, "1.2  Prinsip Utama")
bullets(doc, [
    "Idempotent — setiap fungsi migrasi harus aman dijalankan berulang tanpa efek samping",
    "Non-destruktif — tidak boleh menghapus kolom lama, hanya menambah/menandai deprecated",
    "Reversible — sedapat mungkin sediakan pasangan reverse (uninstall/rollback) untuk trigger dan schema baru",
    "Auditable — setiap perubahan skema dan seed harus meninggalkan jejak (log + version stamp bila mungkin)",
    "Sequential — migrasi versi harus dijalankan berurutan; jangan skip antara versi",
])

h1(doc, "1.3  Terminologi")
table(doc,
      ["Istilah", "Arti"],
      [
          ["Schema migration", "Perubahan struktur sheet: sheet baru, kolom baru, tipe baru"],
          ["Data migration", "Perubahan data existing: normalisasi, backfill, transformasi"],
          ["Seed", "Pengisian data referensi awal (roles, permissions, positions, dll.)"],
          ["Feature flag", "Flag di Config.FEATURES yang mengaktifkan/menonaktifkan fitur"],
          ["Idempotent", "Operasi yang dijalankan N kali menghasilkan hasil yang sama seperti dijalankan sekali"],
      ])


# ------------------------------------------------------------------
# BAB 2 — Prasyarat Sebelum Migrasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Prasyarat Sebelum Migrasi")

h1(doc, "2.1  Checklist Wajib")
numbered(doc, [
    "Semua session user aktif diberi tahu (broadcast maintenance window)",
    "Backup manual spreadsheet: File → Make a copy → simpan di folder Backup/YYYY-MM-DD/",
    "Verifikasi bahwa branch produksi sudah di clasp push tanpa error",
    "Buka Apps Script Editor dan siapkan dropdown fungsi",
    "Buka Executions untuk memantau log realtime",
    "Siapkan roll-back plan bila migrasi gagal",
])

h1(doc, "2.2  Jendela Pemeliharaan")
p(doc,
  "Untuk migrasi produksi, disarankan menggunakan jendela pemeliharaan "
  "minimal 30 menit di luar jam kerja aktif (rekomendasi Sabtu malam / "
  "Minggu pagi). Pastikan tidak ada worker yang sedang berjalan (email, "
  "telegram, escalation) dengan uninstall trigger sementara.")


# ------------------------------------------------------------------
# BAB 3 — Peta Migrasi Antar Versi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Peta Migrasi Antar Versi")

h1(doc, "3.1  Ringkasan Versi")
table(doc,
      ["Versi / Fase", "Cakupan Utama", "Migrasi Diperlukan"],
      [
          ["Phase 0", "Foundation — auth, RBAC, employees, projects, clients", "Bootstrap awal"],
          ["Phase 1", "Budget, Expense, Cash Advance (General), Approval chain", "migrateApprovalChain"],
          ["Phase 2", "Petty Cash, Issues, Notifikasi in-app + Email, Timesheet", "migrateNotifications, migratePettyCash, migrateIssueEscalation"],
          ["Phase 3g", "Multi-channel: Telegram + Google Chat", "migrateNotificationChannels"],
          ["Phase 3i", "PM Handover + Co-PM Approval", "migrateProjectHandover"],
          ["Phase 3j", "Field Ops Cash Advance + Line Items + Attachments", "migrateFieldOpsCashAdvance"],
          ["Phase 3k", "Field Ops Settlement Review + SLA", "migrateFieldOpsSettlement (bagian dari migrateFieldOpsCashAdvance)"],
      ])

h1(doc, "3.2  Alur Upgrade Berurutan")
p(doc,
  "Bila instalasi Anda berada di Phase X dan hendak upgrade ke Phase Y, "
  "jalankan seluruh migrasi antara X+1 hingga Y secara berurutan. Fungsi "
  "migrateAll akan menjalankan semuanya secara idempotent.")

code(doc, (
    "// Di Apps Script Editor\n"
    "1) migrateAll()             // aggregator — aman berulang\n"
    "2) seedRoles()              // sinkronisasi role master\n"
    "3) seedPermissions()        // isi ulang matriks RBAC\n"
    "4) syncRoleDisplayLabels()  // opsional — kalau ada rename display\n"
))


# ------------------------------------------------------------------
# BAB 4 — Migrasi Skema per Fitur
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Migrasi Skema per Fitur")

h1(doc, "4.1  migrateAll")
p(doc, "Fungsi aggregator yang memanggil semua migrator dalam urutan yang benar:")
bullets(doc, [
    "Memastikan seluruh sheet inti eksis (17+ sheet)",
    "Menambahkan kolom baru yang belum ada (ensureColumns)",
    "Memanggil setiap migrator per fitur",
    "Mengembalikan ringkasan hasil (added sheets + added columns)",
])
p(doc, "Cukup jalankan sekali per rilis; tidak perlu memanggil migrator individual bila Anda menggunakan migrateAll.")

h1(doc, "4.2  migrateNotificationChannels (Phase 3g)")
bullets(doc, [
    "Menambahkan sheet UserNotificationChannels",
    "Menambahkan kolom channel + linkStatus + linkToken pada Notifications",
    "Feature flag FEATURES.TELEGRAM dan FEATURES.GOOGLE_CHAT diaktifkan secara terpisah",
])

h1(doc, "4.3  migrateProjectHandover (Phase 3i)")
bullets(doc, [
    "Menambah enum PENDING_OM dan permission approve.om",
    "Update chain builder untuk substitusi PM → OM ketika co-PM",
    "Tidak menambah sheet baru; hanya update logic + enum baru",
])

h1(doc, "4.4  migrateFieldOpsCashAdvance (Phase 3j + 3k)")
bullets(doc, [
    "Menambah sheet CashAdvanceLineItems",
    "Menambah 20 kolom Field Ops metadata di CashAdvances (unitPengajuId, ticketRef, justification, dst.)",
    "Menambah kolom settlement (settlementDueDate, settlementApprovalChain, settlementRemindersSent, excessRefund*)",
    "Update enum CASH_ADVANCE_STATUS dengan PendingSupervisor, PendingSettlementSupervisor, PendingSettlementOM",
])

h1(doc, "4.5  migrateIssueEscalation")
bullets(doc, [
    "Menambah kolom escalationLevel, escalationDeadline, escalationChain pada Issues",
    "Mendukung eskalasi berjenjang (Supervisor → PM → OM → HoO) sesuai SLA",
])

callout(doc, "note", "Idempotency",
  "Semua migrator menggunakan pola ensureColumns / ensureSheet yang hanya "
  "menambahkan kolom/sheet baru bila belum ada. Menjalankan ulang tidak "
  "akan menduplikasi data.")


# ------------------------------------------------------------------
# BAB 5 — Seeding Data Referensi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Seeding Data Referensi")

h1(doc, "5.1  seedRoles")
p(doc,
  "Mengisi sheet Roles dengan 8 role default beserta displayName. "
  "Idempotent: jika role sudah ada, hanya displayName yang di-update.")

h1(doc, "5.2  seedPermissions")
p(doc,
  "Melakukan full-replace pada sheet Permissions berdasarkan matriks di "
  "Permissions.gs. Semua baris permission lama dihapus lalu di-insert "
  "ulang. Pastikan tidak ada perubahan manual di sheet yang perlu "
  "dipertahankan sebelum menjalankan.")

callout(doc, "warning", "Full-Replace",
  "seedPermissions bersifat destruktif untuk baris permission — perubahan "
  "manual di sheet Permissions akan hilang. Kelola perubahan matriks "
  "hanya melalui src/00-config/Permissions.gs.")

h1(doc, "5.3  syncRoleDisplayLabels")
p(doc,
  "Digunakan bila ada rename display label tanpa mengubah roleCode. "
  "Contoh: 'Director' → 'Head of Operations', 'OM' → 'Lead Operation "
  "Manager', 'PM' → 'Manager On-site'. Fungsi ini hanya menulis kolom "
  "displayName tanpa mengubah roleCode / permissions / referensi data.")

h1(doc, "5.4  SeedDemoData (khusus Dev/Staging)")
bullets(doc, [
    "Membuat 3 department contoh + 5 position + 20 employee + 10 project",
    "Membuat 1 akun demo per role (@acme.example)",
    "Password default demo tercantum di dokumentasi internal (jangan gunakan di Produksi)",
    "Fungsi ini otomatis di-skip bila mendeteksi > 5 employee real",
])


# ------------------------------------------------------------------
# BAB 6 — Migrasi Data (Backfill / Normalisasi)
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Migrasi Data (Backfill dan Normalisasi)")

h1(doc, "6.1  Kapan Diperlukan?")
p(doc,
  "Migrasi data diperlukan ketika perubahan skema membutuhkan pengisian "
  "nilai default pada baris yang sudah ada. Contoh: kolom baru type pada "
  "CashAdvances yang harus di-backfill ke GENERAL untuk baris lama.")

h1(doc, "6.2  Pola Backfill")
code(doc, (
    "function backfillCashAdvanceType() {\n"
    "  const rows = CashAdvanceRepository.findAll();\n"
    "  const toUpdate = rows.filter(r => !r.type);\n"
    "  toUpdate.forEach(r => {\n"
    "    CashAdvanceRepository.update(r.id, { type: 'GENERAL' },\n"
    "      { userId: 'system-migration' });\n"
    "  });\n"
    "  Logger.log('Backfilled ' + toUpdate.length + ' rows.');\n"
    "}\n"
))

bullets(doc, [
    "Selalu gunakan Repository — jangan menulis langsung via SpreadsheetApp",
    "Isi ctx.userId dengan tag 'system-migration' agar mudah ditelusuri di audit log",
    "Bila volume > 500 baris, pertimbangkan batch + sleep untuk menghindari timeout Apps Script",
    "Test di Staging dulu untuk mengukur durasi eksekusi",
])


# ------------------------------------------------------------------
# BAB 7 — Migrasi Trigger
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Migrasi Trigger Terjadwal")

h1(doc, "7.1  Install Trigger Baru")
p(doc,
  "Setiap fitur yang memerlukan worker terjadwal menyertakan pasangan "
  "installer/uninstaller di src/07-triggers/OnInstall.gs. Jalankan "
  "installer dari Apps Script Editor setelah migrasi skema selesai.")

code(doc, (
    "// Contoh setelah upgrade ke Phase 3k\n"
    "installSettlementReminderTrigger();  // pengingat SLA settlement 10 hari\n"
    "installEscalationSweepTrigger();     // eskalasi issue tiap 10 menit\n"
    "installReminderSweepTrigger();       // pengingat harian milestone + PC\n"
    "installEmailQueueTrigger();          // worker antrian email\n"
    "installTelegramQueueTrigger();       // opsional: worker antrian Telegram\n"
    "installGoogleChatQueueTrigger();     // opsional: worker Google Chat\n"
))

h1(doc, "7.2  Uninstall Sebelum Rilis")
p(doc,
  "Untuk mengurangi risiko race-condition selama migrasi, disarankan "
  "meng-uninstall trigger sebelum menjalankan migration, lalu memasangnya "
  "ulang setelah verifikasi.")

callout(doc, "tip", "Verifikasi Trigger Terpasang",
  "Buka Apps Script Editor → ikon jam di sidebar untuk melihat daftar "
  "trigger aktif. Setiap trigger memiliki 'Owner' + 'Deployment' — pastikan "
  "sesuai dengan akun deployer produksi.")


# ------------------------------------------------------------------
# BAB 8 — Verifikasi Pasca Migrasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Verifikasi Pasca Migrasi")

h1(doc, "8.1  Checklist Verifikasi")
numbered(doc, [
    "Buka Web App URL — pastikan halaman login muncul tanpa error",
    "Login dengan akun ADMIN — pastikan Dashboard memuat sepenuhnya",
    "Buka Settings → Users — verifikasi daftar user + role tampil",
    "Buka Settings → Permissions Preview — pastikan matriks sesuai kode",
    "Buka menu setiap modul terdampak — pastikan data lama tetap terbaca",
    "Buat satu transaksi dummy per modul yang berubah (buat lalu batalkan) untuk memastikan write path bekerja",
    "Cek AuditLogs sheet — pastikan mutasi tercatat dengan module + action yang sesuai",
    "Cek Executions di Apps Script — pastikan tidak ada error terbaru",
])

h1(doc, "8.2  Metrik Kualitas")
table(doc,
      ["Metrik", "Target", "Sumber"],
      [
          ["Error rate 24 jam pertama", "< 0.5%", "Apps Script Executions"],
          ["Login sukses rate", ">= 99%", "AuditLogs LOGIN + LOGIN_FAILED"],
          ["Antrian notifikasi backlog", "< 100 baris", "Sheet Notifications"],
          ["Rata-rata durasi list", "< 3 detik", "Frontend timing (DevTools)"],
      ])


# ------------------------------------------------------------------
# BAB 9 — Rollback
# ------------------------------------------------------------------
chapter_break(doc, "BAB 9", "Rollback dan Recovery")

h1(doc, "9.1  Strategi Rollback")
bullets(doc, [
    "Roll-back cepat: kembali ke deployment web app versi sebelumnya (di Deploy → Manage Deployments)",
    "Roll-back kode: git checkout tag versi sebelumnya + clasp push",
    "Roll-back skema: kolom baru boleh dibiarkan (tidak dipakai kode lama), tetapi bila mengganggu, hapus kolom manual di sheet",
    "Roll-back data: gunakan Version History spreadsheet untuk restore snapshot pre-migrasi",
])

h1(doc, "9.2  Prosedur Roll-back Lengkap")
numbered(doc, [
    "Umumkan roll-back ke stakeholder + user (email + Bell)",
    "Uninstall trigger terkait fitur yang di-roll-back",
    "Deploy → pilih versi web app sebelumnya → Deploy",
    "Bila skema harus di-roll-back, restore spreadsheet dari Version History",
    "Bila spreadsheet ID berubah, update .clasp.json + informasikan URL baru",
    "Jalankan seedPermissions ulang bila permission ikut mundur",
    "Verifikasi sesuai BAB 8",
    "Dokumentasikan root cause + tindak lanjut di postmortem",
])

callout(doc, "danger", "Rollback = Data Loss Potensial",
  "Restore spreadsheet ke versi sebelumnya berarti kehilangan data yang "
  "dibuat setelah snapshot tersebut. Selalu ekspor delta ke CSV terlebih "
  "dulu, atau gunakan roll-back kode saja bila memungkinkan.")


path = save(doc, "4-Migration-Guide.docx")
print(f"[OK] Wrote: {path}")
