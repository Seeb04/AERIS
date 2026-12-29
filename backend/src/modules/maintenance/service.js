import { withTransaction } from '../../shared/db/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { DEFAULT_WORKING_HOURS, windowFitsWorkingHours } from '../../shared/time/availability.js';
import { escapeRegex } from '../../shared/utils/regex.js';
import { Aircraft, Client } from '../clients-aircraft/model.js';
import { releaseWithinSession } from '../inventory/transactions.js';
import { Part } from '../inventory/model.js';
import { evaluateTaskAvailability, withPartStock } from '../scheduling/feasibility.js';
import { loadLiveAssignments } from '../scheduling/live.js';
import { Schedule } from '../scheduling/model.js';
import { releaseTaskClaims } from '../scheduling/service.js';
import { loadAvailabilityContext } from '../resources/service.js';
import { Resource } from '../resources/model.js';

import { notifyBookingChange } from '../notifications/service.js';

import { recordWorkOrderActivity } from './activity.js';
import { syncWorkOrderStatus } from './lifecycle.js';
import {
  TASK_TRANSITIONS,
  WORK_ORDER_TRANSITIONS,
  Task,
  WorkOrder,
  nextSequence,
} from './model.js';

function pad(value, width) {
  return String(value).padStart(width, '0');
}

const BOOKING_LOCKED_FIELDS = [
  'durationMinutes',
  'windowStart',
  'windowEnd',
  'bayRequired',
  'qualificationRequirements',
  'parts',
];

function sameDate(left, right) {
  const a = left ? new Date(left).getTime() : null;
  const b = right ? new Date(right).getTime() : null;
  return a === b;
}

function sameParts(left = [], right = []) {
  const normalize = (list) =>
    list
      .map(
        (item) =>
          `${String(item.partId?._id ?? item.partId).toLowerCase()}:${item.requiredQty}`,
      )
      .sort()
      .join('|');
  return normalize(left) === normalize(right);
}

function sameQualifications(left = [], right = []) {
  const normalize = (list) =>
    list
      .map((item) => `${item.qualification}:${item.count}`)
      .sort()
      .join('|');
  return normalize(left) === normalize(right);
}

function lockedFieldChanges(task, input) {
  const changed = [];
  if (input.durationMinutes !== undefined && input.durationMinutes !== task.durationMinutes) {
    changed.push('durationMinutes');
  }
  if ('windowStart' in input && !sameDate(input.windowStart, task.windowStart)) {
    changed.push('windowStart');
  }
  if ('windowEnd' in input && !sameDate(input.windowEnd, task.windowEnd)) {
    changed.push('windowEnd');
  }
  if (input.bayRequired !== undefined && Boolean(input.bayRequired) !== Boolean(task.bayRequired)) {
    changed.push('bayRequired');
  }
  if (
    input.qualificationRequirements !== undefined &&
    !sameQualifications(input.qualificationRequirements, task.qualificationRequirements)
  ) {
    changed.push('qualificationRequirements');
  }
  if (input.parts !== undefined && !sameParts(input.parts, task.parts)) {
    changed.push('parts');
  }
  return changed.filter((field) => BOOKING_LOCKED_FIELDS.includes(field));
}

async function hasLiveBooking(taskId, session = null) {
  const live = await loadLiveAssignments(session ? { session } : {});
  return live.some((assignment) => assignment.taskId === String(taskId));
}

function assertWindowLongEnough(windowStart, windowEnd, durationMinutes) {
  if (windowStart && windowEnd && new Date(windowEnd) - new Date(windowStart) < durationMinutes * 60000) {
    throw new AppError(
      'INVALID_WINDOW',
      `The requested window must be at least ${durationMinutes} minutes long`,
      400,
    );
  }
}

async function loadWorkingHours(session = null) {
  const query = Resource.find({ isActive: true }).select('type workingHours');
  if (session) {
    query.session(session);
  }
  const resources = await query;
  const collect = (type) => {
    const matching = resources.filter((resource) => resource.type === type);
    return matching.flatMap((resource) =>
      resource.workingHours?.length ? resource.workingHours : DEFAULT_WORKING_HOURS,
    );
  };
  return { technicians: collect('technician'), bays: collect('bay') };
}

function assertRequestedWindowWorkingHours(start, end, workingHours) {
  if (!start || !end || !workingHours.technicians.length) {
    return;
  }
  if (!windowFitsWorkingHours(start, end, 1, workingHours.technicians)) {
    throw new AppError('INVALID_WINDOW', 'The requested window must fit within working hours', 400);
  }
}

function assertTaskWindowWorkingHours(start, end, durationMinutes, bayRequired, workingHours) {
  if (!start || !end) {
    return;
  }
  if (
    workingHours.technicians.length &&
    !windowFitsWorkingHours(start, end, durationMinutes, workingHours.technicians)
  ) {
    throw new AppError('INVALID_WINDOW', 'The task window must fit within working hours', 400);
  }
  if (
    bayRequired &&
    workingHours.bays.length &&
    !windowFitsWorkingHours(start, end, durationMinutes, workingHours.bays)
  ) {
    throw new AppError(
      'INVALID_WINDOW',
      'The task window must fit within working hours for a maintenance bay',
      400,
    );
  }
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

async function assertPartsExist(parts = [], session = null) {
  const ids = [...new Set(parts.map((part) => String(part.partId)))];
  if (ids.length === 0) {
    return;
  }
  const query = Part.find({ _id: { $in: ids } }).select('_id');
  if (session) {
    query.session(session);
  }
  const found = await query;
  if (found.length !== ids.length) {
    throw new AppError('INVALID_REFERENCE', 'A referenced part does not exist', 400);
  }
}

export async function settleTaskBookings(task, { cancelled, actor, request }, session) {
  const schedules = await Schedule.find({
    status: 'approved',
    'assignments.taskId': task._id,
  }).session(session);

  for (const schedule of schedules) {
    let touched = false;
    for (const assignment of schedule.assignments) {
      if (cancelled && String(assignment.taskId) === String(task._id)) {
        assignment.status = 'superseded';
        touched = true;
      }
    }
    if (touched) {
      schedule.version += 1;
      if (!schedule.assignments.some((assignment) => assignment.status === 'approved')) {
        schedule.status = 'superseded';
      }
      await schedule.save({ session });
    }
  }

  if (cancelled) {
    await releaseTaskClaims([task._id], session);
  }

  const released = [];
  for (const requirement of task.parts ?? []) {
    if (requirement.reservedQty > 0) {
      const quantity = requirement.reservedQty;
      const outcome = await releaseWithinSession(
        {
          taskId: task._id,
          workOrderId: task.workOrderId,
          partId: requirement.partId,
          quantity,
          actor,
          request,
        },
        session,
      );
      released.push({
        partId: String(requirement.partId),
        sku: outcome.part?.sku ?? null,
        quantity,
      });
    }
  }
  return { released };
}

export async function createWorkOrder(input, actor, request) {
  const aircraft = await Aircraft.findById(input.aircraftId);
  if (!aircraft) {
    throw new AppError('INVALID_REFERENCE', 'The referenced aircraft does not exist', 400);
  }
  const client = await Client.findById(input.clientId);
  if (!client) {
    throw new AppError('INVALID_REFERENCE', 'The referenced client does not exist', 400);
  }
  if (String(aircraft.clientId) !== String(client.id)) {
    throw new AppError(
      'CLIENT_AIRCRAFT_MISMATCH',
      'The aircraft does not belong to the selected client',
      400,
    );
  }

  if (aircraft.isArchived || client.isArchived) {
    throw new AppError(
      'INVALID_REFERENCE',
      'The referenced client or aircraft is archived',
      400,
    );
  }

  const { tasks = [], ...orderInput } = input;
  const workingHours = await loadWorkingHours();
  assertRequestedWindowWorkingHours(
    orderInput.requestedStart,
    orderInput.requestedEnd,
    workingHours,
  );
  const resolvedTasks = tasks.map((taskInput) => {
    if (
      taskInput.windowStart ||
      taskInput.windowEnd ||
      !orderInput.requestedStart ||
      !orderInput.requestedEnd
    ) {
      return taskInput;
    }
    return {
      ...taskInput,
      windowStart: orderInput.requestedStart,
      windowEnd: orderInput.requestedEnd,
    };
  });
  for (const taskInput of resolvedTasks) {
    await assertPartsExist(taskInput.parts);
    assertWindowLongEnough(taskInput.windowStart, taskInput.windowEnd, taskInput.durationMinutes);
    assertTaskWindowWorkingHours(
      taskInput.windowStart,
      taskInput.windowEnd,
      taskInput.durationMinutes,
      taskInput.bayRequired,
      workingHours,
    );
  }

  const workOrderId = await withTransaction(async (session) => {
    const sequence = await nextSequence('workOrder', session);
    const [workOrder] = await WorkOrder.create(
      [
        {
          ...orderInput,
          code: `WO-${pad(sequence, 4)}`,
          status: 'draft',
        },
      ],
      { session },
    );
    for (const taskInput of resolvedTasks) {
      const taskSequence = await nextSequence(`task:${workOrder._id}`, session);
      const [createdTask] = await Task.create(
        [
          {
            ...taskInput,
            workOrderId: workOrder._id,
            code: `T-${pad(taskSequence, 2)}`,
            status: 'pending',
          },
        ],
        { session },
      );
      await recordWorkOrderActivity({
        workOrderId: workOrder._id,
        action: 'task.created',
        taskCode: createdTask.code,
        metadata: {
          taskId: String(createdTask._id),
          code: createdTask.code,
          title: createdTask.title,
          durationMinutes: createdTask.durationMinutes,
        },
        actor,
        request,
        session,
      });
    }
    await recordWorkOrderActivity({
      workOrderId: workOrder._id,
      action: 'work_order.created',
      metadata: { code: workOrder.code, title: workOrder.title, taskCount: tasks.length },
      actor,
      request,
      session,
    });
    return workOrder._id;
  });
  return getWorkOrder(workOrderId);
}

function workOrdersFilter({ search, status, aircraftId, clientId } = {}) {
  const filter = {};
  if (status) {
    filter.status = status;
  }
  if (aircraftId) {
    filter.aircraftId = aircraftId;
  }
  if (clientId) {
    filter.clientId = clientId;
  }
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ code: pattern }, { title: pattern }, { description: pattern }];
  }
  return filter;
}

export async function countWorkOrders(query = {}) {
  return WorkOrder.countDocuments(workOrdersFilter(query));
}

export async function listWorkOrders({ limit = 200, offset = 0, ...query } = {}) {
  const filter = workOrdersFilter(query);

  const orders = await WorkOrder.find(filter)
    .populate('clientId', 'displayName type')
    .populate('aircraftId', 'registration model manufacturer')
    .sort({ createdAt: -1 })
    .skip(offset)
    .limit(limit);

  const counts = await Task.aggregate([
    { $match: { workOrderId: { $in: orders.map((order) => order._id) } } },
    {
      $group: {
        _id: '$workOrderId',
        taskCount: { $sum: 1 },
        completedTaskCount: {
          $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
        },
        pendingTaskCount: {
          $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] },
        },
        cancelledTaskCount: {
          $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] },
        },
      },
    },
  ]);
  const byId = new Map(counts.map((entry) => [String(entry._id), entry]));

  const live = await loadLiveAssignments();
  const liveTasks = live.length
    ? await Task.find({
        _id: { $in: live.map((assignment) => assignment.taskId) },
        workOrderId: { $in: orders.map((order) => order._id) },
      }).select('workOrderId')
    : [];
  const bookedByOrder = new Map();
  for (const task of liveTasks) {
    const key = String(task.workOrderId);
    bookedByOrder.set(key, (bookedByOrder.get(key) ?? 0) + 1);
  }

  return orders.map((order) => {
    const count = byId.get(String(order._id));
    return {
      ...order.toJSON(),
      taskCount: count?.taskCount ?? 0,
      completedTaskCount: count?.completedTaskCount ?? 0,
      pendingTaskCount: count?.pendingTaskCount ?? 0,
      cancelledTaskCount: count?.cancelledTaskCount ?? 0,
      bookedTaskCount: bookedByOrder.get(String(order._id)) ?? 0,
    };
  });
}

export async function getWorkOrder(id, { includeClientEmail = true } = {}) {
  const workOrder = await WorkOrder.findById(id)
    .populate('clientId', includeClientEmail ? 'displayName type email' : 'displayName type')
    .populate('aircraftId', 'registration manufacturer model');
  if (!workOrder) {
    throw new AppError('WORK_ORDER_NOT_FOUND', 'The requested work order does not exist', 404);
  }
  return workOrder;
}

export async function updateWorkOrder(id, input) {
  const workOrder = await getWorkOrder(id);
  if (['completed', 'cancelled'].includes(workOrder.status)) {
    throw new AppError(
      'WORK_ORDER_CLOSED',
      'A completed or cancelled work order cannot be edited',
      400,
    );
  }
  const nextStart = 'requestedStart' in input ? input.requestedStart : workOrder.requestedStart;
  const nextEnd = 'requestedEnd' in input ? input.requestedEnd : workOrder.requestedEnd;
  const windowChanged =
    'requestedStart' in input || 'requestedEnd' in input
      ? !sameDate(nextStart, workOrder.requestedStart) ||
        !sameDate(nextEnd, workOrder.requestedEnd)
      : false;
  if (windowChanged && nextStart && nextEnd) {
    const workingHours = await loadWorkingHours();
    assertRequestedWindowWorkingHours(nextStart, nextEnd, workingHours);
  }
  Object.assign(workOrder, input);
  await workOrder.save();
  return getWorkOrder(id);
}

export async function transitionWorkOrder(id, status, actor, request) {
  await withTransaction(async (session) => {
    const workOrder = await WorkOrder.findById(id).session(session);
    if (!workOrder) {
      throw new AppError('WORK_ORDER_NOT_FOUND', 'The requested work order does not exist', 404);
    }
    const allowed = WORK_ORDER_TRANSITIONS[workOrder.status] ?? [];
    if (!allowed.includes(status)) {
      throw new AppError(
        'INVALID_TRANSITION',
        `A work order cannot move from ${workOrder.status} to ${status}`,
        400,
      );
    }

    if (status === 'completed') {
      const openTasks = await Task.countDocuments({
        workOrderId: workOrder.id,
        status: { $nin: ['completed', 'cancelled'] },
      }).session(session);
      if (openTasks > 0) {
        throw new AppError(
          'WORK_ORDER_TASKS_OPEN',
          'Every task must be completed or cancelled before the work order is completed',
          400,
        );
      }
      workOrder.completedAt = new Date();
    }
    if (status === 'cancelled') {
      const tasks = await Task.find({
        workOrderId: workOrder._id,
        status: { $nin: ['completed', 'cancelled'] },
      }).session(session);
      const live = await loadLiveAssignments({ session });
      for (const task of tasks) {
        const bookings = live.filter((item) => item.taskId === String(task._id));
        for (const booking of bookings) {
          await notifyBookingChange({
            technicianIds: booking.technicianIds,
            kind: 'work_order_cancelled',
            taskId: task._id,
            taskCode: task.code,
            taskTitle: task.title,
            workOrderId: workOrder._id,
            workOrderCode: workOrder.code,
            startAt: booking.startAt,
            endAt: booking.endAt,
            session,
          });
        }
        const settled = await settleTaskBookings(
          task,
          { cancelled: true, actor, request },
          session,
        );
        task.status = 'cancelled';
        await task.save({ session });
        await recordWorkOrderActivity({
          workOrderId: workOrder._id,
          action: 'task.cancelled',
          taskCode: task.code,
          metadata: { taskId: String(task._id), code: task.code },
          actor,
          request,
          session,
        });
        if (settled.released?.length) {
          await recordWorkOrderActivity({
            workOrderId: workOrder._id,
            action: 'parts.released',
            taskCode: task.code,
            metadata: { taskId: String(task._id), released: settled.released },
            actor,
            request,
            session,
          });
        }
      }
      workOrder.cancelledAt = new Date();
    }

    workOrder.status = status;
    await workOrder.save({ session });
    const actionByStatus = {
      open: 'work_order.opened',
      completed: 'work_order.completed',
      cancelled: 'work_order.cancelled',
    };
    await recordWorkOrderActivity({
      workOrderId: workOrder._id,
      action: actionByStatus[status] ?? `work_order.${status}`,
      metadata: { code: workOrder.code },
      actor,
      request,
      session,
    });
  });
  return getWorkOrder(id);
}

export async function listTasks(workOrderId, assignedTechId = null) {
  const exists = await WorkOrder.exists({ _id: workOrderId });
  if (!exists) {
    throw new AppError('WORK_ORDER_NOT_FOUND', 'The requested work order does not exist', 404);
  }
  const filter = { workOrderId };
  if (assignedTechId !== null) {
    if (!assignedTechId) {
      return [];
    }
    const live = await loadLiveAssignments();
    filter._id = {
      $in: live
        .filter((assignment) => assignment.technicianIds.includes(String(assignedTechId)))
        .map((assignment) => assignment.taskId),
    };
  }
  return Task.find(filter)
    .populate('prerequisites', 'code title status')
    .populate('parts.partId', 'sku name unit purchaseCostMinor defaultBillingPriceMinor')
    .sort({ code: 1 });
}

export async function createTask(workOrderId, input, actor, request) {
  const taskId = await withTransaction(async (session) => {
    const workOrder = await WorkOrder.findById(workOrderId).session(session);
    if (!workOrder) {
      throw new AppError('WORK_ORDER_NOT_FOUND', 'The requested work order does not exist', 404);
    }
    if (['completed', 'cancelled'].includes(workOrder.status)) {
      throw new AppError(
        'WORK_ORDER_CLOSED',
        'A completed or cancelled work order cannot accept new tasks',
        400,
      );
    }
    await assertPartsExist(input.parts, session);
    const taskInput =
      !input.windowStart &&
      !input.windowEnd &&
      workOrder.requestedStart &&
      workOrder.requestedEnd
        ? {
            ...input,
            windowStart: workOrder.requestedStart,
            windowEnd: workOrder.requestedEnd,
          }
        : input;
    assertWindowLongEnough(taskInput.windowStart, taskInput.windowEnd, taskInput.durationMinutes);
    const workingHours = await loadWorkingHours(session);
    assertTaskWindowWorkingHours(
      taskInput.windowStart,
      taskInput.windowEnd,
      taskInput.durationMinutes,
      taskInput.bayRequired,
      workingHours,
    );

    const sequence = await nextSequence(`task:${workOrderId}`, session);
    const [task] = await Task.create(
      [
        {
          ...taskInput,
          workOrderId,
          code: `T-${pad(sequence, 2)}`,
          status: 'pending',
        },
      ],
      { session },
    );
    await syncWorkOrderStatus(workOrderId, session);
    await recordWorkOrderActivity({
      workOrderId,
      action: 'task.created',
      taskCode: task.code,
      metadata: {
        taskId: String(task._id),
        code: task.code,
        title: task.title,
        durationMinutes: task.durationMinutes,
      },
      actor,
      request,
      session,
    });
    return task.id;
  });
  return getTask(taskId);
}

export async function getTask(id) {
  const task = await Task.findById(id)
    .populate('workOrderId', 'code title status clientId aircraftId')
    .populate('prerequisites', 'code title status')
    .populate('parts.partId', 'sku name unit purchaseCostMinor defaultBillingPriceMinor');
  if (!task) {
    throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
  }
  return task;
}

export async function updateTask(id, input, actor, request) {
  await withTransaction(async (session) => {
    const task = await Task.findById(id).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }
    if (['completed', 'cancelled'].includes(task.status)) {
      throw new AppError('TASK_CLOSED', 'A completed or cancelled task cannot be edited', 400);
    }
    if (await hasLiveBooking(task.id, session)) {
      const changes = lockedFieldChanges(task, input);
      if (changes.length > 0) {
        throw new AppError(
          'TASK_BOOKED',
          'Cancel or reschedule the booking before changing timing, requirements or parts',
          409,
          changes,
        );
      }
    }
    const partsInUse = (task.parts ?? []).some(
      (item) => item.reservedQty > 0 || item.issuedQty > 0,
    );
    const partsChanged = input.parts !== undefined && !sameParts(input.parts, task.parts);
    if (partsChanged && partsInUse) {
      throw new AppError(
        'TASK_PARTS_IN_USE',
        'Parts already reserved or issued cannot be edited; release them first',
        409,
      );
    }
    await assertPartsExist(input.parts, session);
    const nextDuration = input.durationMinutes ?? task.durationMinutes;
    const nextWindowStart = 'windowStart' in input ? input.windowStart : task.windowStart;
    const nextWindowEnd = 'windowEnd' in input ? input.windowEnd : task.windowEnd;
    const nextBayRequired =
      input.bayRequired !== undefined ? Boolean(input.bayRequired) : Boolean(task.bayRequired);
    assertWindowLongEnough(nextWindowStart, nextWindowEnd, nextDuration);
    const timingChanged =
      nextDuration !== task.durationMinutes ||
      !sameDate(nextWindowStart, task.windowStart) ||
      !sameDate(nextWindowEnd, task.windowEnd) ||
      nextBayRequired !== Boolean(task.bayRequired);
    if (timingChanged) {
      const workingHours = await loadWorkingHours(session);
      assertTaskWindowWorkingHours(
        nextWindowStart,
        nextWindowEnd,
        nextDuration,
        nextBayRequired,
        workingHours,
      );
    }
    // Unchanged parts stay as stored so reserved and issued quantities are not reset.
    const updates = { ...input };
    if (input.parts !== undefined && !partsChanged) {
      delete updates.parts;
    }
    Object.assign(task, updates);
    await task.save({ session });
    await syncWorkOrderStatus(task.workOrderId, session);
    await recordWorkOrderActivity({
      workOrderId: task.workOrderId,
      action: 'task.updated',
      taskCode: task.code,
      metadata: { taskId: String(task._id), code: task.code, fields: Object.keys(updates) },
      actor,
      request,
      session,
    });
  });
  return getTask(id);
}

export async function updateTaskProgress(id, progressPercent, actor, request) {
  await withTransaction(async (session) => {
    const task = await Task.findById(id).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }
    if (task.status !== 'in_progress') {
      throw new AppError(
        'TASK_NOT_IN_PROGRESS',
        'Progress can only be updated while the task is in progress',
        409,
      );
    }
    task.progressPercent = progressPercent;
    await task.save({ session });
    await recordWorkOrderActivity({
      workOrderId: task.workOrderId,
      action: 'task.progress_updated',
      taskCode: task.code,
      metadata: { taskId: String(task._id), code: task.code, progressPercent },
      actor,
      request,
      session,
    });
  });
  return getTask(id);
}

export async function transitionTask(id, status, progressPercent, actor, request) {
  await withTransaction(async (session) => {
    const task = await Task.findById(id).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }
    const allowed = TASK_TRANSITIONS[task.status] ?? [];
    if (!allowed.includes(status)) {
      throw new AppError(
        'INVALID_TRANSITION',
        `A task cannot move from ${task.status} to ${status}`,
        400,
      );
    }

    const live = await loadLiveAssignments({ session });
    const taskBookings = live.filter((item) => item.taskId === String(task._id));

    if (status === 'in_progress') {
      const booking = taskBookings[0];
      if (!booking) {
        throw new AppError(
          'TASK_NOT_SCHEDULED',
          'This task needs an approved booking before work can start',
          409,
        );
      }
      if (booking.endAt.getTime() < Date.now()) {
        throw new AppError(
          'BOOKING_EXPIRED',
          'The booked slot for this task has already ended; reschedule it before starting',
          409,
        );
      }
    }

    let settled = { released: [] };
    if (status === 'completed' || status === 'cancelled') {
      if (status === 'cancelled' && taskBookings.length) {
        const workOrder = await WorkOrder.findById(task.workOrderId)
          .select('code')
          .session(session);
        for (const booking of taskBookings) {
          await notifyBookingChange({
            technicianIds: booking.technicianIds,
            kind: 'removed',
            taskId: task._id,
            taskCode: task.code,
            taskTitle: task.title,
            workOrderId: task.workOrderId,
            workOrderCode: workOrder?.code ?? null,
            startAt: booking.startAt,
            endAt: booking.endAt,
            session,
          });
        }
      }
      settled = await settleTaskBookings(
        task,
        { cancelled: status === 'cancelled', actor, request },
        session,
      );
    }

    if (['in_progress', 'completed'].includes(status) && task.prerequisites?.length) {
      const openPrerequisites = await Task.countDocuments({
        _id: { $in: task.prerequisites },
        status: { $nin: ['completed', 'cancelled'] },
      }).session(session);
      if (openPrerequisites > 0) {
        throw new AppError(
          'PREREQUISITE_OPEN',
          'Finish the prerequisite tasks before starting or completing this one',
          409,
        );
      }
    }

    if (status === 'in_progress') {
      task.startedAt = task.startedAt ?? new Date();
      task.progressPercent = Math.min(Math.max(task.progressPercent, progressPercent ?? 1, 1), 99);
    } else if (status === 'completed') {
      task.completedAt = new Date();
      task.progressPercent = 100;
    }

    task.status = status;
    await task.save({ session });
    await syncWorkOrderStatus(task.workOrderId, session);

    const actionByStatus = {
      in_progress: 'task.started',
      completed: 'task.completed',
      cancelled: 'task.cancelled',
    };
    if (actionByStatus[status]) {
      await recordWorkOrderActivity({
        workOrderId: task.workOrderId,
        action: actionByStatus[status],
        taskCode: task.code,
        metadata: { taskId: String(task._id), code: task.code },
        actor,
        request,
        session,
      });
    }
    if (settled.released?.length) {
      await recordWorkOrderActivity({
        workOrderId: task.workOrderId,
        action: 'parts.released',
        taskCode: task.code,
        metadata: { taskId: String(task._id), released: settled.released },
        actor,
        request,
        session,
      });
    }
  });
  return getTask(id);
}

export async function setPrerequisites(id, prerequisiteIds, actor, request) {
  await withTransaction(async (session) => {
    const task = await Task.findById(id).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }
    if (['completed', 'cancelled'].includes(task.status)) {
      throw new AppError('TASK_CLOSED', 'A completed or cancelled task cannot be edited', 400);
    }

    const unique = [...new Set(prerequisiteIds.map(String))];
    if (unique.includes(String(task.id))) {
      throw new AppError('PREREQUISITE_SELF', 'A task cannot depend on itself', 400);
    }

    const workOrderTasks = await Task.find({ workOrderId: task.workOrderId })
      .select('_id prerequisites')
      .session(session);
    const known = new Map(
      workOrderTasks.map((item) => [
        String(item._id),
        item.prerequisites.map((prerequisite) => String(prerequisite)),
      ]),
    );

    for (const prerequisite of unique) {
      if (!known.has(prerequisite)) {
        throw new AppError(
          'INVALID_PREREQUISITE',
          'A prerequisite must be a task in the same work order',
          400,
        );
      }
    }

    known.set(String(task.id), unique);
    if (hasCycle(known)) {
      throw new AppError(
        'PREREQUISITE_CYCLE',
        'These prerequisites create a dependency cycle',
        400,
      );
    }

    if (await hasLiveBooking(task.id, session)) {
      const existing = new Set((task.prerequisites ?? []).map((item) => String(item._id ?? item)));
      const added = unique.filter((prerequisite) => !existing.has(prerequisite));
      if (added.length) {
        const addedTasks = await Task.find({ _id: { $in: added } })
          .select('_id status')
          .session(session);
        const notCompleted =
          addedTasks.length !== added.length ||
          addedTasks.some((prerequisite) => prerequisite.status !== 'completed');
        if (notCompleted) {
          throw new AppError(
            'TASK_BOOKED',
            'Reschedule the booking before adding prerequisites to this task',
            409,
          );
        }
      }
    }

    task.prerequisites = unique;
    await task.save({ session });
    await syncWorkOrderStatus(task.workOrderId, session);
    await recordWorkOrderActivity({
      workOrderId: task.workOrderId,
      action: 'task.prerequisites_updated',
      taskCode: task.code,
      metadata: { taskId: String(task._id), code: task.code, prerequisites: unique },
      actor,
      request,
      session,
    });
  });
  return getTask(id);
}

export async function listAllTasks({ status, limit } = {}) {
  const filter = {};
  if (status) {
    filter.status = Array.isArray(status) ? { $in: status } : status;
  }
  const query = Task.find(filter)
    .populate('workOrderId', 'code title status')
    .populate('parts.partId', 'sku name')
    .sort({ workOrderId: 1, code: 1 });
  if (limit) {
    query.limit(limit);
  }
  return query;
}

export async function listMyTasks(user) {
  if (!user?.technicianId) {
    return [];
  }
  const live = await loadLiveAssignments();
  const assignments = new Map();
  for (const assignment of live) {
    if (assignment.technicianIds.includes(String(user.technicianId))) {
      assignments.set(assignment.taskId, {
        startAt: assignment.startAt,
        endAt: assignment.endAt,
      });
    }
  }
  if (assignments.size === 0) {
    return [];
  }
  const tasks = await Task.find({ _id: { $in: [...assignments.keys()] } })
    .populate('workOrderId', 'code title status')
    .populate('parts.partId', 'sku name');
  return tasks.map((task) => ({
    ...task.toJSON(),
    assignment: assignments.get(String(task._id)) ?? null,
  }));
}

export async function isTaskAssignedToTechnician(taskId, user) {
  if (!user?.technicianId) {
    return false;
  }
  const live = await loadLiveAssignments();
  return live.some(
    (assignment) =>
      assignment.taskId === String(taskId) &&
      assignment.technicianIds.includes(String(user.technicianId)),
  );
}

function activeTasks(tasks) {
  return tasks.filter((task) => !['completed', 'cancelled'].includes(task.status));
}

function evaluateWorkOrderTasks(workOrder, tasks, context, now) {
  const results = activeTasks(tasks).map((task) => {
    const candidate =
      !task.windowStart &&
      !task.windowEnd &&
      workOrder.requestedStart &&
      workOrder.requestedEnd
        ? {
            ...task.toObject(),
            windowStart: workOrder.requestedStart,
            windowEnd: workOrder.requestedEnd,
          }
        : task;
    const availability = evaluateTaskAvailability(candidate, context, now);
    return {
      taskId: task.id,
      status: availability.status,
      reasons: availability.reasons,
      window: availability.window,
      suggestedStartAt: availability.suggestedStartAt,
    };
  });

  return { workOrderId: String(workOrder._id), tasks: results };
}

export async function workOrderAvailability(workOrderId, context) {
  const workOrder = await getWorkOrder(workOrderId);
  const baseContext = context ?? (await loadAvailabilityContext());
  const tasks = await Task.find({ workOrderId });
  const enriched = await withPartStock(baseContext, activeTasks(tasks));
  return evaluateWorkOrderTasks(workOrder, tasks, enriched, new Date());
}

export async function workOrdersAvailability(workOrderIds) {
  const context = await loadAvailabilityContext();
  const workOrders = await WorkOrder.find({ _id: { $in: workOrderIds } }).select(
    '_id requestedStart requestedEnd',
  );
  const existingIds = workOrders.map((workOrder) => workOrder._id);
  const tasks = existingIds.length
    ? await Task.find({ workOrderId: { $in: existingIds } })
    : [];
  const enriched = await withPartStock(context, activeTasks(tasks));
  const tasksByOrder = new Map();
  for (const task of tasks) {
    const key = String(task.workOrderId);
    const group = tasksByOrder.get(key) ?? [];
    group.push(task);
    tasksByOrder.set(key, group);
  }
  const ordersById = new Map(workOrders.map((workOrder) => [String(workOrder._id), workOrder]));
  const now = new Date();

  return workOrderIds.map((workOrderId) => {
    const workOrder = ordersById.get(String(workOrderId));
    if (!workOrder) {
      return {
        workOrderId,
        tasks: [],
        conflictCount: 0,
        uncheckedCount: 0,
        missing: true,
      };
    }
    const result = evaluateWorkOrderTasks(
      workOrder,
      tasksByOrder.get(String(workOrderId)) ?? [],
      enriched,
      now,
    );
    const conflictCount = result.tasks.filter((task) => task.status === 'conflict').length;
    return { ...result, conflictCount, uncheckedCount: 0 };
  });
}
