import session from 'express-session';

import { env } from './env.js';

export const SESSION_COOKIE = 'aeris.sid';
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export function buildSessionMiddleware(store) {
  return session({
    name: SESSION_COOKIE,
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    store,
    cookie: {
      httpOnly: true,
      sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
      secure: env.NODE_ENV === 'production',
      maxAge: SESSION_TTL_MS,
    },
  });
}
