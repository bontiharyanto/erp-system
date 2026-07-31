/**
 * ReportRenderer (Phase 2f) — turns a **structured report spec** into a
 * downloadable file (PDF, XLSX, CSV).
 *
 * Spec shape (produced by ReportService's per-report builders):
 *
 *   {
 *     title:    'Budget vs Actual — Sinar Jaya HQ Tower · FY2026',
 *     subtitle: 'Generated 2026-07-30 · scope: project-only',
 *     meta:     [{ label: 'Project', value: 'Sinar Jaya HQ Tower' }, ...],
 *     sections: [
 *       {
 *         title: 'Line items',                       // optional heading row
 *         columns: [
 *           { key: 'maCode',      label: 'MA',           width: 60 },
 *           { key: 'planned',     label: 'Planned',      width: 110, align: 'right', numberFormat: '#,##0' },
 *           { key: 'utilization', label: 'Utilisation',  width: 100, align: 'right', numberFormat: '0.0%' },
 *         ],
 *         rows: [{maCode:'MA-01', planned: 1000000, utilization: 0.42}, ...],
 *         totalRow: {maCode: 'Total', planned: 12500000, utilization: 0.31}, // optional
 *       }
 *     ],
 *     footer:   'Page {page} of {pages} · ERP · confidential',
 *   }
 *
 * Rendering pipeline:
 *   1. Create a temp Google Sheet under `reports/_tmp/` (DriveHelper).
 *   2. Write the spec into it — banner, meta table, then one block per
 *      section with a formatted header row + data rows + optional totals.
 *   3. Call the export URL with the caller's OAuth token to get the Blob.
 *      • PDF: `?format=pdf&size=A4&portrait=1&fitw=true...`
 *      • XLSX: `?format=xlsx`
 *   4. Save that Blob under `reports/<YYYY>-<MM>/` (DriveHelper).
 *   5. Trash the temp Sheet.
 *
 * CSV is rendered in-memory (no temp Sheet) — much cheaper on wall time.
 *
 * NOTE: The export URL is served by `docs.google.com`, so `UrlFetchApp`
 * must send `Authorization: Bearer <token>`. The OAuth scope granted to
 * the container-bound script is enough — no advanced-service enable needed.
 */

const ReportRenderer = (function () {

  const EXPORT_URL_BASE = 'https://docs.google.com/spreadsheets/d/';

  // -----------------------------------------------------------------
  // Public
  // -----------------------------------------------------------------

  /**
   * Render the spec to the requested format.
   *
   * @param {Object} spec  structured report spec (see file header)
   * @param {string} format one of REPORT_FORMAT.PDF|XLSX|CSV
   * @returns {{fileId?:string, url?:string, filename:string, mimeType:string,
   *   size:number, csv?:string}}
   */
  function render(spec, format) {
    if (!spec) throw new Error('ReportRenderer.render: spec is required.');
    const fmt = String(format || REPORT_FORMAT.PDF).toLowerCase();
    if (fmt === REPORT_FORMAT.CSV) {
      return _renderCsv(spec);
    }
    if (fmt !== REPORT_FORMAT.PDF && fmt !== REPORT_FORMAT.XLSX) {
      throw ValidationError('Unsupported report format: ' + format, { format: 'unsupported' });
    }
    return _renderViaSheet(spec, fmt);
  }

  // -----------------------------------------------------------------
  // Google-Sheet-based render (PDF, XLSX)
  // -----------------------------------------------------------------

  function _renderViaSheet(spec, fmt) {
    const baseName = _safeName(spec.title || 'report');
    const ss = DriveHelper.createTempReportSpreadsheet(baseName);
    const tempId = ss.getId();
    try {
      _writeSpec(ss, spec, fmt);
      const blob = _exportBlob(tempId, spec, fmt);
      const filename = baseName + '.' + fmt;
      const saved = DriveHelper.saveReportBlob(blob, filename);
      return saved;
    } finally {
      try { DriveApp.getFileById(tempId).setTrashed(true); }
      catch (e) {
        Log && Log.warn && Log.warn('report.render.tempTrashFailed', {
          error: String(e),
          tempId: tempId,
        });
      }
    }
  }

  function _writeSpec(ss, spec, fmt) {
    const sheet = ss.getActiveSheet();
    sheet.setName(_safeName(spec.title || 'Report').substring(0, 90));
    sheet.clear();
    // Wide default column so headers with long labels don't wrap on PDF.
    sheet.setColumnWidth(1, 220);

    let row = 1;
    row = _writeBanner(sheet, spec, row);
    row = _writeMeta(sheet, spec.meta || [], row);

    (spec.sections || []).forEach(function (section) {
      row = _writeSection(sheet, section, row, fmt);
      // Blank spacer row between sections
      row += 1;
    });

    if (spec.footer) {
      sheet.getRange(row, 1).setValue(spec.footer)
        .setFontStyle('italic')
        .setFontColor('#888');
    }

    SpreadsheetApp.flush();
  }

  function _writeBanner(sheet, spec, row) {
    sheet.getRange(row, 1).setValue(spec.title || 'Report')
      .setFontSize(16)
      .setFontWeight('bold');
    row += 1;
    if (spec.subtitle) {
      sheet.getRange(row, 1).setValue(spec.subtitle)
        .setFontSize(10)
        .setFontColor('#666');
      row += 1;
    }
    // spacer
    row += 1;
    return row;
  }

  function _writeMeta(sheet, meta, row) {
    if (!meta || !meta.length) return row;
    meta.forEach(function (kv) {
      sheet.getRange(row, 1).setValue(String(kv.label || '') + ':')
        .setFontWeight('bold')
        .setHorizontalAlignment('right');
      sheet.getRange(row, 2).setValue(kv.value == null ? '' : kv.value);
      row += 1;
    });
    row += 1; // spacer
    return row;
  }

  function _writeSection(sheet, section, startRow, fmt) {
    const columns = section.columns || [];
    if (!columns.length) return startRow;

    let row = startRow;
    if (section.title) {
      sheet.getRange(row, 1).setValue(section.title)
        .setFontWeight('bold')
        .setFontSize(12);
      row += 1;
    }

    // Header row
    const headerRange = sheet.getRange(row, 1, 1, columns.length);
    headerRange.setValues([columns.map(function (c) { return c.label || c.key; })]);
    headerRange
      .setFontWeight('bold')
      .setBackground('#f0f2f5')
      .setBorder(true, true, true, true, false, false, '#c8ced4', SpreadsheetApp.BorderStyle.SOLID);
    columns.forEach(function (c, i) {
      const col = i + 1;
      if (c.width) sheet.setColumnWidth(col, Number(c.width));
      if (c.align) sheet.getRange(row, col).setHorizontalAlignment(c.align);
    });
    row += 1;

    // Data rows
    const rows = section.rows || [];
    if (rows.length) {
      const matrix = rows.map(function (r) {
        return columns.map(function (c) {
          const v = r ? r[c.key] : null;
          return v === undefined || v === null ? '' : v;
        });
      });
      const dataRange = sheet.getRange(row, 1, matrix.length, columns.length);
      dataRange.setValues(matrix);
      // Column-level formatting
      columns.forEach(function (c, i) {
        const col = i + 1;
        const range = sheet.getRange(row, col, matrix.length, 1);
        if (c.numberFormat) range.setNumberFormat(c.numberFormat);
        if (c.align) range.setHorizontalAlignment(c.align);
        if (c.wrap) range.setWrap(true);
      });
      row += matrix.length;
    }

    // Total row
    if (section.totalRow) {
      const tr = section.totalRow;
      const totalMatrix = columns.map(function (c) {
        const v = tr[c.key];
        return v === undefined || v === null ? '' : v;
      });
      const totalRange = sheet.getRange(row, 1, 1, columns.length);
      totalRange.setValues([totalMatrix]);
      totalRange
        .setFontWeight('bold')
        .setBackground('#fff8e1')
        .setBorder(true, true, true, true, false, false, '#b08a00', SpreadsheetApp.BorderStyle.SOLID);
      columns.forEach(function (c, i) {
        const col = i + 1;
        if (c.numberFormat) sheet.getRange(row, col).setNumberFormat(c.numberFormat);
        if (c.align) sheet.getRange(row, col).setHorizontalAlignment(c.align);
      });
      row += 1;
    }

    // Freeze the header row for the first section — makes long PDFs
    // scannable and lets the user filter in the XLSX out-of-the-box.
    if (fmt === REPORT_FORMAT.XLSX && startRow === (sheet.getFrozenRows() + 1)) {
      // Best-effort; failing to freeze doesn't break the render.
      try { sheet.setFrozenRows(row - 1); } catch (_e) { /* ignore */ }
    }

    return row;
  }

  // -----------------------------------------------------------------
  // Export URL (Google Sheets → PDF|XLSX Blob)
  // -----------------------------------------------------------------

  function _exportBlob(spreadsheetId, spec, fmt) {
    const params = {
      format: fmt,
      // Sheet-scope: entire spreadsheet is fine — we only use one sheet.
      // Fits the whole width to the page so wide reports don't spill.
      fitw: 'true',
    };
    if (fmt === REPORT_FORMAT.PDF) {
      const pdf = _pdfParams(spec);
      Object.keys(pdf).forEach(function (k) { params[k] = pdf[k]; });
    }
    const url = EXPORT_URL_BASE + encodeURIComponent(spreadsheetId) + '/export?' +
      Object.keys(params).map(function (k) {
        return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
      }).join('&');
    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    const code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      Log && Log.error && Log.error('report.export.httpFailure', {
        code: code,
        body: String(res.getContentText()).substring(0, 500),
      });
      throw AppError(ERROR_CODES.UPSTREAM_ERROR,
        'Report export failed with HTTP ' + code + '. Try again.');
    }
    return res.getBlob();
  }

  function _pdfParams(spec) {
    const cfg = (Config && Config.REPORT) || {};
    const size = String(cfg.PDF_PAGE_SIZE || 'A4');
    const orientation = (spec && spec.pdfOrientation) || cfg.PDF_ORIENTATION_DEFAULT || 'portrait';
    const margins = cfg.PDF_MARGINS_INCHES || {};
    return {
      size: size,
      portrait: orientation === 'portrait' ? 'true' : 'false',
      sheetnames: 'false',
      printtitle: 'false',
      pagenumbers: 'true',
      gridlines: 'false',
      fzr: 'true',
      top_margin: String(margins.top != null ? margins.top : 0.5),
      bottom_margin: String(margins.bottom != null ? margins.bottom : 0.5),
      left_margin: String(margins.left != null ? margins.left : 0.5),
      right_margin: String(margins.right != null ? margins.right : 0.5),
    };
  }

  // -----------------------------------------------------------------
  // CSV renderer — one file per section, or a flattened CSV when only
  // one section exists. Cheap: no temp Sheet, no UrlFetchApp round-trip.
  // -----------------------------------------------------------------

  function _renderCsv(spec) {
    const baseName = _safeName(spec.title || 'report');
    const lines = [];
    if (spec.title) lines.push(_csvEscape(spec.title));
    if (spec.subtitle) lines.push(_csvEscape(spec.subtitle));
    (spec.meta || []).forEach(function (kv) {
      lines.push(_csvEscape(kv.label) + ',' + _csvEscape(kv.value));
    });
    if (lines.length) lines.push('');

    (spec.sections || []).forEach(function (section, idx) {
      if (idx > 0) lines.push('');
      if (section.title) lines.push(_csvEscape(section.title));
      const columns = section.columns || [];
      if (!columns.length) return;
      lines.push(columns.map(function (c) { return _csvEscape(c.label || c.key); }).join(','));
      (section.rows || []).forEach(function (r) {
        lines.push(columns.map(function (c) {
          return _csvEscape(r ? r[c.key] : '');
        }).join(','));
      });
      if (section.totalRow) {
        lines.push(columns.map(function (c) {
          return _csvEscape(section.totalRow[c.key]);
        }).join(','));
      }
    });

    const csv = lines.join('\r\n');
    // Note: Save server-side too so audit + download URL are uniform.
    const blob = Utilities.newBlob(csv, 'text/csv', baseName + '.csv');
    const saved = DriveHelper.saveReportBlob(blob, baseName + '.csv');
    saved.csv = csv;
    return saved;
  }

  // -----------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------

  function _safeName(name) {
    return String(name || '')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 120) || 'report';
  }

  function _csvEscape(value) {
    if (value === null || value === undefined) return '';
    let s = String(value);
    if (/[",\r\n]/.test(s)) {
      s = '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  return {
    render: render,
    _writeSpec: _writeSpec,           // exported for unit-style checks
    _renderCsv: _renderCsv,
    _safeName: _safeName,
  };
})();
