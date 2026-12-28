import { withTransaction } from '../../shared/db/transaction.js';
import { AppError } from '../../shared/errors/app-error.js';
import { resourceAvailable } from '../../shared/time/availability.js';
import { recordAudit } from '../administration/audit.js';
import { ActivityCategory } from '../administration/model.js';
import {
  releaseWithinSession,
  reserveWithinSession,
} from '../inventory/transactions.js';
import { recordWorkOrderActivity } from '../maintenance/activity.js';
import {
  ACTIVE_WORK_ORDER_STATUSES,
  syncWorkOrderStatusesForTasks,
} from '../maintenance/lifecycle.js';
import { Task, WorkOrder } from '../maintenance/model.js';
import { notifyBookingChange } from '../notifications/service.js';
import { Resource } from '../resources/model.js';
import { loadAvailabilityContext } from '../resources/service.js';

import { evaluateDraftFeasibility, findMatchingAssignmentSlot } from './feasibility.js';
import { LIVE_TASK_EXCLUDED, loadLiveAssignments, loadProposedAssignments } from './live.js';
import { Schedule } from './model.js';
import { TaskBooking } from './claim-model.js';
import { assertAssignmentFitsTask, revalidateSchedule } from './revalidation.js';
import { buildInitialSnapshot, buildRepairSnapshot } from './snapshot.js';
import { runSolver } from './solverClient.js';

async function claimTasks(taskIds, scheduleId, session) {
  if (!taskIds.length) {
    return;
  }
  try {
    await TaskBooking.create(
      taskIds.map((taskId) => ({ taskId, scheduleId })),
      { session, ordered: true },
    );
  } catch (error) {
    if (error?.code === 11000 || error?.cause?.code === 11000) {
      throw new AppError(
        'TASK_ALREADY_BOOKED',
        'This task is already booked in another approved schedule',
        409,
      );
    }
    throw error;
  }
}

export async function releaseTaskClaims(taskIds, session) {
  if (!taskIds?.length) {
    return;
  }
  await TaskBooking.deleteMany({ taskId: { $in: taskIds } }, { session });
}

function solverAssignments(assignments) {
  return (assignments ?? []).map((assignment) => ({
    taskId: assignment.taskId,
    startAt: new Date(assignment.startAt),
    endAt: new Date(assignment.endAt),
    technicianIds: assignment.technicianIds ?? [],
    bayId: assignment.bayId ?? null,
    status: 'proposed',
  }));
}

function solverUnscheduled(items) {
  return (items ?? []).map((item) => ({
    taskId: item.taskId,
    reason: item.reason,
    conflicts: item.conflicts ?? [],
  }));
}

export async function getSchedule(id) {
  const schedule = await Schedule.findById(id)
    .populate(
      'assignments.taskId',
      'code title status workOrderId windowStart windowEnd progressPercent',
    )
    .populate('assignments.taskId.workOrderId', 'code')
    .populate('assignments.technicianIds', 'name code')
    .populate('assignments.bayId', 'name code')
    .populate('unscheduled.taskId', 'code title workOrderId windowStart windowEnd')
    .populate('unscheduled.taskId.workOrderId', 'code')
    .populate('baseScheduleId', 'status kind')
    .populate('proposedBy', 'name email')
    .populate('approvedBy', 'name email');
  if (!schedule) {
    throw new AppError('SCHEDULE_NOT_FOUND', 'The requested schedule does not exist', 404);
  }
  return schedule;
}

export async function listSchedules({ status, kind, taskId } = {}) {
  const filter = {};
  if (status) {
    filter.status = Array.isArray(status) ? { $in: status } : status;
  }
  if (kind) {
    filter.kind = kind;
  }
  if (taskId) {
    filter['assignments.taskId'] = taskId;
  }
  return Schedule.find(filter)
    .populate(
      'assignments.taskId',
      'code title status workOrderId windowStart windowEnd progressPercent',
    )
    .populate('assignments.taskId.workOrderId', 'code')
    .populate('assignments.technicianIds', 'name code')
    .populate('assignments.bayId', 'name code')
    .populate('unscheduled.taskId', 'code title workOrderId windowStart windowEnd')
    .populate('unscheduled.taskId.workOrderId', 'code')
    .populate('baseScheduleId', 'status kind')
    .sort({ createdAt: -1 })
    .limit(100);
}

export async function createProposal(input, actor, request) {
  const snapshot = await buildInitialSnapshot({
    workOrderIds: input.workOrderIds,
    horizon: input.horizon
      ? { startAt: input.horizon.startAt, endAt: input.horizon.endAt }
      : undefined,
    slotMinutes: input.slotMinutes ?? 30,
  });

  const result = await runSolver({
    requestId: `proposal-${Date.now()}`,
    ...snapshot,
    limits: input.limits ?? {},
  });

  const schedule = await Schedule.create({
    kind: 'initial',
    status: 'proposed',
    assignments: solverAssignments(result.assignments),
    unscheduled: solverUnscheduled(result.unscheduled),
    metrics: result.metrics ?? {},
    proposedBy: actor?.id ?? null,
  });

  await recordAudit({
    actor,
    action: 'schedule.propose',
    entityType: 'schedule',
    entityId: schedule.id,
    metadata: {
      kind: 'initial',
      status: result.status,
      assigned: schedule.assignments.length,
    },
    request,
  });

  return getSchedule(schedule.id);
}

async function reconcileUnbookedScheduledTasks(workOrderIds, session, { actor, request }) {
  if (!workOrderIds.length) {
    return [];
  }
  const candidates = await Task.find({
    workOrderId: { $in: workOrderIds },
    status: 'scheduled',
  }).session(session);
  if (!candidates.length) {
    return [];
  }
  const live = await loadLiveAssignments({ session });
  const liveTaskIds = new Set(live.map((item) => item.taskId));
  const orphanIds = candidates
    .filter((task) => !liveTaskIds.has(String(task._id)))
    .map((task) => task._id);
  if (!orphanIds.length) {
    return [];
  }
  await releaseTaskClaims(orphanIds, session);
  for (const taskId of orphanIds) {
    const task = await Task.findById(taskId).session(session);
    for (const requirement of task?.parts ?? []) {
      if (requirement.reservedQty > 0) {
        await releaseWithinSession(
          {
            taskId: task._id,
            workOrderId: task.workOrderId,
            partId: requirement.partId,
            actor,
            request,
          },
          session,
        );
      }
    }
  }
  await Task.updateMany(
    { _id: { $in: orphanIds }, status: 'scheduled' },
    { $set: { status: 'pending', progressPercent: 0 } },
    { session },
  );
  return orphanIds.map(String);
}

export async function approveSchedule(id, { version } = {}, actor, request) {
  // The unique booking index must exist before the first approval claims a task.
  await TaskBooking.init();
  await withTransaction(async (session) => {
    const schedule = await Schedule.findById(id).session(session);
    if (!schedule) {
      throw new AppError('SCHEDULE_NOT_FOUND', 'The requested schedule does not exist', 404);
    }
    if (schedule.status !== 'proposed') {
      throw new AppError(
        'INVALID_SCHEDULE_STATE',
        `A ${schedule.status} schedule cannot be approved`,
        409,
      );
    }
    if (Number(version) !== schedule.version) {
      throw new AppError(
        'STALE_SCHEDULE',
        'The proposal changed since it was loaded; reload and review it again',
        409,
      );
    }

    const conflicts = await revalidateSchedule(schedule, session);
    if (conflicts.length > 0) {
      throw new AppError(
        'REVALIDATION_FAILED',
        'The proposal no longer satisfies current constraints',
        409,
        conflicts,
      );
    }

    const taskIds = [...new Set(schedule.assignments.map((assignment) => String(assignment.taskId)))];
    const taskDocs = await Task.find({ _id: { $in: taskIds } }).session(session);
    const taskMap = new Map(taskDocs.map((task) => [String(task._id), task]));
    const assignableIds = taskIds.filter((taskId) => {
      const task = taskMap.get(taskId);
      return task && !LIVE_TASK_EXCLUDED.has(task.status);
    });
    const assignableSet = new Set(assignableIds);

    const workOrderIds = [...new Set(taskDocs.map((task) => String(task.workOrderId)))];
    const workOrders = await WorkOrder.find({ _id: { $in: workOrderIds } })
      .select('code')
      .session(session);
    const workOrderCodeById = new Map(
      workOrders.map((order) => [String(order._id), order.code]),
    );

    const liveBefore = await loadLiveAssignments({ session });
    const liveByTask = new Map();
    for (const booking of liveBefore) {
      if (!liveByTask.has(booking.taskId)) {
        liveByTask.set(booking.taskId, new Map());
      }
      for (const technicianId of booking.technicianIds) {
        liveByTask
          .get(booking.taskId)
          .set(technicianId, { startAt: booking.startAt, endAt: booking.endAt });
      }
    }

    // Per-assignment supersession: only the replaced tasks' live bookings are superseded.
    const previous = await Schedule.find({
      status: 'approved',
      _id: { $ne: schedule._id },
      'assignments.taskId': { $in: taskIds },
    })
      .populate('assignments.taskId', 'status')
      .session(session);

    const replacedTaskIds = new Set();
    for (const old of previous) {
      let touched = false;
      for (const assignment of old.assignments) {
        if (assignment.status !== 'approved') {
          continue;
        }
        const taskId = String(assignment.taskId?._id ?? assignment.taskId);
        if (!assignableSet.has(taskId)) {
          continue;
        }
        assignment.status = 'superseded';
        replacedTaskIds.add(taskId);
        touched = true;
      }
      if (!touched) {
        continue;
      }
      const stillLive = old.assignments.some(
        (assignment) =>
          assignment.status === 'approved' &&
          assignment.taskId &&
          !LIVE_TASK_EXCLUDED.has(assignment.taskId.status),
      );
      if (!stillLive) {
        old.status = 'superseded';
      }
      await old.save({ session });
    }

    // Release the claims and reservations of the replaced tasks (they are retaken below).
    await releaseTaskClaims(assignableIds, session);
    for (const taskId of replacedTaskIds) {
      const task = taskMap.get(taskId);
      for (const requirement of task?.parts ?? []) {
        if (requirement.reservedQty > 0) {
          await releaseWithinSession(
            {
              taskId: task._id,
              workOrderId: task.workOrderId,
              partId: requirement.partId,
              actor,
              request,
            },
            session,
          );
        }
      }
    }

    await claimTasks(assignableIds, schedule.id, session);

    const freshTasks = await Task.find({ _id: { $in: assignableIds } }).session(session);
    const freshTaskMap = new Map(freshTasks.map((task) => [String(task._id), task]));

    for (const taskId of assignableIds) {
      const task = freshTaskMap.get(taskId);
      for (const requirement of task?.parts ?? []) {
        const remaining =
          requirement.requiredQty - requirement.reservedQty - requirement.issuedQty;
        if (remaining > 0) {
          await reserveWithinSession(
            {
              taskId: task._id,
              workOrderId: task.workOrderId,
              partId: requirement.partId,
              quantity: remaining,
              actor,
              request,
              note: 'Reserved on schedule approval',
            },
            session,
          );
        }
      }
    }

    schedule.status = 'approved';
    schedule.approvedBy = actor?.id ?? null;
    schedule.approvedAt = new Date();
    schedule.assignments.forEach((assignment) => {
      assignment.status = assignableSet.has(String(assignment.taskId)) ? 'approved' : 'superseded';
    });
    await schedule.save({ session });

    if (assignableIds.length) {
      await Task.updateMany(
        { _id: { $in: assignableIds }, status: 'pending' },
        { $set: { status: 'scheduled' } },
        { session },
      );
    }

    const orphans = await reconcileUnbookedScheduledTasks(workOrderIds, session, {
      actor,
      request,
    });
    await syncWorkOrderStatusesForTasks([...taskIds, ...orphans], session);

    for (const assignment of schedule.assignments) {
      if (assignment.status !== 'approved') {
        continue;
      }
      const taskId = String(assignment.taskId);
      const task = taskMap.get(taskId);
      if (!task) {
        continue;
      }
      const previousByTech = liveByTask.get(taskId) ?? new Map();
      const newTechs = [];
      const movedTechs = [];
      for (const technicianId of (assignment.technicianIds ?? []).map(String)) {
        const prior = previousByTech.get(technicianId);
        if (!prior) {
          newTechs.push(technicianId);
        } else if (
          new Date(prior.startAt).getTime() !== new Date(assignment.startAt).getTime() ||
          new Date(prior.endAt).getTime() !== new Date(assignment.endAt).getTime()
        ) {
          movedTechs.push(technicianId);
        }
      }
      for (const [kind, technicianIds] of [
        ['assigned', newTechs],
        ['moved', movedTechs],
      ]) {
        if (!technicianIds.length) {
          continue;
        }
        await notifyBookingChange({
          technicianIds,
          kind,
          taskId: task._id,
          taskCode: task.code,
          taskTitle: task.title,
          workOrderId: task.workOrderId,
          workOrderCode: workOrderCodeById.get(String(task.workOrderId)) ?? null,
          startAt: assignment.startAt,
          endAt: assignment.endAt,
          session,
        });
      }
    }

    for (const workOrderId of workOrderIds) {
      await recordWorkOrderActivity({
        workOrderId,
        action: 'schedule.approved',
        metadata: {
          scheduleId: schedule.id,
          kind: schedule.kind,
          assigned: assignableIds.length,
          manual: Boolean(schedule.metrics?.manual),
        },
        actor,
        request,
        session,
      });
    }

    await recordAudit({
      actor,
      action: 'schedule.approve',
      entityType: 'schedule',
      entityId: schedule.id,
      metadata: { kind: schedule.kind, assigned: schedule.assignments.length },
      request,
      session,
    });
  });

  return getSchedule(id);
}

export async function rejectSchedule(id, actor, request) {
  const schedule = await getSchedule(id);
  if (schedule.status !== 'proposed') {
    throw new AppError(
      'INVALID_SCHEDULE_STATE',
      `A ${schedule.status} schedule cannot be rejected`,
      409,
    );
  }
  schedule.status = 'rejected';
  schedule.rejectedBy = actor?.id ?? null;
  schedule.rejectedAt = new Date();
  await schedule.save();
  await recordAudit({
    actor,
    action: 'schedule.reject',
    entityType: 'schedule',
    entityId: schedule.id,
    metadata: { kind: schedule.kind },
    request,
  });
  return getSchedule(id);
}

export async function createRepair(baseScheduleId, input, actor, request) {
  const snapshot = await buildRepairSnapshot({
    baseScheduleId,
    affectedTaskIds: input.affectedTaskIds,
    horizon: input.horizon
      ? { startAt: input.horizon.startAt, endAt: input.horizon.endAt }
      : undefined,
    slotMinutes: input.slotMinutes ?? 30,
  });

  const result = await runSolver({
    requestId: `repair-${Date.now()}`,
    ...snapshot,
    conflict: { affectedTaskIds: input.affectedTaskIds },
    limits: input.limits ?? {},
  });

  if (result.status !== 'repaired') {
    throw new AppError(
      'REPAIR_NOT_FOUND',
      `The repair search returned ${result.status}`,
      409,
      {
        status: result.status,
        remainingConflicts: result.remainingConflicts ?? [],
        metrics: result.metrics ?? {},
      },
    );
  }

  // R5: repair output is assignable-only; immutable tasks stay on their base schedule.
  const resultTaskIds = [
    ...new Set((result.assignments ?? []).map((assignment) => String(assignment.taskId))),
  ];
  const resultTasks = await Task.find({ _id: { $in: resultTaskIds } }).select(
    '_id status workOrderId',
  );
  const assignable = new Set(
    resultTasks
      .filter((task) => ['pending', 'scheduled'].includes(task.status))
      .map((task) => String(task._id)),
  );

  const schedule = await Schedule.create({
    kind: 'repair',
    status: 'proposed',
    baseScheduleId,
    assignments: solverAssignments(
      (result.assignments ?? []).filter((assignment) => assignable.has(String(assignment.taskId))),
    ),
    changes: (result.changes ?? []).filter((change) => assignable.has(String(change.taskId))),
    metrics: result.metrics ?? {},
    proposedBy: actor?.id ?? null,
  });

  await recordAudit({
    actor,
    action: 'schedule.repair_propose',
    entityType: 'schedule',
    entityId: schedule.id,
    metadata: {
      baseScheduleId: String(baseScheduleId),
      changedTaskCount: result.metrics?.changedTaskCount ?? 0,
    },
    request,
  });

  const repairWorkOrderIds = [
    ...new Set(resultTasks.map((task) => String(task.workOrderId))),
  ];
  for (const workOrderId of repairWorkOrderIds) {
    await recordWorkOrderActivity({
      workOrderId,
      action: 'schedule.repair_proposed',
      metadata: {
        scheduleId: schedule.id,
        baseScheduleId: String(baseScheduleId),
        changedTaskCount: result.metrics?.changedTaskCount ?? 0,
      },
      actor,
      request,
    });
  }

  return getSchedule(schedule.id);
}

export async function createManualProposal(input, actor, request) {
  const task = await Task.findById(input.taskId).populate('workOrderId', 'code title status');
  if (!task) {
    throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
  }
  if (['completed', 'cancelled'].includes(task.status)) {
    throw new AppError('TASK_CLOSED', 'A completed or cancelled task cannot be assigned', 400);
  }
  if (!ACTIVE_WORK_ORDER_STATUSES.includes(task.workOrderId?.status)) {
    throw new AppError(
      'WORK_ORDER_NOT_OPEN',
      'Open the work order before scheduling its tasks',
      409,
    );
  }

  const slots = (task.qualificationRequirements ?? []).reduce(
    (sum, item) => sum + item.count,
    0,
  );
  if (slots > 1) {
    throw new AppError(
      'MULTI_SLOT_TASK',
      'This task needs more than one technician; schedule it from Scheduling → Assign staff',
      400,
    );
  }

  const technician = await Resource.findOne({
    _id: input.technicianId,
    type: 'technician',
    isActive: true,
  });
  if (!technician) {
    throw new AppError('TECHNICIAN_NOT_FOUND', 'The selected technician is not active', 404);
  }

  const category = await ActivityCategory.findById(input.activityCategoryId);
  if (!category) {
    throw new AppError('ACTIVITY_NOT_FOUND', 'The selected activity category does not exist', 404);
  }
  if (category.qualification && !(technician.qualifications ?? []).includes(category.qualification)) {
    throw new AppError(
      'QUALIFICATION_MISMATCH',
      `This activity requires the ${category.qualification} qualification`,
      400,
    );
  }

  const required = (task.qualificationRequirements ?? []).map((item) => item.qualification);
  if (slots === 1 && !(technician.qualifications ?? []).includes(required[0])) {
    throw new AppError(
      'TECHNICIAN_NOT_QUALIFIED',
      `The selected technician does not hold the ${required[0]} qualification this task requires`,
      400,
    );
  }

  const startAt = new Date(input.startAt);
  const endAt = new Date(input.endAt);
  if (endAt <= startAt) {
    throw new AppError('INVALID_WINDOW', 'The assignment end must be after its start', 400);
  }
  if (startAt < new Date(Date.now() - 60000)) {
    throw new AppError('PAST_SLOT', 'The assignment cannot start in the past', 400);
  }
  const timingConflicts = assertAssignmentFitsTask(task, startAt, endAt);
  if (timingConflicts.length) {
    throw new AppError('INVALID_ASSIGNMENT', timingConflicts.join(' '), 400);
  }
  if (!resourceAvailable(startAt, endAt, technician)) {
    throw new AppError(
      'TECHNICIAN_UNAVAILABLE',
      'The technician is outside working hours or marked unavailable',
      400,
    );
  }

  let bay = null;
  if (input.bayId) {
    bay = await Resource.findOne({ _id: input.bayId, type: 'bay', isActive: true });
    if (!bay) {
      throw new AppError('BAY_NOT_FOUND', 'The selected bay is not active', 404);
    }
    if (!resourceAvailable(startAt, endAt, bay)) {
      throw new AppError('BAY_UNAVAILABLE', 'The selected bay is not available then', 400);
    }
  }

  const [live, proposed] = await Promise.all([loadLiveAssignments(), loadProposedAssignments()]);
  for (const assignment of [...live, ...proposed]) {
    if (assignment.taskId === String(task.id)) {
      throw new AppError(
        'TASK_ALREADY_ASSIGNED',
        'This task already has an assignment in a proposal or approved schedule',
        409,
      );
    }
    const overlap = assignment.startAt < endAt && startAt < assignment.endAt;
    if (!overlap) {
      continue;
    }
    if (assignment.technicianIds.includes(String(technician.id))) {
      throw new AppError(
        'TECHNICIAN_CONFLICT',
        'The technician is already assigned at that time',
        409,
      );
    }
    if (bay && assignment.bayId === String(bay.id)) {
      throw new AppError('BAY_CONFLICT', 'The bay is already assigned at that time', 409);
    }
  }

  const schedule = await Schedule.create({
    kind: 'manual',
    status: 'proposed',
    assignments: [
      {
        taskId: task.id,
        startAt,
        endAt,
        technicianIds: [technician.id],
        bayId: bay?.id ?? null,
        status: 'proposed',
      },
    ],
    metrics: {
      manual: true,
      activityCategory: {
        id: category.id,
        name: category.name,
        qualification: category.qualification ?? null,
      },
    },
    proposedBy: actor?.id ?? null,
  });

  await recordAudit({
    actor,
    action: 'schedule.manual_propose',
    entityType: 'schedule',
    entityId: schedule.id,
    metadata: {
      taskId: task.id,
      technicianId: technician.id,
      activityCategoryId: category.id,
    },
    request,
  });

  return getSchedule(schedule.id);
}

export async function rescheduleAssignment(scheduleId, taskId, input, actor, request) {
  const startAt = new Date(input.startAt);
  const endAt = new Date(input.endAt);
  if (endAt <= startAt) {
    throw new AppError('INVALID_WINDOW', 'The assignment end must be after its start', 400);
  }
  if (startAt < new Date(Date.now() - 60000)) {
    throw new AppError('PAST_SLOT', 'The assignment cannot start in the past', 400);
  }

  let changed = false;
  await withTransaction(async (session) => {
    const schedule = await Schedule.findById(scheduleId).session(session);
    if (!schedule) {
      throw new AppError('SCHEDULE_NOT_FOUND', 'The requested schedule does not exist', 404);
    }
    if (!['approved', 'proposed'].includes(schedule.status)) {
      throw new AppError(
        'INVALID_SCHEDULE_STATE',
        `A ${schedule.status} schedule cannot be rescheduled`,
        409,
      );
    }
    const assignment = schedule.assignments.find(
      (item) => String(item.taskId) === String(taskId),
    );
    if (!assignment) {
      throw new AppError(
        'ASSIGNMENT_NOT_FOUND',
        'This task is not assigned in the selected schedule',
        404,
      );
    }
    const task = await Task.findById(taskId).session(session);
    if (!task) {
      throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
    }
    if (task.status === 'in_progress') {
      throw new AppError(
        'TASK_IN_PROGRESS',
        'Work has already started on this task; it can no longer be rescheduled',
        409,
      );
    }
    if (['completed', 'cancelled'].includes(task.status)) {
      throw new AppError('TASK_CLOSED', 'A completed or cancelled task cannot be rescheduled', 400);
    }

    const previousStartAt = assignment.startAt;
    const previousEndAt = assignment.endAt;
    assignment.startAt = startAt;
    assignment.endAt = endAt;

    const conflicts = await revalidateSchedule(schedule, session, {
      onlyTaskIds: [String(taskId)],
    });
    if (conflicts.length > 0) {
      throw new AppError(
        'REVALIDATION_FAILED',
        'The new time does not satisfy current constraints',
        409,
        conflicts,
      );
    }

    schedule.version += 1;
    await schedule.save({ session });
    await syncWorkOrderStatusesForTasks([taskId], session);
    await recordAudit({
      actor,
      action: 'schedule.reschedule',
      entityType: 'schedule',
      entityId: schedule.id,
      metadata: {
        taskId: String(taskId),
        previousStartAt,
        previousEndAt,
        startAt,
        endAt,
      },
      request,
      session,
    });
    await recordWorkOrderActivity({
      workOrderId: task.workOrderId,
      action: 'schedule.rescheduled',
      taskCode: task.code,
      metadata: {
        taskId: String(taskId),
        code: task.code,
        scheduleId: schedule.id,
        previousStartAt,
        previousEndAt,
        startAt,
        endAt,
      },
      actor,
      request,
      session,
    });
    if (
      schedule.status === 'approved' &&
      assignment.status === 'approved' &&
      assignment.technicianIds?.length
    ) {
      const workOrder = await WorkOrder.findById(task.workOrderId)
        .select('code')
        .session(session);
      await notifyBookingChange({
        technicianIds: assignment.technicianIds.map(String),
        kind: 'moved',
        taskId: task._id,
        taskCode: task.code,
        taskTitle: task.title,
        workOrderId: task.workOrderId,
        workOrderCode: workOrder?.code ?? null,
        startAt: assignment.startAt,
        endAt: assignment.endAt,
        session,
      });
    }
    changed = true;
  });

  if (!changed) {
    throw new AppError('RESCHEDULE_FAILED', 'The assignment could not be rescheduled', 500);
  }
  return getSchedule(scheduleId);
}

function planSignature(items) {
  return [...(items ?? [])]
    .sort((left, right) => String(left.taskId).localeCompare(String(right.taskId)))
    .map(
      (item) =>
        `${item.taskId}|${new Date(item.startAt).getTime()}|${new Date(item.endAt).getTime()}`,
    )
    .join(';');
}

export async function rescheduleWorkOrderBookings(
  workOrderId,
  actor,
  request,
  { preview = false, expectedPlan = null } = {},
) {
  const workOrder = await WorkOrder.findById(workOrderId);
  if (!workOrder) {
    throw new AppError('WORK_ORDER_NOT_FOUND', 'The requested work order does not exist', 404);
  }
  if (['completed', 'cancelled'].includes(workOrder.status)) {
    throw new AppError('WORK_ORDER_CLOSED', 'A closed work order cannot be rescheduled', 400);
  }
  const rechedulable = await Task.find({ workOrderId: workOrder._id });
  const reschedulableTasks = rechedulable.filter((task) =>
    ['pending', 'scheduled'].includes(task.status),
  );
  const reschedulableTaskIds = new Set(reschedulableTasks.map((task) => String(task._id)));
  const [resources, live, proposed, approvedSchedules] = await Promise.all([
    Resource.find({ isActive: true }),
    loadLiveAssignments(),
    loadProposedAssignments(),
    reschedulableTasks.length
      ? Schedule.find({
          status: 'approved',
          'assignments.taskId': { $in: reschedulableTasks.map((task) => task._id) },
        })
      : [],
  ]);
  const taskById = new Map(rechedulable.map((task) => [String(task._id), task]));

  // Collapse legacy duplicate approved slots down to one canonical booking per task.
  const canonicalByTask = new Map();
  for (const schedule of approvedSchedules) {
    const scheduleApprovedAt = schedule.approvedAt ? new Date(schedule.approvedAt).getTime() : 0;
    schedule.assignments.forEach((assignment, index) => {
      if (assignment.status !== 'approved') {
        return;
      }
      const taskId = String(assignment.taskId);
      if (!reschedulableTaskIds.has(taskId)) {
        return;
      }
      const task = taskById.get(taskId);
      const start = new Date(assignment.startAt);
      const finish = new Date(assignment.endAt);
      const durationOk = finish.getTime() - start.getTime() === task.durationMinutes * 60000;
      const windowOk =
        !(task.windowStart && task.windowEnd) ||
        (start >= new Date(task.windowStart) && finish <= new Date(task.windowEnd));
      const candidate = {
        taskId,
        taskCode: task.code ?? null,
        scheduleId: String(schedule._id),
        assignmentIndex: index,
        startAt: start,
        endAt: finish,
        technicianIds: (assignment.technicianIds ?? []).map(String),
        bayId: assignment.bayId ? String(assignment.bayId) : null,
        valid: durationOk && windowOk,
        approvedAt: scheduleApprovedAt,
      };
      const current = canonicalByTask.get(taskId);
      const better =
        !current ||
        (candidate.valid && !current.valid) ||
        (candidate.valid === current.valid &&
          (candidate.approvedAt > current.approvedAt ||
            (candidate.approvedAt === current.approvedAt &&
              candidate.assignmentIndex > current.assignmentIndex)));
      if (better) {
        canonicalByTask.set(taskId, candidate);
      }
    });
  }
  const targets = [...canonicalByTask.values()];
  if (!targets.length) {
    throw new AppError(
      'NO_RESCHEDULABLE_BOOKINGS',
      'This work order has no booked tasks that can be rescheduled',
      400,
    );
  }

  // Move prerequisites before their dependants.
  const targetIds = new Set(targets.map((booking) => booking.taskId));
  const ordered = [];
  const remaining = [...targets].sort(
    (left, right) =>
      new Date(left.startAt) - new Date(right.startAt) ||
      String(left.taskCode ?? '').localeCompare(String(right.taskCode ?? '')),
  );
  while (remaining.length) {
    const index = remaining.findIndex((booking) => {
      const task = taskById.get(booking.taskId);
      return (task.prerequisites ?? []).every(
        (prereqId) =>
          !targetIds.has(String(prereqId)) ||
          ordered.some((item) => item.booking.taskId === String(prereqId)),
      );
    });
    const [booking] = remaining.splice(index === -1 ? 0 : index, 1);
    ordered.push({ booking, task: taskById.get(booking.taskId) });
  }

  const prerequisiteIds = [
    ...new Set(ordered.flatMap(({ task }) => (task.prerequisites ?? []).map(String))),
  ];
  const prereqDocs = prerequisiteIds.length
    ? await Task.find({ _id: { $in: prerequisiteIds } }).select('_id status')
    : [];
  const prereqStatus = new Map(prereqDocs.map((doc) => [String(doc._id), doc.status]));

  const now = new Date();
  const context = {
    resources,
    bookings: [
      ...live.map((booking) => ({ ...booking })),
      ...proposed.map((booking) => ({ ...booking })),
    ],
  };
  const plannedEndByTask = new Map();
  const moves = [];
  for (const { booking, task } of ordered) {
    const searchContext = {
      resources,
      bookings: context.bookings.filter((entry) => entry.taskId !== booking.taskId),
    };
    let minStartAt = null;
    for (const prereqId of task.prerequisites ?? []) {
      const key = String(prereqId);
      const status = prereqStatus.get(key);
      if (!status || ['completed', 'cancelled'].includes(status)) {
        continue;
      }
      const bound =
        plannedEndByTask.get(key) ??
        live.find((item) => item.taskId === key)?.endAt ??
        null;
      if (bound && (!minStartAt || bound > minStartAt)) {
        minStartAt = bound;
      }
    }
    const originalStart = new Date(booking.startAt);
    const originalEnd = new Date(booking.endAt);
    const keepFutureSlot = originalStart.getTime() >= now.getTime() - 60000;
    const slot = findMatchingAssignmentSlot(task, searchContext, {
      now,
      technicianIds: booking.technicianIds,
      bayId: booking.bayId,
      minStartAt:
        keepFutureSlot && minStartAt && minStartAt > originalStart
          ? minStartAt
          : keepFutureSlot
            ? originalStart
            : minStartAt,
    });
    if (!slot) {
      throw new AppError(
        'WORK_ORDER_RESCHEDULE_FAILED',
        `No future slot is available for ${task.code}`,
        409,
        [
          `Task ${task.code} (${task.title}) has no free future slot inside its window with its current team and bay`,
        ],
      );
    }
    plannedEndByTask.set(booking.taskId, slot.endAt);
    context.bookings.push({
      taskId: booking.taskId,
      startAt: slot.startAt,
      endAt: slot.endAt,
      technicianIds: slot.technicianIds,
      bayId: slot.bayId,
    });
    if (
      slot.startAt.getTime() !== originalStart.getTime() ||
      slot.endAt.getTime() !== originalEnd.getTime()
    ) {
      moves.push({
        scheduleId: booking.scheduleId,
        taskId: booking.taskId,
        code: task.code,
        title: task.title,
        previousStartAt: originalStart,
        previousEndAt: originalEnd,
        startAt: slot.startAt,
        endAt: slot.endAt,
      });
    }
  }

  const result = () => ({
    workOrderId: String(workOrder._id),
    code: workOrder.code,
    count: moves.length,
    preview,
    moved: moves.map((move) => ({
      taskId: move.taskId,
      code: move.code,
      title: move.title,
      previousStartAt: move.previousStartAt,
      previousEndAt: move.previousEndAt,
      startAt: move.startAt,
      endAt: move.endAt,
    })),
  });

  if (expectedPlan !== null && planSignature(expectedPlan) !== planSignature(moves)) {
    throw new AppError(
      'STALE_RESCHEDULE_PLAN',
      'This reschedule plan has changed; review the new timings and approve again',
      409,
    );
  }

  if (preview) {
    return result();
  }

  const movesByTask = new Map(moves.map((move) => [move.taskId, move]));
  await withTransaction(async (session) => {
    const schedulesToSave = new Map();
    const applied = [];
    for (const approved of approvedSchedules) {
      const schedule = await Schedule.findById(approved._id).session(session);
      if (!schedule || schedule.status !== 'approved') {
        continue;
      }
      let changed = false;
      schedule.assignments.forEach((assignment, index) => {
        const taskId = String(assignment.taskId);
        const canonical = canonicalByTask.get(taskId);
        if (!canonical || !reschedulableTaskIds.has(taskId) || assignment.status !== 'approved') {
          return;
        }
        const isCanonical =
          String(schedule._id) === canonical.scheduleId && index === canonical.assignmentIndex;
        if (!isCanonical) {
          assignment.status = 'superseded';
          changed = true;
          return;
        }
        const move = movesByTask.get(taskId);
        if (!move) {
          return;
        }
        const previousStartAt = assignment.startAt;
        const previousEndAt = assignment.endAt;
        assignment.startAt = move.startAt;
        assignment.endAt = move.endAt;
        changed = true;
        applied.push({
          ...move,
          schedule,
          assignment,
          previousStartAt,
          previousEndAt,
        });
      });
      if (!changed) {
        continue;
      }
      if (!schedule.assignments.some((assignment) => assignment.status === 'approved')) {
        schedule.status = 'superseded';
      }
      schedulesToSave.set(String(schedule._id), schedule);
    }

    // Save every changed assignment before revalidating so tasks in the same
    // schedule are judged together, not one-by-one against old expired slots.
    for (const schedule of schedulesToSave.values()) {
      await schedule.save({ session });
    }
    const movedTaskIds = moves.map((move) => move.taskId);
    for (const schedule of schedulesToSave.values()) {
      if (schedule.status !== 'approved') {
        continue;
      }
      const conflicts = await revalidateSchedule(schedule, session, {
        onlyTaskIds: movedTaskIds,
      });
      if (conflicts.length > 0) {
        throw new AppError(
          'REVALIDATION_FAILED',
          'The new time does not satisfy current constraints',
          409,
          conflicts,
        );
      }
    }
    for (const schedule of schedulesToSave.values()) {
      schedule.version += 1;
      await schedule.save({ session });
    }

    for (const item of applied) {
      const task = taskById.get(item.taskId);
      await recordAudit({
        actor,
        action: 'schedule.reschedule',
        entityType: 'schedule',
        entityId: item.schedule.id,
        metadata: {
          taskId: item.taskId,
          previousStartAt: item.previousStartAt,
          previousEndAt: item.previousEndAt,
          startAt: item.startAt,
          endAt: item.endAt,
        },
        request,
        session,
      });
      await recordWorkOrderActivity({
        workOrderId: task.workOrderId,
        action: 'schedule.rescheduled',
        taskCode: task.code,
        metadata: {
          taskId: String(task._id),
          code: task.code,
          scheduleId: item.schedule.id,
          previousStartAt: item.previousStartAt,
          previousEndAt: item.previousEndAt,
          startAt: item.startAt,
          endAt: item.endAt,
        },
        actor,
        request,
        session,
      });
      if (
        item.schedule.status === 'approved' &&
        item.assignment.status === 'approved' &&
        item.assignment.technicianIds?.length
      ) {
        await notifyBookingChange({
          technicianIds: item.assignment.technicianIds.map(String),
          kind: 'moved',
          taskId: task._id,
          taskCode: task.code,
          taskTitle: task.title,
          workOrderId: task.workOrderId,
          workOrderCode: workOrder.code,
          startAt: item.startAt,
          endAt: item.endAt,
          session,
        });
      }
    }
    if (applied.length) {
      await syncWorkOrderStatusesForTasks(
        applied.map((item) => item.taskId),
        session,
      );
    }
  });

  return result();
}

export async function createManualAssignment(input, actor, request) {
  const task = await Task.findById(input.taskId).populate('workOrderId', 'code title status');
  if (!task) {
    throw new AppError('TASK_NOT_FOUND', 'The requested task does not exist', 404);
  }
  if (['completed', 'cancelled'].includes(task.status)) {
    throw new AppError('TASK_CLOSED', 'A completed or cancelled task cannot be scheduled', 400);
  }
  if (!ACTIVE_WORK_ORDER_STATUSES.includes(task.workOrderId?.status)) {
    throw new AppError(
      'WORK_ORDER_NOT_OPEN',
      'Open the work order before scheduling its tasks',
      409,
    );
  }
  if (task.status === 'in_progress') {
    throw new AppError('TASK_IN_PROGRESS', 'Work has already started on this task', 409);
  }

  const startAt = new Date(input.startAt);
  const endAt = new Date(input.endAt);
  if (endAt <= startAt) {
    throw new AppError('INVALID_WINDOW', 'The assignment end must be after its start', 400);
  }
  if (startAt < new Date(Date.now() - 60000)) {
    throw new AppError('PAST_SLOT', 'The assignment cannot start in the past', 400);
  }

  const technicianIds = [...new Set((input.technicianIds ?? []).map(String))];
  if (technicianIds.length === 0) {
    throw new AppError('TECHNICIAN_REQUIRED', 'Select at least one technician', 400);
  }
  const technicians = await Resource.find({
    _id: { $in: technicianIds },
    type: 'technician',
    isActive: true,
  });
  if (technicians.length !== technicianIds.length) {
    throw new AppError('TECHNICIAN_NOT_FOUND', 'One or more selected technicians are not active', 404);
  }

  let bay = null;
  if (input.bayId) {
    bay = await Resource.findOne({ _id: input.bayId, type: 'bay', isActive: true });
    if (!bay) {
      throw new AppError('BAY_NOT_FOUND', 'The selected bay is not active', 404);
    }
  }

  const [live, proposed] = await Promise.all([loadLiveAssignments(), loadProposedAssignments()]);
  for (const assignment of [...live, ...proposed]) {
    if (assignment.taskId === String(task.id)) {
      throw new AppError(
        'TASK_ALREADY_ASSIGNED',
        'This task already has an assignment in a proposal or approved schedule',
        409,
      );
    }
  }

  const schedule = await Schedule.create({
    kind: 'manual',
    status: 'proposed',
    assignments: [
      {
        taskId: task.id,
        startAt,
        endAt,
        technicianIds,
        bayId: bay?.id ?? null,
        status: 'proposed',
      },
    ],
    metrics: { manual: true, source: 'manual-calendar' },
    proposedBy: actor?.id ?? null,
  });

  try {
    const approved = await approveSchedule(
      schedule.id,
      { version: schedule.version },
      actor,
      request,
    );
    await recordAudit({
      actor,
      action: 'schedule.manual_assign',
      entityType: 'schedule',
      entityId: schedule.id,
      metadata: {
        taskId: String(task.id),
        technicianIds,
        bayId: bay?.id ?? null,
        startAt,
        endAt,
      },
      request,
    });
    return approved;
  } catch (error) {
    await Schedule.deleteOne({ _id: schedule._id, status: 'proposed' });
    throw error;
  }
}

export async function draftFeasibility(input) {
  const context = await loadAvailabilityContext();
  return evaluateDraftFeasibility(input, context, new Date());
}
