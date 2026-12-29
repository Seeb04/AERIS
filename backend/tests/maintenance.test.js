import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';
import { TaskBooking } from '../src/modules/scheduling/claim-model.js';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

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
  await Promise.all([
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

// Wall-clock PKT (UTC+05:00) time `dayOffset` days from today.
function pkt(dayOffset, hour, minute = 0) {
  const nowPkt = new Date(Date.now() + 5 * 60 * 60 * 1000);
  return new Date(
    Date.UTC(
      nowPkt.getUTCFullYear(),
      nowPkt.getUTCMonth(),
      nowPkt.getUTCDate() + dayOffset,
      hour - 5,
      minute,
    ),
  );
}

async function post(path, body) {
  const header = await csrf(agent);
  const payload =
    path.endsWith('/tasks') &&
    body &&
    typeof body === 'object' &&
    !('qualificationRequirements' in body)
      ? { ...body, qualificationRequirements: [{ qualification: 'General', count: 1 }] }
      : body;
  return agent.post(path).set('x-csrf-token', header).send(payload);
}

async function patch(path, body) {
  const header = await csrf(agent);
  return agent.patch(path).set('x-csrf-token', header).send(body);
}

// Direct model booking: an approved live assignment in the near future.
async function bookTask(taskId) {
  const startAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
  await Schedule.create({
    kind: 'manual',
    status: 'approved',
    assignments: [
      { taskId, startAt, endAt, technicianIds: [], bayId: null, status: 'approved' },
    ],
  });
  await Task.updateOne({ _id: taskId }, { $set: { status: 'scheduled' } });
}

async function seedAircraft({
  clientName = 'Northstar Aviation',
  registration = 'PK-ABC',
} = {}) {
  const client = await Client.create({ type: 'organization', displayName: clientName });
  const aircraft = await Aircraft.create({
    registration,
    manufacturer: 'ATR',
    model: 'ATR 72-600',
    clientId: client.id,
  });
  return { client, aircraft };
}

async function createWorkOrder({ title = 'Routine inspection package', registration = 'PK-ABC' } = {}) {
  const { client, aircraft } = await seedAircraft({ registration });
  const response = await post('/api/v1/work-orders', {
    clientId: client.id,
    aircraftId: aircraft.id,
    title,
  });
  expect(response.status).toBe(201);
  return { workOrder: response.body.data, client, aircraft };
}

describe('work orders', () => {
  it('creates humans-readable codes and lists them with task counts', async () => {
    const { client, aircraft } = await seedAircraft();

    let response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Routine inspection package',
      priority: 'high',
    });
    expect(response.status).toBe(201);
    expect(response.body.data.code).toBe('WO-0001');
    expect(response.body.data.status).toBe('draft');

    const firstId = response.body.data.id;

    response = await post(`/api/v1/work-orders/${firstId}/tasks`, {
      title: 'Initial assessment',
      durationMinutes: 60,
    });
    expect(response.status).toBe(201);

    const second = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Electrical systems check',
    });
    expect(second.body.data.code).toBe('WO-0002');

    const list = await agent.get('/api/v1/work-orders?search=routine');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].taskCount).toBe(1);
    expect(list.body.data[0].clientId.displayName).toBe('Northstar Aviation');
  });

  it('creates a work order with inline tasks and keeps task numbering going', async () => {
    const { client, aircraft } = await seedAircraft();
    const part = await Part.create({ sku: 'P-205', name: 'Seal Kit B' });

    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Inline task job',
      priority: 'high',
      tasks: [
        {
          title: 'Initial assessment',
          durationMinutes: 60,
          bayRequired: true,
          qualificationRequirements: [{ qualification: 'Electrical', count: 1 }],
          parts: [{ partId: part.id, requiredQty: 2 }],
        },
        {
          title: 'Electrical inspection',
          durationMinutes: 120,
          windowStart: pkt(1, 9).toISOString(),
          windowEnd: pkt(1, 11).toISOString(),
          qualificationRequirements: [{ qualification: 'General', count: 1 }],
        },
      ],
    });

    expect(response.status).toBe(201);
    const orderId = response.body.data.id;
    const tasks = await agent.get(`/api/v1/work-orders/${orderId}/tasks`);
    expect(tasks.body.data).toHaveLength(2);
    expect(tasks.body.data[0]).toMatchObject({
      code: 'T-01',
      title: 'Initial assessment',
      durationMinutes: 60,
      bayRequired: true,
      status: 'pending',
    });
    expect(tasks.body.data[0].qualificationRequirements[0]).toMatchObject({
      qualification: 'Electrical',
      count: 1,
    });
    expect(tasks.body.data[0].parts[0].partId.sku).toBe('P-205');
    expect(tasks.body.data[1]).toMatchObject({ code: 'T-02', title: 'Electrical inspection' });

    const added = await post(`/api/v1/work-orders/${orderId}/tasks`, {
      title: 'Later task',
      durationMinutes: 30,
    });
    expect(added.status).toBe(201);
    expect(added.body.data.code).toBe('T-03');
  });

  it('rejects inline tasks referencing a missing part without creating the work order', async () => {
    const { client, aircraft } = await seedAircraft();

    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Bad part job',
      tasks: [
        {
          title: 'Initial assessment',
          durationMinutes: 60,
          qualificationRequirements: [{ qualification: 'General', count: 1 }],
          parts: [{ partId: '000000000000000000000000', requiredQty: 1 }],
        },
      ],
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REFERENCE');
    expect(await WorkOrder.countDocuments({})).toBe(0);
  });

  it('rejects an inline task whose window is shorter than its duration', async () => {
    const { client, aircraft } = await seedAircraft();
    const response = await post('/api/v1/work-orders', {
      clientId: client.id, aircraftId: aircraft.id, title: 'Short inline window',
      tasks: [{
        title: 'Needs two hours', durationMinutes: 120,
        windowStart: pkt(1, 9).toISOString(), windowEnd: pkt(1, 10).toISOString(),
        qualificationRequirements: [{ qualification: 'General', count: 1 }],
      }],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
  });

  it('falls back to the work order requested window for windowless inline and added tasks', async () => {
    const { client, aircraft } = await seedAircraft();
    const requestedStart = pkt(1, 9).toISOString();
    const requestedEnd = pkt(1, 11).toISOString();
    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Requested window job',
      requestedStart,
      requestedEnd,
      tasks: [
        {
          title: 'Windowless inline task',
          durationMinutes: 60,
          qualificationRequirements: [{ qualification: 'General', count: 1 }],
        },
      ],
    });
    expect(response.status).toBe(201);
    const orderId = response.body.data.id;

    const added = await post(`/api/v1/work-orders/${orderId}/tasks`, {
      title: 'Windowless added task',
      durationMinutes: 60,
    });
    expect(added.status).toBe(201);
    expect(new Date(added.body.data.windowStart).toISOString()).toBe(requestedStart);
    expect(new Date(added.body.data.windowEnd).toISOString()).toBe(requestedEnd);

    const tasks = await agent.get(`/api/v1/work-orders/${orderId}/tasks`);
    expect(tasks.status).toBe(200);
    const inline = tasks.body.data.find((task) => task.title === 'Windowless inline task');
    expect(new Date(inline.windowStart).toISOString()).toBe(requestedStart);
    expect(new Date(inline.windowEnd).toISOString()).toBe(requestedEnd);
  });

  it('keeps explicit task windows when the work order has a requested window', async () => {
    const { client, aircraft } = await seedAircraft();
    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Explicit task window job',
      requestedStart: pkt(1, 9).toISOString(),
      requestedEnd: pkt(1, 11).toISOString(),
      tasks: [
        {
          title: 'Own window inline task',
          durationMinutes: 60,
          windowStart: pkt(2, 9).toISOString(),
          windowEnd: pkt(2, 10).toISOString(),
          qualificationRequirements: [{ qualification: 'General', count: 1 }],
        },
      ],
    });
    expect(response.status).toBe(201);
    const orderId = response.body.data.id;
    const tasks = await agent.get(`/api/v1/work-orders/${orderId}/tasks`);
    const inline = tasks.body.data[0];
    expect(new Date(inline.windowStart).toISOString()).toBe(pkt(2, 9).toISOString());
    expect(new Date(inline.windowEnd).toISOString()).toBe(pkt(2, 10).toISOString());

    const added = await post(`/api/v1/work-orders/${orderId}/tasks`, {
      title: 'Own window added task',
      durationMinutes: 60,
      windowStart: pkt(3, 9).toISOString(),
      windowEnd: pkt(3, 10).toISOString(),
    });
    expect(added.status).toBe(201);
    expect(new Date(added.body.data.windowStart).toISOString()).toBe(pkt(3, 9).toISOString());
    expect(new Date(added.body.data.windowEnd).toISOString()).toBe(pkt(3, 10).toISOString());
  });

  it('rejects an inline task longer than the work order requested window', async () => {
    const { client, aircraft } = await seedAircraft();
    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Short requested window',
      requestedStart: pkt(1, 9).toISOString(),
      requestedEnd: pkt(1, 10).toISOString(),
      tasks: [
        {
          title: 'Needs two hours',
          durationMinutes: 120,
          qualificationRequirements: [{ qualification: 'General', count: 1 }],
        },
      ],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
    expect(await WorkOrder.countDocuments({})).toBe(0);
  });

  it('rejects a new task longer than the work order requested window', async () => {
    const { client, aircraft } = await seedAircraft();
    const created = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Short requested window job',
      requestedStart: pkt(1, 9).toISOString(),
      requestedEnd: pkt(1, 10).toISOString(),
    });
    expect(created.status).toBe(201);
    const response = await post(`/api/v1/work-orders/${created.body.data.id}/tasks`, {
      title: 'Needs two hours',
      durationMinutes: 120,
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
  });

  it('rejects work order requested windows outside working hours', async () => {
    const { client, aircraft } = await seedAircraft();
    await Resource.create({
      type: 'technician',
      code: 'TEC-HOURS',
      name: 'Shift Tech',
      qualifications: ['General'],
      workingHours: Array.from({ length: 7 }, (_, day) => ({
        dayOfWeek: day,
        startMinute: 8 * 60,
        endMinute: 18 * 60,
      })),
    });

    let response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Before shift',
      requestedStart: pkt(1, 7, 17).toISOString(),
      requestedEnd: pkt(1, 12, 17).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
    expect(response.body.error.message).toMatch(/working hours/);
    expect(await WorkOrder.countDocuments({})).toBe(0);

    const valid = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'During shift',
      requestedStart: pkt(1, 9).toISOString(),
      requestedEnd: pkt(1, 11).toISOString(),
    });
    expect(valid.status).toBe(201);

    response = await patch(`/api/v1/work-orders/${valid.body.data.id}`, {
      requestedStart: pkt(1, 7, 17).toISOString(),
      requestedEnd: pkt(1, 12, 17).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
    expect(response.body.error.message).toMatch(/working hours/);
  });

  it('rejects task windows that do not fit working hours for their duration', async () => {
    const { workOrder } = await createWorkOrder();
    await Resource.create({
      type: 'technician',
      code: 'TEC-HOURS-TASK',
      name: 'Task Shift Tech',
      qualifications: ['General'],
      workingHours: Array.from({ length: 7 }, (_, day) => ({
        dayOfWeek: day,
        startMinute: 8 * 60,
        endMinute: 18 * 60,
      })),
    });

    let response = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Before shift task',
      durationMinutes: 120,
      windowStart: pkt(1, 7, 18).toISOString(),
      windowEnd: pkt(1, 9, 18).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
    expect(response.body.error.message).toMatch(/working hours/);

    response = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Overnight task',
      durationMinutes: 120,
      windowStart: pkt(1, 17, 30).toISOString(),
      windowEnd: pkt(2, 8, 30).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
    expect(response.body.error.message).toMatch(/working hours/);

    const valid = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Shift task',
      durationMinutes: 120,
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
    });
    expect(valid.status).toBe(201);

    response = await patch(`/api/v1/tasks/${valid.body.data.id}`, {
      windowStart: pkt(1, 7, 18).toISOString(),
      windowEnd: pkt(1, 9, 18).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');
    expect(response.body.error.message).toMatch(/working hours/);
  });

  it('rejects an archived aircraft for a new work order', async () => {
    const { client, aircraft } = await seedAircraft();
    await Aircraft.updateOne({ _id: aircraft.id }, { $set: { isArchived: true } });

    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Archived aircraft job',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REFERENCE');
  });

  it('rejects an aircraft that does not belong to the selected client', async () => {
    const { aircraft } = await seedAircraft();
    const other = await Client.create({ type: 'organization', displayName: 'Indus Charter' });

    const response = await post('/api/v1/work-orders', {
      clientId: other.id,
      aircraftId: aircraft.id,
      title: 'Mismatched job',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('CLIENT_AIRCRAFT_MISMATCH');
  });

  it('paginates work orders and reports the total', async () => {
    const { client, aircraft } = await seedAircraft();
    await WorkOrder.create([
      { code: 'WO-1001', clientId: client.id, aircraftId: aircraft.id, title: 'First' },
      { code: 'WO-1002', clientId: client.id, aircraftId: aircraft.id, title: 'Second' },
      { code: 'WO-1003', clientId: client.id, aircraftId: aircraft.id, title: 'Third' },
    ]);

    const first = await agent.get('/api/v1/work-orders?limit=2');
    expect(first.status).toBe(200);
    expect(first.body.data).toHaveLength(2);
    expect(first.body.meta.total).toBe(3);

    const second = await agent.get('/api/v1/work-orders?limit=2&offset=2');
    expect(second.body.data).toHaveLength(1);
    expect(second.body.meta.total).toBe(3);
  });

  it('rejects an invalid work order payload', async () => {
    const response = await post('/api/v1/work-orders', { title: 'x' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a work order created with only a requested start', async () => {
    const { client, aircraft } = await seedAircraft();
    const response = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Half requested window',
      requestedStart: pkt(1, 9).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a work order update whose requested end is before its start', async () => {
    const { workOrder } = await createWorkOrder();
    const response = await patch(`/api/v1/work-orders/${workOrder.id}`, {
      requestedStart: pkt(1, 11).toISOString(),
      requestedEnd: pkt(1, 9).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a work order update with only a requested start', async () => {
    const { workOrder } = await createWorkOrder();
    const response = await patch(`/api/v1/work-orders/${workOrder.id}`, {
      requestedStart: pkt(1, 9).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('accepts a work order update with a valid requested window pair', async () => {
    const { workOrder } = await createWorkOrder();
    const response = await patch(`/api/v1/work-orders/${workOrder.id}`, {
      requestedStart: pkt(1, 9).toISOString(),
      requestedEnd: pkt(1, 11).toISOString(),
    });
    expect(response.status).toBe(200);
  });
});

describe('tasks and prerequisites', () => {
  it('refuses to start or complete a task while a prerequisite is open', async () => {
    const { workOrder } = await createWorkOrder();
    const prerequisite = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Prerequisite task',
      durationMinutes: 30,
    });
    const dependent = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Dependent task',
      durationMinutes: 30,
    });
    const prerequisiteId = prerequisite.body.data.id;
    const dependentId = dependent.body.data.id;

    const linked = await post(`/api/v1/tasks/${dependentId}/prerequisites`, {
      prerequisites: [prerequisiteId],
    });
    expect(linked.status).toBe(200);
    await bookTask(prerequisiteId);
    await bookTask(dependentId);

    let response = await post(`/api/v1/tasks/${dependentId}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PREREQUISITE_OPEN');

    await post(`/api/v1/tasks/${prerequisiteId}/status`, { status: 'in_progress' });
    await post(`/api/v1/tasks/${prerequisiteId}/status`, { status: 'completed' });

    response = await post(`/api/v1/tasks/${dependentId}/status`, { status: 'in_progress' });
    expect(response.status).toBe(200);
  });

  it('releases reserved parts and bookings when a task is cancelled', async () => {
    const { workOrder } = await createWorkOrder();
    const part = await Part.create({ sku: 'P-500', name: 'Filter', onHandQty: 5 });
    const created = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Part task',
      durationMinutes: 60,
      parts: [{ partId: part.id, requiredQty: 2 }],
    });
    const taskId = created.body.data.id;

    const reserved = await post('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId,
    });
    expect(reserved.status).toBe(201);
    expect((await Part.findById(part.id)).reservedQty).toBe(2);

    const schedule = await Schedule.create({
      kind: 'manual',
      status: 'approved',
      assignments: [
        {
          taskId,
          startAt: new Date('2026-12-14T06:00:00Z'),
          endAt: new Date('2026-12-14T07:00:00Z'),
          status: 'approved',
        },
      ],
    });
    await TaskBooking.create({ taskId, scheduleId: schedule.id });

    const cancelled = await post(`/api/v1/tasks/${taskId}/status`, { status: 'cancelled' });
    expect(cancelled.status).toBe(200);

    expect((await Part.findById(part.id)).reservedQty).toBe(0);
    const storedTask = await Task.findById(taskId);
    expect(storedTask.parts[0].reservedQty).toBe(0);
    const storedSchedule = await Schedule.findById(schedule.id);
    expect(storedSchedule.assignments[0].status).toBe('superseded');
    expect(storedSchedule.status).toBe('superseded');
    expect(storedSchedule.version).toBe(2);
    expect(await TaskBooking.countDocuments({ taskId })).toBe(0);
  });

  it('keeps a schedule approved when cancelling a task leaves another approved assignment', async () => {
    const { workOrder } = await createWorkOrder();
    const first = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'First task',
      durationMinutes: 60,
    });
    const second = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Second task',
      durationMinutes: 60,
    });
    const firstId = first.body.data.id;
    const secondId = second.body.data.id;

    const schedule = await Schedule.create({
      kind: 'manual',
      status: 'approved',
      assignments: [
        {
          taskId: firstId,
          startAt: new Date('2026-12-14T06:00:00Z'),
          endAt: new Date('2026-12-14T07:00:00Z'),
          status: 'approved',
        },
        {
          taskId: secondId,
          startAt: new Date('2026-12-14T08:00:00Z'),
          endAt: new Date('2026-12-14T09:00:00Z'),
          status: 'approved',
        },
      ],
    });

    const cancelled = await post(`/api/v1/tasks/${firstId}/status`, { status: 'cancelled' });
    expect(cancelled.status).toBe(200);

    const storedSchedule = await Schedule.findById(schedule.id);
    expect(storedSchedule.status).toBe('approved');
    expect(storedSchedule.version).toBe(2);
    expect(storedSchedule.assignments[0].status).toBe('superseded');
    expect(storedSchedule.assignments[1].status).toBe('approved');
  });

  it('refuses to edit parts while reserved stock is attached', async () => {
    const { workOrder } = await createWorkOrder();
    const part = await Part.create({ sku: 'P-610', name: 'Piston', onHandQty: 5 });
    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Piston task',
      durationMinutes: 60,
      parts: [{ partId: part.id, requiredQty: 2 }],
    });
    const taskId = task.body.data.id;
    await post('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId,
    });

    const renamed = await patch(`/api/v1/tasks/${taskId}`, {
      title: 'Renamed task',
      parts: [{ partId: part.id, requiredQty: 2 }],
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.title).toBe('Renamed task');
    expect((await Task.findById(taskId)).parts[0].reservedQty).toBe(2);

    const response = await patch(`/api/v1/tasks/${taskId}`, {
      parts: [{ partId: part.id, requiredQty: 3 }],
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_PARTS_IN_USE');
  });

  it('rejects duplicate part rows on task create and update', async () => {
    const { workOrder } = await createWorkOrder();
    const part = await Part.create({ sku: 'P-611', name: 'Gasket', onHandQty: 100 });
    const duplicate = [
      { partId: part.id, requiredQty: 50 },
      { partId: part.id, requiredQty: 50 },
    ];

    const created = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Duplicate parts task',
      durationMinutes: 60,
      parts: duplicate,
    });
    expect(created.status).toBe(400);
    expect(created.body.error.code).toBe('VALIDATION_ERROR');

    const single = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Single row task',
      durationMinutes: 60,
      parts: [{ partId: part.id, requiredQty: 50 }],
    });
    expect(single.status).toBe(201);

    const updated = await patch(`/api/v1/tasks/${single.body.data.id}`, {
      parts: duplicate,
    });
    expect(updated.status).toBe(400);
    expect(updated.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('treats case-variant part ids as the same part', async () => {
    const { workOrder } = await createWorkOrder();
    const part = await Part.create({ sku: 'P-612', name: 'Bearing', onHandQty: 100 });
    const mixedCase = [
      { partId: part.id.toUpperCase(), requiredQty: 50 },
      { partId: part.id.toLowerCase(), requiredQty: 50 },
    ];

    const created = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Mixed-case duplicate task',
      durationMinutes: 60,
      parts: mixedCase,
    });
    expect(created.status).toBe(400);
    expect(created.body.error.code).toBe('VALIDATION_ERROR');

    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Reserved task',
      durationMinutes: 60,
      parts: [{ partId: part.id, requiredQty: 2 }],
    });
    const taskId = task.body.data.id;
    await post('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId,
    });

    const renamed = await patch(`/api/v1/tasks/${taskId}`, {
      title: 'Renamed reserved task',
      parts: [{ partId: part.id.toUpperCase(), requiredQty: 2 }],
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data.title).toBe('Renamed reserved task');
    expect((await Task.findById(taskId)).parts[0].reservedQty).toBe(2);
  });

  it('caps total qualification slots and rejects duplicate qualifications', async () => {
    const { workOrder } = await createWorkOrder();
    const capped = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Over cap task',
      durationMinutes: 60,
      qualificationRequirements: [
        { qualification: 'General', count: 20 },
        { qualification: 'Electrical', count: 20 },
      ],
    });
    expect(capped.status).toBe(400);
    expect(capped.body.error.code).toBe('VALIDATION_ERROR');

    const duplicate = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Duplicate qualification task',
      durationMinutes: 60,
      qualificationRequirements: [
        { qualification: 'Electrical', count: 1 },
        { qualification: 'Electrical', count: 1 },
      ],
    });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error.code).toBe('VALIDATION_ERROR');

    const valid = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Valid requirements task',
      durationMinutes: 60,
      qualificationRequirements: [
        { qualification: 'General', count: 2 },
        { qualification: 'Electrical', count: 1 },
      ],
    });
    expect(valid.status).toBe(201);

    const updatedCap = await patch(`/api/v1/tasks/${valid.body.data.id}`, {
      qualificationRequirements: [
        { qualification: 'General', count: 20 },
        { qualification: 'Electrical', count: 20 },
      ],
    });
    expect(updatedCap.status).toBe(400);
    expect(updatedCap.body.error.code).toBe('VALIDATION_ERROR');

    const updatedDuplicate = await patch(`/api/v1/tasks/${valid.body.data.id}`, {
      qualificationRequirements: [
        { qualification: 'General', count: 1 },
        { qualification: 'General', count: 1 },
      ],
    });
    expect(updatedDuplicate.status).toBe(400);
    expect(updatedDuplicate.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('creates sequential task codes with requirements', async () => {
    const { workOrder } = await createWorkOrder();
    const part = await Part.create({ sku: 'P-205', name: 'Seal Kit B' });

    let response = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Initial assessment',
      durationMinutes: 60,
    });
    expect(response.status).toBe(201);
    expect(response.body.data.code).toBe('T-01');

    response = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Electrical inspection',
      durationMinutes: 120,
      bayRequired: true,
      qualificationRequirements: [
        { qualification: 'Electrical', count: 1 },
        { qualification: 'General', count: 1 },
      ],
      parts: [{ partId: part.id, requiredQty: 3 }],
    });
    expect(response.status).toBe(201);
    expect(response.body.data.code).toBe('T-02');
    expect(response.body.data.parts[0].partId.sku).toBe('P-205');

    const tasks = await agent.get(`/api/v1/work-orders/${workOrder.id}/tasks`);
    expect(tasks.body.data).toHaveLength(2);
  });

  it('rejects self, cross-work-order, and cyclic prerequisites', async () => {
    const { workOrder } = await createWorkOrder();
    const first = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'First task',
      durationMinutes: 60,
    });
    const second = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Second task',
      durationMinutes: 60,
    });

    let response = await post(`/api/v1/tasks/${first.body.data.id}/prerequisites`, {
      prerequisites: [first.body.data.id],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PREREQUISITE_SELF');

    response = await post(`/api/v1/tasks/${first.body.data.id}/prerequisites`, {
      prerequisites: [second.body.data.id],
    });
    expect(response.status).toBe(200);

    response = await post(`/api/v1/tasks/${second.body.data.id}/prerequisites`, {
      prerequisites: [first.body.data.id],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PREREQUISITE_CYCLE');

    const other = await createWorkOrder({ title: 'Another job', registration: 'PK-DEF' });
    const foreign = await post(`/api/v1/work-orders/${other.workOrder.id}/tasks`, {
      title: 'Foreign task',
      durationMinutes: 30,
    });

    response = await post(`/api/v1/tasks/${first.body.data.id}/prerequisites`, {
      prerequisites: [foreign.body.data.id],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_PREREQUISITE');
  });
});

describe('status transitions', () => {
  it('walks a work order and its tasks through the approved lifecycle', async () => {
    const { workOrder } = await createWorkOrder();
    const technician = await Resource.create({
      type: 'technician',
      code: 'TEC-LC',
      name: 'Lifecycle Tech',
      qualifications: ['General'],
      workingHours: Array.from({ length: 7 }, (_, day) => ({
        dayOfWeek: day,
        startMinute: 0,
        endMinute: 24 * 60,
      })),
    });
    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Only task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(task.status).toBe(201);
    const taskId = task.body.data.id;

    let response = await post(`/api/v1/work-orders/${workOrder.id}/status`, { status: 'open' });
    expect(response.body.data.status).toBe('open');

    response = await post(`/api/v1/work-orders/${workOrder.id}/status`, { status: 'completed' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('WORK_ORDER_TASKS_OPEN');

    response = await post(`/api/v1/work-orders/${workOrder.id}/status`, {
      status: 'scheduled',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_TRANSITION');

    const startAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
    response = await post('/api/v1/schedules/manual-assignments', {
      taskId,
      technicianIds: [technician.id],
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
    });
    expect(response.status).toBe(201);
    expect((await WorkOrder.findById(workOrder.id)).status).toBe('scheduled');

    response = await post(`/api/v1/tasks/${taskId}/status`, { status: 'in_progress' });
    expect(response.status).toBe(200);
    expect(response.body.data.progressPercent).toBe(1);
    expect((await WorkOrder.findById(workOrder.id)).status).toBe('in_progress');

    response = await post(`/api/v1/tasks/${taskId}/status`, { status: 'completed' });
    expect(response.body.data.progressPercent).toBe(100);
    expect((await WorkOrder.findById(workOrder.id)).status).toBe('in_progress');

    response = await post(`/api/v1/work-orders/${workOrder.id}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('completed');
  });

  it('clamps progress to 99 when starting and stores 100 on completion', async () => {
    const { workOrder } = await createWorkOrder();
    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Progress clamp',
      durationMinutes: 30,
    });
    const taskId = task.body.data.id;
    await bookTask(taskId);

    let response = await post(`/api/v1/tasks/${taskId}/status`, {
      status: 'in_progress',
      progressPercent: 100,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.progressPercent).toBe(99);

    response = await post(`/api/v1/tasks/${taskId}/status`, { status: 'completed' });
    expect(response.status).toBe(200);
    expect(response.body.data.progressPercent).toBe(100);
  });

  it('refuses to complete a work order while tasks are open', async () => {
    const { workOrder } = await createWorkOrder();
    await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Still open',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });

    await post(`/api/v1/work-orders/${workOrder.id}/status`, { status: 'open' });
    const response = await post(`/api/v1/work-orders/${workOrder.id}/status`, {
      status: 'completed',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('WORK_ORDER_TASKS_OPEN');
  });

  it('blocks edits on a completed task', async () => {
    const { workOrder } = await createWorkOrder();
    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Finish me',
      durationMinutes: 30,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const taskId = task.body.data.id;
    await bookTask(taskId);

    await post(`/api/v1/tasks/${taskId}/status`, { status: 'in_progress' });
    await post(`/api/v1/tasks/${taskId}/status`, { status: 'completed' });

    const response = await patch(`/api/v1/tasks/${taskId}`, { title: 'Renamed' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('TASK_CLOSED');
  });

  it('rejects a zero-duration task', async () => {
    const { workOrder } = await createWorkOrder();
    const response = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Impossible duration',
      durationMinutes: 0,
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('completes an open work order after its last task is cancelled', async () => {
    const { workOrder } = await createWorkOrder();
    await post(`/api/v1/work-orders/${workOrder.id}/status`, { status: 'open' });
    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Cancel me', durationMinutes: 30,
    });
    await post(`/api/v1/tasks/${task.body.data.id}/status`, { status: 'cancelled' });
    const response = await post(`/api/v1/work-orders/${workOrder.id}/status`, { status: 'completed' });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('completed');
  });

  it('keeps draft work orders from completing directly', async () => {
    const { workOrder } = await createWorkOrder();
    const response = await post(`/api/v1/work-orders/${workOrder.id}/status`, { status: 'completed' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_TRANSITION');
  });
});

describe('maintenance permissions', () => {
  it('lets a technician read work orders but not create them', async () => {
    await seedUser({ name: 'Tech User', email: 'tech@aeris.test', role: 'technician' });
    const technician = request.agent(context.app);
    const loggedIn = await login(technician, { email: 'tech@aeris.test' });
    expect(loggedIn.status).toBe(200);

    const read = await technician.get('/api/v1/work-orders');
    expect(read.status).toBe(200);

    const header = await csrf(technician);
    const write = await technician
      .post('/api/v1/work-orders')
      .set('x-csrf-token', header)
      .send({ clientId: '000000000000000000000000', aircraftId: '000000000000000000000001', title: 'Blocked' });
    expect(write.status).toBe(403);
  });
});

describe('technician task access', () => {
  it('lets a linked technician see and progress only their own assigned tasks', async () => {
    const { workOrder } = await createWorkOrder({ title: 'Technician job' });
    const technician = await Resource.create({
      type: 'technician',
      code: 'TEC-77',
      name: 'Site Technician',
      qualifications: ['General'],
      workingHours: [{ dayOfWeek: 0, startMinute: 480, endMinute: 1080 }],
    });

    const assigned = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Assigned task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const other = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Other task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const startAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
    await Schedule.create({
      kind: 'initial',
      status: 'approved',
      assignments: [
        {
          taskId: assigned.body.data.id,
          startAt,
          endAt,
          technicianIds: [technician.id],
          bayId: null,
          status: 'approved',
        },
      ],
    });

    await seedUser({
      name: 'Site Technician',
      email: 'tech-site@aeris.test',
      role: 'technician',
      technicianId: technician.id,
    });
    const technicianAgent = request.agent(context.app);
    await login(technicianAgent, { email: 'tech-site@aeris.test' });

    const mine = await technicianAgent.get('/api/v1/tasks/mine');
    expect(mine.status).toBe(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].code).toBe('T-01');
    expect(mine.body.data[0].assignment).toBeTruthy();

    let response = await technicianAgent.get(`/api/v1/tasks/${assigned.body.data.id}`);
    expect(response.status).toBe(200);

    response = await technicianAgent.get(`/api/v1/tasks/${other.body.data.id}`);
    expect(response.status).toBe(403);

    const otherHeader = await csrf(technicianAgent);
    response = await technicianAgent
      .patch(`/api/v1/tasks/${other.body.data.id}/progress`)
      .set('x-csrf-token', otherHeader)
      .send({ progressPercent: 25 });
    expect(response.status).toBe(403);

    const otherCancelHeader = await csrf(technicianAgent);
    response = await technicianAgent
      .post(`/api/v1/tasks/${other.body.data.id}/status`)
      .set('x-csrf-token', otherCancelHeader)
      .send({ status: 'cancelled' });
    expect(response.status).toBe(403);

    const header = await csrf(technicianAgent);
    response = await technicianAgent
      .post(`/api/v1/tasks/${assigned.body.data.id}/status`)
      .set('x-csrf-token', header)
      .send({ status: 'in_progress' });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('in_progress');

    const cancelHeader = await csrf(technicianAgent);
    response = await technicianAgent
      .post(`/api/v1/tasks/${assigned.body.data.id}/status`)
      .set('x-csrf-token', cancelHeader)
      .send({ status: 'cancelled' });
    expect(response.status).toBe(403);
  });

  it('scopes technician task lists and hides client email', async () => {
    const { workOrder, client } = await createWorkOrder({ title: 'Scoped job' });
    await Client.updateOne(
      { _id: client.id },
      { $set: { email: 'ops@northstar.test' } },
    );
    const technician = await Resource.create({
      type: 'technician',
      code: 'TEC-SCOPE',
      name: 'Scoped Technician',
      qualifications: ['General'],
      workingHours: [{ dayOfWeek: 0, startMinute: 480, endMinute: 1080 }],
    });

    const assigned = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Assigned task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const other = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Other task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(assigned.status).toBe(201);
    expect(other.status).toBe(201);
    const startAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
    await Schedule.create({
      kind: 'initial',
      status: 'approved',
      assignments: [
        {
          taskId: assigned.body.data.id,
          startAt,
          endAt,
          technicianIds: [technician.id],
          bayId: null,
          status: 'approved',
        },
      ],
    });
    await seedUser({
      name: 'Scoped Technician',
      email: 'tech-scope@aeris.test',
      role: 'technician',
      technicianId: technician.id,
    });
    const technicianAgent = request.agent(context.app);
    const loggedIn = await login(technicianAgent, { email: 'tech-scope@aeris.test' });
    expect(loggedIn.status).toBe(200);

    let response = await technicianAgent.get(`/api/v1/work-orders/${workOrder.id}/tasks`);
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].code).toBe('T-01');
    expect(response.body.data[0].id).toBe(assigned.body.data.id);

    response = await technicianAgent.get(`/api/v1/work-orders/${workOrder.id}`);
    expect(response.status).toBe(200);
    expect(response.body.data.clientId.email).toBeUndefined();

    response = await agent.get(`/api/v1/work-orders/${workOrder.id}`);
    expect(response.status).toBe(200);
    expect(response.body.data.clientId.email).toBe('ops@northstar.test');

    const allTasks = await agent.get(`/api/v1/work-orders/${workOrder.id}/tasks`);
    expect(allTasks.status).toBe(200);
    expect(allTasks.body.data).toHaveLength(2);
  });

  it('returns no tasks to a technician with no linked resource', async () => {
    const { workOrder } = await createWorkOrder({ title: 'Unlinked job' });
    await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Unassigned task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    await seedUser({
      name: 'Unlinked Technician',
      email: 'tech-unlinked@aeris.test',
      role: 'technician',
    });
    const technicianAgent = request.agent(context.app);
    await login(technicianAgent, { email: 'tech-unlinked@aeris.test' });

    const response = await technicianAgent.get(`/api/v1/work-orders/${workOrder.id}/tasks`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });
});

describe('task listing filters', () => {
  it('accepts multiple statuses and returns all matching tasks', async () => {
    const { workOrder } = await createWorkOrder();
    const first = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Pending task',
      durationMinutes: 30,
    });
    const second = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Scheduled task',
      durationMinutes: 30,
    });
    const third = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Completed task',
      durationMinutes: 30,
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(third.status).toBe(201);

    await Task.updateOne({ _id: second.body.data.id }, { $set: { status: 'scheduled' } });
    await Task.updateOne({ _id: third.body.data.id }, { $set: { status: 'completed' } });

    const list = await agent.get('/api/v1/tasks?status=pending,scheduled');
    expect(list.status).toBe(200);
    expect(list.body.data.map((task) => task.title).sort()).toEqual([
      'Pending task',
      'Scheduled task',
    ]);

    const limited = await agent.get('/api/v1/tasks?status=pending,scheduled&limit=1');
    expect(limited.status).toBe(200);
    expect(limited.body.data).toHaveLength(1);

    const invalid = await agent.get('/api/v1/tasks?status=wizard');
    expect(invalid.status).toBe(400);
  });
});

describe('work order availability indicators', () => {
  it('loads the availability context once for a batch of work orders', async () => {
    const first = await createWorkOrder({ title: 'Batch one', registration: 'PK-B1' });
    const second = await createWorkOrder({ title: 'Batch two', registration: 'PK-B2' });
    const window = {
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
    };
    await post(`/api/v1/work-orders/${first.workOrder.id}/tasks`, {
      title: 'Batch task one',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      ...window,
    });
    await post(`/api/v1/work-orders/${second.workOrder.id}/tasks`, {
      title: 'Batch task two',
      durationMinutes: 60,
      bayRequired: true,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      ...window,
    });

    const spy = vi.spyOn(Schedule, 'find');
    let calls = 0;
    try {
      const response = await agent.get(
        `/api/v1/work-orders/availability?workOrderIds=${first.workOrder.id},${second.workOrder.id}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.data).toHaveLength(2);
      calls = spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(1);
  });

  it('reports conflicting staffing requirements for a requested window', async () => {
    const { workOrder } = await createWorkOrder({ title: 'Availability job' });
    const task = await post(`/api/v1/work-orders/${workOrder.id}/tasks`, {
      title: 'Avionics task',
      durationMinutes: 60,
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
      qualificationRequirements: [{ qualification: 'Avionics', count: 1 }],
    });
    expect(task.status).toBe(201);

    const response = await agent.get(`/api/v1/work-orders/${workOrder.id}/availability`);
    expect(response.status).toBe(200);
    const row = response.body.data.tasks.find(
      (item) => String(item.taskId) === String(task.body.data.id),
    );
    expect(row.status).toBe('conflict');
    expect(row.reasons[0]).toContain('Avionics');
  });

  it('uses the work order requested window for tasks without their own window', async () => {
    const { client, aircraft } = await seedAircraft({ registration: 'PK-AV1' });
    const requestedStart = pkt(1, 9).toISOString();
    const requestedEnd = pkt(1, 11).toISOString();
    const created = await post('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Availability fallback job',
      requestedStart,
      requestedEnd,
    });
    expect(created.status).toBe(201);
    const orderId = created.body.data.id;
    const windowless = await Task.create({
      code: 'T-01',
      workOrderId: orderId,
      title: 'Windowless task',
      durationMinutes: 60,
      status: 'pending',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const explicitStart = pkt(2, 9).toISOString();
    const explicitEnd = pkt(2, 10).toISOString();
    const explicit = await Task.create({
      code: 'T-02',
      workOrderId: orderId,
      title: 'Explicit window task',
      durationMinutes: 60,
      status: 'pending',
      windowStart: new Date(explicitStart),
      windowEnd: new Date(explicitEnd),
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });

    const response = await agent.get(`/api/v1/work-orders/${orderId}/availability`);
    expect(response.status).toBe(200);
    const fallbackRow = response.body.data.tasks.find(
      (item) => String(item.taskId) === String(windowless.id),
    );
    expect(new Date(fallbackRow.window.startAt).toISOString()).toBe(requestedStart);
    expect(new Date(fallbackRow.window.endAt).toISOString()).toBe(requestedEnd);
    const explicitRow = response.body.data.tasks.find(
      (item) => String(item.taskId) === String(explicit.id),
    );
    expect(new Date(explicitRow.window.startAt).toISOString()).toBe(explicitStart);
    expect(new Date(explicitRow.window.endAt).toISOString()).toBe(explicitEnd);
  });

  it('returns batched counts for the work-order list', async () => {
    const first = await createWorkOrder({ title: 'Batch conflicting job' });
    const second = await createWorkOrder({
      title: 'Batch unchecked job',
      registration: 'PK-DEF',
    });
    const conflicting = await post(`/api/v1/work-orders/${first.workOrder.id}/tasks`, {
      title: 'Avionics task',
      durationMinutes: 60,
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
      qualificationRequirements: [{ qualification: 'Avionics', count: 1 }],
    });
    expect(conflicting.status).toBe(201);
    const unchecked = await post(`/api/v1/work-orders/${second.workOrder.id}/tasks`, {
      title: 'No window task',
      durationMinutes: 60,
    });
    expect(unchecked.status).toBe(201);

    const response = await agent
      .get('/api/v1/work-orders/availability')
      .query({ workOrderIds: `${first.workOrder.id},${second.workOrder.id}` });

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(2);
    const firstRow = response.body.data.find(
      (row) => String(row.workOrderId) === String(first.workOrder.id),
    );
    expect(firstRow).toMatchObject({ conflictCount: 1, uncheckedCount: 0 });
    const secondRow = response.body.data.find(
      (row) => String(row.workOrderId) === String(second.workOrder.id),
    );
    // No-window tasks are now evaluated over the default horizon; with no staff it is a conflict.
    expect(secondRow).toMatchObject({ conflictCount: 1, uncheckedCount: 0 });
  });

  it('bulk-loads tasks and parts for a batch of work orders', async () => {
    const part = await Part.create({ sku: 'P-900', name: 'Batch part', onHandQty: 10 });
    const first = await createWorkOrder({ title: 'Batch load one', registration: 'PK-N1' });
    const second = await createWorkOrder({ title: 'Batch load two', registration: 'PK-N2' });
    const window = {
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
    };
    const firstTask = await post(`/api/v1/work-orders/${first.workOrder.id}/tasks`, {
      title: 'First part task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: part.id, requiredQty: 1 }],
      ...window,
    });
    expect(firstTask.status).toBe(201);
    const secondTask = await post(`/api/v1/work-orders/${second.workOrder.id}/tasks`, {
      title: 'Second part task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: part.id, requiredQty: 1 }],
      ...window,
    });
    expect(secondTask.status).toBe(201);

    const taskSpy = vi.spyOn(Task, 'find');
    const partSpy = vi.spyOn(Part, 'find');
    try {
      const response = await agent.get(
        `/api/v1/work-orders/availability?workOrderIds=${first.workOrder.id},${second.workOrder.id}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.data).toHaveLength(2);
      expect(taskSpy.mock.calls.length).toBe(1);
      expect(partSpy.mock.calls.length).toBe(1);
    } finally {
      taskSpy.mockRestore();
      partSpy.mockRestore();
    }
  });

  it('marks unknown work order ids as missing alongside valid rows', async () => {
    const { workOrder } = await createWorkOrder({ title: 'Known batch job' });
    const unknownId = '000000000000000000000099';
    const response = await agent.get(
      `/api/v1/work-orders/availability?workOrderIds=${workOrder.id},${unknownId}`,
    );

    expect(response.status).toBe(200);
    const knownRow = response.body.data.find(
      (row) => String(row.workOrderId) === String(workOrder.id),
    );
    const missingRow = response.body.data.find(
      (row) => String(row.workOrderId) === unknownId,
    );
    expect(knownRow).toBeDefined();
    expect(knownRow.missing).toBeUndefined();
    expect(missingRow).toMatchObject({
      workOrderId: unknownId,
      tasks: [],
      conflictCount: 0,
      uncheckedCount: 0,
      missing: true,
    });
  });

  it('propagates task lookup failures during batch availability', async () => {
    const { workOrder } = await createWorkOrder({ title: 'Failing batch job' });
    const taskSpy = vi.spyOn(Task, 'find').mockRejectedValueOnce(new Error('task lookup failed'));
    try {
      const response = await agent.get(
        `/api/v1/work-orders/availability?workOrderIds=${workOrder.id}`,
      );
      expect(response.status).toBe(500);
      expect(response.body.error?.code).toBe('INTERNAL_ERROR');
    } finally {
      taskSpy.mockRestore();
    }
  });
});
