/**
 * PettyCashValidator (Phase 2d).
 *
 * Hard rules (throw ValidationError):
 *   Fund:
 *     - name required, 3..120 chars
 *     - custodianUserId required
 *     - openingBalance ≥ 0 and ≤ 500,000,000 IDR (sane float ceiling)
 *     - replenishThreshold ≥ 0 and ≤ openingBalance
 *   Entry:
 *     - fundId + type + amount + entryDate required
 *     - type ∈ PETTY_CASH_ENTRY_TYPE
 *     - Spend amount ≤ Config.PETTY_CASH.MAX_SPEND_AMOUNT
 *     - Adjustment: amountSigned required (positive OR negative)
 *     - description 3..500 chars
 *     - budget triad (budgetId/budgetDetailId/maCode) must be all-set or all-empty
 *   Reconciliation:
 *     - fundId + periodStart + periodEnd + physicalBalance required
 *     - periodEnd ≥ periodStart
 *     - varianceReason required when |variance| > Config.PETTY_CASH.VARIANCE_TOLERANCE
 *   Attachments:
 *     - MIME allow-list (application/pdf + image/*) + size ≤
 *       Config.PETTY_CASH.MAX_ATTACHMENT_BYTES
 *
 * Cross-record checks (fund status, custodian match, low-balance guards
 * on Post) live in PettyCashService because they need to hit the repo.
 */

const PettyCashValidator = (function () {
  const R = ValidatorUtil.R;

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
            'Attachment type not allowed. Only PDF and image files are accepted.',
        };
      }
      return { ok: true };
    };
  }

  // ─── Fund ────────────────────────────────────────────────────────────────

  function _fundRules(partial) {
    const r = {
      name: [R.required('Fund name is required.'), R.string({ min: 3, max: 120 })],
      custodianUserId: [
        R.required('Please pick a custodian.'),
        R.string({ min: 3, max: 60 }),
      ],
      departmentId: [R.string({ max: 60 })],
      projectId: [R.string({ max: 60 })],
      openingBalance: [R.required('Opening balance is required.'), R.number({ min: 0, max: 500000000 })],
      replenishThreshold: [R.number({ min: 0, max: 500000000 })],
      notes: [R.string({ max: 2000 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  function validateFundCreate(payload) {
    ValidatorUtil.assert(_fundRules(), payload);
    const opening = Number(payload.openingBalance) || 0;
    const threshold = Number(payload.replenishThreshold) || 0;
    if (threshold > opening) {
      throw ValidationError(
        'replenishThreshold cannot exceed openingBalance.',
        { openingBalance: opening, replenishThreshold: threshold }
      );
    }
  }

  function validateFundUpdate(payload) {
    const patch = Object.assign({}, payload);
    delete patch.id;
    ValidatorUtil.assert(_fundRules(patch), patch);
  }

  function validateFundClose(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      closeReason: [
        R.required('Close reason is required.'),
        R.string({ min: 5, max: 500 }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function validateFundSuspend(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      suspendReason: [
        R.required('Suspend reason is required.'),
        R.string({ min: 5, max: 500 }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  // ─── Entry ───────────────────────────────────────────────────────────────

  function _entryRules(partial, forCreate) {
    const r = {
      fundId: [R.required('fundId is required.'), R.string({ min: 3, max: 60 })],
      type: [
        R.required('Entry type is required.'),
        R.enum(enumValues(PETTY_CASH_ENTRY_TYPE), 'Invalid entry type.'),
      ],
      amount: [R.required('Amount is required.'), R.number({ min: 0, max: 500000000 })],
      entryDate: [R.required('Entry date is required.'), R.string({ max: 40 })],
      description: [
        R.required('Description is required.'),
        R.string({ min: 3, max: 500 }),
      ],
      categoryId: [R.string({ max: 60 })],
      projectId: [R.string({ max: 60 })],
      budgetId: [R.string({ max: 60 })],
      budgetDetailId: [R.string({ max: 60 })],
      maCode: [R.string({ max: 30 })],
      vendor: [R.string({ max: 200 })],
      notes: [R.string({ max: 2000 })],
    };
    if (!forCreate) {
      delete r.fundId; // fundId immutable after insert
    }
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  function _assertBudgetTriad(payload) {
    const anySet = payload.budgetId || payload.budgetDetailId || payload.maCode;
    const allSet = payload.budgetId && payload.budgetDetailId && payload.maCode;
    if (anySet && !allSet) {
      throw ValidationError(
        'budgetId, budgetDetailId, and maCode must all be provided together (or all blank).',
        { budgetId: payload.budgetId, budgetDetailId: payload.budgetDetailId, maCode: payload.maCode }
      );
    }
  }

  function _assertSpendCap(payload) {
    if (payload.type !== PETTY_CASH_ENTRY_TYPE.SPEND) return;
    const amt = Number(payload.amount) || 0;
    const cap = Number(Config.PETTY_CASH.MAX_SPEND_AMOUNT) || 0;
    if (cap > 0 && amt > cap) {
      throw ValidationError(
        'Spend amount exceeds the petty-cash ceiling (' + cap +
          '). File this as an Expense instead.',
        { amount: amt, cap: cap }
      );
    }
  }

  function _assertAdjustmentSign(payload) {
    if (payload.type !== PETTY_CASH_ENTRY_TYPE.ADJUSTMENT) return;
    if (payload.amountSigned === undefined || payload.amountSigned === null || payload.amountSigned === '') {
      throw ValidationError(
        'Adjustment entries require amountSigned (positive to credit the fund, negative to debit).',
        {}
      );
    }
  }

  function validateEntryCreate(payload) {
    ValidatorUtil.assert(_entryRules(null, true), payload);
    if (payload.entryDate) _assertDateSane(payload.entryDate, 'entryDate');
    _assertBudgetTriad(payload);
    _assertSpendCap(payload);
    _assertAdjustmentSign(payload);
  }

  function validateEntryUpdate(payload) {
    const patch = Object.assign({}, payload);
    delete patch.id;
    ValidatorUtil.assert(_entryRules(patch, false), patch);
    if (patch.entryDate) _assertDateSane(patch.entryDate, 'entryDate');
    _assertBudgetTriad(patch);
    _assertSpendCap(patch);
  }

  function validateEntryReject(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      rejectReason: [
        R.required('Rejection reason is required.'),
        R.string({ min: 3, max: 500 }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  // ─── Reconciliation ──────────────────────────────────────────────────────

  function validateReconciliationCreate(payload) {
    const rules = {
      fundId: [R.required('fundId is required.'), R.string({ min: 3, max: 60 })],
      periodStart: [R.required('periodStart is required.'), R.string({ max: 40 })],
      periodEnd: [R.required('periodEnd is required.'), R.string({ max: 40 })],
      physicalBalance: [
        R.required('Physical balance is required.'),
        R.number({ min: 0, max: 500000000 }),
      ],
      varianceReason: [R.string({ max: 2000 })],
      notes: [R.string({ max: 2000 })],
    };
    ValidatorUtil.assert(rules, payload);
    _assertDateSane(payload.periodStart, 'periodStart');
    _assertDateSane(payload.periodEnd, 'periodEnd');
    if (Date.parse(payload.periodEnd) < Date.parse(payload.periodStart)) {
      throw ValidationError('periodEnd cannot precede periodStart.', {
        periodStart: payload.periodStart,
        periodEnd: payload.periodEnd,
      });
    }
  }

  /**
   * Enforced at submit time: if the delta between physical and ledger is
   * larger than VARIANCE_TOLERANCE, the custodian must justify it.
   */
  function assertVarianceExplained(recon) {
    const tolerance = Number(Config.PETTY_CASH.VARIANCE_TOLERANCE) || 0;
    const v = Math.abs(Number(recon.variance) || 0);
    if (v > tolerance) {
      const reason = String(recon.varianceReason || '').trim();
      if (reason.length < 5) {
        throw ValidationError(
          'Variance ' + recon.variance + ' exceeds tolerance ' + tolerance +
            '; please explain in `varianceReason` (min 5 chars).',
          { variance: recon.variance, tolerance: tolerance }
        );
      }
    }
  }

  // ─── Attachments ─────────────────────────────────────────────────────────

  function validateUploadPayload(payload) {
    const rules = {
      entryId: [R.required('entryId is required.'), R.string({ min: 3, max: 60 })],
      filename: [R.required('filename is required.'), R.string({ min: 1, max: 300 })],
      mimeType: [R.string({ max: 120 }), _mimeRule()],
      dataBase64: [
        R.required('File data is required.'),
        R.string({ min: 4, max: Config.PETTY_CASH.MAX_UPLOAD_PAYLOAD_BYTES }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function _assertDateSane(iso, fieldName) {
    const t = Date.parse(iso);
    if (isNaN(t)) {
      throw ValidationError(fieldName + ' is not a valid date.', { value: iso });
    }
  }

  return {
    validateFundCreate: validateFundCreate,
    validateFundUpdate: validateFundUpdate,
    validateFundClose: validateFundClose,
    validateFundSuspend: validateFundSuspend,
    validateEntryCreate: validateEntryCreate,
    validateEntryUpdate: validateEntryUpdate,
    validateEntryReject: validateEntryReject,
    validateReconciliationCreate: validateReconciliationCreate,
    assertVarianceExplained: assertVarianceExplained,
    validateUploadPayload: validateUploadPayload,
  };
})();
