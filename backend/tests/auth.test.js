import MongoStore from 'connect-mongo';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { AuditLog, User } from '../src/modules/administration/model.js';
import { LoginAttempt } from '../src/modules/authentication/attempt-model.js';
import { resetLoginThrottle } from '../src/shared/middleware/login-throttle.js';
import { hashPassword } from '../src/shared/security/password.js';

const PASSWORD = 'Correct-Horse-9';
const EMAIL = 'danish@aeris.test';

let mongod;
let app;
let store;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri, { dbName: 'aeris_test' });
  store = MongoStore.create({
    mongoUrl: uri,
    dbName: 'aeris_test',
    collectionName: 'sessions',
  });
  app = createApp({ sessionStore: store });
}, 300000);

afterAll(async () => {
  if (store) {
    await store.close();
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongod) {
    await mongod.stop();
  }
}, 60000);

beforeEach(async () => {
  await User.deleteMany({});
  await AuditLog.deleteMany({});
  await resetLoginThrottle();
});

async function seedUser(overrides = {}) {
  return User.create({
    name: 'Danish Qureshi',
    email: EMAIL,
    passwordHash: await hashPassword(PASSWORD),
    role: 'admin',
    status: 'active',
    ...overrides,
  });
}

async function csrf(agent) {
  const response = await agent.get('/api/v1/auth/csrf');
  expect(response.status).toBe(200);
  return response.body.data.token;
}

async function login(agent, email = EMAIL, password = PASSWORD) {
  const token = await csrf(agent);
  return agent
    .post('/api/v1/auth/login')
    .set('x-csrf-token', token)
    .send({ email, password });
}

describe('authentication', () => {
  it('rejects a state-changing request without a CSRF token', async () => {
    const agent = request.agent(app);
    const response = await agent
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CSRF_INVALID');
  });

  it('logs in, resolves the session, and logs out', async () => {
    await seedUser();
    const agent = request.agent(app);

    const response = await login(agent);
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ email: EMAIL, role: 'admin' });
    expect(response.headers['set-cookie'].join(';')).toContain('aeris.sid=');
    expect(response.headers['set-cookie'].join(';')).toContain('HttpOnly');
    expect(response.headers['set-cookie'].join(';')).toContain('SameSite=Lax');
    expect(response.body.data).not.toHaveProperty('passwordHash');

    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(EMAIL);

    const token = await csrf(agent);
    const logout = await agent.post('/api/v1/auth/logout').set('x-csrf-token', token);
    expect(logout.status).toBe(204);

    const after = await agent.get('/api/v1/auth/me');
    expect(after.status).toBe(401);
    expect(after.body.error.code).toBe('UNAUTHENTICATED');

    const actions = await AuditLog.find({ action: { $in: ['auth.login', 'auth.logout'] } });
    expect(actions).toHaveLength(2);
  });

  it('rejects a wrong password without revealing which field failed', async () => {
    await seedUser();
    const agent = request.agent(app);

    const response = await login(agent, EMAIL, 'definitely-wrong');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects a disabled account', async () => {
    await seedUser({ status: 'disabled' });
    const agent = request.agent(app);

    const response = await login(agent);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('throttles repeated failed logins for the same account and persists the lockout', async () => {
    await seedUser();
    const agent = request.agent(app);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login(agent, EMAIL, 'definitely-wrong');
      expect(response.status).toBe(401);
    }

    const blocked = await login(agent);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');

    // The lockout lives in MongoDB, so it survives a process restart.
    const stored = await LoginAttempt.findOne({ count: { $gte: 5 } });
    expect(stored).not.toBeNull();
    expect(stored.resetAt.getTime()).toBeGreaterThan(Date.now());

    await resetLoginThrottle();
    const afterReset = await login(agent);
    expect(afterReset.status).toBe(200);
  });

  it('clears the attempt counter after a successful login', async () => {
    await seedUser();
    const agent = request.agent(app);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await login(agent, EMAIL, 'definitely-wrong');
    }
    expect(await LoginAttempt.countDocuments({ count: 4 })).toBe(1);

    const success = await login(agent);
    expect(success.status).toBe(200);

    // A fresh run of four failures still does not lock the account.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await login(agent, EMAIL, 'definitely-wrong');
      expect(response.status).toBe(401);
    }
    const stillAllowed = await login(agent);
    expect(stillAllowed.status).toBe(200);
  });

  it('requires authentication before returning the current user', async () => {
    const response = await request(app).get('/api/v1/auth/me');
    expect(response.status).toBe(401);
  });

  it('changes a password and accepts only the new one', async () => {
    await seedUser();
    const agent = request.agent(app);
    await login(agent);

    let token = await csrf(agent);
    const wrong = await agent
      .patch('/api/v1/auth/password')
      .set('x-csrf-token', token)
      .send({ currentPassword: 'nope', newPassword: 'Brand-New-Pass-9' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_PASSWORD');

    token = await csrf(agent);
    const changed = await agent
      .patch('/api/v1/auth/password')
      .set('x-csrf-token', token)
      .send({ currentPassword: PASSWORD, newPassword: 'Brand-New-Pass-9' });
    expect(changed.status).toBe(200);

    const relogin = await login(agent, EMAIL, 'Brand-New-Pass-9');
    expect(relogin.status).toBe(200);
  });
});

describe('administrator user management', () => {
  it('denies a technician access to the user directory', async () => {
    await seedUser({ email: 'tech@aeris.test', role: 'technician' });
    const agent = request.agent(app);
    await login(agent, 'tech@aeris.test');

    const response = await agent.get('/api/v1/users');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('creates, lists, and disables staff accounts with an audit trail', async () => {
    await seedUser();
    const agent = request.agent(app);
    await login(agent);
    const token = await csrf(agent);

    const created = await agent
      .post('/api/v1/users')
      .set('x-csrf-token', token)
      .send({
        name: 'Ayesha Khan',
        email: 'ayesha@aeris.test',
        password: 'Another-Pass-9',
        role: 'technician',
      });
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('technician');
    expect(created.body.data).not.toHaveProperty('passwordHash');

    const duplicate = await agent
      .post('/api/v1/users')
      .set('x-csrf-token', token)
      .send({
        name: 'Ayesha Again',
        email: 'ayesha@aeris.test',
        password: 'Another-Pass-9',
        role: 'technician',
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_TAKEN');

    const list = await agent.get('/api/v1/users');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(2);

    const disabled = await agent
      .post(`/api/v1/users/${created.body.data.id}/disable`)
      .set('x-csrf-token', token);
    expect(disabled.status).toBe(200);
    expect(disabled.body.data.status).toBe('disabled');

    const created_audits = await AuditLog.find({ action: 'user.create' });
    expect(created_audits).toHaveLength(1);
  });

  it('rejects invalid create payloads with a validation error', async () => {
    await seedUser();
    const agent = request.agent(app);
    await login(agent);
    const token = await csrf(agent);

    const response = await agent
      .post('/api/v1/users')
      .set('x-csrf-token', token)
      .send({ name: 'X', email: 'not-an-email', password: 'short', role: 'wizard' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.error.details)).toBe(true);
  });

  it('prevents an administrator from disabling their own account', async () => {
    const admin = await seedUser();
    const agent = request.agent(app);
    await login(agent);
    const token = await csrf(agent);

    const response = await agent
      .post(`/api/v1/users/${admin.id}/disable`)
      .set('x-csrf-token', token);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('SELF_DISABLE');
  });

  it('returns audit history to administrators', async () => {
    await seedUser();
    const agent = request.agent(app);
    await login(agent);

    const response = await agent.get('/api/v1/audit-logs');
    expect(response.status).toBe(200);
    expect(response.body.data.length).toBeGreaterThan(0);
    expect(response.body.data[0].action).toBe('auth.login');
  });
});

describe('activity category reference data', () => {
  it('creates and lists categories as an administrator', async () => {
    await seedUser();
    const admin = request.agent(app);
    await login(admin);
    const header = await csrf(admin);

    const created = await admin
      .post('/api/v1/reference/activity-categories')
      .set('x-csrf-token', header)
      .send({ name: 'Inspection' });
    expect(created.status).toBe(201);
    expect(created.body.data.name).toBe('Inspection');

    const duplicate = await admin
      .post('/api/v1/reference/activity-categories')
      .set('x-csrf-token', header)
      .send({ name: 'Inspection' });
    expect(duplicate.status).toBe(409);

    const list = await admin.get('/api/v1/reference/activity-categories');
    expect(list.status).toBe(200);
    expect(list.body.data[0].name).toBe('Inspection');
  });
});

describe('staff directory filters', () => {
  it('filters users by role and status', async () => {
    await seedUser();
    await seedUser({
      name: 'Tech Filter',
      email: 'tech-filter@aeris.test',
      role: 'technician',
    });
    const admin = request.agent(app);
    await login(admin);

    const response = await admin.get('/api/v1/users?role=technician&status=active');
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].email).toBe('tech-filter@aeris.test');
  });

  it('treats regex characters in the search as literal text', async () => {
    await seedUser();
    await seedUser({ name: 'A.B Tech', email: 'ab@aeris.test', role: 'technician' });
    await seedUser({ name: 'AXB Tech', email: 'axb@aeris.test', role: 'technician' });
    const admin = request.agent(app);
    await login(admin);

    const response = await admin.get('/api/v1/users?search=A.B');

    expect(response.status).toBe(200);
    expect(response.body.data.map((user) => user.name)).toEqual(['A.B Tech']);
  });
});
