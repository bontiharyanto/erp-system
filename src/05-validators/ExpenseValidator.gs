/**
 * ExpenseValidator.
 *
 * Hard rules (throw ValidationError):
 *   - projectId + budgetDetailId + amount + expenseDate + description present
 *   - amount > 0, max 2 decimal places
 *   - expenseDate ISO date, not in the far future (>90 days ahead)
 *   - description 1..2000 chars
 *   - vendor optional, max 200 chars
 *   - paymentMethod ∈ PAYMENT_METHOD
 *   - status (on patch) ∈ EXPENSE_STATUS
 *   - attachments[]: each has driveFileId + filename + mimeType + sizeBytes
 *
 * Soft warnings (over MA budget, MA belongs to non-Approved budget, etc.)
 * live in ExpenseService because they need cross-record lookups.
 */

const ExpenseValidator = (function () {
  const R = ValidatorUtil.R;

  function _headerRules(partial) {
    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      budgetDetailId: [R.required('Please pick a budget line (MA).'), R.string({ min: 3, max: 60 })],
      amount: [
        R.required('Amount is required.'),
        R.currency({ min: 0.01 }),
      ],
      currency: [R.string({ min: 3, max: 8 })],
      expenseDate: [R.required('Expense date is required.'), R.string({ min: 8, max: 40 })],
      description: [R.required('Description is required.'), R.string({ min: 1, max: 2000 })],
      vendor: [R.string({ max: 200 })],
      paymentMethod: [R.enum(enumValues(PAYMENT_METHOD), 'Invalid payment method.')],
      status: [R.enum(enumValues(EXPENSE_STATUS), 'Invalid expense status.')],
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
      mimeType: [R.string({ max: 120 })],
      sizeBytes: [R.number({ integer: true, min: 0, max: 50 * 1024 * 1024 })],
    };
  }

  function validateCreate(payload) {
    ValidatorUtil.assert(_headerRules(), payload);
    _assertDateSane(payload.expenseDate);
    if (payload.attachments) _validateAttachments(payload.attachments);
  }

  function validateUpdate(payload) {
    const { id: _id, ...patch } = payload;
    ValidatorUtil.assert(_headerRules(patch), patch);
    if (patch.expenseDate) _assertDateSane(patch.expenseDate);
    if (patch.attachments) _validateAttachments(patch.attachments);
  }

  function _validateAttachments(attachments) {
    if (!Array.isArray(attachments)) {
      throw ValidationError('attachments must be an array.');
    }
    if (attachments.length > 20) {
      throw ValidationError('Too many receipts (max 20 per expense).');
    }
    const rules = _attachmentRules();
    attachments.forEach(function (a, idx) {
      const res = ValidatorUtil.run(rules, a);
      if (!res.ok) {
        throw ValidationError('Invalid receipt at position ' + (idx + 1) + '.', {
          index: idx,
          errors: res.errors,
        });
      }
    });
  }

  function _assertDateSane(iso) {
    const t = Date.parse(iso);
    if (isNaN(t)) throw ValidationError('expenseDate is not a valid date.', { value: iso });
    const now = Date.now();
    const NINETY_DAYS = 90 * 24 * 60 * 60 * 1000;
    if (t - now > NINETY_DAYS) {
      throw ValidationError('expenseDate cannot be more than 90 days in the future.');
    }
  }

  /**
   * Validate the shape of an upload payload before we touch Drive. Called
   * by ExpenseService.attachReceipt so we fail fast without ever creating
   * a Drive file for a bad request.
   */
  function validateUploadPayload(payload) {
    const rules = {
      expenseId: [R.required('expenseId is required.'), R.string({ min: 3, max: 60 })],
      filename: [R.required('filename is required.'), R.string({ min: 1, max: 300 })],
      mimeType: [R.string({ max: 120 })],
      dataBase64: [R.required('File data is required.'), R.string({ min: 4, max: 30 * 1024 * 1024 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  return {
    validateCreate: validateCreate,
    validateUpdate: validateUpdate,
    validateUploadPayload: validateUploadPayload,
  };
})();
