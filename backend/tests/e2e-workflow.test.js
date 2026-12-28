import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AuditLog } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Invoice, Payment } from '../src/modules/finance/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';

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
  startAt: pkt(1, 9).toISOString(),
  endAt: pkt(1, 17).toISOString(),
};
const WORKING_HOURS = Array.from({ length: 7 }, (_, day) => ({
  dayOfWeek: day,
  startMinute: 480,
  endMinute: 1080,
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
    Invoice.deleteMany({}),
    Payment.deleteMany({}),
    InventoryMovement.deleteMany({}),
    Schedule.deleteMany({}),
    Task.deleteMany({}),
    WorkOrder.deleteMany({}),
    Counter.deleteMany({}),
    Client.deleteMany({}),
    Aircraft.deleteMany({}),
    Resource.deleteMany({}),
    Part.deleteMany({}),
    AuditLog.deleteMany({}),
  ]);
});

async function deliver(path, body, method = 'post') {
  const header = await csrf(agent);
  return agent[method](path).set('x-csrf-token', header).send(body);
}

describe('end-to-end maintenance workflow', () => {
  it('runs client to cash through scheduling, inventory, invoicing and reports', async () => {
    const client = await Client.create({
      type: 'organization',
      displayName: 'Northstar Aviation',
    });
    const aircraft = await Aircraft.create({
      registration: 'PK-ABC',
      manufacturer: 'ATR',
      model: 'ATR 72-600',
      clientId: client.id,
    });
    const general = await Resource.create({
      type: 'technician',
      code: 'TEC-01',
      name: 'Bilal Ahmed',
      qualifications: ['General'],
      workingHours: WORKING_HOURS,
    });
    const electrical = await Resource.create({
      type: 'technician',
      code: 'TEC-02',
      name: 'Ayesha Khan',
      qualifications: ['Electrical'],
      workingHours: WORKING_HOURS,
    });
    await Resource.create({
      type: 'bay',
      code: 'BAY-01',
      name: 'Bay 1',
      workingHours: WORKING_HOURS,
    });
    const part = await Part.create({
      sku: 'P-205',
      name: 'Seal Kit B',
      onHandQty: 5,
      reorderThreshold: 1,
      defaultBillingPriceMinor: 1200000,
    });

    let response = await deliver('/api/v1/work-orders', {
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Routine inspection package',
    });
    expect(response.status).toBe(201);
    const workOrderId = response.body.data.id;
    expect(response.body.data.code).toBe('WO-0001');

    response = await deliver(`/api/v1/work-orders/${workOrderId}/status`, { status: 'open' });
    expect(response.status).toBe(200);

    const firstTask = await deliver(`/api/v1/work-orders/${workOrderId}/tasks`, {
      title: 'Initial assessment',
      durationMinutes: 60,
      windowStart: HORIZON.startAt,
      windowEnd: HORIZON.endAt,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
    });
    expect(firstTask.status).toBe(201);

    const secondTask = await deliver(`/api/v1/work-orders/${workOrderId}/tasks`, {
      title: 'Electrical inspection',
      durationMinutes: 60,
      windowStart: HORIZON.startAt,
      windowEnd: HORIZON.endAt,
      bayRequired: true,
      qualificationRequirements: [
        { qualification: 'Electrical', count: 1 },
        { qualification: 'General', count: 1 },
      ],
      parts: [{ partId: part.id, requiredQty: 1 }],
    });
    expect(secondTask.status).toBe(201);

    response = await deliver(`/api/v1/tasks/${secondTask.body.data.id}/prerequisites`, {
      prerequisites: [firstTask.body.data.id],
    });
    expect(response.status).toBe(200);

    response = await deliver('/api/v1/schedules/proposals', {
      workOrderIds: [workOrderId],
      horizon: HORIZON,
    });
    expect(response.status).toBe(201);
    const scheduleId = response.body.data.id;
    expect(response.body.data.assignments).toHaveLength(2);
    expect(response.body.data.unscheduled).toHaveLength(0);

    response = await deliver(`/api/v1/schedules/${scheduleId}/approve`, { version: 1 });
    expect(response.status).toBe(200);

    let storedPart = await Part.findById(part.id);
    expect(storedPart.reservedQty).toBe(1);
    let tasks = await Task.find({ workOrderId });
    expect(tasks.every((task) => task.status === 'scheduled')).toBe(true);

    response = await deliver('/api/v1/inventory/issues', {
      partId: part.id,
      quantity: 1,
      workOrderId,
      taskId: secondTask.body.data.id,
    });
    expect(response.status).toBe(200);
    storedPart = await Part.findById(part.id);
    expect(storedPart.onHandQty).toBe(4);
    expect(storedPart.reservedQty).toBe(0);

    for (const taskId of [firstTask.body.data.id, secondTask.body.data.id]) {
      await deliver(`/api/v1/tasks/${taskId}/status`, { status: 'in_progress' });
      const completed = await deliver(`/api/v1/tasks/${taskId}/status`, {
        status: 'completed',
      });
      expect(completed.body.data.status).toBe('completed');
    }

    response = await deliver(`/api/v1/work-orders/${workOrderId}/status`, {
      status: 'completed',
    });
    expect(response.status).toBe(200);

    response = await deliver('/api/v1/invoices', {
      workOrderId,
      lines: [
        {
          lineType: 'labor',
          description: 'Inspection labor',
          quantity: 2,
          unitRateMinor: 500000,
        },
        {
          lineType: 'parts',
          description: 'Seal Kit B',
          quantity: 1,
          unitRateMinor: 1200000,
        },
      ],
    });
    expect(response.status).toBe(201);
    const invoiceId = response.body.data.id;
    const total = response.body.data.totalMinor;
    expect(total).toBe(2200000);

    response = await deliver(`/api/v1/invoices/${invoiceId}/issue`, {});
    expect(response.status).toBe(200);

    response = await deliver(`/api/v1/invoices/${invoiceId}/payments`, {
      amountMinor: total,
      method: 'bank_transfer',
    });
    expect(response.status).toBe(201);
    expect(response.body.data.invoice.outstandingMinor).toBe(0);
    expect(response.body.data.invoice.paymentStatus).toBe('paid');

    const dashboard = await agent.get('/api/v1/reports/dashboard');
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.finance).toMatchObject({
      invoiced: total,
      received: total,
      outstanding: 0,
    });

    const inventoryReport = await agent.get('/api/v1/reports/inventory');
    expect(inventoryReport.body.data.consumption[0]).toMatchObject({
      sku: 'P-205',
      quantity: 1,
    });

    const workload = await agent
      .get('/api/v1/reports/workload')
      .query({ from: HORIZON.startAt, to: HORIZON.endAt });
    expect(workload.status).toBe(200);
    // Workload counts only live assignments; every task on this job is completed.
    const totalHours = workload.body.data.rows.reduce((sum, row) => sum + row.hours, 0);
    expect(totalHours).toBe(0);
    expect(general).toBeDefined();
    expect(electrical).toBeDefined();
  });
});
