"""Time slots and availability windows.

All timestamps are stored in UTC. Working hours are interpreted in the facility
timezone, which for AERIS is Asia/Karachi (UTC+05:00, no daylight saving).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone, tzinfo

from .contracts import TimeRange, WorkingHours

# Pakistan has used a fixed UTC+05:00 offset since 2009. Using a fixed offset
# keeps the runtime standard-library only; Windows Python does not ship the
# IANA tz database and would otherwise require the `tzdata` package.
FACILITY_TZ = timezone(timedelta(hours=5), "PKT")
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)

DEFAULT_WORKING_HOURS: tuple[WorkingHours, ...] = tuple(
    WorkingHours(day, 8 * 60, 18 * 60) for day in range(0, 6)
)


def slot_floor(value: datetime, slot_minutes: int) -> datetime:
    step = slot_minutes * 60
    seconds = int((value - EPOCH).total_seconds())
    return EPOCH + timedelta(seconds=(seconds // step) * step)


def slot_delta(a: datetime, b: datetime, slot_minutes: int) -> int:
    step = slot_minutes * 60
    return int((b - a).total_seconds() // step)


def iter_slot_starts(start: datetime, latest_start: datetime, slot_minutes: int):
    current = slot_floor(start, slot_minutes)
    if current < start:
        current += timedelta(minutes=slot_minutes)
    while current <= latest_start:
        yield current
        current += timedelta(minutes=slot_minutes)


def overlaps(a_start: datetime, a_end: datetime, b_start: datetime, b_end: datetime) -> bool:
    return a_start < b_end and b_start < a_end


def local_minutes(value: datetime) -> tuple[int, int]:
    local = value.astimezone(FACILITY_TZ)
    return local.weekday(), local.hour * 60 + local.minute


def fits_working_hours(
    start: datetime,
    end: datetime,
    hours: tuple[WorkingHours, ...],
    timezone: tzinfo = FACILITY_TZ,
) -> bool:
    if end <= start:
        return False
    local_start = start.astimezone(timezone)
    local_end = end.astimezone(timezone)
    if local_start.date() != local_end.date():
        return False
    day = local_start.weekday()
    start_minute = local_start.hour * 60 + local_start.minute
    end_minute = local_end.hour * 60 + local_end.minute
    for window in hours:
        if (
            window.day_of_week == day
            and window.start_minute <= start_minute
            and end_minute <= window.end_minute
        ):
            return True
    return False


def is_unavailable(ranges: tuple[TimeRange, ...], start: datetime, end: datetime) -> bool:
    return any(overlaps(start, end, item.start, item.end) for item in ranges)


def resource_available(
    start: datetime,
    end: datetime,
    working_hours: tuple[WorkingHours, ...],
    unavailability: tuple[TimeRange, ...],
    default_hours: tuple[WorkingHours, ...] = DEFAULT_WORKING_HOURS,
) -> bool:
    hours = working_hours or default_hours
    if not fits_working_hours(start, end, hours):
        return False
    return not is_unavailable(unavailability, start, end)
