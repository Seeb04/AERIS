import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

const VIEWER = {
  name: 'AERIS Viewer',
  email: 'viewer@aeris.test',
  password: 'Viewer-Read-Only-9',
};
const MANAGER = {
  name: 'MRO Manager',
  email: 'manager@aeris.test',
  password: 'Manager-Pass-123',
};

let context;
let admin;
let viewer;
let manager;
let adminUser;
let viewerUser;

beforeAll(async () => {
  context = await startTestApp();
  adminUser = await seedUser();
  await seedUser({ ...MANAGER, role: 'manager' });
  viewerUser = await seedUser({ ...VIEWER, role: 'viewer' });

  admin = request.agent(context.app);
  viewer = request.agent(context.app);
  manager = request.agent(context.app);

  expect((await login(admin)).status).toBe(200);
  expect((await login(viewer, VIEWER)).status).toBe(200);
  expect((await login(manager, MANAGER)).status).toBe(200);
});

afterAll(async () => {
  await context.stop();
});

async function attempt(method, url, body) {
  const token = await csrf(viewer);
  let pending = viewer[method](url).set('x-csrf-token', token);
  if (body !== undefined) {
    pending = pending.send(body);
  }
  return pending;
}

describe('viewer role reads', () => {
  const readUrls = [
    '/api/v1/users',
    '/api/v1/audit-logs',
    '/api/v1/work-orders',
    '/api/v1/tasks',
    '/api/v1/schedules',
    '/api/v1/clients',
    '/api/v1/aircraft',
    '/api/v1/resources',
    '/api/v1/resources/availability?startAt=2026-12-28T03:00:00.000Z&endAt=2026-12-28T04:00:00.000Z',
    '/api/v1/reference/qualifications',
    '/api/v1/reference/activity-categories',
    '/api/v1/parts',
    '/api/v1/inventory/demand',
    '/api/v1/inventory/movements',
    '/api/v1/invoices',
    '/api/v1/payments',
    '/api/v1/reports/dashboard',
    '/api/v1/reports/maintenance',
    '/api/v1/reports/inventory',
    '/api/v1/reports/finance',
    '/api/v1/reports/workload',
    '/api/v1/notifications',
  ];

  it.each(readUrls)('allows GET %s', async (url) => {
    const response = await viewer.get(url);
    expect(response.status).toBe(200);
  });

  it('exposes the viewer identity and role through /auth/me', async () => {
    const response = await viewer.get('/api/v1/auth/me');
    expect(response.status).toBe(200);
    expect(response.body.data.role).toBe('viewer');
    expect(response.body.data.email).toBe(VIEWER.email);
  });

  it('reads administrator-only record details', async () => {
    const users = await viewer.get('/api/v1/users');
    expect(users.status).toBe(200);
    expect(users.body.data.map((user) => user.email)).toEqual(
      expect.arrayContaining([VIEWER.email, MANAGER.email, adminUser.email]),
    );

    const detail = await viewer.get(`/api/v1/users/${adminUser.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.email).toBe(adminUser.email);
  });
});

describe('viewer role writes', () => {
  const writeRequests = [
    ['post', '/api/v1/users', { name: 'New Staff', email: 'new@aeris.test', password: 'Strong-Pass-123', role: 'manager' }],
    ['patch', '/api/v1/users/aaaaaaaaaaaaaaaaaaaaaaaa', { name: 'Renamed Staff' }],
    ['post', '/api/v1/users/aaaaaaaaaaaaaaaaaaaaaaaa/disable'],
    ['post', '/api/v1/users/aaaaaaaaaaaaaaaaaaaaaaaa/reset-password', { newPassword: 'Another-Pass-123' }],
    ['post', '/api/v1/clients', { type: 'organization', displayName: 'Blocked Client' }],
    ['patch', '/api/v1/clients/aaaaaaaaaaaaaaaaaaaaaaaa', { phone: '123' }],
    ['post', '/api/v1/aircraft', { registration: 'PK-XYZ' }],
    ['patch', '/api/v1/aircraft/aaaaaaaaaaaaaaaaaaaaaaaa', { model: 'ATR 72' }],
    ['post', '/api/v1/resources', { type: 'bay', code: 'BAY-X', name: 'Bay X' }],
    ['patch', '/api/v1/resources/aaaaaaaaaaaaaaaaaaaaaaaa', { name: 'Bay Y' }],
    ['post', '/api/v1/parts', { sku: 'SKU-X', name: 'Part X' }],
    ['patch', '/api/v1/parts/aaaaaaaaaaaaaaaaaaaaaaaa', { name: 'Part Y' }],
    ['post', '/api/v1/inventory/reservations', { partId: 'aaaaaaaaaaaaaaaaaaaaaaaa', taskId: 'aaaaaaaaaaaaaaaaaaaaaaaa', quantity: 1 }],
    ['post', '/api/v1/inventory/issues', { taskId: 'aaaaaaaaaaaaaaaaaaaaaaaa', lines: [] }],
    ['post', '/api/v1/work-orders', { clientId: 'aaaaaaaaaaaaaaaaaaaaaaaa', aircraftId: 'aaaaaaaaaaaaaaaaaaaaaaaa', title: 'Blocked' }],
    ['patch', '/api/v1/work-orders/aaaaaaaaaaaaaaaaaaaaaaaa', { title: 'Changed' }],
    ['post', '/api/v1/tasks/aaaaaaaaaaaaaaaaaaaaaaaa/status', { status: 'completed' }],
    ['patch', '/api/v1/tasks/aaaaaaaaaaaaaaaaaaaaaaaa/progress', { progressPercent: 40 }],
    ['post', '/api/v1/schedules/proposals', { workOrderIds: ['aaaaaaaaaaaaaaaaaaaaaaaa'] }],
    ['post', '/api/v1/schedules/aaaaaaaaaaaaaaaaaaaaaaaa/approve', { version: 1 }],
    ['post', '/api/v1/invoices', { clientId: 'aaaaaaaaaaaaaaaaaaaaaaaa', workOrderId: 'aaaaaaaaaaaaaaaaaaaaaaaa', lines: [] }],
    ['post', '/api/v1/invoices/aaaaaaaaaaaaaaaaaaaaaaaa/issue'],
    ['post', '/api/v1/invoices/aaaaaaaaaaaaaaaaaaaaaaaa/payments', { amountMinor: 100, method: 'cash' }],
    ['post', '/api/v1/reference/activity-categories', { name: 'Blocked Category' }],
  ];

  it.each(writeRequests)('rejects %s %s with 403 FORBIDDEN', async (method, url, body) => {
    const response = await attempt(method, url, body);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('leaves every record untouched after the write attempts', async () => {
    const users = await viewer.get('/api/v1/users');
    expect(users.body.data.map((user) => user.email)).not.toContain('new@aeris.test');
    const clients = await viewer.get('/api/v1/clients');
    expect(clients.body.data).toEqual([]);
    const parts = await viewer.get('/api/v1/parts');
    expect(parts.body.data).toEqual([]);
    const categories = await viewer.get('/api/v1/reference/activity-categories');
    expect(categories.body.data.map((category) => category.name)).not.toContain('Blocked Category');
  });

  it('blocks the viewer from changing its own account or requesting another role', async () => {
    const password = await attempt('patch', '/api/v1/auth/password', {
      currentPassword: VIEWER.password,
      newPassword: 'Newer-Password-123',
    });
    expect(password.status).toBe(403);
    expect(password.body.error.code).toBe('FORBIDDEN');

    const email = await attempt('patch', '/api/v1/auth/email', {
      newEmail: 'someone@aeris.test',
      currentPassword: VIEWER.password,
    });
    expect(email.status).toBe(403);

    const roleRequest = await attempt('post', '/api/v1/auth/role-request', { role: 'admin' });
    expect(roleRequest.status).toBe(403);

    const cancelRequest = await attempt('delete', '/api/v1/auth/role-request');
    expect(cancelRequest.status).toBe(403);

    const me = await viewer.get('/api/v1/auth/me');
    expect(me.body.data.email).toBe(VIEWER.email);
    expect(me.body.data.role).toBe('viewer');
    expect(me.body.data.requestedRole).toBeNull();
  });
});

describe('viewer role administration', () => {
  it('lets an administrator create a viewer account, which can then read', async () => {
    const token = await csrf(admin);
    const created = await admin
      .post('/api/v1/users')
      .set('x-csrf-token', token)
      .send({
        name: 'Second Viewer',
        email: 'second.viewer@aeris.test',
        password: 'Second-Viewer-123',
        role: 'viewer',
      });
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('viewer');

    const detail = await viewer.get(`/api/v1/users/${created.body.data.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.email).toBe('second.viewer@aeris.test');
  });

  it('does not widen administrator reads for other roles', async () => {
    const users = await manager.get('/api/v1/users');
    expect(users.status).toBe(403);
    const audit = await manager.get('/api/v1/audit-logs');
    expect(audit.status).toBe(403);
  });
});
