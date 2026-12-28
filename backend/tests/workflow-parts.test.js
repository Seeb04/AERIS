import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ActivityCategory, AuditLog, User } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { settleTaskBookings } from '../src/modules/maintenance/service.js';
import { Notification } from '../src/modules/notifications/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { TaskBooking } from '../src/modules/scheduling/claim-model.js';
import { Schedule } from '../src/modules/scheduling/model.js';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

let context;
let agent;

beforeAll(async () => {
  context = await startTestApp();
  await seedUser();
  agent = request.agent(context.app);
  expect((await login(agent)).status).toBe(200);
});

afterAll(async () => {
  await context.stop();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({ email: { $ne: 'admin@aeris.test' } }),
    Notification.deleteMany({}),
    Schedule.deleteMany({}),
    TaskBooking.deleteMany({}),
    Task.deleteMany({}),
    WorkOrder.deleteMany({}),
    Counter.deleteMany({}),
    Client.deleteMany({}),
    Aircraft.deleteMany({}),
    Resource.deleteMany({}),
    Part.deleteMany({}),
    InventoryMovement.deleteMany({}),
    AuditLog.deleteMany({}),
    ActivityCategory.deleteMany({}),
  ]);
});

async function deliver(path, body, method = 'post') {
  const header = await csrf(agent);
  return agent[method](path).set('x-csrf-token', header).send(body);
}

async function seedBase() {
  const client = await Client.create({ type: 'organization', displayName: 'Northstar Aviation' });
  const aircraft = await Aircraft.create({
    registration: 'PK-ABC',
    manufacturer: 'ATR',
    model: 'ATR 72-600',
    clientId: client.id,
  });
  const workOrder = await WorkOrder.create({
    code: 'WO-0001',
    clientId: client.id,
    aircraftId: aircraft.id,
    title: 'Routine inspection package',
    status: 'open',
  });
  const part = await Part.create({
    sku: 'P-205',
    name: 'Seal Kit B',
    onHandQty: 10,
    reorderThreshold: 1,
  });
  const task = await Task.create({
    code: 'T-01',
    workOrderId: workOrder.id,
    title: 'Part task',
    durationMinutes: 60,
    status: 'pending',
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
    parts: [{ partId: part.id, requiredQty: 2 }],
  });
  return { client, aircraft, workOrder, part, task };
}

describe('parts lifecycle', () => {
  it('excludes completed, cancelled and completed-work-order parts from demand', async () => {
    const scenario = await seedBase();
    await Task.create([
      {
        code: 'T-02',
        workOrderId: scenario.workOrder.id,
        title: 'Cancelled part task',
        durationMinutes: 60,
        status: 'cancelled',
        qualificationRequirements: [{ qualification: 'General', count: 1 }],
        parts: [{ partId: scenario.part.id, requiredQty: 1 }],
      },
      {
        code: 'T-03',
        workOrderId: scenario.workOrder.id,
        title: 'Completed part task',
        durationMinutes: 60,
        status: 'completed',
        qualificationRequirements: [{ qualification: 'General', count: 1 }],
        parts: [{ partId: scenario.part.id, requiredQty: 1 }],
      },
    ]);
    const closedOrder = await WorkOrder.create({
      code: 'WO-0002',
      clientId: scenario.client.id,
      aircraftId: scenario.aircraft.id,
      title: 'Closed job',
      status: 'completed',
    });
    await Task.create({
      code: 'T-01',
      workOrderId: closedOrder.id,
      title: 'Task on closed job',
      durationMinutes: 60,
      status: 'pending',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: scenario.part.id, requiredQty: 1 }],
    });

    const response = await agent.get('/api/v1/inventory/demand');
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({
      taskId: scenario.task.id,
      taskCode: 'T-01',
      taskStatus: 'pending',
      workOrderStatus: 'open',
      requiredQty: 2,
    });
  });

  it('refuses to issue parts to a closed task or beyond the required quantity', async () => {
    const scenario = await seedBase();
    const payload = {
      partId: scenario.part.id,
      workOrderId: scenario.workOrder.id,
      taskId: scenario.task.id,
    };

    let response = await deliver('/api/v1/inventory/issues', { ...payload, quantity: 3 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('OVER_ISSUE');
    expect(response.body.error.message).toMatch(/Only 2 unit/);

    response = await deliver('/api/v1/inventory/issues', { ...payload, quantity: 2 });
    expect(response.status).toBe(200);

    response = await deliver('/api/v1/inventory/issues', { ...payload, quantity: 1 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('OVER_ISSUE');

    await Task.updateOne({ _id: scenario.task.id }, { $set: { status: 'completed' } });
    response = await deliver('/api/v1/inventory/issues', { ...payload, quantity: 1 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_CLOSED');

    const reservation = await deliver('/api/v1/inventory/reservations', {
      partId: scenario.part.id,
      quantity: 1,
      workOrderId: scenario.workOrder.id,
      taskId: scenario.task.id,
    });
    expect(reservation.status).toBe(409);
    expect(reservation.body.error.code).toBe('TASK_CLOSED');

    const second = await Task.create({
      code: 'T-02',
      workOrderId: scenario.workOrder.id,
      title: 'Second part task',
      durationMinutes: 60,
      status: 'pending',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: scenario.part.id, requiredQty: 1 }],
    });
    await WorkOrder.updateOne({ _id: scenario.workOrder.id }, { $set: { status: 'cancelled' } });
    response = await deliver('/api/v1/inventory/issues', {
      partId: scenario.part.id,
      workOrderId: scenario.workOrder.id,
      taskId: second.id,
      quantity: 1,
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WORK_ORDER_CLOSED');
  });

  it('still releases remaining reservations when a task completes and reports what was released', async () => {
    const scenario = await seedBase();
    await Task.updateOne(
      { _id: scenario.task.id },
      { $set: { 'parts.0.requiredQty': 3 } },
    );

    let response = await deliver('/api/v1/inventory/reservations', {
      partId: scenario.part.id,
      quantity: 2,
      workOrderId: scenario.workOrder.id,
      taskId: scenario.task.id,
    });
    expect(response.status).toBe(201);

    response = await deliver('/api/v1/inventory/issues', {
      partId: scenario.part.id,
      quantity: 1,
      workOrderId: scenario.workOrder.id,
      taskId: scenario.task.id,
    });
    expect(response.status).toBe(200);

    let storedPart = await Part.findById(scenario.part.id);
    expect(storedPart.reservedQty).toBe(1);
    expect(storedPart.onHandQty).toBe(9);

    const taskDoc = await Task.findById(scenario.task.id);
    const actor = await User.findOne({ email: 'admin@aeris.test' });
    const result = await settleTaskBookings(
      taskDoc,
      { cancelled: false, actor, request: null },
      undefined,
    );
    expect(result.released).toEqual([
      { partId: String(scenario.part.id), sku: 'P-205', quantity: 1 },
    ]);

    storedPart = await Part.findById(scenario.part.id);
    expect(storedPart.reservedQty).toBe(0);
    const storedTask = await Task.findById(scenario.task.id);
    expect(storedTask.parts[0].reservedQty).toBe(0);
    expect(storedTask.parts[0].issuedQty).toBe(1);
  });
});
