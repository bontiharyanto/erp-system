"""
Generate LA-ITPS ERP **Admin IT** handbook slide deck (.pptx).

Audience: IT Admin / DevOps / Operator sistem — NOT end-user.
Focus:
  - Arsitektur teknis (Apps Script + Sheets + Drive)
  - Prerequisites Google Workspace + OAuth scopes
  - Deployment lifecycle (clasp push, versi baru, redeploy)
  - Konfigurasi (Config.gs, ScriptProperties, feature flags)
  - Setup awal + migrasi schema (installOnInstall, migrate*)
  - Trigger installation + monitoring
  - Setup channel notifikasi (Telegram bot, Google Chat webhook)
  - User provisioning + unlock + password reset
  - Backup + recovery + version history
  - Monitoring (AuditLogs, Notifications, Executions log)
  - Health check + diagnostic tools
  - Troubleshooting per skenario (dengan langkah + command)
  - Runbook darurat (rollback, revoke token, disable feature flag)
  - Security posture + password policy + session management

Style: technical + concise, siap dipakai handover / on-call runbook.
Setiap slide ≤ 6 bullet + code block bila perlu.

Run:
  python3 tools/generate_admin_handbook_pptx.py

Output:
  docs/LA-ITPS-ERP-Admin-Handbook.pptx
"""

from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pathlib import Path


# --------------------------------------------------------------------------
# Brand palette — konsisten dengan generator sebelumnya (Bootstrap primary
# palette + admin accent purple).
# --------------------------------------------------------------------------
BRAND_PRIMARY = RGBColor(0x0D, 0x6E, 0xFD)   # blue
BRAND_ACCENT  = RGBColor(0x0D, 0xCA, 0xF0)   # info cyan
BRAND_SUCCESS = RGBColor(0x19, 0x87, 0x54)   # green
BRAND_WARNING = RGBColor(0xFD, 0x7E, 0x14)   # orange
BRAND_DANGER  = RGBColor(0xDC, 0x35, 0x45)   # red
BRAND_DARK    = RGBColor(0x21, 0x25, 0x29)   # near-black
BRAND_MUTED   = RGBColor(0x6C, 0x75, 0x7D)   # muted grey
BRAND_BG      = RGBColor(0xF8, 0xF9, 0xFA)   # off-white bg
BRAND_ADMIN   = RGBColor(0x6F, 0x42, 0xC1)   # admin purple accent
CODE_BG       = RGBColor(0x1E, 0x1E, 0x2E)   # dark code background
CODE_FG       = RGBColor(0xE0, 0xE0, 0xE8)   # light code text
CODE_KEYWORD  = RGBColor(0x6C, 0xA0, 0xF6)   # keyword blue
CODE_STRING   = RGBColor(0xA6, 0xE3, 0xA1)   # string green
CODE_COMMENT  = RGBColor(0x6C, 0x75, 0x7D)   # comment grey


COMPANY_NAME = "LA-ITPS"
DOC_TITLE = f"{COMPANY_NAME} — ERP Admin IT Handbook"
DOC_SUBTITLE = "Panduan Teknis untuk Administrator IT"


# --------------------------------------------------------------------------
# Helpers (adapted from tools/generate_handbook_pptx.py)
# --------------------------------------------------------------------------
def set_slide_bg(slide, rgb):
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb


def add_title(slide, text, top=Inches(0.4), left=Inches(0.5), width=Inches(9.0),
              size=30, color=BRAND_DARK, bold=True):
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


def add_accent_bar(slide, color=BRAND_PRIMARY, top=Inches(1.1),
                   left=Inches(0.5), width=Inches(0.6), height=Inches(0.05)):
    shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()
    shape.shadow.inherit = False
    return shape


def add_bullets(slide, items, top=Inches(1.35), left=Inches(0.5),
                width=Inches(9.0), height=Inches(5.4), size=15,
                color=BRAND_DARK, line_spacing=1.2):
    """
    items: list of strings (level 0) OR (text, level) tuples.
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
        run.font.size = Pt(size if level == 0 else max(11, size - 2))
        run.font.color.rgb = color if level == 0 else BRAND_MUTED
    return tb


def add_code_block(slide, code, top, left=Inches(0.5), width=Inches(9.0),
                   height=Inches(2.4), size=11):
    """
    Add a dark-themed code block. Simple styling: keywords/strings/
    comments coloured by very lightweight tokenising (per line).
    """
    box = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    box.fill.solid()
    box.fill.fore_color.rgb = CODE_BG
    box.line.fill.background()
    box.shadow.inherit = False
    tf = box.text_frame
    tf.margin_left = Inches(0.18)
    tf.margin_right = Inches(0.18)
    tf.margin_top = Inches(0.14)
    tf.margin_bottom = Inches(0.14)
    tf.word_wrap = True

    lines = code.split("\n")
    for i, line in enumerate(lines):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = PP_ALIGN.LEFT
        p.line_spacing = 1.15
        # Very cheap coloring:
        stripped = line.lstrip()
        if stripped.startswith("#") or stripped.startswith("//"):
            run = p.add_run()
            run.text = line
            run.font.name = "Menlo"
            run.font.size = Pt(size)
            run.font.color.rgb = CODE_COMMENT
        else:
            run = p.add_run()
            run.text = line
            run.font.name = "Menlo"
            run.font.size = Pt(size)
            run.font.color.rgb = CODE_FG
    return box


def add_footer(slide, slide_num, total):
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(7.05), Inches(7.5), Inches(0.3))
    tf = tb.text_frame
    tf.margin_left = 0
    tf.margin_right = 0
    tf.word_wrap = False
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.LEFT
    run = p.add_run()
    run.text = DOC_TITLE
    run.font.name = "Inter"
    run.font.size = Pt(9)
    run.font.color.rgb = BRAND_MUTED

    tb2 = slide.shapes.add_textbox(Inches(8.0), Inches(7.05), Inches(1.9), Inches(0.3))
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


def add_kv_block(slide, pairs, top, left=Inches(0.5), width=Inches(9.0),
                 label_color=BRAND_PRIMARY, size=14):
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
        r1.font.size = Pt(size)
        r1.font.bold = True
        r1.font.color.rgb = label_color
        r2 = p.add_run()
        r2.text = desc
        r2.font.name = "Inter"
        r2.font.size = Pt(size)
        r2.font.color.rgb = BRAND_DARK


def add_callout_box(slide, title, text, top, left=Inches(0.5),
                    width=Inches(9.0), height=Inches(1.0),
                    accent=BRAND_WARNING):
    """
    Draw a callout / warning box — used for "IMPORTANT" or "DANGER" notes.
    """
    box = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, height)
    box.fill.solid()
    box.fill.fore_color.rgb = BRAND_BG
    box.line.color.rgb = accent
    box.line.width = Pt(1.5)
    box.shadow.inherit = False
    tf = box.text_frame
    tf.margin_left = Inches(0.2)
    tf.margin_right = Inches(0.2)
    tf.margin_top = Inches(0.12)
    tf.margin_bottom = Inches(0.12)
    tf.word_wrap = True
    p1 = tf.paragraphs[0]
    p1.alignment = PP_ALIGN.LEFT
    r1 = p1.add_run()
    r1.text = title
    r1.font.name = "Inter"
    r1.font.size = Pt(12)
    r1.font.bold = True
    r1.font.color.rgb = accent
    p2 = tf.add_paragraph()
    p2.alignment = PP_ALIGN.LEFT
    p2.line_spacing = 1.2
    r2 = p2.add_run()
    r2.text = text
    r2.font.name = "Inter"
    r2.font.size = Pt(11)
    r2.font.color.rgb = BRAND_DARK


# --------------------------------------------------------------------------
# Slide builders
# --------------------------------------------------------------------------
def build_cover(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))

    # Side accent bar (admin purple)
    side = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0),
                                   Inches(0.5), Inches(7.5))
    side.fill.solid()
    side.fill.fore_color.rgb = BRAND_ADMIN
    side.line.fill.background()

    add_subtitle(slide, COMPANY_NAME, top=Inches(2.0), left=Inches(1.0),
                 size=18, color=BRAND_ADMIN)

    tb = slide.shapes.add_textbox(Inches(1.0), Inches(2.4), Inches(8.5), Inches(1.6))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    run = p.add_run()
    run.text = "ERP Admin IT"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = BRAND_DARK

    tb2 = slide.shapes.add_textbox(Inches(1.0), Inches(3.55), Inches(8.5), Inches(1.4))
    tf2 = tb2.text_frame
    p2 = tf2.paragraphs[0]
    r2 = p2.add_run()
    r2.text = "Handbook"
    r2.font.name = "Inter"
    r2.font.size = Pt(56)
    r2.font.bold = True
    r2.font.color.rgb = BRAND_ADMIN

    add_subtitle(slide, DOC_SUBTITLE, top=Inches(5.0), left=Inches(1.0),
                 size=20, color=BRAND_DARK)
    add_subtitle(slide, "Deploy • Konfigurasi • Migrasi • Monitoring • Runbook",
                 top=Inches(5.5), left=Inches(1.0), size=13, color=BRAND_MUTED)

    add_subtitle(slide, "Versi 1.0  •  Diperbarui: 2026",
                 top=Inches(6.5), left=Inches(1.0), size=11, color=BRAND_MUTED)


def build_intro_who(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Untuk Siapa Handbook Ini?")
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Administrator IT / DevOps yang menjalankan operasional harian ERP",
        "Personil yang punya akses editor Google Apps Script + owner Spreadsheet + Drive",
        "Bukan untuk end-user — end-user pakai handbook terpisah (LA-ITPS-ERP-Handbook.pptx)",
        ("Yang di-cover di handbook ini:", 0),
        ("Prerequisites Google Workspace + izin/scope OAuth", 1),
        ("Deployment via clasp + Apps Script editor", 1),
        ("Konfigurasi Config.gs + ScriptProperties (secrets)", 1),
        ("Migrasi schema + install triggers", 1),
        ("Monitoring, backup, restore, runbook darurat", 1),
    ])


def build_agenda(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Daftar Isi")
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "1.  Arsitektur sistem — Apps Script + Sheets + Drive",
        "2.  Prerequisites — akun, workspace, scope OAuth",
        "3.  First-time install — clone repo → clasp push → OnInstall",
        "4.  Konfigurasi — Config.gs, ScriptProperties, feature flags",
        "5.  Migrasi schema — installOnInstall + migrate* functions",
        "6.  Deployment lifecycle — versi baru + Web App URL",
        "7.  Triggers — waktu, install, cek, uninstall",
        "8.  Notifikasi channel — email, Telegram bot, Google Chat webhook",
        "9.  User provisioning — create, unlock, reset password, delete",
        "10. Backup + restore — Sheets version history + Drive Takeout",
        "11. Monitoring — AuditLogs, Notifications sheet, Executions log",
        "12. Diagnostic + health check — verifyDeployment, diagnose*",
        "13. Security posture — password, session, permission, secrets",
        "14. Troubleshooting per skenario",
        "15. Runbook darurat — rollback, revoke token, disable feature",
    ], size=13)


# --- Section: Arsitektur --------------------------------------------------
def build_section_arch(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "1. Arsitektur"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Google Apps Script + Sheets sebagai database + Drive attachment",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_arch_overview(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Overview Arsitektur")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Runtime: Google Apps Script (V8) — serverless, di-managed Google",
        "Backend code: file .gs (JavaScript) di ~30 modul (services, controllers, repositories)",
        "Database: 1 Google Spreadsheet dengan 30+ sheets (satu sheet = satu tabel)",
        "Attachment storage: Google Drive folder (project subfolder auto-created)",
        "UI: HTML + JS di-serve via Apps Script's HtmlService",
        "Entry point: doGet (web app) + api() untuk RPC dari frontend",
        ("Deployment mode: DOMAIN — hanya user di Google Workspace organisasi", 0),
        ("Session storage: PropertiesService (per-user) + CacheService (10 menit TTL)", 0),
    ])


def build_arch_layers(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Layer Struktur (src/)")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_kv_block(slide, [
        ("00-config", "Config.gs, Constants.gs, Enums.gs, Permissions.gs"),
        ("01-core", "Router (doGet, api), ErrorMap, ResponseShape"),
        ("02-utilities", "IdGen, DateUtil, HttpClient, CacheKey, Logger"),
        ("03-repositories", "BaseRepository + 30 concrete repos (data access)"),
        ("04-services", "Business logic (Auth, Approval, Expense, Notification, dll)"),
        ("05-validators", "Input validation per resource"),
        ("06-controllers", "RPC route handlers — thin, delegate ke service"),
        ("07-triggers", "OnInstall, SeedDemoData, Backup, PerfBenchmark"),
        ("ui/", "HTML + JS modul frontend (login, dashboard, modul-modul)"),
    ], top=Inches(1.35), size=13)


def build_arch_data_flow(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Data Flow (High-level)")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_code_block(slide, """[Browser UI]  ←→  google.script.run  ←→  api(payload) [Router.gs]
       │                                        │
       │                                        ▼
       │                             [Controller (06-*)]  →  registerRoute()
       │                                        │
       │                                        ▼
       │                              [Service (04-*)]  ←→  [Repository (03-*)]
       │                                                          │
       │                                                          ▼
       │                                                 [Google Sheets: rows]
       │                                                          +
       └─────────────  doGet(e) via HtmlService  ─────────────  [Drive files]

Async delivery (async workers via time-trigger):
   Notifications sheet (pending)  →  EmailService.processQueue()
                                  →  TelegramService.processTelegramQueue()
                                  →  GoogleChatService.processGoogleChatQueue()""",
                   top=Inches(1.4), height=Inches(5.0), size=10)


# --- Section: Prerequisites -----------------------------------------------
def build_section_prereq(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "2. Prerequisites"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Akun, workspace, OAuth scopes, tooling lokal",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_prereq_google(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Prerequisites — Google")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Google Workspace (bukan @gmail.com pribadi) — supaya deployment DOMAIN bisa dipakai",
        "Akun deployer: minimal Editor / Manager di Workspace + full akses ke Spreadsheet + Drive folder",
        "Google Sheets: buat 1 sheet baru untuk database — akan diisi otomatis OnInstall",
        "Google Drive: buat 1 folder root untuk attachment (bisa share ke domain)",
        "Google Apps Script: aktifkan Apps Script API — script.google.com/home/usersettings",
        ("Aktifkan \"Google Apps Script API\" (toggle ON)", 1),
        "Domain: catat domain organisasi (ex: laskaritps.com) — dipakai untuk access DOMAIN",
    ])


def build_prereq_local(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Prerequisites — Local Tooling")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Node.js ≥ 18 (untuk clasp)",
        "clasp — Google Apps Script CLI",
        "Git — clone repo dari GitHub",
        "Editor: VS Code / Cursor (opsional tapi disarankan)",
    ], top=Inches(1.35))
    add_code_block(slide, """# Install clasp secara global
npm install -g @google/clasp

# Login (buka browser Google OAuth)
clasp login

# Verifikasi
clasp --version""",
                   top=Inches(3.5), height=Inches(2.4))


def build_prereq_oauth(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "OAuth Scopes (appsscript.json)")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Setiap scope harus di-consent user deployer minimal sekali",
        "Kalau ada scope baru ditambah, deployer WAJIB re-authorize (jalankan authorizeAllScopes)",
        "Web App URL sama, tapi backend butuh scope baru → hindari trap \"script does not have permission\"",
    ], top=Inches(1.35), size=14)
    add_code_block(slide, """"oauthScopes": [
  "https://www.googleapis.com/auth/spreadsheets",       // baca/tulis DB
  "https://www.googleapis.com/auth/drive",              // attachment folder
  "https://www.googleapis.com/auth/drive.file",         // file yang app buat
  "https://www.googleapis.com/auth/gmail.send",         // email notifikasi
  "https://www.googleapis.com/auth/script.send_mail",   // fallback mail
  "https://www.googleapis.com/auth/script.scriptapp",   // trigger install
  "https://www.googleapis.com/auth/script.container.ui",// HtmlService
  "https://www.googleapis.com/auth/userinfo.email",     // active user
  "https://www.googleapis.com/auth/script.storage",     // PropertiesService
  "https://www.googleapis.com/auth/script.locale",      // i18n
  "https://www.googleapis.com/auth/calendar",           // milestone sync
  "https://www.googleapis.com/auth/script.external_request"  // Telegram / Chat
]""",
                   top=Inches(3.15), height=Inches(3.6), size=10)


# --- Section: First-time install ------------------------------------------
def build_section_install(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "3. First-time Install"
    run.font.name = "Inter"
    run.font.size = Pt(52)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Clone repo → link Apps Script project → push → install → deploy",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_install_step1(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Step 1 — Siapkan Apps Script Project")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Buka script.google.com — klik \"New project\"",
        "Rename project: ERP LA-ITPS (bebas)",
        "Copy Script ID: File → Project Settings → \"IDs\" section",
        ("Format: 1AbCdEfGh...XyZ (~57 karakter)", 1),
        "Simpan ID ini — dipakai untuk .clasp.json",
    ], top=Inches(1.35), size=15)


def build_install_step2(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Step 2 — Clone Repo + Link ke Project")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_code_block(slide, """# Clone repo
git clone https://github.com/<org>/erp-system.git
cd erp-system

# Copy template .clasp.json → isi scriptId + rootDir
cp .clasp.json.example .clasp.json

# Edit .clasp.json — ganti scriptId dengan ID dari Step 1
#   { "scriptId": "1AbCd...XyZ", "rootDir": "src", ... }

# Push semua file ke Apps Script (butuh ~30 detik)
clasp push""",
                   top=Inches(1.35), height=Inches(3.8))
    add_callout_box(slide, "PERHATIAN",
                    "filePushOrder di .clasp.json harus lengkap — kalau file baru "
                    "ditambah, harus di-append. Kalau tidak, ada risiko dependency "
                    "load ordering issue (misal service muncul sebelum utilitas).",
                    top=Inches(5.4), accent=BRAND_WARNING)


def build_install_step3(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Step 3 — Set Spreadsheet + Drive Root")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Buat 1 Spreadsheet kosong (Sheets baru) — copy ID dari URL",
        "Buat 1 Drive folder untuk root attachment — copy ID dari URL",
        "Edit src/00-config/Config.gs:",
    ], top=Inches(1.35), size=14)
    add_code_block(slide, """// URL sheet:   docs.google.com/spreadsheets/d/1IGKD...WpoI/edit
// URL folder:  drive.google.com/drive/folders/1PMyg...Q0An

const Config = Object.freeze({
  SPREADSHEET_ID: '1IGKDzh_3tuw2Erwk-61SwJI7sERKTQRKOZqZ-B3WpoI',
  DRIVE_ROOT_FOLDER_ID: '1PMygBRanFnnGBwfo7YWHpawyLIh6Q0An',
  COMPANY_NAME: 'LA ITPS',
  SUPPORT_EMAIL: 'admin@laskaritps.com',
  // ...
});

// Push perubahan
// $ clasp push""",
                   top=Inches(3.0), height=Inches(3.6), size=11)


def build_install_step4(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Step 4 — Run OnInstall + Seed")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Buka script.google.com, project yang tadi",
        "Function dropdown → pilih setupSpreadsheet → Run (izinkan OAuth pertama kali)",
        ("Membuat semua sheets + kolom-kolomnya", 1),
        "Ulangi untuk: seedRoles, seedPermissions, seedDepartments, seedBudgetCategories",
        "Atau shortcut: seedAll (jalankan semua seed sekaligus)",
        "Buat admin pertama: seedDefaultAdmin — email default di Config.SUPPORT_EMAIL",
        ("Password sementara di-print di Executions log — ganti saat login pertama", 1),
    ], top=Inches(1.35), size=13)


def build_install_step5(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Step 5 — Deploy Web App")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Apps Script editor → Deploy → New deployment",
        "Type: Web app",
        ("Description: v1 (increment per rilis)", 1),
        ("Execute as: Me (USER_DEPLOYING)", 1),
        ("Who has access: Anyone within <domain> (DOMAIN)", 1),
        "Klik Deploy → catat Web App URL",
        "Share URL ke user via email — mereka login dengan account Google Workspace",
    ], top=Inches(1.35), size=14)


# --- Section: Konfigurasi -------------------------------------------------
def build_section_config(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "4. Konfigurasi"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Config.gs (public) + ScriptProperties (secret) + feature flags",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_config_gs(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Config.gs — Non-Secret Configuration")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Lokasi: src/00-config/Config.gs — Object.freeze()-ed di-load pertama",
        "Berisi identifikasi resource + policy tuning:",
        ("SPREADSHEET_ID, DRIVE_ROOT_FOLDER_ID, COMPANY_NAME, SUPPORT_EMAIL", 1),
        ("Session policy (SESSION_IDLE_MINUTES, SESSION_REMEMBER_DAYS)", 1),
        ("Login lockout (LOGIN_MAX_ATTEMPTS, LOGIN_ATTEMPT_WINDOW_MINUTES)", 1),
        ("Approval thresholds (per resource + per level)", 1),
        ("Password policy (MIN_LENGTH, REQUIRE_UPPERCASE, dll)", 1),
        ("Feature flags (FEATURES: {…})", 1),
        "Ubah via edit file → clasp push → redeploy new version",
    ], top=Inches(1.35), size=13)


def build_config_secrets(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "ScriptProperties — Secrets")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "TIDAK PERNAH commit secret ke source control",
        "Storage: PropertiesService.getScriptProperties() — encrypted, per-project",
    ], top=Inches(1.35), size=14)
    add_code_block(slide, """// Set (jalankan sekali di editor, hapus setelah selesai)
function setSecrets() {
  const p = PropertiesService.getScriptProperties();
  p.setProperty('PASSWORD_PEPPER', '<random-64-hex-string>');
  p.setProperty('TELEGRAM_BOT_TOKEN', '<from-BotFather>');
}

// Baca (in-code)
const pepper = PropertiesService.getScriptProperties()
                                .getProperty('PASSWORD_PEPPER');

// Cek semua yang sudah di-set (Executions log)
function listSecrets() {
  const keys = PropertiesService.getScriptProperties().getKeys();
  Logger.log(keys);  // hanya keys, jangan print values ke log
}""",
                   top=Inches(2.4), height=Inches(3.8), size=11)
    add_callout_box(slide, "PENTING",
                    "PASSWORD_PEPPER wajib di-set sebelum first user creation. "
                    "Kalau diubah setelah user ada, semua password lama jadi invalid.",
                    top=Inches(6.35), accent=BRAND_DANGER)


def build_config_feature_flags(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Feature Flags — Toggle Modul")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Kill-switch per modul tanpa hapus kode — cocok untuk gradual rollout / emergency",
        "Ubah nilai flag di Config.FEATURES → clasp push → deploy new version",
    ], top=Inches(1.35), size=13)
    add_code_block(slide, """FEATURES: {
  AUTH: true,              // wajib true
  EMPLOYEE: true,          // core
  CLIENT: true,
  PROJECT: true,
  ASSIGNMENT: true,
  BUDGET: true,
  EXPENSE: true,
  CASH_ADVANCE: true,      // Phase 2b
  ISSUES: true,            // Phase 2c
  PETTY_CASH: true,        // Phase 2d
  BUDGET_REQUEST: true,    // Phase 2e
  REPORT_EXPORT: true,     // Phase 2f
  ADVANCED_FILTER: true,   // Phase 2g
  BULK_IMPORT: true,       // Phase 2h
  CALENDAR_SYNC: true,     // Phase 2i
  DARK_MODE: true,         // Phase 2j
  TIMESHEET: true,         // Phase 3a
  CLIENT_PORTAL: true,     // Phase 3c
  TELEGRAM: true,          // Phase 3g — flip ON setelah setupTelegramBot()
  GOOGLE_CHAT: false,      // Phase 3g — flip ON kalau team mau pakai
}""",
                   top=Inches(2.5), height=Inches(4.0), size=11)


# --- Section: Migrasi -----------------------------------------------------
def build_section_migrations(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "5. Migrasi Schema"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Setiap phase baru menambah sheet / kolom — migrate wajib jalan",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_migrations_overview(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Migrations — Konsep")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Semua migrate* function di src/07-triggers/OnInstall.gs — idempotent",
        "Aman dijalankan ulang: kalau schema sudah up-to-date, no-op",
        "Kalau ada sheet/kolom yang belum ada → dibuat / di-append",
        "Data existing TIDAK diubah (hanya schema)",
        "Setelah pull versi baru: WAJIB jalankan migrate untuk phase-phase baru",
        "Shortcut: migrateAll() → jalankan semua migrate secara berurutan (idempotent)",
    ], top=Inches(1.35), size=14)


def build_migrations_list(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Migration Functions (per Phase)")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_kv_block(slide, [
        ("setupSpreadsheet", "Bootstrap: buat semua sheets + kolom awal (jalankan sekali di install)"),
        ("migrateBudgetAddMaCode", "Phase 2a — kolom kode budget"),
        ("migrateExpenseSheets", "Phase 2a — struktur Expense + Attachment"),
        ("migrateNotifications", "Phase 2a — sheet Notifications + email fields"),
        ("migrateApprovalChain", "Phase 2a — sheet ApprovalChains"),
        ("migrateCashAdvance", "Phase 2b — CashAdvances + attachments"),
        ("migrateProjectIssues", "Phase 2c — Issues + attachments"),
        ("migrateBudgetRequests", "Phase 2e — BudgetRequests"),
        ("migrateSavedFilters", "Phase 2g — SavedFilters"),
        ("migratePettyCash", "Phase 2d — PettyCashFunds + entries + recons"),
        ("migrateImportJobs", "Phase 2h — ImportJobs"),
        ("migrateCalendarSync", "Phase 2i — CalendarSyncMap"),
        ("migrateUserTheme", "Phase 2j — theme di UserPreferences"),
        ("migrateTimesheet", "Phase 3a — Timesheets + Entries"),
        ("migrateClientPortal", "Phase 3c — ClientUsers"),
        ("migrateNotificationChannels", "Phase 3g — UserNotificationChannels + kolom baru"),
    ], top=Inches(1.35), size=11)


def build_migrations_when(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Kapan Jalankan Migrasi?")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "SETELAH first-time install — jalankan setupSpreadsheet + seedAll",
        "SETELAH git pull versi baru + clasp push:",
        ("Check roadmap → cari phase yang di-mark ✅ baru", 1),
        ("Jalankan migrate* per phase, ATAU migrateAll() sekaligus", 1),
        "SEBELUM redeploy new version (biar semua sheet siap saat user pertama login)",
        "KALAU ragu: migrateAll() aman — semua idempotent",
        "Cek Executions log setelah run — pastikan return {ok: true, ...}",
    ], top=Inches(1.35), size=14)


# --- Section: Deployment lifecycle ----------------------------------------
def build_section_deploy(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "6. Deployment"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Push code → migrate → deploy new version → verify",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_deploy_workflow(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Deployment Workflow (Update Berkala)")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_code_block(slide, """# 1. Pull update dari repo
git pull origin main

# 2. Push ke Apps Script project
clasp push

# 3. Jalankan migrasi (kalau ada phase baru)
#    Buka editor → Function dropdown → migrateAll → Run

# 4. Deploy versi baru — TIDAK cukup clasp push saja!
#    Web App URL menyajikan versi TERAKHIR yang di-Deploy.
#    Apps Script editor → Deploy → Manage deployments
#      → pilih "Head" deployment → gear icon → Edit
#      → Version: "New version"
#      → Description: v1.5 (Phase 3g notifications)
#      → Deploy

# 5. Verify (opsional): jalankan verifyDeployment / diagnoseNotificationChannels""",
                   top=Inches(1.35), height=Inches(5.2))


def build_deploy_versions(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Versi Deployment — HEAD vs Fixed")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "HEAD (default \"Test deployment\") — selalu ikut kode terbaru (belum di-versi)",
        ("Cocok untuk development / testing internal (bukan URL user!)", 1),
        "Fixed version (production) — snapshot code, tidak berubah kecuali di-redeploy",
        ("Setiap New version = version number naik (v1, v2, v3, ...)", 1),
        "URL sama antar version — user tidak perlu update bookmark",
        ("Kecuali Anda buat deployment baru → URL beda", 1),
        "Rollback: Manage deployments → Edit → pilih Version lama → Deploy",
        ("Instan, tidak ada downtime — Google Apps Script atomic swap", 1),
    ], top=Inches(1.35), size=13)


# --- Section: Triggers ----------------------------------------------------
def build_section_triggers(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "7. Triggers"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Time-based triggers — email queue, notif channel, backup, cleanup",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_triggers_overview(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Trigger Setup — Overview")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Triggers = job scheduler bawaan Apps Script (mirip cron)",
        "Setiap function trigger jalan pakai OAuth deployer (bukan per-user)",
        "Lihat semua: Apps Script editor → Triggers (⏰ icon di sidebar kiri)",
        "Batasan: 6 menit per invocation, 90 menit total per hari (Workspace)",
        "Kalau ada exception → Apps Script otomatis kirim email ke owner",
        "Retry: no auto — kalau gagal, run baru pada interval berikutnya",
    ], top=Inches(1.35), size=14)


def build_triggers_list(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Trigger List + Install Command")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_kv_block(slide, [
        ("processEmailQueue", "installNotificationTriggers → tiap 15 menit"),
        ("cleanupOldNotifications", "installNotificationTriggers → tiap hari"),
        ("processTelegramQueue", "installNotificationChannelTriggers → tiap 15 menit"),
        ("pollTelegramUpdates", "installNotificationChannelTriggers → tiap 5 menit"),
        ("processGoogleChatQueue", "installNotificationChannelTriggers → tiap 15 menit"),
        ("dailyBackup", "installBackupTrigger → tiap hari jam 02:00 Asia/Jakarta"),
        ("syncPendingCalendarEvents", "otomatis dipanggil saat resource create/update"),
    ], top=Inches(1.35), size=13)


def build_triggers_install(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Install / Uninstall Triggers")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_code_block(slide, """// Jalankan dari Apps Script editor (Run dropdown)

// Install semua notification queue trigger
installNotificationTriggers()          // email
installNotificationChannelTriggers()   // Telegram + Chat

// Install backup
installBackupTrigger()

// Uninstall (untuk maintenance)
uninstallNotificationTriggers()
uninstallNotificationChannelTriggers()
uninstallBackupTrigger()

// Cek daftar trigger yang aktif
// → Sidebar Triggers (⏰ icon) ATAU:
function listTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    Logger.log(t.getHandlerFunction() + ' — ' + t.getEventType());
  });
}""",
                   top=Inches(1.35), height=Inches(5.2))


# --- Section: Notification Channels --------------------------------------
def build_section_notif(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "8. Notification Channels"
    run.font.name = "Inter"
    run.font.size = Pt(48)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Email (Gmail API) • Telegram Bot • Google Chat Webhook",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_notif_email_admin(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Email — Konfigurasi + Monitor")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Delivery via GmailApp (script.send_mail) — kirim atas nama deployer",
        "Reply-to = Config.SUPPORT_EMAIL — user reply dibalas ke sana",
        "Batasan Workspace: 1500 email/hari (paid) atau 100 email/hari (free)",
        "Cek quota tersisa: MailApp.getRemainingDailyQuota()",
        "Config.EMAIL.MAX_ATTEMPTS = 5, QUEUE_MIN_AGE_MINUTES = 0",
        "Trigger processEmailQueue jalan tiap 15 menit — bisa manual force via editor",
        "Diagnostic: cek kolom emailStatus + emailError di sheet Notifications",
    ], top=Inches(1.35), size=13)


def build_notif_telegram_setup(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Telegram Bot — Setup (Admin)")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_code_block(slide, """# 1. Buat bot lewat @BotFather
#    /newbot → nama bot → username bot → dapat token

# 2. Simpan token via Apps Script editor (SEKALI — jangan commit)
setupTelegramBot('8910392910:AAECDrGoNpcPuKsTATGaIrAGA_0Eb0UkQ98')
# Function ini validasi via getMe + save ke ScriptProperties

# 3. Flip feature flag (Config.gs)
FEATURES: { TELEGRAM: true }

# 4. Push + redeploy new version
# $ clasp push  →  Deploy → Manage deployments → New version

# 5. Install trigger
installNotificationChannelTriggers()

# 6. Verify
diagnoseNotificationChannels()""",
                   top=Inches(1.35), height=Inches(5.2))


def build_notif_telegram_ops(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Telegram — Operasional Harian")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "User onboarding: Preferences → generate code → kirim /link CODE ke bot",
        "Poller jalan tiap 5 menit — /link, /unlink, /help",
        "Delivery worker: processTelegramQueue tiap 15 menit",
        "Rate limit Telegram: 1 msg/detik per chat, 30 msg/detik global",
        ("Sudah di-handle: HttpClient.sleep(1000) antar pesan, retry backoff", 1),
        "Bot token rotasi: kalau bocor, /revoke di @BotFather → setupTelegramBot(newToken)",
        "Diagnostic: diagnoseNotificationChannels() print state ke Executions log",
    ], top=Inches(1.35), size=13)


def build_notif_chat_setup(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Google Chat Webhook — Setup")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "TIDAK butuh global setup di Admin — cukup flip feature flag",
        "Setiap user setup webhook mereka sendiri di Preferences",
        "Admin task: enable Config.FEATURES.GOOGLE_CHAT = true → clasp push → redeploy",
        "User flow: buat space personal → Manage webhooks → copy URL",
        "URL validation: harus chat.googleapis.com/v1/spaces/…/messages",
        "Rate limit per space: ~60 msg/menit — Config.NOTIFICATION_CHANNELS.CHAT.MAX_PER_RUN = 30",
        "Delivery worker: processGoogleChatQueue tiap 15 menit",
    ], top=Inches(1.35), size=13)


# --- Section: User provisioning ------------------------------------------
def build_section_users(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "9. User Provisioning"
    run.font.name = "Inter"
    run.font.size = Pt(52)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Create, link, unlock, reset password, delete, audit",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_users_create(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Create User")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Preferred: via UI — Sidebar → Settings → Users → New user",
        "Manual (jarang): edit sheet Users langsung (bukan best practice)",
    ], top=Inches(1.35), size=14)
    add_kv_block(slide, [
        ("id", "USR_<random8> — auto-generate"),
        ("email", "harus lowercase, harus unique"),
        ("passwordHash", "kosongkan → user set saat login pertama"),
        ("role", "Admin/Director/OM/PM/Finance/Employee (case-sensitive)"),
        ("employeeId", "kosong → sistem auto-link kalau email match Employees.email"),
        ("isActive", "TRUE — set FALSE untuk soft-disable"),
        ("failedLoginCount", "0"),
        ("createdAt / updatedAt", "auto-populated"),
    ], top=Inches(2.8), size=12)


def build_users_unlock(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Unlock + Reset Password")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "User kena lockout setelah LOGIN_MAX_ATTEMPTS (default 5x) dalam 15 menit",
        "Lockout otomatis expire setelah window habis, TAPI Admin bisa unlock manual:",
        ("Sheet Users → cari row user → set failedLoginCount = 0", 1),
        ("Cache invalidate otomatis karena sheet write", 1),
        "Force reset password (paksa user set baru):",
        ("Kosongkan cell passwordHash + resetPasswordToken", 1),
        ("User login pertama → prompted set-password form", 1),
        "Send reset email dari UI: klik user row → menu → \"Send password reset\"",
    ], top=Inches(1.35), size=13)


def build_users_deactivate(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Deactivate + Delete User")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Deactivate (recommended): set isActive = FALSE",
        ("User tidak bisa login, tapi data historis (expense, approval) tetap intact", 1),
        ("Bisa reactivate dengan set isActive = TRUE lagi", 1),
        "Delete (permanent): set isDeleted = TRUE",
        ("Tidak muncul di UI, TAPI row masih ada di sheet untuk audit trail", 1),
        ("Hard delete: hapus row langsung — HANYA untuk demo data / kesalahan input", 1),
        "Foreign key: expense/approval yang refer ke user dihapus tetap render — display fallback ke email",
    ], top=Inches(1.35), size=13)


# --- Section: Backup + restore -------------------------------------------
def build_section_backup(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "10. Backup + Restore"
    run.font.name = "Inter"
    run.font.size = Pt(52)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Sheets version history + dailyBackup + Drive Takeout",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_backup_layers(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "3 Layer Backup")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_kv_block(slide, [
        ("Layer 1 — Google Sheets versioning",
         "Otomatis, 30 hari retention, granularity per-edit — undo cepat"),
        ("Layer 2 — dailyBackup (in-app)",
         "installBackupTrigger → copy sheet + folder ke backup path, harian"),
        ("Layer 3 — Google Takeout",
         "Full export Workspace bulanan/kuartalan — offline archive"),
    ], top=Inches(1.35), size=14)
    add_callout_box(slide, "REKOMENDASI",
                    "Layer 1 untuk undo cepat (mistake operator). "
                    "Layer 2 untuk daily rollback point (misalnya batch corrupt). "
                    "Layer 3 untuk disaster recovery (Workspace hilang).",
                    top=Inches(5.0), height=Inches(1.5), accent=BRAND_SUCCESS)


def build_backup_daily(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "dailyBackup — In-App Automated Backup")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Trigger: dailyBackup — installBackupTrigger()",
        "Default: setiap hari jam 02:00 Asia/Jakarta",
        "Aksi:",
        ("Copy Spreadsheet ke folder backups/YYYY-MM-DD/ERP-Backup.xlsx", 1),
        ("Copy Drive attachment folder → snapshot per resource", 1),
        ("Retention default: 30 hari (config di BackupService)", 1),
        "Rerun manual: dari editor jalankan fungsi dailyBackup",
        "Monitor: Executions log — cari fungsi dailyBackup, cek Return / Errors",
    ], top=Inches(1.35), size=13)


def build_backup_restore(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Restore Procedure")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Skenario 1 — Rollback edit terakhir:",
        ("Sheet → File → Version history → See version history → pilih waktu → Restore", 1),
        "Skenario 2 — Restore full sheet dari daily backup:",
        ("Buka backup file di backups/YYYY-MM-DD/", 1),
        ("Copy sheet yang dibutuhkan → paste ke Spreadsheet production", 1),
        ("Update Config.SPREADSHEET_ID kalau restore ke sheet baru", 1),
        "Skenario 3 — Attachment hilang:",
        ("Cek Drive Trash (30 hari retention)", 1),
        ("Kalau tidak ada: restore dari Google Takeout archive", 1),
    ], top=Inches(1.35), size=13)


# --- Section: Monitoring --------------------------------------------------
def build_section_monitoring(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "11. Monitoring"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "AuditLogs, Notifications, Executions log, Stackdriver",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_monitor_audit(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "AuditLogs Sheet")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Setiap mutasi + auth event tercatat — append-only",
        "Kolom: id, timestamp, userId, action, module, resourceId, before, after, ip, ua",
        "Kolom action: CREATE, UPDATE, DELETE, APPROVE, REJECT, LOGIN, LOGOUT, LINK, SEND, dll",
        "Modul: USER, EMPLOYEE, PROJECT, EXPENSE, NOTIFICATION_CHANNEL, dll",
        "Query rutin: filter action=PERMISSION_DENIED → cari attempted-privilege-escalation",
        "Retention default: unlimited (Config.AUDIT_LOG_RETENTION_DAYS = 0)",
        "Manual cleanup: filter timestamp < X → delete rows kalau sheet terlalu besar",
    ], top=Inches(1.35), size=13)


def build_monitor_notif(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Notifications Sheet — Delivery Status")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Setiap notifikasi ada 3 status delivery: email, telegram, chat",
        "Kolom per channel: <ch>Status, <ch>Attempts, <ch>SentAt, <ch>Error",
        "Nilai status: pending / sent / failed / disabled",
        "Query rutin: filter emailStatus=failed → cek emailError untuk root cause",
    ], top=Inches(1.35), size=14)
    add_code_block(slide, """// Dari Apps Script editor
function summarizeNotifDelivery() {
  const rows = NotificationRepository.findAll();
  const summary = {};
  rows.forEach(function (r) {
    ['email', 'telegram', 'chat'].forEach(function (ch) {
      const s = r[ch + 'Status'];
      if (!s) return;
      summary[ch + '.' + s] = (summary[ch + '.' + s] || 0) + 1;
    });
  });
  Logger.log(JSON.stringify(summary, null, 2));
}""",
                   top=Inches(3.5), height=Inches(3.2), size=11)


def build_monitor_executions(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Executions Log + Stackdriver")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Executions log: Apps Script editor → Executions (⏱ icon)",
        ("List semua trigger + manual run: waktu, durasi, status, log", 1),
        ("Filter by Function name / Type / Status", 1),
        ("Retention: 30 hari", 1),
        "Stackdriver Logging (exceptionLogging: STACKDRIVER):",
        ("Semua uncaught exception di-forward ke Cloud Logging", 1),
        ("Buka: script.google.com/…/executions atau Cloud Console → Logging", 1),
        "Cek Trigger sidebar (⏰) untuk lihat trigger aktif + failed count",
    ], top=Inches(1.35), size=13)


# --- Section: Diagnostic --------------------------------------------------
def build_section_diagnostic(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "12. Diagnostic"
    run.font.name = "Inter"
    run.font.size = Pt(56)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Health checks, verifyDeployment, diagnose*, DevTools console",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_diagnostic_verify(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "verifyDeployment — Health Check")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Function di src/07-triggers/DeploymentVerify.gs",
        "Cek yang di-verify:",
        ("Config.SPREADSHEET_ID + DRIVE_ROOT_FOLDER_ID akses OK", 1),
        ("Semua SHEETS.* konstanta punya sheet fisiknya", 1),
        ("Kolom-kolom di setiap sheet lengkap (tidak ada schema drift)", 1),
        ("Feature flag yang ON punya trigger + config yang dibutuhkan", 1),
        "Jalankan sebelum go-live + setelah every major deploy",
        "Return object ke Executions log — cari status: 'PASS' atau 'FAIL: <alasan>'",
    ], top=Inches(1.35), size=13)


def build_diagnostic_channels(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "diagnoseNotificationChannels")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_code_block(slide, """// Jalankan dari editor → Executions log

diagnoseNotificationChannels()

// Output:
// === Notification-channel diagnostic ===
// Config.FEATURES.TELEGRAM       : true
// Config.FEATURES.GOOGLE_CHAT    : false
// ScriptProperties bot token     : 8910…UkQ98
// TelegramService.isEnabled()    : true
// =======================================
// DIAGNOSIS: Backend is healthy. If the UI still hides
//   the Telegram column, the served HTML/JS bundle is
//   stale — hard-refresh (Cmd+Shift+R) the Web App.""",
                   top=Inches(1.35), height=Inches(4.0))


def build_diagnostic_devtools(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Browser DevTools — Frontend Debug")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Buka Web App URL → F12 (Chrome) atau Cmd+Opt+I (Mac)",
        "Console tab: cek log ERP.log(…) yang di-emit frontend + JS error",
        "Network tab: filter \"google.script.run\" untuk lihat RPC call + response",
        ("Payload: request body JSON, response: {ok, data, error}", 1),
        "Application tab → Local Storage → cek localStorage['erp:*'] state",
        "Sources tab → src/HtmlService.html → set breakpoint di module JS",
        "Hard-refresh: Cmd+Shift+R — force reload HtmlService bundle (bypass cache)",
    ], top=Inches(1.35), size=13)


# --- Section: Security ----------------------------------------------------
def build_section_security(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "13. Security Posture"
    run.font.name = "Inter"
    run.font.size = Pt(50)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Auth, password, session, permission, secrets, deployment access",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_security_auth(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Auth + Password Policy")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Hashing: PBKDF2-like (Config.PASSWORD.HASH_ITERATIONS = 10000)",
        "Salt: per-user random 16-byte + global pepper (ScriptProperties.PASSWORD_PEPPER)",
        "Policy: min 8 karakter + huruf besar + angka + simbol (semua bisa di-tune)",
        "Lockout: 5x salah dalam 15 menit → account locked sampai window habis",
        "Session: TTL 8 jam idle (sliding), 30 hari remember",
        "Recovery: reset link expire 1 jam, single-use",
    ], top=Inches(1.35), size=14)


def build_security_permissions(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Role + Permission Model")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Role: Admin, Director, OM, PM, Finance, Employee, Client",
        "Per role → assign Permission (module × action: read/create/update/delete/approve)",
        "Backend cek di setiap RPC route via PermissionService.can(ctx.userId, module, action)",
        "Frontend cek client-side untuk hide/show button (defense in depth — server test tetap authoritative)",
        "Setiap PERMISSION_DENIED masuk AuditLogs → monitor untuk anomali",
        "Ubah role user: sheet Users → edit kolom role → cache invalidate otomatis",
    ], top=Inches(1.35), size=13)


def build_security_secrets(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Secrets Management")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Yang WAJIB di ScriptProperties (bukan Config.gs):",
        ("PASSWORD_PEPPER — hashing pepper", 1),
        ("TELEGRAM_BOT_TOKEN — bot API token", 1),
        "Jangan pernah:",
        ("Commit token/pepper ke Git", 1),
        ("Print value token ke Logger.log()", 1),
        ("Share screenshot editor yang berisi ScriptProperties dialog", 1),
        "Rotasi: kalau bocor, revoke di source (BotFather / cukup generate PEPPER baru + force reset password semua user)",
    ], top=Inches(1.35), size=13)


def build_security_deployment(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Deployment Access Control")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "appsscript.json:",
        ("executeAs: USER_DEPLOYING — jalan pakai OAuth deployer (owner sheet)", 1),
        ("access: DOMAIN — hanya user di Workspace organisasi", 1),
        "Kalau butuh eksternal (client portal), buat DEPLOYMENT TERPISAH dengan access berbeda",
        ("Client Portal: bisa pakai deployment dengan ?app=portal + ClientUsers auth sendiri", 1),
        ("Tidak boleh ANYONE / ANYONE_ANONYMOUS untuk main deployment", 1),
        "Ganti deployer (rotasi): hanya via full re-deploy — bukan sekedar transfer ownership",
    ], top=Inches(1.35), size=13)


# --- Section: Troubleshooting --------------------------------------------
def build_section_troubleshoot(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "14. Troubleshooting"
    run.font.name = "Inter"
    run.font.size = Pt(52)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Skenario umum + langkah diagnosa + solusi",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_ts_login(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "User tidak bisa login")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        ("Symptom: \"Email atau password salah\" berulang", 0),
        ("Cek sheet Users kolom failedLoginCount — kalau ≥ 5, akun terkunci", 1),
        ("Solusi: set failedLoginCount = 0 → cache auto-invalidate", 1),
        ("Symptom: \"Session expired\" langsung setelah login", 0),
        ("Cek jam server — kalau ada NTP drift, session invalid", 1),
        ("Restart Apps Script (buka Executions log, tidak ada RTM eksplisit)", 1),
        ("Symptom: \"User tidak terdaftar\"", 0),
        ("Cek sheet Users — email match? Kolom isActive = TRUE?", 1),
        ("Cek sheet Users kolom isDeleted — kalau TRUE, di-soft-delete", 1),
    ], top=Inches(1.35), size=13)


def build_ts_email(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Email notifikasi tidak sampai")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        ("Cek sheet Notifications kolom emailStatus + emailError", 0),
        ("pending → belum diproses; run processEmailQueue manual", 1),
        ("failed → baca emailError; sering: \"Invalid recipient\" / rate limit", 1),
        ("Cek Preferences user — kategori Email masih ON?", 0),
        ("Cek quota harian: MailApp.getRemainingDailyQuota()", 0),
        ("Kalau habis → tunggu reset jam 00:00 Pacific (05:00 WIB besok)", 1),
        ("Cek folder Spam user + whitelist domain deployer", 0),
        ("Trigger tidak aktif → installNotificationTriggers()", 0),
    ], top=Inches(1.35), size=13)


def build_ts_telegram(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Telegram bot tidak balas / notif tidak sampai")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        ("Wajib pertama: diagnoseNotificationChannels() dari editor", 0),
        ("Cek Feature flag TELEGRAM = true?", 1),
        ("Cek token di ScriptProperties?", 1),
        ("Cek isEnabled() return true?", 1),
        ("Kalau feature flag true tapi UI tidak tampil kolom Telegram:", 0),
        ("Web App belum di-redeploy new version → deploy new version", 1),
        ("HtmlService cache stale → hard refresh (Cmd+Shift+R)", 1),
        ("Bot tidak balas /link:", 0),
        ("Poller belum jalan — tunggu 5 menit atau run pollTelegramUpdates manual", 1),
        ("Trigger tidak aktif → installNotificationChannelTriggers()", 1),
    ], top=Inches(1.35), size=13)


def build_ts_permission(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "\"Script does not have permission\"")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Symptom: RPC call gagal dengan pesan permission missing (Calendar / Drive / URL Fetch)",
        "Root cause: OAuth scope baru ditambah tapi deployer belum re-authorize",
        "Solusi cepat:",
        ("Editor → Function dropdown → authorizeAllScopes → Run", 1),
        ("Dialog OAuth muncul → allow semua scope → done", 1),
        "Verifikasi:",
        ("Editor → Project Settings → Show \"appsscript.json\" manifest file (aktifkan)", 1),
        ("Bandingkan oauthScopes vs authorized scopes (Settings → OAuth Consent)", 1),
    ], top=Inches(1.35), size=13)


def build_ts_deploy_stale(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Web App masih pakai kode lama setelah push")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "clasp push MEMANG jalan, TAPI Web App URL menyajikan versi TERAKHIR DEPLOY",
        "HEAD deployment (\"Test\") = selalu latest (jangan share URL ini ke user)",
        "Fixed version deployment = snapshot — harus di-redeploy tiap kali ada perubahan",
        "Solusi:",
        ("Editor → Deploy → Manage deployments", 1),
        ("Pilih deployment production → gear icon → Edit", 1),
        ("Version dropdown → \"New version\" → beri deskripsi → Deploy", 1),
        "Verifikasi: cek deployment info \"Version X\" naik satu",
    ], top=Inches(1.35), size=13)


def build_ts_scheme(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "\"Sheet not found\" atau kolom tidak ada")
    add_role_badge(slide, "ADMIN", BRAND_ADMIN)
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_bullets(slide, [
        "Symptom: RPC error \"Sheet <X> not found\" / \"undefined column Y\"",
        "Root cause: phase baru tapi migrasi belum jalan",
        "Solusi:",
        ("Editor → Function dropdown → migrateAll → Run (idempotent)", 1),
        ("Cek Executions log — pastikan tidak ada error di dalam", 1),
        "Kalau spesifik hanya 1 sheet: cari migrateXxx yang matching",
        "Verifikasi: buka Spreadsheet, pastikan tab sheet-nya ada",
    ], top=Inches(1.35), size=14)


# --- Section: Runbook Darurat --------------------------------------------
def build_section_runbook(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_DANGER)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(3.0), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "15. Runbook Darurat"
    run.font.name = "Inter"
    run.font.size = Pt(50)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    add_subtitle(slide, "Rollback, disable feature, revoke token, incident response",
                 top=Inches(4.3), left=Inches(0.5), size=18,
                 color=RGBColor(0xFF, 0xFF, 0xFF))


def build_runbook_rollback(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Rollback Deployment ke Version Sebelumnya")
    add_role_badge(slide, "URGENT", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Trigger: rilis baru muncul bug fatal (error semua user)",
        "Langkah:",
        ("Editor → Deploy → Manage deployments", 1),
        ("Pilih production deployment → gear → Edit", 1),
        ("Version dropdown → pilih version LAMA (yang stabil)", 1),
        ("Description: \"Rollback to vX due to <reason>\"", 1),
        ("Deploy → confirm", 1),
        "Effect: instan, atomic swap — user reload dapat versi lama",
        "Follow-up: revert git commit → cari root cause → deploy fix",
    ], top=Inches(1.35), size=13)


def build_runbook_disable(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Disable Feature Cepat (Kill Switch)")
    add_role_badge(slide, "URGENT", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Trigger: satu modul bug, tapi modul lain OK",
        "Langkah:",
        ("Edit src/00-config/Config.gs — set FEATURES.<MODULE>: false", 1),
        ("clasp push", 1),
        ("Deploy new version (jangan lupa!)", 1),
        "Kalau modul yang mati mengganggu queue:",
        ("Uninstall trigger relevan (contoh: uninstallNotificationChannelTriggers)", 1),
        "Setelah fix ready → flip flag → true → push → deploy",
        "Modul yang di-disable → sidebar hilang, RPC route return \"Feature disabled\"",
    ], top=Inches(1.35), size=13)


def build_runbook_revoke_token(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Revoke Token / Secret yang Bocor")
    add_role_badge(slide, "URGENT", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        "Skenario 1 — Telegram bot token bocor:",
        ("Buka @BotFather di Telegram → /mybots → pilih bot → API Token → Revoke", 1),
        ("Generate token baru", 1),
        ("Editor → setupTelegramBot('<new-token>') → save", 1),
        ("Verifikasi: diagnoseNotificationChannels()", 1),
        "Skenario 2 — PASSWORD_PEPPER bocor (worst case):",
        ("ScriptProperties → generate PEPPER baru → set", 1),
        ("Force-reset semua user password (kosongkan passwordHash column)", 1),
        ("Email semua user \"security incident, silakan set password baru\"", 1),
    ], top=Inches(1.35), size=13)


def build_runbook_incident(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Incident Response Checklist")
    add_role_badge(slide, "URGENT", BRAND_DANGER)
    add_accent_bar(slide, color=BRAND_DANGER)
    add_bullets(slide, [
        ("Detect — user report / trigger error email / dashboard anomaly", 0),
        ("Assess severity: user impact? data corruption? security breach?", 0),
        ("Contain — rollback / disable feature (5 menit max)", 0),
        ("Communicate — email SUPPORT_EMAIL + all affected users", 0),
        ("Diagnose — Executions log + AuditLogs + Notifications sheet", 0),
        ("Fix — code change + review + push + migrate + deploy", 0),
        ("Verify — verifyDeployment + diagnose* + user acceptance test", 0),
        ("Post-mortem — dokumentasikan di runbook baru + tambah alert / check preventif", 0),
    ], top=Inches(1.35), size=13)


def build_runbook_contacts(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, RGBColor(0xFF, 0xFF, 0xFF))
    add_title(slide, "Kontak Eskalasi")
    add_accent_bar(slide, color=BRAND_ADMIN)
    add_kv_block(slide, [
        ("Level 1 — Admin IT (kamu)",
         "Handle semua troubleshooting rutin dari daftar di slide sebelumnya"),
        ("Level 2 — Developer / Vendor",
         "Bug di source code, phase baru, feature request, hard delete data"),
        ("Level 3 — Google Workspace Admin",
         "Domain-wide issue, quota expansion, OAuth consent, account recovery"),
        ("Level 4 — Google Cloud Support",
         "Apps Script service outage, Sheets/Drive API issue, billing"),
        ("SUPPORT_EMAIL (config)", "Alamat user submit issue — monitor daily"),
    ], top=Inches(1.35), size=13)


def build_closing(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    set_slide_bg(slide, BRAND_ADMIN)
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(2.5), Inches(9.0), Inches(1.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "Selamat Bertugas"
    run.font.name = "Inter"
    run.font.size = Pt(60)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    tb2 = slide.shapes.add_textbox(Inches(0.5), Inches(4.0), Inches(9.0), Inches(1.5))
    tf2 = tb2.text_frame
    tf2.word_wrap = True
    p2 = tf2.paragraphs[0]
    p2.alignment = PP_ALIGN.CENTER
    r2 = p2.add_run()
    r2.text = ("Handbook ini living document — perbarui setiap phase baru rilis, "
               "setiap runbook baru dibutuhkan.")
    r2.font.name = "Inter"
    r2.font.size = Pt(16)
    r2.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    tb3 = slide.shapes.add_textbox(Inches(0.5), Inches(5.5), Inches(9.0), Inches(0.6))
    tf3 = tb3.text_frame
    p3 = tf3.paragraphs[0]
    p3.alignment = PP_ALIGN.CENTER
    r3 = p3.add_run()
    r3.text = f"{DOC_TITLE}  •  Versi 1.0  •  2026"
    r3.font.name = "Inter"
    r3.font.size = Pt(12)
    r3.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def main():
    prs = Presentation()
    prs.slide_width = Inches(10)
    prs.slide_height = Inches(7.5)

    builders = [
        build_cover,
        build_intro_who,
        build_agenda,

        build_section_arch,
        build_arch_overview,
        build_arch_layers,
        build_arch_data_flow,

        build_section_prereq,
        build_prereq_google,
        build_prereq_local,
        build_prereq_oauth,

        build_section_install,
        build_install_step1,
        build_install_step2,
        build_install_step3,
        build_install_step4,
        build_install_step5,

        build_section_config,
        build_config_gs,
        build_config_secrets,
        build_config_feature_flags,

        build_section_migrations,
        build_migrations_overview,
        build_migrations_list,
        build_migrations_when,

        build_section_deploy,
        build_deploy_workflow,
        build_deploy_versions,

        build_section_triggers,
        build_triggers_overview,
        build_triggers_list,
        build_triggers_install,

        build_section_notif,
        build_notif_email_admin,
        build_notif_telegram_setup,
        build_notif_telegram_ops,
        build_notif_chat_setup,

        build_section_users,
        build_users_create,
        build_users_unlock,
        build_users_deactivate,

        build_section_backup,
        build_backup_layers,
        build_backup_daily,
        build_backup_restore,

        build_section_monitoring,
        build_monitor_audit,
        build_monitor_notif,
        build_monitor_executions,

        build_section_diagnostic,
        build_diagnostic_verify,
        build_diagnostic_channels,
        build_diagnostic_devtools,

        build_section_security,
        build_security_auth,
        build_security_permissions,
        build_security_secrets,
        build_security_deployment,

        build_section_troubleshoot,
        build_ts_login,
        build_ts_email,
        build_ts_telegram,
        build_ts_permission,
        build_ts_deploy_stale,
        build_ts_scheme,

        build_section_runbook,
        build_runbook_rollback,
        build_runbook_disable,
        build_runbook_revoke_token,
        build_runbook_incident,
        build_runbook_contacts,

        build_closing,
    ]

    total = len(builders)
    for i, build in enumerate(builders):
        build(prs)
        name = build.__name__
        is_full_bleed_header = (
            name.startswith("build_section_")
            or name == "build_cover"
            or name == "build_closing"
        )
        if not is_full_bleed_header:
            add_footer(prs.slides[i], slide_num=i + 1, total=total)

    out = Path("docs/LA-ITPS-ERP-Admin-Handbook.pptx")
    out.parent.mkdir(parents=True, exist_ok=True)
    prs.save(out)
    print(f"OK: wrote {out} ({total} slides)")


if __name__ == "__main__":
    main()
