/**
 * Validators for the two thin master-data tables (Department, Position).
 *
 * These share a similar shape — a code + human name — so we colocate them
 * here rather than spinning up two thin files.
 */

const DepartmentValidator = (function () {
  const R = ValidatorUtil.R;

  const CODE_RE = /^[A-Z][A-Z0-9_]{1,19}$/;

  function _rules(partial) {
    const r = {
      code: [
        R.required('Code is required.'),
        R.string({ min: 2, max: 20 }),
        R.matches(CODE_RE, 'Use 2–20 chars: uppercase letters, digits, underscore. Start with a letter.'),
      ],
      name: [R.required('Name is required.'), R.string({ min: 2, max: 100 })],
      managerId: [R.string({ max: 60 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  return {
    validateCreate: function (payload) { ValidatorUtil.assert(_rules(), payload); },
    validateUpdate: function (payload) { ValidatorUtil.assert(_rules(payload), payload); },
  };
})();

const PositionValidator = (function () {
  const R = ValidatorUtil.R;

  const CODE_RE = /^[A-Z][A-Z0-9_]{1,19}$/;
  const LEVELS = ['Junior', 'Mid', 'Senior', 'Lead', 'Head', 'Executive'];

  function _rules(partial) {
    const r = {
      code: [
        R.required('Code is required.'),
        R.string({ min: 2, max: 20 }),
        R.matches(CODE_RE, 'Use 2–20 chars: uppercase letters, digits, underscore. Start with a letter.'),
      ],
      name: [R.required('Name is required.'), R.string({ min: 2, max: 100 })],
      level: [R.enum(LEVELS, 'Level must be one of: ' + LEVELS.join(', '))],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  return {
    validateCreate: function (payload) { ValidatorUtil.assert(_rules(), payload); },
    validateUpdate: function (payload) { ValidatorUtil.assert(_rules(payload), payload); },
    LEVELS: LEVELS,
  };
})();
