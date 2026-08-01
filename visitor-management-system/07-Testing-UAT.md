# 07 - Testing & UAT

**Project:** Visitor Management System  
**Version:** 1.0.0  
**Tester Team:** QA + Reception + Security + IT Admin  
**Environment:** VMS-UAT

---

## A. Test Case (20 items)

| ID | Modul | Test Case | Prasyarat | Langkah | Expected Result | Priority | Type |
|---|---|---|---|---|---|---|---|
| TC-01 | Check-In | Cari visitor existing by phone | 1 visitor sudah ada di DB (081234567001) | 1) Buka scnCheckIn 2) Ketik `08123456` di txtPhone | galVisitor menampilkan minimal 1 record dalam < 2 detik | High | Functional |
| TC-02 | Check-In | Cari visitor tidak ada → tampil form new | Phone `089999999999` tidak ada | Ketik phone lalu klik "Daftar Baru" | frmVisitor muncul dalam mode New | High | Functional |
| TC-03 | Check-In | Blacklist visitor diblok | Visitor `Fajar Nugraha` blacklist=Yes | Pilih visitor tsb lalu Submit | Notify Error merah "Visitor ini di-blacklist" | High | Security |
| TC-04 | Check-In | Ambil foto selfie & simpan | Kamera perangkat aktif | Klik camSelfie → Submit | Photo tersimpan ke `vms_photo` (verify di record) | High | Functional |
| TC-05 | Check-In | Submit tanpa Host → tombol disabled | Form kosong | Isi phone + foto tapi Host kosong | btnSubmit.DisplayMode = Disabled | Medium | Validation |
| TC-06 | Check-In | Purpose wajib (Business Rule) | - | Ubah Status → CHECKED_IN tanpa isi Purpose (via Model App) | Error "Purpose wajib diisi sebelum Check-In" | High | BusinessRule |
| TC-07 | Check-In | QR generated dan tampil | Sudah Submit | Lihat imgQR + lblQRInfo | Muncul QR dari `api.qrserver.com` dengan Visit ID | High | Functional |
| TC-08 | Check-Out | Scan QR valid | Ada 1 visit CHECKED_IN | Buka scnCheckOut → Scan | varActiveVisit terisi, lblSelected menampilkan nama | High | Functional |
| TC-09 | Check-Out | Scan QR invalid | QR random | Scan QR yang bukan Visit ID | Notify Error "QR tidak valid atau visitor sudah Check-Out" | High | Validation |
| TC-10 | Check-Out | Konfirmasi Check-Out update DB | Sudah scan | Klik btnConfirmCheckOut | `vms_checkout` = Now(), Status → CHECKED_OUT | High | Functional |
| TC-11 | Check-Out | Gallery active visits sortir DESC by CheckIn | Ada 3 visit today | Buka scnCheckOut | Visit paling baru muncul paling atas | Medium | UI |
| TC-12 | Dashboard | Filter tanggal 7 hari | Data dummy 30 visit tersebar | Set date 26 Jul – 01 Ags, Apply | 3 KPI + 2 chart + gallery ter-update | High | Functional |
| TC-13 | Dashboard | Chart by Department | Data 3 dept | Apply filter | chartByDept tampilkan 3 kategori dengan jumlah benar | Medium | UI |
| TC-14 | Dashboard | Chart by Status pie | Data status campur | Apply | Pie chart 4 slice (SCHEDULED/CHECKED_IN/CHECKED_OUT/CANCELLED) | Medium | UI |
| TC-15 | Dashboard | Export ke Excel | User punya Outlook | Klik btnExport | Email masuk ke user dengan attachment `Laporan_Visitor.csv` | High | Functional |
| TC-16 | Admin | Tambah karyawan baru | Login as Admin | Isi frmEmployee lalu Save | Record baru tampil di galEmployee | Medium | Functional |
| TC-17 | Admin | Non-Admin tidak bisa buka scnAdmin | Login as Reception | Navigate manual ke scnAdmin | Notify "Akses ditolak" + redirect ke scnCheckIn | High | Security |
| TC-18 | Flow | Notify Host CheckIn — Email + Teams | Host punya mailbox | Ubah Status → CHECKED_IN | Host menerima email HTML dalam < 30 detik + pesan Teams | High | Integration |
| TC-19 | Flow | Kirim QR ke Visitor | Buat visit SCHEDULED dgn email | Save | Visitor menerima email dgn QR code image | High | Integration |
| TC-20 | Flow | Laporan Harian 17:00 | Ada data hari ini | Trigger manual (Test Flow) | Email masuk ke admin@company.com dengan HTML table + CSV | High | Integration |

---

## B. UAT Checklist (15 poin)

| No | Poin UAT | Verifier | Status (✅/❌) | Bukti |
|---|---|---|---|---|
| 1 | Aplikasi terinstal di Teams personal scope | End user | ☐ | Screenshot |
| 2 | Login SSO berhasil (Azure AD) | End user | ☐ | - |
| 3 | Deep link `?screen=scnCheckIn` membuka screen yang benar | QA | ☐ | URL test |
| 4 | Bahasa UI konsisten Indonesia (label + notify) | UAT lead | ☐ | Review label |
| 5 | Brand color `#005A9E` konsisten di header, button aktif, chart | UI reviewer | ☐ | Screenshot |
| 6 | Ikon color.png 192×192 & outline.png 32×32 tampil di Teams | IT Admin | ☐ | Manifest validated |
| 7 | Bot command `/checkin`, `/checkout`, `/report` merespons | QA | ☐ | Log chat |
| 8 | Role Reception: hanya melihat data hari ini | Reception | ☐ | View filtered |
| 9 | Role Security: hanya bisa update Status | Security | ☐ | Update test |
| 10 | Role Employee: hanya lihat visit host = dirinya | Karyawan | ☐ | List |
| 11 | Audit log tercatat untuk semua perubahan Status | Admin | ☐ | Query Audit |
| 12 | Data 100 record → app tetap responsif < 3 detik | QA Perf | ☐ | Timing |
| 13 | Offline mode: form buffer & sync saat online (bonus) | QA | ☐ | Airplane mode |
| 14 | Notifikasi Teams Chat sampai ke Host | End user | ☐ | Screenshot |
| 15 | Laporan harian 17:00 diterima admin@company.com | Admin | ☐ | Inbox |

**Sign-Off UAT:**

```
Nama          : ____________________
Jabatan       : ____________________
Departemen    : ____________________
Tanggal       : ___/___/2026
Tanda Tangan  : ____________________
Approval      : [ ] Approved  [ ] Approved with notes  [ ] Rejected
Catatan       : _____________________________________________
```

---

## C. Bug Report Template (CSV)

Simpan sebagai `bug-report-template.csv`:

```csv
BugID,Date,Reporter,Environment,Module,Severity,Priority,Title,Steps,Expected,Actual,Screenshot,Assignee,Status,Resolution,ClosedDate
BUG-001,2026-08-01,Andi (QA),UAT,scnCheckIn,High,P1,"btnSubmit crash saat visitor blacklist","1) Pilih visitor blacklist 2) Klik Submit","Muncul notify error dan Exit()","App error tanpa notify",screenshots/BUG-001.png,Budi (Dev),Open,,
BUG-002,,,,,,,,,,,,,Open,,
```

**Header keterangan:**

| Kolom | Deskripsi | Contoh |
|---|---|---|
| BugID | Nomor unik `BUG-XXX` | BUG-001 |
| Date | Tanggal report `yyyy-MM-dd` | 2026-08-01 |
| Reporter | Nama + role | Andi (QA) |
| Environment | Dev / UAT / Prod | UAT |
| Module | Screen / Flow / Data | scnCheckIn |
| Severity | Critical / High / Medium / Low | High |
| Priority | P1 / P2 / P3 / P4 | P1 |
| Title | Ringkasan singkat | btnSubmit crash saat blacklist |
| Steps | Steps to reproduce (numbered) | 1) ... 2) ... |
| Expected | Perilaku diharapkan | Muncul notify |
| Actual | Perilaku aktual | App error |
| Screenshot | Path / URL evidence | screenshots/BUG-001.png |
| Assignee | Developer PIC | Budi (Dev) |
| Status | Open / In Progress / Fixed / Closed / Wont Fix | Open |
| Resolution | Root cause + fix | Missing null-guard |
| ClosedDate | Tanggal closed | 2026-08-02 |

---

## D. Severity vs Priority Matrix

| Severity ↓ / Priority → | P1 (Now) | P2 (Sprint ini) | P3 (Backlog) | P4 (Nice to have) |
|---|---|---|---|---|
| **Critical** (data loss, security) | ✅ | | | |
| **High** (fitur inti gagal) | ✅ | ✅ | | |
| **Medium** (workaround exists) | | ✅ | ✅ | |
| **Low** (cosmetic) | | | ✅ | ✅ |

---

## E. Performance Baseline

| Metric | Target | Tool |
|---|---|---|
| App startup (cold) | < 3s | Monitor.aspx |
| Screen navigate | < 500ms | Monitor.aspx |
| Patch record (Check-In) | < 1.5s | Monitor.aspx |
| List 1000 rows (Dashboard) | < 2s | Monitor.aspx |
| Flow "Notify Host" runtime | < 30s | Flow analytics |
| Flow "Daily Report" runtime | < 90s | Flow analytics |
