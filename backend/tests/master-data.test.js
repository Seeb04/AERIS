import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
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
    Client.deleteMany({}),
    Aircraft.deleteMany({}),
    Resource.deleteMany({}),
    Part.deleteMany({}),
  ]);
});

async function token() {
  return csrf(agent);
}

describe('clients', () => {
  it('creates, searches, updates, and archives a client', async () => {
    let header = await token();
    const created = await agent
      .post('/api/v1/clients')
      .set('x-csrf-token', header)
      .send({
        type: 'organization',
        displayName: 'Northstar Aviation',
        organizationName: 'Northstar Aviation Ltd',
        email: 'OPS@Northstar.Test',
      });

    expect(created.status).toBe(201);
    expect(created.body.data.id).toBeDefined();
    expect(created.body.data.email).toBe('ops@northstar.test');

    header = await token();
    const search = await agent.get('/api/v1/clients?search=north');
    expect(search.status).toBe(200);
    expect(search.body.data).toHaveLength(1);
    expect(search.body.data[0].displayName).toBe('Northstar Aviation');

    header = await token();
    const updated = await agent
      .patch(`/api/v1/clients/${created.body.data.id}`)
      .set('x-csrf-token', header)
      .send({ phone: '+92 300 0000000' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.phone).toBe('+92 300 0000000');

    header = await token();
    const archived = await agent
      .post(`/api/v1/clients/${created.body.data.id}/archive`)
      .set('x-csrf-token', header);
    expect(archived.status).toBe(200);
    expect(archived.body.data.isArchived).toBe(true);

    const active = await agent.get('/api/v1/clients');
    expect(active.body.data).toHaveLength(0);

    const all = await agent.get('/api/v1/clients?includeArchived=true');
    expect(all.body.data).toHaveLength(1);
  });

  it('rejects an invalid client payload', async () => {
    const header = await token();
    const response = await agent
      .post('/api/v1/clients')
      .set('x-csrf-token', header)
      .send({ type: 'organization' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('aircraft', () => {
  async function createClient() {
    const header = await token();
    const response = await agent
      .post('/api/v1/clients')
      .set('x-csrf-token', header)
      .send({ type: 'organization', displayName: 'Indus Charter' });
    return response.body.data;
  }

  it('registers an aircraft, normalises its registration, and rejects duplicates', async () => {
    const client = await createClient();

    let header = await token();
    const created = await agent
      .post('/api/v1/aircraft')
      .set('x-csrf-token', header)
      .send({
        registration: 'pk-abc',
        manufacturer: 'ATR',
        model: 'ATR 72-600',
        clientId: client.id,
        modelTags: ['ATR 72'],
      });

    expect(created.status).toBe(201);
    expect(created.body.data.registration).toBe('PK-ABC');

    header = await token();
    const duplicate = await agent
      .post('/api/v1/aircraft')
      .set('x-csrf-token', header)
      .send({
        registration: 'PK-ABC',
        manufacturer: 'ATR',
        model: 'ATR 72-600',
        clientId: client.id,
      });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('REGISTRATION_TAKEN');
  });

  it('rejects an aircraft with an unknown client and populates the client on read', async () => {
    const client = await createClient();

    let header = await token();
    const invalid = await agent
      .post('/api/v1/aircraft')
      .set('x-csrf-token', header)
      .send({
        registration: 'AP-BQF',
        manufacturer: 'Boeing',
        model: '737-800',
        clientId: '000000000000000000000000',
      });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_REFERENCE');

    header = await token();
    await agent
      .post('/api/v1/aircraft')
      .set('x-csrf-token', header)
      .send({
        registration: 'AP-BQF',
        manufacturer: 'Boeing',
        model: '737-800',
        clientId: client.id,
      });

    const list = await agent.get(`/api/v1/aircraft?clientId=${client.id}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].clientId.displayName).toBe('Indus Charter');
  });
});

describe('resources', () => {
  it('creates technicians and bays and filters by type', async () => {
    let header = await token();
    const technician = await agent
      .post('/api/v1/resources')
      .set('x-csrf-token', header)
      .send({
        type: 'technician',
        code: 'tec-01',
        name: 'Ayesha Khan',
        qualifications: ['Electrical', 'General'],
        workingHours: [{ dayOfWeek: 0, startMinute: 480, endMinute: 1080 }],
      });
    expect(technician.status).toBe(201);
    expect(technician.body.data.code).toBe('TEC-01');

    header = await token();
    const bay = await agent
      .post('/api/v1/resources')
      .set('x-csrf-token', header)
      .send({ type: 'bay', code: 'bay-01', name: 'Bay 1', location: 'Hangar A' });
    expect(bay.status).toBe(201);

    const technicians = await agent.get('/api/v1/resources?type=technician');
    expect(technicians.body.data).toHaveLength(1);
    expect(technicians.body.data[0].name).toBe('Ayesha Khan');

    const qualifications = await agent.get('/api/v1/reference/qualifications');
    expect(qualifications.body.data).toEqual(['Electrical', 'General']);
  });

  it('rejects a duplicate resource code and deactivates a resource', async () => {    let header = await token();
    const created = await agent
      .post('/api/v1/resources')
      .set('x-csrf-token', header)
      .send({ type: 'technician', code: 'TEC-02', name: 'Bilal Ahmed' });

    header = await token();
    const duplicate = await agent
      .post('/api/v1/resources')
      .set('x-csrf-token', header)
      .send({ type: 'technician', code: 'TEC-02', name: 'Another Person' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('RESOURCE_CODE_TAKEN');

    header = await token();
    const deactivated = await agent
      .post(`/api/v1/resources/${created.body.data.id}/deactivate`)
      .set('x-csrf-token', header);
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.data.isActive).toBe(false);

    const active = await agent.get('/api/v1/resources?type=technician');
    expect(active.body.data).toHaveLength(0);
    const all = await agent.get('/api/v1/resources?type=technician&includeInactive=true');
    expect(all.body.data).toHaveLength(1);
  });

  it('refuses to deactivate a resource with upcoming bookings', async () => {
    const header = await token();
    const created = await agent
      .post('/api/v1/resources')
      .set('x-csrf-token', header)
      .send({ type: 'technician', code: 'TEC-77', name: 'Booked Tech' });

    const client = await Client.create({ type: 'organization', displayName: 'Booking Client' });
    const aircraft = await Aircraft.create({
      registration: 'PK-BOK',
      manufacturer: 'ATR',
      model: 'ATR 42',
      clientId: client.id,
    });
    const workOrder = await WorkOrder.create({
      code: 'WO-BOOK-1',
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Upcoming booking job',
      status: 'scheduled',
    });
    const task = await Task.create({
      code: 'T-01',
      workOrderId: workOrder.id,
      title: 'Upcoming task',
      durationMinutes: 60,
      status: 'scheduled',
    });
    await Schedule.create({
      kind: 'manual',
      status: 'approved',
      assignments: [
        {
          taskId: task.id,
          startAt: new Date(Date.now() + 60 * 60 * 1000),
          endAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
          technicianIds: [created.body.data.id],
          status: 'approved',
        },
      ],
    });

    const nextHeader = await token();
    const blocked = await agent
      .post(`/api/v1/resources/${created.body.data.id}/deactivate`)
      .set('x-csrf-token', nextHeader);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('RESOURCE_BOOKED');
  });
});

describe('parts', () => {
  it('computes available quantity and filters by stock condition', async () => {
    let header = await token();
    const healthy = await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({
        sku: 'p-118',
        name: 'Hydraulic Filter',
        onHandQty: 10,
        reservedQty: 2,
        reorderThreshold: 3,
        purchaseCostMinor: 450000,
        defaultBillingPriceMinor: 600000,
      });
    expect(healthy.status).toBe(201);
    expect(healthy.body.data.sku).toBe('P-118');
    expect(healthy.body.data.availableQty).toBe(8);

    header = await token();
    await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-205', name: 'Seal Kit B', onHandQty: 2, reorderThreshold: 5 });

    header = await token();
    await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-402', name: 'Brake Assembly', onHandQty: 0 });

    const low = await agent.get('/api/v1/parts?condition=low');
    expect(low.body.data).toHaveLength(1);
    expect(low.body.data[0].sku).toBe('P-205');

    const out = await agent.get('/api/v1/parts?condition=out');
    expect(out.body.data).toHaveLength(1);
    expect(out.body.data[0].sku).toBe('P-402');

    const search = await agent.get('/api/v1/parts?search=hydraulic');
    expect(search.body.data).toHaveLength(1);
  });

  it('derives the supply price at 15% above the stored purchase price', async () => {
    let header = await token();
    const created = await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({
        sku: 'P-300',
        name: 'Auto Priced Filter',
        purchaseCostMinor: 200000,
        defaultBillingPriceMinor: 1,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.purchaseCostMinor).toBe(200000);
    expect(created.body.data.defaultBillingPriceMinor).toBe(230000);

    header = await token();
    const updated = await agent
      .patch(`/api/v1/parts/${created.body.data.id}`)
      .set('x-csrf-token', header)
      .send({ purchaseCostMinor: 500000, defaultBillingPriceMinor: 1 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.purchaseCostMinor).toBe(500000);
    expect(updated.body.data.defaultBillingPriceMinor).toBe(575000);
  });

  it('paginates parts and reports the total', async () => {
    for (let index = 0; index < 3; index += 1) {
      const header = await token();
      await agent
        .post('/api/v1/parts')
        .set('x-csrf-token', header)
        .send({ sku: `P-91${index}`, name: `Paged Part ${index}` });
    }

    const first = await agent.get('/api/v1/parts?limit=2');
    expect(first.status).toBe(200);
    expect(first.body.data).toHaveLength(2);
    expect(first.body.meta.total).toBe(3);

    const second = await agent.get('/api/v1/parts?limit=2&offset=2');
    expect(second.body.data).toHaveLength(1);
    expect(second.body.meta.total).toBe(3);
  });

  it('keeps stock out of the part update endpoint', async () => {
    let header = await token();
    const created = await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-310', name: 'Stock Guard', onHandQty: 4 });
    expect(created.status).toBe(201);
    const partId = created.body.data.id;

    header = await token();
    const stockEdit = await agent
      .patch(`/api/v1/parts/${partId}`)
      .set('x-csrf-token', header)
      .send({ onHandQty: 99 });
    expect(stockEdit.status).toBe(400);
    expect(stockEdit.body.error.code).toBe('VALIDATION_ERROR');

    header = await token();
    const nameEdit = await agent
      .patch(`/api/v1/parts/${partId}`)
      .set('x-csrf-token', header)
      .send({ name: 'Stock Guard Renamed' });
    expect(nameEdit.status).toBe(200);
    expect(nameEdit.body.data.name).toBe('Stock Guard Renamed');
  });

  it('rejects negative quantities and duplicate SKUs', async () => {
    let header = await token();
    const negative = await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-900', name: 'Bad Part', onHandQty: -1 });
    expect(negative.status).toBe(400);
    expect(negative.body.error.code).toBe('VALIDATION_ERROR');

    header = await token();
    await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-901', name: 'Good Part' });

    header = await token();
    const duplicate = await agent
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-901', name: 'Duplicate Part' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('SKU_TAKEN');
  });
});

describe('master-data permissions', () => {
  it('lets a technician read but not write master data', async () => {
    await seedUser({ name: 'Tech User', email: 'tech@aeris.test', role: 'technician' });
    const technician = request.agent(context.app);
    const loginResponse = await login(technician, { email: 'tech@aeris.test' });
    expect(loginResponse.status).toBe(200);

    const read = await technician.get('/api/v1/clients');
    expect(read.status).toBe(200);

    const header = await csrf(technician);
    const writeClient = await technician
      .post('/api/v1/clients')
      .set('x-csrf-token', header)
      .send({ type: 'individual', displayName: 'Blocked Client' });
    expect(writeClient.status).toBe(403);

    const writePart = await technician
      .post('/api/v1/parts')
      .set('x-csrf-token', header)
      .send({ sku: 'P-777', name: 'Blocked Part' });
    expect(writePart.status).toBe(403);
  });

  it('requires authentication for master data', async () => {
    const response = await request(context.app).get('/api/v1/parts');
    expect(response.status).toBe(401);
  });
});

describe('resource availability', () => {
  it('reports booked technicians and competing work orders for a window', async () => {
    const client = await Client.create({ type: 'organization', displayName: 'Window Client' });
    const aircraft = await Aircraft.create({
      registration: 'PK-WIN',
      manufacturer: 'ATR',
      model: 'ATR 42',
      clientId: client.id,
    });
    const workOrder = await WorkOrder.create({
      code: 'WO-0900',
      clientId: client.id,
      aircraftId: aircraft.id,
      title: 'Window job',
      status: 'scheduled',
    });
    const task = await Task.create({
      code: 'T-01',
      workOrderId: workOrder.id,
      title: 'Window task',
      durationMinutes: 120,
      status: 'scheduled',
    });
    const technician = await Resource.create({
      type: 'technician',
      code: 'TEC-90',
      name: 'Ayesha Khan',
      qualifications: ['General'],
      workingHours: [{ dayOfWeek: 0, startMinute: 480, endMinute: 1080 }],
    });
    await Resource.create({
      type: 'technician',
      code: 'TEC-91',
      name: 'Electrical Only',
      qualifications: ['Electrical'],
      workingHours: [{ dayOfWeek: 0, startMinute: 480, endMinute: 1080 }],
    });
    await Schedule.create({
      kind: 'initial',
      status: 'approved',
      assignments: [
        {
          taskId: task.id,
          startAt: new Date('2026-12-14T03:00:00Z'),
          endAt: new Date('2026-12-14T05:00:00Z'),
          technicianIds: [technician.id],
          bayId: null,
          status: 'approved',
        },
      ],
    });

    const booked = await agent.get(
      '/api/v1/resources/availability?startAt=2026-12-14T03:30:00Z&endAt=2026-12-14T04:00:00Z&qualification=General&type=technician',
    );
    expect(booked.status).toBe(200);
    expect(booked.body.data).toHaveLength(1);
    expect(booked.body.data[0]).toMatchObject({ available: false, availabilityReason: 'Booked' });
    expect(booked.body.data[0].bookedBy[0]).toMatchObject({
      taskCode: 'T-01',
      workOrderCode: 'WO-0900',
    });

    const free = await agent.get(
      '/api/v1/resources/availability?startAt=2026-12-14T06:00:00Z&endAt=2026-12-14T07:00:00Z&qualification=General&type=technician',
    );
    expect(free.body.data[0].available).toBe(true);

    const bookings = await agent.get(
      `/api/v1/resources/${technician.id}/bookings?from=2026-12-14T00:00:00Z&to=2026-12-15T00:00:00Z`,
    );
    expect(bookings.status).toBe(200);
    expect(bookings.body.data.bookings[0]).toMatchObject({
      taskCode: 'T-01',
      workOrderCode: 'WO-0900',
    });
  });
});
