# Simulasi Login & Identity — Skenario End-to-End

**Versi:** 1.0  
**Tanggal:** 2026-08-03  
**Konteks:** Pasca fix `fix(auth): jangan render nama Employee saat email tidak cocok dengan User` (commit `4a0b6ac`).  
**Deployment yang diuji:** Web App `AKfycbxFy89PkFwQcoNH51SRQIx7YKvg6MVUNl_tYGs2_-tnr7ToFZwPvJHJk2sRwXB03225vw` @27.

Dokumen ini menyediakan skenario simulasi lengkap untuk memvalidasi bahwa:

1. Nama & email di UI selalu **sinkron** dengan akun yang benar-benar login.
2. Sistem tidak akan pernah **menampilkan nama karyawan lain** meski data internal (`Users.employeeId`) salah link.
3. Fitur **"Sign in as different user"** menghancurkan sesi lama sebelum autentikasi baru.
4. Fungsi admin **`healUserEmployeeLinks`** memperbaiki data korup secara massal.

Semua peran & karyawan mengacu pada seed demo (`seedDemoData()` di `SeedDemoData.gs`). Password demo: **`Demo1234!`**.

---

## 1. Peta Peran, User, dan Karyawan

Delapan akun user demo dibuat oleh `seedDemoUsers()`. Masing-masing di-link ke satu baris Employee sesuai email.

| # | Role Code    | Nama Lengkap (Employee)     | Email (User & Employee)              | Departemen | Posisi          |
|---|--------------|-----------------------------|--------------------------------------|-----------|-----------------|
| 1 | `DIRECTOR`   | Andi Wijaya                 | `andi.wijaya@acme.example`           | EXEC      | Director        |
| 2 | `FINANCE`    | Eka Pratiwi                 | `eka.pratiwi@acme.example`           | FINANCE   | Finance Manager |
| 3 | `PM`         | Budi Santoso                | `budi.santoso@acme.example`          | PM        | Project Manager |
| 4 | `PM`         | Citra Dewi                  | `citra.dewi@acme.example`            | PM        | Project Manager |
| 5 | `OM`         | Deni Kurniawan              | `deni.kurniawan@acme.example`        | OPS       | Operation Mgr   |
| 6 | `SUPERVISOR` | Fajar Nugroho               | `fajar.nugroho@acme.example`         | OPS       | Supervisor      |
| 7 | `EMPLOYEE`   | Gita Rahayu                 | `gita.rahayu@acme.example`           | ENG       | Sr. Engineer    |
| 8 | `EMPLOYEE`   | Hendra Lesmana              | `hendra.lesmana@acme.example`        | ENG       | Engineer        |

Akun **`ADMIN`** dibuat terpisah oleh installer (`onInstall`) dengan email:

- **`bontih.haryanto@gmail.com`** — Administrator (tidak terikat ke Employee)

Empat karyawan lain yang **tidak** memiliki akun user (tapi ada di database Employee) — dipakai untuk simulasi "assignee tanpa akun":

| Nama              | Email                             | Status Kepegawaian |
|-------------------|-----------------------------------|--------------------|
| Ika Purnamasari   | `ika.purnamasari@acme.example`    | Permanent          |
| Joko Prasetyo     | `joko.prasetyo@acme.example`      | Permanent          |
| Kartika Sari      | `kartika.sari@acme.example`       | Contract           |
| Lestari Ayu       | `lestari.ayu@acme.example`        | Probation          |

---

## 2. Prasyarat Simulasi

Sebelum menjalankan skenario di bawah, pastikan:

1. **Data demo sudah di-seed.** Di Apps Script editor:
   - Pilih fungsi `seedDemoData` → **Run** — populasi lengkap employees, clients, projects, users, dsb.
2. **Deployment web app aktif.** Log `clasp deployments`, konfirmasi ID di atas @27 (atau lebih baru).
3. **URL simulasi.** `https://script.google.com/macros/s/AKfycbxFy89PkFwQcoNH51SRQIx7YKvg6MVUNl_tYGs2_-tnr7ToFZwPvJHJk2sRwXB03225vw/exec`
4. **Browser tester.** Gunakan Chrome Incognito atau profil terpisah untuk isolasi `localStorage` antar tester.
5. **Password default:** `Demo1234!` untuk semua akun demo.

---

## 3. Skenario Simulasi

Setiap skenario punya kolom **Precondition · Steps · Expected · Bukti Verifikasi**. Isi kolom "Aktual" saat eksekusi + attach screenshot kalau perlu.

### Skenario 1 — Login Baru (Happy Path)

**Tujuan:** Memastikan nama & email di topbar dan dropdown identik dengan akun yang login.

| Field | Isi |
|-------|-----|
| **Precondition** | `localStorage` kosong (Incognito). |
| **User** | Fajar Nugroho (`SUPERVISOR`). |
| **Steps** | 1. Buka URL simulasi.<br>2. Login dengan `fajar.nugroho@acme.example` / `Demo1234!`.<br>3. Amati topbar kanan atas.<br>4. Klik chip user → buka dropdown. |
| **Expected** | • Topbar chip menampilkan **"Fajar Nugroho"** + badge **"Supervisor"**.<br>• Dashboard header: **"Welcome back, Fajar Nugroho."**<br>• Dropdown "Signed in as": **Fajar Nugroho** · `fajar.nugroho@acme.example`.<br>• Menu "Sign in as different user" muncul di atas "Sign out".<br>• **Tidak ada** banner peringatan link rusak. |
| **Bukti** | Screenshot: (a) dashboard, (b) dropdown terbuka. |

### Skenario 2 — Switch Account via Dropdown

**Tujuan:** Memastikan sesi lama benar-benar hancur saat berpindah user, bukan sekadar overlay UI.

| Field | Isi |
|-------|-----|
| **Precondition** | Selesai Skenario 1 — masih login sebagai Fajar. |
| **User** | Fajar Nugroho → Citra Dewi (`PM`). |
| **Steps** | 1. Klik chip user → **"Sign in as different user"**.<br>2. Amati redirect ke `#/login`.<br>3. Perhatikan banner kuning **"Currently signed in as …"** — seharusnya sudah hilang karena logout tuntas.<br>4. Isi `citra.dewi@acme.example` / `Demo1234!` → **Sign in**.<br>5. Toast dan topbar. |
| **Expected** | • Redirect ke `#/login` disertai toast "Signed out. Please sign in with the new account.".<br>• Banner "Currently signed in as" **tidak muncul** (sesi sudah bersih).<br>• Setelah login: toast **"Switched to Citra Dewi · Project Manager"**.<br>• Topbar: **"Citra Dewi"** + badge **"Project Manager"**.<br>• Modul yang muncul sesuai permission PM (Projects, Approvals, dsb). |
| **Bukti** | Screenshot dropdown Citra + Approval Inbox berisi antrian PM. |

### Skenario 3 — Continue vs Switch dari Halaman Login

**Tujuan:** Memastikan banner "Currently signed in as" hanya muncul kalau sesi masih valid, dan tombol "Continue" tidak mengubah identity.

| Field | Isi |
|-------|-----|
| **Precondition** | Login sebagai Budi Santoso (`PM`). Buka tab baru di window yang sama. |
| **Steps** | 1. Di tab baru, ubah URL ke `.../exec#/login`.<br>2. Amati banner kuning muncul: **"Currently signed in as Budi Santoso · budi.santoso@acme.example"**.<br>3. Klik **"Continue as this user"**.<br>4. Kembali ke dashboard. |
| **Expected** | • Banner muncul dengan nama & email Budi (bukan default).<br>• Klik "Continue" mengarah ke `#/dashboard` **tanpa** re-authentication.<br>• Identity di topbar tetap **Budi Santoso** — tidak ada race condition. |
| **Bukti** | Screenshot banner + dashboard. |

### Skenario 4 — Guard Baris User↔Employee Mismatch (data korup buatan)

**Tujuan:** Ini regression untuk bug "Fijri tapi topbar Riki". Kita **sengaja** merusak link untuk memastikan guard baru bekerja.

| Field | Isi |
|-------|-----|
| **Precondition** | Sudah punya user Gita (`gita.rahayu@acme.example`) yang benar-benar terlink ke Employee Gita. |
| **Persiapan (data corruption manual)** | 1. Buka spreadsheet ERP.<br>2. Sheet **Users** → cari row Gita.<br>3. Salin `employeeId` **Deni Kurniawan** dari sheet **Employees** ke kolom `employeeId` row Gita (menimpa nilai lama).<br>4. Simpan. Cache akan invalidate saat login berikutnya. |
| **Steps** | 1. Login sebagai `gita.rahayu@acme.example` / `Demo1234!`.<br>2. Amati topbar & dropdown. |
| **Expected (setelah fix)** | • Server auto-heal: sesaat setelah verifikasi password, `Users.employeeId` Gita di-clear (email Deni tidak cocok dengan email Gita).<br>• `_autoLinkEmployeeByEmail` menjalankan lookup ulang → dapat Employee Gita → relink otomatis.<br>• Topbar: **"Gita Rahayu"** (BUKAN "Deni Kurniawan").<br>• Dropdown: nama Gita, email Gita.<br>• Log Executions: `auth.login.employee_link_corrupt` + `auth.autolink.success`.<br>• Banner peringatan **tidak muncul** karena sudah otomatis sembuh. |
| **Bukti** | Screenshot dashboard Gita + baris Executions log dengan kedua entry di atas. |

### Skenario 5 — Guard Tanpa Kandidat Auto-relink

**Tujuan:** Jika ada mismatch tapi tidak ada Employee dengan email yang cocok, sistem harus tetap menampilkan nama aman (email prefix) dan menampilkan **banner warning kuning** di dropdown.

| Field | Isi |
|-------|-----|
| **Precondition** | Buat kondisi buatan berikut secara manual. |
| **Persiapan** | 1. Sheet **Employees** → temukan row Hendra Lesmana → kosongkan kolom `email` (simpan).<br>2. Sheet **Users** → row Hendra tetap punya `employeeId` menunjuk ke row Hendra, **tetapi** ubah `employeeId` di sheet Users ke `employeeId` milik **Kartika Sari** (Employee lain).<br>3. Simpan. |
| **Steps** | 1. Login sebagai `hendra.lesmana@acme.example` / `Demo1234!`.<br>2. Cek topbar + dropdown. |
| **Expected** | • Login sukses.<br>• Server: `_publicUserView` mendeteksi email Hendra (`hendra.lesmana@acme.example`) tidak cocok dengan email Kartika (`kartika.sari@acme.example`) → drop link → response berisi `employeeLinkOk: false`, `employeeId: null`, `displayName: "hendra.lesmana"`.<br>• Login flow: karena tidak ada Employee dengan email `hendra.lesmana@acme.example` (kosong di Employees), auto-relink gagal → sesi berjalan dengan `employeeId = null`.<br>• Topbar chip: **"hendra.lesmana"** (bagian sebelum `@`, bukan "Kartika Sari").<br>• Dropdown menampilkan banner **kuning** dengan pesan "Your user record is linked to the wrong employee row…".<br>• Modul-modul scope-by-employee (Timesheet "My timesheet", Assignment "My assignments") tetap dapat diakses tetapi hasilnya kosong karena `employeeId = null` — **tidak** bocor ke data Kartika. |
| **Bukti** | Screenshot dropdown menampilkan banner warning + Timesheet page kosong. |

### Skenario 6 — Fungsi `healUserEmployeeLinks` (Break-Glass Admin)

**Tujuan:** Memvalidasi bahwa admin bisa memperbaiki semua mismatch dalam satu klik.

| Field | Isi |
|-------|-----|
| **Precondition** | Selesai Skenario 5 — Hendra masih dalam kondisi link rusak. Pulihkan email Hendra di sheet Employees dulu (Skenario 5 mengosongkan email untuk demo). |
| **Steps** | 1. Kembalikan `email` Hendra di sheet Employees ke `hendra.lesmana@acme.example`. Simpan.<br>2. Buka Apps Script editor.<br>3. Dropdown fungsi → pilih **`healUserEmployeeLinks`** → **Run**.<br>4. Buka panel **Execution log** di bawah. |
| **Expected** | • Executions log mencetak JSON report seperti:<br>`{ "checked": 8, "ok": 7, "relinked": 1, "cleared": 0, "missing": 0, "skipped": 0, "details": [ { "userId": "USR-...", "email": "hendra.lesmana@acme.example", "action": "relinked", "previousEmployeeId": "EMP-kartika...", "previousEmployeeEmail": "kartika.sari@acme.example", "newEmployeeId": "EMP-hendra..." } ] }`.<br>• Sheet **AuditLogs** dapat satu row `UPDATE / USER` baru dengan reason `heal_email_mismatch`.<br>• Login ulang sebagai Hendra → topbar **"Hendra Lesmana"** + banner warning **hilang**. |
| **Bukti** | Screenshot Executions log berisi JSON report + dashboard Hendra pasca heal. |

### Skenario 7 — RBAC Cepat (Sanity Check Setiap Peran)

**Tujuan:** Verifikasi cepat bahwa setiap role membuka menu yang benar. Ini bukan uji RBAC lengkap (lihat `docs/panduan-role-rbac.md`), hanya smoke-test identitas.

| Login sebagai              | Role       | Menu wajib muncul                                      | Menu wajib TIDAK muncul                     |
|---------------------------|------------|--------------------------------------------------------|---------------------------------------------|
| `bontih.haryanto@gmail.com` | ADMIN     | Settings, Users management, semua modul                | —                                            |
| `andi.wijaya@acme.example`  | DIRECTOR  | Approvals, Reports, Dashboards ringkas                | Users management                             |
| `eka.pratiwi@acme.example`  | FINANCE   | Approvals (Finance queue), Budgets, Petty Cash        | Settings                                     |
| `budi.santoso@acme.example` | PM        | Projects, Assignments, Approvals (PM queue), Issues   | Settings, Reports (kecuali yang milik proyek)|
| `deni.kurniawan@acme.example`| OM       | Assignments, Issues, Petty Cash pantau                | Approvals Finance, Change password Users     |
| `fajar.nugroho@acme.example`| SUPERVISOR| Timesheet, Petty Cash Site, Field Ops (CA form)      | Budgets full                                 |
| `gita.rahayu@acme.example`  | EMPLOYEE  | Assignments (baca), Timesheet, Cash Advances milik dia| Semua modul admin                            |

**Prosedur cepat:** Untuk masing-masing baris di atas — logout → login → cek sidebar → catat OK / N.G.

### Skenario 8 — Simulasi "Session Bocor" via Browser Bersama

**Tujuan:** Skenario yang menirukan situasi produksi (2 orang gantian pakai laptop yang sama) dan memastikan tidak ada "leftover session" yang menyesatkan.

| Field | Isi |
|-------|-----|
| **Precondition** | Chrome window biasa (bukan Incognito). Login sebagai Budi Santoso. Tutup tab tanpa logout (simulasi user pertama pergi buru-buru). |
| **Steps** | 1. Buka tab baru → URL yang sama.<br>2. Amati: karena token masih valid, aplikasi otomatis mengarah ke `#/dashboard` dengan identity Budi.<br>3. Klik chip user → **"Sign in as different user"**.<br>4. Login sebagai Citra Dewi. |
| **Expected** | • Sesi Budi di-destroy di server (audit log LOGOUT).<br>• Token baru untuk Citra dibuat; `localStorage` diganti bersih tanpa merger.<br>• Topbar berpindah ke Citra tanpa reload halaman penuh.<br>• Kalau tester kembali ke tab lama (yang mungkin masih terbuka), API pertama yang di-call akan mengembalikan `AuthError('Session is stale.')` — client menghapus lokal state dan bounce ke `#/login`. |
| **Bukti** | Screenshot audit log ada 2 entry (LOGOUT Budi + LOGIN Citra). |

---

## 4. Checklist Ringkas untuk Tester

Salin ke Google Sheet / Notion / apa pun; centang saat lulus.

- [ ] S1 · Happy path login (Fajar) — nama + role benar.
- [ ] S2 · Switch account via dropdown — sesi lama benar-benar destroy.
- [ ] S3 · Continue vs switch di halaman `#/login` — banner muncul, tombol Continue tidak mereset identity.
- [ ] S4 · Mismatch buatan (Gita → Deni) — auto-heal saat login.
- [ ] S5 · Mismatch tanpa kandidat relink — banner warning + nama fallback ke email prefix.
- [ ] S6 · `healUserEmployeeLinks` mengembalikan Hendra ke Employee-nya.
- [ ] S7 · RBAC per role, 7 baris (kecuali admin sudah diverifikasi lain).
- [ ] S8 · Session bocor di browser bersama — tidak ada residu identity.

---

## 5. Rollback / Cleanup

Setelah semua skenario selesai:

1. **Kembalikan data yang sengaja dirusak** di Skenario 4 & 5:
   - Sheet Users: pastikan `employeeId` masing-masing user cocok kembali (`healUserEmployeeLinks` sudah membereskan sebagian).
   - Sheet Employees: pastikan kolom `email` Hendra terisi `hendra.lesmana@acme.example`.
2. **Reset password demo** (opsional) via `#/forgot` atau `Users.updatePassword` kalau khawatir password `Demo1234!` bocor di lingkungan yang lebih terbuka.
3. Kalau simulasi menghasilkan record dummy (timesheet entries, cash advances, dsb) yang tidak diinginkan, gunakan fungsi cleanup masing-masing service (atau delete row langsung di sheet — semua sudah punya kolom `isDeleted` untuk soft-delete).

---

## 6. Rujukan Terkait

- **RBAC lengkap:** [`docs/panduan-role-rbac.md`](panduan-role-rbac.md).
- **UAT end-to-end (fitur non-auth):** [`docs/10-uat-template.md`](10-uat-template.md) & `docs/word/7-UAT-End-to-End.docx`.
- **Skema database:** [`docs/02-database-and-relationships.md`](02-database-and-relationships.md) — bagian tabel `Users` + `Employees` + relasi `employeeId`.
- **Kode kunci:** `src/04-services/AuthService.gs` fungsi `_publicUserView`, `_autoLinkEmployeeByEmail`, `login`, `healUserEmployeeLinks`.

---

_Dokumen ini generated setelah investigasi bug "Riki muncul saat login sebagai Fijri" (Aug 2026)._ Perbaharui ketika ada penambahan role, perubahan skema Users, atau perilaku identity yang berubah.
