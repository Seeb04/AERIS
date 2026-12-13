const OFFSET_MINUTES = 5 * 60;

export const DEFAULT_WORKING_HOURS = Array.from({ length: 6 }, (_, day) => ({
  dayOfWeek: day,
  startMinute: 8 * 60,
  endMinute: 18 * 60,
}));

function local(value) {
  return new Date(value.getTime() + OFFSET_MINUTES * 60 * 1000);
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
