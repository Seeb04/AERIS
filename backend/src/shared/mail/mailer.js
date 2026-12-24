import nodemailer from 'nodemailer';

import { env } from '../../config/env.js';

function defaultTransportFactory(config) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

export function createMailer(config = {}, transportFactory = defaultTransportFactory) {
  const enabled = Boolean(config.host && config.user && config.pass);
  const transport = enabled
    ? transportFactory({
        host: config.host,
        port: config.port ?? 587,
        user: config.user,
        pass: config.pass,
      })
    : null;
  const from = config.from ?? 'AERIS MRO <no-reply@aeris.test>';

  return {
    enabled,
    async sendMail({ to, subject, text, html }) {
      if (!enabled) {
        console.log(`[mail] skipped "${subject}" to ${to}: MAIL_* is not configured`);
        return { skipped: true };
      }
      try {
        const info = await transport.sendMail({ from, to, subject, text, html });
        return { messageId: info?.messageId ?? null };
      } catch (error) {
        console.error(`[mail] failed "${subject}" to ${to}: ${error.message}`);
        return { error: error.message };
      }
    },
  };
}

export function mailerFromEnv(config = env) {
  return createMailer({
    host: config.MAIL_HOST,
    port: config.MAIL_PORT,
    user: config.MAIL_USER,
    pass: config.MAIL_PASS,
    from: config.MAIL_FROM,
  });
}

export const mailer = mailerFromEnv();
