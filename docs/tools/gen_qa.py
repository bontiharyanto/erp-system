"""Generate Word file: 6. Q&A / FAQ (Bahasa Indonesia)."""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Tanya Jawab dan Kumpulan FAQ",
    subtitle="Jawaban Cepat atas Pertanyaan Umum LA ITPS ERP",
    doc_type="Q & A / FAQ",
)


def qa(question: str, answer: str) -> None:
    """Render one Q + A pair in a consistent visual style."""
    para_q = doc.add_paragraph()
    run_q = para_q.add_run(f"Q: {question}")
    run_q.font.bold = True
    para_q.paragraph_format.space_before = None
    para_q.paragraph_format.space_after = None

    para_a = doc.add_paragraph()
    para_a.add_run(f"A: {answer}")


# ------------------------------------------------------------------
# BAB 1 — Pengantar FAQ
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Pengantar")

h1(doc, "1.1  Cara Menggunakan Dokumen Ini")
p(doc,
  "Dokumen ini mengumpulkan pertanyaan yang paling sering diajukan oleh "
  "pengguna dan tim operasional LA ITPS ERP. FAQ dikelompokkan per topik "
  "besar sehingga Anda dapat langsung menuju bagian yang relevan. Untuk "
  "isu yang tidak tercakup di sini, silakan konsultasikan Panduan "
  "Troubleshooting atau hubungi Administrator IT.")

h1(doc, "1.2  Konvensi Q/A")
bullets(doc, [
    "Q: pertanyaan yang tipikal dari user/administrator",
    "A: jawaban dan langkah singkat; untuk penjelasan lengkap, dokumen terkait dirujuk",
    "Referensi silang menggunakan format 'lihat Panduan <X> Bab <Y>'",
])


# ------------------------------------------------------------------
# BAB 2 — Umum & Akun
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Umum dan Akun")

qa("Bagaimana cara mendaftar akun baru di LA ITPS ERP?",
   "User baru dibuatkan oleh Administrator IT melalui menu Settings → Users. "
   "Anda tidak dapat self-register; hubungi HR untuk request akun setelah "
   "kepegawaian tercatat.")

qa("Password saya lupa, bagaimana meresetnya?",
   "Klik 'Lupa password?' di halaman login. Isi email kantor Anda. Email "
   "reset akan diterima dalam beberapa detik dan berlaku 30 menit.")

qa("Apakah bisa login dari HP?",
   "Ya. Web App dirancang responsive sehingga dapat digunakan dari peramban "
   "HP (Chrome/Safari terbaru). Fitur unggah file dan tanda tangan foto "
   "sepenuhnya didukung.")

qa("Berapa lama session saya bertahan?",
   "8 jam sejak login berhasil. Setelah lewat, sistem akan meminta Anda "
   "login ulang tanpa kehilangan draft yang tersimpan.")

qa("Kenapa saya tiba-tiba logout otomatis?",
   "Bisa karena (1) session sudah 8 jam, (2) admin mengubah role/status "
   "akun Anda, atau (3) deployment baru dengan URL berubah. Login ulang "
   "menggunakan URL terbaru dari admin.")

qa("Apakah data saya aman?",
   "Ya. Password disimpan sebagai hash SHA-256 dengan salt, akses dibatasi "
   "domain organisasi, session diinvalidasi bila terdeteksi perubahan "
   "sensitif, dan semua mutasi tercatat di AuditLogs.")


# ------------------------------------------------------------------
# BAB 3 — Peran dan Akses
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Peran dan Akses")

qa("Mengapa saya tidak melihat menu Reports?",
   "Modul Reports dibatasi ke Head of Operations, Lead Operation Manager, "
   "Manager On-site, dan Finance. Employee dan Supervisor secara default "
   "tidak melihat menu ini.")

qa("Saya seorang Employee, mengapa saya tidak melihat menu Petty Cash, "
   "Cash Advance biasa, dan Expenses?",
   "Sesuai kebijakan operasional, Employee hanya mengelola Pengajuan "
   "Operasional (Field Ops Cash Advance). Modul lain dialokasikan kepada "
   "peran yang berwenang. Bila Anda merasa membutuhkannya, ajukan permintaan "
   "role review ke atasan langsung Anda.")

qa("Bisakah saya memiliki dua role sekaligus?",
   "Tidak. Satu akun hanya memiliki satu role aktif. Bila Anda perlu "
   "berpindah peran (mis. dari PM menjadi OM), admin akan memperbarui "
   "role akun Anda dan seluruh session sebelumnya akan diinvalidasi.")

qa("Apa perbedaan Head of Operations, Lead Operation Manager, dan "
   "Manager On-site?",
   "Head of Operations = eksekutif tertinggi operasional; Lead Operation "
   "Manager = mengawasi banyak project sekaligus dan supervisi PM; Manager "
   "On-site = manajer harian di setiap project yang ditugaskan.")

qa("Saya menjadi supervisor beberapa project — apa yang saya lihat?",
   "Anda melihat data pada scope 'team': hanya project yang Anda supervisi, "
   "anggota tim yang tergabung, dan pengajuan Field Ops CA dari mereka.")


# ------------------------------------------------------------------
# BAB 4 — Cash Advance
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Cash Advance")

qa("Apa perbedaan 'New cash advance' dan 'Pengajuan Operasional'?",
   "New cash advance = Cash Advance General, dipakai untuk panjar kantor "
   "rutin (mis. perjalanan dinas eksekutif, event, entertainment). "
   "Pengajuan Operasional = Field Ops CA, khusus untuk kunjungan lapangan "
   "berbasis tiket dan tercatat pada Budget Line project.")

qa("Kenapa saya sebagai Employee tidak melihat tombol 'New cash advance'?",
   "Karena Employee hanya menggunakan Pengajuan Operasional yang selalu "
   "terikat project dan Budget Line. Tombol 'New cash advance' otomatis "
   "disembunyikan untuk Employee.")

qa("Mengapa 'Belum ada Budget Line di project ini' padahal saya lihat "
   "sudah ada budget?",
   "Pastikan budget project berstatus Approved (bukan Draft/Pending). "
   "Setelah approve, refresh halaman Field Ops CA — cache akan diperbarui.")

qa("Berapa nilai maksimum yang bisa saya ajukan sebagai Field Ops CA?",
   "Secara sistem tidak ada plafon maksimum, tetapi rantai approval "
   "bertambah panjang untuk nilai besar: Supervisor → PM → OM (>5jt) → "
   "Finance (>20jt) → Head of Operations (>50jt).")

qa("Kapan settlement harus saya selesaikan?",
   "Maksimum 10 hari kalender sejak dana dicairkan. Sistem mengirim "
   "pengingat pada T-3, T0, T+1, T+3, dan T+7.")

qa("Ada sisa dana setelah kunjungan — bagaimana?",
   "Wajib dikembalikan ke Finance. Setelah Anda transfer dana kembali, "
   "informasikan Finance untuk mencatat nomor referensi setoran melalui "
   "'Record excess refund' sebelum settlement dapat difinalisasi.")

qa("Bagaimana bila realisasi lebih besar dari RAB?",
   "Selisih di atas RAB harus disetujui Manager On-site. Bila melebihi "
   "batas approval PM, akan naik ke OM. Bukti nota tetap wajib.")

qa("Bisakah saya membatalkan draft Field Ops CA yang belum di-submit?",
   "Ya. Buka draft → tombol 'Delete draft'. Draft yang sudah pernah submit "
   "tidak bisa dihapus, hanya di-reject melalui alur reject.")


# ------------------------------------------------------------------
# BAB 5 — Budget dan Expense
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Budget dan Expense")

qa("Apa itu MA (Mata Anggaran)?",
   "MA adalah kode akuntansi yang mengklasifikasikan pengeluaran (mis. "
   "'MA-002 Transportasi Lokal'). Setiap expense/CA harus dibebankan ke "
   "MA yang sesuai agar realisasi anggaran akurat.")

qa("Mengapa Budget Request saya ditolak validasi?",
   "Cek: (1) justifikasi minimum 15 karakter, (2) nominal > 0, (3) untuk "
   "transfer, sourceMaCode ≠ targetMaCode dan berada di project + fiscal "
   "year yang sama.")

qa("Kapan Expense butuh approval Head of Operations?",
   "Bila nilai melebihi IDR 20.000.000. Di bawah itu, cukup PM (≤ 5 juta) "
   "atau PM → Finance (5–20 juta).")

qa("Kenapa saya harus unggah nota untuk expense?",
   "Untuk audit dan compliance. Semua expense di atas IDR 100.000 wajib "
   "menyertakan nota/kwitansi asli dalam format JPG/PDF.")


# ------------------------------------------------------------------
# BAB 6 — Approval dan Workflow
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Approval dan Workflow")

qa("Saya adalah PM, apakah bisa approve pengajuan yang saya buat sendiri?",
   "Untuk Expense, sistem akan skip step PM bila requester = PM dan naik "
   "ke tahap berikutnya (Finance). Untuk CA, tidak diperbolehkan self-"
   "approval — pengajuan tetap harus di-approve oleh atasan.")

qa("Project saya memiliki 2 PM aktif. Siapa yang harus approve?",
   "Step PM otomatis disubstitusi ke Lead Operation Manager untuk "
   "menghindari kebingungan siapa yang berwenang. Ini disebut 'Co-PM "
   "substitution'.")

qa("PM saya sudah handover ke PM baru, bagaimana dengan approval yang "
   "pending?",
   "Handover memindahkan seluruh approval pending secara atomik ke PM "
   "baru. PM lama tidak lagi menerima notifikasi untuk project tersebut.")

qa("Bagaimana bila approver saya sedang cuti?",
   "Hubungi Administrator IT untuk sementara mengalihkan role (mis. PM "
   "menjadi OM) melalui panel Users. Setelah kembali cuti, role dikembalikan.")


# ------------------------------------------------------------------
# BAB 7 — Issue & Escalation
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Issue dan Eskalasi")

qa("Kenapa dropdown assignee saya hanya menampilkan Supervisor?",
   "Untuk Employee, dropdown dibatasi ke atasan langsung supaya escalation "
   "dapat berjalan otomatis. Bila Supervisor tidak merespons dalam SLA, "
   "sistem akan naik ke PM → OM → Head of Operations.")

qa("Berapa lama SLA response issue?",
   "Urgent: 1 jam per level; High: 2 jam; Medium: 4 jam; Low: 1 hari "
   "kerja. Semua dihitung dalam jam kerja (Senin–Jumat, 08:00–17:00 WIB).")

qa("Apakah weekend dan hari libur dihitung?",
   "Tidak. Perhitungan SLA menggunakan jam kerja saja. Deadline yang "
   "jatuh di weekend / libur otomatis digeser ke jam kerja berikutnya.")

qa("Bisakah saya menandai issue sebagai 'Not applicable' tanpa resolve?",
   "Ya, gunakan tombol 'Close as Not Applicable' + berikan alasan. Aksi "
   "ini tercatat di audit dan tidak memengaruhi SLA statistik.")


# ------------------------------------------------------------------
# BAB 8 — Notifikasi & Integrasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Notifikasi dan Integrasi")

qa("Bagaimana cara menghubungkan Telegram bot?",
   "Buka Preferences → tab Telegram → klik 'Generate link code'. Salin "
   "kode + kirim ke bot melalui /link <kode>. Bot membalas 'Berhasil' "
   "dan mulai menerima notifikasi.")

qa("Apakah Telegram dan Google Chat wajib?",
   "Tidak. Keduanya opsional dan bisa dinonaktifkan admin melalui feature "
   "flag. Email dan Bell in-app tetap aktif untuk semua user.")

qa("Kenapa notifikasi email saya kadang telat?",
   "Notifikasi diproses oleh worker setiap 1 menit. Delay < 2 menit adalah "
   "normal. Bila melebihi 10 menit, cek status di sheet Notifications atau "
   "hubungi admin.")

qa("Semua notifikasi tiba-tiba dalam Bahasa Indonesia — apakah ada versi "
   "Bahasa Inggris?",
   "Sejak Phase 3k, seluruh notifikasi menggunakan Bahasa Indonesia formal "
   "sebagai standar organisasi. Versi Bahasa Inggris tidak lagi disediakan.")

qa("Bisakah saya nonaktifkan notifikasi Cash Advance?",
   "Ya, per kategori. Buka Preferences → toggle 'Cash Advance' pada channel "
   "yang diinginkan. Untuk kategori kritikal (Security, Password), "
   "notifikasi email tidak dapat dinonaktifkan demi keamanan.")


# ------------------------------------------------------------------
# BAB 9 — Data, Kinerja, Integritas
# ------------------------------------------------------------------
chapter_break(doc, "BAB 9", "Data, Kinerja, dan Integritas")

qa("Berapa banyak data yang bisa ditangani Google Sheets?",
   "Batas sheet: 10 juta cell per spreadsheet. Untuk LA ITPS ERP, batas "
   "praktis adalah ~50.000 transaksi per modul. Bila mendekati, admin "
   "harus mengarsipkan data lama ke sheet terpisah.")

qa("Kenapa halaman list Cash Advance lambat?",
   "Sejak patch performa Phase 3k, list menggunakan mode 'light' yang "
   "menghindari lookup mahal. Bila masih lambat, pastikan versi terbaru "
   "sudah di-deploy dan bila > 500 baris, terapkan filter default.")

qa("Bagaimana cara ekspor semua data untuk backup manual?",
   "File → Download → PDF/XLSX. Untuk backup per-sheet gunakan File → "
   "Download → Comma Separated Values. Backup skala besar sebaiknya via "
   "duplikasi spreadsheet: File → Make a copy.")

qa("Apakah delete data benar-benar menghapus dari sistem?",
   "Sistem menggunakan soft-delete untuk sebagian besar entitas — record "
   "ditandai isDeleted=true tapi tetap ada di sheet. Ini menjaga jejak "
   "audit dan memungkinkan recovery cepat.")


# ------------------------------------------------------------------
# BAB 10 — Development & Kontribusi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 10", "Development dan Kontribusi")

qa("Bagaimana cara menjadi kontributor?",
   "Buat request access ke repository GitHub organisasi, familiar dengan "
   "arsitektur (baca Dokumentasi Teknis), dan ikuti proses PR review. "
   "Coding standard tersedia di docs/panduan-role-rbac.md dan README.")

qa("Apakah ada environment Staging?",
   "Ya. Setiap organisasi disarankan menyiapkan 3 environment: Dev, "
   "Staging, Production. Konfigurasi environment dibedakan melalui "
   "spreadsheet ID + web app URL di .clasp.json.")

qa("Bagaimana menambah field baru pada Cash Advance tanpa breaking?",
   "1) Tambahkan kolom di CashAdvanceRepository.columns; 2) tambahkan ke "
   "migrateFieldOpsCashAdvance atau migrasi lain; 3) update validator + "
   "service; 4) update UI. Kolom baru harus default null / 0 agar data "
   "lama tetap valid.")

qa("Bisakah saya menambah channel notifikasi (misal Slack, WhatsApp)?",
   "Ya. Ikuti pola TelegramService / GoogleChatService: buat service baru, "
   "worker antrian, integrasi ke NotificationService.emit*, tambah feature "
   "flag, dan update Preferences UI. Referensi: BAB 9 Dokumentasi Teknis.")


# ------------------------------------------------------------------
# BAB 11 — Kebijakan dan Kepatuhan
# ------------------------------------------------------------------
chapter_break(doc, "BAB 11", "Kebijakan dan Kepatuhan")

qa("Berapa lama audit log disimpan?",
   "Retention default 365 hari. Log lebih lama dapat diarsipkan admin ke "
   "sheet terpisah untuk kepentingan audit tahunan.")

qa("Siapa saja yang bisa melihat rekening bank saya di CA?",
   "Owner (Anda), Finance, dan Administrator. Peran lain tidak melihat "
   "kolom rekening dalam UI.")

qa("Apakah data dienkripsi?",
   "Data at-rest dienkripsi oleh Google Workspace (AES-256). Data in-"
   "transit menggunakan TLS 1.2+. Password disimpan sebagai hash + salt.")

qa("Bagaimana bila terjadi insiden kebocoran data?",
   "Ikuti prosedur Incident Response di Panduan Administrasi BAB 9. "
   "Langkah utama: isolasi akun, rotasi kredensial, kumpulkan bukti, "
   "eskalasi ke management, dan susun postmortem.")


# ------------------------------------------------------------------
# BAB 12 — Bantuan
# ------------------------------------------------------------------
chapter_break(doc, "BAB 12", "Bantuan dan Kontak")

qa("Saya menemukan bug — kemana melapor?",
   "Buat tiket melalui Issues (kategori 'System/Bug') dengan judul jelas, "
   "langkah reproduksi, dan screenshot bila memungkinkan. Untuk isu "
   "kritikal, hubungi Administrator IT segera melalui saluran darurat.")

qa("Ada permintaan fitur baru — kemana menyampaikan?",
   "Susun proposal ringkas (masalah, solusi, benefit, risiko) lalu "
   "sampaikan ke IT Steering Committee melalui atasan langsung. Fitur "
   "yang disetujui akan masuk backlog development.")

qa("Bagaimana cara mendapatkan pelatihan?",
   "Handbook (PPT) dan dokumentasi ini tersedia di docs/. Sesi pelatihan "
   "onboarding biasanya dijadwalkan tiap kuartal atau on-demand untuk "
   "batch user baru — koordinasi dengan HR/IT.")

callout(doc, "note", "Dokumen Rujukan",
  "1. Dokumentasi Teknis — untuk pengembang & arsitek\n"
  "2. Panduan Administrasi — untuk admin IT & operasional\n"
  "3. Panduan Pengguna — untuk semua user aplikasi\n"
  "4. Panduan Migrasi — untuk rilis dan upgrade versi\n"
  "5. Panduan Troubleshooting — untuk isu operasional harian\n"
  "6. FAQ (dokumen ini) — untuk jawaban cepat")


path = save(doc, "6-Q-and-A-FAQ.docx")
print(f"[OK] Wrote: {path}")
