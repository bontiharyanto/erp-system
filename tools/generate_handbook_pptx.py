"""
Generate LA-ITPS ERP handbook slide deck (.pptx) in Bahasa Indonesia.

Structure:
  Cover  →  Intro (agenda, roles overview)
  Common concepts (login, navigation, notifications inbox, approvals inbox,
                   data conventions)
  Per-role sections (Admin, Director, PM, Finance, Employee)
  Client Portal
  Multi-channel notifications (Email + Telegram + Google Chat)
  Common tasks & tips (dark mode, bulk import, calendar sync, reports)
  Troubleshoot + support

Style: concise bullet points, ERP brand accent (blue), ready for in-person
training or self-study. Each slide ≤ 6 bullet lines to stay readable.

Run:
  python3 tools/generate_handbook_pptx.py

Output:
  docs/LA-ITPS-ERP-Handbook.pptx
"""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pathlib import Path


# ---------------------------------------------------------------------------
# Brand palette — matches the ERP web app accent colours (Bootstrap primary
# + support colours used in EmailService templates).
# ---------------------------------------------------------------------------
BRAND_PRIMARY   = RGBColor(0x0D, 0x6E, 0xFD)   # primary blue
BRAND_ACCENT    = RGBColor(0x0D, 0xCA, 0xF0)   # info cyan (approvals)
BRAND_SUCCESS   = RGBColor(0x19, 0x87, 0x54)   # green
BRAND_WARNING   = RGBColor(0xFD, 0x7E, 0x14)   # orange
BRAND_DANGER    = RGBColor(0xDC, 0x35, 0x45)   # red
BRAND_DARK      = RGBColor(0x21, 0x25, 0x29)   # near-black text
BRAND_MUTED     = RGBColor(0x6C, 0x75, 0x7D)   # muted grey
BRAND_BG        = RGBColor(0xF8, 0xF9, 0xFA)   # off-white background


COMPANY_NAME = "LA-ITPS"
DOC_TITLE = f"{COMPANY_NAME} — ERP Handbook"
DOC_SUBTITLE = "Panduan Penggunaan Aplikasi ERP"


# ---------------------------------------------------------------------------
# Helper functions
# ---------------------------------------------------------------------------
def set_slide_bg(slide, rgb):
    """Set slide background to a solid colour."""
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb


def add_title(slide, text, top=Inches(0.4), left=Inches(0.5), width=Inches(9.0),
              size=32, color=BRAND_DARK, bold=True):
    """Add a title text box."""
    tb = slide.shapes.add_textbox(left, top, width, Inches(0.9))
    tf = tb.text_frame
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.LEFT
    run = p.add_run()
    run.text = text
    run.font.name = "Inter"
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    return tb


def add_subtitle(slide, text, top, left=Inches(0.5), width=Inches(9.0),
                 size=14, color=BRAND_MUTED):
    """Add a subtitle text box (subheader style)."""
    tb = slide.shapes.add_textbox(left, top, width, Inches(0.4))
    tf = tb.text_frame
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.LEFT
    run = p.add_run()
    run.text = text
    run.font.name = "Inter"
    run.font.size = Pt(size)
    run.font.color.rgb = color
    return tb


def add_accent_bar(slide, color=BRAND_PRIMARY, top=Inches(1.15),
                   left=Inches(0.5), width=Inches(0.6), height=Inches(0.05)):
    """Add a thin accent bar under the title, brand cue."""
    shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()
    shape.shadow.inherit = False
    return shape


def add_bullets(slide, items, top=Inches(1.5), left=Inches(0.5),
                width=Inches(9.0), height=Inches(5.0), size=16,
                color=BRAND_DARK, line_spacing=1.25):
    """
    Add a bulleted list.
    `items` can be:
      - list of strings (single-level bullets)
      - list of (text, level) tuples for nested bullets (level 0..2)
    """
    tb = slide.shapes.add_textbox(left, top, width, height)
    tf = tb.text_frame
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.word_wrap = True
    for i, item in enumerate(items):
        if isinstance(item, tuple):
            text, level = item
        else:
            text, level = item, 0
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = PP_ALIGN.LEFT
        p.level = level
        p.line_spacing = line_spacing
        prefix = "•  " if level == 0 else ("–  " if level == 1 else "·  ")
        run = p.add_run()
        run.text = prefix + text
        run.font.name = "Inter"
        run.font.size = Pt(size if level == 0 else max(12, size - 2))
        run.font.color.rgb = color if level == 0 else BRAND_MUTED
    return tb


def add_footer(slide, slide_num, total):
    """Add page footer with slide number + doc title."""
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(7.05), Inches(9.0), Inches(0.3))
    tf = tb.text_frame
    tf.margin_left = 0
    tf.margin_right = 0
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.LEFT
    run = p.add_run()
    run.text = f"{DOC_TITLE}"
    run.font.name = "Inter"
    run.font.size = Pt(9)
    run.font.color.rgb = BRAND_MUTED

    tb2 = slide.shapes.add_textbox(Inches(8.5), Inches(7.05), Inches(1.4), Inches(0.3))
    tf2 = tb2.text_frame
    tf2.margin_left = 0
    tf2.margin_right = 0
    tf2.word_wrap = False
    p2 = tf2.paragraphs[0]
    p2.alignment = PP_ALIGN.RIGHT
    run2 = p2.add_run()
    run2.text = f"{slide_num} / {total}"
    run2.font.name = "Inter"
    run2.font.size = Pt(9)
    run2.font.color.rgb = BRAND_MUTED


def add_role_badge(slide, label, color, top=Inches(0.4), left=Inches(8.0),
                   width=Inches(1.5), height=Inches(0.35)):
    """Add a small coloured pill in the top-right showing the section role."""
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()
    tf = shape.text_frame
    tf.margin_left = Inches(0.1)
    tf.margin_right = Inches(0.1)
    tf.margin_top = Inches(0.03)
    tf.margin_bottom = Inches(0.03)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = label.upper()
    run.font.name = "Inter"
    run.font.size = Pt(10)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)


def add_screenshot_placeholder(slide, caption, top=Inches(1.5), left=Inches(5.0),
                                width=Inches(4.5), height=Inches(4.5)):
    """Add a bordered placeholder box for a screenshot to be pasted later."""
    box = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    box.fill.solid()
    box.fill.fore_color.rgb = BRAND_BG
    box.line.color.rgb = BRAND_MUTED
    box.line.width = Pt(1)
    box.shadow.inherit = False
    tf = box.text_frame
    tf.margin_left = Inches(0.2)
    tf.margin_right = Inches(0.2)
    tf.margin_top = Inches(0.2)
    tf.margin_bottom = Inches(0.2)
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = f"[ SCREENSHOT PLACEHOLDER ]\n\n{caption}"
    run.font.name = "Inter"
    run.font.size = Pt(11)
    run.font.italic = True
    run.font.color.rgb = BRAND_MUTED


def add_kv_block(slide, pairs, top, left=Inches(0.5), width=Inches(9.0)):
    """
    Add a key-value block, useful for role summaries.
    `pairs`: list of (label, description) tuples.
    """
    tb = slide.shapes.add_textbox(left, top, width, Inches(0.5) * len(pairs))
    tf = tb.text_frame
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.word_wrap = True
    for i, (label, desc) in enumerate(pairs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = PP_ALIGN.LEFT
        p.line_spacing = 1.3
        r1 = p.add_run()
        r1.text = f"{label}:  "
        r1.font.name = "Inter"
        r1.font.size = Pt(15)
        r1.font.bold = True
        r1.font.color.rgb = BRAND_PRIMARY
        r2 = p.add_run()
        r2.text = desc
        r2.font.name = "Inter"
        r2.font.size = Pt(15)
        r2.font.color.rgb = BRAND_DARK


# ---------------------------------------------------------------------------
# Slide builders — one function per slide type
# ---------------------------------------------------------------------------
def build_cover(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))

    # Big colored side bar for brand
    side = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0),
                                   Inches(0.5), Inches(7.5))
    side.fill.solid()
    side.fill.fore_color.rgb = BRAND_PRIMARY
    side.line.fill.background()

    # Company mark
    add_subtitle(slide, COMPANY_NAME, top=Inches(2.2), left=Inches(1.0),
                 size=18, color=BRAND_PRIMARY)

    # Main title
    tb = slide.shapes.add_textbox(Inches(1.0), Inches(2.6), Inches(8.5), Inches(1.6))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    run = p.add_run()
    run.text = "ERP Handbook"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = BRAND_DARK

    # Subtitle
    add_subtitle(slide, DOC_SUBTITLE, top=Inches(4.2), left=Inches(1.0),
                 size=22, color=BRAND_DARK)
    add_subtitle(slide, "Untuk semua peran: Admin • Director • PM • Finance • Employee",
                 top=Inches(4.75), left=Inches(1.0), size=14, color=BRAND_MUTED)

    # Version / date placeholder
    add_subtitle(slide, "Versi 1.0  •  Diperbarui: 2026",
                 top=Inches(6.5), left=Inches(1.0), size=12, color=BRAND_MUTED)


def build_agenda(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Daftar Isi")
    add_accent_bar(slide)
    add_bullets(slide, [
        "1.  Pengenalan aplikasi dan peran (roles)",
        "2.  Konsep umum — login, navigasi, notifikasi, approval inbox",
        "3.  Panduan Admin — provisioning, master data, backup, health check",
        "4.  Panduan Director — dashboard, approval, reports eksekutif",
        "5.  Panduan Project Manager — project, milestone, budget, issues",
        "6.  Panduan Finance — expense chain, petty cash, cash advance",
        "7.  Panduan Employee — expense, timesheet, assignment",
        "8.  Client Portal — akses klien (read-only)",
        "9.  Multi-channel notifications — Email, Telegram, Google Chat",
        "10. Fitur tambahan — dark mode, bulk import, Calendar sync",
        "11. Troubleshooting dan support",
    ], top=Inches(1.5), size=15)


def build_intro_overview(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Apa itu ERP LA-ITPS?")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sistem ERP internal berbasis Google Workspace (Google Sheets + Apps Script)",
        "Modul: Employees, Clients, Projects, Milestones, Assignments, Budgets, Expenses, Petty Cash, Cash Advances, Timesheets, Issues, Reports",
        "Akses via web browser — desktop maupun mobile",
        "Deployment: internal domain — tidak public / anonymous",
        "Data disimpan di Google Sheets (database) + Google Drive (attachment)",
        ("Skalabilitas: dirancang untuk skala tim 20–200 orang", 0),
    ], top=Inches(1.5), size=15)


def build_roles_overview(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Peran (Roles) dalam Sistem")
    add_accent_bar(slide)
    add_kv_block(slide, [
        ("Admin", "Provisioning user, master data, backup, monitor sistem"),
        ("Director", "Approval level tertinggi, executive reports, oversight"),
        ("Project Manager (PM)", "Kelola project, milestone, team, budget request"),
        ("Operations Manager (OM)", "Oversight lintas project, review PM"),
        ("Finance", "Approve expense, kelola petty cash, cash advance, pembayaran"),
        ("Employee", "Submit expense, timesheet, lihat assignment"),
        ("Client (Portal)", "Read-only akses ke project, milestones, dokumen"),
    ], top=Inches(1.5))


# --- Section: Konsep Umum -------------------------------------------------
def build_login(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Login ke Aplikasi")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Buka URL Web App ERP (dishare Admin lewat email)",
        "Login pakai email + password yang di-provision Admin",
        "Session TTL default 30 hari — tidak sering minta login ulang",
        ("Lupa password: klik \"Forgot password\" → link reset masuk ke inbox email", 0),
        ("Terkunci setelah 5x salah password: hubungi Admin untuk unlock", 0),
        ("Pertama kali login: sistem auto-link akun ke row Employees (via email)", 0),
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Halaman Login")


def build_navigation(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Navigasi Aplikasi")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar kiri — modul yang bisa diakses (tergantung role kamu)",
        "Topbar kanan atas — theme toggle, notification bell, user menu",
        ("Bell (🔔) — pending notifications terbaru", 1),
        ("User dropdown — Profile, Preferences, Change password, Sign out", 1),
        "URL hash-based routing — bisa bookmark halaman tertentu",
        ("Contoh: #/expenses, #/projects, #/preferences", 1),
        "Modul yang tidak boleh diakses tidak akan muncul di sidebar",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Sidebar + Topbar")


def build_bell_inbox(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Notifikasi (Bell Inbox)")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Bell icon di topbar kanan atas menampilkan pending notification",
        "Badge merah = jumlah unread",
        "Kategori notifikasi: Approvals, Budgets, Milestones, Assignments, Timesheets, Petty Cash, Portal, System",
        "Klik notifikasi → deep-link ke halaman resource yang bersangkutan",
        "Mark as read: klik pesan, atau tombol \"Mark all read\"",
        "Preferensi: user menu → Preferences → toggle per-kategori",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Bell inbox dropdown")


def build_approvals_inbox(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Approvals Inbox — Hal yang Butuh Aksi Kamu")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar → Approvals — daftar semua item pending approval kamu",
        "Cakupan: Expenses, Budgets, Cash Advances, Petty Cash, Budget Requests",
        "Grup by resource type + priority",
        "Klik row → detail resource dengan tombol Approve / Reject",
        ("Reject wajib isi alasan (min. 5 karakter)", 0),
        "Volume tinggi: pakai filter + saved views (Phase 2g)",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Approvals inbox list")


def build_data_conventions(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Konvensi Data")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Tanggal: format ISO (YYYY-MM-DD) di sheet; UI menampilkan format Indonesia",
        "Mata uang: IDR default (Rp) — separator ribuan pakai titik",
        ("Contoh: Rp 5.000.000,00", 1),
        "ID resource: prefix + random suffix, contoh EMP_ABC123 (Employee), EXP_XYZ789 (Expense)",
        "Soft-delete: baris tidak dihapus dari sheet, hanya diberi flag isDeleted",
        ("Recovery: cukup unset flag di sheet (Admin)", 1),
        "Audit log: setiap perubahan tercatat di sheet AuditLogs — untuk investigasi",
    ], top=Inches(1.5), size=14)


# --- Section: Admin -------------------------------------------------------
def build_admin_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_PRIMARY)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Panduan Admin"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Provisioning user, master data, backup, monitoring",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_admin_provisioning(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Provisioning User Baru")
    add_role_badge(slide, "ADMIN", BRAND_PRIMARY)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar → Settings → Users → tombol \"New user\"",
        "Isi form: email, role, employee link (opsional), temporary password",
        "Simpan → sistem kirim email welcome berisi credentials sementara",
        ("User wajib ganti password saat login pertama", 0),
        "Kalau email cocok dengan Employees.email → auto-link Users ↔ Employees",
        "Kalau tidak: link manual via Users sheet, kolom employeeId",
    ], top=Inches(1.5), size=15)


def build_admin_master_data(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Master Data (Settings)")
    add_role_badge(slide, "ADMIN", BRAND_PRIMARY)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Departments — struktur organisasi (parent-child)",
        "Positions — jabatan + level + department scoping",
        "Roles — Admin, Director, OM, PM, Finance, Employee, Client",
        "Permissions — per-module CRUD flag (bisa dioverride per role)",
        "Budget Categories — kategori pengeluaran (Travel, Meals, Equipment, dll)",
        "Approval Chains — konfigurasi step approval per resource",
    ], top=Inches(1.5), size=15)


def build_admin_backup_health(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Backup + Health Check")
    add_role_badge(slide, "ADMIN", BRAND_PRIMARY)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Google Sheets otomatis versioned oleh Google — history 30 hari",
        "Manual snapshot: File → Version history → \"Name current version\"",
        "Weekly health check (rekomendasi):",
        ("Jalankan system.health dari deployed URL — harus return {ok: true}", 1),
        ("Review AuditLogs untuk PERMISSION_DENIED yang berulang", 1),
        ("Cek Notifications sheet, kolom emailStatus untuk failed count", 1),
        "Backup Drive folder attachment berkala (recommended: Google Takeout)",
    ], top=Inches(1.5), size=14)


def build_admin_unlock_reseed(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Unlock Akun + Reseed Demo Data")
    add_role_badge(slide, "ADMIN", BRAND_PRIMARY)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Unlock user terkunci (5x salah password):",
        ("Buka sheet Users → cari row user → set failedLoginCount = 0", 1),
        ("Cache otomatis invalidate saat sheet write", 1),
        "Reseed demo data (development / training):",
        ("Apps Script editor → Run function seedDemoData", 1),
        ("Akan hapus + regenerate semua data demo — jangan di production", 1),
        "Password reset paksa: kosongkan cell passwordHash → user set-password saat login",
    ], top=Inches(1.5), size=14)


def build_admin_bulk_import(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Bulk Import Data")
    add_role_badge(slide, "ADMIN", BRAND_PRIMARY)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar → Bulk import — upload CSV",
        "Resource yang didukung: Employees, Clients, Projects, Budget line items, Expenses, Petty Cash",
        "Alur: Download template → edit CSV → upload → dry-run preview → commit",
        "Row cap per file: 500 (Config.IMPORT.MAX_ROWS_PER_FILE)",
        "Validation errors ditampilkan per-row, per-cell dengan pesan jelas",
        "History strip menampilkan hasil import terakhir + download errors CSV",
    ], top=Inches(1.5), size=15)


# --- Section: Director ----------------------------------------------------
def build_director_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_SUCCESS)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Panduan Director"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Approval level tinggi, executive reports, oversight",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_director_dashboard(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Dashboard Director")
    add_role_badge(slide, "DIRECTOR", BRAND_SUCCESS)
    add_accent_bar(slide, color=BRAND_SUCCESS)
    add_bullets(slide, [
        "Ringkas seluruh organisasi — bukan per-project",
        "Cards: Total budget YTD, expenses YTD, cash advance outstanding, timesheet compliance",
        "Chart: Trend spending 6 bulan terakhir",
        "Alert cards: budget overspending, milestone overdue, issue eskalasi",
        "Deep-link ke resource — klik card angka untuk lihat detail",
        "Filter periode: bulan, kuartal, tahun berjalan, custom",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Director dashboard cards")


def build_director_approvals(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Approval Budget + Expense Level Tinggi")
    add_role_badge(slide, "DIRECTOR", BRAND_SUCCESS)
    add_accent_bar(slide, color=BRAND_SUCCESS)
    add_bullets(slide, [
        "Approval chain expense/budget: PM → Finance → Director (untuk nilai besar)",
        "Director auto-selected sebagai approver untuk:",
        ("Expense > Rp 50.000.000 (threshold di Config.APPROVAL.DIRECTOR_MIN_AMOUNT)", 1),
        ("Budget project > Rp 500.000.000", 1),
        "Klik Approvals di sidebar → filter by resourceType (Budget, Expense)",
        "Bisa juga langsung klik notifikasi bell atau email approval",
        "Approve/Reject dengan alasan — audit log tercatat",
    ], top=Inches(1.5), size=14)


def build_director_reports(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Executive Reports")
    add_role_badge(slide, "DIRECTOR", BRAND_SUCCESS)
    add_accent_bar(slide, color=BRAND_SUCCESS)
    add_bullets(slide, [
        "Sidebar → Reports — hanya Director + Admin yang punya akses",
        "Jenis report: Budget vs Actual, Project P&L, Timesheet Utilization, Client Revenue",
        "Format output: PDF (formal) atau XLSX (data lanjut analisis)",
        "Report disimpan otomatis di Drive folder reports/YYYY-MM/",
        "Bisa filter per-departement, per-project, per-periode",
        "Advanced filters + saved views — simpan preset filter untuk reuse",
    ], top=Inches(1.5), size=15)


# --- Section: PM ----------------------------------------------------------
def build_pm_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_WARNING)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Panduan Project Manager"
    run.font.name = "Inter"
    run.font.size = Pt(50)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Kelola project, milestone, team, budget, issues",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_pm_dashboard(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Dashboard PM")
    add_role_badge(slide, "PM", BRAND_WARNING)
    add_accent_bar(slide, color=BRAND_WARNING)
    add_bullets(slide, [
        "Ringkas project-project yang kamu manage",
        "Cards per project: budget spent %, milestone progress %, active issues",
        "Alert: milestone due dalam 7 hari, budget overspending, issue eskalasi",
        "Approval queue: expense team menunggu approval kamu",
        "Deep-link ke setiap project detail via klik card",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "PM dashboard")


def build_pm_project(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Membuat + Kelola Project")
    add_role_badge(slide, "PM", BRAND_WARNING)
    add_accent_bar(slide, color=BRAND_WARNING)
    add_bullets(slide, [
        "Sidebar → Projects → tombol \"New project\"",
        "Isi: nama, client, PM (default kamu), OM, tanggal mulai, target selesai",
        "Setelah save: project row terbuat, otomatis link ke client + PM/OM",
        "Milestones: buat via tab Milestones di project detail",
        ("Nama + deadline; PMS akan generate reminder milestone", 1),
        "Drive folder otomatis dibuat: <ProjectName>/{contracts, photos, reports}",
        "Google Calendar event otomatis dibuat kalau Config.FEATURES.CALENDAR = true",
    ], top=Inches(1.5), size=14)


def build_pm_team(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Team + Assignment")
    add_role_badge(slide, "PM", BRAND_WARNING)
    add_accent_bar(slide, color=BRAND_WARNING)
    add_bullets(slide, [
        "Di project detail → tab Team → tombol \"Assign employee\"",
        "Pilih employee dari dropdown, tentukan role di project, start/end date, capacity %",
        "Employee dapat notifikasi assignment (in-app + email + Telegram kalau opt-in)",
        "Assignment ending soon: 7 hari sebelum end date, PM + Employee dapat reminder",
        "Ubah/end assignment kapan saja — history assignment tersimpan",
        "Capacity planning: dashboard employee menampilkan total % assignment aktif",
    ], top=Inches(1.5), size=15)


def build_pm_budget(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Budget Planning + Request")
    add_role_badge(slide, "PM", BRAND_WARNING)
    add_accent_bar(slide, color=BRAND_WARNING)
    add_bullets(slide, [
        "Di project detail → tab Budget → tombol \"Create budget\"",
        "Tambah line items: kategori, deskripsi, jumlah",
        "Total dihitung otomatis; validate: sum(line items) = budget total",
        "Submit budget → alur approval: PM → OM → Finance → (Director kalau > threshold)",
        "Budget request (Phase 2e): request tambahan budget mid-project",
        ("Alasan + jumlah tambahan + supporting docs", 1),
        "Realisasi (actual spending) di-track otomatis via approved expenses",
    ], top=Inches(1.5), size=14)


def build_pm_issues(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Issue Management")
    add_role_badge(slide, "PM", BRAND_WARNING)
    add_accent_bar(slide, color=BRAND_WARNING)
    add_bullets(slide, [
        "Sidebar → Issues — daftar issue di project kamu",
        "Buat issue: title, severity, assignee, deadline, description",
        "Severity: Low, Medium, High, Critical",
        "Alur status: Open → In Progress → Resolved → Closed (atau Reopened)",
        "Attachment: bisa upload dokumen/foto (max 5 file per issue)",
        "Eskalasi: kalau issue Critical belum resolved dalam 48 jam → auto-notify Director",
    ], top=Inches(1.5), size=15)


# --- Section: Finance -----------------------------------------------------
def build_finance_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ACCENT)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Panduan Finance"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Expense approval, petty cash, cash advance, pembayaran",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_finance_dashboard(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Dashboard Finance")
    add_role_badge(slide, "FINANCE", BRAND_ACCENT)
    add_accent_bar(slide, color=BRAND_ACCENT)
    add_bullets(slide, [
        "Cards: Expense pending payment, outstanding cash advance, petty cash balance",
        "Chart: Cash outflow bulan berjalan vs anggaran",
        "Alert: petty cash balance rendah, cash advance overdue reconciliation",
        "Queue: expense approved menunggu paid",
        "Report tautan: monthly financial summary, expense breakdown",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Finance dashboard")


def build_finance_expense(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Approving Expense (Chain)")
    add_role_badge(slide, "FINANCE", BRAND_ACCENT)
    add_accent_bar(slide, color=BRAND_ACCENT)
    add_bullets(slide, [
        "Alur expense: Submitted → PM Approved → Finance Approved → Paid",
        "Finance step: cek attachment (invoice / receipt), match ke budget line item",
        "Approve: expense masuk queue \"pending payment\"",
        "Reject: wajib alasan, expense kembali ke Submitter untuk revisi",
        "Mark as Paid: setelah transfer di bank, klik tombol \"Mark paid\" + input tanggal + nomor referensi",
        "Audit log: setiap transisi status tercatat dengan userId + timestamp",
    ], top=Inches(1.5), size=14)


def build_finance_pettycash(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Petty Cash Management")
    add_role_badge(slide, "FINANCE", BRAND_ACCENT)
    add_accent_bar(slide, color=BRAND_ACCENT)
    add_bullets(slide, [
        "Petty cash funds: dana kas kecil yang dipegang custodian",
        "Setup: Finance buat fund → tetapkan custodian + initial balance",
        "Custodian entry: setiap pemakaian dicatat sebagai entry (jumlah, kategori, receipt)",
        "Alur entry: Draft → Submit → Approve (Finance) → Post (deducts balance)",
        "Reconciliation: bulanan, Finance verifikasi physical vs system balance",
        "Alert: low balance (< 20% initial), overdue reconciliation (> 30 hari)",
    ], top=Inches(1.5), size=14)


def build_finance_cashadv(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Cash Advance Management")
    add_role_badge(slide, "FINANCE", BRAND_ACCENT)
    add_accent_bar(slide, color=BRAND_ACCENT)
    add_bullets(slide, [
        "Cash advance: uang muka ke employee untuk pengeluaran project (travel, procurement)",
        "Employee submit request: jumlah, project, deadline settle, description",
        "Approval: PM → Finance",
        "Finance disburses (mark as paid) — advance amount masuk outstanding balance employee",
        "Settlement: Employee submit actual expenses + return sisa dana",
        "Overdue: > 30 hari post-project → reminder + escalation ke PM",
    ], top=Inches(1.5), size=14)


# --- Section: Employee ----------------------------------------------------
def build_employee_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_DARK)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Panduan Employee"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Submit expense, timesheet, assignment, project view",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_employee_dashboard(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Dashboard Employee")
    add_role_badge(slide, "EMPLOYEE", BRAND_DARK)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Ringkas hal-hal yang relevan buat kamu:",
        ("Active assignments (project + capacity %)", 1),
        ("Pending expense submissions kamu", 1),
        ("Timesheet minggu ini (submitted / pending / rejected)", 1),
        ("Outstanding cash advance", 1),
        "Deep-link ke setiap item — klik card angka",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Employee dashboard")


def build_employee_expense(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Submit Expense")
    add_role_badge(slide, "EMPLOYEE", BRAND_DARK)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar → Expenses → \"New expense\"",
        "Isi form: project, category, jumlah, tanggal, deskripsi",
        "Upload attachment (invoice / receipt) — max 5 file, 10 MB total",
        "Save as Draft (masih bisa edit) atau langsung Submit",
        "Setelah Submit: expense masuk approval queue PM/Finance",
        "Notifikasi status: Approved / Rejected / Paid — via bell + email + Telegram (kalau opt-in)",
    ], top=Inches(1.5), size=15)


def build_employee_timesheet(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Timesheet Mingguan")
    add_role_badge(slide, "EMPLOYEE", BRAND_DARK)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar → Timesheets — grid mingguan (7 hari × project × jam)",
        "Log jam per project + milestone",
        "Total jam per minggu tampil di bawah — target 40 jam (configurable)",
        "Submit setiap Jumat sore / Senin pagi",
        "Approval: PM (default) — OM kalau PM tidak available",
        "Reminder: kalau belum submit Jumat pukul 4pm, dapat notifikasi",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Timesheet grid")


def build_employee_assignment(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Assignment + Project View")
    add_role_badge(slide, "EMPLOYEE", BRAND_DARK)
    add_accent_bar(slide)
    add_bullets(slide, [
        "Sidebar → Assignments — daftar project yang kamu ikut kerjakan",
        "Info per assignment: role, capacity %, start/end date, PM",
        "Klik → project detail — lihat milestone, team, budget realized",
        "Read-only untuk employee (kecuali expense + timesheet dan issue reporter)",
        "Notifikasi milestone upcoming/overdue di project kamu (kalau opt-in kategori)",
        "Google Calendar event: milestone otomatis muncul di kalendarmu (kalau enabled)",
    ], top=Inches(1.5), size=14)


def build_employee_preferences(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Preferences (Notifikasi + Theme)")
    add_role_badge(slide, "EMPLOYEE", BRAND_DARK)
    add_accent_bar(slide)
    add_bullets(slide, [
        "User dropdown → Preferences",
        "Notifications: matrix Kategori × Channel (In-app, Email, Telegram, Google Chat)",
        "Toggle on/off per cell — misal Approvals: In-app + Email + Telegram; Milestones: In-app doang",
        "Appearance: Light / Dark / Auto theme",
        "Connected channels: Telegram / Google Chat link — generate code, unlink, test",
        "Save changes — perubahan berlaku instan",
    ], top=Inches(1.5), size=14)


# --- Section: Client Portal -----------------------------------------------
def build_portal_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0x6F, 0x42, 0xC1))  # purple
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Client Portal"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Akses klien (read-only) ke project + dokumen",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_portal_overview(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Overview Client Portal")
    add_role_badge(slide, "PORTAL", RGBColor(0x6F, 0x42, 0xC1))
    add_accent_bar(slide, color=RGBColor(0x6F, 0x42, 0xC1))
    add_bullets(slide, [
        "URL berbeda dari staff app: ...exec?app=portal",
        "Sesi + password terpisah dari staff (ClientUsers sheet, bukan Users)",
        "Read-only: tidak ada tombol edit/delete/approve",
        "Fitur klien: lihat project, milestone progress, dokumen (contracts, photos, reports)",
        "Feature flag: Config.FEATURES.CLIENT_PORTAL",
    ], top=Inches(1.5), size=15)


def build_portal_onboarding(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Onboarding Client")
    add_role_badge(slide, "PORTAL", RGBColor(0x6F, 0x42, 0xC1))
    add_accent_bar(slide, color=RGBColor(0x6F, 0x42, 0xC1))
    add_bullets(slide, [
        "Admin buat ClientUser: email + link ke Client row",
        "Sistem kirim email welcome dengan URL portal + password sementara",
        "Client login pertama kali → wajib ganti password",
        "Client hanya bisa lihat project yang link ke Client row-nya",
        "Ganti password: tersedia di client menu → Change password",
        "Sesi TTL portal: 2 jam idle (lebih ketat dari staff, karena external surface)",
    ], top=Inches(1.5), size=14)


# --- Section: Multi-channel Notifications ---------------------------------
def build_notif_header(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_DANGER)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Multi-channel Notifications"
    run.font.name = "Inter"
    run.font.size = Pt(44)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Email • Telegram • Google Chat • In-app Bell",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_notif_email(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Email Notification")
    add_role_badge(slide, "NOTIF", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Kirim otomatis ke email login user (Users.email)",
        "Delivery async: worker jalan tiap jam, queue lewat sheet Notifications",
        "Format HTML dengan brand ERP + CTA button langsung ke resource",
        "Toggle per-kategori di Preferences (kolom Email)",
        "Password reset: selalu ke Users.email (tidak boleh diubah — tied to login flow)",
        "Diagnostic: kolom emailStatus + emailError di sheet Notifications",
    ], top=Inches(1.5), size=15)


def build_notif_telegram_setup(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Telegram — Setup (Admin)")
    add_role_badge(slide, "NOTIF", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Buat bot di Telegram @BotFather: /newbot → dapat token",
        "Simpan token via Apps Script editor: setupTelegramBot('<token>')",
        ("Token divalidasi via getMe, disimpan aman di ScriptProperties", 1),
        "Enable feature flag: Config.FEATURES.TELEGRAM = true → push + redeploy",
        "Install triggers: run installNotificationChannelTriggers",
        ("processTelegramQueue tiap 15 menit, pollTelegramUpdates tiap 5 menit", 1),
    ], top=Inches(1.5), size=14)


def build_notif_telegram_link(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Telegram — Link Akun (User)")
    add_role_badge(slide, "NOTIF", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Preferences → card Telegram → klik \"Generate link code\"",
        "Dapat kode 6 digit (valid 10 menit) — muncul sekali",
        "Buka Telegram → search @<botname>Bot → klik Start",
        "Kirim ke bot: /link 123456",
        "Tunggu max 5 menit → bot balas \"Linked successfully\"",
        "Kolom Telegram di Preferences aktif — toggle on/off per kategori",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Preferences: Telegram card")


def build_notif_chat(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Google Chat — Webhook (Opsional)")
    add_role_badge(slide, "NOTIF", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Admin flip feature flag: Config.FEATURES.GOOGLE_CHAT = true (tidak butuh token global)",
        "User setup: buat Google Chat Space personal → tambah Incoming Webhook",
        "Copy webhook URL, paste di Preferences → card Google Chat → Bind",
        "URL divalidasi: harus chat.googleapis.com dengan key + token params",
        "Test: klik \"Send test\" — pesan test muncul di Chat space",
        "Toggle per-kategori di kolom Google Chat",
    ], top=Inches(1.5), size=14)


# --- Section: Common Tasks & Tips -----------------------------------------
def build_tips_dark_mode(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Dark Mode")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Icon sun/moon di topbar (sebelum bell) — cycle: Light → Dark → Auto",
        "Auto: ikut setting OS kamu (light siang, dark malam)",
        "Preference disimpan di device + di user profile — sinkron lintas browser",
        "Print output selalu light (dark PDF tidak readable)",
        "Kedua theme tuned untuk WCAG AA contrast",
    ], top=Inches(1.5), size=15, width=Inches(4.3))
    add_screenshot_placeholder(slide, "Toggle dark mode")


def build_tips_calendar(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Google Calendar Sync")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Kalau kamu PM/OM di project: milestone otomatis muncul di kalendar kamu",
        "Reminder popup mengikuti setting Config.CALENDAR.POPUP_MINUTES (default: 30 menit sebelumnya)",
        "Event: nama project + milestone, description + deep-link ke ERP",
        "Manual reminder personal yang kamu tambahkan tidak akan di-overwrite",
        "Dashboard sync: Sidebar → Calendar sync (read-only untuk employee, actionable untuk Admin)",
    ], top=Inches(1.5), size=14)


def build_tips_saved_filters(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Advanced Filters + Saved Views")
    add_accent_bar(slide)
    add_bullets(slide, [
        "Di setiap list page (Expenses, Projects, Assignments, dll): tombol Filter",
        "Combine multiple criteria: status, date range, amount, kategori, project, dll",
        "Save filter combo sebagai \"View\" dengan nama sendiri",
        "Saved views: private per user — tidak dishare",
        "Cepat switch antar view via dropdown Saved views di top-right list",
        "Berguna untuk workflow rutin: misal \"My pending approvals\", \"Expenses this month\"",
    ], top=Inches(1.5), size=14)


# --- Section: Troubleshooting ---------------------------------------------
def build_troubleshoot(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Troubleshooting Umum")
    add_accent_bar(slide)
    add_bullets(slide, [
        ("Tidak bisa login \"Session expired\"", 0),
        ("Login ulang; kalau berulang, hubungi Admin (kemungkinan account locked)", 1),
        ("Email notifikasi tidak sampai", 0),
        ("Cek folder Spam; cek Preferences → kategori Email masih on", 1),
        ("Telegram bot tidak balas /link", 0),
        ("Tunggu 5 menit (poller); kalau tidak balas, generate code baru", 1),
        ("Sidebar kurang menu tertentu", 0),
        ("Role kamu tidak punya akses; hubungi Admin untuk cek permissions", 1),
        ("Tombol Approve tidak muncul di expense", 0),
        ("Kamu bukan approver step ini, atau expense sudah closed", 1),
    ], top=Inches(1.5), size=13)


def build_faq(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "FAQ Singkat")
    add_accent_bar(slide)
    add_bullets(slide, [
        ("Bisa akses ERP dari HP?", 0),
        ("Bisa — aplikasi responsive, tinggal buka Web App URL di browser HP.", 1),
        ("Data yang saya edit tersimpan otomatis?", 0),
        ("Tidak — kebanyakan form ada tombol Save. Kecuali toggle Preferences (auto).", 1),
        ("Bisa undo delete?", 0),
        ("Ya (soft-delete) — hubungi Admin untuk restore. History 30 hari.", 1),
        ("Session offline?", 0),
        ("Tidak — aplikasi butuh koneksi (Google Sheets backend).", 1),
        ("Password minimum?", 0),
        ("8 karakter + huruf besar + angka. Rotasi tiap 90 hari (kalau di-enforce Admin).", 1),
    ], top=Inches(1.5), size=13)


def build_support(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Kontak Support")
    add_accent_bar(slide)
    add_kv_block(slide, [
        ("Admin IT", "Provision user, unlock, backup, health check"),
        ("Direct Manager (PM/OM)", "Approval delay, assignment issue, project change"),
        ("Finance", "Expense payment status, cash advance settlement, petty cash"),
        ("Bug / Error di aplikasi", "Screenshot + waktu kejadian ke IT Admin"),
        ("Feature request", "Diskusi via management, roadmap review kuartalan"),
    ], top=Inches(1.5))


def build_closing(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_PRIMARY)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(2.5), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Terima Kasih"
    run.font.name = "Inter"
    run.font.size = Pt(64)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    tb2 = slide.shapes.add_textbox(Inches(0.5), Inches(4.0), Inches(9.0), Inches(1.5))
    tf2 = tb2.text_frame
    tf2.word_wrap = True
    p2 = tf2.paragraphs[0]
    p2.alignment = PP_ALIGN.CENTER
    run2 = p2.add_run()
    run2.text = "Pertanyaan? Hubungi Admin IT atau supervisor Anda."
    run2.font.name = "Inter"
    run2.font.size = Pt(20)
    run2.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    tb3 = slide.shapes.add_textbox(Inches(0.5), Inches(5.5), Inches(9.0), Inches(0.6))
    tf3 = tb3.text_frame
    p3 = tf3.paragraphs[0]
    p3.alignment = PP_ALIGN.CENTER
    run3 = p3.add_run()
    run3.text = f"{DOC_TITLE}  •  Versi 1.0  •  2026"
    run3.font.name = "Inter"
    run3.font.size = Pt(12)
    run3.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    prs = Presentation()
    prs.slide_width = Inches(10)
    prs.slide_height = Inches(7.5)

    builders = [
        build_cover,
        build_agenda,
        build_intro_overview,
        build_roles_overview,
        # Konsep Umum
        build_login,
        build_navigation,
        build_bell_inbox,
        build_approvals_inbox,
        build_data_conventions,
        # Admin
        build_admin_header,
        build_admin_provisioning,
        build_admin_master_data,
        build_admin_backup_health,
        build_admin_unlock_reseed,
        build_admin_bulk_import,
        # Director
        build_director_header,
        build_director_dashboard,
        build_director_approvals,
        build_director_reports,
        # PM
        build_pm_header,
        build_pm_dashboard,
        build_pm_project,
        build_pm_team,
        build_pm_budget,
        build_pm_issues,
        # Finance
        build_finance_header,
        build_finance_dashboard,
        build_finance_expense,
        build_finance_pettycash,
        build_finance_cashadv,
        # Employee
        build_employee_header,
        build_employee_dashboard,
        build_employee_expense,
        build_employee_timesheet,
        build_employee_assignment,
        build_employee_preferences,
        # Portal
        build_portal_header,
        build_portal_overview,
        build_portal_onboarding,
        # Notifications
        build_notif_header,
        build_notif_email,
        build_notif_telegram_setup,
        build_notif_telegram_link,
        build_notif_chat,
        # Tips
        build_tips_dark_mode,
        build_tips_calendar,
        build_tips_saved_filters,
        # Troubleshoot + closing
        build_troubleshoot,
        build_faq,
        build_support,
        build_closing,
    ]

    total = len(builders)
    for i, build in enumerate(builders):
        build(prs)
        # Add footer to each slide except cover, section headers, closing
        # (identify by builder function name)
        name = build.__name__
        is_full_bleed_header = (
            name.endswith("_header") or name == "build_cover" or name == "build_closing"
        )
        if not is_full_bleed_header:
            add_footer(prs.slides[i], slide_num=i + 1, total=total)

    out = Path("docs/LA-ITPS-ERP-Handbook.pptx")
    out.parent.mkdir(parents=True, exist_ok=True)
    prs.save(out)
    print(f"OK: wrote {out} ({total} slides)")


if __name__ == "__main__":
    main()
