import { AppError } from '../../shared/errors/app-error.js';
import { resourceAvailable } from '../../shared/time/availability.js';
import { escapeRegex } from '../../shared/utils/regex.js';
import { Task } from '../maintenance/model.js';
import { loadLiveAssignments } from '../scheduling/live.js';

import { Resource } from './model.js';

export async function listResources({ type, search, includeInactive } = {}) {
  const filter = {};
  if (!includeInactive) {
    filter.isActive = true;
  }
  if (type) {
    filter.type = type;
  }
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ name: pattern }, { code: pattern }, { qualifications: pattern }];
  }
  return Resource.find(filter).sort({ type: 1, name: 1 }).limit(200);
}

export async function createResource(input) {
  try {
    return await Resource.create(input);
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('RESOURCE_CODE_TAKEN', 'That resource code is already in use', 409);
    }
    throw error;
  }
}

export async function getResource(id) {
  const resource = await Resource.findById(id);
  if (!resource) {
    throw new AppError('RESOURCE_NOT_FOUND', 'The requested resource does not exist', 404);
  }
  return resource;
}

export async function updateResource(id, input) {
  const resource = await getResource(id);
  const candidate = { ...resource.toObject(), ...input };
  const now = new Date();
  const live = (await loadLiveAssignments()).filter((assignment) => assignment.endAt > now);
  const affected = live.filter((assignment) =>
    resource.type === 'technician'
      ? assignment.technicianIds.includes(String(resource._id))
      : assignment.bayId === String(resource._id),
  );

  const details = [];
  if (affected.length) {
    if (input.type && input.type !== resource.type) {
      details.push(
        `Cannot change the resource type while it has ${affected.length} upcoming booking(s)`,
      );
    }
    const taskIds = [...new Set(affected.map((assignment) => assignment.taskId))];
    const tasks = await Task.find({ _id: { $in: taskIds } });
    const taskMap = new Map(tasks.map((task) => [String(task._id), task]));

    if (resource.type === 'technician') {
      const otherTechIds = [
        ...new Set(affected.flatMap((assignment) => assignment.technicianIds)),
      ].filter((technicianId) => technicianId !== String(resource._id));
      const otherTechs = await Resource.find({ _id: { $in: otherTechIds } });
      const otherMap = new Map(otherTechs.map((tech) => [String(tech._id), tech]));
      const candidateMember = { ...candidate, _id: resource._id, id: resource.id };

      for (const assignment of affected) {
        const task = taskMap.get(assignment.taskId);
        if (!task) {
          continue;
        }
        if (!resourceAvailable(assignment.startAt, assignment.endAt, candidate)) {
          details.push(
            `Technician ${candidate.name ?? resource.name} would be unavailable for ${task.code}`,
          );
        }
        const team = assignment.technicianIds
          .map((technicianId) =>
            technicianId === String(resource._id)
              ? candidateMember
              : otherMap.get(technicianId),
          )
          .filter(Boolean);
        const slots = [];
        for (const requirement of task.qualificationRequirements ?? []) {
          for (let index = 0; index < requirement.count; index += 1) {
            slots.push(requirement.qualification);
          }
        }
        const used = new Set();
        for (const qualification of slots) {
          const match = team.find(
            (member) =>
              !used.has(String(member._id ?? member.id)) &&
              (member.qualifications ?? []).includes(qualification),
          );
          if (match) {
            used.add(String(match._id ?? match.id));
          } else {
            details.push(
              `The team no longer covers the ${qualification} requirement for ${task.code}`,
            );
          }
        }
      }
    } else {
      for (const assignment of affected) {
        if (!resourceAvailable(assignment.startAt, assignment.endAt, candidate)) {
          const task = taskMap.get(assignment.taskId);
          details.push(
            `Bay ${candidate.name ?? resource.name} would be unavailable for ${task?.code ?? assignment.taskId}`,
          );
        }
      }
    }
  }

  if (details.length) {
    throw new AppError(
      'RESOURCE_BOOKING_CONFLICT',
      'This change conflicts with upcoming bookings',
      409,
      [...new Set(details)],
    );
  }

  Object.assign(resource, input);
  await resource.save();
  return resource;
}

export async function deactivateResource(id) {
  const resource = await getResource(id);
  const now = new Date();
  const live = await loadLiveAssignments();
  const upcoming = live.some(
    (assignment) =>
      assignment.endAt > now &&
      (assignment.technicianIds.includes(String(resource._id)) ||
        assignment.bayId === String(resource._id)),
  );
  if (upcoming) {
    throw new AppError(
      'RESOURCE_BOOKED',
      'This resource still has upcoming bookings; reschedule or cancel them first',
      409,
    );
  }
  resource.isActive = false;
  await resource.save();
  return resource;
}

export async function listQualifications() {
  const values = await Resource.distinct('qualifications', { type: 'technician' });
  return [...new Set(values)].sort();
}

export async function loadAvailabilityContext() {
  const [resources, live] = await Promise.all([
    Resource.find({ isActive: true }),
    loadLiveAssignments(),
  ]);
  const bookings = live.map((assignment) => ({
    taskCode: assignment.taskCode ?? 'Task',
    workOrderCode: assignment.workOrderCode ?? null,
    startAt: assignment.startAt,
    endAt: assignment.endAt,
    technicianIds: assignment.technicianIds,
    bayId: assignment.bayId,
  }));

  return { resources, bookings };
}

export function availabilityFromContext(
  { resources, bookings },
  { startAt, endAt, qualification, type } = {},
) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  return resources
    .filter((resource) => !type || resource.type === type)
    .filter(
      (resource) =>
        resource.type !== 'technician' ||
        !qualification ||
        (resource.qualifications ?? []).includes(qualification),
    )
    .map((resource) => {
      const overlapping = bookings.filter(
        (booking) =>
          booking.startAt < end &&
          start < booking.endAt &&
          (resource.type === 'technician'
            ? booking.technicianIds.includes(String(resource._id))
            : booking.bayId === String(resource._id)),
      );
      const withinHours = resourceAvailable(start, end, resource);
      const available = withinHours && overlapping.length === 0;
      return {
        ...resource.toJSON(),
        available,
        availabilityReason: !withinHours
          ? 'Outside working hours or unavailable'
          : overlapping.length
            ? 'Booked'
            : 'Available',
        bookedBy: overlapping,
      };
    })
    .sort(
      (left, right) =>
        Number(right.available) - Number(left.available) ||
        left.name.localeCompare(right.name),
    );
}

export async function listAvailability(params = {}) {
  const context = await loadAvailabilityContext();
  return availabilityFromContext(context, params);
}

export async function resourceBookings(id, { from, to } = {}) {
  const resource = await Resource.findById(id);
  if (!resource) {
    throw new AppError('RESOURCE_NOT_FOUND', 'The requested resource does not exist', 404);
  }

  const start = from ? new Date(from) : new Date();
  const end = to ? new Date(to) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const live = await loadLiveAssignments();
  const bookings = [];
  for (const assignment of live) {
    const belongs =
      resource.type === 'technician'
        ? assignment.technicianIds.includes(String(resource._id))
        : assignment.bayId === String(resource._id);
    if (!belongs) {
      continue;
    }
    if (!(assignment.startAt < end && start < assignment.endAt)) {
      continue;
    }
    bookings.push({
      taskCode: assignment.taskCode ?? 'Task',
      taskTitle: assignment.taskTitle ?? '',
      workOrderCode: assignment.workOrderCode ?? null,
      startAt: assignment.startAt,
      endAt: assignment.endAt,
      scheduleId: assignment.scheduleId,
    });
  }
  bookings.sort((left, right) => left.startAt - right.startAt);

  return {
    ...resource.toJSON(),
    from: start,
    to: end,
    bookings,
  };
}
