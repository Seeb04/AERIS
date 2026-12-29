import { AppError } from '../../shared/errors/app-error.js';
import * as schedulingService from '../scheduling/service.js';
import { countWorkOrderActivity, listWorkOrderActivity } from './activity.js';
import * as service from './service.js';

export async function listWorkOrders(request, response) {
  const query = request.validatedQuery ?? {};
  const [orders, total] = await Promise.all([
    service.listWorkOrders(query),
    service.countWorkOrders(query),
  ]);
  response.json({ data: orders, meta: { count: orders.length, total } });
}

export async function createWorkOrder(request, response) {
  const order = await service.createWorkOrder(request.body, request.user, request);
  response.status(201).json({ data: order.toJSON() });
}

export async function getWorkOrder(request, response) {
  const order = await service.getWorkOrder(request.validatedParams.id, {
    includeClientEmail: request.user.role !== 'technician',
  });
  response.json({ data: order.toJSON() });
}

export async function activity(request, response) {
  const { limit = 50, offset = 0 } = request.validatedQuery ?? {};
  await service.getWorkOrder(request.validatedParams.id);
  const [items, total] = await Promise.all([
    listWorkOrderActivity(request.validatedParams.id, { limit, offset }),
    countWorkOrderActivity(request.validatedParams.id),
  ]);
  response.json({
    data: items,
    meta: {
      count: total,
      returned: items.length,
      hasMore: offset + items.length < total,
      offset,
      limit,
    },
  });
}

export async function updateWorkOrder(request, response) {
  const order = await service.updateWorkOrder(request.validatedParams.id, request.body);
  response.json({ data: order.toJSON() });
}

export async function transitionWorkOrder(request, response) {
  const order = await service.transitionWorkOrder(
    request.validatedParams.id,
    request.body.status,
    request.user,
    request,
  );
  response.json({ data: order.toJSON() });
}

export async function rescheduleWorkOrder(request, response) {
  const expectedPlan = Array.isArray(request.body?.plan) ? request.body.plan : null;
  const result = await schedulingService.rescheduleWorkOrderBookings(
    request.validatedParams.id,
    request.user,
    request,
    { preview: request.body?.preview === true, expectedPlan },
  );
  response.json({ data: result });
}

export async function listTasks(request, response) {
  const technicianId =
    request.user.role === 'technician'
      ? request.user.technicianId
        ? String(request.user.technicianId)
        : ''
      : null;
  const tasks = await service.listTasks(request.validatedParams.id, technicianId);
  response.json({
    data: tasks.map((task) => task.toJSON()),
    meta: { count: tasks.length },
  });
}

export async function createTask(request, response) {
  const task = await service.createTask(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.status(201).json({ data: task.toJSON() });
}

export async function getTask(request, response) {
  if (request.user.role === 'technician') {
    const assigned = await service.isTaskAssignedToTechnician(
      request.validatedParams.id,
      request.user,
    );
    if (!assigned) {
      throw new AppError('FORBIDDEN', 'This task is not assigned to you', 403);
    }
  }
  const task = await service.getTask(request.validatedParams.id);
  response.json({ data: task.toJSON() });
}

export async function updateTask(request, response) {
  const task = await service.updateTask(
    request.validatedParams.id,
    request.body,
    request.user,
    request,
  );
  response.json({ data: task.toJSON() });
}

export async function updateTaskProgress(request, response) {
  if (request.user.role === 'technician') {
    const assigned = await service.isTaskAssignedToTechnician(
      request.validatedParams.id,
      request.user,
    );
    if (!assigned) {
      throw new AppError('FORBIDDEN', 'This task is not assigned to you', 403);
    }
  } else if (!['manager', 'admin'].includes(request.user.role)) {
    throw new AppError('FORBIDDEN', 'You do not have permission to update this task', 403);
  }
  const task = await service.updateTaskProgress(
    request.validatedParams.id,
    request.body.progressPercent,
    request.user,
    request,
  );
  response.json({ data: task.toJSON() });
}

export async function transitionTask(request, response) {
  const { status, progressPercent } = request.body;
  if (request.user.role === 'technician') {
    const assigned = await service.isTaskAssignedToTechnician(
      request.validatedParams.id,
      request.user,
    );
    if (!assigned) {
      throw new AppError('FORBIDDEN', 'This task is not assigned to you', 403);
    }
    if (!['in_progress', 'completed'].includes(status)) {
      throw new AppError(
        'FORBIDDEN',
        'A technician can only start or complete an assigned task',
        403,
      );
    }
  } else if (!['manager', 'admin'].includes(request.user.role)) {
    throw new AppError('FORBIDDEN', 'You cannot update task status', 403);
  }

  const task = await service.transitionTask(
    request.validatedParams.id,
    status,
    progressPercent,
    request.user,
    request,
  );
  response.json({ data: task.toJSON() });
}

export async function myTasks(request, response) {
  const tasks = await service.listMyTasks(request.user);
  response.json({ data: tasks, meta: { count: tasks.length } });
}

export async function setPrerequisites(request, response) {
  const task = await service.setPrerequisites(
    request.validatedParams.id,
    request.body.prerequisites,
    request.user,
    request,
  );
  response.json({ data: task.toJSON() });
}

export async function listAllTasks(request, response) {
  const tasks = await service.listAllTasks(request.validatedQuery ?? {});
  response.json({ data: tasks.map((task) => task.toJSON()), meta: { count: tasks.length } });
}

export async function availability(request, response) {
  const data = await service.workOrderAvailability(request.validatedParams.id);
  response.json({ data });
}

export async function availabilityBatch(request, response) {
  const data = await service.workOrdersAvailability(
    request.validatedQuery.workOrderIds,
  );
  response.json({ data });
}
