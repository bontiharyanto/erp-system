"""
Shared Word document utilities for the LA-ITPS ERP documentation suite.

Provides:
- A branded cover page renderer (LA-ITPS accent + company name)
- A Table-of-Contents field renderer (auto-refresh on open in Word)
- Consistent heading + body styles
- Helpers to add note/warning/tip callout boxes, tables, and code blocks

Every generator (technical / admin / user / migration / troubleshooting /
Q&A) imports from this module so branding stays coherent across all six
deliverables.
"""

from __future__ import annotations

import os
from datetime import date

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml.ns import nsdecls, qn
from docx.oxml import OxmlElement
from docx.shared import Cm, Pt, RGBColor


# ---------- Brand palette ------------------------------------------------
BRAND_PRIMARY = RGBColor(0x0D, 0x6E, 0xFD)   # LA-ITPS Blue
BRAND_SUCCESS = RGBColor(0x19, 0x87, 0x54)
BRAND_WARNING = RGBColor(0xFF, 0xC1, 0x07)
BRAND_DANGER = RGBColor(0xDC, 0x35, 0x45)
BRAND_MUTED = RGBColor(0x6C, 0x75, 0x7D)
BRAND_DARK = RGBColor(0x21, 0x25, 0x29)
BRAND_ACCENT = RGBColor(0x0D, 0xCA, 0xF0)

COMPANY = "LA ITPS"
PRODUCT = "LA ITPS ERP"
VERSION = "Phase 3k (Field Ops Settlement)"


# ---------- Low-level XML helpers ----------------------------------------
def _shade(cell, hex_color: str) -> None:
    """Apply cell background colour (hex without '#')."""
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), hex_color)
    tc_pr.append(shd)


def _borders(cell, color: str = "DEE2E6") -> None:
    """Apply thin borders on all sides of a table cell."""
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_borders = OxmlElement("w:tcBorders")
    for side in ("top", "left", "bottom", "right"):
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "4")
        el.set(qn("w:color"), color)
        tc_borders.append(el)
    tc_pr.append(tc_borders)


# ---------- Style bootstrap ----------------------------------------------
def bootstrap_styles(doc: Document) -> Document:
    """Apply base font + heading colour palette consistent across documents.

    Word ships with sane defaults for Normal/Heading N; we just retune
    the font family + colour so every generated document reads as a
    single visual family.
    """
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    for level, size in ((1, 22), (2, 16), (3, 13), (4, 12)):
        style = doc.styles[f"Heading {level}"]
        style.font.name = "Calibri"
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = BRAND_PRIMARY if level <= 2 else BRAND_DARK
        style.paragraph_format.space_before = Pt(18 if level == 1 else 12)
        style.paragraph_format.space_after = Pt(6)
        style.paragraph_format.keep_with_next = True

    return doc


# ---------- Cover page ---------------------------------------------------
def cover_page(doc: Document, title: str, subtitle: str, doc_type: str) -> None:
    """Render the branded cover page + a page break to the TOC."""
    # LA-ITPS accent bar (a shaded 3-row × 1-col table gives us a clean
    # coloured band without messing with drawing shapes).
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    row = tbl.rows[0]
    row.height = Cm(2.4)
    cell = row.cells[0]
    _shade(cell, "0D6EFD")
    inner = cell.paragraphs[0]
    inner.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = inner.add_run(COMPANY)
    run.font.size = Pt(28)
    run.font.bold = True
    run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    # 5 cm spacer
    for _ in range(3):
        doc.add_paragraph()

    p_type = doc.add_paragraph()
    p_type.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p_type.add_run(doc_type.upper())
    r.font.size = Pt(11)
    r.font.bold = True
    r.font.color.rgb = BRAND_MUTED

    p_title = doc.add_paragraph()
    p_title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p_title.add_run(title)
    r.font.size = Pt(28)
    r.font.bold = True
    r.font.color.rgb = BRAND_DARK

    p_sub = doc.add_paragraph()
    p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p_sub.add_run(subtitle)
    r.font.size = Pt(13)
    r.font.color.rgb = BRAND_MUTED

    for _ in range(6):
        doc.add_paragraph()

    # Footer meta block
    meta = doc.add_table(rows=4, cols=2)
    meta.alignment = WD_TABLE_ALIGNMENT.CENTER
    meta.autofit = False
    for row in meta.rows:
        row.height = Cm(0.7)
    entries = [
        ("Produk", PRODUCT),
        ("Versi", VERSION),
        ("Tanggal Terbit", date.today().strftime("%d %B %Y")),
        ("Klasifikasi", "Internal — Distribusi Terbatas"),
    ]
    for (label, value), row in zip(entries, meta.rows):
        left, right = row.cells
        left.width = Cm(5)
        right.width = Cm(7)
        left.paragraphs[0].add_run(label).bold = True
        right.paragraphs[0].add_run(value)
        _borders(left)
        _borders(right)
        _shade(left, "F8F9FA")

    doc.add_page_break()


# ---------- Table of Contents (Word field) -------------------------------
def toc(doc: Document, depth: int = 3) -> None:
    """Insert a Word TOC field. Word auto-populates it on first open
    (right-click → 'Update Field') or on print preview."""
    p = doc.add_paragraph()
    r = p.add_run("Daftar Isi")
    r.font.size = Pt(18)
    r.font.bold = True
    r.font.color.rgb = BRAND_PRIMARY

    p2 = doc.add_paragraph()
    run = p2.add_run()
    fld_char1 = OxmlElement("w:fldChar")
    fld_char1.set(qn("w:fldCharType"), "begin")

    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f'TOC \\o "1-{depth}" \\h \\z \\u'

    fld_char2 = OxmlElement("w:fldChar")
    fld_char2.set(qn("w:fldCharType"), "separate")

    placeholder = OxmlElement("w:t")
    placeholder.text = (
        "Klik kanan → 'Update Field' setelah membuka dokumen di "
        "Microsoft Word untuk memuat daftar isi."
    )

    fld_char3 = OxmlElement("w:fldChar")
    fld_char3.set(qn("w:fldCharType"), "end")

    r_elem = run._r
    r_elem.append(fld_char1)
    r_elem.append(instr)
    r_elem.append(fld_char2)
    r_elem.append(placeholder)
    r_elem.append(fld_char3)

    doc.add_page_break()


# ---------- Content primitives -------------------------------------------
def h1(doc: Document, text: str) -> None:
    doc.add_heading(text, level=1)


def h2(doc: Document, text: str) -> None:
    doc.add_heading(text, level=2)


def h3(doc: Document, text: str) -> None:
    doc.add_heading(text, level=3)


def h4(doc: Document, text: str) -> None:
    doc.add_heading(text, level=4)


def p(doc: Document, text: str, bold: bool = False, italic: bool = False) -> None:
    para = doc.add_paragraph()
    run = para.add_run(text)
    run.font.bold = bold
    run.font.italic = italic


def bullet(doc: Document, text: str, level: int = 0) -> None:
    para = doc.add_paragraph(style="List Bullet")
    para.paragraph_format.left_indent = Cm(0.6 + level * 0.5)
    para.add_run(text)


def bullets(doc: Document, items: list) -> None:
    """Accepts strings, or (text, sub-items) tuples for one nesting level."""
    for item in items:
        if isinstance(item, tuple):
            bullet(doc, item[0])
            for sub in item[1]:
                bullet(doc, sub, level=1)
        else:
            bullet(doc, item)


def numbered(doc: Document, items: list) -> None:
    for item in items:
        para = doc.add_paragraph(style="List Number")
        para.paragraph_format.left_indent = Cm(0.6)
        para.add_run(item)


def code(doc: Document, text: str) -> None:
    """Monospace code block wrapped in a shaded table cell."""
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    cell = tbl.rows[0].cells[0]
    _shade(cell, "F1F3F5")
    _borders(cell, "DEE2E6")
    para = cell.paragraphs[0]
    para.paragraph_format.space_before = Pt(4)
    para.paragraph_format.space_after = Pt(4)
    run = para.add_run(text)
    run.font.name = "Consolas"
    run.font.size = Pt(10)
    run.font.color.rgb = BRAND_DARK
    doc.add_paragraph()


def callout(doc: Document, kind: str, title: str, body: str) -> None:
    """Kind ∈ 'note' (blue), 'tip' (green), 'warning' (amber), 'danger' (red)."""
    palette = {
        "note":    ("CFE2FF", "0D6EFD", "INFO"),
        "tip":     ("D1E7DD", "198754", "TIPS"),
        "warning": ("FFF3CD", "FFC107", "PERHATIAN"),
        "danger":  ("F8D7DA", "DC3545", "PENTING"),
    }
    fill, border, tag = palette.get(kind, palette["note"])

    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT
    cell = tbl.rows[0].cells[0]
    _shade(cell, fill)
    _borders(cell, border)
    para = cell.paragraphs[0]
    r_tag = para.add_run(f"[{tag}] ")
    r_tag.font.bold = True
    r_title = para.add_run(title + "\n")
    r_title.font.bold = True
    para.add_run(body)
    doc.add_paragraph()


def table(doc: Document, headers: list, rows: list,
          col_widths: list | None = None,
          shade_header: str = "0D6EFD",
          header_text_color: RGBColor | None = None) -> None:
    """Create a table with a shaded header row + thin borders on every cell."""
    tbl = doc.add_table(rows=1 + len(rows), cols=len(headers))
    tbl.alignment = WD_TABLE_ALIGNMENT.LEFT

    if col_widths:
        for row in tbl.rows:
            for cell, w in zip(row.cells, col_widths):
                cell.width = w

    for cell, h in zip(tbl.rows[0].cells, headers):
        _shade(cell, shade_header)
        _borders(cell)
        para = cell.paragraphs[0]
        run = para.add_run(h)
        run.font.bold = True
        run.font.color.rgb = header_text_color or RGBColor(0xFF, 0xFF, 0xFF)

    for r_i, row_data in enumerate(rows, start=1):
        for cell, value in zip(tbl.rows[r_i].cells, row_data):
            _borders(cell)
            para = cell.paragraphs[0]
            para.add_run(str(value)).font.size = Pt(10)

    doc.add_paragraph()


# ---------- Section chapter divider -------------------------------------
def chapter_break(doc: Document, chapter: str, title: str) -> None:
    """Full-width shaded band that opens a new chapter."""
    doc.add_page_break()
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = tbl.rows[0].cells[0]
    _shade(cell, "0D6EFD")
    para = cell.paragraphs[0]
    para.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = para.add_run(f"{chapter}\n")
    r.font.bold = True
    r.font.size = Pt(11)
    r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    r2 = para.add_run(title)
    r2.font.bold = True
    r2.font.size = Pt(22)
    r2.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
    doc.add_paragraph()


# ---------- Save --------------------------------------------------------
OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "..", "word")


def save(doc: Document, filename: str) -> str:
    """Save the document to docs/word/<filename> and return its path."""
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    path = os.path.join(OUTPUT_DIR, filename)
    doc.save(path)
    return os.path.abspath(path)


def new_document(title: str, subtitle: str, doc_type: str) -> Document:
    """Return a Document with base styles + cover + TOC placeholder already in it."""
    doc = Document()
    bootstrap_styles(doc)
    cover_page(doc, title, subtitle, doc_type)
    toc(doc, depth=3)
    return doc
