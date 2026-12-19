import { AppError } from '../errors/app-error.js';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const attempts = new Map();

function keyFor(request) {
  const email = String(request.body?.email ?? '').trim().toLowerCase();
  return `${request.ip}:${email}`;
}

export function loginThrottle(request, response, next) {
  const key = keyFor(request);
  const now = Date.now();
  const entry = attempts.get(key);

  if (entry && entry.resetAt <= now) {
    attempts.delete(key);
  } else if (entry && entry.count >= MAX_ATTEMPTS) {
    response.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
    return next(
      new AppError(
        'TOO_MANY_ATTEMPTS',
        'Too many failed sign-in attempts; wait a few minutes and try again',
        429,
      ),
    );
  }

  response.on('finish', () => {
    if (response.statusCode === 401) {
      const current = attempts.get(key) ?? { count: 0, resetAt: now + WINDOW_MS };
      current.count += 1;
      attempts.set(key, current);
    } else if (response.statusCode === 200) {
      attempts.delete(key);
    }
  });

  return next();
}

export function resetLoginThrottle() {
  attempts.clear();
}
