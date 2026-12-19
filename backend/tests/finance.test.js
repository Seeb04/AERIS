import request from 'supertest';
import PDFDocument from 'pdfkit';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AuditLog } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Invoice, Payment } from '../src/modules/finance/model.js';
import { lineRowHeight } from '../src/modules/finance/pdf.js';
import { Part } from '../src/modules/inventory/model.js';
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
    Invoice.deleteMany({}),
    Payment.deleteMany({}),
    WorkOrder.deleteMany({}),
    Task.deleteMany({}),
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

async function seedWorkOrder(status = 'completed') {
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
  return { client, aircraft, workOrder };
}

const LINE_LABOR = {
  lineType: 'labor',
  description: 'Inspection labor',
  quantity: 2,
  unitRateMinor: 500000,
};
const LINE_PARTS = {
  lineType: 'parts',
  description: 'Seal Kit B',
  quantity: 1,
  unitRateMinor: 1200000,
};

async function createDraft(workOrderId, lines = [LINE_LABOR, LINE_PARTS], extra = {}) {
  return deliver('/api/v1/invoices', {
    workOrderId,
    lines,
    ...extra,
  });
}

describe('invoices', () => {
  it('creates a draft invoice with computed line totals', async () => {
    const { workOrder } = await seedWorkOrder();

    const response = await createDraft(workOrder.id);

    expect(response.status).toBe(201);
    expect(response.body.data.invoiceNumber).toBe('INV-0001');
    expect(response.body.data.status).toBe('draft');
    expect(response.body.data.paymentStatus).toBe('draft');
    expect(response.body.data.totalMinor).toBe(2200000);
    expect(response.body.data.lines[0].lineTotalMinor).toBe(1000000);
    expect(response.body.data.clientId.displayName).toBe('Northstar Aviation');
  });

  it('rejects invoicing a work order that is not completed', async () => {
    const { workOrder } = await seedWorkOrder('open');

    const response = await createDraft(workOrder.id);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('WORK_ORDER_NOT_COMPLETED');
  });

  it('issues a draft and blocks later edits', async () => {
    const { workOrder } = await seedWorkOrder();
    const draft = await createDraft(workOrder.id);
    const invoiceId = draft.body.data.id;

    const issued = await deliver(`/api/v1/invoices/${invoiceId}/issue`, {});
    expect(issued.status).toBe(200);
    expect(issued.body.data.status).toBe('issued');
    expect(issued.body.data.issuedAt).toBeTruthy();
    expect(issued.body.data.paymentStatus).toBe('unpaid');

    const edit = await deliver(`/api/v1/invoices/${invoiceId}`, { notes: 'Late edit' }, 'patch');
    expect(edit.status).toBe(400);
    expect(edit.body.error.code).toBe('INVOICE_NOT_EDITABLE');

    const again = await deliver(`/api/v1/invoices/${invoiceId}/issue`, {});
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVOICE_NOT_DRAFT');
  });

  it('rejects issuing an empty invoice', async () => {
    const { workOrder } = await seedWorkOrder();
    const draft = await createDraft(workOrder.id, []);
    expect(draft.status).toBe(201);
    expect(draft.body.data.totalMinor).toBe(0);

    const issued = await deliver(`/api/v1/invoices/${draft.body.data.id}/issue`, {});
    expect(issued.status).toBe(400);
    expect(issued.body.error.code).toBe('INVOICE_EMPTY');
  });

  it('filters by stored and derived statuses', async () => {
    const { workOrder } = await seedWorkOrder();
    const first = await createDraft(workOrder.id);
    const second = await createDraft(workOrder.id);
    await deliver(`/api/v1/invoices/${second.body.data.id}/issue`, {});
    await deliver(`/api/v1/invoices/${second.body.data.id}/payments`, {
      amountMinor: 2200000,
      method: 'cash',
    });

    const drafts = await agent.get('/api/v1/invoices?status=draft');
    expect(drafts.body.data).toHaveLength(1);
    expect(drafts.body.data[0].id).toBe(first.body.data.id);

    const paid = await agent.get('/api/v1/invoices?status=paid');
    expect(paid.body.data).toHaveLength(1);
    expect(paid.body.data[0].paymentStatus).toBe('paid');
  });
});

describe('payments and balances', () => {
  it('records partial and full payments and rejects overpayment', async () => {
    const { workOrder } = await seedWorkOrder();
    const draft = await createDraft(workOrder.id);
    const invoiceId = draft.body.data.id;

    let response = await deliver(`/api/v1/invoices/${invoiceId}/payments`, {
      amountMinor: 1000000,
      method: 'bank_transfer',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVOICE_NOT_ISSUED');

    await deliver(`/api/v1/invoices/${invoiceId}/issue`, {});

    response = await deliver(`/api/v1/invoices/${invoiceId}/payments`, {
      amountMinor: 1000000,
      method: 'bank_transfer',
      reference: 'TRX-1',
    });
    expect(response.status).toBe(201);
    expect(response.body.data.invoice.paidMinor).toBe(1000000);
    expect(response.body.data.invoice.outstandingMinor).toBe(1200000);
    expect(response.body.data.invoice.paymentStatus).toBe('partially_paid');

    response = await deliver(`/api/v1/invoices/${invoiceId}/payments`, {
      amountMinor: 1300000,
      method: 'cash',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('OVERPAYMENT');

    response = await deliver(`/api/v1/invoices/${invoiceId}/payments`, {
      amountMinor: 1200000,
      method: 'cash',
    });
    expect(response.status).toBe(201);
    expect(response.body.data.invoice.paidMinor).toBe(2200000);
    expect(response.body.data.invoice.outstandingMinor).toBe(0);
    expect(response.body.data.invoice.paymentStatus).toBe('paid');

    const payments = await agent.get('/api/v1/payments');
    expect(payments.status).toBe(200);    expect(payments.body.data).toHaveLength(2);

    const audits = await AuditLog.find({
      action: { $in: ['finance.invoice_issue', 'finance.payment_record'] },
    });
    expect(audits).toHaveLength(3);
  });

  it('derives an overdue status from the due date', async () => {
    const { workOrder } = await seedWorkOrder();
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const draft = await createDraft(workOrder.id, [LINE_LABOR], { dueDate: past });
    await deliver(`/api/v1/invoices/${draft.body.data.id}/issue`, {});

    const overdue = await agent.get('/api/v1/invoices?status=overdue');
    expect(overdue.status).toBe(200);
    expect(overdue.body.data).toHaveLength(1);
    expect(overdue.body.data[0].paymentStatus).toBe('overdue');
    expect(overdue.body.data[0].outstandingMinor).toBe(1000000);
  });

  it('does not let two concurrent payments overpay an invoice', async () => {
    const { workOrder } = await seedWorkOrder();
    const draft = await createDraft(workOrder.id, [LINE_LABOR]);
    const invoiceId = draft.body.data.id;
    await deliver(`/api/v1/invoices/${invoiceId}/issue`, {});

    const header = await csrf(agent);
    const pay = () =>
      agent
        .post(`/api/v1/invoices/${invoiceId}/payments`)
        .set('x-csrf-token', header)
        .send({ amountMinor: 1000000, method: 'cash' });
    const results = await Promise.all([pay(), pay()]);

    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);
    const stored = await Payment.find({ invoiceId });
    expect(stored.reduce((sum, payment) => sum + payment.amountMinor, 0)).toBe(1000000);
  });
});

describe('finance permissions', () => {
  it('denies a technician and allows inventory/finance staff', async () => {
    const { workOrder } = await seedWorkOrder();

    await seedUser({
      name: 'Faisal Rauf',
      email: 'finance@aeris.test',
      role: 'inventory_finance',
    });
    const finance = request.agent(context.app);
    await login(finance, { email: 'finance@aeris.test' });

    let header = await csrf(finance);
    const allowed = await finance
      .post('/api/v1/invoices')
      .set('x-csrf-token', header)
      .send({ workOrderId: workOrder.id, lines: [LINE_PARTS] });
    expect(allowed.status).toBe(201);

    await seedUser({ name: 'Tech User', email: 'tech@aeris.test', role: 'technician' });
    const technician = request.agent(context.app);
    await login(technician, { email: 'tech@aeris.test' });

    header = await csrf(technician);
    const denied = await technician.get('/api/v1/invoices');
    expect(denied.status).toBe(403);
  });
});

function binaryParser(response, callback) {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
}

describe('invoice PDF', () => {
  it('grows an invoice row when its description wraps', () => {
    const doc = new PDFDocument();
    doc.font('Helvetica').fontSize(9);

    expect(lineRowHeight(doc, 'Short', 230)).toBeLessThan(18);
    expect(lineRowHeight(doc, 'Long part description '.repeat(8), 230)).toBeGreaterThan(30);
  });

  it('serves a PDF only for an issued invoice', async () => {
    const { workOrder } = await seedWorkOrder();
    const draft = await createDraft(workOrder.id);
    const id = draft.body.data.id;

    const refused = await agent.get(`/api/v1/invoices/${id}/pdf`);
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('INVOICE_NOT_DOWNLOADABLE');

    await deliver(`/api/v1/invoices/${id}/issue`, {});

    const pdf = await agent
      .get(`/api/v1/invoices/${id}/pdf`)
      .buffer(true)
      .parse(binaryParser);

    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['content-disposition']).toContain('INV-0001.pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.body.length).toBeGreaterThan(1000);
  });
});

describe('invoice line suggestions', () => {
  it('prepopulates billable parts from recorded task issues', async () => {
    const { workOrder } = await seedWorkOrder();
    const part = await Part.create({
      sku: 'P-900',
      name: 'Hydraulic Filter',
      onHandQty: 10,
      purchaseCostMinor: 1200000,
      defaultBillingPriceMinor: 1380000,
      isBillable: true,
    });
    await Task.create({
      code: 'T-01',
      workOrderId: workOrder.id,
      title: 'Inspection',
      durationMinutes: 60,
      status: 'completed',
      parts: [{ partId: part.id, requiredQty: 2, reservedQty: 0, issuedQty: 2 }],
    });

    const response = await agent.get(
      `/api/v1/invoices/line-suggestions?workOrderId=${workOrder.id}`,
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({
      lineType: 'parts',
      description: 'Hydraulic Filter (P-900)',
      quantity: 2,
      unitRateMinor: 1380000,
      lineTotalMinor: 2760000,
    });
  });
});
