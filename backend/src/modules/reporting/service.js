import { Invoice, Payment } from '../finance/model.js';
import { InventoryMovement } from '../inventory/movement-model.js';
import { Part } from '../inventory/model.js';
import { Task, WorkOrder } from '../maintenance/model.js';
import { Resource } from '../resources/model.js';
import { loadLiveAssignments } from '../scheduling/live.js';
import { Schedule } from '../scheduling/model.js';

const DAY = 24 * 60 * 60 * 1000;

function paidTotals(invoices, payments) {
  const paid = new Map(payments.map((row) => [String(row._id), row.paid]));
  let invoiced = 0;
  let received = 0;
  let outstanding = 0;
  let overdue = 0;
  const now = new Date();

  for (const invoice of invoices) {
    const amount = paid.get(String(invoice._id)) ?? 0;
    const remaining = Math.max(0, invoice.totalMinor - amount);
    invoiced += invoice.totalMinor;
    received += amount;
    outstanding += remaining;
    if (remaining > 0 && invoice.dueDate && invoice.dueDate < now) {
      overdue += remaining;
    }
  }
  return { invoiced, received, outstanding, overdue };
}

export async function dashboard() {
  const [openWorkOrders, pendingTasks, activeSchedules, lowStock, invoices] =
    await Promise.all([
      WorkOrder.countDocuments({ status: { $in: ['open', 'scheduled', 'in_progress'] } }),
      Task.countDocuments({ status: 'pending' }),
      Schedule.countDocuments({ status: 'approved' }),
      Part.countDocuments({
        isArchived: false,
        $expr: { $lte: ['$onHandQty', '$reorderThreshold'] },
      }),
      Invoice.find({ status: 'issued' }).lean(),
    ]);

  const payments = await Payment.aggregate([
    { $group: { _id: '$invoiceId', paid: { $sum: '$amountMinor' } } },
  ]);

  return {
    cards: {
      openWorkOrders,
      pendingTasks,
      activeSchedules,
      lowStockParts: lowStock,
    },
    finance: paidTotals(invoices, payments),
  };
}

export async function maintenanceReport({ from, to } = {}) {
  const range = {};
  if (from || to) {
    range.createdAt = {};
    if (from) {
      range.createdAt.$gte = new Date(from);
    }
    if (to) {
      range.createdAt.$lte = new Date(to);
    }
  }

  const [workOrders, tasks, historyRows] = await Promise.all([
    WorkOrder.aggregate([
      { $match: range },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Task.aggregate([
      { $match: range },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    WorkOrder.find(range)
      .populate('clientId', 'displayName')
      .populate('aircraftId', 'registration model')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);

  const invoices = await Invoice.find({
    workOrderId: { $in: historyRows.map((row) => row._id) },
  })
    .select('invoiceNumber status workOrderId totalMinor')
    .lean();
  const invoiceByWorkOrder = new Map(
    invoices.map((invoice) => [String(invoice.workOrderId), invoice]),
  );

  return {
    workOrders: workOrders.map((row) => ({ status: row._id, count: row.count })),
    tasks: tasks.map((row) => ({ status: row._id, count: row.count })),
    history: historyRows.map((row) => {
      const invoice = invoiceByWorkOrder.get(String(row._id));
      return {
        id: row._id,
        code: row.code,
        title: row.title,
        status: row.status,
        aircraftRegistration: row.aircraftId?.registration ?? null,
        aircraftModel: row.aircraftId?.model ?? null,
        clientName: row.clientId?.displayName ?? null,
        createdAt: row.createdAt,
        invoice: invoice
          ? {
              id: invoice._id,
              invoiceNumber: invoice.invoiceNumber,
              status: invoice.status,
              totalMinor: invoice.totalMinor,
            }
          : null,
      };
    }),
  };
}

export async function inventoryReport({ from, to } = {}) {
  const end = to ? new Date(to) : new Date();
  const start = from ? new Date(from) : null;
  const movementRange = {
    createdAt: {
      ...(start ? { $gte: start } : {}),
      $lte: end,
    },
  };

  const [consumption, movements, lowStock, historicalStock] = await Promise.all([
    InventoryMovement.aggregate([
      { $match: { type: 'issue', ...movementRange } },
      { $group: { _id: '$partId', quantity: { $sum: '$quantity' } } },
      {
        $lookup: {
          from: 'parts',
          localField: '_id',
          foreignField: '_id',
          as: 'part',
        },
      },
      { $unwind: { path: '$part', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          partId: '$_id',
          sku: '$part.sku',
          name: '$part.name',
          quantity: 1,
        },
      },
      { $sort: { quantity: -1 } },
      { $limit: 25 },
    ]),
    InventoryMovement.aggregate([
      { $match: movementRange },
      { $group: { _id: '$type', count: { $sum: 1 }, quantity: { $sum: '$quantity' } } },
      { $sort: { _id: 1 } },
    ]),
    Part.aggregate([
      { $match: { isArchived: false } },
      { $match: { $expr: { $lte: ['$onHandQty', '$reorderThreshold'] } } },
      {
        $project: {
          _id: 0,
          id: '$_id',
          sku: 1,
          name: 1,
          onHandQty: 1,
          reorderThreshold: 1,
        },
      },
      { $sort: { onHandQty: 1 } },
      { $limit: 25 },
    ]),
    InventoryMovement.aggregate([
      { $match: { createdAt: { $lte: end } } },
      { $sort: { partId: 1, createdAt: -1 } },
      {
        $group: {
          _id: '$partId',
          onHandAtEnd: { $first: '$balanceAfter' },
          reservedAtEnd: { $first: '$reservedAfter' },
          lastMovementAt: { $first: '$createdAt' },
        },
      },
      {
        $lookup: {
          from: 'parts',
          localField: '_id',
          foreignField: '_id',
          as: 'part',
        },
      },
      { $unwind: { path: '$part', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          partId: '$_id',
          sku: '$part.sku',
          name: '$part.name',
          onHandAtEnd: 1,
          reservedAtEnd: 1,
          lastMovementAt: 1,
        },
      },
      { $sort: { sku: 1 } },
      { $limit: 50 },
    ]),
  ]);

  return {
    period: { from: start, to: end },
    consumption,
    movements: movements.map((row) => ({
      type: row._id,
      count: row.count,
      quantity: row.quantity,
    })),
    lowStock,
    historicalStock,
  };
}

export async function financeReport() {
  const byClient = await Invoice.aggregate([
    { $match: { status: 'issued' } },
    {
      $lookup: {
        from: 'payments',
        localField: '_id',
        foreignField: 'invoiceId',
        as: 'paymentRows',
      },
    },
    { $addFields: { paidMinor: { $sum: '$paymentRows.amountMinor' } } },
    {
      $addFields: {
        outstandingMinor: {
          $max: [{ $subtract: ['$totalMinor', '$paidMinor'] }, 0],
        },
      },
    },
    {
      $group: {
        _id: '$clientId',
        invoicedMinor: { $sum: '$totalMinor' },
        paidMinor: { $sum: '$paidMinor' },
        outstandingMinor: { $sum: '$outstandingMinor' },
      },
    },
    {
      $lookup: {
        from: 'clients',
        localField: '_id',
        foreignField: '_id',
        as: 'client',
      },
    },
    { $unwind: { path: '$client', preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        clientId: '$_id',
        clientName: '$client.displayName',
        invoicedMinor: 1,
        paidMinor: 1,
        outstandingMinor: 1,
      },
    },
    { $sort: { outstandingMinor: -1 } },
  ]);

  const totals = byClient.reduce(
    (accumulator, row) => ({
      invoiced: accumulator.invoiced + row.invoicedMinor,
      received: accumulator.received + row.paidMinor,
      outstanding: accumulator.outstanding + row.outstandingMinor,
    }),
    { invoiced: 0, received: 0, outstanding: 0 },
  );

  const issued = await Invoice.find({ status: 'issued' })
    .populate('clientId', 'displayName')
    .populate('workOrderId', 'code')
    .lean();
  const payments = await Payment.aggregate([
    { $group: { _id: '$invoiceId', paid: { $sum: '$amountMinor' } } },
  ]);
  const paidMap = new Map(payments.map((row) => [String(row._id), row.paid]));
  const invoices = issued.map((invoice) => {
    const paid = paidMap.get(String(invoice._id)) ?? 0;
    return {
      id: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      clientName: invoice.clientId?.displayName ?? null,
      workOrderCode: invoice.workOrderId?.code ?? null,
      currency: invoice.currency,
      totalMinor: invoice.totalMinor,
      paidMinor: paid,
      outstandingMinor: Math.max(0, invoice.totalMinor - paid),
      dueDate: invoice.dueDate,
    };
  });

  return { totals, byClient, invoices };
}

export async function workloadReport({ from, to } = {}) {
  const start = from ? new Date(from) : new Date(Date.now() - 30 * DAY);
  const end = to ? new Date(to) : new Date(Date.now() + DAY);

  // Only live assignments count: approved assignment on an approved schedule of a task
  // that is not completed or cancelled.
  const live = await loadLiveAssignments();
  const minutesByTechnician = new Map();
  for (const assignment of live) {
    if (!(assignment.startAt < end && assignment.endAt > start)) {
      continue;
    }
    const minutes = (assignment.endAt - assignment.startAt) / 60000;
    for (const technicianId of assignment.technicianIds) {
      minutesByTechnician.set(technicianId, (minutesByTechnician.get(technicianId) ?? 0) + minutes);
    }
  }
  if (minutesByTechnician.size === 0) {
    return { from: start, to: end, rows: [] };
  }
  const resources = await Resource.find({ _id: { $in: [...minutesByTechnician.keys()] } });
  const rows = resources
    .map((resource) => {
      const minutes = minutesByTechnician.get(String(resource._id)) ?? 0;
      return {
        technicianId: resource._id,
        name: resource.name,
        code: resource.code,
        minutes,
        hours: Math.round((minutes / 60) * 100) / 100,
      };
    })
    .sort((left, right) => right.minutes - left.minutes);

  return { from: start, to: end, rows };
}
