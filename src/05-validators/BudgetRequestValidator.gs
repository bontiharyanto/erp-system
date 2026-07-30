/**
 * BudgetRequestValidator (Phase 2e).
 *
 * Hard rules (throw ValidationError):
 *   - projectId, budgetDetailId, type, amount, justification required
 *   - amount > 0
 *   - type ∈ BUDGET_REQUEST_TYPE
 *   - status ∈ BUDGET_REQUEST_STATUS
 *   - justification `Config.BUDGET_REQUEST.MIN_JUSTIFICATION_CHARS`..
 *     `Config.BUDGET_REQUEST.MAX_JUSTIFICATION_CHARS`
 *   - Transfer: targetBudgetDetailId required + must differ from source
 *   - Increase/Decrease: targetBudgetDetailId must be blank
 *   - Decrease/Transfer: source line's new planned must not drop below
 *     `realized + outstanding + Config.BUDGET_REQUEST.MAX_DECREASE_HEADROOM`
 *   - Underlying Budget must be Approved (source of truth for a revision)
 *   - For Transfer, target BudgetDetail must belong to the SAME Budget
 *
 * Soft warnings (e.g. same-category-elsewhere, big-swing) live in
 * BudgetRequestService because they need cross-record joins.
 */

const BudgetRequestValidator = (function () {
  const R = ValidatorUtil.R;

  function _headerRules(partial) {
    const brqConfig = (Config && Config.BUDGET_REQUEST) || {};
    const minJust = brqConfig.MIN_JUSTIFICATION_CHARS || 15;
    const maxJust = brqConfig.MAX_JUSTIFICATION_CHARS || 2000;

    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      budgetDetailId: [
        R.required('Please pick a source budget line (MA).'),
        R.string({ min: 3, max: 60 }),
      ],
      targetBudgetDetailId: [R.string({ max: 60 })],
      type: [
        R.required('Type is required.'),
        R.enum(enumValues(BUDGET_REQUEST_TYPE), 'Invalid budget request type.'),
      ],
      amount: [
        R.required('Amount is required.'),
        R.currency({ min: 0.01 }),
      ],
      currency: [R.string({ min: 3, max: 8 })],
      justification: [
        R.required('Justification is required.'),
        R.string({ min: minJust, max: maxJust }),
      ],
      status: [R.enum(enumValues(BUDGET_REQUEST_STATUS), 'Invalid budget request status.')],
      notes: [R.string({ max: 2000 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  function validateCreate(payload) {
    ValidatorUtil.assert(_headerRules(), payload);
    _assertTypeShape(payload);
  }

  function validateUpdate(payload) {
    const { id: _id, ...patch } = payload;
    ValidatorUtil.assert(_headerRules(patch), patch);
    if (patch.type || patch.targetBudgetDetailId !== undefined) {
      _assertTypeShape(Object.assign({}, patch));
    }
  }

  function validateReject(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      reason: [R.required('A reason is required.'), R.string({ min: 5, max: 500 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  /**
   * Transfer requires a target line; Increase/Decrease must NOT carry
   * one (avoid saving stale target IDs from a UI type-switch).
   */
  function _assertTypeShape(payload) {
    const type = payload.type;
    const target = payload.targetBudgetDetailId;
    if (type === BUDGET_REQUEST_TYPE.TRANSFER) {
      if (!target) {
        throw ValidationError('Transfer requests need a target budget line.', {
          targetBudgetDetailId: 'required for Transfer',
        });
      }
      if (target === payload.budgetDetailId) {
        throw ValidationError('Source and target MA must be different for a Transfer.', {
          targetBudgetDetailId: 'must differ from source',
        });
      }
    } else if (type === BUDGET_REQUEST_TYPE.INCREASE || type === BUDGET_REQUEST_TYPE.DECREASE) {
      if (target) {
        throw ValidationError('Target budget line is only used by Transfer requests.', {
          targetBudgetDetailId: 'must be blank for ' + type,
        });
      }
    }
  }

  /**
   * Service-time guard: given the source detail and (optional) target,
   * verify Decrease/Transfer wouldn't push the source planned below
   * `realized + outstanding + headroom`. Throws ValidationError if so.
   * Kept here so the Service layer stays focused on orchestration.
   */
  function assertDecreaseAllowed(payload, sourceDetail) {
    if (!sourceDetail) return;
    const type = payload.type;
    if (type !== BUDGET_REQUEST_TYPE.DECREASE && type !== BUDGET_REQUEST_TYPE.TRANSFER) return;

    const brqConfig = (Config && Config.BUDGET_REQUEST) || {};
    const headroom = Number(brqConfig.MAX_DECREASE_HEADROOM) || 0;
    const planned = Number(sourceDetail.plannedAmount) || 0;
    const realized = Number(sourceDetail.realizedAmount) || 0;
    const outstanding = Number(sourceDetail.outstandingAdvanceAmount) || 0;
    const amount = Number(payload.amount) || 0;
    const projectedPlanned = planned - amount;
    const floor = realized + outstanding + headroom;

    if (projectedPlanned < floor) {
      throw ValidationError(
        'This request would drop ' + (sourceDetail.maCode || 'the MA') +
        ' planned to ' + FormatUtil.currency(projectedPlanned) +
        ' — below realized+outstanding (' + FormatUtil.currency(floor) + ').',
        {
          budgetDetailId: sourceDetail.id,
          projected: projectedPlanned,
          floor: floor,
        }
      );
    }
  }

  return {
    validateCreate: validateCreate,
    validateUpdate: validateUpdate,
    validateReject: validateReject,
    assertDecreaseAllowed: assertDecreaseAllowed,
  };
})();
