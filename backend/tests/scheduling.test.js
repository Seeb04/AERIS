import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AuditLog, ActivityCategory } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';
import { TaskBooking } from '../src/modules/scheduling/claim-model.js';
import { buildInitialSnapshot, buildRepairSnapshot } from '../src/modules/scheduling/snapshot.js';

import { csrf, login, seedUser, startTestApp } from './support/test-app.js';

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
const HORIZON = {
  startAt: pkt(1, 8).toISOString(),
  endAt: pkt(1, 18).toISOString(),
};
const WORKING_HOURS = Array.from({ length: 7 }, (_, day) => ({
  dayOfWeek: day,
  startMinute: 8 * 60,
  endMinute: 18 * 60,
}));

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
  ]);
});

async function deliver(path, body, method = 'post') {
  const header = await csrf(agent);
  return agent[method](path).set('x-csrf-token', header).send(body);
}

async function seedScenario() {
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

  const [general, electrical, bay] = await Promise.all([
    Resource.create({
      type: 'technician',
      code: 'TEC-01',
      name: 'Bilal Ahmed',
      qualifications: ['General'],
      workingHours: WORKING_HOURS,
    }),
    Resource.create({
      type: 'technician',
      code: 'TEC-02',
      name: 'Ayesha Khan',
      qualifications: ['Electrical'],
      workingHours: WORKING_HOURS,
    }),
    Resource.create({
      type: 'bay',
      code: 'BAY-01',
      name: 'Bay 1',
      workingHours: WORKING_HOURS,
    }),
  ]);

  const part = await Part.create({
    sku: 'P-205',
    name: 'Seal Kit B',
    onHandQty: 10,
    reorderThreshold: 2,
  });

  const first = await Task.create({
    code: 'T-01',
    workOrderId: workOrder.id,
    title: 'Initial assessment',
    durationMinutes: 60,
    status: 'pending',
    windowStart: new Date(HORIZON.startAt),
    windowEnd: new Date(HORIZON.endAt),
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
  });

  const second = await Task.create({
    code: 'T-02',
    workOrderId: workOrder.id,
    title: 'Electrical inspection',
    durationMinutes: 60,
    status: 'pending',
    windowStart: new Date(HORIZON.startAt),
    windowEnd: new Date(HORIZON.endAt),
    bayRequired: true,
    prerequisites: [first._id],
    qualificationRequirements: [{ qualification: 'Electrical', count: 1 }],
    parts: [{ partId: part._id, requiredQty: 1 }],
  });

  return { client, aircraft, workOrder, general, electrical, bay, part, first, second };
}

async function propose(workOrderId) {
  return deliver('/api/v1/schedules/proposals', {
    workOrderIds: [workOrderId],
    horizon: HORIZON,
  });
}

describe('schedule proposals and approval', () => {
  it('creates a proposal, rejects a stale version, and approves with revalidation', async () => {
    const scenario = await seedScenario();

    let response = await propose(scenario.workOrder.id);
    expect(response.status).toBe(201);
    expect(response.body.data.status).toBe('proposed');
    expect(response.body.data.kind).toBe('initial');
    expect(response.body.data.assignments).toHaveLength(2);
    expect(response.body.data.metrics).toBeTruthy();

    const scheduleId = response.body.data.id;

    response = await deliver(`/api/v1/schedules/${scheduleId}/approve`, { version: 99 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('STALE_SCHEDULE');

    response = await deliver(`/api/v1/schedules/${scheduleId}/approve`, { version: 1 });
    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('approved');
    expect(response.body.data.assignments.every((item) => item.status === 'approved')).toBe(true);

    const tasks = await Task.find({ workOrderId: scenario.workOrder.id });
    expect(tasks.every((task) => task.status === 'scheduled')).toBe(true);

    const part = await Part.findById(scenario.part.id);
    expect(part.reservedQty).toBe(1);

    const workOrder = await WorkOrder.findById(scenario.workOrder.id);
    expect(workOrder.status).toBe('scheduled');

    response = await deliver(`/api/v1/schedules/${scheduleId}/approve`, { version: 1 });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INVALID_SCHEDULE_STATE');

    const audits = await AuditLog.find({
      action: { $in: ['schedule.propose', 'schedule.approve'] },
    });
    expect(audits).toHaveLength(2);
  });

  it('schedules windowless tasks inside the work order requested window', async () => {
    const scenario = await seedScenario();
    const requestedStart = pkt(1, 15);
    const requestedEnd = pkt(1, 17);
    await WorkOrder.updateOne(
      { _id: scenario.workOrder._id },
      { requestedStart, requestedEnd },
    );
    await Task.updateMany(
      { workOrderId: scenario.workOrder._id },
      { $set: { windowStart: null, windowEnd: null } },
    );

    const response = await propose(scenario.workOrder.id);
    expect(response.status).toBe(201);
    expect(response.body.data.assignments).toHaveLength(2);
    for (const assignment of response.body.data.assignments) {
      expect(new Date(assignment.startAt).getTime()).toBeGreaterThanOrEqual(
        requestedStart.getTime(),
      );
      expect(new Date(assignment.endAt).getTime()).toBeLessThanOrEqual(requestedEnd.getTime());
    }
  });

  it('extends the default horizon to a future work order requested window', async () => {
    const scenario = await seedScenario();
    const requestedStart = pkt(20, 9);
    const requestedEnd = pkt(20, 11);
    await WorkOrder.updateOne(
      { _id: scenario.workOrder._id },
      { requestedStart, requestedEnd },
    );
    await Task.updateMany(
      { workOrderId: scenario.workOrder._id },
      { $set: { windowStart: null, windowEnd: null } },
    );

    const response = await deliver('/api/v1/schedules/proposals', {
      workOrderIds: [scenario.workOrder.id],
    });
    expect(response.status).toBe(201);
    expect(response.body.data.assignments).toHaveLength(2);
    for (const assignment of response.body.data.assignments) {
      expect(new Date(assignment.startAt).getTime()).toBeGreaterThanOrEqual(
        requestedStart.getTime(),
      );
      expect(new Date(assignment.endAt).getTime()).toBeLessThanOrEqual(requestedEnd.getTime());
    }
  });

  it('blocks approval when stock disappears after the proposal', async () => {
    const scenario = await seedScenario();
    const response = await propose(scenario.workOrder.id);
    const scheduleId = response.body.data.id;

    await Part.updateOne({ _id: scenario.part.id }, { $set: { onHandQty: 0 } });

    const approval = await deliver(`/api/v1/schedules/${scheduleId}/approve`, { version: 1 });
    expect(approval.status).toBe(409);
    expect(approval.body.error.code).toBe('REVALIDATION_FAILED');
    expect(approval.body.error.details.length).toBeGreaterThan(0);

    const schedule = await Schedule.findById(scheduleId);
    expect(schedule.status).toBe('proposed');
    const tasks = await Task.find({ workOrderId: scenario.workOrder.id });
    expect(tasks.every((task) => task.status === 'pending')).toBe(true);
  });

  it('does not propose the same tasks twice while a proposal is waiting', async () => {
    const scenario = await seedScenario();
    const first = await propose(scenario.workOrder.id);
    expect(first.status).toBe(201);
    expect(first.body.data.assignments).toHaveLength(2);

    const second = await propose(scenario.workOrder.id);
    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe('NO_ELIGIBLE_TASKS');
  });

  it('rejects a proposal without approving it', async () => {
    const scenario = await seedScenario();
    const response = await propose(scenario.workOrder.id);
    const scheduleId = response.body.data.id;

    const rejected = await deliver(`/api/v1/schedules/${scheduleId}/reject`, {});
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe('rejected');

    const approval = await deliver(`/api/v1/schedules/${scheduleId}/approve`, { version: 1 });
    expect(approval.status).toBe(409);
  });

  it('lists and returns proposals', async () => {
    const scenario = await seedScenario();
    const created = await propose(scenario.workOrder.id);
    const scheduleId = created.body.data.id;

    const list = await agent.get('/api/v1/schedules?status=proposed');
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);

    const detail = await agent.get(`/api/v1/schedules/${scheduleId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.assignments[0].taskId.code).toMatch(/^T-0/);
  });

  it('filters schedules by several statuses at once', async () => {
    const scenario = await seedScenario();
    await propose(scenario.workOrder.id);
    await Schedule.create([
      { kind: 'initial', status: 'approved', assignments: [] },
      { kind: 'initial', status: 'rejected', assignments: [] },
    ]);

    const list = await agent.get('/api/v1/schedules?status=proposed,rejected');

    expect(list.status).toBe(200);
    expect(list.body.data.map((row) => row.status).sort()).toEqual([
      'proposed',
      'rejected',
    ]);
  });
});

describe('A* conflict repair', () => {
  it('creates a repair proposal and approves it, superseding the base schedule', async () => {
    const scenario = await seedScenario();
    const proposal = await propose(scenario.workOrder.id);
    const baseId = proposal.body.data.id;
    const approval = await deliver(`/api/v1/schedules/${baseId}/approve`, { version: 1 });
    expect(approval.status).toBe(200);

    await Resource.updateOne(
      { _id: scenario.electrical.id },
      {
        $set: {
          unavailability: [
            { startAt: pkt(1, 9), endAt: pkt(1, 10) },
          ],
        },
      },
    );

    const repair = await deliver(`/api/v1/schedules/${baseId}/repair-proposals`, {
      affectedTaskIds: [scenario.second.id],
      horizon: HORIZON,
    });
    expect(repair.status).toBe(201);
    expect(repair.body.data.kind).toBe('repair');
    expect(repair.body.data.status).toBe('proposed');
    expect(repair.body.data.changes.length).toBeGreaterThan(0);
    expect(repair.body.data.changes[0].taskId).toBeDefined();

    const movedTask = repair.body.data.assignments.find(
      (item) => String(item.taskId.id ?? item.taskId) === String(scenario.second.id),
    );
    expect(new Date(movedTask.startAt).getTime()).toBeGreaterThanOrEqual(
      pkt(1, 10).getTime(),
    );

    const repairId = repair.body.data.id;
    const repaired = await deliver(`/api/v1/schedules/${repairId}/approve`, { version: 1 });
    expect(repaired.status).toBe(200);
    expect(repaired.body.data.status).toBe('approved');

    const base = await Schedule.findById(baseId);
    expect(base.status).toBe('superseded');

    const part = await Part.findById(scenario.part.id);
    expect(part.reservedQty).toBe(1);
  });

  it('reports repair_not_found when no feasible move exists', async () => {
    const scenario = await seedScenario();
    const proposal = await propose(scenario.workOrder.id);
    const baseId = proposal.body.data.id;
    await deliver(`/api/v1/schedules/${baseId}/approve`, { version: 1 });

    await Resource.updateOne(
      { _id: scenario.electrical.id },
      {
        $set: {
          unavailability: [
            { startAt: new Date(HORIZON.startAt), endAt: new Date(HORIZON.endAt) },
          ],
        },
      },
    );

    const repair = await deliver(`/api/v1/schedules/${baseId}/repair-proposals`, {
      affectedTaskIds: [scenario.second.id],
      horizon: HORIZON,
    });
    expect(repair.status).toBe(409);
    expect(repair.body.error.code).toBe('REPAIR_NOT_FOUND');
  });
});

describe('solver snapshot', () => {
  it('passes every pending task to the solver instead of silently capping', async () => {
    const scenario = await seedScenario();
    await Task.create(
      Array.from({ length: 105 }, (_, index) => ({
        code: `T-${String(index + 10).padStart(3, '0')}`,
        workOrderId: scenario.workOrder.id,
        title: `Bulk task ${index}`,
        durationMinutes: 30,
        status: 'pending',
        windowStart: new Date(HORIZON.startAt),
        windowEnd: new Date(HORIZON.endAt),
        qualificationRequirements: [{ qualification: 'General', count: 1 }],
      })),
    );

    const snapshot = await buildInitialSnapshot({ workOrderIds: [scenario.workOrder.id] });

    expect(snapshot.tasks).toHaveLength(107);
  });

  it('extends the repair horizon to an affected task work order requested window', async () => {
    const scenario = await seedScenario();
    const base = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      assignments: [
        {
          taskId: scenario.first.id,
          startAt: pkt(1, 8),
          endAt: pkt(1, 9),
          technicianIds: [scenario.general.id],
          status: 'approved',
        },
      ],
    });
    await WorkOrder.updateOne(
      { _id: scenario.workOrder._id },
      { requestedStart: pkt(20, 9), requestedEnd: pkt(20, 11) },
    );
    await Task.updateOne(
      { _id: scenario.first._id },
      { $set: { windowStart: null, windowEnd: null } },
    );

    const snapshot = await buildRepairSnapshot({
      baseScheduleId: base.id,
      affectedTaskIds: [scenario.first.id],
    });

    expect(snapshot.horizon.endAt.getTime()).toBeGreaterThanOrEqual(pkt(20, 11).getTime());
    expect(new Date(snapshot.tasks[0].window.endAt).getTime()).toBe(pkt(20, 11).getTime());
  });
});

describe('concurrent approvals', () => {  it('books a task in only one approved schedule when two approvals race', async () => {
    const scenario = await seedScenario();
    const [first, second] = await Schedule.create([
      {
        kind: 'initial',
        status: 'proposed',
        assignments: [
          {
            taskId: scenario.first.id,
            startAt: pkt(1, 11),
            endAt: pkt(1, 12),
            technicianIds: [scenario.general.id],
            status: 'proposed',
          },
        ],
      },
      {
        kind: 'initial',
        status: 'proposed',
        assignments: [
          {
            taskId: scenario.first.id,
            startAt: pkt(1, 12),
            endAt: pkt(1, 13),
            technicianIds: [scenario.general.id],
            status: 'proposed',
          },
        ],
      },
    ]);

    const header = await csrf(agent);
    const approve = (id) =>
      agent
        .post(`/api/v1/schedules/${id}/approve`)
        .set('x-csrf-token', header)
        .send({ version: 1 });
    const results = await Promise.all([approve(first.id), approve(second.id)]);

    expect(results.every((result) => [200, 409].includes(result.status))).toBe(true);
    expect(results.some((result) => result.status === 200)).toBe(true);
    const approved = await Schedule.find({
      status: 'approved',
      'assignments.taskId': scenario.first.id,
    });
    expect(approved).toHaveLength(1);
    expect(await TaskBooking.countDocuments({ taskId: scenario.first.id })).toBe(1);
  });
});

describe('scheduling permissions', () => {
  it('denies a technician the ability to propose schedules', async () => {
    await seedUser({ name: 'Tech User', email: 'tech@aeris.test', role: 'technician' });
    const technician = request.agent(context.app);
    await login(technician, { email: 'tech@aeris.test' });

    const header = await csrf(technician);
    const response = await technician
      .post('/api/v1/schedules/proposals')
      .set('x-csrf-token', header)
      .send({ horizon: HORIZON });

    expect(response.status).toBe(403);
  });
});

describe('manual technician assignment', () => {
  it('persists a validated proposed assignment and rejects invalid ones', async () => {
    const scenario = await seedScenario();
    const category = await ActivityCategory.create({
      name: 'Inspection',
      qualification: 'General',
    });
    const structures = await Resource.create({
      type: 'technician',
      code: 'TEC-03',
      name: 'Structures Only',
      qualifications: ['Structures'],
      workingHours: WORKING_HOURS,
    });
    const third = await Task.create({
      code: 'T-03',
      workOrderId: scenario.workOrder.id,
      title: 'General follow-up',
      durationMinutes: 60,
      status: 'pending',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });

    let response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: scenario.first.id,
      technicianId: scenario.general.id,
      activityCategoryId: category.id,
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });
    expect(response.status).toBe(201);
    expect(response.body.data.kind).toBe('manual');
    expect(response.body.data.status).toBe('proposed');
    expect(response.body.data.assignments).toHaveLength(1);
    expect(response.body.data.metrics.manual).toBe(true);

    const electricalCategory = await ActivityCategory.create({
      name: 'Electrical work',
      qualification: 'Electrical',
    });
    const neutralCategory = await ActivityCategory.create({ name: 'General tasks' });
    response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: scenario.second.id,
      technicianId: scenario.general.id,
      activityCategoryId: electricalCategory.id,
      startAt: pkt(1, 12).toISOString(),
      endAt: pkt(1, 13).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('QUALIFICATION_MISMATCH');

    response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: scenario.second.id,
      technicianId: structures.id,
      activityCategoryId: neutralCategory.id,
      startAt: pkt(1, 12).toISOString(),
      endAt: pkt(1, 13).toISOString(),
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('TECHNICIAN_NOT_QUALIFIED');

    response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: scenario.second.id,
      technicianId: scenario.general.id,
      activityCategoryId: category.id,
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });
    response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: third.id,
      technicianId: scenario.general.id,
      activityCategoryId: category.id,
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TECHNICIAN_CONFLICT');
  });

  it('sends multi-technician tasks to Assign staff', async () => {
    const scenario = await seedScenario();
    const category = await ActivityCategory.create({ name: 'Two-person activity' });
    const multi = await Task.create({
      code: 'T-09',
      workOrderId: scenario.workOrder.id,
      title: 'Two-person job',
      durationMinutes: 60,
      status: 'pending',
      qualificationRequirements: [
        { qualification: 'General', count: 1 },
        { qualification: 'Electrical', count: 1 },
      ],
    });

    const response = await deliver('/api/v1/schedules/manual-proposals', {
      taskId: multi.id,
      technicianId: scenario.general.id,
      activityCategoryId: category.id,
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('MULTI_SLOT_TASK');
  });
});

describe('manual scheduling and drag rescheduling', () => {
  it('approves a manual assignment, reschedules it, and rejects infeasible times', async () => {
    const scenario = await seedScenario();

    let response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.first.id,
      technicianIds: [scenario.general.id],
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });
    expect(response.status).toBe(201);
    expect(response.body.data.kind).toBe('manual');
    expect(response.body.data.status).toBe('approved');
    expect(response.body.data.assignments).toHaveLength(1);
    const scheduleId = response.body.data.id;

    const taskAfterAssign = await Task.findById(scenario.first.id);
    expect(taskAfterAssign.status).toBe('scheduled');

    response = await deliver(
      `/api/v1/schedules/${scheduleId}/assignments/${scenario.first.id}`,
      { startAt: pkt(1, 12).toISOString(), endAt: pkt(1, 13).toISOString() },
      'patch',
    );
    expect(response.status).toBe(200);
    const moved = response.body.data.assignments.find(
      (item) => String(item.taskId.id ?? item.taskId) === String(scenario.first.id),
    );
    expect(new Date(moved.startAt).toISOString()).toBe(pkt(1, 12).toISOString());
    expect(new Date(moved.endAt).toISOString()).toBe(pkt(1, 13).toISOString());

    response = await deliver(
      `/api/v1/schedules/${scheduleId}/assignments/${scenario.first.id}`,
      { startAt: pkt(1, 21).toISOString(), endAt: pkt(1, 22).toISOString() },
      'patch',
    );
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REVALIDATION_FAILED');

    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.second.id,
      technicianIds: [scenario.general.id],
      startAt: pkt(1, 13).toISOString(),
      endAt: pkt(1, 14).toISOString(),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('REVALIDATION_FAILED');
    expect(await Schedule.countDocuments({ status: 'proposed' })).toBe(0);

    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.second.id,
      technicianIds: [scenario.electrical.id],
      bayId: scenario.bay.id,
      startAt: pkt(1, 13).toISOString(),
      endAt: pkt(1, 14).toISOString(),
    });
    expect(response.status).toBe(201);
    expect(response.body.data.status).toBe('approved');

    const audits = await AuditLog.find({
      action: { $in: ['schedule.manual_assign', 'schedule.reschedule'] },
    });
    expect(audits.map((item) => item.action)).toEqual(
      expect.arrayContaining(['schedule.manual_assign', 'schedule.reschedule']),
    );
  });

  it('rejects draft work orders and schedules an open one once every active task is booked', async () => {
    const scenario = await seedScenario();
    await WorkOrder.updateOne({ _id: scenario.workOrder.id }, { $set: { status: 'draft' } });

    let response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.first.id,
      technicianIds: [scenario.general.id],
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('WORK_ORDER_NOT_OPEN');

    await WorkOrder.updateOne({ _id: scenario.workOrder.id }, { $set: { status: 'open' } });
    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.first.id,
      technicianIds: [scenario.general.id],
      startAt: pkt(1, 11).toISOString(),
      endAt: pkt(1, 12).toISOString(),
    });
    expect(response.status).toBe(201);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('open');

    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.second.id,
      technicianIds: [scenario.electrical.id],
      bayId: scenario.bay.id,
      startAt: pkt(1, 13).toISOString(),
      endAt: pkt(1, 14).toISOString(),
    });
    expect(response.status).toBe(201);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('scheduled');
  });

  it('reschedules every active booking of a work order into future slots', async () => {
    const scenario = await seedScenario();
    await Task.updateMany(
      { workOrderId: scenario.workOrder.id },
      { $set: { windowStart: null, windowEnd: null } },
    );

    let response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.first.id,
      technicianIds: [scenario.general.id],
      startAt: pkt(1, 9).toISOString(),
      endAt: pkt(1, 10).toISOString(),
    });
    expect(response.status).toBe(201);
    const firstScheduleId = response.body.data.id;

    response = await deliver('/api/v1/schedules/manual-assignments', {
      taskId: scenario.second.id,
      technicianIds: [scenario.electrical.id],
      bayId: scenario.bay.id,
      startAt: pkt(1, 10).toISOString(),
      endAt: pkt(1, 11).toISOString(),
    });
    expect(response.status).toBe(201);
    const secondScheduleId = response.body.data.id;

    await Promise.all([
      Schedule.updateOne(
        { _id: firstScheduleId },
        { $set: { 'assignments.0.startAt': pkt(-5, 9), 'assignments.0.endAt': pkt(-5, 10) } },
      ),
      Schedule.updateOne(
        { _id: secondScheduleId },
        { $set: { 'assignments.0.startAt': pkt(-5, 10), 'assignments.0.endAt': pkt(-5, 11) } },
      ),
    ]);

    const before = Date.now();
    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {});
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(2);
    expect(response.body.data.moved.map((item) => item.code).sort()).toEqual(['T-01', 'T-02']);

    const schedules = await Promise.all([
      Schedule.findById(firstScheduleId),
      Schedule.findById(secondScheduleId),
    ]);
    for (const schedule of schedules) {
      const assignment = schedule.assignments[0];
      expect(new Date(assignment.startAt).getTime()).toBeGreaterThanOrEqual(before);
      expect(new Date(assignment.endAt).getTime() - new Date(assignment.startAt).getTime()).toBe(
        60 * 60000,
      );
    }
    const tasks = await Task.find({ workOrderId: scenario.workOrder.id });
    expect(tasks.every((task) => task.status === 'scheduled')).toBe(true);
    expect((await WorkOrder.findById(scenario.workOrder.id)).status).toBe('scheduled');
  });

  it('reschedules tasks in the same schedule together when they depend on each other', async () => {
    const scenario = await seedScenario();
    await Task.updateMany(
      { workOrderId: scenario.workOrder.id },
      { $set: { windowStart: null, windowEnd: null, status: 'scheduled' } },
    );
    const schedule = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      version: 1,
      approvedAt: pkt(-6, 8).toISOString(),
      assignments: [
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: pkt(-6, 9),
          endAt: pkt(-6, 10),
          technicianIds: [scenario.general.id],
          bayId: null,
        },
        {
          taskId: scenario.second.id,
          status: 'approved',
          startAt: pkt(-6, 10),
          endAt: pkt(-6, 11),
          technicianIds: [scenario.electrical.id],
          bayId: scenario.bay.id,
        },
      ],
      unscheduled: [],
    });

    const before = Date.now();
    const response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {});
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(2);

    const updated = await Schedule.findById(schedule.id);
    expect(updated.version).toBe(2);
    const first = updated.assignments.find(
      (item) => String(item.taskId) === String(scenario.first.id),
    );
    const second = updated.assignments.find(
      (item) => String(item.taskId) === String(scenario.second.id),
    );
    expect(new Date(first.startAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(second.startAt).getTime()).toBeGreaterThanOrEqual(
      new Date(first.endAt).getTime(),
    );
    expect(new Date(second.endAt).getTime() - new Date(second.startAt).getTime()).toBe(
      60 * 60000,
    );
  });

  it('matches a flexible team to qualification slots when rescheduling', async () => {
    const scenario = await seedScenario();
    await Task.updateOne(
      { _id: scenario.first.id },
      {
        $set: {
          status: 'scheduled',
          qualificationRequirements: [
            { qualification: 'Electrical', count: 1 },
            { qualification: 'Avionics', count: 1 },
          ],
        },
      },
    );
    const avionics = await Resource.create({
      type: 'technician',
      code: 'TEC-03',
      name: 'Flexible Avionics Tech',
      qualifications: ['Avionics', 'Electrical'],
      workingHours: WORKING_HOURS,
    });
    const schedule = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      version: 1,
      approvedAt: pkt(1, 8).toISOString(),
      assignments: [
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: pkt(1, 9),
          endAt: pkt(1, 10),
          // First tech can cover either slot; two-slot matching must look ahead.
          technicianIds: [avionics.id, scenario.electrical.id],
          bayId: null,
        },
      ],
      unscheduled: [],
    });

    const response = await deliver(
      `/api/v1/schedules/${schedule.id}/assignments/${scenario.first.id}`,
      { startAt: pkt(1, 12).toISOString(), endAt: pkt(1, 13).toISOString() },
      'patch',
    );
    expect(response.status).toBe(200);
  });

  it('previews the before and after slots without moving anything', async () => {
    const scenario = await seedScenario();
    await Task.updateMany(
      { workOrderId: scenario.workOrder.id },
      { $set: { windowStart: null, windowEnd: null, status: 'scheduled' } },
    );
    const previousStart = pkt(-5, 9);
    const previousEnd = pkt(-5, 10);
    const schedule = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      version: 1,
      approvedAt: pkt(-5, 8).toISOString(),
      assignments: [
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: previousStart,
          endAt: previousEnd,
          technicianIds: [scenario.general.id],
          bayId: null,
        },
      ],
      unscheduled: [],
    });

    const response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {
      preview: true,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.preview).toBe(true);
    expect(response.body.data.count).toBe(1);
    const [move] = response.body.data.moved;
    expect(move.title).toBe('Initial assessment');
    expect(new Date(move.previousStartAt).toISOString()).toBe(previousStart.toISOString());
    expect(new Date(move.previousEndAt).toISOString()).toBe(previousEnd.toISOString());
    expect(new Date(move.startAt).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(move.endAt).getTime() - new Date(move.startAt).getTime()).toBe(60 * 60000);

    const unchanged = await Schedule.findById(schedule.id);
    expect(unchanged.version).toBe(1);
    expect(new Date(unchanged.assignments[0].startAt).toISOString()).toBe(
      previousStart.toISOString(),
    );
  });

  it('reschedules one work order inside a shared schedule without touching other orders', async () => {
    const scenario = await seedScenario();
    await Task.updateMany(
      { workOrderId: scenario.workOrder.id },
      { $set: { windowStart: null, windowEnd: null, status: 'scheduled' } },
    );
    const otherOrder = await WorkOrder.create({
      code: 'WO-9000',
      clientId: scenario.workOrder.clientId,
      aircraftId: scenario.workOrder.aircraftId,
      title: 'Other shared job',
      status: 'open',
    });
    const otherTask = await Task.create({
      code: 'T-01',
      workOrderId: otherOrder.id,
      title: 'Other task',
      durationMinutes: 60,
      status: 'scheduled',
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    const schedule = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      version: 1,
      approvedAt: pkt(-5, 8).toISOString(),
      assignments: [
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: pkt(-5, 9),
          endAt: pkt(-5, 10),
          technicianIds: [scenario.general.id],
          bayId: null,
        },
        {
          taskId: otherTask.id,
          status: 'approved',
          startAt: pkt(-5, 10),
          endAt: pkt(-5, 11),
          technicianIds: [scenario.general.id],
          bayId: null,
        },
      ],
      unscheduled: [],
    });

    const before = Date.now();
    const response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {});
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(1);

    const updated = await Schedule.findById(schedule.id);
    const moved = updated.assignments.find(
      (item) => String(item.taskId) === String(scenario.first.id),
    );
    const untouched = updated.assignments.find(
      (item) => String(item.taskId) === String(otherTask.id),
    );
    expect(new Date(moved.startAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(untouched.startAt).toISOString()).toBe(pkt(-5, 10).toISOString());
    expect(updated.status).toBe('approved');
  });

  it('collapses duplicate approved slots to one booking per task when rescheduling', async () => {
    const scenario = await seedScenario();
    await Task.updateMany(
      { workOrderId: scenario.workOrder.id },
      { $set: { windowStart: null, windowEnd: null, status: 'scheduled' } },
    );
    const schedule = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      version: 1,
      approvedAt: pkt(-6, 8).toISOString(),
      assignments: [
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: pkt(-6, 8),
          endAt: pkt(-6, 9),
          technicianIds: [scenario.electrical.id],
          bayId: null,
        },
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: pkt(-6, 10),
          endAt: pkt(-6, 11),
          technicianIds: [scenario.general.id],
          bayId: null,
        },
        {
          taskId: scenario.second.id,
          status: 'approved',
          startAt: pkt(-6, 9),
          endAt: pkt(-6, 10),
          technicianIds: [scenario.electrical.id],
          bayId: scenario.bay.id,
        },
        {
          taskId: scenario.second.id,
          status: 'approved',
          startAt: pkt(-6, 10),
          endAt: pkt(-6, 11),
          technicianIds: [scenario.electrical.id],
          bayId: scenario.bay.id,
        },
      ],
      unscheduled: [],
    });

    const before = Date.now();
    const response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {});
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(2);

    const updated = await Schedule.findById(schedule.id);
    const firstApproved = updated.assignments.filter(
      (item) => String(item.taskId) === String(scenario.first.id) && item.status === 'approved',
    );
    const secondApproved = updated.assignments.filter(
      (item) => String(item.taskId) === String(scenario.second.id) && item.status === 'approved',
    );
    expect(firstApproved).toHaveLength(1);
    expect(secondApproved).toHaveLength(1);
    expect(new Date(firstApproved[0].startAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(secondApproved[0].startAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(
      updated.assignments.filter((item) => item.status === 'superseded').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('rejects a stale reschedule plan and applies a fresh preview plan', async () => {
    const scenario = await seedScenario();
    await Task.updateMany(
      { workOrderId: scenario.workOrder.id },
      { $set: { windowStart: null, windowEnd: null, status: 'scheduled' } },
    );
    const schedule = await Schedule.create({
      kind: 'initial',
      status: 'approved',
      version: 1,
      approvedAt: pkt(-5, 8).toISOString(),
      assignments: [
        {
          taskId: scenario.first.id,
          status: 'approved',
          startAt: pkt(-5, 9),
          endAt: pkt(-5, 10),
          technicianIds: [scenario.general.id],
          bayId: null,
        },
        {
          taskId: scenario.second.id,
          status: 'approved',
          startAt: pkt(-5, 10),
          endAt: pkt(-5, 11),
          technicianIds: [scenario.electrical.id],
          bayId: scenario.bay.id,
        },
      ],
      unscheduled: [],
    });

    let response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {
      preview: true,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(2);
    const stalePlan = response.body.data.moved.map(({ taskId, startAt, endAt }) => ({
      taskId,
      startAt,
      endAt,
    }));

    await Schedule.updateOne(
      { _id: schedule.id, 'assignments.taskId': scenario.first.id },
      {
        $set: {
          'assignments.$.startAt': pkt(2, 9),
          'assignments.$.endAt': pkt(2, 10),
        },
      },
    );

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {
      plan: stalePlan,
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('STALE_RESCHEDULE_PLAN');
    expect(response.body.error.message).toBe(
      'This reschedule plan has changed; review the new timings and approve again',
    );

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {
      preview: true,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(1);
    const freshPlan = response.body.data.moved.map(({ taskId, startAt, endAt }) => ({
      taskId,
      startAt,
      endAt,
    }));

    response = await deliver(`/api/v1/work-orders/${scenario.workOrder.id}/reschedule`, {
      plan: freshPlan,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.count).toBe(1);
    const updated = await Schedule.findById(schedule.id);
    const kept = updated.assignments.find(
      (item) => String(item.taskId) === String(scenario.first.id),
    );
    expect(new Date(kept.startAt).toISOString()).toBe(pkt(2, 9).toISOString());
  });
});
