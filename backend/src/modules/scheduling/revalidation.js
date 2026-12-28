import { resourceAvailable } from '../../shared/time/availability.js';
import { Part } from '../inventory/model.js';
import { Task } from '../maintenance/model.js';
import { Resource } from '../resources/model.js';

import { loadLiveAssignments } from './live.js';
import { Schedule } from './model.js';

// In-progress and closed tasks are owned by their live booking or by the job itself;
// approving another schedule must neither re-check nor re-book them.
const IMMUTABLE_TASK_STATUSES = new Set(['in_progress', 'completed', 'cancelled']);

function overlaps(a, b) {
  return a.startAt < b.endAt && b.startAt < a.endAt;
}

function sharesTechnician(a, b) {
  const right = new Set((b.technicianIds ?? []).map(String));
  return (a.technicianIds ?? []).some((id) => right.has(String(id)));
}

function sharesBay(a, b) {
  return a.bayId && b.bayId && String(a.bayId) === String(b.bayId);
}

// R6: an assignment must last exactly the task duration, sit inside the requested
// window and start in the future.
export function assertAssignmentFitsTask(task, startAt, endAt, now = new Date()) {
  const conflicts = [];
  const start = startAt instanceof Date ? startAt : new Date(startAt);
  const end = endAt instanceof Date ? endAt : new Date(endAt);
  const minutes = Math.round((end - start) / 60000);
  if (end - start !== task.durationMinutes * 60000) {
    conflicts.push(
      `Task ${task.code} is booked for ${minutes} minutes but its duration is ${task.durationMinutes} minutes`,
    );
  }
  if (
    task.windowStart &&
    task.windowEnd &&
    (start < new Date(task.windowStart) || end > new Date(task.windowEnd))
  ) {
    conflicts.push(`Task ${task.code} is booked outside its requested window`);
  }
  if (start < new Date(now.getTime() - 60000) || end <= now) {
    conflicts.push(`Task ${task.code} is booked in the past`);
  }
  return conflicts;
}

function sameAssignment(a, b) {
  if (!b) {
    return false;
  }
  const technicians = (value) => (value ?? []).map(String).sort().join(',');
  return (
    new Date(a.startAt).getTime() === new Date(b.startAt).getTime() &&
    new Date(a.endAt).getTime() === new Date(b.endAt).getTime() &&
    technicians(a.technicianIds) === technicians(b.technicianIds) &&
    String(a.bayId ?? '') === String(b.bayId ?? '')
  );
}

function teamMeetsSlots(team, slots) {
  const used = new Set();
  function place(index) {
    if (index === slots.length) {
      return true;
    }
    for (let memberIndex = 0; memberIndex < team.length; memberIndex += 1) {
      const member = team[memberIndex];
      if (!member || used.has(memberIndex)) {
        continue;
      }
      if (!(member.qualifications ?? []).includes(slots[index])) {
        continue;
      }
      used.add(memberIndex);
      if (place(index + 1)) {
        return true;
      }
      used.delete(memberIndex);
    }
    return false;
  }
  return place(0);
}

export async function revalidateSchedule(schedule, session, options = {}) {
  const conflicts = [];
  const now = options.now ? new Date(options.now) : new Date();
  const assignments = (schedule.assignments ?? []).filter(
    (assignment) => assignment.status !== 'superseded',
  );
  const onlyTaskIds = options.onlyTaskIds
    ? new Set([...options.onlyTaskIds].map(String))
    : null;

  let unchangedTaskIds = options.unchangedTaskIds
    ? new Set([...options.unchangedTaskIds].map(String))
    : null;
  if (!unchangedTaskIds && schedule.kind === 'repair' && schedule.baseScheduleId) {
    const base = await Schedule.findById(
      schedule.baseScheduleId?._id ?? schedule.baseScheduleId,
    ).session(session);
    unchangedTaskIds = new Set();
    if (base) {
      const baseMap = new Map(
        base.assignments.map((assignment) => [String(assignment.taskId), assignment]),
      );
      for (const assignment of assignments) {
        if (sameAssignment(assignment, baseMap.get(String(assignment.taskId)))) {
          unchangedTaskIds.add(String(assignment.taskId));
        }
      }
    }
  }
  const taskIds = assignments.map((assignment) => assignment.taskId);
  const tasks = await Task.find({ _id: { $in: taskIds } }).session(session);
  const taskMap = new Map(tasks.map((task) => [String(task._id), task]));

  const managed = [];
  for (const assignment of assignments) {
    const taskId = String(assignment.taskId);
    const task = taskMap.get(taskId);
    if (!task) {
      if (!onlyTaskIds || onlyTaskIds.has(taskId)) {
        conflicts.push(`Task ${assignment.taskId} no longer exists`);
      }
      continue;
    }
    if (onlyTaskIds && !onlyTaskIds.has(taskId)) {
      continue;
    }
    if (IMMUTABLE_TASK_STATUSES.has(task.status)) {
      continue;
    }
    if (assignment.endAt <= assignment.startAt) {
      conflicts.push(`Task ${task.code} has an invalid time range`);
      continue;
    }
    if (!unchangedTaskIds?.has(String(assignment.taskId))) {
      conflicts.push(...assertAssignmentFitsTask(task, assignment.startAt, assignment.endAt, now));
    }
    managed.push(assignment);
  }

  const technicianIds = [
    ...new Set(managed.flatMap((assignment) => (assignment.technicianIds ?? []).map(String))),
  ];
  const bayIds = [
    ...new Set(managed.filter((a) => a.bayId).map((a) => String(a.bayId))),
  ];
  const [technicians, bays] = await Promise.all([
    Resource.find({ _id: { $in: technicianIds } }).session(session),
    Resource.find({ _id: { $in: bayIds } }).session(session),
  ]);
  const technicianMap = new Map(technicians.map((item) => [String(item._id), item]));
  const bayMap = new Map(bays.map((item) => [String(item._id), item]));

  for (const assignment of managed) {
    const task = taskMap.get(String(assignment.taskId));

    const slots = [];
    for (const requirement of task.qualificationRequirements ?? []) {
      for (let index = 0; index < requirement.count; index += 1) {
        slots.push(requirement.qualification);
      }
    }

    const team = (assignment.technicianIds ?? []).map((id) => technicianMap.get(String(id)));
    if (team.some((member) => !member)) {
      conflicts.push(`Task ${task.code} references a technician that no longer exists`);
    }
    if (new Set((assignment.technicianIds ?? []).map(String)).size !== (assignment.technicianIds ?? []).length) {
      conflicts.push(`Task ${task.code} assigns the same technician twice`);
    }

    if (!teamMeetsSlots(team, slots)) {
      const missing = [
        ...new Set(
          slots.filter(
            (qualification) =>
              !team.some(
                (member) =>
                  member && (member.qualifications ?? []).includes(qualification),
              ),
          ),
        ),
      ];
      if (missing.length) {
        for (const qualification of missing) {
          conflicts.push(`Task ${task.code} lacks a ${qualification}-qualified technician`);
        }
      } else {
        conflicts.push(
          `Task ${task.code} does not have enough qualified technicians for its slots`,
        );
      }
    }

    for (const member of team) {
      if (member && !resourceAvailable(assignment.startAt, assignment.endAt, member)) {
        conflicts.push(
          `Technician ${member.name} is unavailable for ${task.code} at that time`,
        );
      }
    }

    if (task.bayRequired && !assignment.bayId) {
      conflicts.push(`Task ${task.code} requires a bay but none is assigned`);
    }
    if (assignment.bayId) {
      const bay = bayMap.get(String(assignment.bayId));
      if (!bay) {
        conflicts.push(`Task ${task.code} references a bay that no longer exists`);
      } else if (!resourceAvailable(assignment.startAt, assignment.endAt, bay)) {
        conflicts.push(`Bay ${bay.name} is unavailable for ${task.code} at that time`);
      }
    }
  }

  if (onlyTaskIds) {
    for (const changed of managed) {
      for (const other of assignments) {
        if (
          other === changed ||
          String(other.taskId) === String(changed.taskId) ||
          !overlaps(changed, other)
        ) {
          continue;
        }
        if (sharesTechnician(changed, other)) {
          conflicts.push('Two tasks in this schedule assign the same technician at once');
        }
        if (sharesBay(changed, other)) {
          conflicts.push('Two tasks in this schedule use the same bay at once');
        }
      }
    }
  } else {
    for (let left = 0; left < managed.length; left += 1) {
      for (let right = left + 1; right < managed.length; right += 1) {
        const a = managed[left];
        const b = managed[right];
        if (String(a.taskId) === String(b.taskId) || !overlaps(a, b)) {
          continue;
        }
        if (sharesTechnician(a, b)) {
          conflicts.push('Two tasks in this schedule assign the same technician at once');
        }
        if (sharesBay(a, b)) {
          conflicts.push('Two tasks in this schedule use the same bay at once');
        }
      }
    }
  }

  const excluded = new Set([String(schedule._id)]);
  if (schedule.baseScheduleId) {
    excluded.add(String(schedule.baseScheduleId?._id ?? schedule.baseScheduleId));
  }
  const live = (await loadLiveAssignments({ session })).filter(
    (item) => !excluded.has(item.scheduleId),
  );

  for (const proposed of managed) {
    for (const booking of live) {
      if (booking.taskId === String(proposed.taskId)) {
        continue;
      }
      if (!overlaps(proposed, booking)) {
        continue;
      }
      if (sharesTechnician(proposed, booking)) {
        conflicts.push('A technician is already booked by another approved schedule');
      }
      if (sharesBay(proposed, booking)) {
        conflicts.push('A bay is already booked by another approved schedule');
      }
    }
  }

  const prerequisiteIds = [
    ...new Set(tasks.flatMap((task) => (task.prerequisites ?? []).map(String))),
  ];
  const prerequisiteTasks = await Task.find({ _id: { $in: prerequisiteIds } }).session(
    session,
  );
  const prerequisiteMap = new Map(
    prerequisiteTasks.map((task) => [String(task._id), task]),
  );

  for (const assignment of managed) {
    const task = taskMap.get(String(assignment.taskId));
    for (const prerequisiteId of task.prerequisites ?? []) {
      const prerequisiteTask = prerequisiteMap.get(String(prerequisiteId));
      if (prerequisiteTask && ['completed', 'cancelled'].includes(prerequisiteTask.status)) {
        continue;
      }
      const prerequisiteAssignment =
        managed.find((item) => String(item.taskId) === String(prerequisiteId)) ??
        assignments.find((item) => String(item.taskId) === String(prerequisiteId)) ??
        live.find((item) => item.taskId === String(prerequisiteId));
      if (!prerequisiteAssignment) {
        conflicts.push(`Prerequisite ${prerequisiteId} is not scheduled`);
        continue;
      }
      if (prerequisiteAssignment.endAt > assignment.startAt) {
        conflicts.push(`Task ${task.code} starts before its prerequisite finishes`);
      }
    }
  }

  const required = new Map();
  const reservedInSchedule = new Map();
  for (const assignment of managed) {
    const task = taskMap.get(String(assignment.taskId));
    for (const requirement of task.parts ?? []) {
      const partId = String(requirement.partId);
      const remaining = Math.max(
        0,
        requirement.requiredQty - requirement.reservedQty - requirement.issuedQty,
      );
      required.set(partId, (required.get(partId) ?? 0) + remaining);
      reservedInSchedule.set(
        partId,
        (reservedInSchedule.get(partId) ?? 0) + requirement.reservedQty,
      );
    }
  }

  if (required.size) {
    const parts = await Part.find({ _id: { $in: [...required.keys()] } }).session(session);
    const partMap = new Map(parts.map((part) => [String(part._id), part]));
    for (const [partId, quantity] of required) {
      if (quantity === 0) {
        continue;
      }
      const part = partMap.get(partId);
      if (!part) {
        conflicts.push(`Part ${partId} no longer exists`);
        continue;
      }
      const available =
        part.onHandQty - part.reservedQty + (reservedInSchedule.get(partId) ?? 0);
      if (quantity > available) {
        conflicts.push(
          `Part ${part.sku} needs ${quantity} unit(s) but only ${Math.max(available, 0)} are available`,
        );
      }
    }
  }

  return [...new Set(conflicts)];
}
