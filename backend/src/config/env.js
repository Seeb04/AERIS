import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1).optional(),
  MONGODB_DB_NAME: z.string().min(1).default('aeris_dev'),
  SESSION_SECRET: z.string().min(16).default('development-only-secret-change-me'),
  CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  PYTHON_BIN: z.string().min(1).default('python'),
  SOLVER_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
});

export const env = schema.parse(process.env);
