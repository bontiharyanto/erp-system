/**
 * FormatUtil — server-side display formatting helpers.
 *
 * Kept small on purpose: display strings should generally live on the client,
 * but we do need a currency formatter for user-facing warning/error messages
 * generated in services (e.g. "Total planned exceeds threshold X").
 */

const FormatUtil = (function () {
  /**
   * Format a number as currency using the configured CURRENCY code.
   * Falls back to plain grouped digits when Intl is unavailable at runtime.
   *
   * @param {number} amount
   * @param {string=} currency ISO 4217 (default: Config.CURRENCY)
   * @returns {string}
   */
  function currency(amount, currency) {
    const code = currency || Config.DEFAULT_CURRENCY || 'IDR';
    const value = Number(amount) || 0;
    try {
      return new Intl.NumberFormat(_localeFor(code), {
        style: 'currency',
        currency: code,
        maximumFractionDigits: 2,
      }).format(value);
    } catch (_e) {
      // GAS V8 supports Intl, but be defensive for older/edge runtimes.
      return code + ' ' + groupedInt(value);
    }
  }

  /** Plain integer with thousands separator, e.g. 1234567 → "1,234,567". */
  function groupedInt(n) {
    const rounded = Math.round(Number(n) || 0);
    return String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function _localeFor(code) {
    switch (code) {
      case 'IDR': return 'id-ID';
      case 'USD': return 'en-US';
      case 'EUR': return 'de-DE';
      case 'GBP': return 'en-GB';
      case 'SGD': return 'en-SG';
      case 'MYR': return 'ms-MY';
      case 'JPY': return 'ja-JP';
      default:    return 'en-US';
    }
  }

  return {
    currency: currency,
    groupedInt: groupedInt,
  };
})();
