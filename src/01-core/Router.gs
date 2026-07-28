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
 * Web App entry — returns the SPA shell.
 * @param {GoogleAppsScript.Events.DoGet} e
 */
function doGet(e) {
  const template = HtmlService.createTemplateFromFile(UI_BASE + 'layouts/AppShell');
  template.appName = Config.COMPANY_NAME;
  template.version = Config.VERSION;
  template.env = Config.ENV;
  template.initialRoute = (e && e.parameter && e.parameter.route) || '';
  const html = template
    .evaluate()
    .setTitle(Config.COMPANY_NAME + ' ERP')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  return html;
}

/**
 * Server-side partial include used by templates: <?!= include('shared/Modal') ?>
 * @param {string} path relative to src/ui, without extension
 */
function include(path) {
  return HtmlService.createHtmlOutputFromFile(UI_BASE + path).getContent();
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
      sessionToken: sessionToken || null,
      action: action,
    };

    const handler = ROUTES[action];
    const result = handler(payload || {}, ctx);

    // Controllers are expected to return an envelope already.
    // Backward-compatible: if they return raw data, wrap it.
    const isEnvelope = result && (result.ok === true || result.ok === false);
    const response = isEnvelope ? result : Response.ok(result);

    Log.debug('api.ok', {
      action: action,
      ms: Date.now() - started,
      user: ctx.userId,
    });
    return response;
  } catch (err) {
    Log.warn('api.err', {
      action: action,
      code: err && err.code,
      message: err && err.message,
      ms: Date.now() - started,
    });
    return Response.error(err);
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
