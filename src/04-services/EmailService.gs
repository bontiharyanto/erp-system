/**
 * Minimal email sender used by AuthService for password-reset flows.
 *
 * Uses MailApp so the outbound quota is 100/day for consumer Gmail and
 * 1500/day for Google Workspace. That's plenty for reset emails at the
 * expected scale (< 50 users).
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

  return {
    sendPasswordReset: sendPasswordReset,
    sendPasswordChangedNotice: sendPasswordChangedNotice,
  };
})();
