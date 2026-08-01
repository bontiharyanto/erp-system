/**
 * Email sender + notification-delivery queue (Phase 1f-β2 extends β1).
 *
 * Uses MailApp so the outbound quota is 100/day for consumer Gmail and
 * 1500/day for Google Workspace. The hourly worker (`processEmailQueue`)
 * reads Notifications with `emailStatus='pending'`, renders a template
 * based on `type`, sends via MailApp, and records `sent`/`failed` +
 * `emailSentAt` + `emailError` back on the same row.
 *
 * Retries are handled by leaving `emailStatus='pending'` when a send
 * throws — the next worker tick picks it up again — up to
 * Config.EMAIL.MAX_ATTEMPTS.
 */

const EmailService = (function () {
  function _renderResetEmail(params) {
    const link = params.resetLink;
    const expiryMinutes = Math.round(params.expiryMs / 60000);
    return (
      '<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#212529;">' +
      '<h2 style="color:#0d6efd;margin-top:0;">Password reset requested</h2>' +
      '<p>Hello,</p>' +
      '<p>We received a request to reset the password for your ' +
      StringUtil.escapeHtml(Config.COMPANY_NAME) +
      ' ERP account (' +
      StringUtil.escapeHtml(params.email) +
      '). If this was you, click the button below to choose a new password. ' +
      'The link expires in ' +
      expiryMinutes +
      ' minutes.</p>' +
      '<p style="text-align:center;margin:32px 0;">' +
      '<a href="' + link + '" style="display:inline-block;background:#0d6efd;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:500;">Reset password</a>' +
      '</p>' +
      '<p style="color:#6c757d;font-size:0.9em;">If the button does not work, copy this URL into your browser:</p>' +
      '<p style="word-break:break-all;color:#6c757d;font-size:0.85em;">' +
      StringUtil.escapeHtml(link) +
      '</p>' +
      '<hr style="border:none;border-top:1px solid #dee2e6;margin:24px 0;" />' +
      '<p style="color:#6c757d;font-size:0.85em;">If you did not request this, you can safely ignore this email. Your password will remain unchanged.</p>' +
      '</div>'
    );
  }

  function sendPasswordReset(params) {
    if (!params || !params.email || !params.resetLink) {
      throw new Error('sendPasswordReset requires email and resetLink.');
    }
    MailApp.sendEmail({
      to: params.email,
      subject: Config.COMPANY_NAME + ' ERP — Password reset',
      htmlBody: _renderResetEmail(params),
      name: Config.COMPANY_NAME + ' ERP',
      noReply: true,
    });
  }

  function sendPasswordChangedNotice(email) {
    if (!email) return;
    MailApp.sendEmail({
      to: email,
      subject: Config.COMPANY_NAME + ' ERP — Password changed',
      htmlBody:
        '<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#212529;">' +
        '<p>Your ' + StringUtil.escapeHtml(Config.COMPANY_NAME) + ' ERP password was just changed. ' +
        'If this was not you, please contact ' + StringUtil.escapeHtml(Config.SUPPORT_EMAIL) + ' immediately.</p>' +
        '</div>',
      name: Config.COMPANY_NAME + ' ERP',
      noReply: true,
    });
  }

  // -----------------------------------------------------------------
  // Notification email delivery (Phase 1f-β2)
  // -----------------------------------------------------------------

  /**
   * The web-app URL used to deep-link into a specific hash route.
   * Cached across a single script invocation so the worker doesn't
   * call ScriptApp.getService() N times.
   */
  let _cachedWebAppUrl = null;
  function _webAppUrl() {
    if (_cachedWebAppUrl != null) return _cachedWebAppUrl;
    try {
      _cachedWebAppUrl = ScriptApp.getService().getUrl() || '';
    } catch (_e) {
      _cachedWebAppUrl = '';
    }
    return _cachedWebAppUrl;
  }

  /**
   * Build an absolute link that resolves to a hash-route inside the
   * web app. If the deep-link starts with '#/' we glue it onto the
   * deploy URL; anything else falls back to the app root.
   */
  function _absoluteLinkFor(hashLink) {
    const base = _webAppUrl();
    if (!hashLink) return base;
    // Apps Script deploy URLs already end with the script id, so we
    // just append the hash directly. Some URLs already carry query
    // params — hash is safe regardless.
    if (String(hashLink).indexOf('#') === 0) return base + hashLink;
    return base + '#' + hashLink;
  }

  /**
   * Accent colours per notification type — matches the Bell dropdown
   * so a user sees a consistent visual language across channels.
   */
  const _TYPE_ACCENT = {
    ExpenseSubmitted:      '#0dcaf0',
    ExpenseStepPending:    '#0dcaf0',
    ExpenseApproved:       '#198754',
    ExpenseRejected:       '#dc3545',
    ExpensePaid:           '#0d6efd',
    BudgetSubmitted:       '#0dcaf0',
    BudgetStepPending:     '#0dcaf0',
    BudgetApproved:        '#198754',
    BudgetRejected:        '#dc3545',
    MilestoneUpcoming:     '#fd7e14',
    MilestoneOverdue:      '#dc3545',
    AssignmentEndingSoon:  '#fd7e14',
    AssignmentEndingToday: '#dc3545',
  };

  const _TYPE_CTA = {
    ExpenseStepPending: 'Review and approve',
    BudgetStepPending: 'Review and approve',
    ExpenseApproved: 'Open expense',
    ExpenseRejected: 'Open expense',
    ExpensePaid: 'View payment',
    BudgetApproved: 'Open budget',
    BudgetRejected: 'Open budget',
    MilestoneUpcoming: 'Open project',
    MilestoneOverdue: 'Open project',
    AssignmentEndingSoon: 'Open assignment',
    AssignmentEndingToday: 'Open assignment',
  };

  /**
   * Renders a notification-email HTML body. Deliberately similar in
   * structure to the password-reset template so brand looks
   * consistent across all mail we send.
   */
  function _renderNotificationEmail(notif) {
    const accent = _TYPE_ACCENT[notif.type] || '#0d6efd';
    const cta = _TYPE_CTA[notif.type] || 'Open';
    const link = _absoluteLinkFor(notif.link);
    const bodyHtml = StringUtil.escapeHtml(notif.body || '')
      .replace(/\n/g, '<br />');
    return (
      '<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#212529;">' +
        '<div style="border-left:4px solid ' + accent + ';padding:4px 0 4px 12px;margin-bottom:16px;">' +
          '<div style="text-transform:uppercase;font-size:11px;letter-spacing:0.05em;color:#6c757d;">' +
            StringUtil.escapeHtml(String(notif.category || '')) +
          '</div>' +
          '<h2 style="margin:4px 0 0;color:#212529;font-size:18px;line-height:1.35;">' +
            StringUtil.escapeHtml(notif.title || '') +
          '</h2>' +
        '</div>' +
        '<p style="color:#495057;font-size:14px;line-height:1.55;">' + bodyHtml + '</p>' +
        (link ?
          '<p style="text-align:center;margin:32px 0;">' +
            '<a href="' + link + '" style="display:inline-block;background:' + accent +
            ';color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:500;">' +
            StringUtil.escapeHtml(cta) +
            '</a>' +
          '</p>'
        : '') +
        '<hr style="border:none;border-top:1px solid #dee2e6;margin:24px 0;" />' +
        '<p style="color:#6c757d;font-size:0.85em;">' +
          'This email was sent by ' + StringUtil.escapeHtml(Config.COMPANY_NAME) +
          ' ERP. You can turn off emails for this category in ' +
          '<a href="' + _absoluteLinkFor('#/preferences') +
          '" style="color:#6c757d;">Notification preferences</a>.' +
        '</p>' +
      '</div>'
    );
  }

  /**
   * Deliver a single row (invoked by the worker). Uses MailApp so the
   * outgoing message is a plain "no-reply" email and no Gmail draft
   * is created.
   */
  function sendNotification(notif, user) {
    if (!notif || !user || !user.email) {
      throw new Error('sendNotification requires notification + user with email.');
    }
    MailApp.sendEmail({
      to: user.email,
      subject: Config.COMPANY_NAME + ' ERP — ' + (notif.title || 'Notification'),
      htmlBody: _renderNotificationEmail(notif),
      name: Config.COMPANY_NAME + ' ERP',
      noReply: true,
    });
  }

  /**
   * The hourly worker. Pulls up to `Config.EMAIL.MAX_PER_RUN` pending
   * rows, delivers each, and stamps the outcome back on the row.
   *
   * Runs under a script lock so simultaneous invocations can't
   * double-send the same row. Idempotent per row: once emailStatus
   * is 'sent' or 'failed' it's never picked again.
   *
   * Returns a summary { checked, sent, failed, skipped } so the
   * Apps Script "Run" invocation is inspectable in the log.
   */
  function processEmailQueue() {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30 * 1000)) {
      console.log('processEmailQueue: another worker is running, skipping');
      return { checked: 0, sent: 0, failed: 0, skipped: 0, locked: true };
    }
    try {
      return _processEmailQueueLocked();
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* ignore */ }
    }
  }

  function _processEmailQueueLocked() {
    const summary = { checked: 0, sent: 0, failed: 0, skipped: 0 };
    const maxAttempts = (Config.EMAIL && Config.EMAIL.MAX_ATTEMPTS) || 5;
    const maxPerRun = (Config.EMAIL && Config.EMAIL.MAX_PER_RUN) || 40;

    const pending = NotificationRepository.findAll().filter(function (n) {
      return String(n.emailStatus || '').toLowerCase() === NOTIFICATION_EMAIL_STATUS.PENDING
        && !n.isDeleted;
    });
    if (!pending.length) return summary;

    // Age filter (β1's row lands almost instantly; the filter is
    // mostly a defensive knob for future async use-cases).
    const minAgeMs = (Config.EMAIL && Config.EMAIL.QUEUE_MIN_AGE_MINUTES || 0) * 60000;
    const cutoff = Date.now() - minAgeMs;
    const ready = pending.filter(function (n) {
      const t = Date.parse(n.createdAt);
      if (isNaN(t)) return true;
      return t <= cutoff;
    }).slice(0, maxPerRun);

    const nowIso = DateUtil.nowIso();
    const workerCtx = { userId: 'system', userEmail: 'system' };

    ready.forEach(function (n) {
      summary.checked++;
      let user = null;
      try {
        user = UserRepository.findById(n.userId);
      } catch (_e) { /* fall through to skip */ }

      // User missing or has no email → mark as skipped (terminal).
      if (!user || !user.email) {
        NotificationRepository.update(n.id, {
          emailStatus: NOTIFICATION_EMAIL_STATUS.FAILED,
          emailError: 'recipient user not found or has no email',
          emailAttempts: (Number(n.emailAttempts) || 0) + 1,
        }, workerCtx);
        summary.skipped++;
        return;
      }

      const attempts = (Number(n.emailAttempts) || 0) + 1;
      try {
        sendNotification(n, user);
        NotificationRepository.update(n.id, {
          emailStatus: NOTIFICATION_EMAIL_STATUS.SENT,
          emailSentAt: nowIso,
          emailAttempts: attempts,
          emailError: '',
        }, workerCtx);
        summary.sent++;
      } catch (e) {
        const msg = (e && e.message) || String(e);
        const isTerminal = attempts >= maxAttempts;
        NotificationRepository.update(n.id, {
          emailStatus: isTerminal
            ? NOTIFICATION_EMAIL_STATUS.FAILED
            : NOTIFICATION_EMAIL_STATUS.PENDING,
          emailAttempts: attempts,
          emailError: msg.substring(0, 250),
        }, workerCtx);
        summary.failed++;
      }
    });

    console.log('processEmailQueue: ' + JSON.stringify(summary));
    return summary;
  }

  return {
    sendPasswordReset: sendPasswordReset,
    sendPasswordChangedNotice: sendPasswordChangedNotice,
    // Phase 1f-β2
    sendNotification: sendNotification,
    processEmailQueue: processEmailQueue,
  };
})();

// Top-level wrapper so the "Run" dropdown in the Apps Script editor
// can invoke the worker directly. Wrapped in RequestCache.begin() so
// the hourly worker — which reads Notifications, Users, and possibly
// their linked entities — reads each sheet from Google Sheets exactly
// once per invocation.
function processEmailQueue() {
  RequestCache.begin();
  return EmailService.processEmailQueue();
}
