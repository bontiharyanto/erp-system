"""Generate Word file: 3. User Manual Guide (Bahasa Indonesia)."""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Panduan Pengguna",
    subtitle="Buku Petunjuk Penggunaan LA ITPS ERP untuk Semua Peran",
    doc_type="User Manual Guide",
)

# ------------------------------------------------------------------
# BAB 1 — Pengantar
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Pengantar")

h1(doc, "1.1  Tentang LA ITPS ERP")
p(doc,
  "LA ITPS ERP adalah sistem tata kelola operasional yang mengintegrasikan "
  "manajemen project, anggaran, pengeluaran, panjar kas (Cash Advance), "
  "kas kecil (Petty Cash), timesheet, insiden, dan pelaporan dalam satu "
  "portal web yang aman dan dapat diakses dari peramban standar. Sistem "
  "ini dirancang untuk mendukung alur persetujuan berjenjang, "
  "pemberitahuan otomatis, serta jejak audit yang lengkap.")

h1(doc, "1.2  Peran dan Cakupan Akses")
p(doc,
  "Tampilan dan aksi yang dapat Anda lakukan bergantung pada peran yang "
  "diberikan administrator. Tabel di bawah merangkum peran yang tersedia:")

table(doc,
      ["Peran", "Cakupan Utama"],
      [
          ["Administrator", "Kontrol penuh — kelola user, peran, konfigurasi sistem"],
          ["Head of Operations", "Persetujuan eksekutif, seluruh project, laporan strategis"],
          ["Lead Operation Manager", "Supervisi banyak project + pengawasan Manager On-site"],
          ["Manager On-site", "Manajer harian project yang ditugaskan"],
          ["Finance", "Pencairan, settlement, kas kecil, verifikasi anggaran"],
          ["Supervisor", "Supervisi tim di project yang dipimpin"],
          ["Employee", "Pengajuan operasional lapangan, timesheet, isu"],
          ["Client", "Portal pelanggan (read-only) — dokumen dan progres"],
      ])


# ------------------------------------------------------------------
# BAB 2 — Login dan Onboarding
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Login dan Onboarding")

h1(doc, "2.1  Masuk ke Sistem")
numbered(doc, [
    "Buka URL Web App yang dibagikan oleh administrator",
    "Masuk dengan email kantor dan password Anda",
    "Bila sudah pertama kali login, sistem akan meminta Anda untuk mengubah password",
    "Setelah berhasil, halaman Dashboard akan menampilkan salam serta peran Anda",
])

h1(doc, "2.2  Lupa Password")
numbered(doc, [
    "Klik 'Lupa password?' di halaman login",
    "Masukkan email kantor Anda",
    "Cek inbox — Anda akan menerima email 'LA ITPS ERP — Reset Password'",
    "Klik tombol 'Reset Password'; tautan berlaku 30 menit",
    "Buat password baru sesuai kebijakan (min. 8 karakter, campur huruf-angka)",
])

h1(doc, "2.3  Preferensi Notifikasi")
p(doc,
  "Buka menu Preferences (pojok kanan atas) untuk mengatur channel "
  "notifikasi yang Anda inginkan:")

bullets(doc, [
    "Email — aktif secara default, tidak dapat dinonaktifkan untuk kategori kritikal",
    "In-app Bell — aktif secara default",
    "Telegram — opsional; hubungkan bot dengan kode aktivasi",
    "Google Chat — opsional; tempel URL webhook Space Anda",
])


# ------------------------------------------------------------------
# BAB 3 — Navigasi Umum
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Navigasi Umum")

h1(doc, "3.1  Layout Aplikasi")
bullets(doc, [
    "Header — nama Anda + peran, tombol tema, ikon notifikasi (bell), tombol logout",
    "Sidebar kiri — daftar modul yang dapat Anda akses (di-filter otomatis sesuai peran)",
    "Area konten — tampilan modul yang sedang dibuka",
    "Toast — notifikasi transient di kanan bawah untuk hasil aksi Anda",
])

h1(doc, "3.2  Pencarian dan Filter")
bullets(doc, [
    "Setiap tabel daftar memiliki kolom pencarian cepat",
    "Filter lanjutan tersedia di sebelah tombol pencarian (ikon corong)",
    "Filter tersimpan (Saved Filters) dapat digunakan bersama untuk mempercepat pekerjaan rutin",
])

h1(doc, "3.3  Aksi Massal (Bulk)")
p(doc,
  "Beberapa modul mendukung aksi massal — pilih beberapa baris dengan "
  "checkbox lalu klik tombol aksi yang muncul di bagian atas tabel. Aksi "
  "yang tersedia mengikuti peran Anda.")


# ------------------------------------------------------------------
# BAB 4 — Modul: Projects
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Modul Projects")

h1(doc, "4.1  Melihat Daftar Project")
p(doc,
  "Menu Projects menampilkan daftar project yang dapat Anda akses. "
  "Cakupan mengikuti scope peran Anda:")

table(doc,
      ["Peran", "Lingkup Project"],
      [
          ["Employee", "Project yang Anda di-assign"],
          ["Supervisor", "Project yang Anda supervisi"],
          ["Manager On-site", "Project yang Anda kelola"],
          ["Lead Operation Manager", "Semua project di bawah supervisinya"],
          ["Head of Operations / Admin", "Seluruh project"],
      ])

h1(doc, "4.2  Membuka Detail Project")
numbered(doc, [
    "Klik nomor project untuk membuka halaman detail",
    "Halaman detail memuat 5 tab: Ringkasan, Milestones, Assignments, Budgets, Attachments",
    "Setiap tab hanya menampilkan aksi yang diperbolehkan bagi peran Anda",
])

h1(doc, "4.3  PM Handover")
p(doc,
  "Head of Operations / Lead Operation Manager dapat memindahkan "
  "kepemilikan Manager On-site (PM) melalui tombol 'Handover PM' di "
  "halaman detail project. Proses ini bersifat atomik:")

bullets(doc, [
    "Assignment PM sebelumnya di-Completed",
    "Assignment PM baru di-Create",
    "Field managerId project diperbarui",
    "Approval yang sedang berlangsung otomatis dialihkan ke PM baru",
    "Notifikasi terkirim ke PM lama, PM baru, dan OM/Director",
])


# ------------------------------------------------------------------
# BAB 5 — Modul: Budget & Budget Requests
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Budget dan Budget Requests")

h1(doc, "5.1  Membuat Budget")
numbered(doc, [
    "Buka menu Budgets → New budget",
    "Pilih project + fiscal year",
    "Tambahkan rincian MA (mata anggaran) satu per satu",
    "Isi kolom Planned (rencana) — Actual dan Realized akan terisi otomatis",
    "Klik Save Draft untuk menyimpan, atau Submit untuk mulai proses approval",
])

h1(doc, "5.2  Alur Persetujuan Budget")
p(doc,
  "Setelah Submit, budget masuk ke antrian PM → Finance → Head of Operations. "
  "Nilai batas dan jumlah tahap dapat diatur di konfigurasi.")

h1(doc, "5.3  Budget Requests (Perubahan Anggaran)")
p(doc,
  "Untuk perubahan anggaran (penambahan atau transfer MA) setelah budget "
  "disetujui, gunakan modul Budget Requests. Jenis request:")

bullets(doc, [
    "Addition — menambah plafon pada MA tertentu",
    "Transfer — memindahkan plafon dari satu MA ke MA lain (net-zero)",
    "Reduction — menurunkan plafon pada MA tertentu",
])

callout(doc, "warning", "Wajib Isi Justifikasi",
  "Setiap Budget Request wajib mencantumkan justifikasi minimum 15 karakter. "
  "Field ini terlihat oleh approver dan menjadi salah satu penentu keputusan.")


# ------------------------------------------------------------------
# BAB 6 — Modul: Expenses
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Expenses (Pengeluaran)")

h1(doc, "6.1  Kapan Menggunakan Expenses?")
p(doc,
  "Modul Expenses digunakan untuk pengajuan biaya yang sudah Anda "
  "keluarkan (reimbursement) atau yang perlu dibayarkan langsung oleh "
  "Finance ke vendor. Ini berbeda dengan Cash Advance yang bersifat "
  "prabayar.")

h1(doc, "6.2  Membuat Expense Baru")
numbered(doc, [
    "Buka Expenses → New expense",
    "Pilih project + MA (Budget Line) yang membebani biaya ini",
    "Isi vendor, deskripsi, nilai, dan tanggal transaksi",
    "Unggah nota/kwitansi (wajib untuk nilai > IDR 100.000)",
    "Klik Save Draft atau Submit",
])

h1(doc, "6.3  Alur Approval Expense")
table(doc,
      ["Nilai", "Rantai Approval"],
      [
          ["≤ IDR 5.000.000", "Manager On-site (self-approve bila nilai ≤ threshold)"],
          ["> IDR 5.000.000 & ≤ IDR 20.000.000", "Manager On-site → Finance"],
          ["> IDR 20.000.000", "Manager On-site → Finance → Head of Operations"],
      ])


# ------------------------------------------------------------------
# BAB 7 — Modul: Cash Advances
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Cash Advances (Panjar Kas)")

h1(doc, "7.1  Dua Jenis Cash Advance")
table(doc,
      ["Jenis", "Untuk Apa", "Persetujuan Pertama"],
      [
          ["General", "Panjar kantor rutin (perjalanan dinas eksekutif, event, dll.)", "Manager On-site"],
          ["Field Ops (Pengajuan Operasional)", "Kunjungan lapangan berbasis tiket (site visit / perbaikan)", "Supervisor"],
      ])

h1(doc, "7.2  Membuat Field Ops CA (Pengajuan Operasional)")
numbered(doc, [
    "Menu Cash Advances → tombol 'Pengajuan Operasional'",
    "Pilih Project (wajib) — dropdown otomatis membatasi ke project yang Anda di-assign",
    "Pilih Budget Line / MA — sistem menampilkan sisa MA + peringatan bila terlampaui",
    "Unit Pengaju otomatis terisi dengan department Anda (untuk Employee terkunci)",
    "Isi No Tiket / SR (wajib), Justifikasi Pekerjaan, dan detail site",
    "Isi transportasi + rekening pencairan",
    "Tambahkan Rincian Anggaran (RAB): kategori + detail + nominal",
    "Unggah screenshot Google Maps dan dokumen pendukung (opsional)",
    "Klik Save Draft, verifikasi, lalu Submit untuk approval Supervisor",
])

h1(doc, "7.3  Alur Approval Field Ops CA")
p(doc,
  "Field Ops CA memiliki rantai approval yang lebih panjang untuk "
  "melindungi kas project dan memastikan supervisi lapangan:")

code(doc, (
    "Employee → Supervisor → Manager On-site (≤ IDR 5jt) → \n"
    "  Lead Operation Manager (≤ IDR 20jt) → Finance (≤ IDR 50jt) → \n"
    "  Head of Operations (> IDR 50jt) → Disbursed\n"
))

h1(doc, "7.4  Alur Settlement (Pertanggungjawaban)")
p(doc,
  "Setelah dana dicairkan, employee wajib melakukan settlement dalam 10 "
  "hari kalender sejak tanggal disbursed. Sistem mengirim pengingat "
  "otomatis pada T-3, T0, T+1, T+3, dan T+7.")

numbered(doc, [
    "Buka Cash Advance yang sudah 'Disbursed'",
    "Klik Submit Settlement",
    "Isi nilai aktual + unggah nota/foto bukti pekerjaan",
    "Ajukan — sistem meneruskan ke Supervisor untuk review bukti",
    "Setelah Supervisor menyetujui, review lanjut ke Lead Operation Manager",
    "Bila OM menyetujui, Finance menfinalisasi settlement",
    "Bila terdapat kelebihan dana, Anda wajib mengembalikannya ke Finance sebelum finalisasi",
])

callout(doc, "warning", "Batas Waktu Settlement",
  "Melewati 10 hari kalender akan menaikkan notifikasi ke Lead Operation "
  "Manager dan Supervisor secara harian. Selesaikan sebelum tenggat untuk "
  "menjaga rekam jejak profesional Anda.")


# ------------------------------------------------------------------
# BAB 8 — Modul: Petty Cash
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Petty Cash (Kas Kecil)")

h1(doc, "8.1  Konsep Kas Kecil")
p(doc,
  "Petty Cash adalah kas kecil per lokasi/custodian yang diisi ulang secara "
  "berkala. Modul ini digunakan oleh custodian untuk mencatat penerimaan, "
  "pengeluaran, dan rekonsiliasi berkala.")

h1(doc, "8.2  Alur Penggunaan")
numbered(doc, [
    "Custodian membuka Petty Cash → pilih fund yang menjadi tanggung jawabnya",
    "Setiap transaksi (penerimaan / pengeluaran) dicatat sebagai Entry",
    "Entry submit → Finance approve → Custodian post untuk mengubah saldo",
    "Bila saldo turun di bawah threshold, sistem memicu Replenishment Needed",
    "Custodian menyerahkan Rekonsiliasi minimal 1× per periode (default bulanan)",
])


# ------------------------------------------------------------------
# BAB 9 — Modul: Issues
# ------------------------------------------------------------------
chapter_break(doc, "BAB 9", "Issues (Insiden dan Gangguan)")

h1(doc, "9.1  Mengajukan Issue")
numbered(doc, [
    "Buka Issues → Report new issue",
    "Pilih project yang terdampak",
    "Pilih kategori + prioritas (Low / Medium / High / Urgent)",
    "Isi judul dan deskripsi lengkap",
    "Pilih assignee — dropdown otomatis membatasi ke atasan langsung Anda (Supervisor)",
    "Klik Report",
])

h1(doc, "9.2  Alur Eskalasi Otomatis")
p(doc,
  "Bila assignee tidak merespons dalam batas SLA sesuai prioritas, sistem "
  "otomatis mengeskalasi ke jenjang berikutnya:")

table(doc,
      ["Prioritas", "SLA per Level"],
      [
          ["Urgent", "1 jam per level"],
          ["High", "2 jam per level"],
          ["Medium", "4 jam per level"],
          ["Low", "1 hari kerja per level"],
      ])

p(doc,
  "Tangga eskalasi: Supervisor → Manager On-site → Lead Operation Manager → "
  "Head of Operations. Perhitungan SLA menggunakan jam kerja (Senin–Jumat, "
  "08:00–17:00 WIB), akhir pekan dan hari libur di-skip.")


# ------------------------------------------------------------------
# BAB 10 — Modul: Timesheets
# ------------------------------------------------------------------
chapter_break(doc, "BAB 10", "Timesheets")

h1(doc, "10.1  Mengisi Timesheet Mingguan")
numbered(doc, [
    "Buka menu Timesheets — sistem menyiapkan draft mingguan otomatis",
    "Klik minggu yang akan diisi",
    "Isi jam kerja per hari per project (billable / non-billable)",
    "Klik Save untuk simpan draft",
    "Klik Submit untuk mengirim ke atasan (jatuh tempo setiap Jumat 15:00 WIB)",
])

h1(doc, "10.2  Approval Timesheet")
p(doc,
  "Approver otomatis adalah Manager On-site dari project yang Anda "
  "kerjakan. Bila Anda bekerja di beberapa project, seluruh PM terkait "
  "harus menyetujui sebelum status berubah menjadi Approved.")


# ------------------------------------------------------------------
# BAB 11 — Modul: Reports
# ------------------------------------------------------------------
chapter_break(doc, "BAB 11", "Reports (Laporan)")

h1(doc, "11.1  Jenis Laporan")
bullets(doc, [
    "Realisasi Anggaran per Project — perbandingan Planned vs Actual per MA",
    "Cash Advance Outstanding — daftar CA yang belum di-settle",
    "Expense per Kategori / Vendor — analitik pengeluaran",
    "Timesheet Utilisasi — beban kerja tim per project",
    "Issue SLA — persentase issue yang selesai dalam SLA",
])

h1(doc, "11.2  Ekspor")
bullets(doc, [
    "Ekspor CSV: tombol Export di setiap laporan",
    "Ekspor XLSX: klik tombol 'Copy to Sheets' untuk membuka di Google Sheets",
    "Cetak PDF: gunakan menu peramban → Print → Save as PDF (rekomendasi kertas A4 landscape)",
])


# ------------------------------------------------------------------
# BAB 12 — Panduan per Peran
# ------------------------------------------------------------------
chapter_break(doc, "BAB 12", "Panduan Cepat per Peran")

h1(doc, "12.1  Administrator")
bullets(doc, [
    "Kelola akun user di Settings → Users",
    "Konfigurasikan integrasi Telegram + Google Chat di Config.gs + Apps Script",
    "Jalankan seedPermissions setelah setiap perubahan matriks RBAC",
    "Tinjau AuditLogs setiap bulan",
])

h1(doc, "12.2  Head of Operations")
bullets(doc, [
    "Persetujuan puncak Budget, Budget Request, Expense > threshold",
    "PM Handover atas project strategis",
    "Konsumsi laporan strategis (Realisasi Anggaran, Issue SLA, Timesheet Utilisasi)",
])

h1(doc, "12.3  Lead Operation Manager")
bullets(doc, [
    "Mengawasi Manager On-site di seluruh project supervisinya",
    "Approval Cash Advance & Expense pada tier menengah",
    "Review settlement Field Ops CA",
    "Menangani eskalasi issue jenjang tiga",
])

h1(doc, "12.4  Manager On-site")
bullets(doc, [
    "Mengelola milestone, assignment, dan progres project harian",
    "Approval expense + cash advance pada tier pertama",
    "Persetujuan timesheet tim project",
    "Menangani eskalasi issue jenjang dua",
])

h1(doc, "12.5  Finance")
bullets(doc, [
    "Verifikasi ketersediaan MA sebelum menyetujui expense/CA",
    "Pencairan Cash Advance setelah approval lengkap",
    "Finalisasi settlement Field Ops CA (termasuk pencatatan pengembalian dana)",
    "Manajemen kas kecil (approve entry, rekonsiliasi)",
])

h1(doc, "12.6  Supervisor")
bullets(doc, [
    "Approval pertama Field Ops CA + review settlement",
    "Handling issue jenjang pertama (assignee awal Employee)",
    "Approval timesheet anggota tim (bila didelegasikan PM)",
])

h1(doc, "12.7  Employee")
bullets(doc, [
    "Mengajukan Pengajuan Operasional (Field Ops CA) untuk kunjungan lapangan",
    "Melakukan settlement dengan bukti nota + foto dalam 10 hari",
    "Melaporkan issue project dan mengisi timesheet mingguan",
])


path = save(doc, "3-User-Manual-Guide.docx")
print(f"[OK] Wrote: {path}")
