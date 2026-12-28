import { AppError } from '../../shared/errors/app-error.js';
import { Part } from '../inventory/model.js';
import { ACTIVE_WORK_ORDER_STATUSES } from '../maintenance/lifecycle.js';
import { Task, WorkOrder } from '../maintenance/model.js';
import { Resource } from '../resources/model.js';

import { loadLiveAssignments } from './live.js';
import { Schedule } from './model.js';

const MAX_HORIZON_DAYS = 60;
const DEFAULT_HORIZON_DAYS = 14;

function validHorizon(start, end) {
  if (end <= start) {
    throw new AppError('INVALID_HORIZON', 'The horizon end must be after its start', 400);
  }
  if (end - start > MAX_HORIZON_DAYS * 24 * 60 * 60 * 1000) {
    throw new AppError('INVALID_HORIZON', 'The horizon cannot exceed 60 days', 400);
  }
}

function taskWindow(task, workOrder) {
  if (task.windowStart || task.windowEnd) {
    return { start: task.windowStart ?? null, end: task.windowEnd ?? null };
  }
  if (workOrder?.requestedStart && workOrder?.requestedEnd) {
    return { start: workOrder.requestedStart, end: workOrder.requestedEnd };
  }
  return { start: null, end: null };
}

function taskSnapshot(task, horizon, knownTaskIds, effectiveWindow) {
  return {
    id: task.id,
    workOrderId: String(task.workOrderId),
    durationMinutes: task.durationMinutes,
    window: {
      startAt: effectiveWindow.start ?? horizon.startAt,
      endAt: effectiveWindow.end ?? horizon.endAt,
    },
    prerequisites: task.prerequisites
      .map(String)
      .filter((id) => knownTaskIds.has(id)),
    qualificationRequirements: task.qualificationRequirements.map((item) => ({
      qualification: item.qualification,
      count: item.count,
    })),
    bayRequired: task.bayRequired,
    parts: task.parts
      .map((item) => ({
        partId: String(item.partId?._id ?? item.partId),
        quantity: Math.max(0, item.requiredQty - item.reservedQty - item.issuedQty),
      }))
      .filter((item) => item.quantity > 0),
    status: task.status,
  };
}

function resourceSnapshot(resource) {
  return {
    id: resource.id,
    name: resource.name,
    qualifications: resource.qualifications ?? [],
    workingHours: (resource.workingHours ?? []).map((window) => ({
      dayOfWeek: window.dayOfWeek,
      startMinute: window.startMinute,
      endMinute: window.endMinute,
    })),
    unavailability: (resource.unavailability ?? []).map((range) => ({
      startAt: range.startAt,
      endAt: range.endAt,
    })),
  };
}

async function loadResources() {
  const [technicians, bays] = await Promise.all([
    Resource.find({ type: 'technician', isActive: true }),
    Resource.find({ type: 'bay', isActive: true }),
  ]);
  return {
    technicians: technicians.map(resourceSnapshot),
    bays: bays.map(resourceSnapshot),
  };
}

async function loadPartAvailability(partIds, scopeTasks = []) {
  if (partIds.size === 0) {
    return [];
  }
  const parts = await Part.find({ _id: { $in: [...partIds] } });
  const byId = new Map(parts.map((part) => [String(part._id), part]));

  const reservedInScope = new Map();
  for (const task of scopeTasks) {
    for (const requirement of task.parts) {
      const partId = String(requirement.partId?._id ?? requirement.partId);
      reservedInScope.set(
        partId,
        (reservedInScope.get(partId) ?? 0) + (requirement.reservedQty ?? 0),
      );
    }
  }

  return [...partIds].map((partId) => {
    const part = byId.get(partId);
    const onHand = part?.onHandQty ?? 0;
    const reserved = part?.reservedQty ?? 0;
    const available = Math.max(0, Math.min(onHand, onHand - reserved + (reservedInScope.get(partId) ?? 0)));
    return { id: partId, availableQty: available, exists: Boolean(part) };
  });
}

export async function buildInitialSnapshot({ workOrderIds, horizon, slotMinutes = 30 }) {
  const filter = { status: 'pending' };
  if (workOrderIds?.length) {
    filter.workOrderId = { $in: workOrderIds };
  }
  const rawTasks = await Task.find(filter);
  const workOrders = await WorkOrder.find({
    _id: { $in: rawTasks.map((task) => task.workOrderId) },
    status: { $in: ACTIVE_WORK_ORDER_STATUSES },
  }).select('_id requestedStart requestedEnd');
  const workOrderById = new Map(workOrders.map((order) => [String(order._id), order]));
  const allowed = new Set(workOrderById.keys());
  // Tasks already held by a proposed schedule wait for that proposal to be approved or rejected.
  const proposedSchedules = await Schedule.find({ status: 'proposed' }).select('assignments');
  const heldTaskIds = new Set();
  for (const schedule of proposedSchedules) {
    for (const assignment of schedule.assignments) {
      if (assignment.status !== 'superseded') {
        heldTaskIds.add(String(assignment.taskId));
      }
    }
  }
  const tasks = rawTasks.filter(
    (task) => allowed.has(String(task.workOrderId)) && !heldTaskIds.has(String(task._id)),
  );

  if (tasks.length === 0) {
    throw new AppError('NO_ELIGIBLE_TASKS', 'There are no pending tasks to schedule', 400);
  }

  const taskWindows = new Map(
    tasks.map((task) => [
      String(task._id),
      taskWindow(task, workOrderById.get(String(task.workOrderId))),
    ]),
  );
  const now = new Date();
  const slotMs = slotMinutes * 60 * 1000;
  const earliestSlot = new Date(Math.ceil(now.getTime() / slotMs) * slotMs);
  const defaultStart = new Date(
    Math.min(
      now.getTime(),
      ...tasks.map((task) => (taskWindows.get(String(task._id)).start ?? now).getTime()),
    ),
  );
  const defaultEnd = new Date(
    Math.max(
      earliestSlot.getTime() + DEFAULT_HORIZON_DAYS * 24 * 60 * 60 * 1000,
      ...tasks.map((task) => (taskWindows.get(String(task._id)).end ?? now).getTime()),
    ),
  );
  const requestedStart = horizon?.startAt ? new Date(horizon.startAt) : defaultStart;
  const resolvedHorizon = {
    startAt: new Date(Math.max(requestedStart.getTime(), earliestSlot.getTime())),
    endAt: horizon?.endAt ? new Date(horizon.endAt) : defaultEnd,
  };
  if (resolvedHorizon.endAt <= resolvedHorizon.startAt) {
    throw new AppError('INVALID_HORIZON', 'The horizon has already ended', 400);
  }
  validHorizon(resolvedHorizon.startAt, resolvedHorizon.endAt);

  const { technicians, bays } = await loadResources();
  const partIds = new Set();
  for (const task of tasks) {
    for (const requirement of task.parts) {
      partIds.add(String(requirement.partId?._id ?? requirement.partId));
    }
  }
  const parts = await loadPartAvailability(partIds);
  const knownTaskIds = new Set(tasks.map((task) => String(task._id)));

  const existingApprovedAssignments = (await loadLiveAssignments()).map((assignment) => ({
    taskId: assignment.taskId,
    startAt: assignment.startAt,
    endAt: assignment.endAt,
    technicianIds: assignment.technicianIds,
    bayId: assignment.bayId,
  }));

  return {
    mode: 'csp',
    slotMinutes,
    horizon: resolvedHorizon,
    tasks: tasks.map((task) =>
      taskSnapshot(
        task,
        resolvedHorizon,
        knownTaskIds,
        taskWindows.get(String(task._id)),
      ),
    ),
    technicians,
    bays,
    parts,
    baselineAssignments: [],
    affectedTaskIds: [],
    existingApprovedAssignments,
  };
}

export async function buildRepairSnapshot({
  baseScheduleId,
  affectedTaskIds,
  horizon,
  slotMinutes = 30,
}) {
  const base = await Schedule.findById(baseScheduleId);
  if (!base) {
    throw new AppError('SCHEDULE_NOT_FOUND', 'The base schedule does not exist', 404);
  }
  if (base.status !== 'approved') {
    throw new AppError('SCHEDULE_NOT_APPROVED', 'Repair needs an approved base schedule', 400);
  }
  if (!affectedTaskIds?.length) {
    throw new AppError('NO_AFFECTED_TASKS', 'Repair requires affectedTaskIds', 400);
  }

  const taskIds = [...new Set(base.assignments.map((assignment) => String(assignment.taskId)))];
  const allTasks = await Task.find({ _id: { $in: taskIds } });
  const activeWorkOrders = await WorkOrder.find({
    _id: { $in: allTasks.map((task) => task.workOrderId) },
    status: { $in: ACTIVE_WORK_ORDER_STATUSES },
  }).select('_id requestedStart requestedEnd');
  const activeWorkOrderById = new Map(
    activeWorkOrders.map((order) => [String(order._id), order]),
  );
  const tasks = allTasks.filter((task) => activeWorkOrderById.has(String(task.workOrderId)));
  const taskMap = new Map(tasks.map((task) => [String(task._id), task]));
  for (const taskId of affectedTaskIds) {
    if (!taskMap.has(String(taskId))) {
      throw new AppError(
        'INVALID_AFFECTED_TASK',
        'An affected task is not part of the base schedule',
        400,
      );
    }
  }

  const taskWindows = new Map(
    tasks.map((task) => [
      String(task._id),
      taskWindow(task, activeWorkOrderById.get(String(task.workOrderId))),
    ]),
  );
  const affectedIds = new Set(affectedTaskIds.map(String));
  const starts = base.assignments
    .filter((assignment) => taskMap.has(String(assignment.taskId)))
    .map((assignment) => assignment.startAt.getTime());
  const ends = base.assignments
    .filter((assignment) => taskMap.has(String(assignment.taskId)))
    .map((assignment) => assignment.endAt.getTime());
  const affectedWindowEnds = tasks
    .filter((task) => affectedIds.has(String(task._id)))
    .map((task) => taskWindows.get(String(task._id)).end)
    .filter(Boolean)
    .map((end) => end.getTime());
  const now = new Date();
  const slotMs = slotMinutes * 60 * 1000;
  const earliestSlot = new Date(Math.ceil(now.getTime() / slotMs) * slotMs);
  const requestedStart = horizon?.startAt ? new Date(horizon.startAt) : new Date(Math.min(...starts));
  const resolvedHorizon = {
    startAt: new Date(Math.max(requestedStart.getTime(), earliestSlot.getTime())),
    endAt: horizon?.endAt
      ? new Date(horizon.endAt)
      : new Date(Math.max(...ends, ...affectedWindowEnds)),
  };
  if (resolvedHorizon.endAt <= resolvedHorizon.startAt) {
    throw new AppError(
      'NO_FUTURE_SLOTS',
      'The base schedule has no future time left to repair',
      409,
    );
  }
  validHorizon(resolvedHorizon.startAt, resolvedHorizon.endAt);

  const { technicians, bays } = await loadResources();
  const partIds = new Set();
  for (const task of tasks) {
    for (const requirement of task.parts) {
      partIds.add(String(requirement.partId?._id ?? requirement.partId));
    }
  }
  const parts = await loadPartAvailability(partIds, tasks);
  const knownTaskIds = new Set(tasks.map((task) => String(task._id)));

  const live = await loadLiveAssignments();
  const baselineAssignments = live
    .filter(
      (assignment) =>
        assignment.scheduleId === base.id && taskMap.has(String(assignment.taskId)),
    )
    .map((assignment) => ({
      taskId: assignment.taskId,
      startAt: assignment.startAt,
      endAt: assignment.endAt,
      technicianIds: assignment.technicianIds,
      bayId: assignment.bayId,
    }));
  const existingApprovedAssignments = live
    .filter((assignment) => assignment.scheduleId !== base.id)
    .map((assignment) => ({
      taskId: assignment.taskId,
      startAt: assignment.startAt,
      endAt: assignment.endAt,
      technicianIds: assignment.technicianIds,
      bayId: assignment.bayId,
    }));

  return {
    mode: 'repair',
    slotMinutes,
    horizon: resolvedHorizon,
    tasks: tasks.map((task) =>
      taskSnapshot(
        task,
        resolvedHorizon,
        knownTaskIds,
        taskWindows.get(String(task._id)),
      ),
    ),
    technicians,
    bays,
    parts,
    baselineAssignments,
    affectedTaskIds: affectedTaskIds.map(String),
    existingApprovedAssignments,
  };
}
