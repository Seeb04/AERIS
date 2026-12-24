import MongoStore from 'connect-mongo';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { AuditLog, User } from '../src/modules/administration/model.js';
import { LoginAttempt } from '../src/modules/authentication/attempt-model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { resetLoginThrottle } from '../src/shared/middleware/login-throttle.js';
import { issueToken } from '../src/shared/mail/tokens.js';
import { hashPassword } from '../src/shared/security/password.js';

const PASSWORD = 'Correct-Horse-9';
const EMAIL = 'danish@aeris.test';

let mongod;
let app;
let store;
const sentMails = [];

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri, { dbName: 'aeris_test' });
  store = MongoStore.create({
    mongoUrl: uri,
    dbName: 'aeris_test',
    collectionName: 'sessions',
  });
  const mailer = {
    enabled: true,
    async sendMail(message) {
      sentMails.push(message);
      return { messageId: `test-${sentMails.length}` };
    },
  };
  app = createApp({ sessionStore: store, mailer });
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
  await Notification.deleteMany({});
  await resetLoginThrottle();
  sentMails.splice(0);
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

  it('signs up an active account, requires email verification before sign in, then allows it', async () => {
    const agent = request.agent(app);
    const header = await csrf(agent);

    const signup = await agent
      .post('/api/v1/auth/signup')
      .set('x-csrf-token', header)
      .send({ name: 'New Tech', email: 'new@aeris.test', password: 'Long-Password-1' });
    expect(signup.status).toBe(201);

    const user = await User.findOne({ email: 'new@aeris.test' }).select('+emailVerificationTokenHash');
    expect(user.status).toBe('active');
    expect(user.role).toBe('technician');
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.emailVerificationTokenHash).toBeTruthy();
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('new@aeris.test');

    // No administrator approval is needed, but the email link is.
    const blocked = await login(agent, 'new@aeris.test', 'Long-Password-1');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const resendHeader = await csrf(agent);
    const resent = await agent
      .post('/api/v1/auth/resend-verification')
      .set('x-csrf-token', resendHeader)
      .send({ email: 'new@aeris.test' });
    expect(resent.status).toBe(200);
    expect(sentMails).toHaveLength(2);
    const token = sentMails[1].text.match(/token=([a-f0-9]+)/)[1];

    const verify = await agent
      .post('/api/v1/auth/verify-email')
      .set('x-csrf-token', resendHeader)
      .send({ token });
    expect(verify.status).toBe(200);
    expect(verify.body.data.pending).toBe(false);
    const stored = await User.findOne({ email: 'new@aeris.test' });
    expect(stored.emailVerifiedAt).toBeInstanceOf(Date);

    const reuse = await agent
      .post('/api/v1/auth/verify-email')
      .set('x-csrf-token', resendHeader)
      .send({ token });
    expect(reuse.status).toBe(400);

    const signedIn = await login(agent, 'new@aeris.test', 'Long-Password-1');
    expect(signedIn.status).toBe(200);
    expect(signedIn.body.data).toMatchObject({
      email: 'new@aeris.test',
      role: 'technician',
      status: 'active',
      emailVerified: true,
    });

    const wrongPassword = await login(agent, 'new@aeris.test', 'wrong-password');
    expect(wrongPassword.status).toBe(401);
  });

  it('answers signup without waiting for a slow mail server', async () => {
    const original = app.locals.mailer;
    app.locals.mailer = { enabled: true, sendMail: () => new Promise(() => {}) };
    try {
      const agent = request.agent(app);
      const header = await csrf(agent);
      const signup = await agent
        .post('/api/v1/auth/signup')
        .set('x-csrf-token', header)
        .send({ name: 'Slow Mail', email: 'slowmail@aeris.test', password: 'Long-Password-1' });
      expect(signup.status).toBe(201);
      const stored = await User.findOne({ email: 'slowmail@aeris.test' });
      expect(stored.status).toBe('active');
    } finally {
      app.locals.mailer = original;
    }
  });

  it('verifies a legacy pending signup and activates it without an administrator', async () => {
    const { token, hash, expiresAt } = issueToken({ ttlMs: 60_000 });
    await seedUser({
      email: 'legacy@aeris.test',
      role: 'technician',
      status: 'pending',
      emailVerificationTokenHash: hash,
      emailVerificationExpiresAt: expiresAt,
    });
    const agent = request.agent(app);

    const blocked = await login(agent, 'legacy@aeris.test', PASSWORD);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const header = await csrf(agent);
    const verify = await agent
      .post('/api/v1/auth/verify-email')
      .set('x-csrf-token', header)
      .send({ token });
    expect(verify.status).toBe(200);
    expect(verify.body.data.pending).toBe(false);

    const stored = await User.findOne({ email: 'legacy@aeris.test' });
    expect(stored.status).toBe('active');
    expect(stored.emailVerifiedAt).toBeInstanceOf(Date);

    const signedIn = await login(agent, 'legacy@aeris.test', PASSWORD);
    expect(signedIn.status).toBe(200);
  });

  it('rejects a duplicate signup', async () => {
    const agent = request.agent(app);
    const header = await csrf(agent);
    const first = await agent
      .post('/api/v1/auth/signup')
      .set('x-csrf-token', header)
      .send({ name: 'A One', email: 'dup@aeris.test', password: 'Long-Password-1' });

    const duplicate = await agent
      .post('/api/v1/auth/signup')
      .set('x-csrf-token', header)
      .send({ name: 'A Two', email: 'dup@aeris.test', password: 'Long-Password-1' });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_IN_USE');
  });

  it('throttles repeated signup attempts from one address', async () => {
    const agent = request.agent(app);
    const header = await csrf(agent);
    for (let index = 0; index < 5; index += 1) {
      const response = await agent
        .post('/api/v1/auth/signup')
        .set('x-csrf-token', header)
        .send({
          name: `Signup ${index}`,
          email: `signup${index}@aeris.test`,
          password: 'Long-Password-1',
        });
      expect(response.status).toBe(201);
    }

    const blocked = await agent
      .post('/api/v1/auth/signup')
      .set('x-csrf-token', header)
      .send({ name: 'Signup 6', email: 'signup6@aeris.test', password: 'Long-Password-1' });
    expect(blocked.status).toBe(429);
  });

  it('resets a password with a mailed token and revokes the old session', async () => {
    const user = await seedUser();
    const agent = request.agent(app);
    const header = await csrf(agent);
    await login(agent);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);

    const forgot = await agent
      .post('/api/v1/auth/forgot-password')
      .set('x-csrf-token', header)
      .send({ email: user.email });
    expect(forgot.status).toBe(200);
    expect(sentMails).toHaveLength(1);
    const token = sentMails[0].text.match(/token=([a-f0-9]+)/)[1];

    const reset = await agent
      .post('/api/v1/auth/reset-password')
      .set('x-csrf-token', header)
      .send({ token, newPassword: 'Brand-New-Pass-9' });
    expect(reset.status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

    const second = await agent
      .post('/api/v1/auth/reset-password')
      .set('x-csrf-token', header)
      .send({ token, newPassword: 'Another-Pass-99' });
    expect(second.status).toBe(400);

    const oldLogin = await login(agent);
    expect(oldLogin.status).toBe(401);
    const newLogin = await login(agent, EMAIL, 'Brand-New-Pass-9');
    expect(newLogin.status).toBe(200);
  });

  it('answers forgot-password the same for unknown emails', async () => {
    const agent = request.agent(app);
    const header = await csrf(agent);

    const response = await agent
      .post('/api/v1/auth/forgot-password')
      .set('x-csrf-token', header)
      .send({ email: 'nobody@aeris.test' });

    expect(response.status).toBe(200);
    expect(sentMails).toHaveLength(0);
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

  it('changes an email only after the new address is confirmed', async () => {
    await seedUser();
    const agent = request.agent(app);
    await login(agent);
    const header = await csrf(agent);

    const wrong = await agent
      .patch('/api/v1/auth/email')
      .set('x-csrf-token', header)
      .send({ newEmail: 'moved@aeris.test', currentPassword: 'wrong-password' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_PASSWORD');

    const response = await agent
      .patch('/api/v1/auth/email')
      .set('x-csrf-token', header)
      .send({ newEmail: 'moved@aeris.test', currentPassword: PASSWORD });
    expect(response.status).toBe(200);
    expect(response.body.data.pendingEmail).toBe('moved@aeris.test');
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('moved@aeris.test');

    // Nothing changes until the link is opened.
    const before = await agent.get('/api/v1/auth/me');
    expect(before.body.data.email).toBe(EMAIL);
    expect(before.body.data.pendingEmail).toBe('moved@aeris.test');

    const token = sentMails[0].text.match(/token=([a-f0-9]+)/)[1];
    const verify = await agent
      .post('/api/v1/auth/verify-email')
      .set('x-csrf-token', header)
      .send({ token });
    expect(verify.status).toBe(200);
    expect(verify.body.data.email).toBe('moved@aeris.test');
    expect(verify.body.data.pending).toBe(false);

    const after = await agent.get('/api/v1/auth/me');
    expect(after.body.data.email).toBe('moved@aeris.test');
    expect(after.body.data.emailVerified).toBe(true);
    expect(after.body.data.pendingEmail).toBeNull();

    const reuse = await agent
      .post('/api/v1/auth/verify-email')
      .set('x-csrf-token', header)
      .send({ token });
    expect(reuse.status).toBe(400);

    const oldLogin = await login(agent, EMAIL);
    expect(oldLogin.status).toBe(401);
    const newLogin = await login(agent, 'moved@aeris.test');
    expect(newLogin.status).toBe(200);
  });

  it('sends a verification email for an unverified account', async () => {
    await seedUser();
    const agent = request.agent(app);
    await login(agent);
    const header = await csrf(agent);

    const sent = await agent
      .post('/api/v1/auth/verification')
      .set('x-csrf-token', header);
    expect(sent.status).toBe(200);
    expect(sent.body.data.sent).toBe(true);
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe(EMAIL);

    const token = sentMails[0].text.match(/token=([a-f0-9]+)/)[1];
    const verify = await agent
      .post('/api/v1/auth/verify-email')
      .set('x-csrf-token', header)
      .send({ token });
    expect(verify.status).toBe(200);

    const again = await agent
      .post('/api/v1/auth/verification')
      .set('x-csrf-token', header);
    expect(again.body.data.sent).toBe(false);
    expect(again.body.data.emailVerified).toBe(true);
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

  it('cancels a pending role request and leaves the account active', async () => {
    const tech = await seedUser({ email: 'tech@aeris.test', role: 'technician' });
    const agent = request.agent(app);
    await login(agent, 'tech@aeris.test');
    const header = await csrf(agent);

    const requested = await agent
      .post('/api/v1/auth/role-request')
      .set('x-csrf-token', header)
      .send({ role: 'manager' });
    expect(requested.status).toBe(200);
    expect((await User.findById(tech.id)).status).toBe('active');
    expect((await agent.get('/api/v1/users')).status).toBe(403);

    const cancelled = await agent
      .delete('/api/v1/auth/role-request')
      .set('x-csrf-token', header);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data).toMatchObject({
      role: 'technician',
      status: 'active',
      requestedRole: null,
      roleRequestedAt: null,
    });
    expect(
      await AuditLog.exists({ action: 'auth.role_request_cancelled', entityId: tech.id }),
    ).toBeTruthy();

    const again = await agent
      .delete('/api/v1/auth/role-request')
      .set('x-csrf-token', header);
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('NO_ROLE_REQUEST');
  });

  it('lets a user request a role change and an administrator approve it', async () => {
    const tech = await seedUser({ email: 'tech@aeris.test', role: 'technician' });
    await seedUser();
    const techAgent = request.agent(app);
    await login(techAgent, 'tech@aeris.test');
    let header = await csrf(techAgent);

    const same = await techAgent
      .post('/api/v1/auth/role-request')
      .set('x-csrf-token', header)
      .send({ role: 'technician' });
    expect(same.status).toBe(400);
    expect(same.body.error.code).toBe('ROLE_UNCHANGED');

    const requested = await techAgent
      .post('/api/v1/auth/role-request')
      .set('x-csrf-token', header)
      .send({ role: 'manager' });
    expect(requested.status).toBe(200);
    expect(requested.body.data).toMatchObject({
      role: 'technician',
      requestedRole: 'manager',
    });
    expect((await techAgent.get('/api/v1/auth/me')).body.data.requestedRole).toBe('manager');
    const beforeDecision = await techAgent.get('/api/v1/notifications');
    expect(beforeDecision.status).toBe(200);
    expect(beforeDecision.body.data).toEqual({ items: [], unreadCount: 0 });

    const adminAgent = request.agent(app);
    await login(adminAgent);
    header = await csrf(adminAgent);
    const approved = await adminAgent
      .post(`/api/v1/users/${tech.id}/role-request/approve`)
      .set('x-csrf-token', header);
    expect(approved.status).toBe(200);
    expect(approved.body.data).toMatchObject({ role: 'manager', requestedRole: null });
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].to).toBe('tech@aeris.test');
    expect(sentMails[0].subject).toMatch(/approved/);
    expect(sentMails[0].text).toContain('MRO Manager');
    expect((await techAgent.get('/api/v1/auth/me')).body.data.role).toBe('manager');

    const notifications = await techAgent.get('/api/v1/notifications');
    expect(notifications.status).toBe(200);
    expect(notifications.body.data.unreadCount).toBe(1);
    expect(notifications.body.data.items).toHaveLength(1);
    const notification = notifications.body.data.items[0];
    expect(notification).toMatchObject({
      type: 'role_request_approved',
      title: 'Role request approved',
      body: 'Your role is now MRO Manager.',
      metadata: { role: 'manager' },
      readAt: null,
    });

    const techHeader = await csrf(techAgent);
    const read = await techAgent
      .post(`/api/v1/notifications/${notification.id}/read`)
      .set('x-csrf-token', techHeader);
    expect(read.status).toBe(200);
    expect(read.body.data.readAt).toBeTruthy();
    const readAgain = await techAgent
      .post(`/api/v1/notifications/${notification.id}/read`)
      .set('x-csrf-token', techHeader);
    expect(readAgain.status).toBe(200);
    expect(readAgain.body.data.readAt).toBe(read.body.data.readAt);
    expect((await techAgent.get('/api/v1/notifications')).body.data.unreadCount).toBe(0);

    const adminList = await adminAgent.get('/api/v1/notifications');
    expect(adminList.body.data).toEqual({ items: [], unreadCount: 0 });
    const adminTouches = await adminAgent
      .post(`/api/v1/notifications/${notification.id}/read`)
      .set('x-csrf-token', header);
    expect(adminTouches.status).toBe(404);
    expect(adminTouches.body.error.code).toBe('NOTIFICATION_NOT_FOUND');

    const again = await adminAgent
      .post(`/api/v1/users/${tech.id}/role-request/approve`)
      .set('x-csrf-token', header);
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('NO_ROLE_REQUEST');
  });

  it('lets an administrator reject a role request without changing the role', async () => {
    const tech = await seedUser({ email: 'tech@aeris.test', role: 'technician' });
    await seedUser();
    const techAgent = request.agent(app);
    await login(techAgent, 'tech@aeris.test');
    const header = await csrf(techAgent);
    await techAgent
      .post('/api/v1/auth/role-request')
      .set('x-csrf-token', header)
      .send({ role: 'inventory_finance' });

    const adminAgent = request.agent(app);
    await login(adminAgent);
    const adminHeader = await csrf(adminAgent);
    const rejected = await adminAgent
      .post(`/api/v1/users/${tech.id}/role-request/reject`)
      .set('x-csrf-token', adminHeader);
    expect(rejected.status).toBe(200);
    expect(rejected.body.data).toMatchObject({ role: 'technician', requestedRole: null });
    expect(sentMails).toHaveLength(1);
    expect(sentMails[0].subject).toMatch(/declined/);
    expect(sentMails[0].text).toContain('Inventory/Finance');
    expect(await AuditLog.exists({ action: 'user.role_request_rejected' })).toBeTruthy();

    const notifications = await techAgent.get('/api/v1/notifications');
    expect(notifications.body.data.unreadCount).toBe(1);
    expect(notifications.body.data.items[0]).toMatchObject({
      type: 'role_request_denied',
      title: 'Role request declined',
      body: 'Your request to change your role to Inventory/Finance was declined.',
      metadata: { role: 'inventory_finance' },
    });

    const techHeader = await csrf(techAgent);
    const allRead = await techAgent
      .post('/api/v1/notifications/read-all')
      .set('x-csrf-token', techHeader);
    expect(allRead.status).toBe(200);
    expect(allRead.body.data).toEqual({ updated: 1 });
    expect((await techAgent.get('/api/v1/notifications')).body.data.unreadCount).toBe(0);
  });

  it('guards notification endpoints by auth, id shape and ownership', async () => {
    expect((await request(app).get('/api/v1/notifications')).status).toBe(401);

    await seedUser();
    const admin = request.agent(app);
    await login(admin);
    const header = await csrf(admin);

    const invalid = await admin
      .post('/api/v1/notifications/not-an-id/read')
      .set('x-csrf-token', header);
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await admin
      .post('/api/v1/notifications/000000000000000000000000/read')
      .set('x-csrf-token', header);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOTIFICATION_NOT_FOUND');
  });

  it('lists only the latest 20 notifications newest first with the true unread count', async () => {
    const user = await seedUser({ email: 'inbox@aeris.test', role: 'technician' });
    await Notification.collection.insertMany(
      Array.from({ length: 21 }, (_, index) => ({
        _id: new mongoose.Types.ObjectId(),
        userId: user._id,
        type: index === 20 ? 'role_request_approved' : 'role_request_denied',
        title: `Notice ${index}`,
        body: `Body ${index}`,
        metadata: { role: 'manager' },
        readAt: null,
        createdAt: new Date(Date.UTC(2026, 11, 24, 8, index, 0)),
        updatedAt: new Date(Date.UTC(2026, 11, 24, 8, index, 0)),
      })),
    );
    const agent = request.agent(app);
    await login(agent, 'inbox@aeris.test');

    const list = await agent.get('/api/v1/notifications');
    expect(list.status).toBe(200);
    expect(list.body.data.unreadCount).toBe(21);
    expect(list.body.data.items).toHaveLength(20);
    expect(list.body.data.items[0]).toMatchObject({
      title: 'Notice 20',
      type: 'role_request_approved',
    });
    expect(list.body.data.items[19].title).toBe('Notice 1');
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

