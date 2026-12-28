import { loadLiveAssignments } from '../scheduling/live.js';

import { Task, WorkOrder } from './model.js';

export const ACTIVE_WORK_ORDER_STATUSES = ['open', 'scheduled', 'in_progress'];
const DERIVED_STATUSES = new Set(ACTIVE_WORK_ORDER_STATUSES);

function withSession(query, session) {
  return session ? query.session(session) : query;
}

// R1: work-order status follows its tasks and live bookings once the order is opened.
export async function syncWorkOrderStatus(workOrderId, session) {
  const workOrder = await withSession(WorkOrder.findById(workOrderId), session);
  if (!workOrder || !DERIVED_STATUSES.has(workOrder.status)) {
    return workOrder?.status ?? null;
  }

  const tasks = await withSession(
    Task.find({ workOrderId: workOrder._id }).select('_id status'),
    session,
  );
  const active = tasks.filter((task) => ['pending', 'scheduled'].includes(task.status));

  let next = workOrder.status;
  if (tasks.some((task) => task.status === 'in_progress')) {
    next = 'in_progress';
  } else if (active.length > 0) {
    const live = await loadLiveAssignments(session ? { session } : {});
    const booked = new Set(live.map((assignment) => assignment.taskId));
    const allBooked = active.every((task) => booked.has(String(task._id)));
    if (allBooked) {
      next = 'scheduled';
    } else {
      next = workOrder.status === 'in_progress' ? 'in_progress' : 'open';
    }
  }

  if (next !== workOrder.status) {
    workOrder.status = next;
    await workOrder.save(session ? { session } : {});
  }
  return next;
}

export async function syncWorkOrderStatusesForTasks(taskIds, session) {
  if (!taskIds?.length) {
    return [];
  }
  const tasks = await withSession(
    Task.find({ _id: { $in: taskIds } }).select('workOrderId'),
    session,
  );
  const workOrderIds = [...new Set(tasks.map((task) => String(task.workOrderId)))];
  const statuses = [];
  for (const workOrderId of workOrderIds) {
    statuses.push(await syncWorkOrderStatus(workOrderId, session));
  }
  return statuses;
}
