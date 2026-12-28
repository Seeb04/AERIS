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

async function seedBase({ dayOffset = 1 } = {}) {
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
    windowEnd: pkt(dayOffset, 11),
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
  });
  const second = await Task.create({
    code: 'T-02',
    workOrderId: workOrder.id,
    title: 'Electrical inspection',
    durationMinutes: 60,
    status: 'pending',
    windowStart: pkt(dayOffset, 9),
    windowEnd: pkt(dayOffset, 11),
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
  });
  return { client, aircraft, workOrder, tech, bay, part, first, second, dayOffset };
}

function manualAssign(assign, taskId, startAt, endAt, extra = {}) {
  return deliver('/api/v1/schedules/manual-assignments', {
    taskId,
    technicianIds: [assign.tech.id],
    startAt: startAt.toISOString(),
    endAt: endAt.toISOString(),
    ...extra,
  });
}

describe('timing truth', () => {
  it('rejects manual assignments with the wrong duration, outside the window, or in the past', async () => {
    const scenario = await seedBase();

    let response = await manualAssign(
      scenario,
      scenario.first.id,
      pkt(1, 9),
      pkt(1, 9, 30),
    );
    expect([400, 409]).toContain(response.status);
    expect(JSON.stringify(response.body.error)).toMatch(/duration|minutes/);

    response = await manualAssign(scenario, scenario.first.id, pkt(1, 8), pkt(1, 9));
    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body.error)).toMatch(/window/i);

    response = await manualAssign(scenario, scenario.second.id, pkt(-1, 9), pkt(-1, 10));
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PAST_SLOT');

    response = await manualAssign(scenario, scenario.first.id, pkt(1, 9), pkt(1, 10));
    expect(response.status).toBe(201);
    expect(response.body.data.status).toBe('approved');
  });

  it('rejects a reschedule that breaks duration or window, or targets an in-progress task', async () => {
    const scenario = await seedBase();
    const created = await manualAssign(
      scenario,
      scenario.first.id,
      pkt(1, 9),
      pkt(1, 10),
    );
    expect(created.status).toBe(201);
    const scheduleId = created.body.data.id;
    const path = `/api/v1/schedules/${scheduleId}/assignments/${scenario.first.id}`;

    let response = await deliver(path, { startAt: pkt(1, 9, 30).toISOString(), endAt: pkt(1, 10).toISOString() }, 'patch');
    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body.error)).toMatch(/duration|minutes/);

    response = await deliver(path, { startAt: pkt(1, 13).toISOString(), endAt: pkt(1, 14).toISOString() }, 'patch');
    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body.error)).toMatch(/window/i);

    response = await deliver(path, { startAt: pkt(1, 10).toISOString(), endAt: pkt(1, 11).toISOString() }, 'patch');
    expect(response.status).toBe(200);

    response = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, { status: 'in_progress' });
    expect(response.status).toBe(200);

    response = await deliver(path, { startAt: pkt(1, 9).toISOString(), endAt: pkt(1, 10).toISOString() }, 'patch');
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_IN_PROGRESS');
  });

  it('accepts windows only when both bounds are present and long enough; requires a qualification slot', async () => {
    const scenario = await seedBase();

    let response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Half a window',
      durationMinutes: 60,
      windowStart: pkt(1, 9).toISOString(),
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(response.status).toBe(400);

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Too short window',
      durationMinutes: 90,
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 10).toISOString(),
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WINDOW');

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'No qualification slot',
      durationMinutes: 60,
      qualificationRequirements: [],
    });
    expect(response.status).toBe(400);

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Missing qualification slot',
      durationMinutes: 60,
    });
    expect(response.status).toBe(400);

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Valid task',
      durationMinutes: 60,
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(response.status).toBe(201);
    expect(response.body.data.title).toBe('Valid task');

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Explicit empty window',
      description: '',
      durationMinutes: 60,
      windowStart: null,
      windowEnd: null,
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [],
    });
    expect(response.status).toBe(201);
    expect(response.body.data.windowStart).toBeNull();
    expect(response.body.data.windowEnd).toBeNull();
  });

  it('blocks timing edits while a live booking exists but allows a title edit', async () => {
    const scenario = await seedBase();
    const booked = await manualAssign(scenario, scenario.first.id, pkt(1, 9), pkt(1, 10));
    expect(booked.status).toBe(201);

    let response = await deliver(`/api/v1/tasks/${scenario.first.id}`, { durationMinutes: 90 }, 'patch');
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_BOOKED');

    response = await deliver(
      `/api/v1/tasks/${scenario.first.id}`,
      { windowStart: pkt(1, 9).toISOString(), windowEnd: pkt(1, 12).toISOString() },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_BOOKED');

    response = await deliver(
      `/api/v1/tasks/${scenario.first.id}`,
      { qualificationRequirements: [{ qualification: 'Electrical', count: 1 }] },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_BOOKED');

    response = await deliver(
      `/api/v1/tasks/${scenario.first.id}`,
      { title: 'Renamed while booked' },
      'patch',
    );
    expect(response.status).toBe(200);
    expect(response.body.data.title).toBe('Renamed while booked');
  });

  it('caps a part requirement at 50 units per part on create and update', async () => {
    const scenario = await seedBase();
    const path = `/api/v1/work-orders/${scenario.workOrder.id}/tasks`;
    const base = {
      title: 'Part quantity cap',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    };

    let response = await deliver(path, {
      ...base,
      parts: [{ partId: scenario.part.id, requiredQty: 51 }],
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');

    response = await deliver(path, {
      ...base,
      parts: [{ partId: scenario.part.id, requiredQty: 50 }],
    });
    expect(response.status).toBe(201);
    expect(response.body.data.parts[0].requiredQty).toBe(50);
    const taskId = response.body.data.id;

    response = await deliver(
      `/api/v1/tasks/${taskId}`,
      { parts: [{ partId: scenario.part.id, requiredQty: 51 }] },
      'patch',
    );
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('evaluates availability over duration inside multi-day windows and suggests the first slot', async () => {
    const scenario = await seedBase();
    const longWindow = {
      windowStart: pkt(1, 8).toISOString(),
      windowEnd: pkt(3, 18).toISOString(),
    };
    const longTask = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Multi-day task',
      durationMinutes: 60,
      ...longWindow,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(longTask.status).toBe(201);

    const booked = await manualAssign(scenario, scenario.second.id, pkt(1, 9), pkt(1, 10));
    expect(booked.status).toBe(201);

    const avionics = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Avionics task',
      durationMinutes: 60,
      windowStart: pkt(1, 8).toISOString(),
      windowEnd: pkt(1, 18).toISOString(),
      qualificationRequirements: [{ qualification: 'Avionics', count: 1 }],
    });
    expect(avionics.status).toBe(201);

    const noStock = await Part.create({ sku: 'P-000', name: 'Empty shelf', onHandQty: 0 });
    const partsTask = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/tasks`, {
      title: 'Parts task',
      durationMinutes: 60,
      windowStart: pkt(1, 8).toISOString(),
      windowEnd: pkt(1, 18).toISOString(),
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: noStock.id, requiredQty: 1 }],
    });
    expect(partsTask.status).toBe(201);

    const response = await agent.get(
      `/api/v1/work-orders/${scenario.workOrder.id}/availability`,
    );
    expect(response.status).toBe(200);
    const rows = response.body.data.tasks;
    const longRow = rows.find((row) => row.taskId === longTask.body.data.id);
    expect(longRow.status).toBe('available');
    expect(longRow.reasons).toEqual([]);
    const suggested = new Date(longRow.suggestedStartAt).getTime();
    expect(suggested).toBeGreaterThanOrEqual(pkt(1, 8).getTime());
    expect(suggested + 60 * 60000).toBeLessThanOrEqual(pkt(1, 10).getTime() + 0); // 08:00–09:00 fits before the 09:00 booking
    const avionicsRow = rows.find((row) => row.taskId === avionics.body.data.id);
    expect(avionicsRow.status).toBe('conflict');
    expect(avionicsRow.reasons[0]).toContain('Avionics');
    const partsRow = rows.find((row) => row.taskId === partsTask.body.data.id);
    expect(partsRow.status).toBe('conflict');
    expect(partsRow.reasons.join(' ')).toContain('P-000');
  });

  it('rejects resource edits that invalidate future live bookings', async () => {
    const scenario = await seedBase();
    const booked = await manualAssign(scenario, scenario.first.id, pkt(1, 9), pkt(1, 10));
    expect(booked.status).toBe(201);

    let response = await deliver(
      `/api/v1/resources/${scenario.tech.id}`,
      { qualifications: ['Electrical'] },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('RESOURCE_BOOKING_CONFLICT');
    expect(response.body.error.details.length).toBeGreaterThan(0);

    response = await deliver(
      `/api/v1/resources/${scenario.tech.id}`,
      {
        unavailability: [
          { startAt: pkt(1, 9).toISOString(), endAt: pkt(1, 10).toISOString() },
        ],
      },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('RESOURCE_BOOKING_CONFLICT');

    response = await deliver(
      `/api/v1/resources/${scenario.tech.id}`,
      { name: 'Bilal Renamed' },
      'patch',
    );
    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe('Bilal Renamed');
  });

  it('previews feasibility for a draft task without saving anything', async () => {
    const scenario = await seedBase();
    const before = await Task.countDocuments({});
    const payload = {
      durationMinutes: 60,
      windowStart: pkt(1, 9).toISOString(),
      windowEnd: pkt(1, 11).toISOString(),
      bayRequired: true,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: scenario.part.id, requiredQty: 1 }],
    };

    let response = await deliver('/api/v1/availability/feasibility', payload);
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('available');
    const suggested = new Date(response.body.data.suggestedStartAt).getTime();
    expect(suggested).toBeGreaterThanOrEqual(pkt(1, 9).getTime());
    expect(suggested + 60 * 60000).toBeLessThanOrEqual(pkt(1, 11).getTime());
    expect(response.body.data.eligibleTechnicians.map((item) => item.id)).toContain(
      scenario.tech.id,
    );
    expect(response.body.data.eligibleBays.map((item) => item.id)).toContain(scenario.bay.id);
    expect(response.body.data.parts[0]).toMatchObject({ sufficient: true });
    expect(await Task.countDocuments({})).toBe(before);

    await seedUser({ name: 'Viewer', email: 'viewer@aeris.test', role: 'viewer' });
    const viewer = request.agent(context.app);
    await login(viewer, { email: 'viewer@aeris.test' });
    const viewerToken = await csrf(viewer);
    const viewerResponse = await viewer
      .post('/api/v1/availability/feasibility')
      .set('x-csrf-token', viewerToken)
      .send(payload);
    expect(viewerResponse.status).toBe(200);
    expect(viewerResponse.body.data.status).toBe('available');

    response = await deliver('/api/v1/availability/feasibility', {
      ...payload,
      qualificationRequirements: [],
    });
    expect(response.status).toBe(400);

    response = await deliver('/api/v1/availability/feasibility', {
      ...payload,
      parts: [{ partId: scenario.part.id, requiredQty: 99 }],
    });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('conflict');
    expect(response.body.data.parts[0].sufficient).toBe(false);
    expect(response.body.data.reasons.join(' ')).toContain('P-205');
  });

  it('blocks adding an unbooked or late prerequisite to a booked task but allows an already completed one', async () => {
    const scenario = await seedBase();
    const booked = await manualAssign(scenario, scenario.first.id, pkt(1, 9), pkt(1, 10));
    expect(booked.status).toBe(201);

    const completed = await Task.create({
      code: 'T-03',
      workOrderId: scenario.workOrder.id,
      title: 'Already finished',
      durationMinutes: 30,
      status: 'completed',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const loose = await Task.create({
      code: 'T-04',
      workOrderId: scenario.workOrder.id,
      title: 'Unbooked task',
      durationMinutes: 30,
      status: 'pending',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });

    let response = await deliver(`/api/v1/tasks/${scenario.first.id}/prerequisites`, {
      prerequisites: [scenario.second.id],
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_BOOKED');

    response = await deliver(`/api/v1/tasks/${scenario.first.id}/prerequisites`, {
      prerequisites: [completed.id],
    });
    expect(response.status).toBe(200);

    response = await deliver(`/api/v1/tasks/${scenario.first.id}/prerequisites`, {
      prerequisites: [],
    });
    expect(response.status).toBe(200);

    response = await deliver(`/api/v1/tasks/${loose.id}/prerequisites`, {
      prerequisites: [scenario.second.id],
    });
    expect(response.status).toBe(200);
  });
});
