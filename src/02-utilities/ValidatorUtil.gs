/**
 * Composable validators. Each check returns { ok: boolean, message?: string }.
 * Use `ValidatorUtil.run({ field: [checks...] })` to run a whole payload; the
 * returned object has `.ok`, and `.errors = { field: 'message' }` when not ok.
 */

const ValidatorUtil = (function () {
  function ok() {
    return { ok: true };
  }
  function fail(message) {
    return { ok: false, message: message };
  }

  const R = {
    required: function (message) {
      return function (v) {
        return StringUtil.isBlank(v) ? fail(message || 'This field is required.') : ok();
      };
    },
    string: function (opts) {
      const min = opts && opts.min !== undefined ? opts.min : 0;
      const max = opts && opts.max !== undefined ? opts.max : Infinity;
      return function (v) {
        if (StringUtil.isBlank(v)) return ok(); // pair with `required` if mandatory
        const s = String(v);
        if (s.length < min) return fail('Must be at least ' + min + ' characters.');
        if (s.length > max) return fail('Must be at most ' + max + ' characters.');
        return ok();
      };
    },
    number: function (opts) {
      const min = opts && opts.min !== undefined ? opts.min : -Infinity;
      const max = opts && opts.max !== undefined ? opts.max : Infinity;
      const integer = opts && opts.integer;
      return function (v) {
        if (v === null || v === undefined || v === '') return ok();
        const n = Number(v);
        if (isNaN(n)) return fail('Must be a valid number.');
        if (integer && !Number.isInteger(n)) return fail('Must be an integer.');
        if (n < min) return fail('Must be ≥ ' + min + '.');
        if (n > max) return fail('Must be ≤ ' + max + '.');
        return ok();
      };
    },
    email: function () {
      return function (v) {
        if (StringUtil.isBlank(v)) return ok();
        return REGEX.EMAIL.test(String(v).trim())
          ? ok()
          : fail('Invalid email format.');
      };
    },
    phone: function () {
      return function (v) {
        if (StringUtil.isBlank(v)) return ok();
        return REGEX.PHONE.test(String(v).trim())
          ? ok()
          : fail('Invalid phone number.');
      };
    },
    enum: function (allowed, message) {
      return function (v) {
        if (v === null || v === undefined || v === '') return ok();
        return allowed.indexOf(v) !== -1
          ? ok()
          : fail(message || 'Value must be one of: ' + allowed.join(', ') + '.');
      };
    },
    date: function () {
      return function (v) {
        if (StringUtil.isBlank(v)) return ok();
        return DateUtil.isValidDate(v) ? ok() : fail('Invalid date.');
      };
    },
    dateAfterOrEqual: function (otherField, message) {
      return function (v, all) {
        if (StringUtil.isBlank(v) || !all || StringUtil.isBlank(all[otherField])) return ok();
        return DateUtil.isBeforeOrEqual(all[otherField], v)
          ? ok()
          : fail(message || 'Must be on or after ' + otherField + '.');
      };
    },
    matches: function (regex, message) {
      return function (v) {
        if (StringUtil.isBlank(v)) return ok();
        return regex.test(String(v)) ? ok() : fail(message || 'Invalid format.');
      };
    },
    id: function (message) {
      return R.matches(REGEX.ULID_LIKE, message || 'Invalid ID format.');
    },
    currency: function (opts) {
      const nCheck = R.number({ min: 0, ...(opts || {}) });
      return function (v) {
        const r = nCheck(v);
        if (!r.ok) return r;
        if (v === null || v === undefined || v === '') return ok();
        const n = Number(v);
        // Sheets stores as number; enforce 2-decimal max via rounding check.
        if (Math.round(n * 100) !== n * 100) {
          return fail('Amount cannot have more than 2 decimal places.');
        }
        return ok();
      };
    },
    boolean: function () {
      return function (v) {
        if (v === null || v === undefined || v === '') return ok();
        if (typeof v === 'boolean') return ok();
        if (v === 'true' || v === 'false' || v === 0 || v === 1) return ok();
        return fail('Must be a boolean.');
      };
    },
    password: function () {
      return function (v) {
        if (StringUtil.isBlank(v)) return fail('Password is required.');
        const s = String(v);
        if (s.length < Config.PASSWORD.MIN_LENGTH) {
          return fail('Password must be at least ' + Config.PASSWORD.MIN_LENGTH + ' characters.');
        }
        if (Config.PASSWORD.REQUIRE_UPPERCASE && !/[A-Z]/.test(s)) {
          return fail('Password must contain an uppercase letter.');
        }
        if (Config.PASSWORD.REQUIRE_DIGIT && !/\d/.test(s)) {
          return fail('Password must contain a digit.');
        }
        if (Config.PASSWORD.REQUIRE_SYMBOL && !/[^A-Za-z0-9]/.test(s)) {
          return fail('Password must contain a symbol.');
        }
        return ok();
      };
    },
  };

  /**
   * Run a rules map. Rules[field] = [checkFn, checkFn, ...]
   * @param {Object} rules
   * @param {Object} data
   * @returns {{ok: boolean, errors: Object}}
   */
  function run(rules, data) {
    const errors = {};
    Object.keys(rules).forEach(function (field) {
      const checks = rules[field];
      for (let i = 0; i < checks.length; i++) {
        const r = checks[i](data ? data[field] : undefined, data);
        if (!r.ok) {
          errors[field] = r.message;
          break;
        }
      }
    });
    return { ok: Object.keys(errors).length === 0, errors: errors };
  }

  /**
   * Throw ValidationError if `run()` reports failures.
   */
  function assert(rules, data) {
    const result = run(rules, data);
    if (!result.ok) {
      throw ValidationError('Validation failed.', result.errors);
    }
  }

  return {
    R: R,
    run: run,
    assert: assert,
  };
})();
