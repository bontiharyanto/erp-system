"""Generate Word file: 7. UAT End-to-End Document (Bahasa Indonesia).

Fokus dokumen: skenario UAT lengkap end-to-end untuk setiap role
plus lembar rekaman hasil pengujian yang siap ditandatangani.
"""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Dokumen UAT End-to-End",
    subtitle="Skenario Pengujian Penerimaan Pengguna LA ITPS ERP",
    doc_type="User Acceptance Testing (UAT) — End-to-End",
)


# ------------------------------------------------------------------
# BAB 1 — Ikhtisar UAT
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Ikhtisar UAT")

h1(doc, "1.1  Tujuan")
p(doc,
  "Dokumen ini menyediakan skenario User Acceptance Testing (UAT) yang "
  "komprehensif dan dapat direproduksi untuk memastikan sistem LA ITPS "
  "ERP siap diserahkan ke pengguna produksi. UAT dijalankan setelah "
  "seluruh test internal (unit + integrasi + E2E QA) selesai dan sebelum "
  "sistem dinyatakan Go-Live.")

h1(doc, "1.2  Sasaran Keberhasilan (Exit Criteria)")
bullets(doc, [
    "Semua skenario End-to-End (BAB 5) berstatus PASS oleh minimum 2 peserta",
    "Zero Blocker (P0) yang belum terselesaikan pada hari sign-off",
    "Zero Critical (P1) yang tidak memiliki workaround yang disepakati",
    "Persentase test case PASS ≥ 95% dari total case yang dijalankan",
    "Setiap role menandatangani lembar Sign-Off (BAB 8)",
    "Skor NPS peserta UAT minimum 7/10",
])

h1(doc, "1.3  Ruang Lingkup UAT")
p(doc, "Cakupan pengujian pada UAT kali ini meliputi seluruh modul kritikal:")
bullets(doc, [
    "Autentikasi & manajemen session (login, reset password, logout)",
    "Manajemen master data (Employee, Project, Client, Department)",
    "Alur Budget & Budget Request",
    "Alur Expense (approval + payment)",
    "Alur Cash Advance General (approval + settlement)",
    "Alur Cash Advance Field Ops (Pengajuan Operasional)",
    "Alur Settlement Field Ops + refund excess",
    "Petty Cash lifecycle (entry, approve, post, rekonsiliasi)",
    "Issue reporting + eskalasi otomatis",
    "Timesheet mingguan + approval",
    "Notifikasi multi-channel (email + Bell + Telegram + Google Chat)",
    "RBAC & scope data per peran",
    "PM Handover + Co-PM approval substitution",
    "Reports & ekspor data",
])

h1(doc, "1.4  Luar Lingkup")
bullets(doc, [
    "Load testing / performance benchmarking (dilakukan terpisah)",
    "Penetration testing / security audit (dilakukan oleh tim security)",
    "Migrasi data dari sistem lama (dilakukan pra-UAT)",
    "Integrasi eksternal di luar Telegram + Google Chat",
])


# ------------------------------------------------------------------
# BAB 2 — Peserta dan Persiapan
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Peserta dan Persiapan")

h1(doc, "2.1  Peserta UAT")
p(doc,
  "Minimum 1 peserta per role wajib berpartisipasi. Direkomendasikan 2 "
  "peserta per role kritikal (Employee, PM, Finance) untuk cakupan yang "
  "lebih luas.")

table(doc,
      ["No", "Nama Peserta", "Role", "Email", "Perangkat", "Tanda Tangan"],
      [
          ["1", "________________", "Administrator", "________________", "________________", "________________"],
          ["2", "________________", "Head of Operations", "________________", "________________", "________________"],
          ["3", "________________", "Lead Operation Manager", "________________", "________________", "________________"],
          ["4", "________________", "Manager On-site (PM)", "________________", "________________", "________________"],
          ["5", "________________", "Finance", "________________", "________________", "________________"],
          ["6", "________________", "Supervisor", "________________", "________________", "________________"],
          ["7", "________________", "Employee (Field Engineer)", "________________", "________________", "________________"],
      ])

h1(doc, "2.2  Fasilitator dan Observer")
table(doc,
      ["Peran", "Nama", "Kontak"],
      [
          ["Product Owner", "________________", "________________"],
          ["UAT Facilitator", "________________", "________________"],
          ["Technical Support", "________________", "________________"],
          ["Business Sponsor", "________________", "________________"],
      ])

h1(doc, "2.3  Jadwal Pelaksanaan")
table(doc,
      ["Fase", "Aktivitas", "Durasi", "Tanggal"],
      [
          ["1", "Kickoff meeting + demo aplikasi", "1 jam", "____________"],
          ["2", "Pelatihan singkat per role", "2 jam per role", "____________"],
          ["3", "Shadow-observation (fasilitator mendampingi)", "3 hari kerja", "____________"],
          ["4", "Independent use (peserta mandiri)", "3 hari kerja", "____________"],
          ["5", "Bug fixing + regression re-test", "2 hari kerja", "____________"],
          ["6", "Retrospective + sign-off", "1 hari", "____________"],
      ])

h1(doc, "2.4  Prasyarat Lingkungan UAT")
bullets(doc, [
    "URL Web App UAT: __________________________________ (bukan Produksi)",
    "Spreadsheet UAT sudah di-seed dengan seedAll() + SeedDemoData.seedAll()",
    "Semua trigger notifikasi (email, escalation, settlement reminder) telah di-install",
    "Peserta sudah menerima akun demo dan password sementara via email",
    "Fasilitator sudah menyiapkan lembar bug report dan channel komunikasi (Slack/Telegram)",
    "Peramban Chrome/Edge versi terbaru terpasang di perangkat peserta",
])

callout(doc, "warning", "Lingkungan UAT Terpisah",
  "UAT WAJIB dijalankan di spreadsheet dan Web App URL yang terpisah dari "
  "Produksi. Data yang dihasilkan pada saat UAT tidak boleh mencemari "
  "database Produksi. Setelah UAT selesai, spreadsheet UAT dapat "
  "diarsipkan sebagai referensi audit.")


# ------------------------------------------------------------------
# BAB 3 — Konvensi Test Case
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Konvensi Test Case")

h1(doc, "3.1  Struktur Test Case")
p(doc, "Setiap test case pada dokumen ini mengikuti struktur berikut:")
bullets(doc, [
    "ID — Kode unik test case (contoh UAT-CA-001)",
    "Judul — Deskripsi singkat tujuan test",
    "Prasyarat — Kondisi awal yang harus terpenuhi",
    "Langkah Uji — Urutan aksi yang harus dilakukan",
    "Hasil Diharapkan — Perilaku sistem yang benar",
    "Hasil Aktual — Diisi peserta saat pengujian",
    "Status — PASS / FAIL / BLOCKED / SKIPPED",
    "Bug ID — Jika FAIL, referensi ke bug report",
])

h1(doc, "3.2  Klasifikasi Status")
table(doc,
      ["Status", "Arti"],
      [
          ["PASS", "Hasil aktual sesuai dengan yang diharapkan"],
          ["FAIL", "Hasil aktual berbeda dari yang diharapkan; harus dibuatkan bug report"],
          ["BLOCKED", "Test case tidak bisa dijalankan karena dependensi FAIL"],
          ["SKIPPED", "Test case tidak dijalankan (misal fitur belum ada di scope UAT)"],
          ["N/A", "Tidak berlaku untuk role peserta ini"],
      ])

h1(doc, "3.3  Klasifikasi Severity Bug")
table(doc,
      ["Level", "Definisi", "Contoh", "SLA Fix"],
      [
          ["P0 — Blocker", "Menghentikan seluruh flow / data loss / security breach", "Login tidak bisa; data terhapus permanen", "24 jam"],
          ["P1 — Critical", "Modul utama tidak bisa dipakai, tidak ada workaround", "Approve Cash Advance selalu error", "3 hari"],
          ["P2 — Major", "Modul secondary error, atau workaround tersedia", "Filter tanggal salah, ekspor CSV rusak", "1 minggu"],
          ["P3 — Minor", "Cosmetic / usability minor", "Label salah tulis, warna tidak konsisten", "Sesuai roadmap"],
      ])


# ------------------------------------------------------------------
# BAB 4 — Skenario Uji per Peran
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Skenario Uji per Peran (Individual)")

# ---------- 4.1 ADMIN ----------
h1(doc, "4.1  Administrator")

h2(doc, "UAT-ADM-001 — Login sebagai Administrator")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Akun ADMIN sudah tersedia dengan password sementara"],
          ["Langkah Uji", "1) Buka URL UAT; 2) Isi email + password; 3) Klik Login"],
          ["Hasil Diharapkan", "Redirect ke Dashboard; header menampilkan nama + role 'Administrator'"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ], col_widths=None)

h2(doc, "UAT-ADM-002 — Membuat User Baru")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Login sebagai ADMIN; sudah ada minimum 1 Employee tanpa akun user"],
          ["Langkah Uji", "1) Settings → Users; 2) Klik 'Add User'; 3) Pilih Employee; 4) Set role; 5) Klik Save"],
          ["Hasil Diharapkan", "User baru muncul di list dengan status Active; email password sementara terkirim"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-ADM-003 — Mengubah Role User")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada user aktif dengan role bukan ADMIN"],
          ["Langkah Uji", "1) Settings → Users; 2) Klik user; 3) Klik 'Change Role'; 4) Pilih role baru; 5) Save"],
          ["Hasil Diharapkan", "Role user berubah; session user tersebut otomatis di-invalidasi; audit log tercatat"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-ADM-004 — Deactivate + Activate User")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada user aktif selain akun admin sendiri"],
          ["Langkah Uji", "1) Klik user; 2) Deactivate; 3) Coba login sebagai user tsb (harus gagal); 4) Activate; 5) Coba login lagi"],
          ["Hasil Diharapkan", "Deactivate memblok login; Activate mengembalikan akses; audit log tercatat untuk kedua aksi"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-ADM-005 — Reseed Permissions")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Terhubung ke Apps Script Editor"],
          ["Langkah Uji", "1) Buka Apps Script Editor; 2) Pilih seedPermissions; 3) Run"],
          ["Hasil Diharapkan", "Executions log menampilkan sukses; sheet Permissions ter-repopulasi tanpa error"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ---------- 4.2 HEAD OF OPERATIONS ----------
h1(doc, "4.2  Head of Operations")

h2(doc, "UAT-HOO-001 — Persetujuan Budget > Rp 50 juta")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Budget yang masuk approval HoO (nilai > threshold OM)"],
          ["Langkah Uji", "1) Dashboard → Pending Approvals; 2) Klik Budget tsb; 3) Review detail; 4) Klik Approve"],
          ["Hasil Diharapkan", "Status berubah ke Approved; notifikasi email + Bell terkirim ke requester + PM + OM + Finance"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-HOO-002 — Reject Budget dengan Alasan")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Budget di antrian approval HoO"],
          ["Langkah Uji", "1) Buka Budget; 2) Klik Reject; 3) Isi alasan (min. 10 karakter); 4) Konfirmasi"],
          ["Hasil Diharapkan", "Status Rejected; alasan tercatat + terkirim ke requester via notifikasi"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-HOO-003 — Melihat Realisasi Anggaran Semua Project")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Minimum 2 project sudah punya Budget approved + Expense yang sudah dibayar"],
          ["Langkah Uji", "1) Reports → Realisasi Anggaran; 2) Pilih fiscal year; 3) Verifikasi tabel muncul"],
          ["Hasil Diharapkan", "Tabel menampilkan Planned vs Actual vs Realized per project per MA; total di footer"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-HOO-004 — PM Handover Antar Project")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Project aktif dengan PM saat ini + 1 PM lain yang bisa menjadi target"],
          ["Langkah Uji", "1) Project → detail; 2) Klik 'Handover PM'; 3) Pilih PM baru; 4) Konfirmasi"],
          ["Hasil Diharapkan", "Assignment PM lama Completed; assignment PM baru Active; managerId project ter-update; approval pending pindah ke PM baru; notifikasi terkirim"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ---------- 4.3 LEAD OPERATION MANAGER ----------
h1(doc, "4.3  Lead Operation Manager (OM)")

h2(doc, "UAT-OM-001 — Approval Cash Advance IDR 10 juta")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada CA dengan nilai antara Rp 5 juta dan Rp 20 juta di antrian OM"],
          ["Langkah Uji", "1) Dashboard → Pending; 2) Klik CA; 3) Review RAB + Budget line; 4) Approve"],
          ["Hasil Diharapkan", "Status berubah ke PendingFinance; notifikasi terkirim ke Finance + requester"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-OM-002 — Review Settlement Field Ops CA")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Field Ops CA yang telah lulus Supervisor review dan berstatus PendingSettlementOM"],
          ["Langkah Uji", "1) Cash Advances → filter status; 2) Klik CA; 3) Review bukti + rekap RAB vs aktual; 4) Approve settlement"],
          ["Hasil Diharapkan", "Status berubah ke PendingSettlement; Finance menerima notifikasi"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-OM-003 — Melihat Data Multi-Project")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "OM di-assign sebagai OM untuk minimal 2 project"],
          ["Langkah Uji", "1) Projects; 2) Verifikasi semua project supervisi muncul; 3) Coba akses project di luar supervisi (harus tidak muncul)"],
          ["Hasil Diharapkan", "Hanya project di scope supervisi yang tampil di list dan detail"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ---------- 4.4 MANAGER ON-SITE (PM) ----------
h1(doc, "4.4  Manager On-site (PM)")

h2(doc, "UAT-PM-001 — Membuat Project Baru")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada minimum 1 Client aktif"],
          ["Langkah Uji", "1) Projects → New; 2) Isi nama + client + tanggal + PIC; 3) Save"],
          ["Hasil Diharapkan", "Project tersimpan dengan projectNumber unik (PRJ-…); PM otomatis di-assign sebagai manager"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-PM-002 — Menambah Milestone dengan Total Weight = 100")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada project yang PM manage"],
          ["Langkah Uji", "1) Buka project; 2) Tab Milestones; 3) Tambah 3 milestone dengan weight 40/30/30"],
          ["Hasil Diharapkan", "Semua milestone tersimpan; total weight = 100; validasi menolak jika total ≠ 100"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-PM-003 — Meng-assign Employee ke Project")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada minimum 3 Employee aktif tanpa assignment ke project ini"],
          ["Langkah Uji", "1) Tab Assignments; 2) Klik Add; 3) Pilih Employee + role; 4) Save (ulangi 3×)"],
          ["Hasil Diharapkan", "3 assignment tercatat dengan status Active; Employee melihat project di scope 'own'"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-PM-004 — Approval Field Ops CA dari Employee (tier PM)")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Field Ops CA yang sudah lulus Supervisor + nilai antara Rp 0 – Rp 5 juta"],
          ["Langkah Uji", "1) Pending Approvals; 2) Klik CA; 3) Review; 4) Approve"],
          ["Hasil Diharapkan", "Status berubah ke Approved atau PendingOM (tergantung nilai); notifikasi terkirim"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ---------- 4.5 FINANCE ----------
h1(doc, "4.5  Finance")

h2(doc, "UAT-FIN-001 — Disburse Cash Advance")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada CA berstatus Approved yang menunggu disbursement"],
          ["Langkah Uji", "1) Cash Advances; 2) Filter Approved; 3) Klik CA; 4) Klik Disburse; 5) Isi tanggal pencairan + referensi; 6) Konfirmasi"],
          ["Hasil Diharapkan", "Status berubah ke Disbursed; settlementDueDate ter-set (+10 hari untuk Field Ops); notifikasi ke requester + Supervisor"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-FIN-002 — Finalize Settlement Field Ops")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Field Ops CA berstatus PendingSettlement (sudah OM approve)"],
          ["Langkah Uji", "1) Buka CA; 2) Klik Finalize settlement; 3) Konfirmasi (jika ada excess > 0, wajib klik Record Refund dulu)"],
          ["Hasil Diharapkan", "Status Settled; realisasi ter-update di Budget; notifikasi ke requester"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-FIN-003 — Record Excess Refund")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "CA settlement dengan aktual < disbursed (ada excess refund > 0)"],
          ["Langkah Uji", "1) Buka CA; 2) Klik 'Record excess refund'; 3) Isi nomor referensi bank; 4) Save"],
          ["Hasil Diharapkan", "excessRefundReference tercatat; excessRefundedAt & By ter-set; tombol Finalize baru bisa diklik"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-FIN-004 — Payment Expense")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Expense berstatus Approved menunggu payment"],
          ["Langkah Uji", "1) Expenses; 2) Filter Approved; 3) Buka; 4) Mark as Paid; 5) Isi metode + referensi"],
          ["Hasil Diharapkan", "Status Paid; realisasi budget berkurang; notifikasi terkirim"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ---------- 4.6 SUPERVISOR ----------
h1(doc, "4.6  Supervisor")

h2(doc, "UAT-SPV-001 — Approval Field Ops CA (tier Supervisor)")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Field Ops CA berstatus PendingSupervisor yang menugaskan Supervisor ini"],
          ["Langkah Uji", "1) Pending Approvals; 2) Buka CA; 3) Review RAB + destination + rekening; 4) Approve"],
          ["Hasil Diharapkan", "Status berubah ke PendingPM (atau PendingOM jika co-PM); notifikasi ke PM"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-SPV-002 — Review Bukti Settlement Field Ops")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Field Ops CA berstatus PendingSettlementSupervisor"],
          ["Langkah Uji", "1) Cash Advances; 2) Buka CA; 3) Review foto + nota + aktual vs RAB; 4) Approve"],
          ["Hasil Diharapkan", "Status berubah ke PendingSettlementOM"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-SPV-003 — Handling Issue tier Pertama")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada Issue dari Employee yang di-assign ke Supervisor"],
          ["Langkah Uji", "1) Issues; 2) Buka issue; 3) Klik Start Working; 4) Update progress; 5) Klik Resolve"],
          ["Hasil Diharapkan", "escalationDeadline ter-freeze saat Start; status Resolved saat selesai; notifikasi ke reporter"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ---------- 4.7 EMPLOYEE ----------
h1(doc, "4.7  Employee (Field Engineer)")

h2(doc, "UAT-EMP-001 — Login + Verifikasi Sidebar")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Akun Employee dengan role EMPLOYEE"],
          ["Langkah Uji", "1) Login; 2) Verifikasi menu sidebar"],
          ["Hasil Diharapkan", "Sidebar hanya menampilkan: Dashboard, Cash Advances, Assignments, Issues, Timesheets. Modul lain (Employees, Clients, Budgets, Expenses, Petty Cash, Reports, Bulk Import) TIDAK muncul."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-EMP-002 — Mengajukan Field Ops CA (Pengajuan Operasional)")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Employee di-assign ke minimum 1 project dengan Budget Approved"],
          ["Langkah Uji",
            "1) Cash Advances → tombol 'Pengajuan Operasional'; "
            "2) Pilih Project (harus hanya project yang di-assign); "
            "3) Pilih Budget Line (MA); "
            "4) Verifikasi Unit Pengaju terkunci ke department Employee; "
            "5) Isi No Tiket, Justifikasi, destination, PIC, transportasi, rekening; "
            "6) Tambah minimum 2 baris RAB; "
            "7) Save Draft; 8) Submit"],
          ["Hasil Diharapkan", "CA tersimpan dengan advanceNumber; status PendingSupervisor; supervisor menerima notifikasi"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-EMP-003 — Submit Settlement Setelah Kunjungan")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Employee memiliki CA berstatus Disbursed"],
          ["Langkah Uji", "1) Cash Advances → buka CA; 2) Submit Settlement; 3) Isi aktual per line item; 4) Unggah foto + nota; 5) Submit"],
          ["Hasil Diharapkan", "Status berubah ke PendingSettlementSupervisor; notifikasi ke Supervisor"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-EMP-004 — Laporan Issue dengan Assignee = Supervisor")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Employee di-assign ke project dengan Supervisor terdefinisi"],
          ["Langkah Uji", "1) Issues → Report new; 2) Verifikasi dropdown assignee hanya menampilkan Supervisor; 3) Submit"],
          ["Hasil Diharapkan", "Issue tersimpan; assignee = Supervisor; escalation chain terbentuk (Supervisor→PM→OM→HoO)"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-EMP-005 — Isi + Submit Timesheet Mingguan")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Minggu berjalan sudah ada di draft"],
          ["Langkah Uji", "1) Timesheets → minggu ini; 2) Isi jam per hari per project; 3) Save; 4) Submit"],
          ["Hasil Diharapkan", "Timesheet Submitted; approver PM menerima notifikasi"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])

h2(doc, "UAT-EMP-006 — Data Scope Employee (Negative Test)")
table(doc,
      ["Field", "Isi"],
      [
          ["Prasyarat", "Ada project lain yang tidak di-assign ke Employee ini"],
          ["Langkah Uji", "1) Cash Advances / Assignments / Issues; 2) Coba filter by project lain; 3) Coba akses URL langsung ke record lain"],
          ["Hasil Diharapkan", "Semua endpoint hanya menampilkan data milik Employee sendiri; akses record lain menghasilkan PermissionError atau 'not found'"],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
      ])


# ------------------------------------------------------------------
# BAB 5 — Skenario Uji End-to-End (Cross Role)
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Skenario End-to-End Lintas Peran")

h1(doc, "5.1  Ikhtisar")
p(doc,
  "Skenario pada bab ini menguji satu proses bisnis lengkap yang melewati "
  "beberapa peran secara berurutan. Setiap skenario ditandatangani "
  "seluruh peserta yang terlibat setelah selesai.")

# ------ E2E-01 Full Field Ops CA Lifecycle ------
h1(doc, "5.2  E2E-01 — Siklus Penuh Field Ops Cash Advance")

p(doc, "Skenario ini menguji siklus penuh dari pengajuan hingga penutupan Field Ops CA.")

h3(doc, "Peran yang Terlibat")
bullets(doc, [
    "Employee (pengaju)",
    "Supervisor (approval tahap 1 + settlement review 1)",
    "Manager On-site / PM (approval tahap 2 bila > Rp 5jt)",
    "Lead Operation Manager (approval tahap 3 bila > Rp 20jt + settlement review 2)",
    "Finance (disbursement + finalize settlement + record refund)",
    "Head of Operations (approval tahap 4 bila > Rp 50jt)",
])

h3(doc, "Alur Uji")
table(doc,
      ["Step", "Aktor", "Aksi", "Ekspektasi", "Status"],
      [
          ["1", "Employee", "Login → New Pengajuan Operasional (Rp 3 juta)", "CA created, PendingSupervisor", "☐"],
          ["2", "Supervisor", "Approve CA", "Status → PendingPM", "☐"],
          ["3", "PM", "Approve CA", "Status → Approved (nilai < Rp 5jt)", "☐"],
          ["4", "Finance", "Disburse CA + set settlementDueDate", "Status → Disbursed; SLA timer aktif", "☐"],
          ["5", "Employee", "Melakukan kunjungan lapangan (simulasi 3 hari)", "-", "☐"],
          ["6", "Employee", "Submit settlement dengan aktual Rp 2,8jt + foto + nota", "Status → PendingSettlementSupervisor", "☐"],
          ["7", "Supervisor", "Approve settlement (bukti lengkap)", "Status → PendingSettlementOM", "☐"],
          ["8", "OM", "Approve settlement", "Status → PendingSettlement", "☐"],
          ["9", "Finance", "Record excess refund Rp 200rb (dari kembalian Employee)", "excessRefundReference tercatat", "☐"],
          ["10", "Finance", "Finalize settlement", "Status → Settled; realisasi MA ter-update", "☐"],
          ["11", "Semua", "Verifikasi notifikasi email + Bell untuk setiap tahap", "Notifikasi terkirim dengan Bahasa Indonesia profesional", "☐"],
          ["12", "Admin", "Cek AuditLogs untuk seluruh mutasi", "Setiap tahap tercatat dengan userId + timestamp", "☐"],
      ])

h3(doc, "Catatan Uji")
p(doc, "________________________________________________________________________________")
p(doc, "________________________________________________________________________________")
p(doc, "________________________________________________________________________________")

# ------ E2E-02 Budget Lifecycle ------
h1(doc, "5.3  E2E-02 — Siklus Penuh Budget dan Budget Request")

h3(doc, "Peran yang Terlibat")
bullets(doc, [
    "PM (pembuat Budget + Budget Request)",
    "Finance (approval tahap 1)",
    "Head of Operations (approval final)",
])

h3(doc, "Alur Uji")
table(doc,
      ["Step", "Aktor", "Aksi", "Ekspektasi", "Status"],
      [
          ["1", "PM", "Buat Budget untuk project baru dengan 4 MA total Rp 30jt", "Budget saved as Draft", "☐"],
          ["2", "PM", "Submit Budget", "Status → PendingFinance", "☐"],
          ["3", "Finance", "Approve Budget", "Status → PendingHoO", "☐"],
          ["4", "HoO", "Approve Budget", "Status → Approved; siap dipakai transaksi", "☐"],
          ["5", "PM", "Buat Budget Request tipe Addition (Rp 5jt) dengan justifikasi lengkap", "BudgetRequest → PendingPM"],
          ["6", "Various", "Alur approval sesuai matriks", "Status → Approved", "☐"],
          ["7", "PM", "Verifikasi Budget project ter-update dengan Rp 35jt", "Plafon MA target bertambah", "☐"],
          ["8", "PM", "Buat Budget Request tipe Transfer (Rp 2jt dari MA-A ke MA-B)", "BudgetRequest saved", "☐"],
          ["9", "Various", "Approve", "MA-A berkurang, MA-B bertambah, total tetap", "☐"],
      ])

# ------ E2E-03 Expense Approval ------
h1(doc, "5.4  E2E-03 — Siklus Expense hingga Payment")

h3(doc, "Alur Uji")
table(doc,
      ["Step", "Aktor", "Aksi", "Ekspektasi", "Status"],
      [
          ["1", "PM", "Create expense Rp 4jt dengan nota", "Status Submitted, PendingPM"],
          ["2", "PM", "Self-approve (karena ≤ threshold)", "Status → Approved (skip PM self)"],
          ["3", "Finance", "Payment: metode Transfer, ref TEST-001", "Status → Paid"],
          ["4", "PM", "Verifikasi realisasi Budget MA berkurang Rp 4jt", "Sisa MA ter-update"],
          ["5", "PM", "Create expense Rp 25jt (di atas threshold PM)", "Status PendingFinance"],
          ["6", "Finance", "Approve", "Status PendingHoO"],
          ["7", "HoO", "Approve", "Status Approved"],
          ["8", "Finance", "Payment", "Status Paid"],
      ])

# ------ E2E-04 Issue Escalation ------
h1(doc, "5.5  E2E-04 — Eskalasi Otomatis Issue")

h3(doc, "Alur Uji")
table(doc,
      ["Step", "Aktor", "Aksi", "Ekspektasi", "Status"],
      [
          ["1", "Employee", "Report issue Priority=Urgent → assignee Supervisor", "escalationDeadline = now + 1 hour", "☐"],
          ["2", "Supervisor", "Diamkan hingga SLA lewat", "escalationSweep run → level naik ke PM", "☐"],
          ["3", "PM", "Diamkan hingga SLA lewat", "level naik ke OM", "☐"],
          ["4", "OM", "Klik Start Working", "escalationDeadline frozen", "☐"],
          ["5", "OM", "Klik Resolve", "Status Resolved; notifikasi ke reporter", "☐"],
          ["6", "Employee", "Klik Close (satisfied) atau Reopen (belum puas)", "State transition sesuai pilihan", "☐"],
      ])

# ------ E2E-05 PM Handover ------
h1(doc, "5.6  E2E-05 — PM Handover dan Co-PM")

h3(doc, "Alur Uji")
table(doc,
      ["Step", "Aktor", "Aksi", "Ekspektasi", "Status"],
      [
          ["1", "Admin", "Buat 2 project dengan PM Budi", "Project active, Budi = PM", "☐"],
          ["2", "OM", "Buka Project A → Handover PM ke Charlie", "Assignment Budi Completed; Charlie Active; managerId ter-update", "☐"],
          ["3", "Employee", "Buat Field Ops CA di project A", "Approval PM otomatis ke Charlie", "☐"],
          ["4", "OM", "Buka Project B → tambah Charlie sebagai co-PM (2 PM aktif)", "Assignment ter-add", "☐"],
          ["5", "Employee", "Buat Field Ops CA di project B", "Approval step PM di-substitusi ke OM", "☐"],
          ["6", "OM", "Approve substitusi", "Alur berjalan normal ke Finance", "☐"],
      ])


# ------------------------------------------------------------------
# BAB 6 — Skenario Uji Non-Fungsional
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Skenario Uji Non-Fungsional")

h1(doc, "6.1  Kinerja")
table(doc,
      ["ID", "Test", "Target", "Aktual", "Status"],
      [
          ["NFT-P-001", "Login → Dashboard load time", "≤ 3 detik", "____ detik", "☐"],
          ["NFT-P-002", "Cash Advance list dengan 200 baris", "≤ 3 detik", "____ detik", "☐"],
          ["NFT-P-003", "Detail Field Ops CA dengan attachment", "≤ 5 detik", "____ detik", "☐"],
          ["NFT-P-004", "Submit Budget Request", "≤ 2 detik", "____ detik", "☐"],
          ["NFT-P-005", "Ekspor Report ke CSV (100 baris)", "≤ 5 detik", "____ detik", "☐"],
      ])

h1(doc, "6.2  Notifikasi")
table(doc,
      ["ID", "Test", "Ekspektasi", "Status"],
      [
          ["NFT-N-001", "Email notifikasi setelah aksi approval", "Diterima dalam 5 menit; Bahasa Indonesia formal", "☐"],
          ["NFT-N-002", "In-app Bell muncul realtime setelah aksi", "Muncul dalam ≤ 30 detik saat polling", "☐"],
          ["NFT-N-003", "Telegram bot mengirim notifikasi (opsional)", "Diterima dalam 2 menit setelah aksi", "☐"],
          ["NFT-N-004", "Google Chat webhook mengirim notifikasi (opsional)", "Diterima dalam 2 menit", "☐"],
          ["NFT-N-005", "Reminder settlement CA H-3", "Otomatis terkirim ke email employee", "☐"],
      ])

h1(doc, "6.3  Usability")
table(doc,
      ["ID", "Kriteria", "Metode Ukur", "Skor / Catatan"],
      [
          ["NFT-U-001", "Peserta menyelesaikan Top-5 task role-nya tanpa bantuan", "Observasi fasilitator", "____ dari 5"],
          ["NFT-U-002", "Waktu rata-rata mengisi Field Ops CA form", "Timer stopwatch", "____ menit"],
          ["NFT-U-003", "Error rate saat mengisi form (validation trigger)", "Hitung error tampil", "____ error"],
          ["NFT-U-004", "NPS Score (Net Promoter Score) peserta", "Post-UAT survey", "____ / 10"],
      ])

h1(doc, "6.4  Cross-Browser & Mobile")
table(doc,
      ["ID", "Browser / Device", "Layout OK?", "Fitur Kritikal OK?", "Catatan"],
      [
          ["NFT-C-001", "Chrome Desktop terbaru", "☐", "☐", "________"],
          ["NFT-C-002", "Edge Desktop terbaru", "☐", "☐", "________"],
          ["NFT-C-003", "Firefox Desktop terbaru", "☐", "☐", "________"],
          ["NFT-C-004", "Chrome Android (viewport 360×640)", "☐", "☐", "________"],
          ["NFT-C-005", "Safari iOS (viewport iPhone)", "☐", "☐", "________"],
      ])


# ------------------------------------------------------------------
# BAB 7 — Bug Report
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Bug Report Template")

h1(doc, "7.1  Format Standar Bug")
p(doc,
  "Setiap bug yang ditemukan wajib dicatat menggunakan format ini dan "
  "diserahkan ke fasilitator UAT untuk masuk backlog developer.")

h2(doc, "Formulir Bug #____")
table(doc,
      ["Field", "Isi"],
      [
          ["Bug ID", "BUG-UAT-________________"],
          ["Tanggal", "________________"],
          ["Pelapor", "________________ (Role: ____________)"],
          ["Test Case Terkait", "UAT-________"],
          ["Judul Singkat", "________________________________________"],
          ["Severity", "☐ P0 Blocker  ☐ P1 Critical  ☐ P2 Major  ☐ P3 Minor"],
          ["Reproducibility", "☐ Always  ☐ Sometimes  ☐ One-time  ☐ Cannot reproduce"],
          ["Browser + Versi", "________________"],
          ["URL saat kejadian", "________________"],
          ["Langkah Reproduksi",
           "1) __________________________________\n"
           "2) __________________________________\n"
           "3) __________________________________"],
          ["Hasil Diharapkan", "________________________________________"],
          ["Hasil Aktual", "________________________________________"],
          ["Screenshot / Log", "☐ Terlampir  ☐ Tidak"],
          ["Workaround", "________________________________________"],
      ], col_widths=None)

p(doc, "")
p(doc, "Salin tabel di atas untuk setiap bug yang ditemukan. Simpan bukti "
  "(screenshot, screen recording, atau log) di folder yang disepakati "
  "dan referensikan pada baris 'Screenshot / Log'.")


# ------------------------------------------------------------------
# BAB 8 — Sign-Off UAT
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Sign-Off UAT")

h1(doc, "8.1  Ringkasan Hasil UAT")
table(doc,
      ["Metrik", "Nilai"],
      [
          ["Total Test Case direncanakan", "________"],
          ["Total Test Case dijalankan", "________"],
          ["Total PASS", "________"],
          ["Total FAIL", "________"],
          ["Total BLOCKED", "________"],
          ["Total SKIPPED", "________"],
          ["Persentase PASS", "________ %"],
          ["Bug P0 ditemukan", "________"],
          ["Bug P0 terselesaikan", "________"],
          ["Bug P1 ditemukan", "________"],
          ["Bug P1 terselesaikan", "________"],
          ["Bug P2/P3 open (accepted for post-launch)", "________"],
          ["Skor NPS peserta rata-rata", "________ / 10"],
      ])

h1(doc, "8.2  Rekomendasi")
p(doc, "Berdasarkan hasil UAT di atas, tim UAT merekomendasikan:")
bullets(doc, [
    "☐ Approve — sistem siap untuk deploy ke Produksi tanpa syarat",
    "☐ Approve dengan syarat — deploy dilanjutkan setelah bug P1/P0 selesai (lihat lampiran)",
    "☐ Reject — sistem belum siap; perlu iterasi pengembangan lanjutan",
])

h1(doc, "8.3  Persetujuan (Sign-Off)")
p(doc,
  "Dengan menandatangani lembar ini, peserta menyatakan telah "
  "menyelesaikan skenario uji sesuai lingkupnya dan menyetujui hasil "
  "yang tercatat di dokumen ini.")

table(doc,
      ["Peran", "Nama", "Tanggal", "Tanda Tangan"],
      [
          ["Product Owner", "________________", "________", "________________"],
          ["UAT Facilitator", "________________", "________", "________________"],
          ["Business Sponsor", "________________", "________", "________________"],
          ["Head of Operations", "________________", "________", "________________"],
          ["Lead Operation Manager", "________________", "________", "________________"],
          ["Manager On-site (PM)", "________________", "________", "________________"],
          ["Finance", "________________", "________", "________________"],
          ["Supervisor", "________________", "________", "________________"],
          ["Employee (Rep.)", "________________", "________", "________________"],
          ["IT Manager", "________________", "________", "________________"],
      ])

callout(doc, "note", "Distribusi Dokumen Sign-Off",
  "Setelah semua tanda tangan terkumpul, dokumen ini dipindai dan "
  "didistribusikan ke: (1) Product Owner untuk arsip, (2) IT Manager "
  "sebagai basis Go-Live approval, (3) folder Compliance untuk audit "
  "internal berikutnya.")


path = save(doc, "7-UAT-End-to-End.docx")
print(f"[OK] Wrote: {path}")
