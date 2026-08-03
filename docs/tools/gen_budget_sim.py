"""Generate Word file: 12. Simulasi Modul Budget (Bahasa Indonesia).

Fokus dokumen: skenario simulasi end-to-end modul Budget — mulai dari
PM membuat Draft, approval berjenjang berdasarkan nominal, hingga
siklus revisi via Budget Request (Increase / Decrease / Transfer).

Konten mirroring docs/12-simulasi-modul-budget.md — jika markdown-nya
diperbarui, sinkronkan file ini juga.
"""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Simulasi Modul Budget",
    subtitle="Flow Approval & Revisi Anggaran End-to-End",
    doc_type="Simulation & Validation Guide",
)


# ------------------------------------------------------------------
# BAB 1 — Ikhtisar
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Ikhtisar Modul Budget")

h1(doc, "1.1  Cakupan Dokumen")
p(doc,
  "Modul Budget di LA ITPS ERP terdiri dari dua entitas utama: Base "
  "Budget (sheet Budgets + BudgetDetails) yang menyimpan rencana "
  "anggaran per project per fiscal year, dan Budget Request (sheet "
  "BudgetRequests) yang menyimpan permohonan revisi mid-cycle dengan "
  "tipe Increase, Decrease, atau Transfer. Dokumen ini menyediakan "
  "delapan skenario simulasi end-to-end plus beberapa uji "
  "non-fungsional & regressi RBAC yang harus dijalankan setiap kali "
  "ada perubahan pada BudgetService, BudgetRequestService, atau "
  "ApprovalService.")

h1(doc, "1.2  Sasaran Validasi")
bullets(doc, [
    "PM (own project) dan Finance (all project) dapat membuat, edit, dan submit Budget; peran lain tidak.",
    "Chain approval Budget mengikuti threshold Config.APPROVAL.BUDGET_DIRECTOR_THRESHOLD (default IDR 50 juta).",
    "Chain approval Budget Request mengikuti dua threshold (PM ≥ 5 juta, Director ≥ 50 juta) dan mendukung PM auto-skip bila requester = PM project.",
    "Applied Budget Request memutasikan BudgetDetails.plannedAmount + BudgetDetails.remainingAmount + Budgets.totalPlanned secara atomik.",
    "Notifikasi (Bell + email) terpicu di setiap transisi ke role yang tepat.",
    "RBAC menyembunyikan menu Budgets untuk role yang tidak berhak (Supervisor, Employee, Client).",
])

h1(doc, "1.3  Prasyarat")
numbered(doc, [
    "Jalankan seedDemoData() sekali di Apps Script editor supaya database berisi 4 project + 4 budget + 7 budget request + 8 akun user demo.",
    "Login sebagai admin sekali untuk memastikan seedPermissions telah dijalankan (permission map lengkap).",
    "Password default semua akun demo: Demo1234!",
    "Gunakan Chrome Incognito atau profil terpisah untuk isolasi localStorage antar tester.",
])


# ------------------------------------------------------------------
# BAB 2 — Aktor & Peran
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Aktor & Peran")

h1(doc, "2.1  Akun Demo yang Terlibat")
p(doc,
  "Lima peran terlibat di modul Budget. Peran yang TIDAK bisa akses "
  "adalah OM (hanya read-all), Supervisor, Employee, dan Client.")

table(doc,
      ["Peran", "Role Code", "Akun Demo", "Wewenang di Modul Budget"],
      [
          ["Project Manager", "PM", "budi.santoso@acme.example (Budi)",
           "Membuat & submit Budget untuk project yang dia-manage (Sinar Jaya HQ Tower, Core Banking, RetailKu POS). Membuat Budget Request Increase/Decrease/Transfer. PM step auto-skip saat requester = PM project (self-approve untuk PM saja)."],
          ["Project Manager", "PM", "citra.dewi@acme.example (Citra)",
           "Sama dengan Budi tapi manage project lain (MediCare Portal & Warehouse Extension)."],
          ["Finance Manager", "FINANCE", "eka.pratiwi@acme.example (Eka)",
           "Approve tahap Finance untuk semua Budget & Budget Request. Boleh membuat Budget/Budget Request lintas project (scope all)."],
          ["Head of Ops", "DIRECTOR", "andi.wijaya@acme.example (Andi)",
           "Approve tahap Director bila Budget/Budget Request ≥ IDR 50 juta. Tidak boleh membuat."],
          ["Administrator", "ADMIN", "bontih.haryanto@gmail.com",
           "Wildcard — semua aksi. Untuk simulasi hanya dipakai jika diperlukan (seed, audit, healing)."],
      ])

h1(doc, "2.2  Peran yang Diblok")
table(doc,
      ["Role Code", "Alasan", "Perilaku UI"],
      [
          ["OM",         "Hanya read-all budget; tidak bisa create/update/approve Budget (Budget Request OM step hanya muncul saat co-PM disambiguation).", "Menu Budget muncul (read), tombol New/Edit hidden."],
          ["SUPERVISOR", "Tidak memiliki permission apa pun di resource budget.",       "Sidebar menyembunyikan menu Budgets & Budget requests."],
          ["EMPLOYEE",   "Sama seperti Supervisor.",                                      "Sidebar menyembunyikan menu Budgets & Budget requests."],
          ["CLIENT",     "Portal terpisah — tidak mengakses backend Budget sama sekali.", "Portal tidak menampilkan modul Budget."],
      ])


# ------------------------------------------------------------------
# BAB 3 — Threshold & Alur Approval
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Threshold Nominal & Rantai Approval")

h1(doc, "3.1  Threshold Konfigurasi")
p(doc, "Threshold di src/00-config/Config.gs bagian APPROVAL:")

table(doc,
      ["Konstanta", "Nilai Default (IDR)", "Efek"],
      [
          ["BUDGET_DIRECTOR_THRESHOLD",           "50.000.000", "Budget: memicu step Director bila totalPlanned ≥."],
          ["BUDGET_REQUEST_PM_THRESHOLD",         " 5.000.000", "Budget Request: memicu step PM bila amount ≥."],
          ["BUDGET_REQUEST_DIRECTOR_THRESHOLD",   "50.000.000", "Budget Request: memicu step Director bila amount ≥."],
      ])

callout(doc, "note", "Threshold di UI Client",
  "Untuk visibilitas, threshold Director 50 juta juga di-hardcode di "
  "chain card client (Budget.js.html renderChainCard). Bila threshold "
  "di Config berubah, sinkronkan juga label di client agar 'rule' "
  "chain menampilkan angka yang tepat.")

h1(doc, "3.2  Chain untuk Base Budget")
code(doc,
  "[Draft/Revised] ── submit ──► [Submitted]\n"
  "                                │\n"
  "                                ├─ totalPlanned < 50 jt ──► Finance approve ──► [Approved]\n"
  "                                └─ totalPlanned ≥ 50 jt ──► Finance approve ──► Director approve ──► [Approved]\n"
  "                                │\n"
  "                                └─ Finance/Director reject ──► [Rejected] ── revise ──► [Revised]")

bullets(doc, [
    "Tidak ada PM step untuk Budget header. PM adalah pembuat, jadi tidak sekaligus approver di step-nya sendiri.",
    "Finance dan Director tidak pernah auto-skip meski approver kebetulan requester (segregation of duties).",
    "Approved adalah terminal state untuk header. Perubahan pasca-Approved harus lewat Budget Request.",
])

h1(doc, "3.3  Chain untuk Budget Request")
code(doc,
  "[Draft] ── submit ──► auto-build chain by amount ──►\n"
  "   amount < 5 jt           → [PendingFinance] ──► [Approved] ──► [Applied]\n"
  "   5 jt ≤ amount < 50 jt   → [PendingPM] ──► [PendingFinance] ──► [Approved] ──► [Applied]\n"
  "   amount ≥ 50 jt          → [PendingPM] ──► [PendingFinance] ──► [PendingDirector] ──► [Approved] ──► [Applied]\n"
  "\n"
  "Special cases:\n"
  "- Jika requester = PM dari project → step PM auto-skip (self-approve untuk PM saja).\n"
  "- Jika project punya ≥ 2 active PM → step PM diganti [PendingOM] (co-PM disambiguation).\n"
  "- Reject di step manapun → [Rejected] ── revise ──► [Draft].")

bullets(doc, [
    "Transisi Approved → Applied terjadi otomatis di transaksi yang sama (_finalizeApproval), jadi hasilnya langsung ter-mutasi ke BudgetDetails + Budgets.totalPlanned.",
    "Increase: plannedAmount MA sumber naik; totalPlanned naik.",
    "Decrease: plannedAmount MA sumber turun; totalPlanned turun. Validator menolak bila planned − amount < realized + outstandingAdvanceAmount.",
    "Transfer: MA sumber turun, MA target naik dengan nominal sama; totalPlanned net-zero.",
])

h1(doc, "3.4  Data Awal (dari seedDemoData)")
table(doc,
      ["Budget", "Status", "Total Planned", "Approver"],
      [
          ["Sinar Jaya HQ Tower · FY 2026",             "Approved",   "IDR 4.500.000.000", "Eka Pratiwi"],
          ["Core Banking Migration · FY 2026",           "Submitted",  "IDR 2.500.000.000", "(menunggu)"],
          ["MediCare Patient Portal · FY 2026",          "Draft",      "IDR   800.000.000", "(belum submit)"],
          ["Sinar Jaya Warehouse Extension · FY 2026",   "Approved",   "IDR 1.000.000.000", "Eka Pratiwi"],
      ])


# ------------------------------------------------------------------
# BAB 4 — Skenario Simulasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Skenario Simulasi")


def scenario_table(rows):
    table(doc, ["Field", "Isi"], rows)


# ---------- Skenario 1 ----------
h1(doc, "4.1  Skenario 1 — PM Membuat Budget Baru (< Threshold Director)")
p(doc, "Tujuan: Verifikasi PM bisa membuat Budget untuk project yang dia-manage. Uji validasi soft-warning EMPTY_CATEGORY dan auto-compute total.")
scenario_table([
    ["Aktor",         "Citra Dewi (citra.dewi@acme.example) — PM MediCare Patient Portal."],
    ["Precondition",  "Budget MediCare masih Draft (dari seed). Bila sudah diubah, hapus row terkait dari sheet Budgets/BudgetDetails."],
    ["Langkah",
     "1) Login sebagai Citra.\n"
     "2) Sidebar → Budgets.\n"
     "3) Klik row 'MediCare Patient Portal · FY 2026' → detail panel muncul di kanan.\n"
     "4) Klik tombol 'Edit grid'.\n"
     "5) Ubah SALARY dari 500jt ke 520jt, tambah baris TRAVEL 30jt, isi OTHER = 0 (sengaja).\n"
     "6) Klik Save."],
    ["Hasil Diharapkan",
     "• Total planned otomatis update ke IDR 830.000.000 (server yang recompute).\n"
     "• Toast sukses.\n"
     "• Detail panel menampilkan Draft + 6 baris MA (SALARY 520M, CLOUD 100M, TOOLS 50M, TRAINING 50M, CONTINGENCY 100M, TRAVEL 30M, OTHER 0).\n"
     "• Kolom Warnings menampilkan chip kuning 'EMPTY_CATEGORY' untuk OTHER.\n"
     "• Chain card menampilkan 'Finance → Head of Operations (≥ IDR 50M)' karena total ≥ 50jt."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot detail Budget MediCare + Warnings chip."],
])

callout(doc, "note", "Uji Rantai Finance-Only",
  "Untuk menguji cabang < 50 juta, kecilkan setiap MA sampai "
  "totalPlanned di bawah 50jt (mis. semua MA 5-10jt). Chain card "
  "harus menampilkan 'Finance only (< IDR 50M)' — hanya 1 step.")


# ---------- Skenario 2 ----------
h1(doc, "4.2  Skenario 2 — Submit & Approval Berjenjang (Full Chain)")
p(doc, "Tujuan: Menyusuri chain Finance → Director untuk Budget ≥ 50 juta.")
scenario_table([
    ["Aktor",         "Citra (submit) → Eka (Finance approve) → Andi (Director approve)."],
    ["Precondition",  "Selesai Skenario 1 — Budget MediCare Draft dengan totalPlanned = 830.000.000."],
    ["Langkah",
     "Bagian A · Submit (Citra):\n"
     "1) Buka Budget MediCare di detail.\n"
     "2) Klik 'Submit for review' → konfirmasi.\n"
     "3) Status berpindah ke Submitted; chain card menampilkan step 1 (Finance) aktif, step 2 (Head of Operations) pending.\n"
     "\n"
     "Bagian B · Approval Finance (Eka):\n"
     "4) Logout Citra → login sebagai Eka.\n"
     "5) Sidebar → Approvals (Inbox). Verifikasi ada notifikasi Bell 'Budget awaiting your approval' + item Budget MediCare.\n"
     "6) Klik → Approve.\n"
     "7) Status tetap Submitted tetapi chain berpindah ke step 2 (Director).\n"
     "\n"
     "Bagian C · Approval Director (Andi):\n"
     "8) Logout Eka → login sebagai Andi.\n"
     "9) Approvals Inbox → klik Budget → Approve.\n"
     "10) Status berpindah ke Approved; approvedBy = Andi."],
    ["Hasil Diharapkan",
     "• Setiap tahap: Bell + email notifikasi ke pihak berikutnya.\n"
     "• Setelah Approved: Citra menerima notifikasi BUDGET_APPROVED di Bell.\n"
     "• AuditLogs mencatat 3 baris (SUBMIT, APPROVE-Finance, APPROVE-Director).\n"
     "• Chain card menampilkan kedua step berstatus approved dengan timestamp & actor."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot chain card di ketiga tahap + AuditLogs."],
])


# ---------- Skenario 3 ----------
h1(doc, "4.3  Skenario 3 — Reject → Revise → Resubmit")
p(doc, "Tujuan: Uji jalur reject dan alur Rejected → Revised → Submitted ulang.")
scenario_table([
    ["Aktor",         "Budi (PM) → Eka (Finance reject) → Budi (revise + resubmit) → Eka & Andi (approve ulang)."],
    ["Precondition",  "Budget Core Banking Migration masih Submitted (dari seed). PM-nya Budi."],
    ["Langkah",
     "1) Login Eka. Approvals → buka Core Banking Migration Budget → klik Reject.\n"
     "2) Isi reason: 'Cloud spending terlalu agresif — mohon breakdown ulang & tambahkan justifikasi untuk 300M CLOUD.'\n"
     "3) Konfirmasi. Status → Rejected.\n"
     "4) Logout Eka → login Budi.\n"
     "5) Buka Budget → klik Revise — status kembali ke Revised, chain lama dihapus.\n"
     "6) Klik Edit grid, turunkan CLOUD dari 300M ke 200M, tambah TOOLS +50M, notes: 'Sudah dibreakdown ulang.'\n"
     "7) Save. Klik Submit for review. Status → Submitted, chain baru dibangun.\n"
     "8) Login Eka, Approve.\n"
     "9) Total ≥ 50M jadi Andi juga akan menerima antrian; login Andi, Approve."],
    ["Hasil Diharapkan",
     "• Notifikasi BUDGET_REJECTED terkirim ke Budi (createdBy) beserta reason.\n"
     "• Setelah revise, chain lama benar-benar hilang (approvalChain reset).\n"
     "• Setelah resubmit, chain baru berisi step Finance + Director.\n"
     "• Status akhir: Approved."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot reject modal terisi + Bell Budi menerima BUDGET_REJECTED + status final Approved."],
])


# ---------- Skenario 4 ----------
h1(doc, "4.4  Skenario 4 — Budget Request Increase Kecil (< 5 juta, Finance-Only)")
p(doc, "Tujuan: Uji chain terpendek — di bawah threshold PM, step PM tidak ditambahkan sama sekali.")
scenario_table([
    ["Aktor",         "Budi (PM, requester) → Eka (Finance approve)."],
    ["Precondition",  "Budget Sinar Jaya HQ Tower FY 2026 sudah Approved (dari seed)."],
    ["Langkah",
     "1) Login Budi.\n"
     "2) Sidebar → Budget requests → New request.\n"
     "3) Pilih project Sinar Jaya HQ Tower, type Increase, source MA TOOLS (MA-02).\n"
     "4) Amount: 3.500.000. Justification: 'Tambahan lisensi Bluebeam Studio seat kedua.' (≥ 15 karakter).\n"
     "5) Klik Submit for approval.\n"
     "6) Chain dibangun otomatis — karena amount < 5jt, chain hanya berisi Finance step. Status → PendingFinance.\n"
     "7) Logout Budi → login Eka. Approvals → item Budget Request → Approve.\n"
     "8) Chain terminal → status berubah ke Approved dan otomatis Applied di transaksi yang sama."],
    ["Hasil Diharapkan",
     "• Chain card client menampilkan hanya 1 step 'Finance'.\n"
     "• Setelah Eka approve: BudgetDetails untuk TOOLS Sinar Jaya HQ Tower plannedAmount naik dari 300jt → 303.5jt; remainingAmount recompute. Budgets.totalPlanned naik 3.5jt.\n"
     "• Notifikasi BUDGET_REQUEST_APPROVED dan BUDGET_REQUEST_APPLIED ke Budi. Semua PM project (Budi) juga menerima APPLIED.\n"
     "• Kolom appliedBudgetDetailBefore/appliedBudgetDetailAfter di row Budget Request berisi snapshot untuk audit."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot Budget MA TOOLS sebelum & sesudah + row Budget Request status Applied."],
])


# ---------- Skenario 5 ----------
h1(doc, "4.5  Skenario 5 — Budget Request Increase Medium (PM Auto-Skip)")
p(doc, "Tujuan: Uji perilaku PM auto-skip ketika requester = PM project.")
scenario_table([
    ["Aktor",         "Budi (PM = requester → PM step auto-skip) → Eka (Finance)."],
    ["Precondition",  "Sinar Jaya HQ Tower Approved."],
    ["Langkah",
     "1) Login Budi. Budget requests → New request.\n"
     "2) Project Sinar Jaya HQ Tower, type Increase, source MA EQUIPMENT.\n"
     "3) Amount 22.000.000. Justification: 'Perpanjangan sewa crane karena curing beton lantai 2 lebih lambat dari rencana.'\n"
     "4) Submit for approval.\n"
     "5) Chain dibangun: PM(Budi) → Finance. Karena Budi PM Sinar Jaya, step PM auto-skip dengan actorLabel='system' note 'Self-approved (PM = requester).' Status langsung ke PendingFinance.\n"
     "6) Verifikasi di chain card client: step 1 (Manager On-site) berbadge 'approved · system', step 2 (Finance) aktif.\n"
     "7) Login Eka → Approve.\n"
     "8) Terminal → Applied."],
    ["Hasil Diharapkan",
     "• Chain memuat 2 steps, step PM sudah pre-approved oleh system saat submit.\n"
     "• Soft warning AUTO_APPROVED_SELF muncul di response meta.\n"
     "• Budget EQUIPMENT MA-04 naik 22 juta; total budget naik 22 juta."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot chain card menampilkan step PM = 'system · Self-approved (PM = requester)'."],
])


# ---------- Skenario 6 ----------
h1(doc, "4.6  Skenario 6 — Full Chain oleh Non-PM (Requester Finance)")
p(doc, "Tujuan: Uji chain penuh dengan PM step yang tidak auto-skip.")
scenario_table([
    ["Aktor",         "Eka (FINANCE, requester dengan scope all) → Budi (PM Sinar Jaya, step 1) → Eka sendiri (Finance, tidak auto-skip) → Andi (Director)."],
    ["Precondition",  "Sinar Jaya HQ Tower Approved."],
    ["Langkah",
     "1) Login Eka.\n"
     "2) Budget requests → New request.\n"
     "3) Project Sinar Jaya HQ Tower, type Increase, source MA CONTINGENCY.\n"
     "4) Amount 75.000.000. Justification: 'Menaikkan cadangan pondasi karena slippage supplier rebar.'\n"
     "5) Submit for approval.\n"
     "6) Chain: PM(Budi) → Finance(Eka) → Director(Andi). Status → PendingPM (Eka bukan PM Sinar Jaya).\n"
     "7) Logout Eka → login Budi. Approvals → Budget request → Approve. Status → PendingFinance.\n"
     "8) Logout Budi → login Eka. Approvals → Approve (Finance tidak auto-skip). Status → PendingDirector.\n"
     "9) Logout Eka → login Andi. Approve. Terminal → Applied."],
    ["Hasil Diharapkan",
     "• 3 langkah nyata (bukan auto-skip).\n"
     "• Notifikasi BUDGET_REQUEST_STEP_PENDING mengalir Budi → semua FINANCE (org-wide) → semua DIRECTOR.\n"
     "• Setelah Applied: CONTINGENCY MA naik 75jt, totalPlanned naik 75jt, semua PM project (Budi) dan requester (Eka) menerima APPLIED."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot chain card di ketiga tahap + Applied final."],
])


# ---------- Skenario 7 ----------
h1(doc, "4.7  Skenario 7 — Budget Request Transfer (Net-Zero)")
p(doc, "Tujuan: Uji tipe Transfer yang tidak mengubah totalPlanned tapi mereshuffle MA.")
scenario_table([
    ["Aktor",         "Budi (PM Sinar Jaya = requester → PM step auto-skip) → Eka."],
    ["Precondition",  "Sinar Jaya HQ Tower Approved. Setelah Skenario 4-6 tidak masalah — angka acuan disesuaikan dengan state terkini."],
    ["Langkah",
     "1) Login Budi. Budget requests → New request.\n"
     "2) Project Sinar Jaya HQ Tower, type Transfer, source MA MARKETING, target MA TRAVEL.\n"
     "3) Amount 20.000.000. Justification: 'Skip drone launch teaser — realokasi ke tambahan site visit klien Q3.'\n"
     "4) Preview 'Projected impact' menampilkan MARKETING baru = current − 20jt, TRAVEL baru = current + 20jt.\n"
     "5) Submit. PM auto-skip. Status → PendingFinance.\n"
     "6) Login Eka → Approve. Terminal → Applied."],
    ["Hasil Diharapkan",
     "• MARKETING plannedAmount turun 20jt.\n"
     "• TRAVEL plannedAmount naik 20jt.\n"
     "• totalPlanned TIDAK berubah (net delta = 0).\n"
     "• Row Budget Request menyimpan appliedBudgetDetailBefore/After untuk MARKETING dan appliedTargetDetailBefore/After untuk TRAVEL.\n"
     "• Uji negatif: naikkan amount ke 100jt (> planned MARKETING) → server harus tolak dengan error headroom."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot Budget detail sebelum & sesudah Transfer (kedua MA berubah) + row Budget Request."],
])


# ---------- Skenario 8 ----------
h1(doc, "4.8  Skenario 8 — Reject Budget Request → Revise → Applied")
p(doc, "Tujuan: Uji reject di step manapun dan alur revise oleh owner.")
scenario_table([
    ["Aktor",         "Budi (requester) → Eka (reject) → Budi (revise + resubmit) → Eka (approve)."],
    ["Precondition",  "Sinar Jaya HQ Tower Approved."],
    ["Langkah",
     "1) Login Budi. Budget requests → New request.\n"
     "2) Project Sinar Jaya HQ Tower, type Increase, source MA OTHER, amount 6.000.000, justification 'Buffer petty expenses.'\n"
     "3) Submit. PM auto-skip → PendingFinance.\n"
     "4) Login Eka → Reject dengan reason 'Bundle ke CONTINGENCY, jangan pakai OTHER; mohon revisi.'\n"
     "5) Notifikasi BUDGET_REQUEST_REJECTED masuk ke Budi.\n"
     "6) Login Budi → Budget requests → filter Rejected → buka → klik Revise & reopen.\n"
     "7) Status kembali ke Draft. Klik Edit, ganti source MA ke CONTINGENCY, ubah justification: 'Menambah CONTINGENCY untuk buffer petty expenses; menggantikan permintaan sebelumnya yang salah kategori.'\n"
     "8) Submit ulang → PM auto-skip → PendingFinance.\n"
     "9) Login Eka → Approve. Terminal → Applied."],
    ["Hasil Diharapkan",
     "• rejectedBy, rejectedAt, rejectReason tercatat di row.\n"
     "• Field notes di-prepend dengan '[Rejected on <iso>] <reason>'.\n"
     "• Setelah Revise, approvalChain dikosongkan; submittedAt di-reset saat submit ulang.\n"
     "• AuditLogs mencatat REJECT, REVISE, SUBMIT, APPROVE, APPLY (5 baris)."],
    ["Hasil Aktual",  "________________________________________"],
    ["Status",        "☐ PASS  ☐ FAIL  ☐ BLOCKED  ☐ SKIPPED"],
    ["Bukti",         "Screenshot alur reject → revise → applied dengan timeline chain lengkap."],
])


# ------------------------------------------------------------------
# BAB 5 — Non-Fungsional & Regressi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Skenario Non-Fungsional & Regressi")

h1(doc, "5.1  Uji Non-Fungsional")
table(doc,
      ["ID", "Uji", "Target", "Aktual", "Status"],
      [
          ["NF-1", "Waktu Save budget dengan 8 MA (Skenario 1 langkah 6)",           "≤ 2 detik", "____ detik", "☐"],
          ["NF-2", "Approvals Inbox load time untuk Eka setelah 4 Budget Request",   "≤ 3 detik", "____ detik", "☐"],
          ["NF-3", "Notifikasi email BUDGET_STEP_PENDING ke Andi (Skenario 2)",      "Diterima dalam 5 menit", "____ menit", "☐"],
      ])

h1(doc, "5.2  Uji Regressi RBAC")
table(doc,
      ["ID", "Uji", "Ekspektasi", "Status"],
      [
          ["REG-1", "PM Citra coba akses Budget Sinar Jaya HQ Tower via URL langsung",
           "Response PermissionError — scope own menolak", "☐ PASS  ☐ FAIL"],
          ["REG-2", "Supervisor Fajar login → cek sidebar",
           "Menu Budgets & Budget requests TIDAK muncul", "☐ PASS  ☐ FAIL"],
          ["REG-3", "Employee Gita coba akses #/budgets via URL langsung",
           "Redirect ke Dashboard + toast 'You do not have access to that module.'", "☐ PASS  ☐ FAIL"],
          ["REG-4", "Budget Approved (Sinar Jaya) coba di-Edit grid",
           "Tombol Edit hidden; server tolak upsert dengan error transisi", "☐ PASS  ☐ FAIL"],
          ["REG-5", "Budget Request Decrease dengan amount > headroom",
           "Error 'Amount melebihi headroom (planned − realized − outstanding)'", "☐ PASS  ☐ FAIL"],
          ["REG-6", "Budget Request Transfer target = source",
           "Client validation menolak; server juga tolak dengan validation error", "☐ PASS  ☐ FAIL"],
      ])


# ------------------------------------------------------------------
# BAB 6 — Checklist & Sign-Off
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Checklist Tester & Sign-Off")

h1(doc, "6.1  Checklist Eksekusi")
table(doc,
      ["#", "Skenario", "Status", "Catatan"],
      [
          ["S1", "Citra membuat Budget MediCare (Draft, 830M)",              "☐ PASS  ☐ FAIL", "________________"],
          ["S2", "Submit → Finance approve → Director approve → Approved",    "☐ PASS  ☐ FAIL", "________________"],
          ["S3", "Reject → Revise → Resubmit Budget Core Banking",            "☐ PASS  ☐ FAIL", "________________"],
          ["S4", "Budget Request Increase 3.5M (Finance-only, Applied)",       "☐ PASS  ☐ FAIL", "________________"],
          ["S5", "Budget Request Increase 22M (PM auto-skip)",                 "☐ PASS  ☐ FAIL", "________________"],
          ["S6", "Budget Request 75M oleh Finance (full 3-step chain)",         "☐ PASS  ☐ FAIL", "________________"],
          ["S7", "Budget Request Transfer 20M (net-zero)",                     "☐ PASS  ☐ FAIL", "________________"],
          ["S8", "Budget Request Reject → Revise → Applied",                   "☐ PASS  ☐ FAIL", "________________"],
          ["NF", "3 uji non-fungsional",                                       "☐ PASS  ☐ FAIL", "________________"],
          ["REG","6 uji regressi RBAC",                                        "☐ PASS  ☐ FAIL", "________________"],
      ])

h1(doc, "6.2  Ringkasan Hasil")
table(doc,
      ["Metrik", "Nilai"],
      [
          ["Total skenario fungsional", "8"],
          ["Total item non-fungsional & regressi", "9"],
          ["PASS", "________"],
          ["FAIL", "________"],
          ["BLOCKED", "________"],
          ["Persentase PASS", "________ %"],
          ["Nama Tester", "________________"],
          ["Tanggal Uji", "________________"],
          ["Tanda Tangan", "________________"],
      ])


# ------------------------------------------------------------------
# BAB 7 — Rollback / Cleanup
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Rollback / Cleanup")

p(doc,
  "Simulasi ini tidak merusak data referensi (tidak seperti Skenario 4-5 "
  "pada dokumen Simulasi Login & Identitas). Namun ia meninggalkan "
  "jejak state pada database:")

bullets(doc, [
    "Budget MediCare naik dari Draft ke Approved (Skenario 1-2).",
    "Budget Core Banking ikut Approved (Skenario 3).",
    "Beberapa Budget Request Applied yang mengubah plannedAmount MA Sinar Jaya (Skenario 4-8).",
])

h1(doc, "7.1  Prosedur Cleanup")
numbered(doc, [
    "Hapus row-row Budget Request baru dari sheet BudgetRequests (semua yang bukan hasil seed).",
    "Kembalikan plannedAmount MA Sinar Jaya sesuai seed: SALARY 2.5B, TOOLS 300M, TRAVEL 200M, EQUIPMENT 800M, MARKETING 50M, TRAINING 100M, CONTINGENCY 500M, OTHER 50M.",
    "Turunkan Budgets.totalPlanned Sinar Jaya kembali ke 4.500.000.000 dan MediCare ke 800.000.000.",
    "Ganti status MediCare ke Draft dan Core Banking ke Submitted; kosongkan approvedBy / approvedAt / approvalChain.",
])

callout(doc, "tip", "Shortcut Cleanup",
  "Cara termudah: hapus row-row terkait di semua sheet Budget lalu "
  "jalankan seedDemoData() sekali lagi — fungsi itu idempotent, akan "
  "me-recreate baris sesuai spec awal (skip yang sudah ada). Kalau "
  "ingin bersih total, hapus SELURUH row di ketiga sheet (Budgets, "
  "BudgetDetails, BudgetRequests) lalu jalankan seedBudgets + "
  "seedBudgetRequests.")


# ------------------------------------------------------------------
# BAB 8 — Rujukan
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Rujukan Teknis")

h1(doc, "8.1  Kode Inti")
table(doc,
      ["File", "Fungsi Kunci"],
      [
          ["src/00-config/Config.gs",                       "APPROVAL.BUDGET_DIRECTOR_THRESHOLD, APPROVAL.BUDGET_REQUEST_PM_THRESHOLD, APPROVAL.BUDGET_REQUEST_DIRECTOR_THRESHOLD"],
          ["src/00-config/Enums.gs",                        "BUDGET_STATUS, BUDGET_REQUEST_STATUS, BUDGET_REQUEST_TYPE, NOTIFICATION_TYPE.BUDGET_*"],
          ["src/04-services/BudgetService.gs",              "upsert, submit, approve, reject, revise, applyBudgetRequest, MA code generator"],
          ["src/04-services/BudgetRequestService.gs",       "create, submit, approve, reject, revise, _finalizeApproval (auto-Apply)"],
          ["src/04-services/ApprovalService.gs",            "buildBudgetChain, buildBudgetRequestChain, _autoSkipSelfApprovals, _pmOrOmStep"],
          ["src/04-services/NotificationService.gs",        "emitBudget*, emitBudgetRequest*"],
          ["src/05-validators/BudgetValidator.gs",          "Validation plannedAmount, fiscalYear, kategori unik"],
          ["src/05-validators/BudgetRequestValidator.gs",   "Validation justification length, decrease headroom, transfer shape"],
          ["src/ui/modules/budget/*",                       "Client controller list + form + detail Budget"],
          ["src/ui/modules/budgetRequest/*",                "Client controller list + form + detail Budget Request"],
          ["src/07-triggers/SeedDemoData.gs",               "seedBudgets, seedBudgetRequests, seedDemoUsers"],
      ])

h1(doc, "8.2  Dokumen Terkait")
table(doc,
      ["Dokumen", "Lokasi", "Kegunaan"],
      [
          ["Panduan RBAC",                     "docs/panduan-role-rbac.md",             "Matriks permission per role."],
          ["Skema database",                    "docs/02-database-and-relationships.md", "Detail tabel Budgets/BudgetDetails/BudgetRequests."],
          ["UI & workflow",                     "docs/03-ui-and-workflows.md",           "Workflow visual seluruh modul."],
          ["Template UAT umum",                 "docs/10-uat-template.md",               "Template UAT umum."],
          ["Simulasi Login & Identitas",        "docs/11-simulasi-login-identitas.md",   "Simulasi identity dan RBAC."],
          ["Sumber Markdown dokumen ini",       "docs/12-simulasi-modul-budget.md",      "Versi Markdown; sumber kebenaran."],
      ])

h1(doc, "8.3  Threshold Snapshot")
p(doc,
  "Bila threshold di Config.APPROVAL berubah, sinkronkan dokumen ini "
  "dan label 'chain rule' di client (Budget.js.html renderChainCard + "
  "BudgetRequest.js.html renderChainCard). Snapshot per publikasi "
  "dokumen v1.0:")

table(doc,
      ["Konstanta", "Nilai Snapshot"],
      [
          ["BUDGET_DIRECTOR_THRESHOLD",         "IDR 50.000.000"],
          ["BUDGET_REQUEST_PM_THRESHOLD",       "IDR  5.000.000"],
          ["BUDGET_REQUEST_DIRECTOR_THRESHOLD", "IDR 50.000.000"],
      ])


path = save(doc, "12-Simulasi-Modul-Budget.docx")
print(f"[OK] Wrote: {path}")
