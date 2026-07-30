/**
 * FilterEngine — pure, side-effect-free evaluator for the Advanced
 * Filter builder (Phase 2g).
 *
 * `FilterEngine.apply(rows, filter, resource)` walks each row against
 * the compiled filter DSL and returns the subset that matches. It never
 * opens a spreadsheet, never issues an RPC, and never reads the caller's
 * context — the calling service is responsible for enforcing row-level
 * ACLs *before* handing rows to the engine.
 *
 * Filter shape (validated by SavedFilterValidator):
 *   {
 *     combinator: 'AND' | 'OR',
 *     conditions: [
 *       { field, operator, value }
 *     ]
 *   }
 *
 * Empty / missing filters are a no-op: the input rows array is returned
 * unchanged (referentially equal).
 *
 * Unknown fields — fields not registered in FilterFieldRegistry for the
 * given resource — cause the engine to treat that condition as `false`
 * for every row (never `true`). This is a defensive default: a stale
 * saved filter referencing a since-removed column can only under-match,
 * never leak rows.
 *
 * Operator semantics:
 *   eq / neq              strict equality (after common coercion below).
 *   in / notIn            value is an array; row value tested for membership.
 *   contains / notContains / startsWith / endsWith
 *                         case-insensitive substring on stringified row val.
 *   gt / gte / lt / lte   numeric or lexicographic compare depending on type.
 *   between               value is [min, max]; inclusive on both ends.
 *   isEmpty / isNotEmpty  '' / null / undefined treated as empty.
 *   dateWithin            value is a FILTER_DATE_WINDOW token resolved
 *                         server-side against the ERP timezone.
 *
 * Coercion:
 *   - number/currency compares coerce both sides via Number().
 *   - date compares parse both sides via Date.parse(); NaN → no match.
 *   - enum/ref compares are string-strict.
 *   - boolean compares treat 'true'/'false' strings and true/false alike.
 */

const FilterEngine = (function () {

  /**
   * Public entry point. Returns the rows array unchanged if the filter
   * is null / has no conditions.
   *
   * @param {Object[]} rows  Already ACL-scoped rows (order preserved).
   * @param {Object}   filter { combinator, conditions }.
   * @param {string}   resource  Key into FilterFieldRegistry.RESOURCES.
   * @returns {Object[]}
   */
  function apply(rows, filter, resource) {
    if (!Array.isArray(rows)) return [];
    if (!filter || !filter.conditions || !filter.conditions.length) return rows;

    const fields = FilterFieldRegistry.fieldMap(resource);
    if (!fields || Object.keys(fields).length === 0) {
      // Unknown resource. Fail closed — no rows visible.
      return [];
    }

    const combinator = filter.combinator === 'OR' ? 'OR' : 'AND';
    const conditions = filter.conditions;
    const nowMs = Date.now();

    return rows.filter(function (row) {
      if (combinator === 'OR') {
        for (let i = 0; i < conditions.length; i++) {
          if (_test(row, conditions[i], fields, nowMs)) return true;
        }
        return false;
      }
      for (let i = 0; i < conditions.length; i++) {
        if (!_test(row, conditions[i], fields, nowMs)) return false;
      }
      return true;
    });
  }

  function _test(row, cond, fields, nowMs) {
    const meta = fields[cond.field];
    if (!meta) return false; // fail closed on unknown field

    const rowVal = row[cond.field];
    const op = cond.operator;
    const val = cond.value;

    if (op === 'isEmpty') return _isEmpty(rowVal);
    if (op === 'isNotEmpty') return !_isEmpty(rowVal);

    if (op === 'dateWithin') {
      const range = _resolveDateWindow(val, nowMs);
      if (!range) return false;
      const t = _parseDate(rowVal);
      if (t == null) return false;
      return t >= range.fromMs && t <= range.toMs;
    }

    if (op === 'between') {
      if (!Array.isArray(val) || val.length !== 2) return false;
      return _cmp(rowVal, val[0], meta.type) >= 0
        && _cmp(rowVal, val[1], meta.type) <= 0;
    }

    if (op === 'in' || op === 'notIn') {
      if (!Array.isArray(val)) return false;
      const wanted = val.map(function (v) { return String(v == null ? '' : v); });
      const actual = String(rowVal == null ? '' : rowVal);
      const hit = wanted.indexOf(actual) !== -1;
      return op === 'in' ? hit : !hit;
    }

    if (op === 'contains' || op === 'notContains' || op === 'startsWith' || op === 'endsWith') {
      const needle = String(val == null ? '' : val).toLowerCase();
      const haystack = String(rowVal == null ? '' : rowVal).toLowerCase();
      if (op === 'contains') return haystack.indexOf(needle) !== -1;
      if (op === 'notContains') return haystack.indexOf(needle) === -1;
      if (op === 'startsWith') return haystack.indexOf(needle) === 0;
      // endsWith
      return needle.length === 0 || haystack.lastIndexOf(needle) === haystack.length - needle.length;
    }

    if (op === 'eq' || op === 'neq') {
      const c = _cmp(rowVal, val, meta.type);
      if (c == null) return op === 'neq'; // fail-open only for the "not equal" side of a NaN compare
      return op === 'eq' ? c === 0 : c !== 0;
    }

    if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
      const c = _cmp(rowVal, val, meta.type);
      if (c == null) return false;
      if (op === 'gt') return c > 0;
      if (op === 'gte') return c >= 0;
      if (op === 'lt') return c < 0;
      return c <= 0; // lte
    }

    return false;
  }

  function _isEmpty(v) {
    return v == null || v === '' || (Array.isArray(v) && v.length === 0);
  }

  /**
   * Three-way compare that honours the declared field type.
   * Returns -1, 0, 1, or null when either side is uncomparable.
   */
  function _cmp(a, b, type) {
    if (type === 'number' || type === 'currency') {
      const na = Number(a);
      const nb = Number(b);
      if (isNaN(na) || isNaN(nb)) return null;
      return na === nb ? 0 : (na < nb ? -1 : 1);
    }
    if (type === 'date') {
      const ta = _parseDate(a);
      const tb = _parseDate(b);
      if (ta == null || tb == null) return null;
      return ta === tb ? 0 : (ta < tb ? -1 : 1);
    }
    if (type === 'boolean') {
      const ba = _asBool(a);
      const bb = _asBool(b);
      if (ba == null || bb == null) return null;
      return ba === bb ? 0 : (ba ? 1 : -1);
    }
    // string / enum / ref — string-strict
    const sa = String(a == null ? '' : a);
    const sb = String(b == null ? '' : b);
    return sa === sb ? 0 : (sa < sb ? -1 : 1);
  }

  function _asBool(v) {
    if (v === true || v === false) return v;
    if (v === 'true' || v === 'TRUE') return true;
    if (v === 'false' || v === 'FALSE') return false;
    return null;
  }

  function _parseDate(v) {
    if (!v) return null;
    if (v instanceof Date) return v.getTime();
    const t = Date.parse(String(v));
    return isNaN(t) ? null : t;
  }

  /**
   * Resolve a relative date-window token into concrete { fromMs, toMs }.
   * Server side only — the client sends only the token so the range is
   * always computed against the ERP's clock.
   */
  function _resolveDateWindow(token, nowMs) {
    if (!token) return null;
    const now = new Date(nowMs);
    const dayMs = 24 * 60 * 60 * 1000;

    function startOfDay(d) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }
    function endOfDay(d) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
    }

    switch (String(token)) {
      case 'TODAY': {
        return { fromMs: startOfDay(now), toMs: endOfDay(now) };
      }
      case 'YESTERDAY': {
        const y = new Date(nowMs - dayMs);
        return { fromMs: startOfDay(y), toMs: endOfDay(y) };
      }
      case 'LAST_7D':  return { fromMs: startOfDay(new Date(nowMs - 7 * dayMs)),  toMs: endOfDay(now) };
      case 'LAST_30D': return { fromMs: startOfDay(new Date(nowMs - 30 * dayMs)), toMs: endOfDay(now) };
      case 'LAST_90D': return { fromMs: startOfDay(new Date(nowMs - 90 * dayMs)), toMs: endOfDay(now) };
      case 'THIS_MONTH': {
        const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
        return { fromMs: start, toMs: end };
      }
      case 'LAST_MONTH': {
        const start = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
        const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime();
        return { fromMs: start, toMs: end };
      }
      case 'THIS_QUARTER': {
        const q = Math.floor(now.getMonth() / 3);
        const start = new Date(now.getFullYear(), q * 3, 1).getTime();
        const end = new Date(now.getFullYear(), q * 3 + 3, 0, 23, 59, 59, 999).getTime();
        return { fromMs: start, toMs: end };
      }
      case 'THIS_YEAR': {
        return {
          fromMs: new Date(now.getFullYear(), 0, 1).getTime(),
          toMs: new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999).getTime(),
        };
      }
      case 'LAST_YEAR': {
        return {
          fromMs: new Date(now.getFullYear() - 1, 0, 1).getTime(),
          toMs: new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999).getTime(),
        };
      }
      default:
        return null;
    }
  }

  return {
    apply: apply,
    // Exposed for unit tests / diagnostics only.
    _test: _test,
    _cmp: _cmp,
    _resolveDateWindow: _resolveDateWindow,
  };
})();
