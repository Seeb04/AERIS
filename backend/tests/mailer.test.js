import { describe, expect, it, vi } from 'vitest';

import { createMailer } from '../src/shared/mail/mailer.js';
import {
  accountApprovedEmail,
  passwordResetEmail,
  roleRequestEmail,
  verificationEmail,
} from '../src/shared/mail/templates.js';
import { hashToken, isExpired, issueToken, matchesToken } from '../src/shared/mail/tokens.js';

describe('mailer', () => {
  it('sends through the transport when configured', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'm1' });
    const factory = vi.fn(() => ({ sendMail }));
    const mailer = createMailer(
      { host: 'smtp', port: 587, user: 'u', pass: 'p', from: 'AERIS <a@b.test>' },
      factory,
    );

    const result = await mailer.sendMail({ to: 'x@y.test', subject: 'S', text: 'T' });

    expect(result).toEqual({ messageId: 'm1' });
    expect(factory).toHaveBeenCalledWith({ host: 'smtp', port: 587, user: 'u', pass: 'p' });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ from: 'AERIS <a@b.test>', to: 'x@y.test', subject: 'S' }),
    );
  });

  it('skips when not configured', async () => {
    const factory = vi.fn();
    const mailer = createMailer({}, factory);

    expect(mailer.enabled).toBe(false);
    expect(await mailer.sendMail({ to: 'x@y.test', subject: 'S' })).toEqual({
      skipped: true,
    });
    expect(factory).not.toHaveBeenCalled();
  });

  it('returns a send error instead of throwing', async () => {
    const mailer = createMailer({ host: 'smtp', user: 'u', pass: 'p' }, () => ({
      sendMail: async () => {
        throw new Error('smtp down');
      },
    }));

    expect(await mailer.sendMail({ to: 'x@y.test', subject: 'S' })).toEqual({
      error: 'smtp down',
    });
  });
});

describe('mail templates', () => {
  const link = 'https://app.test/verify-email?token=abc';

  it('includes the link and escapes the name', () => {
    const mail = verificationEmail({ name: '<Haseeb>', link });

    expect(mail.subject).toMatch(/AERIS/);
    expect(mail.text).toContain(link);
    expect(mail.html).toContain('&lt;Haseeb&gt;');
    expect(mail.html).not.toContain('<Haseeb>');
  });

  it('builds role decision mails', () => {
    const approved = roleRequestEmail({
      name: 'A',
      role: 'MRO Manager',
      approved: true,
      loginUrl: 'https://app.test/login',
    });
    const declined = roleRequestEmail({
      name: 'A',
      role: 'MRO Manager',
      approved: false,
      loginUrl: 'https://app.test/login',
    });
    expect(approved.subject).toMatch(/approved/);
    expect(approved.text).toContain('MRO Manager');
    expect(declined.subject).toMatch(/declined/);
    expect(declined.text).toContain('unchanged');
  });

  it('builds reset and approval mails', () => {
    expect(passwordResetEmail({ name: 'A', link: 'https://app.test/reset' }).text).toContain(
      'https://app.test/reset',
    );
    expect(
      accountApprovedEmail({
        name: 'A',
        role: 'Technician',
        loginUrl: 'https://app.test/login',
      }).text,
    ).toContain('https://app.test/login');
  });
});

describe('mail tokens', () => {
  it('issues unique tokens and matches only their hash', () => {
    const first = issueToken();
    const second = issueToken();

    expect(first.token).not.toBe(second.token);
    expect(first.hash).toBe(hashToken(first.token));
    expect(matchesToken(first.hash, first.token)).toBe(true);
    expect(matchesToken(first.hash, second.token)).toBe(false);
    expect(matchesToken(null, first.token)).toBe(false);
  });

  it('knows expired dates', () => {
    expect(isExpired(new Date(Date.now() - 1000))).toBe(true);
    expect(isExpired(new Date(Date.now() + 100000))).toBe(false);
    expect(isExpired(null)).toBe(true);
  });
});
