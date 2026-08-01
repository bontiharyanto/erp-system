/**
 * ReportValidator (Phase 2f) — per-report parameter validation.
 *
 * ReportService calls `ReportValidator.validate(type, params)` before it
 * touches any repository. Rules are tight because reports read a lot of
 * data; a stray "" projectId means "everything", so we reject empties
 * early and let the service assume its inputs are well-formed.
 */

const ReportValidator = (function () {
  const R = ValidatorUtil.R;

  /**
   * Throws `ValidationError` if `params` fails the rules for `type`.
   * @param {string} type one of REPORT_TYPE
   * @param {Object} params
   */
  function validate(type, params) {
    const p = params || {};
    switch (type) {
      case REPORT_TYPE.BUDGET_VS_ACTUAL:
        ValidatorUtil.assert({
          projectId: [R.required('Project is required.'), R.string({ min: 3, max: 60 })],
          fiscalYear: [
            R.required('Fiscal year is required.'),
            R.number({ min: 2000, max: 2100, integer: true }),
          ],
        }, p);
        break;
      case REPORT_TYPE.EXPENSE_REGISTER:
      case REPORT_TYPE.CASH_ADVANCE_REGISTER:
      case REPORT_TYPE.BUDGET_REQUEST_REGISTER:
        ValidatorUtil.assert({
          from: [R.required('From date is required.'), R.date()],
          to: [
            R.required('To date is required.'),
            R.date(),
            R.dateAfterOrEqual('from', '"To" must be on or after "From".'),
          ],
        }, p);
        _assertRangeSpan(p.from, p.to);
        _enumIfPresent(p.status, type);
        break;
      case REPORT_TYPE.PETTY_CASH_STATEMENT:
        ValidatorUtil.assert({
          fundId: [R.required('Fund is required.'), R.string({ min: 3, max: 60 })],
          from: [R.required('Period start is required.'), R.date()],
          to: [
            R.required('Period end is required.'),
            R.date(),
            R.dateAfterOrEqual('from', 'Period end must be on or after period start.'),
          ],
        }, p);
        _assertRangeSpan(p.from, p.to);
        break;
      case REPORT_TYPE.PROJECT_PORTFOLIO:
        _enumIfPresent(p.status, type);
        break;
      default:
        throw ValidationError('Unknown report type: ' + type, { type: 'unknown' });
    }
  }

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  function _assertRangeSpan(from, to) {
    if (!from || !to) return;
    const days = DateUtil.diffDays(from, to);
    if (days > 366) {
      throw ValidationError(
        'Date range too wide (' + days + ' days). Keep it under a year to stay within the export cap.',
        { to: 'range_too_wide' }
      );
    }
  }

  function _enumIfPresent(value, type) {
    if (!value) return;
    let allowed = null;
    if (type === REPORT_TYPE.EXPENSE_REGISTER) allowed = enumValues(EXPENSE_STATUS);
    else if (type === REPORT_TYPE.CASH_ADVANCE_REGISTER) allowed = enumValues(CASH_ADVANCE_STATUS);
    else if (type === REPORT_TYPE.BUDGET_REQUEST_REGISTER) allowed = enumValues(BUDGET_REQUEST_STATUS);
    else if (type === REPORT_TYPE.PROJECT_PORTFOLIO) allowed = enumValues(PROJECT_STATUS);
    if (allowed && allowed.indexOf(value) === -1) {
      throw ValidationError('Unknown status filter: ' + value, { status: 'invalid' });
    }
  }

  return {
    validate: validate,
  };
})();
