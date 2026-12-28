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

async function seedBase({ dayOffset = 1, workOrderStatus = 'open' } = {}) {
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
    status: workOrderStatus,
  });
  const tech = await Resource.create({
    type: 'technician',
    code: 'TEC-01',
    name: 'Bilal Ahmed',
    qualifications: ['General'],
    workingHours: ALL_DAYS,
  });
  const task = await Task.create({
    code: 'T-01',
    workOrderId: workOrder.id,
    title: 'Initial assessment',
    durationMinutes: 60,
    status: 'pending',
    windowStart: pkt(dayOffset, 9),
    windowEnd: pkt(dayOffset, 17),
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
  });
  return { client, aircraft, workOrder, tech, task, dayOffset };
}

function manualAssign(scenario, taskId, startHour, endHour) {
  return deliver('/api/v1/schedules/manual-assignments', {
    taskId,
    technicianIds: [scenario.tech.id],
    startAt: pkt(scenario.dayOffset, startHour).toISOString(),
    endAt: pkt(scenario.dayOffset, endHour).toISOString(),
  });
}

describe('progress, activity feed and assignment notifications', () => {
  it('returns a work-order activity feed in reverse chronological order with actors', async () => {
    const scenario = await seedBase({ workOrderStatus: 'draft' });
    await Task.deleteMany({});
    await WorkOrder.deleteMany({});

    let response = await deliver('/api/v1/work-orders', {
      clientId: scenario.client.id,
      aircraftId: scenario.aircraft.id,
      title: 'Activity job',
    });
    expect(response.status).toBe(201);
    const orderId = response.body.data.id;

    response = await deliver(`/api/v1/work-orders/${orderId}/status`, { status: 'open' });
    expect(response.status).toBe(200);

    response = await deliver(`/api/v1/work-orders/${orderId}/tasks`, {
      title: 'Activity task',
      durationMinutes: 60,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(response.status).toBe(201);
    const taskId = response.body.data.id;

    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId,
      technicianIds: [scenario.tech.id],
      startAt: pkt(1, 9).toISOString(),
      endAt: pkt(1, 10).toISOString(),
    });
    expect(response.status).toBe(201);

    expect(
      (await deliver(`/api/v1/tasks/${taskId}/status`, { status: 'in_progress' })).status,
    ).toBe(200);
    expect(
      (
        await deliver(
          `/api/v1/tasks/${taskId}/progress`,
          { progressPercent: 40 },
          'patch',
        )
      ).status,
    ).toBe(200);
    expect(
      (await deliver(`/api/v1/tasks/${taskId}/status`, { status: 'completed' })).status,
    ).toBe(200);
    expect(
      (await deliver(`/api/v1/work-orders/${orderId}/status`, { status: 'completed' })).status,
    ).toBe(200);

    response = await agent.get(`/api/v1/work-orders/${orderId}/activity`);
    expect(response.status).toBe(200);
    const actions = response.body.data.map((item) => item.action);
    expect(actions[0]).toBe('work_order.completed');
    expect(actions).toEqual(
      expect.arrayContaining([
        'work_order.created',
        'work_order.opened',
        'task.created',
        'schedule.approved',
        'task.started',
        'task.progress_updated',
        'task.completed',
        'work_order.completed',
      ]),
    );
    expect(actions.indexOf('task.progress_updated')).toBeLessThan(
      actions.indexOf('task.started'),
    );
    expect(actions.indexOf('task.completed')).toBeLessThan(
      actions.indexOf('task.progress_updated'),
    );
    const first = response.body.data[0];
    expect(first.actorName).toBe('AERIS Admin');
    expect(first.at).toBeTruthy();
    expect(first.id).toBeTruthy();
  });

  it('paginates activity with a total count and no duplicates between pages', async () => {
    const scenario = await seedBase();
    const orderId = scenario.workOrder.id;
    const baseTime = Date.UTC(2026, 0, 1);
    await AuditLog.insertMany(
      Array.from({ length: 105 }, (_, index) => ({
        action: 'task.progress_updated',
        entityType: 'workOrder',
        entityId: String(orderId),
        metadata: { taskCode: 'T-01', sequence: index },
        createdAt: new Date(baseTime + index * 1000),
      })),
    );

    let response = await agent.get(
      `/api/v1/work-orders/${orderId}/activity?limit=50&offset=0`,
    );
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({
      count: 105,
      returned: 50,
      hasMore: true,
      offset: 0,
      limit: 50,
    });
    expect(response.body.data).toHaveLength(50);
    expect(response.body.data[0].metadata.sequence).toBe(104);
    const firstPageIds = response.body.data.map((item) => item.id);

    response = await agent.get(
      `/api/v1/work-orders/${orderId}/activity?limit=50&offset=50`,
    );
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({
      count: 105,
      returned: 50,
      hasMore: true,
      offset: 50,
      limit: 50,
    });
    const secondPageIds = response.body.data.map((item) => item.id);
    expect(secondPageIds.some((id) => firstPageIds.includes(id))).toBe(false);

    response = await agent.get(
      `/api/v1/work-orders/${orderId}/activity?limit=50&offset=100`,
    );
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({
      count: 105,
      returned: 5,
      hasMore: false,
      offset: 100,
      limit: 50,
    });
    const thirdPageIds = response.body.data.map((item) => item.id);
    expect(thirdPageIds).toHaveLength(5);
    expect(new Set([...firstPageIds, ...secondPageIds, ...thirdPageIds]).size).toBe(105);

    response = await agent.get(`/api/v1/work-orders/${orderId}/activity`);
    expect(response.status).toBe(200);
    expect(response.body.meta).toEqual({
      count: 105,
      returned: 50,
      hasMore: true,
      offset: 0,
      limit: 50,
    });
  });

  it('rejects invalid activity pagination query values', async () => {
    const scenario = await seedBase();
    for (const query of ['limit=0', 'limit=1001', 'limit=abc', 'offset=-1', 'offset=abc']) {
      const response = await agent.get(
        `/api/v1/work-orders/${scenario.workOrder.id}/activity?${query}`,
      );
      expect(response.status).toBe(400);
    }

    const valid = await agent.get(
      `/api/v1/work-orders/${scenario.workOrder.id}/activity?limit=2&offset=1`,
    );
    expect(valid.status).toBe(200);
  });

  it('updates progress only for in-progress tasks and rejects closed or scheduled tasks', async () => {
    const scenario = await seedBase();
    expect((await manualAssign(scenario, scenario.task.id, 9, 10)).status).toBe(201);

    let response = await deliver(
      `/api/v1/tasks/${scenario.task.id}/progress`,
      { progressPercent: 45 },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_NOT_IN_PROGRESS');

    response = await deliver(`/api/v1/tasks/${scenario.task.id}/status`, {
      status: 'in_progress',
    });
    expect(response.status).toBe(200);

    response = await deliver(
      `/api/v1/tasks/${scenario.task.id}/progress`,
      { progressPercent: 45 },
      'patch',
    );
    expect(response.status).toBe(200);
    expect(response.body.data.progressPercent).toBe(45);

    for (const invalid of [0, 100, 101, -5]) {
      response = await deliver(
        `/api/v1/tasks/${scenario.task.id}/progress`,
        { progressPercent: invalid },
        'patch',
      );
      expect(response.status).toBe(400);
    }

    response = await deliver(`/api/v1/tasks/${scenario.task.id}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);
    response = await deliver(
      `/api/v1/tasks/${scenario.task.id}/progress`,
      { progressPercent: 50 },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TASK_NOT_IN_PROGRESS');
  });

  it('forbids technicians from updating progress on tasks they are not assigned to and blocks viewers', async () => {
    const scenario = await seedBase();
    const otherTech = await Resource.create({
      type: 'technician',
      code: 'TEC-02',
      name: 'Sana Malik',
      qualifications: ['General'],
      workingHours: ALL_DAYS,
    });
    await seedUser({
      name: 'Bilal User',
      email: 'bilal@aeris.test',
      role: 'technician',
      technicianId: scenario.tech.id,
    });
    await seedUser({
      name: 'Sana User',
      email: 'sana@aeris.test',
      role: 'technician',
      technicianId: otherTech.id,
    });
    await seedUser({ name: 'Viewer', email: 'viewer@aeris.test', role: 'viewer' });

    const assignedAgent = request.agent(context.app);
    const otherAgent = request.agent(context.app);
    const viewerAgent = request.agent(context.app);
    expect((await login(assignedAgent, { email: 'bilal@aeris.test' })).status).toBe(200);
    expect((await login(otherAgent, { email: 'sana@aeris.test' })).status).toBe(200);
    expect((await login(viewerAgent, { email: 'viewer@aeris.test' })).status).toBe(200);

    expect((await manualAssign(scenario, scenario.task.id, 9, 10)).status).toBe(201);
    expect(
      (await deliver(`/api/v1/tasks/${scenario.task.id}/status`, { status: 'in_progress' }))
        .status,
    ).toBe(200);

    const patchProgress = async (whoAgent, percent) => {
      const token = await csrf(whoAgent);
      return whoAgent
        .patch(`/api/v1/tasks/${scenario.task.id}/progress`)
        .set('x-csrf-token', token)
        .send({ progressPercent: percent });
    };

    let response = await patchProgress(otherAgent, 30);
    expect(response.status).toBe(403);

    response = await patchProgress(viewerAgent, 30);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');

    response = await patchProgress(assignedAgent, 30);
    expect(response.status).toBe(200);
    expect(response.body.data.progressPercent).toBe(30);

    response = await viewerAgent.get(`/api/v1/work-orders/${scenario.workOrder.id}/activity`);
    expect(response.status).toBe(200);
    expect(response.body.data.length).toBeGreaterThan(0);
  });

  it('notifies a technician when an approving schedule moves their existing booking', async () => {
    const scenario = await seedBase();
    const techUser = await seedUser({
      name: 'Bilal User',
      email: 'bilal@aeris.test',
      role: 'technician',
      technicianId: scenario.tech.id,
    });
    expect((await manualAssign(scenario, scenario.task.id, 9, 10)).status).toBe(201);

    const proposed = await Schedule.create({
      kind: 'initial',
      status: 'proposed',
      assignments: [
        {
          taskId: scenario.task.id,
          startAt: pkt(1, 10),
          endAt: pkt(1, 11),
          technicianIds: [scenario.tech.id],
          bayId: null,
          status: 'proposed',
        },
      ],
    });
    const approved = await deliver(`/api/v1/schedules/${proposed.id}/approve`, {
      version: 1,
    });
    expect(approved.status).toBe(200);

    const notifications = await Notification.find({ userId: techUser.id }).sort({
      createdAt: 1,
    });
    expect(notifications).toHaveLength(2);
    expect(notifications[0].type).toBe('booking_assigned');
    expect(notifications[1].type).toBe('booking_moved');
  });

  it('notifies assigned technicians on approval, reschedule and cancellation', async () => {
    const scenario = await seedBase();
    const techUser = await seedUser({
      name: 'Bilal User',
      email: 'bilal@aeris.test',
      role: 'technician',
      technicianId: scenario.tech.id,
    });

    const booked = await manualAssign(scenario, scenario.task.id, 9, 10);
    expect(booked.status).toBe(201);
    let notifications = await Notification.find({ userId: techUser.id }).sort({ createdAt: 1 });
    expect(notifications).toHaveLength(1);
    expect(notifications[0].type).toBe('booking_assigned');
    expect(notifications[0].title).toContain('WO-0001');
    expect(notifications[0].title).toContain('T-01');
    expect(notifications[0].metadata.kind).toBe('assigned');

    let response = await deliver(
      `/api/v1/schedules/${booked.body.data.id}/assignments/${scenario.task.id}`,
      { startAt: pkt(1, 10).toISOString(), endAt: pkt(1, 11).toISOString() },
      'patch',
    );
    expect(response.status).toBe(200);
    notifications = await Notification.find({ userId: techUser.id }).sort({ createdAt: 1 });
    expect(notifications).toHaveLength(2);
    expect(notifications[1].type).toBe('booking_moved');

    response = await deliver(`/api/v1/tasks/${scenario.task.id}/status`, {
      status: 'cancelled',
    });
    expect(response.status).toBe(200);
    notifications = await Notification.find({ userId: techUser.id }).sort({ createdAt: 1 });
    expect(notifications).toHaveLength(3);
    expect(notifications[2].type).toBe('booking_removed');

    const second = await Task.create({
      code: 'T-02',
      workOrderId: scenario.workOrder.id,
      title: 'Second visit',
      durationMinutes: 60,
      status: 'pending',
      windowStart: pkt(1, 9),
      windowEnd: pkt(1, 17),
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: second.id,
      technicianIds: [scenario.tech.id],
      startAt: pkt(1, 13).toISOString(),
      endAt: pkt(1, 14).toISOString(),
    });
    expect(response.status).toBe(201);
    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/status`, {
      status: 'cancelled',
    });
    expect(response.status).toBe(200);
    notifications = await Notification.find({ userId: techUser.id }).sort({ createdAt: 1 });
    expect(notifications).toHaveLength(5);
    expect(notifications[4].type).toBe('work_order_cancelled');
    expect(notifications[4].title).toContain('WO-0001');
  });
});
