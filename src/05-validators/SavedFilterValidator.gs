/**
 * SavedFilterValidator — structural and semantic checks for a saved
 * filter row *and* its embedded filter DSL (Phase 2g).
 *
 * Two entry points:
 *
 *   validateHeader(payload)  — checks the row-level fields (name,
 *                              description, resource, sortOrder,
 *                              shareScope). Called on create/update.
 *
 *   validateFilter(filter, resource)
 *                            — walks the { combinator, conditions }
 *                              DSL, enforces Config.FILTERS.
 *                              MAX_CONDITIONS_PER_FILTER, cross-checks
 *                              each condition's field against
 *                              FilterFieldRegistry, and refuses illegal
 *                              operator/type combos or malformed values.
 *
 * `validate(payload)` runs both in the natural order. Throws
 * `ValidationError` on the first failure so the client gets a single
 * actionable message.
 */

const SavedFilterValidator = (function () {

  const NAME_MAX = Config.FILTERS.NAME_MAX_LENGTH;
  const DESC_MAX = Config.FILTERS.DESCRIPTION_MAX_LENGTH;
  const MAX_CONDITIONS = Config.FILTERS.MAX_CONDITIONS_PER_FILTER;
  const MAX_ARR_LEN = Config.FILTERS.MAX_VALUE_ARRAY_LENGTH;

  const RESOURCE_KEYS = FilterFieldRegistry.resourceKeys();
  const COMBINATORS = ['AND', 'OR'];
  const SHARE_SCOPES = ['private', 'org'];
  const DATE_WINDOWS = Object.keys(FILTER_DATE_WINDOW).map(function (k) {
    return FILTER_DATE_WINDOW[k];
  });

  /**
   * Validate an entire upsert payload: `{ resource, name, description,
   * filter, shareScope, isDefault, sortOrder }`.
   */
  function validate(payload) {
    if (!payload) throw ValidationError('payload is required.');
    validateHeader(payload);
    validateFilter(payload.filter, payload.resource);
  }

  function validateHeader(payload) {
    if (!payload.resource) throw ValidationError('resource is required.');
    if (RESOURCE_KEYS.indexOf(payload.resource) === -1) {
      throw ValidationError('Unknown resource: ' + payload.resource + '.');
    }

    if (StringUtil.isBlank(payload.name)) {
      throw ValidationError('name is required.');
    }
    if (String(payload.name).length > NAME_MAX) {
      throw ValidationError('name must be at most ' + NAME_MAX + ' characters.');
    }

    if (payload.description && String(payload.description).length > DESC_MAX) {
      throw ValidationError('description must be at most ' + DESC_MAX + ' characters.');
    }

    if (payload.shareScope !== undefined
      && payload.shareScope !== null
      && payload.shareScope !== ''
      && SHARE_SCOPES.indexOf(payload.shareScope) === -1) {
      throw ValidationError('shareScope must be one of: ' + SHARE_SCOPES.join(', ') + '.');
    }

    if (payload.sortOrder !== undefined && payload.sortOrder !== null && payload.sortOrder !== '') {
      const n = Number(payload.sortOrder);
      if (isNaN(n)) throw ValidationError('sortOrder must be a number.');
    }
  }

  function validateFilter(filter, resource) {
    if (!filter) throw ValidationError('filter body is required.');
    if (typeof filter !== 'object') throw ValidationError('filter must be an object.');

    const combinator = filter.combinator || 'AND';
    if (COMBINATORS.indexOf(combinator) === -1) {
      throw ValidationError('combinator must be AND or OR.');
    }

    const conds = filter.conditions;
    if (!Array.isArray(conds)) {
      throw ValidationError('conditions must be an array.');
    }
    if (conds.length === 0) {
      throw ValidationError('Add at least one condition to the filter.');
    }
    if (conds.length > MAX_CONDITIONS) {
      throw ValidationError('Too many conditions (' + conds.length
        + '). Limit is ' + MAX_CONDITIONS + '.');
    }

    const fields = FilterFieldRegistry.fieldMap(resource);
    for (let i = 0; i < conds.length; i++) {
      _validateCondition(conds[i], i, fields);
    }
  }

  function _validateCondition(cond, idx, fields) {
    const path = 'condition[' + idx + ']';
    if (!cond || typeof cond !== 'object') {
      throw ValidationError(path + ' must be an object.');
    }
    if (!cond.field) throw ValidationError(path + '.field is required.');
    if (!cond.operator) throw ValidationError(path + '.operator is required.');

    const meta = fields[cond.field];
    if (!meta) {
      throw ValidationError(path + '.field "' + cond.field + '" is not filterable on this resource.');
    }

    if (!FilterFieldRegistry.isOperatorAllowed(meta.type, cond.operator)) {
      throw ValidationError(path + '.operator "' + cond.operator
        + '" is not allowed for a ' + meta.type + ' field.');
    }

    _validateValueForOperator(cond, meta, path);
  }

  function _validateValueForOperator(cond, meta, path) {
    const op = cond.operator;
    const value = cond.value;

    if (op === 'isEmpty' || op === 'isNotEmpty') {
      // Value is ignored for presence operators — allow anything.
      return;
    }

    if (op === 'in' || op === 'notIn') {
      if (!Array.isArray(value)) {
        throw ValidationError(path + '.value must be an array for "' + op + '".');
      }
      if (value.length === 0) {
        throw ValidationError(path + '.value cannot be an empty array.');
      }
      if (value.length > MAX_ARR_LEN) {
        throw ValidationError(path + '.value has too many entries (max ' + MAX_ARR_LEN + ').');
      }
      return;
    }

    if (op === 'between') {
      if (!Array.isArray(value) || value.length !== 2) {
        throw ValidationError(path + '.value must be a two-element array for "between".');
      }
      return;
    }

    if (op === 'dateWithin') {
      if (DATE_WINDOWS.indexOf(value) === -1) {
        throw ValidationError(path + '.value must be one of: ' + DATE_WINDOWS.join(', ') + '.');
      }
      return;
    }

    if (value === null || value === undefined || value === '') {
      throw ValidationError(path + '.value is required for "' + op + '".');
    }

    if (meta.type === 'number' || meta.type === 'currency') {
      if (isNaN(Number(value))) {
        throw ValidationError(path + '.value must be numeric.');
      }
    }
  }

  return {
    validate: validate,
    validateHeader: validateHeader,
    validateFilter: validateFilter,
  };
})();
