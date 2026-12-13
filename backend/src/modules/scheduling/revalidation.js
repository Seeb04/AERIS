import { Resource } from '../resources/model.js';
import { Task } from '../maintenance/model.js';
import { Part } from '../inventory/model.js';
import { resourceAvailable } from '../../shared/time/availability.js';

import { Schedule } from './model.js';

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

export async function revalidateSchedule(schedule, session) {
  const conflicts = [];
  const assignments = schedule.assignments;
  const taskIds = assignments.map((assignment) => assignment.taskId);
  const tasks = await Task.find({ _id: { $in: taskIds } }).session(session);
  const taskMap = new Map(tasks.map((task) => [String(task._id), task]));

  const technicianIds = [
    ...new Set(assignments.flatMap((assignment) => assignment.technicianIds.map(String))),
  ];
  const bayIds = [
    ...new Set(assignments.filter((a) => a.bayId).map((a) => String(a.bayId))),
  ];
  const [technicians, bays] = await Promise.all([
    Resource.find({ _id: { $in: technicianIds } }).session(session),
    Resource.find({ _id: { $in: bayIds } }).session(session),
  ]);
  const technicianMap = new Map(technicians.map((item) => [String(item._id), item]));
  const bayMap = new Map(bays.map((item) => [String(item._id), item]));

  for (const assignment of assignments) {
    const task = taskMap.get(String(assignment.taskId));
    if (!task) {
      conflicts.push(`Task ${assignment.taskId} no longer exists`);
      continue;
    }
    if (['completed', 'cancelled'].includes(task.status)) {
      conflicts.push(`Task ${task.code} is ${task.status} and cannot be scheduled`);
      continue;
    }
    if (assignment.endAt <= assignment.startAt) {
      conflicts.push(`Task ${task.code} has an invalid time range`);
      continue;
    }

    const slots = [];
    for (const requirement of task.qualificationRequirements ?? []) {
      for (let index = 0; index < requirement.count; index += 1) {
        slots.push(requirement.qualification);
      }
    }

    const team = assignment.technicianIds.map((id) => technicianMap.get(String(id)));
    if (team.some((member) => !member)) {
      conflicts.push(`Task ${task.code} references a technician that no longer exists`);
    }
    if (new Set(assignment.technicianIds.map(String)).size !== assignment.technicianIds.length) {
      conflicts.push(`Task ${task.code} assigns the same technician twice`);
    }

    const used = new Set();
    for (const qualification of slots) {
      const match = team.find(
        (member) =>
          member &&
          !used.has(String(member._id)) &&
          (member.qualifications ?? []).includes(qualification),
      );
      if (!match) {
        conflicts.push(`Task ${task.code} lacks a ${qualification}-qualified technician`);
      } else {
        used.add(String(match._id));
      }
    }

    for (const member of team) {
      if (
        member &&
        !resourceAvailable(assignment.startAt, assignment.endAt, member)
      ) {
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

  for (let left = 0; left < assignments.length; left += 1) {
    for (let right = left + 1; right < assignments.length; right += 1) {
      const a = assignments[left];
      const b = assignments[right];
      if (!overlaps(a, b)) {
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

  const excluded = [schedule._id];
  if (schedule.baseScheduleId) {
    excluded.push(schedule.baseScheduleId);
  }
  const otherApproved = await Schedule.find({
    status: 'approved',
    _id: { $nin: excluded },
  }).session(session);

  const approvedAssignments = [];
  for (const other of otherApproved) {
    for (const assignment of other.assignments) {
      approvedAssignments.push(assignment);
      for (const proposed of assignments) {
        if (!overlaps(proposed, assignment)) {
          continue;
        }
        if (sharesTechnician(proposed, assignment)) {
          conflicts.push('A technician is already booked by another approved schedule');
        }
        if (sharesBay(proposed, assignment)) {
          conflicts.push('A bay is already booked by another approved schedule');
        }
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

  for (const assignment of assignments) {
    const task = taskMap.get(String(assignment.taskId));
    if (!task) {
      continue;
    }
    for (const prerequisiteId of task.prerequisites ?? []) {
      const prerequisiteTask = prerequisiteMap.get(String(prerequisiteId));
      if (prerequisiteTask && ['completed', 'cancelled'].includes(prerequisiteTask.status)) {
        continue;
      }
      const prerequisiteAssignment =
        assignments.find((item) => String(item.taskId) === String(prerequisiteId)) ??
        approvedAssignments.find((item) => String(item.taskId) === String(prerequisiteId));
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
  for (const assignment of assignments) {
    const task = taskMap.get(String(assignment.taskId));
    if (!task) {
      continue;
    }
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
