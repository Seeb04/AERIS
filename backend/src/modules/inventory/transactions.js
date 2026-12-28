import { AppError } from '../../shared/errors/app-error.js';
import { withTransaction } from '../../shared/db/transaction.js';
import { recordAudit } from '../administration/audit.js';
import { recordWorkOrderActivity } from '../maintenance/activity.js';
import { Task, WorkOrder } from '../maintenance/model.js';

import { InventoryMovement } from './movement-model.js';
import { Part } from './model.js';
import { resolveBillingPrice } from './pricing.js';

function requirementFor(task, partId) {
  return task.parts.find((item) => String(item.partId) === String(partId));
}

async function findActivePart(id, session) {
  const part = await Part.findById(id).session(session);
  if (!part) {
    throw new AppError('PART_NOT_FOUND', 'The requested part does not exist', 404);
  }
  if (part.isArchived) {
    throw new AppError('PART_ARCHIVED', 'This part is archived and cannot be moved', 400);
  }
  return part;
}

export async function receiveParts(partId, { quantity, note }, actor, request) {
  return withTransaction(async (session) => {
    const part = await findActivePart(partId, session);

    // Stock receipts use the part's catalog purchase price. The client never
    // supplies a price, so ordering the same part always uses its stored price.
    const unitCostMinor = part.purchaseCostMinor ?? 0;
    const totalCostMinor = Math.round(unitCostMinor * quantity);
    part.onHandQty += quantity;
    await part.save({ session });

    const [movement] = await InventoryMovement.create(
      [
        {
          type: 'receipt',
          partId: part.id,
          quantity,
          unitCostMinor,
          totalCostMinor,
          balanceAfter: part.onHandQty,
          reservedAfter: part.reservedQty,
          note: note ?? null,
          actorUserId: actor?.id ?? null,
        },
      ],
      { session },
    );

    await recordAudit({
      actor,
      action: 'inventory.receipt',
      entityType: 'part',
      entityId: part.id,
      metadata: { quantity, unitCostMinor, totalCostMinor, balanceAfter: part.onHandQty },
      request,
      session,
    });

    return { part, movement };
  });
}

export async function issueParts(input, actor, request, options = {}) {
  return withTransaction(async (session) => {
    const task = await Task.findOne({
      _id: input.taskId,
      workOrderId: input.workOrderId,
    }).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }

    if (['completed', 'cancelled'].includes(task.status)) {
      throw new AppError(
        'TASK_CLOSED',
        'Parts cannot be issued to a completed or cancelled task',
        409,
      );
    }
    const workOrder = await WorkOrder.findById(input.workOrderId).session(session);
    if (workOrder && ['completed', 'cancelled'].includes(workOrder.status)) {
      throw new AppError(
        'WORK_ORDER_CLOSED',
        'Parts cannot be issued to a completed or cancelled work order',
        409,
      );
    }

    const requirement = requirementFor(task, input.partId);
    if (!requirement) {
      throw new AppError(
        'TASK_PART_NOT_REQUIRED',
        'This part is not required by the selected task',
        400,
      );
    }
    const remaining = requirement.requiredQty - requirement.issuedQty;
    if (input.quantity > remaining) {
      throw new AppError(
        'OVER_ISSUE',
        `Only ${Math.max(remaining, 0)} unit(s) remain to issue for this task`,
        409,
      );
    }

    const part = await findActivePart(input.partId, session);
    if (part.onHandQty < input.quantity) {
      throw new AppError(
        'INSUFFICIENT_STOCK',
        `Only ${part.onHandQty} unit(s) are on hand`,
        409,
      );
    }

    const released = Math.min(
      input.quantity,
      requirement.reservedQty,
      part.reservedQty,
    );

    part.onHandQty -= input.quantity;
    part.reservedQty -= released;
    await part.save({ session });

    if (typeof options.afterStockUpdate === 'function') {
      await options.afterStockUpdate({ session, part });
    }

    requirement.issuedQty += input.quantity;
    requirement.reservedQty -= released;
    await task.save({ session });

    const unitCostMinor = part.purchaseCostMinor ?? 0;
    const unitPriceMinor = resolveBillingPrice(part);
    const totalCostMinor = Math.round(unitCostMinor * input.quantity);
    const totalPriceMinor = Math.round(unitPriceMinor * input.quantity);

    const [movement] = await InventoryMovement.create(
      [
        {
          type: 'issue',
          partId: part.id,
          quantity: input.quantity,
          workOrderId: input.workOrderId,
          taskId: input.taskId,
          unitCostMinor,
          totalCostMinor,
          unitPriceMinor,
          totalPriceMinor,
          balanceAfter: part.onHandQty,
          reservedAfter: part.reservedQty,
          note: input.note ?? null,
          actorUserId: actor?.id ?? null,
        },
      ],
      { session },
    );

    await recordAudit({
      actor,
      action: 'inventory.issue',
      entityType: 'part',
      entityId: part.id,
      metadata: {
        quantity: input.quantity,
        taskId: input.taskId,
        workOrderId: input.workOrderId,
        unitPriceMinor,
        totalPriceMinor,
        balanceAfter: part.onHandQty,
      },
      request,
      session,
    });

    await recordWorkOrderActivity({
      workOrderId: input.workOrderId,
      action: 'parts.issued',
      taskCode: task.code,
      metadata: {
        taskId: String(task._id),
        partId: String(part._id),
        sku: part.sku,
        quantity: input.quantity,
      },
      actor,
      request,
      session,
    });

    return { part, task, movement };
  });
}

export async function reserveWithinSession(input, session) {
  const { actor, request } = input;
    const task = await Task.findOne({
      _id: input.taskId,
      workOrderId: input.workOrderId,
    }).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }
    if (['completed', 'cancelled'].includes(task.status)) {
      throw new AppError(
        'TASK_CLOSED',
        'Parts cannot be reserved for a completed or cancelled task',
        409,
      );
    }

    const requirement = requirementFor(task, input.partId);
    if (!requirement) {
      throw new AppError(
        'TASK_PART_NOT_REQUIRED',
        'This part is not required by the selected task',
        400,
      );
    }

    const remaining =
      requirement.requiredQty - requirement.reservedQty - requirement.issuedQty;
    if (input.quantity > remaining) {
      throw new AppError(
        'RESERVATION_EXCEEDS_REQUIREMENT',
        `Only ${Math.max(remaining, 0)} unit(s) still need reservation`,
        400,
      );
    }

    const part = await findActivePart(input.partId, session);
    const available = part.onHandQty - part.reservedQty;
    if (input.quantity > available) {
      throw new AppError(
        'INSUFFICIENT_AVAILABLE',
        `Only ${Math.max(available, 0)} unit(s) are available to reserve`,
        409,
      );
    }

    part.reservedQty += input.quantity;
    await part.save({ session });

    requirement.reservedQty += input.quantity;
    await task.save({ session });

    const [movement] = await InventoryMovement.create(
      [
        {
          type: 'reservation',
          partId: part.id,
          quantity: input.quantity,
          workOrderId: input.workOrderId,
          taskId: input.taskId,
          balanceAfter: part.onHandQty,
          reservedAfter: part.reservedQty,
          note: input.note ?? null,
          actorUserId: actor?.id ?? null,
        },
      ],
      { session },
    );

    await recordAudit({
      actor,
      action: 'inventory.reservation',
      entityType: 'part',
      entityId: part.id,
      metadata: {
        quantity: input.quantity,
        taskId: input.taskId,
        workOrderId: input.workOrderId,
      },
      request,
      session,
    });

    return { part, task, movement };
}

export async function reserveParts(input, actor, request) {
  return withTransaction((session) =>
    reserveWithinSession({ ...input, actor, request }, session),
  );
}

export async function releaseWithinSession(input, session) {
  const { actor, request } = input;
    const task = await Task.findOne({
      _id: input.taskId,
      workOrderId: input.workOrderId,
    }).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }

    const requirement = requirementFor(task, input.partId);
    if (!requirement || requirement.reservedQty <= 0) {
      throw new AppError('NO_RESERVATION', 'This task has no reservation for that part', 400);
    }

    const quantity = input.quantity ?? requirement.reservedQty;
    if (quantity > requirement.reservedQty) {
      throw new AppError(
        'RELEASE_EXCEEDS_RESERVATION',
        `Only ${requirement.reservedQty} unit(s) are reserved for this task`,
        400,
      );
    }

    const part = await findActivePart(input.partId, session);

    part.reservedQty = Math.max(0, part.reservedQty - quantity);
    await part.save({ session });

    requirement.reservedQty -= quantity;
    await task.save({ session });

    const [movement] = await InventoryMovement.create(
      [
        {
          type: 'release',
          partId: part.id,
          quantity,
          workOrderId: input.workOrderId,
          taskId: input.taskId,
          balanceAfter: part.onHandQty,
          reservedAfter: part.reservedQty,
          note: input.note ?? null,
          actorUserId: actor?.id ?? null,
        },
      ],
      { session },
    );

    await recordAudit({
      actor,
      action: 'inventory.release',
      entityType: 'part',
      entityId: part.id,
      metadata: { quantity, taskId: input.taskId, workOrderId: input.workOrderId },
      request,
      session,
    });

    return { part, task, movement };
}

export async function releaseReservation(input, actor, request) {
  return withTransaction((session) =>
    releaseWithinSession({ ...input, actor, request }, session),
  );
}

export async function listDemand() {
  const tasks = await Task.find({
    'parts.0': { $exists: true },
    status: { $in: ['pending', 'scheduled', 'in_progress'] },
  })
    .populate('workOrderId', 'code title status')
    .populate(
      'parts.partId',
      'sku name unit onHandQty reservedQty reorderThreshold purchaseCostMinor defaultBillingPriceMinor',
    )
    .lean();

  const rows = [];
  for (const task of tasks) {
    if (!['open', 'scheduled', 'in_progress'].includes(task.workOrderId?.status)) {
      continue;
    }
    for (const requirement of task.parts) {
      const part = requirement.partId;
      const unresolved = Math.max(
        0,
        requirement.requiredQty - requirement.reservedQty - requirement.issuedQty,
      );
      const available = part ? Math.max(0, part.onHandQty - part.reservedQty) : 0;
      rows.push({
        workOrderId: task.workOrderId?._id ?? null,
        workOrderCode: task.workOrderId?.code ?? null,
        workOrderStatus: task.workOrderId?.status ?? null,
        taskId: task._id,
        taskCode: task.code,
        taskStatus: task.status,
        taskTitle: task.title,
        partId: part?._id ?? null,
        sku: part?.sku ?? null,
        partName: part?.name ?? null,
        requiredQty: requirement.requiredQty,
        reservedQty: requirement.reservedQty,
        issuedQty: requirement.issuedQty,
        unresolvedQty: unresolved,
        availableQty: available,
        onHandQty: part?.onHandQty ?? 0,
        purchaseCostMinor: part?.purchaseCostMinor ?? 0,
        billingPriceMinor: resolveBillingPrice(part),
        shortage: unresolved > available,
      });
    }
  }
  return rows;
}

export async function listMovements({ partId, taskId, type, limit = 100 } = {}) {
  const filter = {};
  if (partId) {
    filter.partId = partId;
  }
  if (taskId) {
    filter.taskId = taskId;
  }
  if (type) {
    filter.type = type;
  }
  return InventoryMovement.find(filter)
    .populate('partId', 'sku name')
    .populate('workOrderId', 'code')
    .populate('taskId', 'code')
    .sort({ createdAt: -1 })
    .limit(Math.min(limit, 200));
}
