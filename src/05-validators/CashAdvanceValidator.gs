/**
 * CashAdvanceValidator (Phase 2b).
 *
 * Hard rules (throw ValidationError):
 *   Header:
 *     - projectId + budgetDetailId + amount + purpose present
 *     - amount > 0, max 2 decimal places
 *     - expectedSettlementDate ISO date, not in the past, not more than
 *       Config.CASH_ADVANCE.MAX_HORIZON_DAYS ahead (default 365d)
 *     - purpose 5..2000 chars (advances need a paper-trail-worthy reason)
 *     - status ∈ CASH_ADVANCE_STATUS
 *   Settlement:
 *     - settlementActualAmount ≥ 0
 *     - attachments[]: same MIME/size rules as expense receipts
 *
 * Soft warnings (over MA budget, employee has other outstanding advances,
 *   etc.) live in CashAdvanceService because they need cross-record joins.
 */

const CashAdvanceValidator = (function () {
  const R = ValidatorUtil.R;

  // Reuse the exact same MIME allow-list as expense receipts — settlement
  // proof is the same shape (image or PDF). Kept as its own copy so tuning
  // one workflow doesn't accidentally widen the other.
  const ALLOWED_MIME_EXACT = ['application/pdf'];
  const ALLOWED_MIME_PREFIX = ['image/'];

  function _isMimeAllowed(mime) {
    if (!mime) return false;
    const m = String(mime).toLowerCase().trim();
    if (ALLOWED_MIME_EXACT.indexOf(m) !== -1) return true;
    for (let i = 0; i < ALLOWED_MIME_PREFIX.length; i++) {
      if (m.indexOf(ALLOWED_MIME_PREFIX[i]) === 0) return true;
    }
    return false;
  }

  function _mimeRule() {
    return function (v) {
      if (v === null || v === undefined || v === '') {
        return { ok: false, message: 'mimeType is required.' };
      }
      if (!_isMimeAllowed(v)) {
        return {
          ok: false,
          message:
            'Attachment type not allowed. Only PDF and image files are accepted (application/pdf, image/*).',
        };
      }
      return { ok: true };
    };
  }

  function _headerRules(partial) {
    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      budgetDetailId: [R.required('Please pick a budget line (MA).'), R.string({ min: 3, max: 60 })],
      amount: [
        R.required('Amount is required.'),
        R.currency({ min: 0.01 }),
      ],
      currency: [R.string({ min: 3, max: 8 })],
      purpose: [R.required('Purpose is required.'), R.string({ min: 5, max: 2000 })],
      expectedSettlementDate: [
        R.required('Expected settlement date is required.'),
        R.string({ min: 8, max: 40 }),
      ],
      status: [R.enum(enumValues(CASH_ADVANCE_STATUS), 'Invalid cash advance status.')],
      notes: [R.string({ max: 2000 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  function _attachmentRules() {
    return {
      driveFileId: [R.required('driveFileId is required.'), R.string({ min: 5, max: 200 })],
      filename: [R.required('filename is required.'), R.string({ min: 1, max: 300 })],
      mimeType: [R.string({ max: 120 }), _mimeRule()],
      sizeBytes: [
        R.number({ integer: true, min: 0, max: Config.EXPENSE.MAX_ATTACHMENT_BYTES }),
      ],
    };
  }

  function validateCreate(payload) {
    ValidatorUtil.assert(_headerRules(), payload);
    _assertHorizonSane(payload.expectedSettlementDate);
  }

  function validateUpdate(payload) {
    const { id: _id, ...patch } = payload;
    ValidatorUtil.assert(_headerRules(patch), patch);
    if (patch.expectedSettlementDate) _assertHorizonSane(patch.expectedSettlementDate);
  }

  /**
   * Settlement submit shape:
   *   { cashAdvanceId, actualAmount, notes? }
   *
   * Attachments are validated separately (server already has driveFileIds
   * from earlier upload calls).
   */
  function validateSettlementSubmit(payload) {
    const rules = {
      cashAdvanceId: [R.required('cashAdvanceId is required.'), R.string({ min: 3, max: 60 })],
      actualAmount: [
        R.required('Actual amount spent is required.'),
        R.number({ min: 0 }),
      ],
      notes: [R.string({ max: 2000 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  /**
   * Attachment-payload validation for the same base64 upload path used by
   * ExpenseService — Reused here so `cashAdvance.attachReceipt` fails fast
   * before ever touching Drive.
   */
  function validateUploadPayload(payload) {
    const rules = {
      cashAdvanceId: [R.required('cashAdvanceId is required.'), R.string({ min: 3, max: 60 })],
      filename: [R.required('filename is required.'), R.string({ min: 1, max: 300 })],
      mimeType: [R.string({ max: 120 }), _mimeRule()],
      dataBase64: [
        R.required('File data is required.'),
        R.string({ min: 4, max: Config.EXPENSE.MAX_UPLOAD_PAYLOAD_BYTES }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  /**
   * Disburse-payload shape:
   *   { cashAdvanceId, paymentMethod, paymentReference?, disbursedAt? }
   */
  function validateDisburse(payload) {
    const rules = {
      cashAdvanceId: [R.required('cashAdvanceId is required.'), R.string({ min: 3, max: 60 })],
      paymentMethod: [
        R.required('Payment method is required.'),
        R.enum(enumValues(PAYMENT_METHOD), 'Invalid payment method.'),
      ],
      paymentReference: [R.string({ max: 200 })],
      notes: [R.string({ max: 2000 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  /**
   * expectedSettlementDate sanity — must be a real date, not in the past
   * more than 1 day (tolerance for clock skew), and not further than 1 year
   * out (advances that never settle are an operational risk).
   */
  function _assertHorizonSane(iso) {
    const t = Date.parse(iso);
    if (isNaN(t)) throw ValidationError('expectedSettlementDate is not a valid date.', { value: iso });
    const now = Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;
    if (now - t > ONE_DAY) {
      throw ValidationError('expectedSettlementDate cannot be in the past.');
    }
    const ONE_YEAR = 365 * ONE_DAY;
    if (t - now > ONE_YEAR) {
      throw ValidationError('expectedSettlementDate cannot be more than 1 year in the future.');
    }
  }

  return {
    validateCreate: validateCreate,
    validateUpdate: validateUpdate,
    validateSettlementSubmit: validateSettlementSubmit,
    validateUploadPayload: validateUploadPayload,
    validateDisburse: validateDisburse,
  };
})();
