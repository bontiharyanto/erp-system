/**
 * NotificationChannelsService — thin aggregator over
 * TelegramService + GoogleChatService for the RPC surface hit by
 * the Preferences page.
 *
 * The Preferences page needs a single "give me my channel state"
 * call rather than N per-channel calls, so this service normalises
 * both bindings into a uniform shape and reports feature-flag
 * availability so the UI can render the right guidance.
 */

const NotificationChannelsService = (function () {

  /**
   * `channels.getStatus` payload → response.
   *
   *   {
   *     features: { telegram, chat },     // feature-flag on/off
   *     telegram: {
   *       enabled,                        // Config.FEATURES.TELEGRAM
   *       bindingStatus: 'None' | 'Pending' | 'Active' | 'Disabled',
   *       displayName,                    // '@handle' once linked
   *       verifiedAt,
   *       hasPendingCode,                 // there's an unexpired code
   *       codeExpiresAt,
   *       botUsername,                    // for the deep-link `t.me/…`
   *     },
   *     chat: {
   *       enabled,
   *       bindingStatus,
   *       displayName,
   *       identifierPreview,              // last 24 chars of URL
   *       verifiedAt,
   *     },
   *   }
   */
  function getStatus(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'read');
    const tgOn = !!(Config.FEATURES && Config.FEATURES.TELEGRAM)
      && TelegramService.isEnabled();
    const chatOn = !!(Config.FEATURES && Config.FEATURES.GOOGLE_CHAT);

    const tgBinding = UserNotificationChannelRepository.findByUserAndChannel(
      ctx.userId, NOTIFICATION_CHANNEL.TELEGRAM);
    const chatBinding = UserNotificationChannelRepository.findByUserAndChannel(
      ctx.userId, NOTIFICATION_CHANNEL.CHAT);

    return Response.ok({
      features: {
        telegram: tgOn,
        chat: chatOn,
      },
      telegram: _tgStatus(tgBinding),
      chat: _chatStatus(chatBinding),
    });
  }

  function _tgStatus(b) {
    if (!b) {
      return { bindingStatus: 'None', displayName: '', verifiedAt: '', hasPendingCode: false };
    }
    const nowIso = DateUtil.nowIso();
    const codeStillValid = !!(b.verificationCode
      && b.verificationExpiresAt
      && String(b.verificationExpiresAt) > nowIso);
    return {
      bindingStatus: b.status || 'None',
      displayName: b.displayName || '',
      verifiedAt: b.verifiedAt || '',
      hasPendingCode: codeStillValid,
      codeExpiresAt: codeStillValid ? b.verificationExpiresAt : '',
      lastSendAt: b.lastSendAt || '',
      lastError: b.lastError || '',
    };
  }

  function _chatStatus(b) {
    if (!b) {
      return { bindingStatus: 'None', displayName: '', identifierPreview: '', verifiedAt: '' };
    }
    return {
      bindingStatus: b.status || 'None',
      displayName: b.displayName || '',
      identifierPreview: _shortUrl(b.identifier || ''),
      verifiedAt: b.verifiedAt || '',
      lastSendAt: b.lastSendAt || '',
      lastError: b.lastError || '',
    };
  }

  function _shortUrl(url) {
    if (!url) return '';
    if (url.length <= 32) return url;
    return url.substring(0, 24) + '…' + url.substring(url.length - 8);
  }

  // -----------------------------------------------------------------
  // Telegram flow
  // -----------------------------------------------------------------

  function generateTelegramLinkCode(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'update');
    const result = TelegramService.generateLinkCode(ctx.userId, ctx);
    return Response.ok(result);
  }

  function unlinkTelegram(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'update');
    const result = TelegramService.unlink(ctx.userId, ctx);
    return Response.ok(result);
  }

  function testTelegram(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'update');
    const result = TelegramService.sendTest(ctx.userId, ctx);
    return Response.ok(result);
  }

  // -----------------------------------------------------------------
  // Google Chat flow
  // -----------------------------------------------------------------

  function bindChat(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'update');
    const url = payload && payload.webhookUrl;
    const displayName = payload && payload.displayName;
    const updated = GoogleChatService.bindWebhook(ctx.userId, url, displayName, ctx);
    return Response.ok({
      bindingStatus: updated.status,
      displayName: updated.displayName,
      identifierPreview: _shortUrl(updated.identifier || ''),
    });
  }

  function unlinkChat(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'update');
    const result = GoogleChatService.unlink(ctx.userId, ctx);
    return Response.ok(result);
  }

  function testChat(payload, ctx) {
    if (!ctx || !ctx.userId) throw PermissionError('channels', 'update');
    const result = GoogleChatService.sendTest(ctx.userId, ctx);
    return Response.ok(result);
  }

  return {
    getStatus: getStatus,
    generateTelegramLinkCode: generateTelegramLinkCode,
    unlinkTelegram: unlinkTelegram,
    testTelegram: testTelegram,
    bindChat: bindChat,
    unlinkChat: unlinkChat,
    testChat: testChat,
  };
})();
