import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuditLog } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';
import { TaskBooking } from '../src/modules/scheduling/claim-model.js';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

const activityState = vi.hoisted(() => ({ fail: false }));

vi.mock('../src/modules/maintenance/activity.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    recordWorkOrderActivity: async (params) => {
      if (activityState.fail) {
        throw new Error('activity write failed');
      }
      return actual.recordWorkOrderActivity(params);
    },
  };
});

let context;
let agent;

beforeAll(async () => {
  context = await startTestApp();
  await seedUser();
  agent = request.agent(context.app);
  const response = await login(agent);
  expect(response.status).toBe(200);
});

afterAll(async () => {
  await context.stop();
});

beforeEach(async () => {
  activityState.fail = false;
  await Promise.all([
    AuditLog.deleteMany({}),
    WorkOrder.deleteMany({}),
    Task.deleteMany({}),
    Counter.deleteMany({}),
    Client.deleteMany({}),
    Aircraft.deleteMany({}),
    Part.deleteMany({}),
    Resource.deleteMany({}),
    Schedule.deleteMany({}),
    TaskBooking.deleteMany({}),
  ]);
});

async function post(path, body) {
  const header = await csrf(agent);
  const payload =
    path.endsWith('/tasks') && body && typeof body === 'object' && !('qualificationRequirements' in body)
      ? { ...body, qualificationRequirements: [{ qualification: 'General', count: 1 }] }
      : body;
  return agent.post(path).set('x-csrf-token', header).send(payload);
}

async function patch(path, body) {
  const header = await csrf(agent);
  return agent.patch(path).set('x-csrf-token', header).send(body);
}

async function createWorkOrderWithTask(title) {
  const client = await Client.create({ type: 'organization', displayName: 'Northstar Aviation' });
  const aircraft = await Aircraft.create({
    registration: 'PK-ABC',
    manufacturer: 'ATR',
    model: 'ATR 72-600',
    clientId: client.id,
  });
  const workOrder = await post('/api/v1/work-orders', {
    clientId: client.id,
    aircraftId: aircraft.id,
    title: 'Transactional job',
  });
  expect(workOrder.status).toBe(201);
  const task = await post(`/api/v1/work-orders/${workOrder.body.data.id}/tasks`, {
    title,
    durationMinutes: 30,
  });
  expect(task.status).toBe(201);
  return { workOrderId: workOrder.body.data.id, taskId: task.body.data.id };
}

describe('transactional task mutations', () => {
  it('rolls back a task update when activity recording fails', async () => {
    const { taskId } = await createWorkOrderWithTask('Original title');

    activityState.fail = true;
    let response;
    try {
      response = await patch(`/api/v1/tasks/${taskId}`, { title: 'Should not stick' });
    } finally {
      activityState.fail = false;
    }
    expect(response.status).toBe(500);

    const reloaded = await agent.get(`/api/v1/tasks/${taskId}`);
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.data.title).toBe('Original title');

    response = await patch(`/api/v1/tasks/${taskId}`, { title: 'Applied title' });
    expect(response.status).toBe(200);
    expect(response.body.data.title).toBe('Applied title');
    expect(await AuditLog.findOne({ action: 'task.updated' })).toBeTruthy();
  });

  it('rolls back task creation when activity recording fails', async () => {
    const client = await Client.create({ type: 'organization', displayName: 'Northstar Aviation' });
    const aircraft = await Aircraft.create({
      registration: 'PK-ABC',
      manufacturer: 'ATR',
      model: 'ATR 72-600',
      clientId: client.id,
    });
    const workOrder = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Transactional job',
    });
    expect(workOrder.status).toBe(201);
    const workOrderId = workOrder.body.data.id;

    activityState.fail = true;
    let response;
    try {
      response = await post(`/api/v1/work-orders/${workOrderId}/tasks`, {
        title: 'Rolled back task',
        durationMinutes: 30,
      });
    } finally {
      activityState.fail = false;
    }
    expect(response.status).toBe(500);
    expect(await Task.countDocuments({ workOrderId })).toBe(0);

    response = await post(`/api/v1/work-orders/${workOrderId}/tasks`, {
      title: 'Kept task',
      durationMinutes: 30,
    });
    expect(response.status).toBe(201);
    expect(response.body.data.code).toBe('T-01');
    expect(await AuditLog.findOne({ action: 'task.created' })).toBeTruthy();
  });

  it('rolls back prerequisite updates when activity recording fails', async () => {
    const { workOrderId, taskId } = await createWorkOrderWithTask('Dependent task');
    const prerequisite = await post(`/api/v1/work-orders/${workOrderId}/tasks`, {
      title: 'Prerequisite task',
      durationMinutes: 30,
    });
    expect(prerequisite.status).toBe(201);
    const prerequisiteId = prerequisite.body.data.id;

    activityState.fail = true;
    let response;
    try {
      response = await post(`/api/v1/tasks/${taskId}/prerequisites`, {
        prerequisites: [prerequisiteId],
      });
    } finally {
      activityState.fail = false;
    }
    expect(response.status).toBe(500);
    expect((await Task.findById(taskId)).prerequisites).toHaveLength(0);

    response = await post(`/api/v1/tasks/${taskId}/prerequisites`, {
      prerequisites: [prerequisiteId],
    });
    expect(response.status).toBe(200);
    expect(response.body.data.prerequisites.map((item) => item.id)).toEqual([prerequisiteId]);
    expect(await AuditLog.findOne({ action: 'task.prerequisites_updated' })).toBeTruthy();
  });
});
