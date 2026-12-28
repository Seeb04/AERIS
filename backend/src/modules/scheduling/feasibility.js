import { resourceAvailable } from '../../shared/time/availability.js';
import { Part } from '../inventory/model.js';
import { Task } from '../maintenance/model.js';

const DAY = 24 * 60 * 60 * 1000;
const SLOT_MINUTES = 30;
const MAX_WINDOW_DAYS = 14;

export function roundUpToSlot(date, slotMinutes = SLOT_MINUTES) {
  const step = slotMinutes * 60 * 1000;
  return new Date(Math.ceil(date.getTime() / step) * step);
}

export async function loadPartStock(partIds = []) {
  const ids = [...new Set(partIds.filter(Boolean).map(String))];
  if (!ids.length) {
    return new Map();
  }
  const parts = await Part.find({ _id: { $in: ids } });
  return new Map(parts.map((part) => [String(part._id), part]));
}

export async function withPartStock(context, tasks = []) {
  const ids = [];
  for (const task of tasks) {
    for (const requirement of task.parts ?? []) {
      ids.push(requirement.partId?._id ?? requirement.partId);
    }
  }
  return { ...context, partStock: await loadPartStock(ids) };
}

function flattenSlots(requirements = []) {
  const slots = [];
  for (const requirement of requirements) {
    for (let index = 0; index < (requirement.count ?? 1); index += 1) {
      slots.push(requirement.qualification);
    }
  }
  return slots;
}

function teamFor(availableTechs, slots) {
  if (!slots.length) {
    return [];
  }
  const used = new Set();
  const chosen = [];

  function place(index) {
    if (index === slots.length) {
      return true;
    }
    const qualification = slots[index];
    for (const tech of availableTechs) {
      if (used.has(tech.id) || !(tech.qualifications ?? []).includes(qualification)) {
        continue;
      }
      used.add(tech.id);
      chosen.push(tech);
      if (place(index + 1)) {
        return true;
      }
      used.delete(tech.id);
      chosen.pop();
    }
    return false;
  }

  return place(0) ? [...chosen] : null;
}

function availableResources(context, type, start, end) {
  const startMs = start.getTime();
  const endMs = end.getTime();
  return context.resources.filter((resource) => {
    if (resource.type !== type) {
      return false;
    }
    if (!resourceAvailable(start, end, resource)) {
      return false;
    }
    return !context.bookings.some((booking) => {
      const overlaps =
        booking.startAt.getTime() < endMs && startMs < booking.endAt.getTime();
      if (!overlaps) {
        return false;
      }
      return type === 'technician'
        ? booking.technicianIds.includes(String(resource._id))
        : booking.bayId === String(resource._id);
    });
  });
}

function assessParts(requirements = [], partStock) {
  return requirements.map((requirement) => {
    const embedded =
      requirement.partId && typeof requirement.partId === 'object' ? requirement.partId : null;
    const partId = String(embedded?._id ?? requirement.partId ?? '');
    const doc = partStock?.get(partId) ?? null;
    const onHandQty = doc?.onHandQty ?? embedded?.onHandQty ?? 0;
    const reservedQty = doc?.reservedQty ?? embedded?.reservedQty ?? 0;
    const requiredQty = requirement.requiredQty ?? requirement.quantity ?? 0;
    const ownReserved = requirement.reservedQty ?? 0;
    const issuedQty = requirement.issuedQty ?? 0;
    const remainingQty = Math.max(0, requiredQty - ownReserved - issuedQty);
    const availableQty = Math.max(0, onHandQty - reservedQty + ownReserved);
    const exists = Boolean(doc || embedded);
    return {
      partId,
      sku: doc?.sku ?? embedded?.sku ?? null,
      requiredQty,
      remainingQty,
      onHandQty,
      reservedQty,
      availableQty,
      exists,
      sufficient: exists && remainingQty <= availableQty,
    };
  });
}

function partConflictReason(row) {
  if (!row.exists) {
    return `Part ${row.partId} no longer exists`;
  }
  return `Insufficient stock for part ${row.sku ?? row.partId}: needs ${row.remainingQty}, ${row.availableQty} available`;
}

function staffingReason(slots, technicians) {
  const unique = [...new Set(slots)];
  const missing = unique.filter(
    (qualification) =>
      !technicians.some((tech) => (tech.qualifications ?? []).includes(qualification)),
  );
  if (missing.length) {
    return `No technician holds the ${missing.join(', ')} qualification`;
  }
  const short = [];
  for (const qualification of unique) {
    const need = slots.filter((slot) => slot === qualification).length;
    const have = technicians.filter((tech) =>
      (tech.qualifications ?? []).includes(qualification),
    ).length;
    if (have < need) {
      short.push(`${qualification}: ${have} of ${need} qualified technicians exist`);
    }
  }
  if (short.length) {
    return `Not enough qualified technicians (${short.join('; ')})`;
  }
  return `No ${unique.join('/')} technician is available inside the requested window`;
}

function candidateStarts(windowStart, windowEnd, durationMs, now) {
  const step = SLOT_MINUTES * 60 * 1000;
  const earliest = Math.max(windowStart.getTime(), roundUpToSlot(now).getTime());
  const latest = windowEnd.getTime() - durationMs;
  const starts = [];
  for (let time = Math.ceil(earliest / step) * step; time <= latest; time += step) {
    starts.push(new Date(time));
  }
  return starts;
}

// Earliest future slot where a task's existing team/bay can stay on the booking.
export function findMatchingAssignmentSlot(task, context, options = {}) {
  const current = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const durationMs = task.durationMinutes * 60000;
  const hasWindow = Boolean(task.windowStart && task.windowEnd);
  const windowStart = hasWindow ? new Date(task.windowStart) : roundUpToSlot(current);
  const windowEnd = hasWindow
    ? new Date(task.windowEnd)
    : new Date(current.getTime() + MAX_WINDOW_DAYS * DAY);
  const minStart = options.minStartAt ? new Date(options.minStartAt) : null;
  const earliest = Math.max(
    windowStart.getTime(),
    roundUpToSlot(current).getTime(),
    minStart ? minStart.getTime() : 0,
  );
  const latest = windowEnd.getTime() - durationMs;
  const step = SLOT_MINUTES * 60 * 1000;
  const slots = flattenSlots(task.qualificationRequirements);
  const preferredTeam = (options.technicianIds ?? []).map(String);
  const preferredBay = options.bayId ? String(options.bayId) : null;
  if (!preferredTeam.length || (task.bayRequired && !preferredBay)) {
    return null;
  }
  const firstGrid = Math.ceil(earliest / step) * step;
  const candidates = [];
  if (firstGrid > earliest) {
    candidates.push(earliest);
  }
  for (let time = firstGrid; time <= latest; time += step) {
    candidates.push(time);
  }
  for (const time of candidates) {
    const start = new Date(time);
    const end = new Date(time + durationMs);
    const availableTechs = availableResources(context, 'technician', start, end);
    const team = preferredTeam.map((id) =>
      availableTechs.find((tech) => String(tech.id ?? tech._id) === id),
    );
    if (!team.every(Boolean) || !teamFor(team, slots)) {
      continue;
    }
    let bay = null;
    if (preferredBay) {
      const bays = availableResources(context, 'bay', start, end);
      bay = bays.find((item) => String(item.id ?? item._id) === preferredBay) ?? null;
      if (!bay) {
        continue;
      }
    }
    return {
      startAt: start,
      endAt: end,
      technicianIds: preferredTeam,
      bayId: preferredBay,
    };
  }
  return null;
}

export function evaluateTaskAvailability(task, context, now = new Date()) {
  const current = now instanceof Date ? now : new Date(now);
  const durationMs = task.durationMinutes * 60000;
  const hasWindow = Boolean(task.windowStart && task.windowEnd);
  const windowStart = hasWindow ? new Date(task.windowStart) : roundUpToSlot(current);
  const windowEnd = hasWindow
    ? new Date(task.windowEnd)
    : new Date(current.getTime() + MAX_WINDOW_DAYS * DAY);
  const window = { startAt: windowStart, endAt: windowEnd };

  const reasons = [];
  const parts = assessParts(task.parts ?? [], context.partStock);
  const partReasons = parts.filter((row) => !row.sufficient).map(partConflictReason);
  if (windowEnd <= current) {
    reasons.push('The requested window has already ended');
  }
  if (windowEnd - windowStart < durationMs) {
    reasons.push(`The requested window is shorter than the ${task.durationMinutes}-minute task`);
  }
  reasons.push(...partReasons);

  let suggestedStartAt = null;
  if (reasons.length === 0) {
    const slots = flattenSlots(task.qualificationRequirements);
    const technicians = context.resources.filter((resource) => resource.type === 'technician');
    for (const start of candidateStarts(windowStart, windowEnd, durationMs, current)) {
      const end = new Date(start.getTime() + durationMs);
      const availableTechs = availableResources(context, 'technician', start, end);
      if (!teamFor(availableTechs, slots)) {
        reasons.push(staffingReason(slots, technicians));
        continue;
      }
      if (task.bayRequired) {
        const bays = availableResources(context, 'bay', start, end);
        if (!bays.length) {
          reasons.push('No maintenance bay is available inside the requested window');
          continue;
        }
      }
      suggestedStartAt = start;
      break;
    }
  }

  if (suggestedStartAt) {
    return { status: 'available', reasons: [], window, suggestedStartAt, parts };
  }
  const uniqueReasons = [...new Set(reasons)].slice(0, 4);
  if (uniqueReasons.length === 0) {
    uniqueReasons.push('No feasible slot inside the requested window');
  }
  return { status: 'conflict', reasons: uniqueReasons, window, suggestedStartAt: null, parts };
}

export async function evaluateDraftFeasibility(input, context, now = new Date()) {
  const current = now instanceof Date ? now : new Date(now);
  let ownRequirements = [];
  if (input.excludeTaskId) {
    const existing = await Task.findById(input.excludeTaskId).select('parts');
    if (existing) {
      ownRequirements = existing.parts;
    }
  }
  const ownByPart = new Map(ownRequirements.map((item) => [String(item.partId), item]));
  const draftParts = (input.parts ?? []).map((part) => {
    const own = ownByPart.get(String(part.partId));
    return {
      partId: part.partId,
      requiredQty: part.requiredQty,
      reservedQty: own?.reservedQty ?? 0,
      issuedQty: own?.issuedQty ?? 0,
    };
  });
  const partStock = await loadPartStock(draftParts.map((part) => part.partId));
  const enriched = { ...context, partStock };

  const draftTask = {
    code: 'New task',
    durationMinutes: input.durationMinutes,
    windowStart: input.windowStart ?? null,
    windowEnd: input.windowEnd ?? null,
    bayRequired: Boolean(input.bayRequired),
    qualificationRequirements: input.qualificationRequirements,
    parts: draftParts,
  };
  const availability = evaluateTaskAvailability(draftTask, enriched, current);

  const durationMs = draftTask.durationMinutes * 60000;
  let probeStart = availability.suggestedStartAt;
  if (!probeStart) {
    const requested = draftTask.windowStart ? new Date(draftTask.windowStart) : roundUpToSlot(current);
    probeStart = requested < current ? roundUpToSlot(current) : requested;
  }
  const probeEnd = new Date(probeStart.getTime() + durationMs);
  const slots = flattenSlots(draftTask.qualificationRequirements);
  const required = new Set(slots);

  const eligibleTechnicians = availableResources(enriched, 'technician', probeStart, probeEnd)
    .filter((tech) => !slots.length || (tech.qualifications ?? []).some((q) => required.has(q)))
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((tech) => ({ id: tech.id, name: tech.name, code: tech.code }));
  const eligibleBays = availableResources(enriched, 'bay', probeStart, probeEnd)
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((bay) => ({ id: bay.id, name: bay.name, code: bay.code }));

  return {
    status: availability.status,
    reasons: availability.reasons,
    window: availability.window,
    suggestedStartAt: availability.suggestedStartAt,
    eligibleTechnicians,
    eligibleBays,
    parts: availability.parts.map((row) => ({
      partId: row.partId,
      sku: row.sku,
      requiredQty: row.requiredQty,
      onHandQty: row.onHandQty,
      reservedQty: row.reservedQty,
      availableQty: row.availableQty,
      sufficient: row.sufficient,
    })),
  };
}
