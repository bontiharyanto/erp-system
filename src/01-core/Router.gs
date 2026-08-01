/**
 * Entry points for the Web App and the RPC-style API.
 *
 * The Router owns:
 *   - doGet: serves the HTML shell to the browser
 *   - api:   the single RPC endpoint invoked by google.script.run
 *
 * All controllers register themselves into the ROUTES table below with the
 * shape 'module.method'. Public actions live in PUBLIC_ACTIONS (Constants.gs).
 */

// The registry is a plain object so Apps Script loads it once. Controllers
// mutate it at load time via `registerRoute()`.
const ROUTES = {};

/**
 * Register an RPC handler.
 * @param {string} action e.g. 'auth.login'
 * @param {Function} handler function(payload, ctx) → any
 */
function registerRoute(action, handler) {
  if (ROUTES[action]) {
    throw new Error('Duplicate route registration: ' + action);
  }
  ROUTES[action] = handler;
}

/**
 * clasp `rootDir: "."` preserves the local `src/…` prefix in Apps Script,
 * so every HtmlService lookup must include it. Centralize the base path
 * here so a future clasp rootDir change is a one-line edit.
 */
const UI_BASE = 'src/ui/';

/**
 * Per-request template context. doGet() populates it from `e.parameter`;
 * include() reads it so nested partials (in particular assets/app.js) see
 * the same initialRoute / token / email that arrived on the URL.
 *
 * Apps Script executions are single-threaded within a script, so mutating
 * a global here between doGet() and its own include() calls is race-free.
 */
const _RequestContext = {
  initialRoute: '',
  initialToken: '',
  initialEmail: '',
  // Phase 3c-α — Client Portal (`?app=portal`). Non-empty means the
  // portal shell is being rendered instead of the staff AppShell.
  appMode: '',
};

/**
 * Web App entry — returns the SPA shell.
 *
 * Two shells are supported:
 *   `?app=portal` → the CLIENT-facing portal shell (Phase 3c-α).
 *                   Different HTML, different sidebar, different runtime
 *                   JS bundle; no staff modules loaded.
 *   default       → the staff AppShell (all existing modules).
 *
 * Only the `app` query param determines the branch — session state is
 * intentionally NOT consulted at doGet time. That keeps a staff member
 * from being auto-redirected into the portal shell just because they
 * are logged in as a CLIENT in another tab, and vice versa. Auth is
 * always enforced client-side via `ERP.session` + server-side via the
 * per-RPC role checks.
 *
 * @param {GoogleAppsScript.Events.DoGet} e
 */
function doGet(e) {
  _RequestContext.initialRoute = (e && e.parameter && e.parameter.route) || '';
  _RequestContext.initialToken = (e && e.parameter && e.parameter.token) || '';
  _RequestContext.initialEmail = (e && e.parameter && e.parameter.email) || '';
  _RequestContext.appMode = (e && e.parameter && e.parameter.app) || '';

  const isPortal = _RequestContext.appMode === 'portal'
    && Config.FEATURES && Config.FEATURES.CLIENT_PORTAL;

  const shellPath = isPortal ? 'layouts/PortalShell' : 'layouts/AppShell';
  const titleSuffix = isPortal ? ' — Client Portal' : ' ERP';

  const template = HtmlService.createTemplateFromFile(UI_BASE + shellPath);
  template.appName = Config.COMPANY_NAME;
  template.supportEmail = Config.SUPPORT_EMAIL;
  template.version = Config.VERSION;
  template.env = Config.ENV;
  template.initialRoute = _RequestContext.initialRoute;
  template.initialToken = _RequestContext.initialToken;
  template.initialEmail = _RequestContext.initialEmail;
  template.appMode = _RequestContext.appMode;
  const html = template
    .evaluate()
    .setTitle(Config.COMPANY_NAME + titleSuffix)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  return html;
}

/**
 * Server-side partial include used by templates: <?!= include('shared/Modal') ?>
 *
 * Nested partials must be **template-evaluated** so their own scriptlets
 * (including recursive include() calls and <?= appName ?> interpolations)
 * are processed. createHtmlOutputFromFile() would return the raw source
 * with scriptlets un-executed, which is what caused the shell to render
 * literal "<?= appName ?>" text on the page.
 *
 * We re-inject the common template variables here so child partials see
 * the same appName/version/env that the top-level AppShell received.
 *
 * @param {string} path relative to src/ui, without extension
 */
function include(path) {
  const t = HtmlService.createTemplateFromFile(UI_BASE + path);
  t.appName = Config.COMPANY_NAME;
  t.supportEmail = Config.SUPPORT_EMAIL;
  t.version = Config.VERSION;
  t.env = Config.ENV;
  // Forward the per-request URL params from doGet() so nested partials
  // (specifically assets/app.js) can inject them into the client bundle.
  t.initialRoute = _RequestContext.initialRoute;
  t.initialToken = _RequestContext.initialToken;
  t.initialEmail = _RequestContext.initialEmail;
  t.appMode = _RequestContext.appMode;
  return t.evaluate().getContent();
}

/**
 * Main RPC entry. Client calls:
 *   google.script.run.withSuccessHandler(cb).api(action, payload, sessionToken)
 *
 * @param {string} action
 * @param {Object} payload
 * @param {string=} sessionToken
 * @returns {Object} standard response envelope
 */
function api(action, payload, sessionToken) {
  const started = Date.now();
  // Start a fresh request-scoped read cache. Every RPC gets its own
  // in-memory index of the sheets touched during handling; see
  // RequestCache.gs for the full rationale.
  RequestCache.begin();
  try {
    if (!action || typeof action !== 'string') {
      throw ValidationError('Missing action.');
    }
    if (!ROUTES[action]) {
      throw NotFoundError('Route', action);
    }

    const isPublic = PUBLIC_ACTIONS.indexOf(action) !== -1;
    let session = null;

    if (!isPublic) {
      session = SessionStore.get(sessionToken);
      if (!session) {
        throw AuthError('Session expired or invalid. Please sign in again.');
      }
      SessionStore.touch(sessionToken);
    }

    const ctx = {
      session: session,
      userId: session ? session.userId : null,
      roleCode: session ? session.roleCode : null,
      employeeId: session ? session.employeeId : null,
      // Phase 3c-α — Client Portal. Populated for CLIENT sessions only;
      // null for staff. PortalService uses it to force-scope every
      // "portal.*" read to the caller's own Client row.
      clientId: session ? (session.clientId || null) : null,
      sessionToken: sessionToken || null,
      action: action,
    };

    const handler = ROUTES[action];
    const result = handler(payload || {}, ctx);

    // Controllers are expected to return an envelope already.
    // Backward-compatible: if they return raw data, wrap it.
    const isEnvelope = result && (result.ok === true || result.ok === false);
    const response = isEnvelope ? result : Response.ok(result);

    const cacheStats = RequestCache.stats();
    Log.debug('api.ok', {
      action: action,
      ms: Date.now() - started,
      user: ctx.userId,
      cacheHits: cacheStats.hits,
      cacheMisses: cacheStats.misses,
      cacheInvalidations: cacheStats.invalidations,
    });
    return response;
  } catch (err) {
    const cacheStats = RequestCache.stats();
    Log.warn('api.err', {
      action: action,
      code: err && err.code,
      message: err && err.message,
      ms: Date.now() - started,
      cacheHits: cacheStats.hits,
      cacheMisses: cacheStats.misses,
    });
    // Security audit finding 10.5.3 — every PERMISSION_DENIED must land in
    // AuditLog with the attempted resource/action, per Doc 05 §10.5. We do
    // this centrally here so no service can forget it, and we swallow any
    // audit failure so a broken audit path never masks the original 4xx.
    _auditPermissionDeniedSafe(action, err, sessionToken);
    return Response.error(err);
  }
}

/**
 * Best-effort audit write for authorization failures. Never throws.
 *
 * @param {string} action     The route the caller attempted (e.g. 'employee.create').
 * @param {Error}  err        The thrown error object.
 * @param {string} sessionToken Raw token from the client; we lazily resolve
 *                              it to userId/email so an anonymous request
 *                              (or an expired session) still audits with
 *                              userId=null.
 */
function _auditPermissionDeniedSafe(action, err, sessionToken) {
  try {
    if (!err || err.code !== ERROR_CODES.PERMISSION_DENIED) return;
    let userId = null;
    let userEmail = null;
    try {
      const s = SessionStore.get(sessionToken);
      if (s) {
        userId = s.userId;
        userEmail = s.userEmail || null;
      }
    } catch (_) {
      // Session lookup is best-effort; failures here shouldn't block audit.
    }
    AuditService.log(
      {
        action: AUDIT_ACTION.PERMISSION_DENIED,
        module: AUDIT_MODULE.AUTH,
        entityId: action || '',
        newValue: {
          attemptedAction: action || null,
          resource: (err.details && err.details.resource) || null,
          errorAction: (err.details && err.details.action) || null,
        },
      },
      { userId: userId, userEmail: userEmail, action: action }
    );
  } catch (auditErr) {
    // Never let the audit path mask the real response to the caller.
    try {
      Log.warn('audit.permissionDenied.failed', {
        action: action,
        auditError: auditErr && auditErr.message,
      });
    } catch (_) {
      // Absolute last resort — if even Log fails, silently move on.
    }
  }
}

/**
 * Health check for smoke-testing a deployment.
 */
registerRoute('system.health', function (_payload, _ctx) {
  return Response.ok({
    env: Config.ENV,
    version: Config.VERSION,
    timestamp: new Date().toISOString(),
    company: Config.COMPANY_NAME,
  });
});
