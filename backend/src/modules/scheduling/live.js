// Side-effect import: registers the Task model needed by populate('assignments.taskId').
import { Task } from '../maintenance/model.js';

import { Schedule } from './model.js';

void Task;

export const LIVE_TASK_EXCLUDED = new Set(['completed', 'cancelled']);

function assignmentView(schedule, assignment) {
  const task = assignment.taskId;
  if (!task || !task._id) {
    return null;
  }
  if (LIVE_TASK_EXCLUDED.has(task.status)) {
    return null;
  }
  const workOrder = task.workOrderId && typeof task.workOrderId === 'object' ? task.workOrderId : null;
  return {
    scheduleId: schedule.id,
    scheduleKind: schedule.kind,
    taskId: String(task._id),
    taskCode: task.code ?? null,
    taskTitle: task.title ?? null,
    workOrderId: workOrder ? String(workOrder._id) : task.workOrderId ? String(task.workOrderId) : null,
    workOrderCode: workOrder?.code ?? null,
    startAt: assignment.startAt,
    endAt: assignment.endAt,
    technicianIds: (assignment.technicianIds ?? []).map(String),
    bayId: assignment.bayId ? String(assignment.bayId) : null,
  };
}

async function loadAssignments(scheduleStatus, assignmentStatuses, { session } = {}) {
  const query = Schedule.find({ status: scheduleStatus }).populate({
    path: 'assignments.taskId',
    select: 'code title status workOrderId',
    populate: { path: 'workOrderId', select: 'code' },
  });
  if (session) {
    query.session(session);
  }
  const schedules = await query;
  const result = [];
  for (const schedule of schedules) {
    for (const assignment of schedule.assignments) {
      if (!assignmentStatuses.includes(assignment.status)) {
        continue;
      }
      const view = assignmentView(schedule, assignment);
      if (view) {
        result.push(view);
      }
    }
  }
  return result;
}

export async function loadLiveAssignments(options = {}) {
  return loadAssignments('approved', ['approved'], options);
}

export async function loadProposedAssignments(options = {}) {
  return loadAssignments('proposed', ['proposed'], options);
}

export async function hasLiveAssignment(taskId, options = {}) {
  const live = await loadLiveAssignments(options);
  return live.some((item) => item.taskId === String(taskId));
}
