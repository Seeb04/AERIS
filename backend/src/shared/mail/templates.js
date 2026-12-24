function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function layout({ title, intro, link, linkLabel, footer }) {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f2f2f0;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e5e5e0;border-radius:10px">
      <tr><td style="padding:26px 30px 6px">
        <div style="font-size:15px;font-weight:700;letter-spacing:2px;color:#18181b">AERIS</div>
        <div style="font-size:11px;letter-spacing:1px;color:#6b6b73;text-transform:uppercase">MRO Management</div>
      </td></tr>
      <tr><td style="padding:16px 30px 4px">
        <h1 style="margin:0 0 10px;font-size:20px;color:#18181b">${escapeHtml(title)}</h1>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#3f3f46">${intro}</p>
        <p style="margin:0 0 22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#ff6b2c;color:#1b1b1f;text-decoration:none;font-weight:700;font-size:13px;padding:11px 18px;border-radius:7px">${escapeHtml(linkLabel)}</a></p>
        <p style="margin:0 0 8px;font-size:12px;color:#6b6b73">If the button does not work, open this link:</p>
        <p style="margin:0 0 22px;font-size:12px;word-break:break-all"><a href="${escapeHtml(link)}" style="color:#c24f17">${escapeHtml(link)}</a></p>
        <p style="margin:0 0 24px;font-size:12px;color:#8a8a92">${footer}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

export function verificationEmail({ name, link }) {
  const subject = 'AERIS: verify your email';
  const text = `Hi ${name},\n\nConfirm your AERIS account by opening this link:\n${link}\n\nThe link expires in 24 hours. If you did not sign up, ignore this email.\n`;
  const html = layout({
    title: 'Verify your email',
    intro: `Hi ${escapeHtml(name)}, confirm your AERIS account with the button below.`,
    link,
    linkLabel: 'Verify email',
    footer: 'The link expires in 24 hours. If you did not sign up, ignore this email.',
  });
  return { subject, text, html };
}

export function passwordResetEmail({ name, link }) {
  const subject = 'AERIS: reset your password';
  const text = `Hi ${name},\n\nReset your AERIS password with this link:\n${link}\n\nThe link expires in 1 hour. If you did not ask for this, ignore this email.\n`;
  const html = layout({
    title: 'Reset your password',
    intro: `Hi ${escapeHtml(name)}, use the button below to choose a new password.`,
    link,
    linkLabel: 'Reset password',
    footer: 'The link expires in 1 hour. If you did not ask for this, ignore this email.',
  });
  return { subject, text, html };
}

export function accountApprovedEmail({ name, role, loginUrl }) {
  const subject = 'AERIS: your account is approved';
  const text = `Hi ${name},\n\nYour AERIS account has been approved with the role ${role}.\nSign in here: ${loginUrl}\n`;
  const html = layout({
    title: 'Your account is approved',
    intro: `Hi ${escapeHtml(name)}, your AERIS account is active with the role <strong>${escapeHtml(role)}</strong>.`,
    link: loginUrl,
    linkLabel: 'Sign in',
    footer: 'If you did not expect this, contact your administrator.',
  });
  return { subject, text, html };
}

export function roleRequestEmail({ name, role, approved, loginUrl }) {
  const subject = approved
    ? 'AERIS: your role request was approved'
    : 'AERIS: your role request was declined';
  const text = approved
    ? `Hi ${name},\n\nAn administrator approved your request. Your AERIS role is now ${role}.\nSign in here: ${loginUrl}\n`
    : `Hi ${name},\n\nAn administrator declined your request to change your AERIS role to ${role}. Your role is unchanged.\nOpen AERIS here: ${loginUrl}\n`;
  const html = layout({
    title: subject.replace('AERIS: ', ''),
    intro: approved
      ? `Hi ${escapeHtml(name)}, an administrator approved your request. Your AERIS role is now <strong>${escapeHtml(role)}</strong>.`
      : `Hi ${escapeHtml(name)}, an administrator declined your request to change your role to <strong>${escapeHtml(role)}</strong>. Your role is unchanged.`,
    link: loginUrl,
    linkLabel: approved ? 'Sign in' : 'Open AERIS',
    footer: 'If you have questions about this decision, contact your administrator.',
  });
  return { subject, text, html };
}

export function emailChangeEmail({ name, newEmail, link }) {
  const subject = 'AERIS: confirm your new email';
  const text = `Hi ${name},\n\nConfirm ${newEmail} as the new email for your AERIS account:\n${link}\n\nThe link expires in 24 hours. If you did not ask for this, ignore this email and your address stays unchanged.\n`;
  const html = layout({
    title: 'Confirm your new email',
    intro: `Hi ${escapeHtml(name)}, use the button below to make <strong>${escapeHtml(newEmail)}</strong> the email on your AERIS account.`,
    link,
    linkLabel: 'Confirm new email',
    footer:
      'The link expires in 24 hours. If you did not ask for this, ignore this email and your address stays unchanged.',
  });
  return { subject, text, html };
}
