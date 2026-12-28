import 'dotenv/config';
import { z } from 'zod';

export const DEV_SESSION_SECRET = 'development-only-secret-change-me';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).optional(),
  MONGODB_DB_NAME: z.string().min(1).default('aeris_dev'),
  SESSION_SECRET: z.string().min(16).default(DEV_SESSION_SECRET),
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  PYTHON_BIN: z.string().min(1).default('python'),
  SOLVER_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  MAIL_HOST: z.string().min(1).optional(),
  MAIL_PORT: z.coerce.number().int().positive().default(587),
  MAIL_USER: z.string().min(1).optional(),
  MAIL_PASS: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(1).default('AERIS MRO <no-reply@aeris.test>'),
  // Optional hidden sign-in from the login-screen logo. When unset it is enabled
  // in development/test with the default key and disabled in production.
  DEBUG_LOGIN_KEY: z.string().min(1).optional(),
  DEBUG_LOGIN_EMAIL: z.string().min(1).default('haseeb@gmail.com'),
});

export function parseEnv(raw = process.env) {
  const parsed = schema.parse(raw);
  if (
    parsed.NODE_ENV === 'production' &&
    (!raw.SESSION_SECRET ||
      raw.SESSION_SECRET.length < 16 ||
      raw.SESSION_SECRET === DEV_SESSION_SECRET)
  ) {
    throw new Error('SESSION_SECRET must be set to a long random value in production');
  }
  return parsed;
}

export const env = parseEnv(process.env);
