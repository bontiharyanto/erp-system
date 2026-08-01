"""Generate Word file: 5. Troubleshooting Guide (Bahasa Indonesia)."""

from docx_common import (
    bullet, bullets, callout, chapter_break, code, h1, h2, h3,
    new_document, numbered, p, save, table,
)


doc = new_document(
    title="Panduan Troubleshooting",
    subtitle="Diagnosis dan Penyelesaian Masalah pada LA ITPS ERP",
    doc_type="Troubleshooting Guide",
)

# ------------------------------------------------------------------
# BAB 1 — Kerangka Kerja Diagnostik
# ------------------------------------------------------------------
chapter_break(doc, "BAB 1", "Kerangka Kerja Diagnostik")

h1(doc, "1.1  Prinsip Umum")
bullets(doc, [
    "Kumpulkan bukti dulu (pesan error, timestamp, user, URL) sebelum mencoba fix",
    "Reproduksi masalah pada Staging bila memungkinkan sebelum menyentuh Produksi",
    "Selalu periksa Executions log di Apps Script Editor untuk konteks server-side",
    "Gunakan DevTools peramban (Console + Network) untuk konteks client-side",
    "Dokumentasikan langkah investigasi dan resolusi untuk knowledge base internal",
])

h1(doc, "1.2  Sumber Data Diagnostik")
table(doc,
      ["Sumber", "Cara Akses", "Kegunaan"],
      [
          ["Apps Script Executions", "Editor → menu Executions", "Log fungsi + stack trace error"],
          ["Notifications sheet", "Buka spreadsheet manual", "Antrian & status delivery notifikasi"],
          ["AuditLogs sheet", "Buka spreadsheet manual", "Jejak mutasi + userId + timestamp"],
          ["Sessions sheet", "Buka spreadsheet manual", "Session aktif per user"],
          ["DevTools Console", "F12 di peramban", "Error JavaScript client"],
          ["DevTools Network", "F12 → tab Network", "RPC call + payload + response"],
      ])

h1(doc, "1.3  Klasifikasi Isu")
table(doc,
      ["Kategori", "Contoh", "Prioritas Default"],
      [
          ["Blocker (P0)", "Web app tidak dapat diakses, seluruh user login gagal", "Segera (SLA 1 jam)"],
          ["Critical (P1)", "Modul kritikal error (CA/Budget/Expense) sebagian user", "SLA 4 jam"],
          ["Major (P2)", "Feature secondary error, workaround tersedia", "SLA 1 hari"],
          ["Minor (P3)", "Cosmetic / usability", "SLA 3 hari"],
      ])


# ------------------------------------------------------------------
# BAB 2 — Error Login dan Otentikasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 2", "Isu Login dan Otentikasi")

h1(doc, "2.1  'Invalid credentials'")
p(doc, "Ciri: pesan error saat submit form login, meskipun password diyakini benar.")
p(doc, "Langkah investigasi:")
numbered(doc, [
    "Pastikan huruf besar/kecil password sama persis (case-sensitive)",
    "Cek AuditLogs untuk aktivitas LOGIN_FAILED user tersebut",
    "Cek status user di Users sheet (kolom status) — 'Locked' atau 'Inactive' harus di-unlock/activate",
    "Bila status Locked, gunakan panel Settings → Users → tombol Unlock",
    "Bila user lupa password, kirim reset dari Users panel",
])

h1(doc, "2.2  'Session is stale. Please sign in again.'")
p(doc, "Ciri: user tiba-tiba dilogout mid-session.")
bullets(doc, [
    "Perubahan role/status oleh admin memicu invalidasi session (by design)",
    "Deployment web app baru dengan URL berubah membuat token lama tidak dikenali",
    "Token expiration lewat SESSION_TTL_MS default 8 jam",
    "Solusi: login ulang; pastikan URL web app yang dibagikan sudah terbaru",
])

h1(doc, "2.3  Email Reset Password Tidak Diterima")
numbered(doc, [
    "Cek folder spam / promotions",
    "Verifikasi email user benar di sheet Employees",
    "Cek kuota MailApp harian — bila terlampaui, tunggu 24 jam atau minta admin retry",
    "Cek Executions untuk error saat sendPasswordReset (mis. HTTP 4xx dari MailApp)",
    "Sebagai workaround, admin bisa membuat password sementara via Users panel",
])


# ------------------------------------------------------------------
# BAB 3 — Error RBAC dan Permission
# ------------------------------------------------------------------
chapter_break(doc, "BAB 3", "Isu RBAC dan Permission")

h1(doc, "3.1  'PermissionError: <resource>.<action>'")
p(doc, "Ciri: user melakukan aksi yang seharusnya boleh dilakukan tetapi ditolak.")
bullets(doc, [
    "Cek role user di Users sheet dan Roles sheet — bandingkan dengan matriks di Permissions.gs",
    "Jalankan seedPermissions bila matriks di kode berbeda dari sheet Permissions",
    "Kosongkan cache dengan flushCaches bila baru mengubah role user",
    "Logout + login ulang oleh user (permissions dimuat saat login)",
])

h1(doc, "3.2  Sidebar Tidak Menampilkan Modul yang Diharapkan")
numbered(doc, [
    "Buka DevTools → Application → Local Storage → cek key erp.permissions",
    "Bandingkan isinya dengan matriks di Permissions.gs untuk role user",
    "Bila list permission kosong/lama, minta user logout + login",
    "Bila tetap salah setelah login, jalankan seedPermissions + deploy ulang",
])

h1(doc, "3.3  User Melihat Data yang Bukan Miliknya")
bullets(doc, [
    "Pastikan endpoint list menggunakan ScopeService.scopeRows",
    "Pastikan endpoint get menggunakan ScopeService.requireRowVisible",
    "Cek scope permission di Permissions.gs — user mungkin punya scope 'all' yang tidak semestinya",
    "Audit di sheet Assignments — jangan sampai ada assignment yang salah mengaitkan user ke project",
])

callout(doc, "danger", "Data Leak Suspect",
  "Bila user melihat data sensitif yang bukan haknya, escalate ke keamanan "
  "internal. Isolasi akun dengan Deactivate, kumpulkan bukti (AuditLogs + "
  "screenshot), buat postmortem, dan rotasi kredensial terkait.")


# ------------------------------------------------------------------
# BAB 4 — Error Cash Advance / Budget
# ------------------------------------------------------------------
chapter_break(doc, "BAB 4", "Isu Cash Advance dan Budget")

h1(doc, "4.1  'Belum ada Budget Line di project ini'")
p(doc, "Ciri: form Field Ops CA tidak menampilkan MA meskipun budget sudah ada.")
numbered(doc, [
    "Verifikasi budget project berstatus Approved (Draft tidak muncul)",
    "Verifikasi budget memiliki BudgetDetails dengan maCode yang valid",
    "Refresh halaman untuk membersihkan cache di frontend",
    "Bila tetap kosong, cek Executions saat memanggil budget.get(id) — pastikan tidak ada error",
])

h1(doc, "4.2  'Validation failed' pada Budget Request")
p(doc, "Ciri: submit budget request ditolak walaupun form tampak lengkap.")
bullets(doc, [
    "Justification wajib minimum 15 karakter",
    "Nominal harus > 0 (untuk Addition dan Transfer)",
    "Transfer wajib mengisi targetMaCode dan sourceMaCode berbeda",
    "MA target harus berada di project + fiscal year yang sama",
])

h1(doc, "4.3  'StateTransitionError' saat Reject Cash Advance")
p(doc, "Ciri: tombol Reject melempar error meski status sepertinya valid.")
numbered(doc, [
    "Cek status record: hanya status Pending* yang boleh di-reject",
    "Pastikan versi produksi sudah include patch IN_CHAIN yang menambahkan PendingSupervisor + PendingOM",
    "clasp push ulang bila masih di versi lama",
])

h1(doc, "4.4  Cash Advance List Loading Lambat")
p(doc, "Ciri: halaman Cash Advances butuh > 10 detik untuk muncul.")
bullets(doc, [
    "Pastikan versi CashAdvanceService.gs menerapkan mode 'light' pada _expand",
    "Cek Executions durasi cashAdvance.list — target < 3 detik untuk 500 baris",
    "Bila > 500 baris, tambahkan filter default (status atau tanggal) untuk mengurangi hasil",
    "Cek Drive quota — panggilan getFileById yang tidak perlu di list akan memperlambat",
])

h1(doc, "4.5  Settlement Gagal Finalize karena 'Excess refund reference belum dicatat'")
p(doc, "Ciri: Finance ingin finalize CA yang selisihnya positif tapi ditolak.")
numbered(doc, [
    "Klik tombol 'Record excess refund' sebelum 'Finalize settlement'",
    "Masukkan nomor referensi transfer bank / bukti setor balik",
    "Setelah tersimpan, tombol Finalize baru dapat diklik",
    "Ini adalah safeguard supaya pengembalian dana selalu tercatat",
])


# ------------------------------------------------------------------
# BAB 5 — Error Notifikasi & Integrasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 5", "Isu Notifikasi dan Integrasi Channel")

h1(doc, "5.1  Notifikasi Email Tidak Terkirim")
numbered(doc, [
    "Cek sheet Notifications — bila status masih 'pending' > 5 menit, worker mungkin tidak jalan",
    "Verifikasi trigger EmailService.processEmailQueue terpasang (Editor → Triggers)",
    "Cek kuota harian MailApp — Workspace 2.000/hari, personal 100/hari",
    "Bila status 'failed', cek kolom lastError untuk pesan detail",
    "Coba kirim manual via processEmailQueue di Editor untuk memicu retry",
])

h1(doc, "5.2  Bot Telegram Tidak Membalas /link")
numbered(doc, [
    "Verifikasi Config.FEATURES.TELEGRAM = true",
    "Verifikasi PROPERTIES TELEGRAM_BOT_TOKEN sudah ter-set",
    "Cek trigger TelegramService.processInboundUpdates aktif",
    "Cek Executions untuk error 401 (token salah) atau 429 (rate limit)",
    "Bila token bocor, generate ulang via BotFather + panggil setupTelegramBot(newToken)",
])

h1(doc, "5.3  'HTTP 0' saat memanggil API eksternal (Telegram / Google Chat)")
bullets(doc, [
    "Ciri: UrlFetchApp gagal dengan HTTP status 0",
    "Kemungkinan: OAuth scope 'script.external_request' belum diberikan",
    "Solusi: pastikan appsscript.json mencantumkan scope tersebut, lalu re-authorize script",
    "Buka fungsi apa saja di Editor → Run → izinkan permintaan izin yang muncul",
])

h1(doc, "5.4  'Blob is not defined' di Apps Script")
p(doc,
  "Ciri: error saat memanggil endpoint yang mengirim payload biner. "
  "Penyebab: Apps Script V8 tidak menyediakan konstruktor Blob global. "
  "Solusi: gunakan duck-typing (cek object.copyBlob) alih-alih instanceof Blob.")


# ------------------------------------------------------------------
# BAB 6 — Error Deployment & Sinkronisasi
# ------------------------------------------------------------------
chapter_break(doc, "BAB 6", "Isu Deployment dan Sinkronisasi")

h1(doc, "6.1  'clasp push failed: script ID not found'")
numbered(doc, [
    "Verifikasi .clasp.json scriptId cocok dengan URL Apps Script Editor",
    "Perhatikan huruf 'i' kecil vs 'l' — mudah tertukar",
    "Cek clasp version >= 2.4",
    "Jalankan clasp login ulang bila muncul error autentikasi",
])

h1(doc, "6.2  clasp push dibatalkan / stuck")
bullets(doc, [
    "Pastikan tidak ada file besar (> 10MB) yang di-track",
    "Cek daftar file di .claspignore untuk memastikan hanya src/ + appsscript.json yang di-push",
    "Bila stuck di file tertentu, coba clasp push -f (force overwrite)",
    "Sebagai fallback, upload manual file yang bermasalah melalui Apps Script Editor UI",
])

h1(doc, "6.3  Perubahan Kode Belum Terlihat di Web App")
numbered(doc, [
    "Setelah clasp push, wajib membuat Deployment baru: Deploy → Manage → Edit → New version",
    "Salin ulang URL bila ada perubahan versi",
    "Broadcast ke user untuk menggunakan URL terbaru",
    "Sebagai alternatif jangka pendek, aktifkan opsi 'Test deployment' untuk verifikasi cepat",
])


# ------------------------------------------------------------------
# BAB 7 — Error Umum (Frontend)
# ------------------------------------------------------------------
chapter_break(doc, "BAB 7", "Isu Umum Frontend")

h1(doc, "7.1  'R is not defined' atau ReferenceError")
p(doc,
  "Ciri: pesan error tampil di toast + Console. Penyebab: variable global "
  "yang belum di-alias di dalam IIFE service, atau import yang lupa.")
numbered(doc, [
    "Cek modul terkait — pastikan const R = ValidatorUtil.R; ada di awal IIFE",
    "Cek urutan file di appsscript.json (kode dependencies harus dimuat lebih dulu)",
    "Jalankan clasp push ulang, deploy versi baru, dan minta user hard-refresh peramban",
])

h1(doc, "7.2  Toast Muncul 'Request failed.' Tanpa Detail")
bullets(doc, [
    "Buka DevTools → Network → cari request api yang berstatus non-200",
    "Klik request tersebut → Response untuk melihat pesan detail",
    "Cek Executions di server untuk trace lengkap",
    "Sertakan requestId di laporan tiket untuk mempercepat investigasi",
])

h1(doc, "7.3  Dropdown Kosong / Data Stale")
bullets(doc, [
    "Hard-refresh peramban (Ctrl+Shift+R / Cmd+Shift+R)",
    "Buka DevTools → Application → Local Storage → hapus semua key erp.*",
    "Bila menggunakan mode incognito, cache biasanya sudah fresh",
    "Cek cache backend: bila perlu, panggil flushCaches di Editor",
])


# ------------------------------------------------------------------
# BAB 8 — Isu Data & Integritas
# ------------------------------------------------------------------
chapter_break(doc, "BAB 8", "Isu Data dan Integritas Referensial")

h1(doc, "8.1  Referensi Orphan (Foreign Key Rusak)")
p(doc,
  "Ciri: modul menampilkan '(tidak diketahui)' untuk nama project/employee. "
  "Penyebab: record referensi telah di-delete tanpa cascade.")
numbered(doc, [
    "Jalankan verifySchema untuk mendapatkan daftar referensi rusak",
    "Untuk setiap orphan: restore record induknya atau update kolom referensi ke null/valid",
    "Perkuat kode delete untuk melempar ConflictError bila masih ada dependensi",
])

h1(doc, "8.2  Duplikat Nomor (advanceNumber, expenseNumber, dll.)")
bullets(doc, [
    "Penyebab: IdGenerator dijalankan tanpa lock (race condition)",
    "Solusi: wrap semua insert dengan LockHelper.withLock",
    "Untuk data duplikat existing, ubah nomor secara manual + catat di audit",
])

h1(doc, "8.3  Nilai Amount Negatif atau Tidak Konsisten")
bullets(doc, [
    "Validator harus mengeksekusi Math.max(0, Number(x) || 0) untuk semua input amount",
    "Untuk RAB / line items, total wajib > 0",
    "Backfill data lama yang bernilai NaN atau string: jalankan skrip normalizeAmount",
])


# ------------------------------------------------------------------
# BAB 9 — Playbook Insiden
# ------------------------------------------------------------------
chapter_break(doc, "BAB 9", "Playbook Insiden")

h1(doc, "9.1  Web App Tidak Bisa Diakses")
numbered(doc, [
    "Verifikasi status Google Workspace (workspace.google.com/status)",
    "Cek apakah spreadsheet ID di .clasp.json masih valid",
    "Buka Editor → coba Run fungsi sederhana (mis. Logger.log('ok'))",
    "Cek Deployments → pastikan versi terakhir masih ada",
    "Redeploy versi terakhir yang stabil bila diperlukan",
    "Broadcast ke user + escalate ke IT manager bila > 15 menit outage",
])

h1(doc, "9.2  Kuota Google Terlampaui")
bullets(doc, [
    "Batas MailApp: 2.000/hari (Workspace), 100/hari (personal)",
    "Batas UrlFetchApp: 20.000 / hari",
    "Batas Trigger executions: 90 menit / hari (Personal), 6 jam / hari (Workspace)",
    "Solusi cepat: nonaktifkan sementara channel yang paling banyak dipakai",
    "Solusi jangka panjang: pindah ke Workspace tier lebih tinggi atau optimalkan worker",
])

h1(doc, "9.3  Data Terhapus tidak Sengaja")
numbered(doc, [
    "Jangan panik — Google Sheets menyimpan Version History otomatis",
    "File → Version history → See version history",
    "Cari versi tepat sebelum penghapusan",
    "Restore versi tersebut ATAU salin data yang hilang secara manual",
    "Jalankan flushCaches dan verifySchema setelah restore",
    "Dokumentasikan insiden — siapa, apa, kapan, bagaimana mencegah",
])

callout(doc, "tip", "Simpan Log Diagnostik",
  "Setelah setiap insiden P0/P1, ekspor Executions log + Notifications sheet "
  "24 jam terakhir. Simpan di folder Postmortems/ agar dapat menjadi referensi "
  "saat insiden serupa terjadi.")


path = save(doc, "5-Troubleshooting-Guide.docx")
print(f"[OK] Wrote: {path}")
