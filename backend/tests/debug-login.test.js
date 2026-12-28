import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { env } from '../src/config/env.js';
import { AuditLog, User } from '../src/modules/administration/model.js';
import { LoginAttempt } from '../src/modules/authentication/attempt-model.js';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

let context;

beforeAll(async () => {
  context = await startTestApp();
});

afterAll(async () => {
  await context.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    AuditLog.deleteMany({}),
    LoginAttempt.deleteMany({}),
  ]);
  await seedUser();
  await seedUser({ name: 'Haseeb', email: 'haseeb@gmail.com', role: 'admin' });
});

async function postDebugLogin(agent, body) {
  const token = await csrf(agent);
  return agent.post('/api/v1/auth/debug-login').set('x-csrf-token', token).send(body);
}

describe('hidden debug login', () => {
  it('signs in as the configured account when the secret key matches', async () => {
    const agent = request.agent(context.app);

    let response = await postDebugLogin(agent, { key: 'wrong-key' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('INVALID_DEBUG_KEY');

    response = await postDebugLogin(agent, { key: 'inkypinkyponky' });
    expect(response.status).toBe(200);
    expect(response.body.data.email).toBe('haseeb@gmail.com');
    expect(response.body.data.role).toBe('admin');

    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('haseeb@gmail.com');

    const audits = await AuditLog.find({ action: 'auth.debug_login' });
    expect(audits).toHaveLength(1);
  });

  it('rejects a missing key and an unavailable debug account', async () => {
    const agent = request.agent(context.app);

    let response = await postDebugLogin(agent, {});
    expect(response.status).toBe(400);

    await User.deleteOne({ email: 'haseeb@gmail.com' });
    response = await postDebugLogin(agent, { key: 'inkypinkyponky' });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('stays disabled in production until key and email are configured', async () => {
    const agent = request.agent(context.app);
    const token = await csrf(agent);
    const previous = {
      NODE_ENV: env.NODE_ENV,
      DEBUG_LOGIN_KEY: env.DEBUG_LOGIN_KEY,
      DEBUG_LOGIN_EMAIL: env.DEBUG_LOGIN_EMAIL,
    };
    env.NODE_ENV = 'production';
    env.DEBUG_LOGIN_KEY = undefined;
    env.DEBUG_LOGIN_EMAIL = undefined;
    try {
      const response = await agent
        .post('/api/v1/auth/debug-login')
        .set('x-csrf-token', token)
        .send({ key: 'inkypinkyponky' });
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    } finally {
      Object.assign(env, previous);
    }
  });

  it('uses the production key and email from the environment', async () => {
    const agent = request.agent(context.app);
    const token = await csrf(agent);
    const previous = {
      NODE_ENV: env.NODE_ENV,
      DEBUG_LOGIN_KEY: env.DEBUG_LOGIN_KEY,
      DEBUG_LOGIN_EMAIL: env.DEBUG_LOGIN_EMAIL,
    };
    env.NODE_ENV = 'production';
    env.DEBUG_LOGIN_KEY = 'prod-only-key';
    env.DEBUG_LOGIN_EMAIL = 'haseeb@gmail.com';
    try {
      let response = await agent
        .post('/api/v1/auth/debug-login')
        .set('x-csrf-token', token)
        .send({ key: 'inkypinkyponky' });
      expect(response.status).toBe(403);
      response = await agent
        .post('/api/v1/auth/debug-login')
        .set('x-csrf-token', token)
        .send({ key: 'prod-only-key' });
      expect(response.status).toBe(200);
      expect(response.body.data.email).toBe('haseeb@gmail.com');
    } finally {
      Object.assign(env, previous);
    }
  });

  it('leaves normal sign-in untouched', async () => {
    const agent = request.agent(context.app);
    const response = await login(agent);
    expect(response.status).toBe(200);
    expect(response.body.data.email).toBe('admin@aeris.test');
  });
});
