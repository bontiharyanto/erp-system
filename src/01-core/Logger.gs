/**
 * Structured logging wrapper. Emits to Cloud Logging via console.* (Apps Script
 * V8 forwards these to Stackdriver, filterable in the Executions view).
 *
 * Do NOT log passwords, session tokens, or reset tokens.
 */

const Log = (function () {
  function serialize(context) {
    if (!context) return '';
    try {
      return ' ' + JSON.stringify(context);
    } catch (_e) {
      return ' [uncircularizable context]';
    }
  }

  function withPrefix(level, message, context) {
    return '[' + level + '] ' + message + serialize(context);
  }

  return {
    debug: function (message, context) {
      if (Config.ENV === 'dev') {
        console.log(withPrefix('DEBUG', message, context));
      }
    },
    info: function (message, context) {
      console.info(withPrefix('INFO', message, context));
    },
    warn: function (message, context) {
      console.warn(withPrefix('WARN', message, context));
    },
    error: function (message, context) {
      console.error(withPrefix('ERROR', message, context));
    },
  };
})();
