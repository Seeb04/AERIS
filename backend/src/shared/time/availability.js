const OFFSET_MINUTES = 5 * 60;

const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_WORKING_HOURS = Array.from({ length: 6 }, (_, day) => ({
  dayOfWeek: day,
  startMinute: 8 * 60,
  endMinute: 18 * 60,
}));

function local(value) {
  return new Date(value.getTime() + OFFSET_MINUTES * 60 * 1000);
}

function localDayStart(value) {
  const shifted = local(value);
  return (
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
    OFFSET_MINUTES * 60 * 1000
  );
}

function insideWorkingHours(value, windows) {
  const shifted = local(value);
  const day = (shifted.getUTCDay() + 6) % 7;
  const minute = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return windows.some(
    (window) =>
      window.dayOfWeek === day &&
      window.startMinute <= minute &&
      minute <= window.endMinute,
  );
}

export function fitsWorkingHours(start, end, hours = []) {
  if (end <= start) {
    return false;
  }
  const localStart = local(start);
  const localEnd = local(end);
  if (localStart.toISOString().slice(0, 10) !== localEnd.toISOString().slice(0, 10)) {
    return false;
  }
  const day = (localStart.getUTCDay() + 6) % 7;
  const startMinute = localStart.getUTCHours() * 60 + localStart.getUTCMinutes();
  const endMinute = localEnd.getUTCHours() * 60 + localEnd.getUTCMinutes();
  const windows = hours.length ? hours : DEFAULT_WORKING_HOURS;
  return windows.some(
    (window) =>
      window.dayOfWeek === day &&
      window.startMinute <= startMinute &&
      endMinute <= window.endMinute,
  );
}

// A window is usable when both bounds are inside working hours and it contains
// at least one continuous working-hours block long enough for the task.
export function windowFitsWorkingHours(start, end, durationMinutes = 1, hours = []) {
  const from = start instanceof Date ? start : new Date(start);
  const to = end instanceof Date ? end : new Date(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    return false;
  }
  const windows = hours.length ? hours : DEFAULT_WORKING_HOURS;
  if (!insideWorkingHours(from, windows) || !insideWorkingHours(to, windows)) {
    return false;
  }
  const neededMs = Math.max(1, durationMinutes) * 60000;
  const endMs = to.getTime();
  for (let dayStart = localDayStart(from); dayStart <= endMs; dayStart += DAY_MS) {
    const shifted = new Date(dayStart + OFFSET_MINUTES * 60 * 1000);
    const day = (shifted.getUTCDay() + 6) % 7;
    for (const window of windows) {
      if (window.dayOfWeek !== day) {
        continue;
      }
      const workStart = dayStart + window.startMinute * 60000;
      const workEnd = dayStart + window.endMinute * 60000;
      const overlapStart = Math.max(from.getTime(), workStart);
      const overlapEnd = Math.min(endMs, workEnd);
      if (overlapEnd - overlapStart >= neededMs) {
        return true;
      }
    }
  }
  return false;
}

export function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

export function resourceAvailable(start, end, resource) {
  if (!resource) {
    return false;
  }
  if (!fitsWorkingHours(start, end, resource.workingHours ?? [])) {
    return false;
  }
  return !(resource.unavailability ?? []).some((range) =>
    overlaps(start, end, range.startAt, range.endAt),
  );
}
