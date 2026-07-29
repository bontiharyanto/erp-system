/**
 * BudgetValidator.
 *
 * Hard rules (throws ValidationError):
 *   - projectId + fiscalYear present + shape-valid
 *   - fiscalYear a plausible 4-digit integer (2000..2100)
 *   - status ∈ BUDGET_STATUS
 *   - details[]: each has categoryId + non-negative plannedAmount (max 2dp)
 *
 * Soft warnings live in BudgetService (over threshold that needs Director
 * approval, single detail > 80% of budget, etc.) because they need
 * cross-record lookups the validator does not own.
 */

const BudgetValidator = (function () {
  const R = ValidatorUtil.R;

  function _headerRules(partial) {
    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      fiscalYear: [
        R.required('Fiscal year is required.'),
        R.number({ integer: true, min: 2000, max: 2100 }),
      ],
      status: [R.enum(enumValues(BUDGET_STATUS), 'Invalid budget status.')],
      notes: [R.string({ max: 1000 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  function _detailRules() {
    return {
      categoryId: [R.required('categoryId is required.'), R.string({ min: 3, max: 60 })],
      plannedAmount: [
        R.required('Planned amount is required.'),
        R.currency({ min: 0 }),
      ],
      notes: [R.string({ max: 500 })],
    };
  }

  function _categoryRules(partial) {
    const r = {
      code: [
        R.required('Code is required.'),
        R.string({ min: 2, max: 40 }),
        R.matches(/^[A-Z0-9_]+$/i, 'Code may contain letters, digits, and underscores.'),
      ],
      name: [R.required('Name is required.'), R.string({ min: 2, max: 120 })],
      description: [R.string({ max: 500 })],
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
    _validateDetails(payload.details);
  }

  function validateUpdate(payload) {
    const { id: _id, projectId: _pid, fiscalYear: _fy, ...patch } = payload;
    ValidatorUtil.assert(_headerRules(patch), patch);
    if (payload.details !== undefined) _validateDetails(payload.details);
  }

  function _validateDetails(details) {
    if (!details) return;
    if (!Array.isArray(details)) {
      throw ValidationError('details must be an array of { categoryId, plannedAmount, notes }.');
    }
    if (details.length === 0) {
      throw ValidationError('At least one budget line item is required.', { details: 'required' });
    }
    const rules = _detailRules();
    const seenCategories = {};
    details.forEach(function (d, idx) {
      const res = ValidatorUtil.run(rules, d);
      if (!res.ok) {
        throw ValidationError('Invalid budget line item at position ' + (idx + 1) + '.', {
          index: idx,
          errors: res.errors,
        });
      }
      if (seenCategories[d.categoryId]) {
        throw ValidationError('Category "' + d.categoryId + '" appears more than once.', {
          index: idx,
          categoryId: d.categoryId,
        });
      }
      seenCategories[d.categoryId] = true;
    });
  }

  function validateCategoryCreate(payload) {
    ValidatorUtil.assert(_categoryRules(), payload);
  }

  function validateCategoryUpdate(payload) {
    const { id: _id, isSystem: _sys, ...patch } = payload;
    ValidatorUtil.assert(_categoryRules(patch), patch);
  }

  return {
    validateCreate: validateCreate,
    validateUpdate: validateUpdate,
    validateCategoryCreate: validateCategoryCreate,
    validateCategoryUpdate: validateCategoryUpdate,
  };
})();
