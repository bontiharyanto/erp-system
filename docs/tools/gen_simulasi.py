"""Generate Word file: 11. Simulasi Login & Identitas (Bahasa Indonesia).

Fokus dokumen: skenario simulasi end-to-end untuk memvalidasi perbaikan
identity mismatch (commit 4a0b6ac). Delapan skenario mengacu ke seed
data demo (SeedDemoData.seedAll) sehingga tester bisa langsung mengikuti
tanpa perlu menyiapkan data manual.

Konten mirroring docs/11-simulasi-login-identitas.md — jika markdown-nya
diperbarui, sinkronkan file ini juga.
"""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Simulasi Login & Identitas",
    subtitle="Skenario End-to-End untuk Regressi Bug Identity Mismatch",
    doc_type="Simulation & Validation Guide",
)


# ------------------------------------------------------------------
# BAB 1 — Ikhtisar Simulasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Ikhtisar Simulasi")

h1(doc, "1.1  Latar Belakang")
p(doc,
  "Pada awal Agustus 2026 ditemukan bug di produksi: pengguna yang login "
  "dengan email tertentu (contoh: fijri.wanadha@lintasarta.co.id) melihat "
  "nama pengguna lain (Riki Nugraha Nasution) di topbar dan sapaan "
  "dashboard. Investigasi menunjukkan bahwa baris User di sheet Users "
  "memiliki kolom employeeId yang salah link ke baris Employee milik "
  "orang lain — bukan hanya masalah kosmetik: session juga membawa "
  "employeeId yang salah, sehingga modul scoped-by-employee (Timesheet, "
  "Assignment, Issue) berpotensi menampilkan data karyawan lain.")

p(doc,
  "Perbaikan didorong via commit 4a0b6ac dengan tiga lapis pertahanan: "
  "(1) guard di _publicUserView yang menolak render nama Employee bila "
  "email-nya tidak cocok dengan User; (2) self-heal saat login yang "
  "membersihkan employeeId korup lalu mem-relink otomatis via email; "
  "(3) utility admin healUserEmployeeLinks untuk audit + fix massal. "
  "Dokumen ini menyediakan skenario simulasi untuk memvalidasi ketiga "
  "lapis tersebut.")

h1(doc, "1.2  Deployment yang Divalidasi")
table(doc,
      ["Item", "Nilai"],
      [
          ["Nama Web App", "LA ITPS ERP"],
          ["Script ID", "1f6UbRdz1FYSKAzuO7HschD9MA0jl6DtEShLNu-qoYodGO2xjLlg3BQWH"],
          ["Deployment ID",
           "AKfycbxFy89PkFwQcoNH51SRQIx7YKvg6MVUNl_tYGs2_-tnr7ToFZwPvJHJk2sRwXB03225vw"],
          ["Versi Deploy Minimum", "@27 (fix identity mismatch)"],
          ["Password Demo", "Demo1234!"],
      ])

h1(doc, "1.3  Sasaran Validasi")
bullets(doc, [
    "Nama & email di UI selalu sinkron dengan akun yang benar-benar login.",
    "Sistem tidak akan pernah menampilkan nama Employee lain meski data internal (Users.employeeId) korup.",
    "Fitur 'Sign in as different user' menghancurkan sesi lama sebelum autentikasi baru.",
    "Fungsi admin healUserEmployeeLinks memperbaiki data korup secara massal.",
    "Session yang tertinggal (browser bersama) tidak bocor ke user berikutnya.",
])


# ------------------------------------------------------------------
# BAB 2 — Peta Peran & Akun Demo
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Peta Peran & Akun Demo")

h1(doc, "2.1  Daftar Peran (Role Codes)")
p(doc,
  "Sistem ERP memiliki delapan peran internal + satu peran eksternal "
  "(Client Portal). Semua peran didefinisikan di src/00-config/Enums.gs "
  "sebagai ROLE_CODES dan dipetakan ke permission set di sheet "
  "PermissionsPerRole.")

table(doc,
      ["Role Code", "Nama Peran", "Ruang Lingkup Utama"],
      [
          ["ADMIN", "Administrator", "Manajemen user, roles, settings, seluruh modul."],
          ["DIRECTOR", "Head of Operations / Director", "Approval final Budget & Expense > threshold Director."],
          ["FINANCE", "Finance Manager", "Approval Finance, disbursement, payment, settlement."],
          ["PM", "Project Manager", "Manajemen project + assignment; approval PM di scope-nya."],
          ["OM", "Operation Manager", "Supervisi multi-project; approval OM."],
          ["SUPERVISOR", "Site Supervisor", "Field Ops approval tahap 1 + review settlement."],
          ["EMPLOYEE", "Employee / Field Engineer", "Pengajuan CA, laporan issue, timesheet."],
          ["CLIENT", "Client Portal user", "Akses portal (di luar scope simulasi ini)."],
      ])

h1(doc, "2.2  Akun Demo yang Dipakai Simulasi")
p(doc,
  "Delapan akun user demo dibuat oleh seedDemoUsers(). Masing-masing "
  "di-link ke satu baris Employee sesuai email. Password default: "
  "Demo1234!.")

table(doc,
      ["#", "Role", "Nama Lengkap", "Email Login", "Departemen", "Posisi"],
      [
          ["1", "DIRECTOR",   "Andi Wijaya",      "andi.wijaya@acme.example",     "EXEC",    "Director"],
          ["2", "FINANCE",    "Eka Pratiwi",      "eka.pratiwi@acme.example",     "FINANCE", "Finance Manager"],
          ["3", "PM",         "Budi Santoso",     "budi.santoso@acme.example",    "PM",      "Project Manager"],
          ["4", "PM",         "Citra Dewi",       "citra.dewi@acme.example",      "PM",      "Project Manager"],
          ["5", "OM",         "Deni Kurniawan",   "deni.kurniawan@acme.example",  "OPS",     "Operation Mgr"],
          ["6", "SUPERVISOR", "Fajar Nugroho",    "fajar.nugroho@acme.example",   "OPS",     "Supervisor"],
          ["7", "EMPLOYEE",   "Gita Rahayu",      "gita.rahayu@acme.example",     "ENG",     "Sr. Engineer"],
          ["8", "EMPLOYEE",   "Hendra Lesmana",   "hendra.lesmana@acme.example",  "ENG",     "Engineer"],
      ])

p(doc,
  "Akun ADMIN dibuat terpisah oleh installer (onInstall) dengan email "
  "yang dikonfigurasi di Config.SUPPORT_EMAIL (default: "
  "bontih.haryanto@gmail.com). Akun ini tidak di-link ke Employee "
  "karena bersifat operasional/administratif.")

h1(doc, "2.3  Karyawan Tanpa Akun User")
p(doc,
  "Empat karyawan berikut memiliki baris di sheet Employees tetapi "
  "tidak punya akun user demo. Dipakai untuk simulasi 'assignee tanpa "
  "akun' dan referensi RBAC scope-by-employee.")

table(doc,
      ["Nama", "Email", "Status Kepegawaian", "Catatan"],
      [
          ["Ika Purnamasari",  "ika.purnamasari@acme.example",  "Permanent", "Assignee Developer di MediCare Portal"],
          ["Joko Prasetyo",    "joko.prasetyo@acme.example",    "Permanent", "QA di Core Banking Migration"],
          ["Kartika Sari",     "kartika.sari@acme.example",     "Contract",  "UI Designer, kontrak berakhir 2026-08-31"],
          ["Lestari Ayu",      "lestari.ayu@acme.example",      "Probation", "Junior Engineer, resource pool"],
      ])


# ------------------------------------------------------------------
# BAB 3 — Prasyarat Simulasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Prasyarat Simulasi")

h1(doc, "3.1  Data & Deployment")
numbered(doc, [
    "Buka Apps Script editor project ERP → dropdown fungsi pilih seedDemoData → Run. Populasi lengkap employees, clients, projects, users, notifikasi.",
    "Konfirmasi di Apps Script editor: clasp deployments menampilkan deployment web app aktif @27 atau lebih baru.",
    "URL simulasi (Web App): https://script.google.com/macros/s/AKfycbxFy89PkFwQcoNH51SRQIx7YKvg6MVUNl_tYGs2_-tnr7ToFZwPvJHJk2sRwXB03225vw/exec",
    "Siapkan Chrome Incognito atau profil terpisah untuk isolasi localStorage antar tester.",
    "Simpan kredensial admin (SUPPORT_EMAIL + password) untuk skenario healing di Bab 5.",
])

callout(doc, "warning", "Gunakan Lingkungan UAT / Sandbox",
  "Skenario 4 dan 5 dengan sengaja merusak data (mengubah kolom employeeId "
  "dan email di sheet Employees) untuk memvalidasi guard. Jangan pernah "
  "menjalankan simulasi ini di spreadsheet produksi — gunakan salinan "
  "UAT / sandbox. Setelah simulasi selesai, ikuti langkah rollback di "
  "Bab 6.")

h1(doc, "3.2  Perangkat Tester")
bullets(doc, [
    "Chrome / Edge versi terbaru di desktop.",
    "Akses ke Apps Script editor (butuh untuk Skenario 6 — healUserEmployeeLinks).",
    "Akses read/write ke Google Sheet yang menjadi database ERP (butuh untuk merusak & memulihkan data pada Skenario 4-5).",
    "Kredensial demo (Demo1234!) atau reset password lewat #/forgot bila password sudah diganti.",
])


# ------------------------------------------------------------------
# BAB 4 — Skenario Simulasi Inti
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Skenario Simulasi Inti")


# ---------- Skenario 1 ----------
h1(doc, "4.1  Skenario 1 — Login Baru (Happy Path)")
p(doc, "Tujuan: Memastikan nama & email di topbar dan dropdown identik dengan akun yang login.")
table(doc,
      ["Field", "Isi"],
      [
          ["Precondition", "localStorage kosong (buka Chrome Incognito)."],
          ["User", "Fajar Nugroho (SUPERVISOR)."],
          ["Langkah",
           "1) Buka URL simulasi.\n"
           "2) Login dengan fajar.nugroho@acme.example / Demo1234!.\n"
           "3) Amati topbar kanan atas.\n"
           "4) Klik chip user → buka dropdown."],
          ["Hasil Diharapkan",
           "• Topbar chip: 'Fajar Nugroho' + badge 'Supervisor'.\n"
           "• Dashboard header: 'Welcome back, Fajar Nugroho.'\n"
           "• Dropdown 'Signed in as': Fajar Nugroho · fajar.nugroho@acme.example.\n"
           "• Menu 'Sign in as different user' muncul di atas 'Sign out'.\n"
           "• Tidak ada banner peringatan link rusak."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot (a) dashboard, (b) dropdown terbuka. Lampirkan di folder bukti."],
      ])


# ---------- Skenario 2 ----------
h1(doc, "4.2  Skenario 2 — Switch Account via Dropdown")
p(doc,
  "Tujuan: Memastikan sesi lama benar-benar hancur saat berpindah user, "
  "bukan sekadar overlay UI.")
table(doc,
      ["Field", "Isi"],
      [
          ["Precondition", "Selesai Skenario 1 — masih login sebagai Fajar."],
          ["User", "Fajar Nugroho → Citra Dewi (PM)."],
          ["Langkah",
           "1) Klik chip user → 'Sign in as different user'.\n"
           "2) Amati redirect ke #/login.\n"
           "3) Perhatikan banner kuning 'Currently signed in as …' — seharusnya sudah hilang karena logout tuntas.\n"
           "4) Isi citra.dewi@acme.example / Demo1234! → Sign in.\n"
           "5) Amati toast dan topbar."],
          ["Hasil Diharapkan",
           "• Redirect ke #/login disertai toast 'Signed out. Please sign in with the new account.'.\n"
           "• Banner 'Currently signed in as' TIDAK muncul (sesi sudah bersih).\n"
           "• Setelah login: toast 'Switched to Citra Dewi · Project Manager'.\n"
           "• Topbar: 'Citra Dewi' + badge 'Project Manager'.\n"
           "• Modul yang muncul sesuai permission PM (Projects, Approvals, dsb)."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot dropdown Citra + Approval Inbox berisi antrian PM."],
      ])


# ---------- Skenario 3 ----------
h1(doc, "4.3  Skenario 3 — Continue vs Switch dari Halaman Login")
p(doc,
  "Tujuan: Memastikan banner 'Currently signed in as' hanya muncul kalau "
  "sesi masih valid, dan tombol 'Continue' tidak mengubah identity.")
table(doc,
      ["Field", "Isi"],
      [
          ["Precondition", "Login sebagai Budi Santoso (PM). Buka tab baru di window yang sama."],
          ["Langkah",
           "1) Di tab baru, ubah URL ke .../exec#/login.\n"
           "2) Amati banner kuning muncul: 'Currently signed in as Budi Santoso · budi.santoso@acme.example'.\n"
           "3) Klik 'Continue as this user'.\n"
           "4) Kembali ke dashboard."],
          ["Hasil Diharapkan",
           "• Banner muncul dengan nama & email Budi (bukan default).\n"
           "• Klik 'Continue' mengarah ke #/dashboard tanpa re-authentication.\n"
           "• Identity di topbar tetap Budi Santoso — tidak ada race condition."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot banner + dashboard."],
      ])


# ---------- Skenario 4 ----------
h1(doc, "4.4  Skenario 4 — Guard User↔Employee Mismatch (Regression Utama)")
p(doc,
  "Tujuan: Regression untuk bug 'Fijri tapi topbar Riki'. Kita sengaja "
  "merusak link untuk memastikan guard baru bekerja.")

callout(doc, "danger", "Sengaja Merusak Data",
  "Skenario ini menuntut Anda mengubah kolom employeeId di sheet Users. "
  "Pastikan Anda sudah mencatat nilai lama, atau jalankan di lingkungan "
  "UAT / sandbox. Bab 6 menyediakan langkah rollback.")

table(doc,
      ["Field", "Isi"],
      [
          ["Precondition", "Baris user Gita (gita.rahayu@acme.example) yang benar terlink ke Employee Gita."],
          ["Persiapan (data corruption manual)",
           "1) Buka spreadsheet ERP.\n"
           "2) Sheet 'Users' → cari row Gita.\n"
           "3) Salin employeeId 'Deni Kurniawan' dari sheet 'Employees' ke kolom employeeId row Gita (menimpa nilai lama).\n"
           "4) Simpan. Cache akan invalidate saat login berikutnya."],
          ["Langkah",
           "1) Login sebagai gita.rahayu@acme.example / Demo1234!.\n"
           "2) Amati topbar & dropdown.\n"
           "3) Buka Apps Script Executions log."],
          ["Hasil Diharapkan (setelah fix)",
           "• Server auto-heal: sesaat setelah verifikasi password, Users.employeeId Gita di-clear (email Deni tidak cocok dengan email Gita).\n"
           "• _autoLinkEmployeeByEmail menjalankan lookup ulang → dapat Employee Gita → relink otomatis.\n"
           "• Topbar: 'Gita Rahayu' (BUKAN 'Deni Kurniawan').\n"
           "• Dropdown: nama Gita, email Gita.\n"
           "• Log Executions: entry auth.login.employee_link_corrupt DAN auth.autolink.success.\n"
           "• Banner peringatan tidak muncul (sudah otomatis sembuh)."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot dashboard Gita + baris Executions log dengan kedua entry di atas."],
      ])


# ---------- Skenario 5 ----------
h1(doc, "4.5  Skenario 5 — Guard Tanpa Kandidat Auto-relink")
p(doc,
  "Tujuan: Jika ada mismatch tapi tidak ada Employee dengan email yang "
  "cocok, sistem harus tetap menampilkan nama aman (email prefix) dan "
  "menampilkan banner warning kuning di dropdown.")

table(doc,
      ["Field", "Isi"],
      [
          ["Precondition", "Buat kondisi buatan berikut secara manual."],
          ["Persiapan",
           "1) Sheet 'Employees' → temukan row Hendra Lesmana → kosongkan kolom email (simpan).\n"
           "2) Sheet 'Users' → row Hendra, ubah employeeId ke employeeId milik Kartika Sari (Employee lain).\n"
           "3) Simpan."],
          ["Langkah",
           "1) Login sebagai hendra.lesmana@acme.example / Demo1234!.\n"
           "2) Cek topbar + dropdown.\n"
           "3) Buka modul Timesheet 'My timesheet'."],
          ["Hasil Diharapkan",
           "• Login sukses.\n"
           "• Server: _publicUserView mendeteksi email Hendra tidak cocok dengan email Kartika → drop link → response berisi employeeLinkOk: false, employeeId: null, displayName: 'hendra.lesmana'.\n"
           "• Auto-relink gagal (email Hendra kosong di Employees) → sesi berjalan dengan employeeId = null.\n"
           "• Topbar chip: 'hendra.lesmana' (bagian sebelum @, bukan 'Kartika Sari').\n"
           "• Dropdown menampilkan banner kuning 'Your user record is linked to the wrong employee row…'.\n"
           "• Timesheet 'My timesheet' kosong (BUKAN menampilkan timesheet Kartika)."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot dropdown menampilkan banner warning + Timesheet page kosong."],
      ])


# ---------- Skenario 6 ----------
h1(doc, "4.6  Skenario 6 — Heal Utility Massal (Break-Glass Admin)")
p(doc,
  "Tujuan: Memvalidasi bahwa admin bisa memperbaiki semua mismatch "
  "dalam satu klik lewat fungsi healUserEmployeeLinks di Apps Script "
  "editor.")

table(doc,
      ["Field", "Isi"],
      [
          ["Precondition",
           "Selesai Skenario 5 — Hendra masih dalam kondisi link rusak. "
           "Pulihkan email Hendra di sheet Employees dulu (Skenario 5 "
           "mengosongkan email untuk demo)."],
          ["Langkah",
           "1) Kembalikan email Hendra di sheet Employees ke hendra.lesmana@acme.example. Simpan.\n"
           "2) Buka Apps Script editor.\n"
           "3) Dropdown fungsi → pilih healUserEmployeeLinks → Run.\n"
           "4) Buka panel 'Execution log' di bawah.\n"
           "5) Login ulang sebagai Hendra."],
          ["Hasil Diharapkan",
           "• Executions log mencetak JSON report: { checked, ok, relinked, cleared, missing, skipped, details[] }.\n"
           "• Sheet AuditLogs dapat 1 row UPDATE / USER baru dengan reason 'heal_email_mismatch'.\n"
           "• Login ulang sebagai Hendra → topbar 'Hendra Lesmana' + banner warning hilang."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot Executions log berisi JSON report + dashboard Hendra pasca heal."],
      ])

h3(doc, "Contoh JSON Report")
code(doc,
  "{\n"
  "  \"checked\": 8,\n"
  "  \"ok\": 7,\n"
  "  \"relinked\": 1,\n"
  "  \"cleared\": 0,\n"
  "  \"missing\": 0,\n"
  "  \"skipped\": 0,\n"
  "  \"details\": [\n"
  "    {\n"
  "      \"userId\": \"USR-...\",\n"
  "      \"email\": \"hendra.lesmana@acme.example\",\n"
  "      \"action\": \"relinked\",\n"
  "      \"previousEmployeeId\": \"EMP-kartika-...\",\n"
  "      \"previousEmployeeEmail\": \"kartika.sari@acme.example\",\n"
  "      \"newEmployeeId\": \"EMP-hendra-...\"\n"
  "    }\n"
  "  ]\n"
  "}")

h3(doc, "Interpretasi Field Report")
table(doc,
      ["Field", "Arti"],
      [
          ["ok",       "Link sudah benar, tidak diapa-apakan."],
          ["relinked", "Link salah → auto-relink ke Employee yang emailnya cocok."],
          ["cleared",  "Link salah tetapi tidak ada Employee dengan email match → employeeId di-kosongkan, akan auto-link lagi saat login berikutnya (setelah baris Employee-nya ada)."],
          ["missing",  "employeeId menunjuk ke Employee yang sudah dihapus → di-clear."],
          ["skipped",  "User belum punya employeeId sama sekali (biasanya admin/system user)."],
      ])


# ---------- Skenario 7 ----------
h1(doc, "4.7  Skenario 7 — RBAC Smoke Test per Peran")
p(doc,
  "Tujuan: Verifikasi cepat bahwa setiap role membuka menu yang benar. "
  "Ini bukan uji RBAC lengkap (lihat docs/panduan-role-rbac.md untuk "
  "matriks penuh), hanya smoke-test identitas.")

p(doc, "Prosedur: Untuk masing-masing baris di bawah — logout → login → cek sidebar → catat OK / N.G.")

table(doc,
      ["Login sebagai", "Role", "Menu wajib muncul", "Menu wajib TIDAK muncul", "Status"],
      [
          ["bontih.haryanto@gmail.com",   "ADMIN",      "Settings, Users management, semua modul", "—", "☐"],
          ["andi.wijaya@acme.example",    "DIRECTOR",   "Approvals, Reports, Dashboards ringkas",   "Users management", "☐"],
          ["eka.pratiwi@acme.example",    "FINANCE",    "Approvals (Finance queue), Budgets, Petty Cash", "Settings", "☐"],
          ["budi.santoso@acme.example",   "PM",         "Projects, Assignments, Approvals (PM queue), Issues", "Settings, Reports non-project", "☐"],
          ["deni.kurniawan@acme.example", "OM",         "Assignments, Issues, Petty Cash pantau",   "Approvals Finance", "☐"],
          ["fajar.nugroho@acme.example",  "SUPERVISOR", "Timesheet, Petty Cash Site, Field Ops CA form", "Budgets full", "☐"],
          ["gita.rahayu@acme.example",    "EMPLOYEE",   "Assignments (baca), Timesheet, Cash Advances milik dia", "Semua modul admin", "☐"],
      ])


# ---------- Skenario 8 ----------
h1(doc, "4.8  Skenario 8 — Session Bocor di Browser Bersama")
p(doc,
  "Tujuan: Skenario yang menirukan situasi produksi (2 orang gantian "
  "pakai laptop yang sama) dan memastikan tidak ada 'leftover session' "
  "yang menyesatkan.")

table(doc,
      ["Field", "Isi"],
      [
          ["Precondition",
           "Chrome window biasa (bukan Incognito). Login sebagai Budi "
           "Santoso. Tutup tab tanpa logout (simulasi user pertama pergi "
           "buru-buru)."],
          ["Langkah",
           "1) Buka tab baru → URL yang sama.\n"
           "2) Amati: karena token masih valid, aplikasi otomatis mengarah ke #/dashboard dengan identity Budi.\n"
           "3) Klik chip user → 'Sign in as different user'.\n"
           "4) Login sebagai Citra Dewi.\n"
           "5) Kembali ke tab lama yang masih terbuka dan interaksi dengan modul apa saja."],
          ["Hasil Diharapkan",
           "• Sesi Budi di-destroy di server (audit log LOGOUT).\n"
           "• Token baru untuk Citra dibuat; localStorage diganti bersih tanpa merger.\n"
           "• Topbar berpindah ke Citra tanpa reload halaman penuh.\n"
           "• Tab lama: API pertama yang di-call mengembalikan AuthError('Session is stale.') → client menghapus lokal state dan bounce ke #/login."],
          ["Hasil Aktual", "________________________________________"],
          ["Status", "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
          ["Bukti", "Screenshot audit log ada 2 entry (LOGOUT Budi + LOGIN Citra) + tab lama bounce ke login."],
      ])


# ------------------------------------------------------------------
# BAB 5 — Checklist Ringkas Tester
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Checklist Ringkas Tester")

h1(doc, "5.1  Checklist Eksekusi")
p(doc, "Centang saat lulus. Bila FAIL, buat bug report mengacu ke Bab 7 dokumen UAT End-to-End.")

table(doc,
      ["#", "Skenario", "Status", "Catatan Singkat"],
      [
          ["S1", "Happy path login (Fajar) — nama + role benar",                     "☐ PASS  ☐ FAIL", "________________"],
          ["S2", "Switch account via dropdown — sesi lama benar-benar destroy",      "☐ PASS  ☐ FAIL", "________________"],
          ["S3", "Continue vs switch di #/login — banner muncul; Continue tidak reset", "☐ PASS  ☐ FAIL", "________________"],
          ["S4", "Mismatch buatan (Gita → Deni) — auto-heal saat login",             "☐ PASS  ☐ FAIL", "________________"],
          ["S5", "Mismatch tanpa kandidat relink — banner warning + fallback name",  "☐ PASS  ☐ FAIL", "________________"],
          ["S6", "healUserEmployeeLinks mengembalikan Hendra ke Employee-nya",       "☐ PASS  ☐ FAIL", "________________"],
          ["S7", "RBAC per role (7 baris) — sidebar sesuai role code",               "☐ PASS  ☐ FAIL", "________________"],
          ["S8", "Session bocor di browser bersama — tidak ada residu identity",     "☐ PASS  ☐ FAIL", "________________"],
      ])

h1(doc, "5.2  Ringkasan Hasil")
table(doc,
      ["Metrik", "Nilai"],
      [
          ["Total skenario", "8"],
          ["PASS", "________"],
          ["FAIL", "________"],
          ["BLOCKED", "________"],
          ["SKIPPED", "________"],
          ["Persentase PASS", "________ %"],
          ["Nama Tester", "________________"],
          ["Tanggal Uji", "________________"],
          ["Tanda Tangan", "________________"],
      ])


# ------------------------------------------------------------------
# BAB 6 — Rollback & Cleanup
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Rollback & Cleanup")

h1(doc, "6.1  Kembalikan Data yang Sengaja Dirusak")
numbered(doc, [
    "Sheet Users: pastikan employeeId masing-masing user cocok kembali. Jalankan healUserEmployeeLinks sekali lagi jika ragu — akan meng-audit + fix seluruh row.",
    "Sheet Employees: pastikan kolom email Hendra terisi kembali dengan 'hendra.lesmana@acme.example'.",
    "Reset password demo (opsional) via #/forgot atau Users.updatePassword bila khawatir Demo1234! bocor di lingkungan lebih terbuka.",
    "Bila simulasi menghasilkan record dummy (timesheet entries, cash advances, dsb) yang tidak diinginkan, gunakan fungsi cleanup masing-masing service atau delete row langsung di sheet (semua record menggunakan soft-delete via isDeleted).",
])

h1(doc, "6.2  Verifikasi Kondisi Bersih")
bullets(doc, [
    "Login sebagai Fajar (Skenario 1) sekali lagi — hasilnya harus tetap PASS.",
    "healUserEmployeeLinks report menampilkan checked = ok (tidak ada relinked / cleared / missing).",
    "AuditLogs tidak menunjukkan entry baru selain yang dihasilkan proses cleanup.",
])

callout(doc, "note", "Simpan Bukti Audit",
  "Simpan hasil healUserEmployeeLinks (JSON report) + screenshot "
  "seluruh skenario di folder bukti sesuai kebijakan retensi audit "
  "internal. Bila terjadi insiden serupa di kemudian hari, dokumen "
  "ini dan buktinya menjadi baseline verifikasi.")


# ------------------------------------------------------------------
# BAB 7 — Rujukan
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Rujukan Teknis")

h1(doc, "7.1  Dokumen Terkait")
table(doc,
      ["Dokumen", "Lokasi", "Kegunaan"],
      [
          ["Markdown sumber",                    "docs/11-simulasi-login-identitas.md", "Versi Markdown dari dokumen ini; sumber kebenaran."],
          ["RBAC lengkap",                       "docs/panduan-role-rbac.md",           "Matriks permission per role."],
          ["UAT End-to-End",                     "docs/word/7-UAT-End-to-End.docx",     "Skenario fitur non-auth."],
          ["Skema database",                     "docs/02-database-and-relationships.md", "Detail tabel Users + Employees + relasi employeeId."],
      ])

h1(doc, "7.2  Kode Kunci")
table(doc,
      ["File", "Fungsi", "Peran"],
      [
          ["src/04-services/AuthService.gs", "_publicUserView",           "Guard email match; expose employeeLinkOk."],
          ["src/04-services/AuthService.gs", "_autoLinkEmployeeByEmail",  "Link User ↔ Employee saat pertama kali login."],
          ["src/04-services/AuthService.gs", "login",                     "Self-heal saat login jika mismatch terdeteksi."],
          ["src/04-services/AuthService.gs", "healUserEmployeeLinks",     "Utility admin one-shot untuk audit + fix massal."],
          ["src/ui/layouts/Navbar.html",     "erp-user-menu-link-warning", "Banner warning di dropdown."],
          ["src/ui/assets/app.js.html",      "applyRoleAffordances",      "Populasi dropdown + fallback nama defensif."],
      ])

h1(doc, "7.3  Commit yang Divalidasi")
table(doc,
      ["Commit SHA", "Judul", "Konteks"],
      [
          ["c99dcad", "fix(auth): cegah salah-identitas dari sesi tersimpan di browser bersama", "Baseline — banner switch-account + destroy session lama."],
          ["4a0b6ac", "fix(auth): jangan render nama Employee saat email tidak cocok dengan User", "Fokus dokumen ini — guard email match + heal utility."],
          ["a7bd707", "docs(simulasi): tambahkan skenario simulasi login & identitas", "Markdown yang menjadi sumber dokumen Word ini."],
      ])


path = save(doc, "11-Simulasi-Login-Identitas.docx")
print(f"[OK] Wrote: {path}")
