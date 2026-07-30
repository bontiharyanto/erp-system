/**
 * NotificationChannelsController — RPC surface for Phase 3g external
 * delivery channels (Telegram + Google Chat).
 *
 * Routes:
 *   channels.getStatus                 → { features, telegram, chat }
 *   channels.telegram.generateCode     → { code, expiresAt, ttlMinutes }
 *   channels.telegram.unlink           → { ok }
 *   channels.telegram.test             → { ok }
 *   channels.chat.bind                 → { bindingStatus, displayName, identifierPreview }
 *   channels.chat.unlink               → { ok }
 *   channels.chat.test                 → { ok }
 *
 * Every route is session-guarded — the service layer enforces
 * `ctx.userId` via `PermissionError('channels', …)`. No admin-scoped
 * routes exist yet; per-user bindings only.
 */

(function () {
  registerRoute('channels.getStatus', function (payload, ctx) {
    return NotificationChannelsService.getStatus(payload || {}, ctx);
  });

  registerRoute('channels.telegram.generateCode', function (payload, ctx) {
    return NotificationChannelsService.generateTelegramLinkCode(payload || {}, ctx);
  });

  registerRoute('channels.telegram.unlink', function (payload, ctx) {
    return NotificationChannelsService.unlinkTelegram(payload || {}, ctx);
  });

  registerRoute('channels.telegram.test', function (payload, ctx) {
    return NotificationChannelsService.testTelegram(payload || {}, ctx);
  });

  registerRoute('channels.chat.bind', function (payload, ctx) {
    return NotificationChannelsService.bindChat(payload || {}, ctx);
  });

  registerRoute('channels.chat.unlink', function (payload, ctx) {
    return NotificationChannelsService.unlinkChat(payload || {}, ctx);
  });

  registerRoute('channels.chat.test', function (payload, ctx) {
    return NotificationChannelsService.testChat(payload || {}, ctx);
  });
})();
