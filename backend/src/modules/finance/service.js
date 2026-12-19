import { withTransaction } from '../../shared/db/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { escapeRegex } from '../../shared/utils/regex.js';
import { recordAudit } from '../administration/audit.js';
import { WorkOrder, Task, nextSequence } from '../maintenance/model.js';
import { resolveBillingPrice } from '../inventory/pricing.js';

import { Invoice, Payment } from './model.js';
import { buildInvoicePdf } from './pdf.js';

function computeLines(lines = []) {
  return lines.map((line) => ({
    ...line,
    lineTotalMinor: Math.round(line.quantity * line.unitRateMinor),
  }));
}

function totalsFor(lines) {
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
  return { subtotalMinor: subtotal, totalMinor: subtotal };
}

function paymentStatus(invoice, paidMinor) {
  if (invoice.status === 'draft') {
    return 'draft';
  }
  if (invoice.status === 'void') {
    return 'void';
  }
  const outstanding = Math.max(0, invoice.totalMinor - paidMinor);
  if (outstanding === 0) {
    return 'paid';
  }
  if (invoice.dueDate && invoice.dueDate < new Date()) {
    return 'overdue';
  }
  if (paidMinor > 0) {
    return 'partially_paid';
  }
  return 'unpaid';
}

async function paidByInvoice(invoiceIds, session = null) {
  if (invoiceIds.length === 0) {
    return new Map();
  }
  const aggregate = Payment.aggregate([
    { $match: { invoiceId: { $in: invoiceIds } } },
    { $group: { _id: '$invoiceId', paid: { $sum: '$amountMinor' } } },
  ]);
  if (session) {
    aggregate.session(session);
  }
  const rows = await aggregate;
  return new Map(rows.map((row) => [String(row._id), row.paid]));
}

async function decorate(invoices, session = null) {
  const paid = await paidByInvoice(
    invoices.map((invoice) => invoice._id),
    session,
  );
  return invoices.map((invoice) => {
    const paidMinor = paid.get(String(invoice._id)) ?? 0;
    return {
      ...invoice.toJSON(),
      paidMinor,
      outstandingMinor: Math.max(0, invoice.totalMinor - paidMinor),
      paymentStatus: paymentStatus(invoice, paidMinor),
    };
  });
}

export async function createInvoice(input, actor, request) {
  const workOrder = await WorkOrder.findById(input.workOrderId);
  if (!workOrder) {
    throw new AppError('WORK_ORDER_NOT_FOUND', 'The requested work order does not exist', 404);
  }
  if (workOrder.status !== 'completed') {
    throw new AppError(
      'WORK_ORDER_NOT_COMPLETED',
      'Only a completed work order can be invoiced',
      400,
    );
  }

  const lines = computeLines(input.lines ?? []);
  const totals = totalsFor(lines);
  const dueDate = input.dueDate
    ? new Date(input.dueDate)
    : new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const sequence = await nextSequence('invoice');

  const invoice = await Invoice.create({
    invoiceNumber: `INV-${String(sequence).padStart(4, '0')}`,
    clientId: workOrder.clientId,
    workOrderId: workOrder.id,
    status: 'draft',
    currency: input.currency ?? 'PKR',
    dueDate,
    lines,
    ...totals,
    notes: input.notes ?? null,
  });

  await recordAudit({
    actor,
    action: 'finance.invoice_create',
    entityType: 'invoice',
    entityId: invoice.id,
    metadata: { invoiceNumber: invoice.invoiceNumber, totalMinor: invoice.totalMinor },
    request,
  });

  return getInvoice(invoice.id);
}

export async function getInvoice(id) {
  const invoice = await Invoice.findById(id)
    .populate('clientId', 'displayName type email')
    .populate('workOrderId', 'code title status');
  if (!invoice) {
    throw new AppError('INVOICE_NOT_FOUND', 'The requested invoice does not exist', 404);
  }
  const [decorated] = await decorate([invoice]);
  return decorated;
}

export async function listInvoices({ status, clientId, workOrderId, search } = {}) {
  const filter = {};
  const storedStatuses = ['draft', 'issued', 'void'];
  if (status && storedStatuses.includes(status)) {
    filter.status = status;
  } else if (status) {
    filter.status = 'issued';
  }
  if (clientId) {
    filter.clientId = clientId;
  }
  if (workOrderId) {
    filter.workOrderId = workOrderId;
  }
  if (search) {
    filter.invoiceNumber = { $regex: escapeRegex(search), $options: 'i' };
  }

  const invoices = await Invoice.find(filter)
    .populate('clientId', 'displayName type')
    .populate('workOrderId', 'code title')
    .sort({ createdAt: -1 })
    .limit(200);

  const decorated = await decorate(invoices);
  if (status && !storedStatuses.includes(status)) {
    return decorated.filter((invoice) => invoice.paymentStatus === status);
  }
  return decorated;
}

export async function updateInvoice(id, input, actor, request) {
  const invoice = await Invoice.findById(id);
  if (!invoice) {
    throw new AppError('INVOICE_NOT_FOUND', 'The requested invoice does not exist', 404);
  }
  if (invoice.status !== 'draft') {
    throw new AppError(
      'INVOICE_NOT_EDITABLE',
      'Only a draft invoice can be edited',
      400,
    );
  }

  if (input.lines !== undefined) {
    invoice.lines = computeLines(input.lines);
    Object.assign(invoice, totalsFor(invoice.lines));
  }
  if (input.dueDate !== undefined) {
    invoice.dueDate = new Date(input.dueDate);
  }
  if (input.notes !== undefined) {
    invoice.notes = input.notes;
  }

  await invoice.save();
  await recordAudit({
    actor,
    action: 'finance.invoice_update',
    entityType: 'invoice',
    entityId: invoice.id,
    metadata: { totalMinor: invoice.totalMinor },
    request,
  });
  return getInvoice(id);
}

export async function issueInvoice(id, actor, request) {
  await withTransaction(async (session) => {
    const invoice = await Invoice.findById(id).session(session);
    if (!invoice) {
      throw new AppError('INVOICE_NOT_FOUND', 'The requested invoice does not exist', 404);
    }
    if (invoice.status !== 'draft') {
      throw new AppError('INVOICE_NOT_DRAFT', 'Only a draft invoice can be issued', 400);
    }
    if (!invoice.lines.length || invoice.totalMinor <= 0) {
      throw new AppError('INVOICE_EMPTY', 'Add at least one line before issuing', 400);
    }

    invoice.status = 'issued';
    invoice.issueDate = new Date();
    invoice.issuedAt = new Date();
    invoice.issuedBy = actor?.id ?? null;
    await invoice.save({ session });

    await recordAudit({
      actor,
      action: 'finance.invoice_issue',
      entityType: 'invoice',
      entityId: invoice.id,
      metadata: { invoiceNumber: invoice.invoiceNumber, totalMinor: invoice.totalMinor },
      request,
      session,
    });
  });

  return getInvoice(id);
}

export async function recordPayment(id, input, actor, request) {
  const payment = await withTransaction(async (session) => {
    const invoice = await Invoice.findById(id).session(session);
    if (!invoice) {
      throw new AppError('INVOICE_NOT_FOUND', 'The requested invoice does not exist', 404);
    }
    if (invoice.status !== 'issued') {
      throw new AppError('INVOICE_NOT_ISSUED', 'Payments apply to issued invoices only', 400);
    }

    const paid = (await paidByInvoice([invoice._id], session)).get(String(invoice._id)) ?? 0;
    const outstanding = invoice.totalMinor - paid;
    if (input.amountMinor > outstanding) {
      throw new AppError(
        'OVERPAYMENT',
        `Only ${outstanding} minor units remain outstanding`,
        400,
      );
    }

    const [created] = await Payment.create(
      [
        {
          invoiceId: invoice.id,
          amountMinor: input.amountMinor,
          currency: invoice.currency,
          method: input.method,
          receivedAt: input.receivedAt ? new Date(input.receivedAt) : new Date(),
          reference: input.reference ?? null,
          note: input.note ?? null,
          recordedBy: actor?.id ?? null,
        },
      ],
      { session },
    );

    // Touch the invoice so two concurrent payments conflict and one retries
    // against the other's committed payment instead of both passing the check.
    await Invoice.updateOne(
      { _id: invoice._id },
      { $set: { updatedAt: new Date() } },
      { session },
    );

    await recordAudit({
      actor,
      action: 'finance.payment_record',
      entityType: 'invoice',
      entityId: invoice.id,
      metadata: {
        paymentId: created.id,
        amountMinor: created.amountMinor,
        method: created.method,
      },
      request,
      session,
    });

    return created;
  });

  return { invoice: await getInvoice(id), payment: payment.toJSON() };
}

export async function listPayments({ limit = 200 } = {}) {
  const payments = await Payment.find({})
    .populate('invoiceId', 'invoiceNumber totalMinor status')
    .sort({ receivedAt: -1 })
    .limit(Math.min(limit, 500));
  return payments.map((payment) => payment.toJSON());
}

export async function getInvoicePdf(id) {
  const invoice = await getInvoice(id);
  if (invoice.status !== 'issued') {
    throw new AppError('INVOICE_NOT_DOWNLOADABLE', 'Only issued invoices have a PDF', 400);
  }
  const payments = await Payment.find({ invoiceId: id }).sort({ receivedAt: 1 }).lean();
  const buffer = await buildInvoicePdf(invoice, payments);
  return { buffer, filename: `${invoice.invoiceNumber}.pdf` };
}

export async function invoiceLineSuggestions(workOrderId) {
  const tasks = await Task.find({ workOrderId }).populate(
    'parts.partId',
    'sku name purchaseCostMinor defaultBillingPriceMinor isBillable',
  );

  const lines = [];
  for (const task of tasks) {
    for (const requirement of task.parts ?? []) {
      const part = requirement.partId;
      if (!part || part.isBillable === false || requirement.issuedQty <= 0) {
        continue;
      }
      const unitRateMinor = resolveBillingPrice(part);
      lines.push({
        lineType: 'parts',
        description: `${part.name} (${part.sku})`,
        quantity: requirement.issuedQty,
        unitRateMinor,
        lineTotalMinor: Math.round(requirement.issuedQty * unitRateMinor),
        partId: part.id,
        taskId: task.id,
      });
    }
  }
  return lines;
}
