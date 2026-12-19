import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Invoice, Payment } from '../src/modules/finance/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';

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
    Invoice.deleteMany({}),
    Payment.deleteMany({}),
    InventoryMovement.deleteMany({}),
    Part.deleteMany({}),
    Schedule.deleteMany({}),
    Task.deleteMany({}),
    WorkOrder.deleteMany({}),
    Client.deleteMany({}),
    Aircraft.deleteMany({}),
    Resource.deleteMany({}),
  ]);
});

async function seedReports() {
  const client = await Client.create({ type: 'organization', displayName: 'Northstar Aviation' });
  const aircraft = await Aircraft.create({
    registration: 'PK-ABC',
    manufacturer: 'ATR',
    model: 'ATR 72-600',
    clientId: client.id,
  });

  const openWorkOrder = await WorkOrder.create({
    code: 'WO-0001',
    clientId: client.id,
    aircraftId: aircraft.id,
    title: 'Open job',
    status: 'open',
  });
  const completedWorkOrder = await WorkOrder.create({
    code: 'WO-0002',
    clientId: client.id,
    aircraftId: aircraft.id,
    title: 'Completed job',
    status: 'completed',
  });

  const pending = await Task.create({
    code: 'T-01',
    workOrderId: openWorkOrder.id,
    title: 'Pending task',
    durationMinutes: 60,
    status: 'pending',
  });
  await Task.create({
    code: 'T-01',
    workOrderId: completedWorkOrder.id,
    title: 'Completed task',
    durationMinutes: 60,
    status: 'completed',
  });
  const scheduledTask = await Task.create({
    code: 'T-02',
    workOrderId: openWorkOrder.id,
    title: 'Scheduled task',
    durationMinutes: 120,
    status: 'in_progress',
  });

  const part = await Part.create({
    sku: 'P-205',
    name: 'Seal Kit B',
    onHandQty: 2,
    reorderThreshold: 5,
  });
  await InventoryMovement.create({
    type: 'issue',
    partId: part.id,
    quantity: 3,
    balanceAfter: 2,
  });

  const invoice = await Invoice.create({
    invoiceNumber: 'INV-0001',
    clientId: client.id,
    workOrderId: completedWorkOrder.id,
    status: 'issued',
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    lines: [],
    subtotalMinor: 10000,
    totalMinor: 10000,
  });
  await Payment.create({
    invoiceId: invoice.id,
    amountMinor: 4000,
    method: 'cash',
  });

  const technician = await Resource.create({
    type: 'technician',
    code: 'TEC-01',
    name: 'Ayesha Khan',
    qualifications: ['General'],
  });
  await Schedule.create({
    kind: 'initial',
    status: 'approved',
    assignments: [
      {
        taskId: scheduledTask.id,
        startAt: new Date('2026-12-14T03:00:00Z'),
        endAt: new Date('2026-12-14T05:00:00Z'),
        technicianIds: [technician.id],
        bayId: null,
        status: 'approved',
      },
    ],
  });

  return { client, pending, part };
}

describe('reporting endpoints', () => {
  it('returns dashboard counts and finance totals', async () => {
    await seedReports();

    const response = await agent.get('/api/v1/reports/dashboard');
    expect(response.status).toBe(200);
    expect(response.body.data.cards).toMatchObject({
      openWorkOrders: 1,
      pendingTasks: 1,
      activeSchedules: 1,
      lowStockParts: 1,
    });
    expect(response.body.data.finance).toMatchObject({
      invoiced: 10000,
      received: 4000,
      outstanding: 6000,
      overdue: 0,
    });
  });

  it('returns maintenance status groupings', async () => {
    await seedReports();

    const response = await agent.get('/api/v1/reports/maintenance');
    expect(response.status).toBe(200);
    expect(response.body.data.workOrders).toEqual(
      expect.arrayContaining([
        { status: 'open', count: 1 },
        { status: 'completed', count: 1 },
      ]),
    );
    expect(response.body.data.tasks).toEqual(
      expect.arrayContaining([{ status: 'pending', count: 1 }]),
    );
    const completed = response.body.data.history.find((row) => row.code === 'WO-0002');
    expect(completed).toMatchObject({
      aircraftRegistration: 'PK-ABC',
      clientName: 'Northstar Aviation',
      invoice: { invoiceNumber: 'INV-0001', status: 'issued' },
    });
    const open = response.body.data.history.find((row) => row.code === 'WO-0001');
    expect(open.invoice).toBeNull();
  });

  it('returns inventory consumption and low stock from aggregations', async () => {
    await seedReports();

    const response = await agent.get('/api/v1/reports/inventory');
    expect(response.status).toBe(200);
    expect(response.body.data.consumption[0]).toMatchObject({ sku: 'P-205', quantity: 3 });
    expect(response.body.data.lowStock).toHaveLength(1);
    expect(response.body.data.movements[0]).toMatchObject({ type: 'issue', quantity: 3 });
    expect(response.body.data.historicalStock[0]).toMatchObject({
      sku: 'P-205',
      onHandAtEnd: 2,
    });
  });

  it('reports stock at a selected historical period end', async () => {
    await seedReports();

    const before = await agent
      .get('/api/v1/reports/inventory')
      .query({ from: '2020-01-01T00:00:00Z', to: '2021-01-01T00:00:00Z' });
    expect(before.status).toBe(200);
    expect(before.body.data.historicalStock).toHaveLength(0);
    expect(before.body.data.consumption).toHaveLength(0);

    const end = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const after = await agent
      .get('/api/v1/reports/inventory')
      .query({ from: '2020-01-01T00:00:00Z', to: end });
    expect(after.status).toBe(200);
    expect(after.body.data.historicalStock[0]).toMatchObject({
      sku: 'P-205',
      onHandAtEnd: 2,
    });
    expect(after.body.data.consumption[0]).toMatchObject({ sku: 'P-205', quantity: 3 });
  });

  it('returns finance totals grouped by client', async () => {
    await seedReports();

    const response = await agent.get('/api/v1/reports/finance');
    expect(response.status).toBe(200);
    expect(response.body.data.totals).toEqual({
      invoiced: 10000,
      received: 4000,
      outstanding: 6000,
    });
    expect(response.body.data.byClient[0]).toMatchObject({
      clientName: 'Northstar Aviation',
      outstandingMinor: 6000,
    });
    expect(response.body.data.invoices[0]).toMatchObject({
      invoiceNumber: 'INV-0001',
      clientName: 'Northstar Aviation',
      workOrderCode: 'WO-0002',
      outstandingMinor: 6000,
    });
  });

  it('returns technician workload for a date range', async () => {
    await seedReports();

    const response = await agent
      .get('/api/v1/reports/workload')
      .query({ from: '2026-12-14T00:00:00Z', to: '2026-12-15T00:00:00Z' });

    expect(response.status).toBe(200);
    expect(response.body.data.rows[0]).toMatchObject({
      name: 'Ayesha Khan',
      hours: 2,
    });
  });

  it('counts an assignment that overlaps the range even if it starts earlier', async () => {
    await seedReports();

    const response = await agent
      .get('/api/v1/reports/workload')
      .query({ from: '2026-12-14T04:00:00Z', to: '2026-12-14T06:00:00Z' });

    expect(response.status).toBe(200);
    expect(response.body.data.rows[0]).toMatchObject({
      name: 'Ayesha Khan',
      hours: 2,
    });
  });

  it('includes the whole selected end day', async () => {
    await seedReports();
    const today = new Date().toISOString().slice(0, 10);

    const response = await agent.get('/api/v1/reports/maintenance').query({ to: today });

    expect(response.status).toBe(200);
    expect(response.body.data.history.map((row) => row.code)).toEqual(
      expect.arrayContaining(['WO-0001', 'WO-0002']),
    );
  });

  it('denies a technician access to reports', async () => {
    await seedUser({ name: 'Tech User', email: 'tech@aeris.test', role: 'technician' });
    const technician = request.agent(context.app);
    await login(technician, { email: 'tech@aeris.test' });

    const response = await technician.get('/api/v1/reports/dashboard');
    expect(response.status).toBe(403);
  });
});
