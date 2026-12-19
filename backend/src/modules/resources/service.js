import { AppError } from '../../shared/errors/app-error.js';
import { resourceAvailable } from '../../shared/time/availability.js';
import { escapeRegex } from '../../shared/utils/regex.js';
import { WorkOrder } from '../maintenance/model.js';
import { Schedule } from '../scheduling/model.js';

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
  Object.assign(resource, input);
  await resource.save();
  return resource;
}

export async function deactivateResource(id) {
  const resource = await getResource(id);
  const upcoming = await Schedule.exists({
    status: { $in: ['approved', 'proposed'] },
    assignments: {
      $elemMatch: {
        endAt: { $gt: new Date() },
        $or: [{ technicianIds: resource._id }, { bayId: resource._id }],
      },
    },
  });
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
  const [resources, schedules] = await Promise.all([
    Resource.find({ isActive: true }),
    Schedule.find({ status: 'approved' }).populate(
      'assignments.taskId',
      'code title workOrderId',
    ),
  ]);
  const workOrderIds = [
    ...new Set(
      schedules.flatMap((schedule) =>
        schedule.assignments
          .map((assignment) => assignment.taskId?.workOrderId)
          .filter(Boolean)
          .map(String),
      ),
    ),
  ];
  const workOrders = await WorkOrder.find({ _id: { $in: workOrderIds } }).select('code');
  const workOrderMap = new Map(workOrders.map((order) => [String(order._id), order.code]));

  const bookings = schedules.flatMap((schedule) =>
    schedule.assignments.map((assignment) => ({
      taskCode: assignment.taskId?.code ?? 'Task',
      workOrderCode: assignment.taskId?.workOrderId
        ? workOrderMap.get(String(assignment.taskId.workOrderId)) ?? null
        : null,
      startAt: assignment.startAt,
      endAt: assignment.endAt,
      technicianIds: (assignment.technicianIds ?? []).map(String),
      bayId: assignment.bayId ? String(assignment.bayId) : null,
    })),
  );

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

  const schedules = await Schedule.find({ status: 'approved' }).populate(
    'assignments.taskId',
    'code title workOrderId',
  );
  const workOrderIds = [
    ...new Set(
      schedules.flatMap((schedule) =>
        schedule.assignments
          .map((assignment) => assignment.taskId?.workOrderId)
          .filter(Boolean)
          .map(String),
      ),
    ),
  ];
  const workOrders = await WorkOrder.find({ _id: { $in: workOrderIds } }).select('code');
  const workOrderMap = new Map(workOrders.map((order) => [String(order._id), order.code]));

  const bookings = [];
  for (const schedule of schedules) {
    for (const assignment of schedule.assignments) {
      const belongs =
        resource.type === 'technician'
          ? (assignment.technicianIds ?? []).some(
              (technicianId) => String(technicianId) === String(resource._id),
            )
          : String(assignment.bayId ?? '') === String(resource._id);
      if (!belongs) {
        continue;
      }
      if (!(assignment.startAt < end && start < assignment.endAt)) {
        continue;
      }
      bookings.push({
        taskCode: assignment.taskId?.code ?? 'Task',
        taskTitle: assignment.taskId?.title ?? '',
        workOrderCode: assignment.taskId?.workOrderId
          ? workOrderMap.get(String(assignment.taskId.workOrderId)) ?? null
          : null,
        startAt: assignment.startAt,
        endAt: assignment.endAt,
        scheduleId: schedule.id,
      });
    }
  }
  bookings.sort((left, right) => left.startAt - right.startAt);

  return {
    ...resource.toJSON(),
    from: start,
    to: end,
    bookings,
  };
}
