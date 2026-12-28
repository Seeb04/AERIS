import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ActivityCategory, AuditLog, User } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { TaskBooking } from '../src/modules/scheduling/claim-model.js';
import { Schedule } from '../src/modules/scheduling/model.js';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

const ALL_DAYS = Array.from({ length: 7 }, (_, day) => ({
  dayOfWeek: day,
  startMinute: 8 * 60,
  endMinute: 18 * 60,
}));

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

async function seedBase({ dayOffset = 1, status = 'open' } = {}) {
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
    status,
  });
  const tech = await Resource.create({
    type: 'technician',
    code: 'TEC-01',
    name: 'Bilal Ahmed',
    qualifications: ['General'],
    workingHours: ALL_DAYS,
  });
  const bay = await Resource.create({
    type: 'bay',
    code: 'BAY-01',
    name: 'Bay 1',
    workingHours: ALL_DAYS,
  });
  const part = await Part.create({
    sku: 'P-205',
    name: 'Seal Kit B',
    onHandQty: 5,
    reorderThreshold: 1,
  });
  const first = await Task.create({
    code: 'T-01',
    workOrderId: workOrder.id,
    title: 'Initial assessment',
    durationMinutes: 60,
    status: 'pending',
    windowStart: pkt(dayOffset, 9),
    windowEnd: pkt(dayOffset, 17),
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
  });
  const second = await Task.create({
    code: 'T-02',
    workOrderId: workOrder.id,
    title: 'Electrical inspection',
    durationMinutes: 60,
    status: 'pending',
    windowStart: pkt(dayOffset, 9),
    windowEnd: pkt(dayOffset, 17),
    bayRequired: true,
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
    parts: [{ partId: part.id, requiredQty: 1 }],
  });
  return { client, aircraft, workOrder, tech, bay, part, first, second, dayOffset };
}

function book(scenario, taskId, startHour, endHour, extra = {}) {
  return deliver('/api/v1/schedules/manual-assignments', {
    taskId,
    technicianIds: [scenario.tech.id],
    startAt: pkt(scenario.dayOffset, startHour).toISOString(),
    endAt: pkt(scenario.dayOffset, endHour).toISOString(),
    ...extra,
  });
}

describe('work-order and task lifecycle', () => {
  it('never schedules or advances a draft work order through approval', async () => {
    const scenario = await seedBase({ status: 'draft' });

    let response = await deliver('/api/v1/schedules/proposals', {
      workOrderIds: [scenario.workOrder.id],
      horizon: {
        startAt: pkt(scenario.dayOffset, 9).toISOString(),
        endAt: pkt(scenario.dayOffset, 17).toISOString(),
      },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('NO_ELIGIBLE_TASKS');

    response = await book(scenario, scenario.first.id, 9, 10);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WORK_ORDER_NOT_OPEN');

    response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: scenario.first.id,
      technicianId: scenario.tech.id,
      activityCategoryId: '000000000000000000000000',
      startAt: pkt(scenario.dayOffset, 9).toISOString(),
      endAt: pkt(scenario.dayOffset, 10).toISOString(),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WORK_ORDER_NOT_OPEN');

    const stored = await WorkOrder.findById(scenario.workOrder.id);
    expect(stored.status).toBe('draft');
    expect(await Schedule.countDocuments({ status: 'approved' })).toBe(0);
  });

  it('derives work order status from live bookings and task progress', async () => {
    const scenario = await seedBase();

    let response = await book(scenario, scenario.first.id, 9, 10);
    expect(response.status).toBe(201);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('open');

    response = await book(scenario, scenario.second.id, 10, 11, { bayId: scenario.bay.id });
    expect(response.status).toBe(201);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('scheduled');

    response = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(200);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');

    response = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('scheduled');

    response = await deliver(`/api/v1/tasks/${scenario.second.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(200);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');

    const added = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Late addition',
      durationMinutes: 30,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(added.status).toBe(201);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');

    response = await deliver(`/api/v1/tasks/${scenario.second.id}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');

    response = await deliver(`/api/v1/tasks/${added.body.data.id}/status`, {
      status: 'cancelled',
    });
    expect(response.status).toBe(200);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('completed');
  });

  it('refuses to start an unscheduled or expired task and allows early start of a booked task', async () => {
    const scenario = await seedBase();

    let response = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_NOT_SCHEDULED');

    // A booking that already ended yesterday.
    await Task.updateOne({ _id: scenario.first.id }, { $set: { status: 'scheduled' } });
    await Schedule.create({
      kind: 'manual',
      status: 'approved',
      assignments: [
        {
          taskId: scenario.first.id,
          startAt: pkt(-1, 9),
          endAt: pkt(-1, 10),
          technicianIds: [scenario.tech.id],
          bayId: null,
          status: 'approved',
        },
      ],
    });
    response = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('BOOKING_EXPIRED');

    response = await book(scenario, scenario.second.id, 9, 10, { bayId: scenario.bay.id });
    expect(response.status).toBe(201);
    response = await deliver(`/api/v1/tasks/${scenario.second.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('in_progress');
    expect(response.body.data.progressPercent).toBeGreaterThanOrEqual(1);
    expect(response.body.data.startedAt).toBeTruthy();
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');
  });

  it('rejects the removed manual work-order transitions and completes after all tasks close', async () => {
    const scenario = await seedBase();

    let response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/status`, {
      status: 'scheduled',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_TRANSITION');

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_TRANSITION');

    expect((await book(scenario, scenario.first.id, 9, 10)).status).toBe(201);
    expect(
      (await book(scenario, scenario.second.id, 10, 11, { bayId: scenario.bay.id })).status,
    ).toBe(201);

    for (const taskId of [scenario.first.id, scenario.second.id]) {
      expect(
        (await deliver(`/api/v1/tasks/${taskId}/status`, { status: 'in_progress' })).status,
      ).toBe(200);
      expect(
        (await deliver(`/api/v1/tasks/${taskId}/status`, { status: 'completed' })).status,
      ).toBe(200);
    }

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('completed');
  });

  it('reports pending, cancelled and live-booked task counts on the work-order list', async () => {
    const scenario = await seedBase();
    expect((await book(scenario, scenario.first.id, 9, 10)).status).toBe(201);

    let response = await deliver(`/api/v1/tasks/${scenario.second.id}/status`, {
      status: 'cancelled',
    });
    expect(response.status).toBe(200);

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Pending extra',
      durationMinutes: 30,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(response.status).toBe(201);

    const list = await agent.get('/api/v1/work-orders');
    expect(list.status).toBe(200);
    const row = list.body.data.find((item) => item.id === scenario.workOrder.id);
    expect(row).toMatchObject({
      taskCount: 3,
      pendingTaskCount: 1,
      cancelledTaskCount: 1,
      bookedTaskCount: 1,
    });
  });

  it('keeps an in-progress work order in progress when an unbooked task is added', async () => {
    const scenario = await seedBase();
    expect((await book(scenario, scenario.first.id, 9, 10)).status).toBe(201);
    expect(
      (await book(scenario, scenario.second.id, 10, 11, { bayId: scenario.bay.id })).status,
    ).toBe(201);
    expect(
      (await deliver(`/api/v1/tasks/${scenario.first.id}/status`, { status: 'in_progress' }))
        .status,
    ).toBe(200);

    const added = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Unbooked task added mid-job',
      durationMinutes: 30,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(added.status).toBe(201);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('in_progress');
  });
});
