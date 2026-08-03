# Simulasi Modul Budget — Flow & Skenario End-to-End

**Versi:** 1.0  
**Tanggal:** 2026-08-03  
**Cakupan:** Base Budget (`Budgets` sheet) + Budget Request / revisi (`BudgetRequests` sheet).  
**Deployment yang diuji:** Web App @27 (fix identity mismatch + fitur-fitur Phase 3g).  
**Password demo:** `Demo1234!`

Dokumen ini menyediakan simulasi lengkap untuk modul **Budget** — mulai dari PM membuat draft budget, alur approval berjenjang berdasarkan nominal, hingga siklus revisi via **Budget Request** (Increase, Decrease, Transfer). Setiap skenario memakai akun demo yang di-seed oleh `seedDemoData()` sehingga tester bisa langsung mengikuti tanpa persiapan tambahan.

---

## 1. Aktor & Peran

Budget melibatkan lima peran. Kolom "Akun demo" menampilkan email login yang tersedia setelah `seedDemoUsers()`.

| Peran            | Role Code    | Akun demo                              | Wewenang di modul Budget                                                    |
|------------------|--------------|----------------------------------------|-----------------------------------------------------------------------------|
| Project Manager  | `PM`         | `budi.santoso@acme.example` (Budi)     | Membuat & submit Budget untuk project yang dia-manage; membuat Budget Request Increase/Decrease/Transfer. PM step auto-skip di Budget Request (segregation of duties tetap berlaku untuk Finance/Director). |
| Project Manager  | `PM`         | `citra.dewi@acme.example` (Citra)      | Sama dengan Budi tapi manage project lain (MediCare Portal & Warehouse Extension). |
| Finance Manager  | `FINANCE`    | `eka.pratiwi@acme.example` (Eka)       | Approve tahap Finance untuk semua Budget; boleh membuat Budget/Budget Request lintas project (scope `all`). |
| Head of Ops (Dir)| `DIRECTOR`   | `andi.wijaya@acme.example` (Andi)      | Approve tahap Director bila Budget/Budget Request ≥ IDR 50 juta. Tidak boleh membuat. |
| Administrator    | `ADMIN`      | `bontih.haryanto@gmail.com`            | Wildcard — bisa segala aksi. Umumnya hanya dipakai untuk seed & audit. |

**Peran yang TIDAK bisa akses modul Budget** (sidebar akan menyembunyikannya): OM (kecuali "read-all" saja), Supervisor, Employee, Client.

---

## 2. Threshold Nominal & Rantai Approval

Threshold di `src/00-config/Config.gs` (bagian `APPROVAL`):

| Konstanta                              | Nilai Default (IDR) | Modul yang dipengaruhi                             |
|----------------------------------------|---------------------|----------------------------------------------------|
| `BUDGET_DIRECTOR_THRESHOLD`            | 50.000.000          | Budget: memicu step Director bila `totalPlanned ≥` |
| `BUDGET_REQUEST_PM_THRESHOLD`          |  5.000.000          | Budget Request: memicu step PM bila `amount ≥`      |
| `BUDGET_REQUEST_DIRECTOR_THRESHOLD`    | 50.000.000          | Budget Request: memicu step Director bila `amount ≥`|

### 2.1 Rantai untuk **Budget** (header)

```
[Draft/Revised] ── submit ──► [Submitted]
                                │
                                ├─ totalPlanned < 50 jt ─► Finance approve ─► [Approved]
                                └─ totalPlanned ≥ 50 jt ─► Finance approve ─► Director approve ─► [Approved]
                                │
                                └─ Finance/Director reject ─► [Rejected] ── revise ──► [Revised]
```

- **Tidak ada PM step** untuk Budget header. PM adalah pembuat, jadi tidak sekaligus approver di step-nya sendiri.
- Finance dan Director tidak pernah auto-skip meski salah satu approver kebetulan adalah requester (segregation of duties).
- `Approved` bersifat terminal untuk header. Perubahan setelah Approved harus lewat **Budget Request** (Bab 2.2).

### 2.2 Rantai untuk **Budget Request** (revisi mid-cycle)

```
[Draft] ── submit ──► auto-build chain by amount ──►
   amount < 5 jt           → [PendingFinance] ──► [Approved] ──► [Applied]
   5 jt ≤ amount < 50 jt   → [PendingPM] ──► [PendingFinance] ──► [Approved] ──► [Applied]
   amount ≥ 50 jt          → [PendingPM] ──► [PendingFinance] ──► [PendingDirector] ──► [Approved] ──► [Applied]

Special:
- Jika requester = PM dari project → step PM auto-skip (self-approve untuk PM saja).
- Jika project punya ≥ 2 active PM → step PM diganti [PendingOM] (co-PM disambiguation).
- Reject di step manapun → [Rejected] ── revise ──► [Draft].
```

- Transisi **Approved → Applied terjadi otomatis di transaksi yang sama** (via `_finalizeApproval`), jadi hasilnya langsung ter-mutasi ke `BudgetDetails` + `Budgets.totalPlanned`.
- **Increase**: `plannedAmount` MA sumber naik; `totalPlanned` naik.
- **Decrease**: `plannedAmount` MA sumber turun; `totalPlanned` turun. Validator menolak bila `planned − amount < realized + outstandingAdvanceAmount`.
- **Transfer**: MA sumber turun, MA target naik dengan nominal sama; `totalPlanned` net-zero.

---

## 3. Prasyarat Simulasi

1. Jalankan `seedDemoData()` sekali di Apps Script editor supaya database berisi 4 project + 4 budget + 7 budget request + 8 akun user demo.
2. Login sebagai admin sekali untuk memastikan `onInstall` dan `seedPermissions` sudah dijalankan (permission map lengkap).
3. Password default semua akun demo: **`Demo1234!`**.
4. Data awal (dari seed) yang jadi referensi:

| Budget                                       | Status     | Total Planned  | Approver  |
|----------------------------------------------|-----------|----------------|-----------|
| Sinar Jaya HQ Tower · FY 2026                | Approved   | IDR 4.500.000.000 | Eka       |
| Core Banking Migration · FY 2026             | Submitted  | IDR 2.500.000.000 | (menunggu) |
| MediCare Patient Portal · FY 2026            | Draft      | IDR   800.000.000 | (belum submit) |
| Sinar Jaya Warehouse Extension · FY 2026     | Approved   | IDR 1.000.000.000 | Eka       |

Simulasi di bawah menggunakan project MediCare (Draft) untuk skenario pembuatan baru + submit, dan Sinar Jaya HQ Tower (Approved) untuk skenario Budget Request.

---

## 4. Skenario Simulasi

Setiap skenario ditulis dengan format **Aktor · Precondition · Langkah · Expected · Bukti**. Ikuti secara berurutan — hasil dari skenario sebelumnya menjadi precondition skenario berikutnya.

### Skenario 1 — PM Membuat Budget Baru (< threshold Director)

**Tujuan:** Verifikasi PM bisa membuat Budget untuk project yang dia-manage. Uji validasi soft-warning `EMPTY_CATEGORY` dan auto-compute total.

| Field | Isi |
|-------|-----|
| **Aktor** | Citra Dewi (`citra.dewi@acme.example`) — PM MediCare Patient Portal |
| **Precondition** | Budget MediCare masih **Draft** (dari seed). Bila sudah diubah, hapus row dari sheet `Budgets` dan `BudgetDetails` yang bersangkutan lalu jalankan skenario dari awal. |
| **Langkah** | 1. Login sebagai Citra.<br>2. Sidebar → **Budgets**.<br>3. Klik row **MediCare Patient Portal · FY 2026** → detail panel muncul di kanan.<br>4. Klik tombol **Edit grid**.<br>5. Ubah `SALARY` dari 500 juta ke 520 juta, tambahkan baris baru `TRAVEL` = 30 juta, dan sengaja isi `OTHER` = 0.<br>6. Klik **Save**. |
| **Expected** | • Total planned otomatis update ke **IDR 830.000.000** (server yang recompute).<br>• Toast sukses.<br>• Detail panel menampilkan `Draft` + 6 baris MA (SALARY 520M, CLOUD 100M, TOOLS 50M, TRAINING 50M, CONTINGENCY 100M, TRAVEL 30M, OTHER 0).<br>• Kolom **Warnings** menampilkan chip kuning "EMPTY_CATEGORY" untuk OTHER.<br>• Chain card menampilkan **"Finance only (< IDR 50M)"** — TIDAK, karena 830M > 50M — sebenarnya menampilkan **"Finance → Head of Operations (≥ IDR 50M)"**. Sesuai threshold. |
| **Bukti** | Screenshot detail + Warnings chip. |

> Catatan: Simulasi < threshold Director sengaja menaikkan nominal ke 830M untuk memicu rantai penuh. Bila ingin uji Finance-only, kecilkan budget di step 5 sampai `totalPlanned < 50 jt` — mis. isi tiap MA 5-10 juta.

### Skenario 2 — Submit & Approval Berjenjang (Full Chain)

**Tujuan:** Menyusuri chain Finance → Director untuk Budget ≥ 50 juta.

| Field | Isi |
|-------|-----|
| **Aktor** | Citra (submit) → Eka (Finance approve) → Andi (Director approve). |
| **Precondition** | Selesai Skenario 1 — Budget MediCare `Draft` dengan `totalPlanned = 830.000.000`. |
| **Langkah** | **Bagian A · Submit (Citra)**<br>1. Buka Budget MediCare di detail.<br>2. Klik **Submit for review** → konfirmasi.<br>3. Status berpindah ke **Submitted**; chain card menampilkan step 1 (Finance) aktif, step 2 (Head of Operations) pending.<br>**Bagian B · Approval Finance (Eka)**<br>4. Logout Citra → login sebagai Eka.<br>5. Sidebar → **Approvals** (Inbox). Verifikasi ada notifikasi Bell "Budget awaiting your approval" + item Budget MediCare.<br>6. Klik → **Approve**.<br>7. Status tetap **Submitted** tetapi chain berpindah ke step 2 (Director).<br>**Bagian C · Approval Director (Andi)**<br>8. Logout Eka → login sebagai Andi.<br>9. Approvals Inbox → klik Budget → **Approve**.<br>10. Status berpindah ke **Approved**; `approvedBy` = Andi. |
| **Expected** | • Setiap tahap: Bell + email notifikasi ke pihak berikutnya.<br>• Setelah Approved: Citra menerima notifikasi `BUDGET_APPROVED` di Bell.<br>• AuditLogs mencatat 3 baris (SUBMIT, APPROVE-Finance, APPROVE-Director).<br>• Chain card menampilkan kedua step berstatus **approved** dengan timestamp & actor. |
| **Bukti** | Screenshot chain card di ketiga tahap + AuditLogs. |

### Skenario 3 — Reject → Revise → Resubmit

**Tujuan:** Uji jalur reject dan alur `Rejected → Revised → Submitted` ulang.

| Field | Isi |
|-------|-----|
| **Aktor** | Budi (PM) → Eka (Finance) → Budi (revise). |
| **Precondition** | Kita gunakan Budget **Core Banking Migration** yang statusnya **Submitted** (dari seed). PM-nya adalah Budi. |
| **Langkah** | 1. Login sebagai Eka. Approvals → buka Core Banking Migration Budget → klik **Reject**.<br>2. Isi reason: "Cloud spending terlalu agresif — mohon breakdown ulang & tambahkan justifikasi untuk 300M CLOUD."<br>3. Konfirmasi. Status → **Rejected**.<br>4. Logout Eka → login sebagai Budi.<br>5. Buka Budget → klik **Revise** — status kembali ke **Revised**, chain lama dihapus.<br>6. Klik **Edit grid**, turunkan `CLOUD` dari 300M ke 200M, tambahkan `TOOLS` +50M, `notes`: "Sudah dibreakdown ulang; CLOUD tanpa reserved instance."<br>7. Save. Klik **Submit for review**. Status → **Submitted**, chain baru dibangun.<br>8. Login Eka, Approve.<br>9. Total 2.45M ≥ 50M jadi Andi juga akan menerima antrian; login Andi, Approve. |
| **Expected** | • Notifikasi `BUDGET_REJECTED` terkirim ke Budi (createdBy) beserta reason.<br>• Setelah revise, chain lama benar-benar hilang (`approvalChain` reset).<br>• Setelah resubmit, chain baru berisi step Finance + Director.<br>• Status akhir: Approved. |
| **Bukti** | Screenshot reject modal terisi + Bell Budi menerima `BUDGET_REJECTED` + status final Approved. |

### Skenario 4 — Budget Request Increase Kecil (< 5 juta, Finance-only)

**Tujuan:** Uji chain terpendek — di bawah threshold PM, step PM tidak ditambahkan sama sekali.

| Field | Isi |
|-------|-----|
| **Aktor** | Budi (PM, requester) → Eka (Finance). |
| **Precondition** | Budget Sinar Jaya HQ Tower FY 2026 sudah Approved (seed). |
| **Langkah** | 1. Login Budi.<br>2. Sidebar → **Budget requests** → **New request**.<br>3. Pilih project **Sinar Jaya HQ Tower**, type **Increase**, source MA **TOOLS** (MA-02).<br>4. Amount: `3.500.000`. Justification: "Tambahan lisensi Bluebeam Studio seat kedua untuk koordinator lapangan." (≥ 15 karakter).<br>5. Klik **Submit for approval** (bukan Save Draft).<br>6. Chain dibangun otomatis — karena amount < 5jt, chain hanya berisi Finance step. Status → **PendingFinance**.<br>7. Logout Budi → login Eka. Approvals → item Budget Request → **Approve**.<br>8. Chain terminal → status berubah ke **Approved** dan otomatis **Applied** di transaksi yang sama. |
| **Expected** | • Chain card client menampilkan hanya 1 step "Finance".<br>• Setelah Eka approve: `BudgetDetails` untuk TOOLS Sinar Jaya HQ Tower `plannedAmount` naik dari 300jt → **303.5jt**; `remainingAmount` recompute. `Budgets.totalPlanned` naik 3.5jt.<br>• Notifikasi `BUDGET_REQUEST_APPROVED` dan `BUDGET_REQUEST_APPLIED` ke Budi. Semua PM project (Budi sendiri) juga menerima `APPLIED`.<br>• Kolom `appliedBudgetDetailBefore` / `appliedBudgetDetailAfter` di row Budget Request berisi snapshot before/after untuk audit. |
| **Bukti** | Screenshot Budget MA TOOLS sebelum & sesudah + row Budget Request status Applied. |

### Skenario 5 — Budget Request Increase Medium (5–50 juta, dengan PM auto-skip)

**Tujuan:** Uji perilaku **PM auto-skip** ketika requester = PM project.

| Field | Isi |
|-------|-----|
| **Aktor** | Budi (PM = requester) → Eka. |
| **Precondition** | Sinar Jaya HQ Tower Approved. Setelah Skenario 4 juga tidak masalah. |
| **Langkah** | 1. Login Budi. Budget requests → New request.<br>2. Project **Sinar Jaya HQ Tower**, type **Increase**, source MA **EQUIPMENT**.<br>3. Amount `22.000.000`. Justification: "Perpanjangan sewa crane karena curing beton lantai 2 lebih lambat dari rencana."<br>4. Submit for approval.<br>5. Chain dibangun: PM(Budi) → Finance. **Karena Budi adalah PM Sinar Jaya, step PM auto-skip** dengan `actorLabel: 'system'` note "Self-approved (PM = requester)". Status langsung ke **PendingFinance**.<br>6. Verifikasi di chain card client: step 1 (Manager On-site) berbadge "approved · system" dan step 2 (Finance) aktif.<br>7. Login Eka → Approve.<br>8. Terminal → **Applied**. |
| **Expected** | • Chain memuat 2 steps, tapi step PM sudah pre-approved oleh system saat submit.<br>• Soft warning `AUTO_APPROVED_SELF` muncul di response meta.<br>• Budget EQUIPMENT MA-04 naik 22 juta; total budget naik 22 juta. |
| **Bukti** | Screenshot chain card menampilkan step PM = "system · Self-approved (PM = requester)". |

### Skenario 6 — Budget Request Increase Besar oleh Non-PM (Full Chain PM → Finance → Director)

**Tujuan:** Uji chain penuh dengan PM step yang **tidak** auto-skip.

| Field | Isi |
|-------|-----|
| **Aktor** | Eka (FINANCE, requester dengan scope `all`) → Budi (PM Sinar Jaya, step 1) → Eka sendiri (step Finance — tidak auto-skip karena bukan PM) → Andi (Director). |
| **Precondition** | Sinar Jaya HQ Tower Approved. |
| **Langkah** | 1. Login Eka.<br>2. Budget requests → New request.<br>3. Project **Sinar Jaya HQ Tower**, type **Increase**, source MA **CONTINGENCY**.<br>4. Amount `75.000.000`. Justification: "Menaikkan cadangan pondasi karena slippage supplier rebar; membeli buffer jadwal sampai akhir Q3."<br>5. Submit for approval.<br>6. Chain: PM(Budi) → Finance(Eka) → Director(Andi). Status → **PendingPM** (Eka bukan PM Sinar Jaya, jadi tidak self-skip).<br>7. Logout Eka → login Budi. Approvals → Budget request → **Approve**. Status → **PendingFinance**.<br>8. Logout Budi → login Eka. Approvals → **Approve** (Finance tidak auto-skip meski requester Eka). Status → **PendingDirector**.<br>9. Logout Eka → login Andi. **Approve**. Terminal → **Applied**. |
| **Expected** | • 3 langkah nyata (bukan auto-skip).<br>• Notifikasi `BUDGET_REQUEST_STEP_PENDING` mengalir Budi → semua FINANCE (org-wide, karena resolver Finance/Director selalu semua user) → semua DIRECTOR.<br>• Setelah Applied: CONTINGENCY MA naik 75jt, totalPlanned naik 75jt, snapshot before/after tercatat, semua PM project (Budi) dan requester (Eka) menerima `APPLIED`. |
| **Bukti** | Screenshot chain card di ketiga tahap + Applied final. |

### Skenario 7 — Budget Request Transfer (Net-Zero)

**Tujuan:** Uji tipe **Transfer** yang tidak mengubah `totalPlanned` tapi mereshuffle MA.

| Field | Isi |
|-------|-----|
| **Aktor** | Budi (PM Sinar Jaya = requester → PM step auto-skip) → Eka. |
| **Precondition** | Sinar Jaya HQ Tower Approved. Setelah Skenario 4-6 juga tidak masalah. |
| **Langkah** | 1. Login Budi. Budget requests → New request.<br>2. Project **Sinar Jaya HQ Tower**, type **Transfer**, source MA **MARKETING**, target MA **TRAVEL**.<br>3. Amount `20.000.000`. Justification: "Skip drone launch teaser — realokasi ke tambahan site visit klien Q3."<br>4. Preview "Projected impact" menampilkan MARKETING baru = 50jt − 20jt = 30jt, TRAVEL baru = 200jt + 20jt = 220jt (setelah Skenario 4/5/6 mungkin sudah berubah — sesuaikan).<br>5. Submit. PM auto-skip. Status → PendingFinance.<br>6. Login Eka → Approve. Terminal → Applied. |
| **Expected** | • MARKETING `plannedAmount` turun 20jt.<br>• TRAVEL `plannedAmount` naik 20jt.<br>• `totalPlanned` **TIDAK berubah** (net delta = 0).<br>• Row Budget Request menyimpan `appliedBudgetDetailBefore/After` untuk MARKETING **dan** `appliedTargetDetailBefore/After` untuk TRAVEL.<br>• Validator akan menolak bila `MARKETING.planned − 20jt < realized + outstandingAdvance` — coba juga di skenario negatif: naikkan amount ke 100jt (> planned) → server harus tolak dengan error validasi. |
| **Bukti** | Screenshot Budget detail sebelum & sesudah Transfer (kedua MA berubah) + row Budget Request. |

### Skenario 8 — Reject Budget Request → Revise → Resubmit

**Tujuan:** Uji reject di step manapun dan alur revise oleh owner.

| Field | Isi |
|-------|-----|
| **Aktor** | Budi (requester) → Eka (reject) → Budi (revise + resubmit) → Eka (approve). |
| **Precondition** | Sinar Jaya HQ Tower Approved. |
| **Langkah** | 1. Login Budi. Budget requests → New request.<br>2. Project **Sinar Jaya HQ Tower**, type **Increase**, source MA **OTHER**, amount `6.000.000`, justification "Buffer petty expenses."<br>3. Submit. PM auto-skip → PendingFinance.<br>4. Login Eka → **Reject** dengan reason "Bundle ke CONTINGENCY, jangan pakai OTHER; mohon revisi."<br>5. Notifikasi `BUDGET_REQUEST_REJECTED` masuk ke Budi.<br>6. Login Budi → Budget requests → filter Rejected → buka → klik **Revise & reopen**.<br>7. Status kembali ke Draft. Klik Edit, ganti source MA ke **CONTINGENCY**, ubah justification: "Menambah CONTINGENCY untuk buffer petty expenses; menggantikan permintaan sebelumnya yang salah kategori."<br>8. Submit ulang → PM auto-skip → PendingFinance.<br>9. Login Eka → Approve. Terminal → Applied. |
| **Expected** | • `rejectedBy`, `rejectedAt`, `rejectReason` tercatat di row.<br>• Field `notes` di-prepend dengan `[Rejected on <iso>] <reason>`.<br>• Setelah **Revise**, `approvalChain` dikosongkan; `submittedAt` di-reset saat submit ulang.<br>• AuditLogs mencatat REJECT, REVISE, SUBMIT, APPROVE, APPLY (5 baris). |
| **Bukti** | Screenshot alur reject → revise → applied dengan timeline chain lengkap. |

---

## 5. Skenario Non-Fungsional & Regressi

Item-item pelengkap yang layak dijalankan setelah 8 skenario utama:

| ID   | Uji                                                                     | Target                                                                 | Status |
|------|-------------------------------------------------------------------------|------------------------------------------------------------------------|--------|
| NF-1 | Waktu Save budget dengan 8 MA (Skenario 1 langkah 6)                    | ≤ 2 detik                                                              | ☐      |
| NF-2 | Approvals Inbox load time untuk Eka setelah 4 Budget Request masuk      | ≤ 3 detik                                                              | ☐      |
| NF-3 | Notifikasi email `BUDGET_STEP_PENDING` ke Andi (Skenario 2)             | Diterima dalam 5 menit di kotak email                                  | ☐      |
| REG-1| PM (Citra) tidak bisa lihat Budget Sinar Jaya HQ Tower via URL langsung | Response `PermissionError` — scope `own` menolak                        | ☐      |
| REG-2| Supervisor (Fajar) login → tidak ada menu Budgets di sidebar             | Sidebar tidak menampilkan Budgets/Budget requests                       | ☐      |
| REG-3| Employee (Gita) coba akses `#/budgets` via URL langsung                  | Redirect ke Dashboard + toast "You do not have access to that module."  | ☐      |
| REG-4| Budget Approved (Sinar Jaya) tidak bisa di-**Edit grid**                | Tombol Edit hidden; server tolak `upsert` dengan error transisi          | ☐      |
| REG-5| Budget Request Decrease dengan amount > headroom → validation error     | Error `Amount melebihi headroom (planned − realized − outstanding)`      | ☐      |
| REG-6| Budget Request Transfer target = source (dropdown mestinya blok)         | Client validation menolak; server juga menolak dengan validation error   | ☐      |

---

## 6. Checklist Eksekusi

- [ ] S1 · Citra membuat Budget MediCare (Draft, 830M, warning EMPTY_CATEGORY).
- [ ] S2 · Submit Budget MediCare → Finance approve → Director approve → Approved.
- [ ] S3 · Reject → Revise → Resubmit Budget Core Banking.
- [ ] S4 · Budget Request Increase 3.5M (Finance-only, Applied).
- [ ] S5 · Budget Request Increase 22M (PM auto-skip → Finance, Applied).
- [ ] S6 · Budget Request Increase 75M oleh Finance (PM → Finance → Director, Applied).
- [ ] S7 · Budget Request Transfer 20M (net-zero).
- [ ] S8 · Budget Request Reject → Revise → Applied.
- [ ] Semua item NF-1 s/d NF-3.
- [ ] Semua item REG-1 s/d REG-6.

Ringkasan:

| Metrik | Nilai |
|--------|-------|
| Total skenario fungsional | 8 |
| Total item non-fungsional & regressi | 9 |
| PASS | ______ |
| FAIL | ______ |
| BLOCKED | ______ |
| Persentase PASS | ______ % |
| Nama Tester | ______________ |
| Tanggal | ______________ |
| Tanda Tangan | ______________ |

---

## 7. Rollback / Cleanup

Simulasi ini **tidak merusak data referensi** (tidak seperti Skenario 4-5 di dokumen Login/Identitas). Namun ia meninggalkan jejak berupa:

1. **Budget MediCare** yang naik dari Draft ke Approved (Skenario 1-2).
2. **Budget Core Banking** yang ikut Approved (Skenario 3).
3. **Beberapa Budget Request Applied** yang mengubah `plannedAmount` MA Sinar Jaya (Skenario 4-8).

Cara membersihkan untuk siklus simulasi berikutnya (opsional):

- Hapus row-row Budget Request baru dari sheet `BudgetRequests` (semua yang bukan hasil seed).
- Kembalikan `plannedAmount` MA Sinar Jaya sesuai seed (SALARY 2.5B, TOOLS 300M, TRAVEL 200M, EQUIPMENT 800M, MARKETING 50M, TRAINING 100M, CONTINGENCY 500M, OTHER 50M).
- Turunkan `Budgets.totalPlanned` Sinar Jaya kembali ke 4.500.000.000 dan `MediCare` ke 800.000.000.
- Ganti `status` MediCare ke `Draft` dan Core Banking ke `Submitted`, kosongkan `approvedBy` / `approvedAt` / `approvalChain`.

Cara termudah: hapus row-row terkait di semua sheet Budget lalu jalankan `seedDemoData()` sekali lagi — fungsi itu idempotent, akan me-recreate baris sesuai spec awal (skip yang sudah ada). Kalau ingin bersih total, hapus **seluruh** row di ketiga sheet (`Budgets`, `BudgetDetails`, `BudgetRequests`) lalu jalankan `seedBudgets` + `seedBudgetRequests`.

---

## 8. Rujukan

**Kode inti:**

| File | Fungsi Kunci |
|------|--------------|
| `src/00-config/Config.gs` | `APPROVAL.BUDGET_DIRECTOR_THRESHOLD`, `APPROVAL.BUDGET_REQUEST_PM_THRESHOLD`, `APPROVAL.BUDGET_REQUEST_DIRECTOR_THRESHOLD` |
| `src/00-config/Enums.gs` | `BUDGET_STATUS`, `BUDGET_REQUEST_STATUS`, `BUDGET_REQUEST_TYPE`, `NOTIFICATION_TYPE.BUDGET_*` |
| `src/04-services/BudgetService.gs` | `upsert`, `submit`, `approve`, `reject`, `revise`, `applyBudgetRequest`, MA code generator |
| `src/04-services/BudgetRequestService.gs` | `create`, `submit`, `approve`, `reject`, `revise`, `_finalizeApproval` (auto-Apply) |
| `src/04-services/ApprovalService.gs` | `buildBudgetChain`, `buildBudgetRequestChain`, `_autoSkipSelfApprovals`, `_pmOrOmStep` |
| `src/04-services/NotificationService.gs` | `emitBudget*`, `emitBudgetRequest*` |
| `src/05-validators/BudgetValidator.gs` | Validation `plannedAmount`, `fiscalYear`, kategori unik |
| `src/05-validators/BudgetRequestValidator.gs` | Validation justification length, decrease headroom, transfer shape |
| `src/ui/modules/budget/*` | Client controller list + form + detail Budget |
| `src/ui/modules/budgetRequest/*` | Client controller list + form + detail Budget Request |
| `src/07-triggers/SeedDemoData.gs` | `seedBudgets`, `seedBudgetRequests`, `seedDemoUsers` |

**Dokumen terkait:**

- [`docs/panduan-role-rbac.md`](panduan-role-rbac.md) — matriks permission lengkap per role.
- [`docs/02-database-and-relationships.md`](02-database-and-relationships.md) — skema tabel `Budgets`, `BudgetDetails`, `BudgetRequests`, `BudgetCategories`.
- [`docs/03-ui-and-workflows.md`](03-ui-and-workflows.md) — workflow visual seluruh modul.
- [`docs/10-uat-template.md`](10-uat-template.md) — template UAT umum.
- [`docs/11-simulasi-login-identitas.md`](11-simulasi-login-identitas.md) — simulasi identity dan RBAC.

---

_Dokumen ini digenerate mengikuti eksplorasi kode via subagent "Explore Budget module flow" (Aug 2026). Perbarui jika threshold di `Config.APPROVAL` berubah atau chain builder di `ApprovalService` di-refactor._
