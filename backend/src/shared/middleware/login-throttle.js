import { AppError } from '../errors/app-error.js';
import { LoginAttempt } from '../../modules/authentication/attempt-model.js';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function keyFor(request) {
  const email = String(request.body?.email ?? '').trim().toLowerCase();
  return `${request.ip}:${email}`;
}

function windowEnd(now, windowMs = WINDOW_MS) {
  return new Date(now.getTime() + windowMs);
}

async function countAttempt(key, now, windowMs = WINDOW_MS) {
  const update = {
    $inc: { count: 1 },
    $setOnInsert: { resetAt: windowEnd(now, windowMs) },
  };
  try {
    await LoginAttempt.findOneAndUpdate({ key }, update, { upsert: true });
  } catch (error) {
    // Two first attempts at once can race the upsert; the document exists after that.
    if (error?.code !== 11000) {
      throw error;
    }
    await LoginAttempt.findOneAndUpdate({ key }, { $inc: { count: 1 } });
  }
}

async function consumeAttempt(key, max, windowMs = WINDOW_MS) {
  const now = new Date();
  const entry = await LoginAttempt.findOne({ key });
  if (entry && entry.resetAt <= now) {
    await LoginAttempt.deleteOne({ _id: entry._id });
  } else if (entry && entry.count >= max) {
    return { blocked: true, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }
  await countAttempt(key, now, windowMs);
  return { blocked: false };
}

export function ipThrottle(scope, max = 5, windowMs = WINDOW_MS) {
  return async (request, response, next) => {
    try {
      const result = await consumeAttempt(`${scope}:${request.ip}`, max, windowMs);
      if (result.blocked) {
        response.set('Retry-After', String(result.retryAfter));
        return next(
          new AppError(
            'TOO_MANY_ATTEMPTS',
            'Too many attempts; wait a few minutes and try again',
            429,
          ),
        );
      }
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export async function loginThrottle(request, response, next) {
  try {
    const key = keyFor(request);
    const now = new Date();
    const entry = await LoginAttempt.findOne({ key });

    if (entry && entry.resetAt <= now) {
      await LoginAttempt.deleteOne({ _id: entry._id });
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

    // Count the attempt before the password check so concurrent tries cannot
    // all pass the limit check first.
    await countAttempt(key, now);

    response.on('finish', () => {
      if (response.statusCode === 200) {
        LoginAttempt.deleteOne({ key }).catch(() => {});
      }
    });

    return next();
  } catch (error) {
    return next(error);
  }
}

export async function resetLoginThrottle() {
  await LoginAttempt.deleteMany({});
}
