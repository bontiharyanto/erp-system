/**
 * GoogleChatService — Phase 3g outbound-only Google Chat integration.
 *
 * Model: per-user Incoming Webhook.
 *   Each user creates a personal "notifications" space in Google Chat,
 *   adds an Incoming Webhook app, and pastes the webhook URL into the
 *   ERP Preferences page. Notifications for that user land in that
 *   space. No OAuth, no Chat App deployment.
 *
 * URL shape (validated):
 *   https://chat.googleapis.com/v1/spaces/<SPACE_ID>/messages?
 *     key=<API_KEY>&token=<WEBHOOK_TOKEN>
 *
 * Message shape (POST body):
 *   { text: '<plain text with limited *bold* / _italic_>' }
 *
 * Chat webhooks accept a subset of markdown-ish formatting:
 *   *bold*, _italic_, `code`, ~strike~. HTML is NOT rendered.
 *
 * Rate limits: ~60 messages / minute per space (undocumented but
 * consistently observed). We stay conservative with MAX_PER_RUN=30
 * on a 15-min tick.
 */

const GoogleChatService = (function () {
  const WEBHOOK_HOST = 'chat.googleapis.com';
  const WEBHOOK_PATH_PREFIX = '/v1/spaces/';

  function _cfg() {
    return (Config.NOTIFICATION_CHANNELS && Config.NOTIFICATION_CHANNELS.CHAT) || {};
  }

  function _isEnabled() {
    return !!(Config.FEATURES && Config.FEATURES.GOOGLE_CHAT);
  }

  /**
   * URL sanity check. We accept only official Google-hosted webhook
   * URLs so operators can't accidentally route a stolen webhook URL
   * through a look-alike domain.
   *
   * Returns `{ ok, error }`.
   */
  function validateWebhookUrl(url) {
    if (!url || typeof url !== 'string') {
      return { ok: false, error: 'Webhook URL is required.' };
    }
    if (url.length > 2000) {
      return { ok: false, error: 'Webhook URL is unexpectedly long.' };
    }
    let parsedHost = '';
    let parsedPath = '';
    try {
      const noProto = url.replace(/^https:\/\//, '');
      const slash = noProto.indexOf('/');
      parsedHost = slash < 0 ? noProto : noProto.substring(0, slash);
      parsedPath = slash < 0 ? '' : noProto.substring(slash);
    } catch (_e) {
      return { ok: false, error: 'Webhook URL is malformed.' };
    }
    if (url.indexOf('https://') !== 0) {
      return { ok: false, error: 'Webhook URL must start with https://.' };
    }
    if (parsedHost !== WEBHOOK_HOST) {
      return { ok: false, error: 'Webhook URL must be hosted on ' + WEBHOOK_HOST + '.' };
    }
    if (parsedPath.indexOf(WEBHOOK_PATH_PREFIX) !== 0) {
      return { ok: false, error: 'Webhook URL path must start with ' + WEBHOOK_PATH_PREFIX + '.' };
    }
    if (parsedPath.indexOf('key=') < 0 || parsedPath.indexOf('token=') < 0) {
      return { ok: false, error: 'Webhook URL must include key= and token= query parameters.' };
    }
    return { ok: true };
  }

  // -----------------------------------------------------------------
  // Message formatting
  // -----------------------------------------------------------------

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

  function _absoluteLinkFor(hashLink) {
    const base = _webAppUrl();
    if (!hashLink) return base;
    if (String(hashLink).indexOf('#') === 0) return base + hashLink;
    return base + '#' + hashLink;
  }

  /**
   * Chat message body. Uses Chat's minimal markdown for emphasis.
   * Deep-link is written as `<URL|Label>` — Chat's Slack-style link
   * syntax.
   */
  function _renderMessage(notif) {
    const link = _absoluteLinkFor(notif.link);
    const parts = [];
    if (notif.category) {
      parts.push('_' + String(notif.category) + '_');
    }
    if (notif.title) {
      parts.push('*' + String(notif.title) + '*');
    }
    if (notif.body) {
      parts.push(String(notif.body));
    }
    if (link) {
      parts.push('<' + link + '|Open in ERP>');
    }
    return { text: parts.join('\n\n') };
  }

  function _post(url, payload) {
    const timeoutMs = _cfg().HTTP_TIMEOUT_MS || 10000;
    return HttpClient.post(url, payload, {
      contentType: 'application/json; charset=UTF-8',
      timeoutMs: timeoutMs,
    });
  }

  // -----------------------------------------------------------------
  // Public: single send (used by testSend and workers).
  // -----------------------------------------------------------------

  /**
   * Send one notification to the user's bound Chat webhook. Never
   * throws for API-level failures; returns { ok, retryable, error }.
   */
  function sendOne(notif, binding) {
    if (!binding || !binding.identifier) {
      return { ok: false, retryable: false, error: 'no active chat binding' };
    }
    const payload = _renderMessage(notif);
    const res = _post(binding.identifier, payload);
    if (res.ok) return { ok: true, retryable: false, error: '' };
    const desc = (res.json && (res.json.error && res.json.error.message))
      || res.body
      || ('HTTP ' + res.status);
    // Auth (401/403) → terminal (revoked webhook, deleted space).
    // 4xx other than 429 → terminal (bad payload). 429 / 5xx → retry.
    const retryable = res.status === 429 || (res.status >= 500 && res.status < 600) || res.status === 0;
    return {
      ok: false,
      retryable: retryable,
      error: String(desc).substring(0, 250),
    };
  }

  /**
   * Test send from Preferences page — dispatches a canned "connection
   * confirmed" card without touching Notifications.
   */
  function sendTest(userId, ctx) {
    if (!_isEnabled()) {
      throw ValidationError('Google Chat is not enabled on this deployment.');
    }
    const binding = UserNotificationChannelRepository.findByUserAndChannel(
      userId, NOTIFICATION_CHANNEL.CHAT);
    if (!binding || !binding.identifier) {
      throw ValidationError('This user has no Google Chat webhook bound.');
    }
    const canned = {
      title: 'Test message',
      body: 'Your Google Chat delivery is working. You can silence categories in the Preferences page.',
      category: 'System',
      link: '#/preferences',
    };
    const result = sendOne(canned, binding);
    const nowIso = DateUtil.nowIso();
    if (result.ok) {
      UserNotificationChannelRepository.update(binding.id, {
        status: NOTIFICATION_CHANNEL_LINK_STATUS.ACTIVE,
        verifiedAt: binding.verifiedAt || nowIso,
        lastSendAt: nowIso,
        lastError: '',
      }, ctx || { userId: 'system' });
      return { ok: true };
    }
    UserNotificationChannelRepository.update(binding.id, {
      lastError: String(result.error || '').substring(0, 250),
    }, ctx || { userId: 'system' });
    throw ValidationError('Google Chat test send failed: ' + result.error);
  }

  // -----------------------------------------------------------------
  // Outbound worker
  // -----------------------------------------------------------------

  function processGoogleChatQueue() {
    if (!_isEnabled()) {
      return { checked: 0, sent: 0, failed: 0, skipped: 0, disabled: true };
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30 * 1000)) {
      console.log('processGoogleChatQueue: another worker is running, skipping');
      return { checked: 0, sent: 0, failed: 0, skipped: 0, locked: true };
    }
    try {
      return _processGoogleChatQueueLocked();
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* ignore */ }
    }
  }

  function _processGoogleChatQueueLocked() {
    const cfg = _cfg();
    const summary = { checked: 0, sent: 0, failed: 0, skipped: 0 };
    const maxAttempts = cfg.MAX_ATTEMPTS || 5;
    const maxPerRun = cfg.MAX_PER_RUN || 30;

    const pending = NotificationRepository.findAll().filter(function (n) {
      return String(n.chatStatus || '').toLowerCase() === NOTIFICATION_CHANNEL_STATUS.PENDING
        && !n.isDeleted;
    });
    if (!pending.length) return summary;

    const minAgeMs = (cfg.QUEUE_MIN_AGE_MINUTES || 0) * 60000;
    const cutoff = Date.now() - minAgeMs;
    const ready = pending.filter(function (n) {
      const t = Date.parse(n.createdAt);
      if (isNaN(t)) return true;
      return t <= cutoff;
    }).slice(0, maxPerRun);

    const nowIso = DateUtil.nowIso();
    const workerCtx = { userId: 'system', userEmail: 'system' };

    ready.forEach(function (n, index) {
      summary.checked++;
      const binding = UserNotificationChannelRepository.findByUserAndChannel(
        n.userId, NOTIFICATION_CHANNEL.CHAT);
      if (!binding || binding.status === NOTIFICATION_CHANNEL_LINK_STATUS.DISABLED || !binding.identifier) {
        NotificationRepository.update(n.id, {
          chatStatus: NOTIFICATION_CHANNEL_STATUS.FAILED,
          chatError: 'no active chat binding for user',
          chatAttempts: (Number(n.chatAttempts) || 0) + 1,
        }, workerCtx);
        summary.skipped++;
        return;
      }

      // Pace to stay well under ~60/min per space.
      if (index > 0) HttpClient.sleep(120);

      const attempts = (Number(n.chatAttempts) || 0) + 1;
      const result = sendOne(n, binding);

      if (result.ok) {
        NotificationRepository.update(n.id, {
          chatStatus: NOTIFICATION_CHANNEL_STATUS.SENT,
          chatSentAt: nowIso,
          chatAttempts: attempts,
          chatError: '',
        }, workerCtx);
        UserNotificationChannelRepository.update(binding.id, {
          status: NOTIFICATION_CHANNEL_LINK_STATUS.ACTIVE,
          verifiedAt: binding.verifiedAt || nowIso,
          lastSendAt: nowIso,
          lastError: '',
        }, workerCtx);
        _auditSend(n, binding, true, '', workerCtx);
        summary.sent++;
        return;
      }

      const isTerminal = !result.retryable || attempts >= maxAttempts;
      NotificationRepository.update(n.id, {
        chatStatus: isTerminal
          ? NOTIFICATION_CHANNEL_STATUS.FAILED
          : NOTIFICATION_CHANNEL_STATUS.PENDING,
        chatAttempts: attempts,
        chatError: String(result.error || '').substring(0, 250),
      }, workerCtx);
      UserNotificationChannelRepository.update(binding.id, {
        lastError: String(result.error || '').substring(0, 250),
      }, workerCtx);
      if (isTerminal) _auditSend(n, binding, false, result.error, workerCtx);
      summary.failed++;
    });

    console.log('processGoogleChatQueue: ' + JSON.stringify(summary));
    return summary;
  }

  function _auditSend(notif, binding, ok, error, ctx) {
    try {
      AuditService.log({
        action: AUDIT_ACTION.SEND,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: notif.id,
        newValue: {
          channel: NOTIFICATION_CHANNEL.CHAT,
          userId: notif.userId,
          bindingId: binding && binding.id,
          category: notif.category,
          type: notif.type,
          ok: ok,
          error: ok ? '' : String(error || '').substring(0, 250),
        },
      }, ctx);
    } catch (_e) { /* audit never breaks the send */ }
  }

  // -----------------------------------------------------------------
  // Binding management
  // -----------------------------------------------------------------

  function bindWebhook(userId, webhookUrl, displayName, ctx) {
    if (!_isEnabled()) {
      throw ValidationError('Google Chat is not enabled on this deployment. Contact your administrator.');
    }
    const check = validateWebhookUrl(webhookUrl);
    if (!check.ok) throw ValidationError(check.error);
    const nowIso = DateUtil.nowIso();
    const updated = UserNotificationChannelRepository.upsert(userId, NOTIFICATION_CHANNEL.CHAT, {
      identifier: webhookUrl,
      displayName: String(displayName || '').substring(0, 120),
      verificationCode: '',
      verificationExpiresAt: '',
      // Bindings start ACTIVE — the test send happens explicitly via
      // sendTest() before the worker ever touches the URL.
      status: NOTIFICATION_CHANNEL_LINK_STATUS.PENDING,
      verifiedAt: '',
      lastError: '',
      lastSendAt: '',
    }, ctx);
    try {
      AuditService.log({
        action: AUDIT_ACTION.LINK,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: updated.id,
        newValue: {
          channel: NOTIFICATION_CHANNEL.CHAT,
          userId: userId,
          displayName: displayName,
        },
      }, ctx);
    } catch (_e) { /* ignore */ }
    return updated;
  }

  function unlink(userId, ctx) {
    const binding = UserNotificationChannelRepository.findByUserAndChannel(
      userId, NOTIFICATION_CHANNEL.CHAT);
    if (!binding) return { ok: true, alreadyUnlinked: true };
    UserNotificationChannelRepository.update(binding.id, {
      status: NOTIFICATION_CHANNEL_LINK_STATUS.DISABLED,
      identifier: '',
      verifiedAt: '',
      lastError: 'unlinked by user',
    }, ctx);
    try {
      AuditService.log({
        action: AUDIT_ACTION.UNLINK,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: binding.id,
        oldValue: { identifier: binding.identifier },
        newValue: { channel: NOTIFICATION_CHANNEL.CHAT, userId: userId },
      }, ctx);
    } catch (_e) { /* ignore */ }
    return { ok: true };
  }

  return {
    validateWebhookUrl: validateWebhookUrl,
    bindWebhook: bindWebhook,
    unlink: unlink,
    sendOne: sendOne,
    sendTest: sendTest,
    processGoogleChatQueue: processGoogleChatQueue,
    isEnabled: _isEnabled,
  };
})();

// ---------------------------------------------------------------------------
// Top-level wrapper for the time-based trigger.
// ---------------------------------------------------------------------------

function processGoogleChatQueue() {
  RequestCache.begin();
  return GoogleChatService.processGoogleChatQueue();
}
