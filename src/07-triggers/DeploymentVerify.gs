/**
 * Deployment verification helper — audit control 10.7.4.
 *
 * Run `verifyDeployment()` from the Apps Script editor before every release
 * (and periodically during ops). It walks the invariants that CANNOT be
 * enforced at code-load time because they depend on Google-side settings
 * (Drive share ACL, Script Properties, installed triggers):
 *
 *   1. Config.SPREADSHEET_ID is set and openable.
 *   2. Config.DRIVE_ROOT_FOLDER_ID is set and openable.
 *   3. The Drive root is NOT `ANYONE_WITH_LINK` or `ANYONE` — those scopes
 *      would leak receipts to the public web.
 *   4. Script Property PASSWORD_PEPPER is set (Hasher throws otherwise).
 *   5. All expected time-driven triggers are installed (email queue,
 *      daily reminders, daily backup).
 *   6. ENV script property is set (fallback 'dev').
 *
 * Never throws. Returns a JSON report the caller can eyeball or feed to a
 * dashboard. The Logs pane also gets a formatted checklist for humans.
 */

const DeploymentVerify = (function () {
  const EXPECTED_TRIGGERS = [
    'runDailyReminders',
    'processEmailQueue',
    'runDailyBackup',
  ];

  function _pass(label, note) {
    return { label: label, status: 'PASS', note: note || '' };
  }
  function _fail(label, note) {
    return { label: label, status: 'FAIL', note: note || '' };
  }
  function _warn(label, note) {
    return { label: label, status: 'WARN', note: note || '' };
  }

  function _checkSpreadsheet() {
    try {
      if (!Config.SPREADSHEET_ID || String(Config.SPREADSHEET_ID).indexOf('REPLACE_') === 0) {
        return _fail(
          'Spreadsheet configured',
          'Config.SPREADSHEET_ID is empty or still the placeholder. Run OnInstall.setupSpreadsheet() and paste the returned ID.'
        );
      }
      const ss = SpreadsheetApp.openById(Config.SPREADSHEET_ID);
      const sheets = ss.getSheets().length;
      return _pass(
        'Spreadsheet configured',
        'Openable; contains ' + sheets + ' sheet(s).'
      );
    } catch (e) {
      return _fail('Spreadsheet configured', String(e));
    }
  }

  function _checkDriveRoot() {
    try {
      if (!Config.DRIVE_ROOT_FOLDER_ID || String(Config.DRIVE_ROOT_FOLDER_ID).indexOf('REPLACE_') === 0) {
        return _fail(
          'Drive root configured',
          'Config.DRIVE_ROOT_FOLDER_ID is empty or the placeholder. Run OnInstall.setupDriveRoot() first.'
        );
      }
      const folder = DriveApp.getFolderById(Config.DRIVE_ROOT_FOLDER_ID);
      return _pass('Drive root configured', 'Openable: "' + folder.getName() + '".');
    } catch (e) {
      return _fail('Drive root configured', String(e));
    }
  }

  function _checkDriveShareScope() {
    try {
      const folder = DriveApp.getFolderById(Config.DRIVE_ROOT_FOLDER_ID);
      const access = folder.getSharingAccess();
      // DriveApp.Access values:
      //   ANYONE                 → anyone on the internet (public)
      //   ANYONE_WITH_LINK       → anyone with the URL
      //   DOMAIN                 → anyone in the Workspace domain
      //   DOMAIN_WITH_LINK       → anyone in the domain with the URL
      //   PRIVATE                → explicitly-shared users only
      if (access === DriveApp.Access.ANYONE || access === DriveApp.Access.ANYONE_WITH_LINK) {
        return _fail(
          'Drive share scope safe',
          'Root folder is shared with "' + access + '". Change the folder ACL to Private or Domain-only.'
        );
      }
      if (access === DriveApp.Access.DOMAIN || access === DriveApp.Access.DOMAIN_WITH_LINK) {
        return _pass(
          'Drive share scope safe',
          'Scope: ' + access + ' (Workspace domain only).'
        );
      }
      return _pass(
        'Drive share scope safe',
        'Scope: ' + access + ' (Private).'
      );
    } catch (e) {
      return _warn(
        'Drive share scope safe',
        'Could not read share scope: ' + String(e)
      );
    }
  }

  function _checkPasswordPepper() {
    try {
      const p = PropertiesService.getScriptProperties().getProperty('PASSWORD_PEPPER');
      if (!p) {
        return _fail(
          'PASSWORD_PEPPER set',
          'Add it in Project Settings → Script Properties. Auth will throw on every login until it exists.'
        );
      }
      if (String(p).length < 16) {
        return _warn(
          'PASSWORD_PEPPER set',
          'Value is only ' + p.length + ' chars — use at least 32 random characters for adequate entropy.'
        );
      }
      return _pass('PASSWORD_PEPPER set', 'Length ' + p.length + ' chars.');
    } catch (e) {
      return _fail('PASSWORD_PEPPER set', String(e));
    }
  }

  function _checkTriggers() {
    try {
      const triggers = ScriptApp.getProjectTriggers();
      const installed = triggers.map(function (t) {
        return t.getHandlerFunction();
      });
      const missing = EXPECTED_TRIGGERS.filter(function (h) {
        return installed.indexOf(h) === -1;
      });
      if (missing.length > 0) {
        return _fail(
          'All triggers installed',
          'Missing: ' + missing.join(', ') + '. Run installNotificationTriggers() and installBackupTrigger().'
        );
      }
      return _pass(
        'All triggers installed',
        installed.length + ' trigger(s) live: ' + installed.join(', ') + '.'
      );
    } catch (e) {
      return _warn('All triggers installed', String(e));
    }
  }

  function _checkEnv() {
    try {
      const env = PropertiesService.getScriptProperties().getProperty('ENV');
      if (!env) {
        return _warn(
          'ENV set',
          'Script property ENV is unset; Config falls back to "dev". Set it to "staging" or "prod" for real deployments.'
        );
      }
      return _pass('ENV set', 'ENV=' + env);
    } catch (e) {
      return _warn('ENV set', String(e));
    }
  }

  /**
   * Public entry point. Runs every check, logs a formatted table, and
   * returns the machine-readable result so callers can gate deploys.
   *
   * @returns {{ok: boolean, pass: number, warn: number, fail: number, items: Array}}
   */
  function verifyDeployment() {
    const items = [
      _checkSpreadsheet(),
      _checkDriveRoot(),
      _checkDriveShareScope(),
      _checkPasswordPepper(),
      _checkTriggers(),
      _checkEnv(),
    ];
    const count = { PASS: 0, WARN: 0, FAIL: 0 };
    items.forEach(function (r) {
      count[r.status] = (count[r.status] || 0) + 1;
    });
    const ok = count.FAIL === 0;

    // Human-readable log block.
    console.log('==========================================================');
    console.log(Config.COMPANY_NAME + ' ERP — deployment verification');
    console.log('----------------------------------------------------------');
    items.forEach(function (r) {
      const marker = r.status === 'PASS' ? '[OK ]' : (r.status === 'WARN' ? '[WRN]' : '[FAIL]');
      console.log(marker + ' ' + r.label);
      if (r.note) console.log('       ' + r.note);
    });
    console.log('----------------------------------------------------------');
    console.log(
      'Summary: ' + count.PASS + ' pass, ' +
      count.WARN + ' warn, ' + count.FAIL + ' fail. ' +
      (ok ? 'READY.' : 'BLOCKING FAILURES PRESENT — do NOT deploy.')
    );
    console.log('==========================================================');

    return {
      ok: ok,
      pass: count.PASS,
      warn: count.WARN,
      fail: count.FAIL,
      items: items,
    };
  }

  return {
    verifyDeployment: verifyDeployment,
  };
})();

/** Top-level wrapper so `Run → verifyDeployment` works in the editor. */
function verifyDeployment() {
  return DeploymentVerify.verifyDeployment();
}
