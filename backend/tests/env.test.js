import { describe, expect, it } from 'vitest';

import { parseEnv } from '../src/config/env.js';

describe('environment configuration', () => {
  it('refuses a missing or default session secret in production', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(/SESSION_SECRET/);
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        SESSION_SECRET: 'development-only-secret-change-me',
      }),
    ).toThrow(/SESSION_SECRET/);
    expect(() =>
      parseEnv({ NODE_ENV: 'production', SESSION_SECRET: 'too-short' }),
    ).toThrow();
  });

  it('accepts a strong production secret and keeps development defaults', () => {
    const production = parseEnv({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32) });
    expect(production.PORT).toBe(4000);
    expect(parseEnv({}).NODE_ENV).toBe('development');
  });
});
