export const FACILITY_TZ = 'Asia/Karachi';

// Pakistan has used a fixed UTC+05:00 offset since 2009 (no daylight saving).
const OFFSET_MINUTES = 5 * 60;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad(value) {
  return String(value).padStart(2, '0');
}

function toDate(value) {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function facilityParts(value) {
  const date = toDate(value);
  if (!date) {
    return null;
  }
  const local = new Date(date.getTime() + OFFSET_MINUTES * 60000);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    weekday: local.getUTCDay(),
  };
}

function hourLabel(hour, minute) {
  const display = hour % 12 || 12;
  return `${display}:${pad(minute)} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function formatDateTime(iso) {
  const parts = facilityParts(iso);
  if (!parts) {
    return '—';
  }
  return `${parts.day} ${MONTHS[parts.month - 1]} ${parts.year}, ${hourLabel(parts.hour, parts.minute)}`;
}

export function formatTime(iso) {
  const parts = facilityParts(iso);
  if (!parts) {
    return '—';
  }
  return hourLabel(parts.hour, parts.minute);
}

export function facilityDayKey(iso) {
  const parts = facilityParts(iso);
  if (!parts) {
    return null;
  }
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

export function toFacilityInput(iso) {
  const parts = facilityParts(iso);
  if (!parts) {
    return '';
  }
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function fromFacilityInput(value) {
  if (!value) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(value));
  if (!match) {
    return null;
  }
  const [, year, month, day, hour, minute] = match;
  return `${year}-${month}-${day}T${hour}:${minute}:00+05:00`;
}

export const FACILITY_WORKING_HOURS_LABEL = 'Mon-Sat, 8:00 AM-6:00 PM';

export function fitsFacilityWorkingHours(startIso, endIso, durationMinutes = 1) {
  const start = toDate(startIso);
  const end = toDate(endIso);
  if (!start || !end || end <= start) {
    return false;
  }
  const startParts = facilityParts(start);
  const endParts = facilityParts(end);
  const inShift = (parts) => {
    const minute = parts.hour * 60 + parts.minute;
    return parts.weekday >= 1 && parts.weekday <= 6 && minute >= 8 * 60 && minute <= 18 * 60;
  };
  if (!inShift(startParts) || !inShift(endParts)) {
    return false;
  }
  const endDayKey = `${endParts.year}-${pad(endParts.month)}-${pad(endParts.day)}`;
  let dayKey = `${startParts.year}-${pad(startParts.month)}-${pad(startParts.day)}`;
  const neededMs = Math.max(1, durationMinutes) * 60000;
  for (let guard = 0; guard < 366; guard += 1) {
    const weekday = dayKeyWeekdayIndex(dayKey);
    if (weekday >= 1 && weekday <= 6) {
      const workStart = dayKeyToPktDate(dayKey, 8, 0).getTime();
      const workEnd = dayKeyToPktDate(dayKey, 18, 0).getTime();
      const overlapStart = Math.max(start.getTime(), workStart);
      const overlapEnd = Math.min(end.getTime(), workEnd);
      if (overlapEnd - overlapStart >= neededMs) {
        return true;
      }
    }
    if (dayKey === endDayKey) {
      break;
    }
    dayKey = addDaysToDayKey(dayKey, 1);
  }
  return false;
}

export function facilityToday(now = new Date()) {
  const dayKey = facilityDayKey(now);
  return { dayKey, startIso: `${dayKey}T00:00:00+05:00` };
}

export function addDaysToDayKey(dayKey, days) {
  const [year, month, day] = dayKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

// The UTC instant at which the given wall-clock time starts in facility time.
export function dayKeyToPktDate(dayKey, hour = 0, minute = 0) {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour - 5, minute));
}

export function dayKeyWeekdayIndex(dayKey) {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function dayKeyWeekday(dayKey) {
  return WEEKDAYS[dayKeyWeekdayIndex(dayKey)];
}

export function formatDayKey(dayKey, { weekday = false, year = true } = {}) {
  if (!dayKey) {
    return '—';
  }
  const [y, m, d] = dayKey.split('-').map(Number);
  const label = `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`;
  return weekday ? `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${label}` : label;
}

export function formatLongDayKey(dayKey, { weekday = true, year = true } = {}) {
  if (!dayKey) {
    return '—';
  }
  const [y, m, d] = dayKey.split('-').map(Number);
  const parts = [
    weekday ? WEEKDAYS_LONG[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] : null,
    `${d} ${MONTHS_LONG[m - 1]}${year ? ` ${y}` : ''}`,
  ];
  return parts.filter(Boolean).join(', ');
}

export function dayKeyToRangeLabel(startKey, endKey) {
  if (!startKey) {
    return '—';
  }
  if (!endKey || startKey === endKey) {
    return formatDayKey(startKey);
  }
  const [startYear, startMonth] = startKey.split('-').map(Number);
  const [endYear, endMonth] = endKey.split('-').map(Number);
  if (startYear === endYear && startMonth === endMonth) {
    return `${Number(startKey.slice(-2))} – ${Number(endKey.slice(-2))} ${MONTHS[endMonth - 1]} ${endYear}`;
  }
  return `${formatDayKey(startKey)} – ${formatDayKey(endKey)}`;
}

// "28 Dec, 10:00 AM" for compact chips.
export function shortDateTime(iso) {
  const parts = facilityParts(iso);
  if (!parts) {
    return '—';
  }
  return `${parts.day} ${MONTHS[parts.month - 1]}, ${hourLabel(parts.hour, parts.minute)}`;
}

export function nowRoundedUp30(now = new Date()) {
  const step = 30 * 60 * 1000;
  return new Date(Math.ceil(now.getTime() / step) * step);
}
