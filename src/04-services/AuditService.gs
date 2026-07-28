/**
 * Audit logging service.
 *
 * Every mutation to a sensitive resource (auth, user, employee, project,
 * assignment, budget, expense, setting) MUST go through AuditService.log()
 * so we have a single choke point for provenance.
 *
 * The service masks known-sensitive fields (passwordHash, passwordResetToken,
 * PASSWORD_PEPPER) before writing, so accidental logging of secrets is
 * neutralized.
 */

const AuditService = (function () {
  const SENSITIVE_KEYS = ['passwordHash', 'password', 'passwordResetToken',
    'passwordResetExpiry', 'PASSWORD_PEPPER'];

  function _mask(value) {
    if (value === null || value === undefined) return value;
    if (typeof value !== 'object') return value;
    const out = Array.isArray(value) ? value.slice() : Object.assign({}, value);
    if (Array.isArray(out)) {
      return out.map(_mask);
    }
    Object.keys(out).forEach(function (k) {
      if (SENSITIVE_KEYS.indexOf(k) !== -1) {
        out[k] = '***';
      } else if (typeof out[k] === 'object') {
        out[k] = _mask(out[k]);
      }
    });
    return out;
  }

  /**
   * @param {Object} entry
   * @param {string} entry.action          One of AUDIT_ACTION values.
   * @param {string} entry.module          One of AUDIT_MODULE values.
   * @param {string} entry.entityId        Optional — the record id acted on.
   * @param {Object} entry.oldValue        Optional — pre-change snapshot.
   * @param {Object} entry.newValue        Optional — post-change snapshot.
   * @param {Object} ctx                   { userId, userEmail?, ip?, ua? }
   */
  function log(entry, ctx) {
    ctx = ctx || {};
    try {
      const payload = {
        action: entry.action,
        module: entry.module,
        entityId: entry.entityId || '',
        oldValue: entry.oldValue !== undefined ? _mask(entry.oldValue) : '',
        newValue: entry.newValue !== undefined ? _mask(entry.newValue) : '',
        userId: ctx.userId || 'system',
        userEmail: ctx.userEmail || '',
        ipAddress: ctx.ip || '',
        userAgent: ctx.ua || '',
      };
      return AuditLogRepository.append(payload);
    } catch (e) {
      // Never let audit failure break the calling operation, but do surface
      // it in Stackdriver so operators can investigate.
      Log.error('audit.log_failed', {
        error: String(e),
        action: entry && entry.action,
        module: entry && entry.module,
      });
      return null;
    }
  }

  function findRecent(limit, filters) {
    return AuditLogRepository.findRecent(limit, filters);
  }

  return {
    log: log,
    findRecent: findRecent,
    _mask: _mask, // exported for unit-test-style checks
  };
})();
