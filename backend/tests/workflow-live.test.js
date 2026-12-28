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
    qualifications: ['General', 'Electrical'],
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

async function approveInitial(scenario) {
  const proposal = await deliver('/api/v1/schedules/proposals', {
    workOrderIds: [scenario.workOrder.id],
    horizon: {
      startAt: pkt(scenario.dayOffset, 9).toISOString(),
      endAt: pkt(scenario.dayOffset, 17).toISOString(),
    },
  });
  expect(proposal.status).toBe(201);
  expect(proposal.body.data.assignments).toHaveLength(2);
  const approved = await deliver(`/api/v1/schedules/${proposal.body.data.id}/approve`, {
    version: 1,
  });
  expect(approved.status).toBe(200);
  return approved.body.data;
}

describe('live assignments and per-assignment supersession', () => {
  it('supersedes only the replaced assignment and keeps the rest of an approved schedule live', async () => {
    const scenario = await seedBase();
    const approved = await approveInitial(scenario);
    const baseId = approved.id;

    const replacement = await Schedule.create({
      kind: 'initial',
      status: 'proposed',
      assignments: [
        {
          taskId: scenario.first.id,
          startAt: pkt(scenario.dayOffset, 14),
          endAt: pkt(scenario.dayOffset, 15),
          technicianIds: [scenario.tech.id],
          bayId: null,
          status: 'proposed',
        },
      ],
    });

    const response = await deliver(`/api/v1/schedules/${replacement.id}/approve`, {
      version: 1,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('approved');

    const base = await Schedule.findById(baseId);
    expect(base.status).toBe('approved');
    const baseFirst = base.assignments.find(
      (item) => String(item.taskId) === String(scenario.first.id),
    );
    const baseSecond = base.assignments.find(
      (item) => String(item.taskId) === String(scenario.second.id),
    );
    expect(baseFirst.status).toBe('superseded');
    expect(baseSecond.status).toBe('approved');

    const claims = await TaskBooking.find({});
    expect(claims).toHaveLength(2);
    const firstClaim = claims.find((item) => String(item.taskId) === String(scenario.first.id));
    const secondClaim = claims.find((item) => String(item.taskId) === String(scenario.second.id));
    expect(String(firstClaim.scheduleId)).toBe(String(replacement.id));
    expect(String(secondClaim.scheduleId)).toBe(String(baseId));

    const part = await Part.findById(scenario.part.id);
    expect(part.reservedQty).toBe(1);
    const storedSecond = await Task.findById(scenario.second.id);
    expect(storedSecond.parts[0].reservedQty).toBe(1);
    expect(storedSecond.status).toBe('scheduled');

    await seedUser({
      name: 'Bilal Tech',
      email: 'bilal@aeris.test',
      role: 'technician',
      technicianId: scenario.tech.id,
    });
    const technicianAgent = request.agent(context.app);
    expect((await login(technicianAgent, { email: 'bilal@aeris.test', password: 'Correct-Horse-9' })).status).toBe(200);
    const mine = await technicianAgent.get('/api/v1/tasks/mine');
    expect(mine.status).toBe(200);
    expect(mine.body.data.map((task) => task.code).sort()).toEqual(['T-01', 'T-02']);
    const secondMine = mine.body.data.find((task) => task.code === 'T-02');
    expect(new Date(secondMine.assignment.startAt).getTime()).toBe(baseSecond.startAt.getTime());

    const workOrder = await WorkOrder.findById(scenario.workOrder.id);
    expect(workOrder.status).toBe('scheduled');
  });

  it('reverts a task to pending and releases claim, parts and status when its last booking was superseded without replacement', async () => {
    const scenario = await seedBase();
    const orphaned = scenario.first;

    // Legacy state left by whole-schedule supersession: scheduled task with claim and
    // reservation, but its assignment in an approved schedule is already superseded.
    await Task.updateOne(
      { _id: orphaned.id },
      {
        $set: {
          status: 'scheduled',
          parts: [{ partId: scenario.part.id, requiredQty: 1, reservedQty: 1, issuedQty: 0 }],
        },
      },
    );
    await Part.updateOne({ _id: scenario.part.id }, { $set: { reservedQty: 1 } });
    const legacy = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      assignments: [
        {
          taskId: orphaned.id,
          startAt: pkt(scenario.dayOffset, 9),
          endAt: pkt(scenario.dayOffset, 10),
          technicianIds: [scenario.tech.id],
          bayId: null,
          status: 'superseded',
        },
      ],
    });
    await TaskBooking.create({ taskId: orphaned.id, scheduleId: legacy.id });

    const response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.second.id,
      technicianIds: [scenario.tech.id],
      bayId: scenario.bay.id,
      startAt: pkt(scenario.dayOffset, 14).toISOString(),
      endAt: pkt(scenario.dayOffset, 15).toISOString(),
    });
    expect(response.status).toBe(201);

    const reverted = await Task.findById(orphaned.id);
    expect(reverted.status).toBe('pending');
    expect(reverted.parts[0].reservedQty).toBe(0);
    expect(await TaskBooking.countDocuments({ taskId: orphaned.id })).toBe(0);
    const secondBooking = await TaskBooking.findOne({ taskId: scenario.second.id });
    expect(secondBooking).toBeTruthy();
    expect((await Part.findById(scenario.part.id)).reservedQty).toBe(1);
  });

  it('treats cancelled and completed task assignments as non-blocking for availability and workload', async () => {
    const scenario = await seedBase();
    const approved = await approveInitial(scenario);
    const base = await Schedule.findById(approved.id);
    const secondAssignment = base.assignments.find(
      (item) => String(item.taskId) === String(scenario.second.id),
    );
    const slotStart = secondAssignment.startAt;
    const slotEnd = secondAssignment.endAt;

    await seedUser({
      name: 'Bilal Tech',
      email: 'bilal@aeris.test',
      role: 'technician',
      technicianId: scenario.tech.id,
    });
    const technicianAgent = request.agent(context.app);
    await login(technicianAgent, { email: 'bilal@aeris.test', password: 'Correct-Horse-9' });

    const before = await technicianAgent.get('/api/v1/tasks/mine');
    expect(before.body.data).toHaveLength(2);

    const cancelled = await deliver(`/api/v1/tasks/${scenario.second.id}/status`, {
      status: 'cancelled',
    });
    expect(cancelled.status).toBe(200);

    const technicianAvailability = await agent.get('/api/v1/resources/availability').query({
      startAt: slotStart.toISOString(),
      endAt: slotEnd.toISOString(),
      qualification: 'General',
      type: 'technician',
    });
    expect(technicianAvailability.status).toBe(200);
    expect(technicianAvailability.body.data[0].available).toBe(true);

    const bayAvailability = await agent.get('/api/v1/resources/availability').query({
      startAt: slotStart.toISOString(),
      endAt: slotEnd.toISOString(),
      type: 'bay',
    });
    expect(bayAvailability.status).toBe(200);
    expect(bayAvailability.body.data[0].available).toBe(true);

    const windowStart = pkt(scenario.dayOffset, 9);
    const windowEnd = pkt(scenario.dayOffset, 17);
    const workload = await agent.get('/api/v1/reports/workload').query({
      from: windowStart.toISOString(),
      to: windowEnd.toISOString(),
    });
    expect(workload.status).toBe(200);
    expect(workload.body.data.rows).toHaveLength(1);
    expect(workload.body.data.rows[0].hours).toBe(1);

    const after = await technicianAgent.get('/api/v1/tasks/mine');
    expect(after.body.data.map((task) => task.code)).toEqual(['T-01']);
  });

  it('requires the schedule version to approve and rejects a stale one after a reschedule', async () => {
    const scenario = await seedBase();

    const manual = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.first.id,
      technicianIds: [scenario.tech.id],
      startAt: pkt(scenario.dayOffset, 9).toISOString(),
      endAt: pkt(scenario.dayOffset, 10).toISOString(),
    });
    expect(manual.status).toBe(201);
    expect(manual.body.data.status).toBe('approved');
    expect(manual.body.data.version).toBe(1);

    const proposal = await Schedule.create({
      kind: 'initial',
      status: 'proposed',
      assignments: [
        {
          taskId: scenario.first.id,
          startAt: pkt(scenario.dayOffset, 9),
          endAt: pkt(scenario.dayOffset, 10),
          technicianIds: [scenario.tech.id],
          bayId: null,
          status: 'proposed',
        },
      ],
    });

    let response = await deliver(`/api/v1/schedules/${proposal.id}/approve`, {});
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');

    response = await deliver(
      `/api/v1/schedules/${proposal.id}/assignments/${scenario.first.id}`,
      {
        startAt: pkt(scenario.dayOffset, 11).toISOString(),
        endAt: pkt(scenario.dayOffset, 12).toISOString(),
      },
      'patch',
    );
    expect(response.status).toBe(200);
    expect(response.body.data.version).toBe(2);

    response = await deliver(`/api/v1/schedules/${proposal.id}/approve`, { version: 1 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('STALE_SCHEDULE');

    response = await deliver(`/api/v1/schedules/${proposal.id}/approve`, { version: 2 });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('approved');

    const old = await Schedule.findById(manual.body.data.id);
    expect(old.status).toBe('superseded');
    const claim = await TaskBooking.findOne({ taskId: scenario.first.id });
    expect(String(claim.scheduleId)).toBe(String(proposal.id));
  });

  it('leaves only assignable tasks in a repair proposal and approves it after a sibling task is completed', async () => {
    const scenario = await seedBase();
    const approved = await approveInitial(scenario);
    const baseId = approved.id;

    const started = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, {
      status: 'in_progress',
    });
    expect(started.status).toBe(200);
    const completed = await deliver(`/api/v1/tasks/${scenario.first.id}/status`, {
      status: 'completed',
    });
    expect(completed.status).toBe(200);

    const base = await Schedule.findById(baseId);
    const secondAssignment = base.assignments.find(
      (item) => String(item.taskId) === String(scenario.second.id),
    );
    // Make the second task's slot conflicting so the repair solver has to move it.
    await Resource.updateOne(
      { _id: scenario.tech.id },
      {
        $set: {
          unavailability: [
            { startAt: secondAssignment.startAt, endAt: secondAssignment.endAt },
          ],
        },
      },
    );

    const repair = await deliver(`/api/v1/schedules/${baseId}/repair-proposals`, {
      affectedTaskIds: [scenario.second.id],
      horizon: {
        startAt: pkt(scenario.dayOffset, 9).toISOString(),
        endAt: pkt(scenario.dayOffset, 17).toISOString(),
      },
    });
    expect(repair.status).toBe(201);
    expect(repair.body.data.kind).toBe('repair');
    expect(repair.body.data.assignments).toHaveLength(1);
    expect(String(repair.body.data.assignments[0].taskId.id ?? repair.body.data.assignments[0].taskId)).toBe(
      String(scenario.second.id),
    );
    expect(repair.body.data.changes).toHaveLength(1);
    expect(String(repair.body.data.changes[0].taskId)).toBe(String(scenario.second.id));

    const repaired = await deliver(`/api/v1/schedules/${repair.body.data.id}/approve`, {
      version: 1,
    });
    expect(repaired.status).toBe(200);
    expect(repaired.body.data.status).toBe('approved');

    const storedBase = await Schedule.findById(baseId);
    expect(storedBase.status).toBe('superseded');
    const claim = await TaskBooking.findOne({ taskId: scenario.second.id });
    expect(String(claim.scheduleId)).toBe(String(repair.body.data.id));
  });
});
