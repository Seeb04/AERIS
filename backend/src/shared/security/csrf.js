import crypto from 'node:crypto';

import { env } from '../../config/env.js';
import { AppError } from '../errors/app-error.js';

export const CSRF_COOKIE = 'aeris_csrf';

function sameValue(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

export function issueCsrfToken(request, response) {
  // One token per session: rotating it on every GET breaks concurrent requests
  // that fetched their token before the last rotation.
  const token =
    request.session?.csrfToken ?? crypto.randomBytes(24).toString('hex');
  if (request.session && !request.session.csrfToken) {
    request.session.csrfToken = token;
  }
  response.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  });
  return token;
}

export function csrfProtection(request, response, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    return next();
  }
  const cookieToken = request.cookies?.[CSRF_COOKIE];
  const headerToken = request.get('x-csrf-token');
  if (!cookieToken || !headerToken || !sameValue(cookieToken, headerToken)) {
    return next(new AppError('CSRF_INVALID', 'CSRF token is missing or invalid', 403));
  }
  return next();
}
