/**
 * Notification RPC surface (Phase 1f-β1).
 *
 * Routes:
 *   notification.list         → { rows[], unreadCount, total }
 *                               Filters: { unread?, since?, limit? }
 *   notification.unreadCount  → { count } — cheap poll for the bell badge
 *   notification.markRead     → { marked } — accepts { id } or { ids: [] }
 *   notification.markAllRead  → { marked } — every unread row for the caller
 *
 * All routes are scoped to `ctx.userId`. A user cannot see or mutate
 * anyone else's rows (enforced in NotificationService).
 */

(function () {
  registerRoute('notification.list', function (payload, ctx) {
    return NotificationService.list(payload, ctx);
  });

  registerRoute('notification.unreadCount', function (payload, ctx) {
    return NotificationService.unreadCount(payload, ctx);
  });

  registerRoute('notification.markRead', function (payload, ctx) {
    return NotificationService.markRead(payload, ctx);
  });

  registerRoute('notification.markAllRead', function (payload, ctx) {
    return NotificationService.markAllRead(payload, ctx);
  });
})();
