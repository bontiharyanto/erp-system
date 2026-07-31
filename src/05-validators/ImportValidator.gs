/**
 * ImportValidator — per-row coercion + validation for the bulk-import
 * pipeline (Phase 2h).
 *
 * Runs BEFORE the target service is invoked. Responsibilities:
 *
 *   1. Header check       — every required column must be present in
 *                            the CSV; extra columns are ignored (not an
 *                            error, so users can decorate templates).
 *   2. Per-cell coercion  — strings → numbers/dates/booleans/enums
 *                            (uppercased) with type-aware error messages.
 *   3. FK resolution      — 'ref' / 'refOpt' columns are resolved via
 *                            `ImportRegistry.resolve`; missing rows are
 *                            surfaced as row-level errors.
 *   4. Enum + length      — mirrors the server-side validator's rules so
 *                            the CSV importer catches obvious mistakes
 *                            before hammering the service layer.
 *
 * Output shape per row:
 *
 *   { ok: true,  row: {...coerced fields, __refs: {colKey: record}} }
 *   { ok: false, errors: [{ column, message }] }
 *
 * The service invokes `ImportValidator.validateCsvHeaders(resource, headers)`
 * once to confirm required columns are present, then calls
 * `ImportValidator.validateRow(resource, parsedRow)` per row. Both are
 * pure — they never touch Sheets or Drive.
 */

const ImportValidator = (function () {
  function validateCsvHeaders(resource, headers) {
    const rc = ImportRegistry.get(resource);
    if (!rc) return { ok: false, errors: [{ column: '', message: 'Unknown resource: ' + resource }] };
    const errors = [];
    const set = {};
    (headers || []).forEach(function (h) { set[h] = true; });
    rc.columns.forEach(function (col) {
      if (col.required && !set[col.key]) {
        errors.push({ column: col.key, message: 'Required column "' + col.label + '" (' + col.key + ') is missing.' });
      }
    });
    return { ok: errors.length === 0, errors: errors };
  }

  /**
   * Validate + coerce a single parsed row.
   *
   * @param {string} resource — key registered in ImportRegistry.
   * @param {Object} row — the object returned by CsvParser (lowercased keys).
   * @returns {{ ok: boolean, row?: Object, errors?: Array<{column:string,message:string}> }}
   */
  function validateRow(resource, row) {
    const rc = ImportRegistry.get(resource);
    if (!rc) return { ok: false, errors: [{ column: '', message: 'Unknown resource: ' + resource }] };

    const errors = [];
    const clean = { __rowNumber: row.__rowNumber, __refs: {} };

    rc.columns.forEach(function (col) {
      const raw = row[col.key];
      const isBlank = raw === undefined || raw === null || String(raw).trim() === '';

      if (isBlank) {
        if (col.required) {
          errors.push({ column: col.key, message: 'Required.' });
        }
        clean[col.key] = '';
        if (col.type === 'ref' || col.type === 'refOpt') clean.__refs[col.key] = null;
        return;
      }

      const coerceResult = _coerce(col, raw);
      if (!coerceResult.ok) {
        errors.push({ column: col.key, message: coerceResult.message });
        clean[col.key] = raw;
        if (col.type === 'ref' || col.type === 'refOpt') clean.__refs[col.key] = null;
        return;
      }
      clean[col.key] = coerceResult.value;

      if ((col.type === 'ref' || col.type === 'refOpt') && col.resolve) {
        const rec = ImportRegistry.resolve(col.resolve, coerceResult.value);
        if (!rec) {
          errors.push({ column: col.key, message: 'No matching row for "' + coerceResult.value + '".' });
          clean.__refs[col.key] = null;
        } else {
          clean.__refs[col.key] = rec;
        }
      }
    });

    if (errors.length) return { ok: false, errors: errors, row: clean };
    return { ok: true, row: clean };
  }

  // ---------------------------------------------------------------------------
  // Internal: coerce a single cell to its declared type.
  // Returns { ok:true, value } on success or { ok:false, message } on failure.
  // ---------------------------------------------------------------------------
  function _coerce(col, raw) {
    const trimmed = typeof raw === 'string' ? raw.trim() : raw;
    switch (col.type) {
      case 'string':
        return _coerceString(col, trimmed);
      case 'email':
        if (!REGEX.EMAIL.test(String(trimmed))) return { ok: false, message: 'Invalid email format.' };
        if (col.maxLen && String(trimmed).length > col.maxLen) {
          return { ok: false, message: 'Must be at most ' + col.maxLen + ' characters.' };
        }
        return { ok: true, value: String(trimmed).toLowerCase() };
      case 'phone':
        if (!REGEX.PHONE.test(String(trimmed))) return { ok: false, message: 'Invalid phone format.' };
        if (col.maxLen && String(trimmed).length > col.maxLen) {
          return { ok: false, message: 'Must be at most ' + col.maxLen + ' characters.' };
        }
        return { ok: true, value: String(trimmed) };
      case 'number':
      case 'currency': {
        const n = Number(String(trimmed).replace(/,/g, ''));
        if (isNaN(n)) return { ok: false, message: 'Must be a number.' };
        if (col.type === 'currency' && n < 0 && !col.allowNegative) {
          return { ok: false, message: 'Must be ≥ 0.' };
        }
        return { ok: true, value: n };
      }
      case 'integer': {
        const n = Number(String(trimmed).replace(/,/g, ''));
        if (isNaN(n) || !Number.isInteger(n)) return { ok: false, message: 'Must be an integer.' };
        return { ok: true, value: n };
      }
      case 'date':
        if (!DateUtil.isValidDate(trimmed)) return { ok: false, message: 'Invalid date. Use YYYY-MM-DD.' };
        return { ok: true, value: String(trimmed) };
      case 'boolean': {
        const s = String(trimmed).trim().toLowerCase();
        if (['true', '1', 'yes', 'y'].indexOf(s) !== -1) return { ok: true, value: true };
        if (['false', '0', 'no', 'n'].indexOf(s) !== -1) return { ok: true, value: false };
        return { ok: false, message: 'Must be true/false.' };
      }
      case 'enum': {
        if (!col.enum) return { ok: true, value: String(trimmed) };
        const allowed = ENUMS[col.enum] ? Object.keys(ENUMS[col.enum]).map(function (k) { return ENUMS[col.enum][k]; }) : [];
        // Accept case-insensitive match then coerce to the canonical enum casing.
        const canonical = _matchEnum(String(trimmed), allowed);
        if (!canonical) {
          return { ok: false, message: 'Must be one of: ' + allowed.join(', ') + '.' };
        }
        return { ok: true, value: canonical };
      }
      case 'ref':
      case 'refOpt':
        // The value itself is a human-friendly identifier — no coercion,
        // just pass through as a trimmed string. Resolution happens in
        // validateRow via ImportRegistry.resolve.
        return { ok: true, value: String(trimmed) };
      case 'json':
        try {
          return { ok: true, value: JSON.parse(String(trimmed)) };
        } catch (_) {
          return { ok: false, message: 'Invalid JSON.' };
        }
      default:
        return { ok: true, value: trimmed };
    }
  }

  function _coerceString(col, trimmed) {
    const s = String(trimmed);
    if (col.maxLen && s.length > col.maxLen) {
      return { ok: false, message: 'Must be at most ' + col.maxLen + ' characters.' };
    }
    return { ok: true, value: s };
  }

  function _matchEnum(input, allowed) {
    const upper = String(input).trim().toUpperCase();
    for (let i = 0; i < allowed.length; i++) {
      if (String(allowed[i]).toUpperCase() === upper) return allowed[i];
    }
    return null;
  }

  return {
    validateCsvHeaders: validateCsvHeaders,
    validateRow: validateRow,
  };
})();
