/**
 * Small string helpers.
 */

const StringUtil = (function () {
  function isBlank(v) {
    return v === null || v === undefined || String(v).trim() === '';
  }

  function trim(v) {
    return v === null || v === undefined ? '' : String(v).trim();
  }

  function truncate(v, max) {
    const s = trim(v);
    return s.length > max ? s.slice(0, Math.max(0, max - 1)) + '…' : s;
  }

  /** Escape HTML for safe inline rendering. */
  function escapeHtml(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** Simple {placeholder} substitution for templates. */
  function template(str, params) {
    return String(str).replace(/\{(\w+)\}/g, function (_m, key) {
      return params && params[key] !== undefined ? String(params[key]) : '';
    });
  }

  /**
   * Format a number as IDR currency. Falls back to raw number if invalid.
   * @param {number} amount
   * @param {string=} currency ISO code, default Config.DEFAULT_CURRENCY.
   */
  function formatCurrency(amount, currency) {
    const cur = currency || Config.DEFAULT_CURRENCY;
    if (typeof amount !== 'number' || isNaN(amount)) return String(amount);
    const rounded = Math.round(amount);
    const withGroups = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const sign = rounded < 0 ? '-' : '';
    return cur === 'IDR' ? 'Rp ' + sign + withGroups : sign + withGroups + ' ' + cur;
  }

  return {
    isBlank: isBlank,
    trim: trim,
    truncate: truncate,
    escapeHtml: escapeHtml,
    template: template,
    formatCurrency: formatCurrency,
  };
})();
