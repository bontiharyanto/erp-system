/**
 * TelegramService — Phase 3g outbound + inbound Telegram integration.
 *
 * Outbound  → `processTelegramQueue()` sweeps Notifications rows with
 *             telegramStatus='pending' and delivers via the Bot API's
 *             `sendMessage` method.
 * Inbound   → `pollTelegramUpdates()` calls `getUpdates` on a schedule
 *             (default every 5 min) and dispatches `/link <code>`,
 *             `/unlink`, `/help`, `/start` commands. No public webhook
 *             is exposed so the deployed web app can stay
 *             `access: DOMAIN` — a critical security invariant.
 *
 * Secret storage
 *   ScriptProperties key: `TELEGRAM_BOT_TOKEN`.
 *   Set once via `setupTelegramBot('<token>')`. Token is never logged.
 *
 * State
 *   ScriptProperties key: `TELEGRAM_LAST_UPDATE_ID` — the max
 *   `update_id` we've processed. Telegram delivers each update at
 *   least once until we ack via the next `offset`.
 *
 * Bot API contract summary
 *   POST https://api.telegram.org/bot<TOKEN>/sendMessage
 *     chat_id, text, parse_mode ('HTML'), disable_web_page_preview
 *   POST https://api.telegram.org/bot<TOKEN>/getUpdates
 *     offset, limit, timeout (0 = short poll)
 *
 * Failure model
 *   HTTP 4xx → terminal failure (invalid chat, bot blocked, etc.).
 *   HTTP 5xx / 429 → transient; row stays PENDING for retry until
 *   `attempts >= MAX_ATTEMPTS`. On 429 we obey `retry_after` up to
 *   the per-request cap (30 s ceiling).
 */

const TelegramService = (function () {
  const PROP_TOKEN = 'TELEGRAM_BOT_TOKEN';
  const PROP_LAST_UPDATE_ID = 'TELEGRAM_LAST_UPDATE_ID';
  const API_BASE = 'https://api.telegram.org/bot';

  const HELP_TEXT = [
    'Available commands:',
    '',
    '<b>/link CODE</b> — connect this chat to your ERP account.',
    'Get the 6-digit code from the ERP Preferences page.',
    '',
    '<b>/unlink</b> — disconnect this chat.',
    '',
    '<b>/help</b> — show this help.',
  ].join('\n');

  // -----------------------------------------------------------------
  // Config helpers
  // -----------------------------------------------------------------

  function _cfg() {
    return (Config.NOTIFICATION_CHANNELS && Config.NOTIFICATION_CHANNELS.TELEGRAM) || {};
  }

  function _isEnabled() {
    if (!Config.FEATURES || !Config.FEATURES.TELEGRAM) return false;
    return !!_getToken();
  }

  function _getToken() {
    try {
      return PropertiesService.getScriptProperties().getProperty(PROP_TOKEN) || '';
    } catch (_e) {
      return '';
    }
  }

  /**
   * One-shot helper to persist the bot token.
   *
   * `token`: string received from @BotFather (e.g. "1234567890:AA…").
   * Returns { ok: true, tokenPreview: '1234…:AA…', botName?: '…' }.
   *
   * Does a lightweight `getMe` roundtrip to validate the token before
   * persisting. Refuses to overwrite an existing token with an empty
   * value (use `setupTelegramBot('')` explicitly to clear).
   */
  function setupTelegramBot(token) {
    const props = PropertiesService.getScriptProperties();
    if (token === '' || token === null) {
      props.deleteProperty(PROP_TOKEN);
      return { ok: true, cleared: true };
    }
    if (typeof token !== 'string' || token.indexOf(':') < 0) {
      throw ValidationError('Telegram bot token looks malformed. Expected the "<numeric>:<secret>" form from @BotFather.');
    }
    const res = HttpClient.post(API_BASE + token + '/getMe', {}, {
      contentType: 'application/json',
    });
    if (!res.ok || !res.json || !res.json.ok) {
      const desc = res.json && res.json.description
        ? res.json.description
        : ('HTTP ' + res.status);
      throw ValidationError('Telegram token rejected: ' + desc);
    }
    props.setProperty(PROP_TOKEN, token);
    const botName = res.json.result && res.json.result.username
      ? '@' + res.json.result.username
      : (res.json.result && res.json.result.first_name) || '';
    console.log('setupTelegramBot: token verified for ' + botName);
    return {
      ok: true,
      tokenPreview: token.substring(0, 4) + '…' + token.substring(token.length - 4),
      botName: botName,
    };
  }

  // -----------------------------------------------------------------
  // Bot API low-level
  // -----------------------------------------------------------------

  function _apiCall(method, payload) {
    if (!_isEnabled()) {
      const err = new Error('Telegram is not enabled or the bot token is missing.');
      err.code = 'TELEGRAM_DISABLED';
      throw err;
    }
    const url = API_BASE + _getToken() + '/' + method;
    return HttpClient.post(url, payload || {}, {
      contentType: 'application/json',
    });
  }

  /**
   * Send a single message. Returns { ok, retryable, error, response }.
   * NEVER throws on API-level errors — the caller (worker OR inbound
   * handler) decides whether to retry vs. flip to failed.
   */
  function _sendMessage(chatId, text, opts) {
    opts = opts || {};
    const payload = {
      chat_id: chatId,
      text: text,
      parse_mode: opts.parseMode || 'HTML',
      disable_web_page_preview: opts.disablePreview !== false,
      disable_notification: opts.silent === true,
    };
    let res;
    try {
      res = _apiCall('sendMessage', payload);
    } catch (e) {
      return { ok: false, retryable: false, error: e.message, response: null };
    }
    if (res.ok && res.json && res.json.ok) {
      return { ok: true, retryable: false, error: '', response: res };
    }
    const desc = (res.json && res.json.description) || ('HTTP ' + res.status);
    const retryAfter = res.json && res.json.parameters && res.json.parameters.retry_after;
    const retryable = res.status === 429 || (res.status >= 500 && res.status < 600) || res.status === 0;
    return {
      ok: false,
      retryable: retryable,
      error: desc,
      retryAfterSeconds: retryAfter || 0,
      response: res,
    };
  }

  // -----------------------------------------------------------------
  // Notification body formatter
  // -----------------------------------------------------------------

  /**
   * Deep-link back into the web app. Cached across the invocation.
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

  function _absoluteLinkFor(hashLink) {
    const base = _webAppUrl();
    if (!hashLink) return base;
    if (String(hashLink).indexOf('#') === 0) return base + hashLink;
    return base + '#' + hashLink;
  }

  /**
   * Telegram supports a narrow HTML subset: <b>, <i>, <u>, <s>, <a>,
   * <code>, <pre>. No <br />, no inline styles. Line breaks are '\n'.
   */
  function _escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function _renderMessage(notif) {
    const title = _escapeHtml(notif.title || '');
    const body = _escapeHtml(notif.body || '');
    const category = _escapeHtml(String(notif.category || ''));
    const link = _absoluteLinkFor(notif.link);
    const parts = [];
    if (category) parts.push('<i>' + category + '</i>');
    if (title) parts.push('<b>' + title + '</b>');
    if (body) parts.push(body);
    if (link) parts.push('<a href="' + link + '">Open in ERP</a>');
    return parts.join('\n\n');
  }

  // -----------------------------------------------------------------
  // Public: send single (used by NotificationChannelsController.testSend)
  // -----------------------------------------------------------------

  function sendTest(userId, ctx) {
    if (!_isEnabled()) {
      throw ValidationError('Telegram is not enabled on this deployment.');
    }
    const binding = UserNotificationChannelRepository.findByUserAndChannel(
      userId, NOTIFICATION_CHANNEL.TELEGRAM);
    if (!binding || binding.status !== NOTIFICATION_CHANNEL_LINK_STATUS.ACTIVE) {
      throw ValidationError('This user has no active Telegram binding.');
    }
    const text = [
      '<i>System</i>',
      '',
      '<b>Test message</b>',
      '',
      'Your Telegram delivery is working. You can silence categories in the Preferences page.',
    ].join('\n');
    const res = _sendMessage(binding.identifier, text, { silent: true });
    if (!res.ok) {
      throw ValidationError('Telegram test send failed: ' + res.error);
    }
    UserNotificationChannelRepository.update(binding.id, {
      lastSendAt: DateUtil.nowIso(),
      lastError: '',
    }, ctx || { userId: 'system' });
    return { ok: true };
  }

  // -----------------------------------------------------------------
  // Outbound worker
  // -----------------------------------------------------------------

  function processTelegramQueue() {
    if (!_isEnabled()) {
      return { checked: 0, sent: 0, failed: 0, skipped: 0, disabled: true };
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30 * 1000)) {
      console.log('processTelegramQueue: another worker is running, skipping');
      return { checked: 0, sent: 0, failed: 0, skipped: 0, locked: true };
    }
    try {
      return _processTelegramQueueLocked();
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* ignore */ }
    }
  }

  function _processTelegramQueueLocked() {
    const cfg = _cfg();
    const summary = { checked: 0, sent: 0, failed: 0, skipped: 0 };
    const maxAttempts = cfg.MAX_ATTEMPTS || 5;
    const maxPerRun = cfg.MAX_PER_RUN || 30;
    const retryBase = cfg.RETRY_BASE_DELAY_MS || 1000;

    const pending = NotificationRepository.findAll().filter(function (n) {
      return String(n.telegramStatus || '').toLowerCase() === NOTIFICATION_CHANNEL_STATUS.PENDING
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
        n.userId, NOTIFICATION_CHANNEL.TELEGRAM);
      if (!binding || binding.status !== NOTIFICATION_CHANNEL_LINK_STATUS.ACTIVE || !binding.identifier) {
        NotificationRepository.update(n.id, {
          telegramStatus: NOTIFICATION_CHANNEL_STATUS.FAILED,
          telegramError: 'no active telegram binding for user',
          telegramAttempts: (Number(n.telegramAttempts) || 0) + 1,
        }, workerCtx);
        summary.skipped++;
        return;
      }

      // Simple per-loop pacing — Telegram allows 30 msg/sec globally,
      // so a base delay of 100 ms between sends keeps us well below
      // the ceiling without blowing the 6-min execution budget.
      if (index > 0) HttpClient.sleep(120);

      const attempts = (Number(n.telegramAttempts) || 0) + 1;
      const text = _renderMessage(n);
      const result = _sendMessage(binding.identifier, text);

      if (result.ok) {
        NotificationRepository.update(n.id, {
          telegramStatus: NOTIFICATION_CHANNEL_STATUS.SENT,
          telegramSentAt: nowIso,
          telegramAttempts: attempts,
          telegramError: '',
        }, workerCtx);
        UserNotificationChannelRepository.update(binding.id, {
          lastSendAt: nowIso,
          lastError: '',
        }, workerCtx);
        _auditSend(n, binding, true, '', workerCtx);
        summary.sent++;
        return;
      }

      const isTerminal = !result.retryable || attempts >= maxAttempts;
      NotificationRepository.update(n.id, {
        telegramStatus: isTerminal
          ? NOTIFICATION_CHANNEL_STATUS.FAILED
          : NOTIFICATION_CHANNEL_STATUS.PENDING,
        telegramAttempts: attempts,
        telegramError: String(result.error || '').substring(0, 250),
      }, workerCtx);
      UserNotificationChannelRepository.update(binding.id, {
        lastError: String(result.error || '').substring(0, 250),
      }, workerCtx);
      if (isTerminal) _auditSend(n, binding, false, result.error, workerCtx);
      summary.failed++;

      // Respect Telegram's rate-limit hint if provided (429 body).
      if (result.retryAfterSeconds) {
        HttpClient.sleep(Math.min(retryBase * 5, result.retryAfterSeconds * 1000));
      }
    });

    console.log('processTelegramQueue: ' + JSON.stringify(summary));
    return summary;
  }

  function _auditSend(notif, binding, ok, error, ctx) {
    try {
      AuditService.log({
        action: AUDIT_ACTION.SEND,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: notif.id,
        newValue: {
          channel: NOTIFICATION_CHANNEL.TELEGRAM,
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
  // Inbound long-poll
  // -----------------------------------------------------------------

  function pollTelegramUpdates() {
    if (!_isEnabled()) {
      return { checked: 0, processed: 0, disabled: true };
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30 * 1000)) {
      console.log('pollTelegramUpdates: another poller is running, skipping');
      return { checked: 0, processed: 0, locked: true };
    }
    try {
      return _pollTelegramUpdatesLocked();
    } finally {
      try { lock.releaseLock(); } catch (_e) { /* ignore */ }
    }
  }

  function _pollTelegramUpdatesLocked() {
    const cfg = _cfg();
    const props = PropertiesService.getScriptProperties();
    const lastId = Number(props.getProperty(PROP_LAST_UPDATE_ID) || 0);
    const payload = {
      offset: lastId ? lastId + 1 : undefined,
      limit: cfg.POLL_LIMIT || 100,
      timeout: cfg.POLL_TIMEOUT_SECONDS || 0,
      allowed_updates: ['message'],
    };
    let res;
    try {
      res = _apiCall('getUpdates', payload);
    } catch (e) {
      console.warn('pollTelegramUpdates: transport failure: ' + e.message);
      return { checked: 0, processed: 0, error: e.message };
    }
    if (!res.ok || !res.json || !res.json.ok) {
      const desc = (res.json && res.json.description) || ('HTTP ' + res.status);
      console.warn('pollTelegramUpdates: API error: ' + desc);
      return { checked: 0, processed: 0, error: desc };
    }
    const updates = res.json.result || [];
    let processed = 0;
    let maxId = lastId;
    updates.forEach(function (u) {
      if (u.update_id > maxId) maxId = u.update_id;
      try {
        if (_handleUpdate(u)) processed++;
      } catch (e) {
        console.warn('pollTelegramUpdates: handler failed: ' + e.message);
      }
    });
    if (maxId > lastId) {
      props.setProperty(PROP_LAST_UPDATE_ID, String(maxId));
    }
    if (updates.length) {
      console.log('pollTelegramUpdates: checked=' + updates.length + ' processed=' + processed);
    }
    return { checked: updates.length, processed: processed, lastUpdateId: maxId };
  }

  /**
   * Handle a single inbound update. Only `message` updates are
   * requested via `allowed_updates`. Returns true if the update
   * matched a known command (for observability).
   */
  function _handleUpdate(update) {
    const msg = update && update.message;
    if (!msg || !msg.text || !msg.chat) return false;
    const chatId = msg.chat.id;
    const text = String(msg.text).trim();
    const authorCtx = {
      userId: 'system.telegram',
      userEmail: 'system.telegram',
    };

    if (text === '/start' || text === '/start@' + (msg.from && msg.from.username || '')) {
      const bound = UserNotificationChannelRepository.findByTelegramChatId(chatId);
      if (bound) {
        _sendMessage(chatId, [
          '<b>Already linked</b>',
          '',
          'This chat is connected to your ERP account. You will receive notifications here.',
          '',
          HELP_TEXT,
        ].join('\n'));
      } else {
        _sendMessage(chatId, [
          '<b>Welcome to ' + _escapeHtml(Config.COMPANY_NAME) + ' ERP</b>',
          '',
          'To receive notifications here, generate a 6-digit link code in the ERP Preferences page and reply with:',
          '',
          '<code>/link 123456</code>',
          '',
          HELP_TEXT,
        ].join('\n'));
      }
      return true;
    }

    if (text === '/help' || text.indexOf('/help') === 0) {
      _sendMessage(chatId, HELP_TEXT);
      return true;
    }

    if (text.indexOf('/link') === 0) {
      const parts = text.split(/\s+/);
      const code = parts[1] || '';
      return _handleLink(chatId, msg, code, authorCtx);
    }

    if (text === '/unlink' || text.indexOf('/unlink') === 0) {
      return _handleUnlink(chatId, msg, authorCtx);
    }

    // Unknown command → nudge toward /help. Keep it quiet if the
    // sender is not linked (avoids becoming a spam target).
    const known = UserNotificationChannelRepository.findByTelegramChatId(chatId);
    if (known) {
      _sendMessage(chatId, 'Unknown command. Reply /help for the list.');
    }
    return false;
  }

  function _handleLink(chatId, msg, code, ctx) {
    if (!code || !/^\d{6}$/.test(code)) {
      _sendMessage(chatId, [
        '<b>Invalid code</b>',
        '',
        'Link codes are 6 digits. Generate one on the ERP Preferences page.',
      ].join('\n'));
      return true;
    }
    const binding = UserNotificationChannelRepository.findByPendingCode(code);
    if (!binding) {
      _sendMessage(chatId, [
        '<b>Code not recognised or expired</b>',
        '',
        'Generate a new one on the ERP Preferences page and try again within ' +
          ((_cfg().LINK_CODE_TTL_MINUTES || 15)) + ' minutes.',
      ].join('\n'));
      return true;
    }
    const nowIso = DateUtil.nowIso();
    const displayName = _describeFrom(msg);
    UserNotificationChannelRepository.update(binding.id, {
      identifier: String(chatId),
      displayName: displayName,
      verificationCode: '',
      verificationExpiresAt: '',
      status: NOTIFICATION_CHANNEL_LINK_STATUS.ACTIVE,
      verifiedAt: nowIso,
      lastError: '',
    }, ctx);
    try {
      AuditService.log({
        action: AUDIT_ACTION.LINK,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: binding.id,
        newValue: {
          channel: NOTIFICATION_CHANNEL.TELEGRAM,
          userId: binding.userId,
          identifier: String(chatId),
          displayName: displayName,
        },
      }, ctx);
    } catch (_e) { /* ignore audit failure */ }
    _sendMessage(chatId, [
      '<b>Linked successfully</b>',
      '',
      'Your ERP account is now connected to this chat. Notifications you have opted into will arrive here.',
      '',
      'Reply /unlink at any time to disconnect.',
    ].join('\n'));
    return true;
  }

  function _handleUnlink(chatId, msg, ctx) {
    const binding = UserNotificationChannelRepository.findByTelegramChatId(chatId);
    if (!binding) {
      _sendMessage(chatId, 'This chat is not linked to any ERP account.');
      return true;
    }
    UserNotificationChannelRepository.update(binding.id, {
      status: NOTIFICATION_CHANNEL_LINK_STATUS.DISABLED,
      identifier: '',
      verifiedAt: '',
      lastError: 'unlinked by user via Telegram',
    }, ctx);
    try {
      AuditService.log({
        action: AUDIT_ACTION.UNLINK,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: binding.id,
        oldValue: { identifier: String(chatId) },
        newValue: { channel: NOTIFICATION_CHANNEL.TELEGRAM, userId: binding.userId },
      }, ctx);
    } catch (_e) { /* ignore audit failure */ }
    _sendMessage(chatId, [
      '<b>Unlinked</b>',
      '',
      'This chat will no longer receive ERP notifications. Re-link any time via the Preferences page.',
    ].join('\n'));
    return true;
  }

  function _describeFrom(msg) {
    const from = msg && msg.from;
    if (!from) return '';
    if (from.username) return '@' + from.username;
    const first = from.first_name || '';
    const last = from.last_name || '';
    return (first + ' ' + last).trim();
  }

  // -----------------------------------------------------------------
  // Link-code issuance (called by NotificationChannelsController)
  // -----------------------------------------------------------------

  function generateLinkCode(userId, ctx) {
    if (!_isEnabled()) {
      throw ValidationError('Telegram is not enabled on this deployment. Contact your administrator.');
    }
    const cfg = _cfg();
    const ttlMinutes = cfg.LINK_CODE_TTL_MINUTES || 15;
    const code = _sixDigitCode();
    const expiresAt = new Date(Date.now() + ttlMinutes * 60000).toISOString();
    const updated = UserNotificationChannelRepository.upsert(userId, NOTIFICATION_CHANNEL.TELEGRAM, {
      identifier: '',
      displayName: '',
      verificationCode: code,
      verificationExpiresAt: expiresAt,
      status: NOTIFICATION_CHANNEL_LINK_STATUS.PENDING,
      verifiedAt: '',
      lastError: '',
    }, ctx);
    try {
      AuditService.log({
        action: AUDIT_ACTION.LINK,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: updated.id,
        newValue: {
          channel: NOTIFICATION_CHANNEL.TELEGRAM,
          userId: userId,
          status: 'code_issued',
          ttlMinutes: ttlMinutes,
        },
      }, ctx);
    } catch (_e) { /* ignore */ }
    return {
      code: code,
      expiresAt: expiresAt,
      ttlMinutes: ttlMinutes,
    };
  }

  function unlink(userId, ctx) {
    const binding = UserNotificationChannelRepository.findByUserAndChannel(
      userId, NOTIFICATION_CHANNEL.TELEGRAM);
    if (!binding) return { ok: true, alreadyUnlinked: true };
    const oldIdentifier = binding.identifier;
    UserNotificationChannelRepository.update(binding.id, {
      status: NOTIFICATION_CHANNEL_LINK_STATUS.DISABLED,
      identifier: '',
      verificationCode: '',
      verificationExpiresAt: '',
      verifiedAt: '',
      lastError: 'unlinked by user',
    }, ctx);
    try {
      AuditService.log({
        action: AUDIT_ACTION.UNLINK,
        module: AUDIT_MODULE.NOTIFICATION_CHANNEL,
        entityId: binding.id,
        oldValue: { identifier: oldIdentifier },
        newValue: { channel: NOTIFICATION_CHANNEL.TELEGRAM, userId: userId },
      }, ctx);
    } catch (_e) { /* ignore */ }
    // Best-effort courtesy notice to the chat.
    if (oldIdentifier) {
      try {
        _sendMessage(oldIdentifier, [
          '<b>Unlinked from ERP</b>',
          '',
          'Someone unlinked your ERP account from this chat.',
          'You can re-link at any time via the Preferences page.',
        ].join('\n'));
      } catch (_e) { /* ignore */ }
    }
    return { ok: true };
  }

  function _sixDigitCode() {
    const n = Math.floor(Math.random() * 900000) + 100000;
    return String(n);
  }

  // -----------------------------------------------------------------
  // Exports
  // -----------------------------------------------------------------

  return {
    setupTelegramBot: setupTelegramBot,
    generateLinkCode: generateLinkCode,
    unlink: unlink,
    sendTest: sendTest,
    processTelegramQueue: processTelegramQueue,
    pollTelegramUpdates: pollTelegramUpdates,
    isEnabled: _isEnabled,
    // exposed for tests / diagnostics only
    _sendMessage: _sendMessage,
    _handleUpdate: _handleUpdate,
  };
})();

// ---------------------------------------------------------------------------
// Top-level wrappers exposed to the Apps Script "Run" dropdown + used by
// time-based triggers.
// ---------------------------------------------------------------------------

function processTelegramQueue() {
  RequestCache.begin();
  return TelegramService.processTelegramQueue();
}

function pollTelegramUpdates() {
  RequestCache.begin();
  return TelegramService.pollTelegramUpdates();
}

function setupTelegramBot(token) {
  return TelegramService.setupTelegramBot(token);
}
