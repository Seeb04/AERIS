import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AuditLog, User } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Part } from '../src/modules/inventory/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { issueParts } from '../src/modules/inventory/transactions.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';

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
    Part.deleteMany({}),
    InventoryMovement.deleteMany({}),
    Task.deleteMany({}),
    WorkOrder.deleteMany({}),
    Counter.deleteMany({}),
    Client.deleteMany({}),
    Aircraft.deleteMany({}),
    AuditLog.deleteMany({}),
  ]);
});

async function deliver(path, body, method = 'post') {
  const header = await csrf(agent);
  return agent[method](path).set('x-csrf-token', header).send(body);
}

async function seedScenario({
  onHand = 5,
  requiredQty = 3,
  sku = 'P-205',
  purchaseCostMinor = 100000,
} = {}) {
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
    sku,
    name: 'Seal Kit B',
    onHandQty: onHand,
    reorderThreshold: 1,
    purchaseCostMinor,
    defaultBillingPriceMinor: Math.round(purchaseCostMinor * 1.15),
  });
  const task = await Task.create({
    code: 'T-01',
    workOrderId: workOrder.id,
    title: 'Electrical inspection',
    durationMinutes: 60,
    status: 'pending',
    parts: [{ partId: part.id, requiredQty }],
  });

  return { client, aircraft, workOrder, part, task };
}

describe('receipts and movements', () => {
  it('rejects a receipt for an archived part', async () => {
    const { part } = await seedScenario();
    await Part.updateOne({ _id: part.id }, { $set: { isArchived: true } });

    const response = await deliver(`/api/v1/parts/${part.id}/receipts`, { quantity: 1 });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PART_ARCHIVED');
    expect((await Part.findById(part.id)).onHandQty).toBe(5);
  });

  it('receives stock using the stored part price and records order value', async () => {
    const { part } = await seedScenario({ onHand: 2, purchaseCostMinor: 125000 });

    const response = await deliver(`/api/v1/parts/${part.id}/receipts`, {
      quantity: 4,
      unitCostMinor: 1,
      note: 'Supplier delivery',
    });

    expect(response.status).toBe(201);
    expect(response.body.data.part.onHandQty).toBe(6);
    expect(response.body.data.part.purchaseCostMinor).toBe(125000);
    expect(response.body.data.movement.type).toBe('receipt');
    expect(response.body.data.movement.balanceAfter).toBe(6);
    expect(response.body.data.movement.unitCostMinor).toBe(125000);
    expect(response.body.data.movement.totalCostMinor).toBe(500000);

    const movements = await agent.get(`/api/v1/inventory/movements?partId=${part.id}`);
    expect(movements.status).toBe(200);
    expect(movements.body.data).toHaveLength(1);

    const audits = await AuditLog.find({ action: 'inventory.receipt' });
    expect(audits).toHaveLength(1);
  });

  it('scales the order total automatically with received quantity', async () => {
    const { part } = await seedScenario({ onHand: 0, purchaseCostMinor: 80000 });

    const first = await deliver(`/api/v1/parts/${part.id}/receipts`, { quantity: 2 });
    const second = await deliver(`/api/v1/parts/${part.id}/receipts`, { quantity: 5 });

    expect(first.body.data.movement.totalCostMinor).toBe(160000);
    expect(second.body.data.movement.totalCostMinor).toBe(400000);
    expect(second.body.data.movement.unitCostMinor).toBe(80000);
  });
});

describe('reservations', () => {
  it('refuses to archive a part with reserved stock', async () => {
    const { part } = await seedScenario({ onHand: 5, requiredQty: 3 });
    await Part.updateOne({ _id: part.id }, { $set: { reservedQty: 2 } });

    const response = await deliver(`/api/v1/parts/${part.id}/archive`, {});

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PART_RESERVED');
    expect((await Part.findById(part.id)).isArchived).toBe(false);
  });

  it('reserves and releases units against a task requirement', async () => {
    const { part, workOrder, task } = await seedScenario({ onHand: 5, requiredQty: 3 });

    let response = await deliver('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId: task.id,
    });
    expect(response.status).toBe(201);
    expect(response.body.data.part.reservedQty).toBe(2);

    const updatedTask = await Task.findById(task.id);
    expect(updatedTask.parts[0].reservedQty).toBe(2);

    const demand = await agent.get('/api/v1/inventory/demand');
    expect(demand.status).toBe(200);
    const row = demand.body.data.find((item) => String(item.taskId) === String(task.id));
    expect(row.requiredQty).toBe(3);
    expect(row.reservedQty).toBe(2);
    expect(row.unresolvedQty).toBe(1);
    expect(row.shortage).toBe(false);

    response = await deliver('/api/v1/inventory/reservations/release', {
      partId: part.id,
      workOrderId: workOrder.id,
      taskId: task.id,
    });
    expect(response.status).toBe(200);
    expect(response.body.data.part.reservedQty).toBe(0);

    const after = await Task.findById(task.id);
    expect(after.parts[0].reservedQty).toBe(0);
  });

  it('rejects a reservation beyond the requirement or available stock', async () => {
    const { part, workOrder, task } = await seedScenario({ onHand: 5, requiredQty: 3 });

    let response = await deliver('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 4,
      workOrderId: workOrder.id,
      taskId: task.id,
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('RESERVATION_EXCEEDS_REQUIREMENT');

    await Part.updateOne({ _id: part.id }, { $set: { onHandQty: 1 } });

    response = await deliver('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId: task.id,
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INSUFFICIENT_AVAILABLE');
  });

  it('rejects a release with no reservation', async () => {
    const { part, workOrder, task } = await seedScenario();

    const response = await deliver('/api/v1/inventory/reservations/release', {
      partId: part.id,
      workOrderId: workOrder.id,
      taskId: task.id,
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('NO_RESERVATION');
  });
});

describe('issues', () => {
  it('consumes stock, releases the reservation, and records task usage', async () => {
    const { part, workOrder, task } = await seedScenario({ onHand: 10, requiredQty: 5 });

    await deliver('/api/v1/inventory/reservations', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId: task.id,
    });

    const response = await deliver('/api/v1/inventory/issues', {
      partId: part.id,
      quantity: 3,
      workOrderId: workOrder.id,
      taskId: task.id,
    });

    expect(response.status).toBe(200);
    expect(response.body.data.part.onHandQty).toBe(7);
    expect(response.body.data.part.reservedQty).toBe(0);

    const updatedTask = await Task.findById(task.id);
    expect(updatedTask.parts[0].issuedQty).toBe(3);
    expect(updatedTask.parts[0].reservedQty).toBe(0);

    const movements = await InventoryMovement.find({ type: 'issue' });
    expect(movements).toHaveLength(1);
    expect(movements[0].balanceAfter).toBe(7);
  });

  it('charges issued parts at supply price, 15% above purchase cost', async () => {
    const { part, workOrder, task } = await seedScenario({
      onHand: 10,
      requiredQty: 5,
      purchaseCostMinor: 200000,
    });

    const response = await deliver('/api/v1/inventory/issues', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId: task.id,
    });

    expect(response.status).toBe(200);
    expect(response.body.data.movement.unitCostMinor).toBe(200000);
    expect(response.body.data.movement.unitPriceMinor).toBe(230000);
    expect(response.body.data.movement.totalPriceMinor).toBe(460000);

    const demand = await agent.get('/api/v1/inventory/demand');
    const row = demand.body.data.find((item) => String(item.taskId) === String(task.id));
    expect(row.purchaseCostMinor).toBe(200000);
    expect(row.billingPriceMinor).toBe(230000);
  });

  it('rejects an issue when stock is insufficient and leaves everything unchanged', async () => {
    const { part, workOrder, task } = await seedScenario({ onHand: 1, requiredQty: 5 });

    const response = await deliver('/api/v1/inventory/issues', {
      partId: part.id,
      quantity: 2,
      workOrderId: workOrder.id,
      taskId: task.id,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('INSUFFICIENT_STOCK');

    const stored = await Part.findById(part.id);
    expect(stored.onHandQty).toBe(1);
    expect(await InventoryMovement.countDocuments({})).toBe(0);
  });

  it('rejects issuing a part the task does not require', async () => {
    const { workOrder, task } = await seedScenario();
    const other = await Part.create({ sku: 'P-999', name: 'Unrelated Part', onHandQty: 5 });

    const response = await deliver('/api/v1/inventory/issues', {
      partId: other.id,
      quantity: 1,
      workOrderId: workOrder.id,
      taskId: task.id,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('TASK_PART_NOT_REQUIRED');
  });

  it('rolls back the stock update when a later step fails', async () => {
    const { part, workOrder, task } = await seedScenario({ onHand: 5, requiredQty: 3 });
    const actor = await User.findOne({ email: 'admin@aeris.test' });

    await expect(
      issueParts(
        {
          partId: part.id,
          quantity: 2,
          workOrderId: workOrder.id,
          taskId: task.id,
        },
        actor,
        null,
        {
          afterStockUpdate: async () => {
            throw new Error('forced failure after the stock update');
          },
        },
      ),
    ).rejects.toThrow('forced failure after the stock update');

    const storedPart = await Part.findById(part.id);
    const storedTask = await Task.findById(task.id);
    expect(storedPart.onHandQty).toBe(5);
    expect(storedTask.parts[0].issuedQty).toBe(0);
    expect(await InventoryMovement.countDocuments({})).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'inventory.issue' })).toBe(0);
  });

  it('does not let two concurrent issues consume the same last unit', async () => {
    const { part, workOrder, task } = await seedScenario({ onHand: 1, requiredQty: 5 });
    const header = await csrf(agent);
    const payload = {
      partId: part.id,
      quantity: 1,
      workOrderId: workOrder.id,
      taskId: task.id,
    };

    const send = () =>
      agent.post('/api/v1/inventory/issues').set('x-csrf-token', header).send(payload);

    const results = await Promise.all([send(), send()]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual([200, 409]);

    const stored = await Part.findById(part.id);
    expect(stored.onHandQty).toBe(0);
    expect(await InventoryMovement.countDocuments({ type: 'issue' })).toBe(1);
  });
});

describe('demand and permissions', () => {
  it('flags a shortage when unresolved demand exceeds available stock', async () => {
    const { part, task } = await seedScenario({ onHand: 5, requiredQty: 3 });
    await Part.updateOne({ _id: part.id }, { $set: { onHandQty: 1 } });

    const response = await agent.get('/api/v1/inventory/demand');
    const row = response.body.data.find((item) => String(item.taskId) === String(task.id));
    expect(row.shortage).toBe(true);
    expect(row.availableQty).toBe(1);
    expect(row.unresolvedQty).toBe(3);
  });

  it('denies a technician the ability to issue parts', async () => {
    await seedUser({ name: 'Tech User', email: 'tech@aeris.test', role: 'technician' });
    const technician = request.agent(context.app);
    await login(technician, { email: 'tech@aeris.test' });

    const header = await csrf(technician);
    const response = await technician
      .post('/api/v1/inventory/issues')
      .set('x-csrf-token', header)
      .send({
        partId: '000000000000000000000000',
        quantity: 1,
        workOrderId: '000000000000000000000001',
        taskId: '000000000000000000000002',
      });

    expect(response.status).toBe(403);
  });
});
