/**
 * CsvParser — thin wrapper over `Utilities.parseCsv` with the paper-cuts
 * a real-world CSV importer needs (Phase 2h).
 *
 * Google's built-in `Utilities.parseCsv` handles RFC 4180 quoting and
 * escapes but does *not*:
 *   • strip the UTF-8 BOM Excel prepends to "Save As CSV UTF-8" files
 *   • trim trailing empty rows Excel tacks on
 *   • normalize headers (trim + case-insensitive matching)
 *   • dedupe / detect blank headers
 *
 * `CsvParser.parse(text)` returns a normalized `{ headers, rows, meta }`
 * envelope so downstream code (ImportValidator, ImportService) never has
 * to worry about any of the above.
 *
 * The parser is pure and side-effect-free — it neither reads nor writes
 * Sheets, Drive, or Cache.
 */

const CsvParser = (function () {
  /**
   * Parse a CSV string into a header-normalized rows array.
   *
   * @param {string} text — raw CSV text (may include UTF-8 BOM).
   * @param {{ delimiter?: string, trimValues?: boolean }=} opts
   * @returns {{
   *   headers: string[],         // trimmed, lowercased for lookup
   *   headersRaw: string[],      // original header text preserved
   *   rows: Array<Object>,       // one object per row, keyed by lowercase header
   *   rowCount: number,
   *   duplicateHeaders: string[],
   *   blankHeaderCount: number,
   * }}
   * @throws {Error} on malformed CSV; the caller wraps this into a
   *   ValidationError so the UI can present a friendly parse failure.
   */
  function parse(text, opts) {
    opts = opts || {};
    const delimiter = opts.delimiter || ',';
    const trimValues = opts.trimValues !== false;

    if (text == null) throw new Error('CSV text is required.');
    const cleaned = _stripBom(String(text));

    if (!cleaned || !cleaned.trim()) {
      return {
        headers: [],
        headersRaw: [],
        rows: [],
        rowCount: 0,
        duplicateHeaders: [],
        blankHeaderCount: 0,
      };
    }

    // Utilities.parseCsv is the safest primitive — it handles quoted
    // cells with embedded newlines/quotes/commas correctly. Any
    // exception here means the file itself is malformed; let it bubble.
    const matrix = Utilities.parseCsv(cleaned, delimiter);
    if (!matrix || !matrix.length) {
      return {
        headers: [],
        headersRaw: [],
        rows: [],
        rowCount: 0,
        duplicateHeaders: [],
        blankHeaderCount: 0,
      };
    }

    const headersRaw = matrix[0].map(function (h) { return String(h == null ? '' : h); });
    const headers = headersRaw.map(function (h) { return _normalizeHeader(h); });

    const seen = Object.create(null);
    const duplicateHeaders = [];
    let blankHeaderCount = 0;
    headers.forEach(function (h) {
      if (!h) { blankHeaderCount++; return; }
      if (seen[h]) duplicateHeaders.push(h);
      seen[h] = true;
    });

    const rows = [];
    for (let i = 1; i < matrix.length; i++) {
      const raw = matrix[i];
      if (!raw || !raw.length) continue;
      if (_isBlankRow(raw)) continue;
      const obj = { __rowNumber: i + 1 };
      for (let j = 0; j < headers.length; j++) {
        const key = headers[j];
        if (!key) continue;
        let val = raw[j];
        if (val === undefined || val === null) val = '';
        if (typeof val === 'string' && trimValues) val = val.trim();
        obj[key] = val;
      }
      rows.push(obj);
    }

    return {
      headers: headers,
      headersRaw: headersRaw,
      rows: rows,
      rowCount: rows.length,
      duplicateHeaders: duplicateHeaders,
      blankHeaderCount: blankHeaderCount,
    };
  }

  /**
   * Serialize a headers array + rows array back into a CSV string.
   * Used by ImportService for template downloads and per-job error
   * report generation. Cells that contain the delimiter, a quote, or
   * a newline are wrapped in quotes with embedded quotes doubled per
   * RFC 4180.
   *
   * @param {string[]} headers
   * @param {Array<Object|Array>} rows — either row objects (keyed by
   *   header) or arrays of cell values in header order.
   * @param {{ delimiter?: string, lineEnding?: string }=} opts
   * @returns {string}
   */
  function stringify(headers, rows, opts) {
    opts = opts || {};
    const delimiter = opts.delimiter || ',';
    const lineEnding = opts.lineEnding || '\r\n';

    const safeHeaders = (headers || []).map(function (h) { return _escapeCell(h, delimiter); });
    const out = [safeHeaders.join(delimiter)];

    (rows || []).forEach(function (row) {
      const cells = (headers || []).map(function (h) {
        let v;
        if (Array.isArray(row)) {
          const idx = (headers || []).indexOf(h);
          v = idx === -1 ? '' : row[idx];
        } else {
          v = row == null ? '' : row[h];
        }
        return _escapeCell(v, delimiter);
      });
      out.push(cells.join(delimiter));
    });

    return out.join(lineEnding);
  }

  function _stripBom(s) {
    if (s && s.charCodeAt(0) === 0xFEFF) return s.slice(1);
    return s;
  }

  function _normalizeHeader(h) {
    return String(h == null ? '' : h).replace(/^\uFEFF/, '').trim().toLowerCase();
  }

  function _isBlankRow(row) {
    for (let i = 0; i < row.length; i++) {
      const v = row[i];
      if (v !== undefined && v !== null && String(v).trim() !== '') return false;
    }
    return true;
  }

  function _escapeCell(v, delimiter) {
    if (v === undefined || v === null) return '';
    const s = String(v);
    if (s.indexOf(delimiter) === -1 && s.indexOf('"') === -1 && s.indexOf('\n') === -1 && s.indexOf('\r') === -1) {
      return s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  return {
    parse: parse,
    stringify: stringify,
  };
})();
