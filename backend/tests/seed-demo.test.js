import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AuditLog, User } from '../src/modules/administration/model.js';
import { Aircraft, Client } from '../src/modules/clients-aircraft/model.js';
import { Invoice, Payment } from '../src/modules/finance/model.js';
import { InventoryMovement } from '../src/modules/inventory/movement-model.js';
import { Part } from '../src/modules/inventory/model.js';
import { Counter, Task, WorkOrder } from '../src/modules/maintenance/model.js';
import { Resource } from '../src/modules/resources/model.js';
import { Schedule } from '../src/modules/scheduling/model.js';
import { DEMO_REFERENCE_NOW, seedDemoData } from '../src/seed/demo-data.js';
import { verifyPassword } from '../src/shared/security/password.js';
import { resourceAvailable } from '../src/shared/time/availability.js';

import { startTestApp } from './support/test-app.js';

let context;

const WORK_ORDER_STATUS_COUNTS = {
  draft: 3,
  open: 4,
  scheduled: 5,
  in_progress: 4,
  completed: 5,
  cancelled: 3,
};

function idOf(value) {
  return String(value?._id ?? value);
}

function hasCycle(graph) {
  const visiting = new Set();
  const visited = new Set();
  function visit(node) {
    if (visiting.has(node)) {
      return true;
    }
    if (visited.has(node)) {
      return false;
    }
    visiting.add(node);
    for (const next of graph.get(node) ?? []) {
      if (visit(next)) {
        return true;
      }
    }
    visiting.delete(node);
    visited.add(node);
    return false;
  }
  for (const node of graph.keys()) {
    if (visit(node)) {
      return true;
    }
  }
  return false;
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

function normalizeDocuments(documents) {
  return documents
    .map((document) => {
      const plain = document.toObject();
      delete plain.passwordHash;
      delete plain.__v;
      return plain;
    })
    .sort((left, right) => String(left._id).localeCompare(String(right._id)));
}

async function loadData() {
  const [
    users,
    clients,
    aircraft,
    technicians,
    bays,
    parts,
    movements,
    workOrders,
    tasks,
    schedules,
    invoices,
    payments,
    counters,
    auditLogs,
  ] = await Promise.all([
    User.find({}),
    Client.find({}),
    Aircraft.find({}),
    Resource.find({ type: 'technician' }),
    Resource.find({ type: 'bay' }),
    Part.find({}),
    InventoryMovement.find({}).sort({ createdAt: 1, _id: 1 }),
    WorkOrder.find({}).sort({ code: 1 }),
    Task.find({}).sort({ workOrderId: 1, code: 1 }),
    Schedule.find({}).sort({ createdAt: 1, _id: 1 }),
    Invoice.find({}).sort({ invoiceNumber: 1 }),
    Payment.find({}).sort({ receivedAt: 1, _id: 1 }),
    Counter.find({}).sort({ key: 1 }),
    AuditLog.find({}).sort({ createdAt: 1, _id: 1 }),
  ]);

  return {
    users,
    clients,
    aircraft,
    technicians,
    bays,
    parts,
    movements,
    workOrders,
    tasks,
    schedules,
    invoices,
    payments,
    counters,
    auditLogs,
  };
}

beforeAll(async () => {
  context = await startTestApp();
  const first = await seedDemoData({ reset: true, allowAnyDatabase: true });
  expect(first.skipped).toBe(false);
  expect(first.counts).toMatchObject({
    users: 9,
    clients: 12,
    aircraft: 20,
    technicians: 10,
    bays: 4,
    parts: 40,
    workOrders: 24,
    tasks: 90,
    schedules: 8,
    invoices: 18,
    counters: 26,
  });
});

afterAll(async () => {
  await context.stop();
});

describe('demo seed volume', () => {
  it('creates the requested base dataset', async () => {
    const data = await loadData();

    expect(data.users).toHaveLength(9);
    expect(data.clients).toHaveLength(12);
    expect(data.aircraft).toHaveLength(20);
    expect(data.technicians).toHaveLength(10);
    expect(data.bays).toHaveLength(4);
    expect(data.parts).toHaveLength(40);
    expect(data.workOrders).toHaveLength(24);
    expect(data.tasks).toHaveLength(90);
    expect(data.schedules).toHaveLength(8);
    expect(data.invoices).toHaveLength(18);
    expect(data.movements.length).toBeGreaterThanOrEqual(40);
    expect(data.payments.length).toBeGreaterThanOrEqual(8);
    expect(data.counters).toHaveLength(26);

    expect(new Set(data.users.map((user) => user.role))).toEqual(
      new Set(['manager', 'technician', 'inventory_finance', 'admin', 'viewer']),
    );
    expect(
      data.users.filter((user) => user.role === 'inventory_finance'),
    ).toHaveLength(2);
    const staff = data.users.filter((user) => user.role !== 'viewer');
    expect(new Set(staff.map((user) => user.passwordHash)).size).toBe(1);
    const viewer = data.users.find((user) => user.role === 'viewer');
    expect(viewer.email).toBe('aeris.demo@aeris.test');
    expect(await verifyPassword(viewer.passwordHash, 'aeris.demo.test')).toBe(true);
    expect(viewer.passwordHash).not.toBe(staff[0].passwordHash);

    const statusCounts = {};
    for (const order of data.workOrders) {
      statusCounts[order.status] = (statusCounts[order.status] ?? 0) + 1;
    }
    expect(statusCounts).toEqual(WORK_ORDER_STATUS_COUNTS);

    const scheduleCounts = {};
    for (const schedule of data.schedules) {
      scheduleCounts[schedule.status] = (scheduleCounts[schedule.status] ?? 0) + 1;
    }
    expect(scheduleCounts).toEqual({
      approved: 5,
      proposed: 2,
      superseded: 1,
    });

    expect(new Set(data.aircraft.map((plane) => plane.registration)).size).toBe(20);
    expect(new Set(data.parts.map((part) => part.sku)).size).toBe(40);
  });
});

describe('work order and task graph', () => {
  it('keeps every task inside an existing work order with an acyclic same-order prerequisite graph', async () => {
    const { workOrders, tasks } = await loadData();
    const workOrderIds = new Set(workOrders.map((order) => idOf(order._id)));
    const taskById = new Map(tasks.map((task) => [idOf(task._id), task]));

    for (const task of tasks) {
      expect(workOrderIds.has(idOf(task.workOrderId))).toBe(true);
      expect(task.durationMinutes).toBeGreaterThanOrEqual(30);
      expect(task.durationMinutes).toBeLessThanOrEqual(240);
      expect(task.qualificationRequirements.length).toBeGreaterThanOrEqual(1);
      expect(task.qualificationRequirements.length).toBeLessThanOrEqual(2);
      expect(task.parts.length).toBeGreaterThanOrEqual(0);
      expect(task.parts.length).toBeLessThanOrEqual(2);

      for (const prerequisiteId of task.prerequisites) {
        const prerequisite = taskById.get(idOf(prerequisiteId));
        expect(prerequisite).toBeTruthy();
        expect(idOf(prerequisite.workOrderId)).toBe(idOf(task.workOrderId));
      }
    }

    const graph = new Map(
      tasks.map((task) => [
        idOf(task._id),
        task.prerequisites.map((prerequisite) => idOf(prerequisite)),
      ]),
    );
    expect(hasCycle(graph)).toBe(false);
  });

  it('keeps work order status compatible with its tasks', async () => {
    const { workOrders, tasks } = await loadData();
    const tasksByWorkOrder = new Map();
    for (const task of tasks) {
      const key = idOf(task.workOrderId);
      if (!tasksByWorkOrder.has(key)) {
        tasksByWorkOrder.set(key, []);
      }
      tasksByWorkOrder.get(key).push(task);
    }

    for (const order of workOrders) {
      const orderTasks = tasksByWorkOrder.get(idOf(order._id)) ?? [];
      expect(orderTasks.length).toBeGreaterThan(0);

      if (order.status === 'draft' || order.status === 'open') {
        expect(orderTasks.every((task) => task.status === 'pending')).toBe(true);
      } else if (order.status === 'scheduled') {
        expect(orderTasks.every((task) => task.status === 'scheduled')).toBe(true);
      } else if (order.status === 'in_progress') {
        expect(orderTasks.some((task) => task.status === 'in_progress')).toBe(true);
        expect(
          orderTasks.every((task) => ['completed', 'in_progress'].includes(task.status)),
        ).toBe(true);
      } else if (order.status === 'completed') {
        expect(orderTasks.every((task) => task.status === 'completed')).toBe(true);
        expect(order.completedAt).toBeTruthy();
      } else if (order.status === 'cancelled') {
        expect(orderTasks.every((task) => task.status === 'cancelled')).toBe(true);
        expect(order.cancelledAt).toBeTruthy();
      }

      for (const task of orderTasks) {
        if (task.status === 'completed') {
          expect(task.progressPercent).toBe(100);
          expect(task.startedAt).toBeTruthy();
          expect(task.completedAt).toBeTruthy();
          expect(task.completedAt.getTime()).toBeGreaterThan(task.startedAt.getTime());
        } else if (task.status === 'in_progress') {
          expect(task.progressPercent).toBeGreaterThan(0);
          expect(task.progressPercent).toBeLessThan(100);
          expect(task.startedAt).toBeTruthy();
          expect(task.startedAt.getTime()).toBeLessThanOrEqual(DEMO_REFERENCE_NOW.getTime());
          expect(task.completedAt).toBeNull();
        } else if (task.status === 'pending' || task.status === 'scheduled') {
          expect(task.progressPercent).toBe(0);
          expect(task.startedAt).toBeNull();
          expect(task.completedAt).toBeNull();
        } else if (task.status === 'cancelled') {
          expect(task.progressPercent).toBe(0);
          expect(task.completedAt).toBeNull();
        }
      }
    }
  });
});

describe('schedule consistency', () => {
  it('has conflict-free approved schedules inside their horizon', async () => {
    const { schedules, tasks, technicians, bays } = await loadData();
    const approved = schedules.filter((schedule) => schedule.status === 'approved');
    expect(approved).toHaveLength(5);

    const taskById = new Map(tasks.map((task) => [idOf(task._id), task]));
    const technicianById = new Map(
      technicians.map((technician) => [idOf(technician._id), technician]),
    );
    const bayById = new Map(bays.map((bay) => [idOf(bay._id), bay]));

    const assignmentByTask = new Map();
    const allAssignments = [];

    for (const schedule of approved) {
      const horizon = schedule.metrics?.horizon;
      expect(horizon).toBeTruthy();
      const horizonStart = new Date(horizon.startAt).getTime();
      const horizonEnd = new Date(horizon.endAt).getTime();
      expect(horizonEnd).toBeGreaterThan(horizonStart);
      expect(schedule.assignments.length).toBeGreaterThan(0);

      for (const assignment of schedule.assignments) {
        const task = taskById.get(idOf(assignment.taskId));
        expect(task).toBeTruthy();
        expect(assignment.status).toBe('approved');

        const start = assignment.startAt.getTime();
        const end = assignment.endAt.getTime();
        expect(end).toBeGreaterThan(start);
        expect(start).toBeGreaterThanOrEqual(horizonStart);
        expect(end).toBeLessThanOrEqual(horizonEnd);

        const teamIds = assignment.technicianIds.map((technician) => idOf(technician));
        expect(new Set(teamIds).size).toBe(teamIds.length);
        expect(teamIds.length).toBe(
          task.qualificationRequirements.reduce(
            (sum, requirement) => sum + requirement.count,
            0,
          ),
        );

        for (const technicianId of teamIds) {
          const technician = technicianById.get(technicianId);
          expect(technician).toBeTruthy();
          expect(resourceAvailable(assignment.startAt, assignment.endAt, technician)).toBe(
            true,
          );
        }

        const remainingTeam = [...teamIds];
        const qualificationSlots = task.qualificationRequirements.flatMap(
          (requirement) =>
            Array.from({ length: requirement.count }, () => requirement.qualification),
        );
        const usedTechnicians = new Set();
        function matchSlots(slotIndex) {
          if (slotIndex === qualificationSlots.length) {
            return true;
          }
          for (const technicianId of remainingTeam) {
            if (usedTechnicians.has(technicianId)) {
              continue;
            }
            if (
              !(technicianById.get(technicianId).qualifications ?? []).includes(
                qualificationSlots[slotIndex],
              )
            ) {
              continue;
            }
            usedTechnicians.add(technicianId);
            if (matchSlots(slotIndex + 1)) {
              return true;
            }
            usedTechnicians.delete(technicianId);
          }
          return false;
        }
        expect(matchSlots(0)).toBe(true);

        if (task.bayRequired) {
          expect(assignment.bayId).toBeTruthy();
        } else {
          expect(assignment.bayId).toBeNull();
        }
        if (assignment.bayId) {
          const bay = bayById.get(idOf(assignment.bayId));
          expect(bay).toBeTruthy();
          expect(resourceAvailable(assignment.startAt, assignment.endAt, bay)).toBe(true);
        }

        const existing = assignmentByTask.get(idOf(task._id));
        if (existing) {
          const existingSchedule = existing.schedule;
          expect(existingSchedule.status).toBe('approved');
          // The same task may appear in a superseded schedule, but two approved
          // schedules must never both claim it.
          expect(existingSchedule._id.toString()).not.toBe(schedule._id.toString());
          throw new Error(`Task ${task.code} is assigned by two approved schedules`);
        }
        assignmentByTask.set(idOf(task._id), { assignment, schedule });
        allAssignments.push(assignment);
      }
    }

    // No shared technician or bay while two approved assignments overlap.
    for (let leftIndex = 0; leftIndex < allAssignments.length; leftIndex += 1) {
      const left = allAssignments[leftIndex];
      for (
        let rightIndex = leftIndex + 1;
        rightIndex < allAssignments.length;
        rightIndex += 1
      ) {
        const right = allAssignments[rightIndex];
        if (
          !overlaps(
            left.startAt.getTime(),
            left.endAt.getTime(),
            right.startAt.getTime(),
            right.endAt.getTime(),
          )
        ) {
          continue;
        }
        const leftTechnicians = new Set(left.technicianIds.map((id) => idOf(id)));
        expect(
          right.technicianIds.some((id) => leftTechnicians.has(idOf(id))),
        ).toBe(false);
        if (left.bayId && right.bayId) {
          expect(idOf(left.bayId)).not.toBe(idOf(right.bayId));
        }
      }
    }

    // Prerequisites finish before dependants start.
    for (const task of tasks) {
      const covered = assignmentByTask.get(idOf(task._id));
      if (!covered) {
        continue;
      }
      for (const prerequisiteId of task.prerequisites) {
        const prerequisiteAssignment = assignmentByTask.get(idOf(prerequisiteId));
        if (prerequisiteAssignment) {
          expect(
            prerequisiteAssignment.assignment.endAt.getTime(),
          ).toBeLessThanOrEqual(covered.assignment.startAt.getTime());
        } else {
          const prerequisite = taskById.get(idOf(prerequisiteId));
          expect(['completed', 'cancelled']).toContain(prerequisite.status);
        }
      }
    }

    // The approved schedules cover every task that is scheduled, in progress
    // or completed.
    for (const task of tasks) {
      if (['scheduled', 'in_progress', 'completed'].includes(task.status)) {
        expect(assignmentByTask.has(idOf(task._id))).toBe(true);
      }
    }
  });

  it('gives every resource Monday-Saturday 08:00-18:00 working hours', async () => {
    const { technicians, bays } = await loadData();
    for (const resource of [...technicians, ...bays]) {
      expect(resource.workingHours).toHaveLength(6);
      expect(resource.workingHours.map((window) => window.dayOfWeek)).toEqual([
        0, 1, 2, 3, 4, 5,
      ]);
      for (const window of resource.workingHours) {
        expect(window.startMinute).toBe(8 * 60);
        expect(window.endMinute).toBe(18 * 60);
      }
    }
  });
});

describe('inventory history', () => {
  it('reconciles part totals to the recorded movements and task consumption', async () => {
    const { parts, movements, tasks } = await loadData();
    const partById = new Map(parts.map((part) => [idOf(part._id), part]));

    const movementsByPart = new Map();
    for (const movement of movements) {
      const key = idOf(movement.partId);
      if (!movementsByPart.has(key)) {
        movementsByPart.set(key, []);
      }
      movementsByPart.get(key).push(movement);
    }

    const issueQuantityByTaskPart = new Map();

    for (const part of parts) {
      const history = (movementsByPart.get(idOf(part._id)) ?? []).sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          String(left._id).localeCompare(String(right._id)),
      );

      let onHand = 0;
      let reserved = 0;
      let received = 0;
      let issued = 0;
      let reservedTotal = 0;
      let releasedTotal = 0;

      for (const movement of history) {
        if (movement.type === 'receipt') {
          onHand += movement.quantity;
          received += movement.quantity;
        } else if (movement.type === 'issue') {
          expect(reserved).toBeGreaterThanOrEqual(movement.quantity);
          onHand -= movement.quantity;
          reserved -= movement.quantity;
          issued += movement.quantity;
          const key = `${idOf(movement.taskId)}:${idOf(movement.partId)}`;
          issueQuantityByTaskPart.set(
            key,
            (issueQuantityByTaskPart.get(key) ?? 0) + movement.quantity,
          );
        } else if (movement.type === 'reservation') {
          reserved += movement.quantity;
          reservedTotal += movement.quantity;
        } else if (movement.type === 'release') {
          reserved -= movement.quantity;
          releasedTotal += movement.quantity;
        } else if (movement.type === 'adjustment') {
          onHand += movement.quantity;
        }

        expect(onHand).toBeGreaterThanOrEqual(0);
        expect(reserved).toBeGreaterThanOrEqual(0);
        expect(reserved).toBeLessThanOrEqual(onHand);
        expect(movement.balanceAfter).toBe(onHand);
        if (movement.reservedAfter !== null && movement.reservedAfter !== undefined) {
          expect(movement.reservedAfter).toBe(reserved);
        }
      }

      expect(part.onHandQty).toBe(onHand);
      expect(part.reservedQty).toBe(reserved);
      expect(part.onHandQty).toBe(received - issued);
      expect(part.reservedQty).toBe(reservedTotal - releasedTotal - issued);
      expect(part.availableQty).toBe(part.onHandQty - part.reservedQty);
      expect(part.availableQty).toBeGreaterThanOrEqual(0);
    }

    // Remaining reservations are exactly the task requirements still holding
    // stock, and issued quantities match the issue movements.
    const reservedByPart = new Map();
    for (const task of tasks) {
      for (const requirement of task.parts) {
        const partId = idOf(requirement.partId);
        reservedByPart.set(partId, (reservedByPart.get(partId) ?? 0) + requirement.reservedQty);
        expect(requirement.reservedQty + requirement.issuedQty).toBeLessThanOrEqual(
          requirement.requiredQty,
        );
        expect(partById.has(partId)).toBe(true);

        const recordedIssues =
          issueQuantityByTaskPart.get(`${idOf(task._id)}:${partId}`) ?? 0;
        expect(recordedIssues).toBe(requirement.issuedQty);
      }
    }

    for (const part of parts) {
      expect(part.reservedQty).toBe(reservedByPart.get(idOf(part._id)) ?? 0);
    }

    expect(movements.some((movement) => movement.type === 'receipt')).toBe(true);
    expect(movements.some((movement) => movement.type === 'issue')).toBe(true);
    expect(movements.some((movement) => movement.type === 'reservation')).toBe(true);
    expect(movements.some((movement) => movement.type === 'release')).toBe(true);
    expect(dataTypesValid(movements)).toBe(true);
  });
});

function dataTypesValid(movements) {
  const valid = new Set(['receipt', 'issue', 'reservation', 'release', 'adjustment']);
  return movements.every((movement) => valid.has(movement.type));
}

describe('finance documents', () => {
  it('keeps invoice totals equal to itemized lines and payments within the total', async () => {
    const { invoices, payments } = await loadData();
    const paymentRowsByInvoice = new Map();
    for (const payment of payments) {
      const key = idOf(payment.invoiceId);
      if (!paymentRowsByInvoice.has(key)) {
        paymentRowsByInvoice.set(key, []);
      }
      paymentRowsByInvoice.get(key).push(payment);
    }

    const invoiceById = new Map(invoices.map((invoice) => [idOf(invoice._id), invoice]));

    for (const invoice of invoices) {
      expect(invoice.lines.length).toBeGreaterThan(0);
      let lineSum = 0;
      for (const line of invoice.lines) {
        expect(line.lineTotalMinor).toBe(Math.round(line.quantity * line.unitRateMinor));
        lineSum += line.lineTotalMinor;
        expect(['labor', 'parts', 'additional']).toContain(line.lineType);
      }
      expect(invoice.totalMinor).toBe(lineSum);
      expect(invoice.subtotalMinor).toBe(lineSum);
      expect(invoice.totalMinor).toBeGreaterThan(0);
      expect(['draft', 'issued']).toContain(invoice.status);

      const invoicePayments = paymentRowsByInvoice.get(idOf(invoice._id)) ?? [];
      const paid = invoicePayments.reduce(
        (sum, payment) => sum + payment.amountMinor,
        0,
      );
      expect(paid).toBeLessThanOrEqual(invoice.totalMinor);

      if (invoice.status === 'draft') {
        expect(invoice.issueDate).toBeNull();
        expect(invoicePayments).toHaveLength(0);
      } else {
        expect(invoice.issueDate).toBeTruthy();
        expect(invoice.issuedAt).toBeTruthy();
        expect(invoice.issuedBy).toBeTruthy();
        for (const payment of invoicePayments) {
          expect(payment.amountMinor).toBeGreaterThan(0);
          expect(payment.receivedAt).toBeTruthy();
        }
      }
    }

    for (const payment of payments) {
      const invoice = invoiceById.get(idOf(payment.invoiceId));
      expect(invoice).toBeTruthy();
      expect(invoice.status).toBe('issued');
    }

    const statusCounts = { draft: 0, unpaid: 0, partially_paid: 0, paid: 0, overdue: 0 };
    for (const invoice of invoices) {
      const paid = (paymentRowsByInvoice.get(idOf(invoice._id)) ?? []).reduce(
        (sum, payment) => sum + payment.amountMinor,
        0,
      );
      if (invoice.status === 'draft') {
        statusCounts.draft += 1;
      } else if (paid === invoice.totalMinor) {
        statusCounts.paid += 1;
      } else if (invoice.dueDate.getTime() < DEMO_REFERENCE_NOW.getTime()) {
        statusCounts.overdue += 1;
      } else if (paid > 0) {
        statusCounts.partially_paid += 1;
      } else {
        statusCounts.unpaid += 1;
      }
    }
    expect(statusCounts).toEqual({
      draft: 5,
      unpaid: 3,
      partially_paid: 3,
      paid: 5,
      overdue: 2,
    });
  });
});

describe('audit trail and counters', () => {
  it('records representative audit actions', async () => {
    const { auditLogs, schedules, invoices, payments, movements } = await loadData();
    const actions = new Set(auditLogs.map((entry) => entry.action));

    expect(actions.has('schedule.approve')).toBe(true);
    expect(actions.has('finance.invoice_issue')).toBe(true);
    expect(actions.has('finance.payment_record')).toBe(true);
    expect(actions.has('inventory.issue')).toBe(true);

    expect(
      auditLogs.filter((entry) => entry.action === 'schedule.approve'),
    ).toHaveLength(schedules.filter((schedule) => schedule.status === 'approved').length);
    expect(
      auditLogs.filter((entry) => entry.action === 'finance.invoice_issue'),
    ).toHaveLength(invoices.filter((invoice) => invoice.status === 'issued').length);
    expect(
      auditLogs.filter((entry) => entry.action === 'finance.payment_record'),
    ).toHaveLength(payments.length);
    expect(
      auditLogs.filter((entry) => entry.action === 'inventory.issue'),
    ).toHaveLength(movements.filter((movement) => movement.type === 'issue').length);

    for (const entry of auditLogs) {
      expect(entry.actorUserId).toBeTruthy();
      expect(entry.actorRole).toBeTruthy();
      expect(entry.entityType).toBeTruthy();
      expect(entry.entityId).toBeTruthy();
    }
  });

  it('sets counters so the next generated codes cannot collide', async () => {
    const { workOrders, tasks, invoices, counters } = await loadData();
    const counterByKey = new Map(counters.map((counter) => [counter.key, counter]));
    expect(counterByKey.size).toBe(counters.length);

    const highestWorkOrder = Math.max(
      ...workOrders.map((order) => Number(order.code.replace(/^WO-/, ''))),
    );
    const workOrderCounter = counterByKey.get('workOrder');
    expect(workOrderCounter.seq).toBe(highestWorkOrder);
    const nextWorkOrderCode = `WO-${String(workOrderCounter.seq + 1).padStart(4, '0')}`;
    expect(workOrders.some((order) => order.code === nextWorkOrderCode)).toBe(false);

    const highestInvoice = Math.max(
      ...invoices.map((invoice) => Number(invoice.invoiceNumber.replace(/^INV-/, ''))),
    );
    const invoiceCounter = counterByKey.get('invoice');
    expect(invoiceCounter.seq).toBe(highestInvoice);
    const nextInvoiceNumber = `INV-${String(invoiceCounter.seq + 1).padStart(4, '0')}`;
    expect(invoices.some((invoice) => invoice.invoiceNumber === nextInvoiceNumber)).toBe(
      false,
    );

    const tasksByWorkOrder = new Map();
    for (const task of tasks) {
      const key = idOf(task.workOrderId);
      if (!tasksByWorkOrder.has(key)) {
        tasksByWorkOrder.set(key, []);
      }
      tasksByWorkOrder.get(key).push(task);
    }

    for (const order of workOrders) {
      const orderTasks = tasksByWorkOrder.get(idOf(order._id)) ?? [];
      const highestTask = Math.max(
        ...orderTasks.map((task) => Number(task.code.replace(/^T-/, ''))),
      );
      const taskCounter = counterByKey.get(`task:${idOf(order._id)}`);
      expect(taskCounter).toBeTruthy();
      expect(taskCounter.seq).toBe(highestTask);
      const nextTaskCode = `T-${String(taskCounter.seq + 1).padStart(2, '0')}`;
      expect(orderTasks.some((task) => task.code === nextTaskCode)).toBe(false);
    }
  });
});

describe('determinism and idempotency', () => {
  it('produces identical documents on a second reset run and skips a non-reset run', async () => {
    const first = await loadData();
    const firstSnapshot = {
      users: normalizeDocuments(first.users),
      clients: normalizeDocuments(first.clients),
      aircraft: normalizeDocuments(first.aircraft),
      technicians: normalizeDocuments(first.technicians),
      bays: normalizeDocuments(first.bays),
      parts: normalizeDocuments(first.parts),
      workOrders: normalizeDocuments(first.workOrders),
      tasks: normalizeDocuments(first.tasks),
      schedules: normalizeDocuments(first.schedules),
      movements: normalizeDocuments(first.movements),
      invoices: normalizeDocuments(first.invoices),
      payments: normalizeDocuments(first.payments),
      counters: normalizeDocuments(first.counters),
      auditLogs: normalizeDocuments(first.auditLogs),
    };

    const second = await seedDemoData({ reset: true, allowAnyDatabase: true });
    expect(second.skipped).toBe(false);

    const reloaded = await loadData();
    const secondSnapshot = {
      users: normalizeDocuments(reloaded.users),
      clients: normalizeDocuments(reloaded.clients),
      aircraft: normalizeDocuments(reloaded.aircraft),
      technicians: normalizeDocuments(reloaded.technicians),
      bays: normalizeDocuments(reloaded.bays),
      parts: normalizeDocuments(reloaded.parts),
      workOrders: normalizeDocuments(reloaded.workOrders),
      tasks: normalizeDocuments(reloaded.tasks),
      schedules: normalizeDocuments(reloaded.schedules),
      movements: normalizeDocuments(reloaded.movements),
      invoices: normalizeDocuments(reloaded.invoices),
      payments: normalizeDocuments(reloaded.payments),
      counters: normalizeDocuments(reloaded.counters),
      auditLogs: normalizeDocuments(reloaded.auditLogs),
    };

    expect(secondSnapshot).toEqual(firstSnapshot);

    const skipped = await seedDemoData({ allowAnyDatabase: true });
    expect(skipped.skipped).toBe(true);
    expect(skipped.counts).toEqual(second.counts);
  });
});
