"""Builders for solver test requests."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

HORIZON_START = datetime(2026, 12, 14, 3, 0, tzinfo=timezone.utc)  # 08:00 PKT Monday
HORIZON_END = datetime(2026, 12, 14, 13, 0, tzinfo=timezone.utc)  # 18:00 PKT Monday


def iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def tech(
    tech_id: str,
    qualifications: tuple[str, ...] = ("general",),
    unavailable: tuple[tuple[datetime, datetime], ...] = (),
) -> dict:
    return {
        "id": tech_id,
        "name": tech_id,
        "qualifications": list(qualifications),
        "workingHours": [{"dayOfWeek": 0, "startMinute": 480, "endMinute": 1080}],
        "unavailability": [
            {"startAt": iso(start), "endAt": iso(end)} for start, end in unavailable
        ],
    }


def bay(bay_id: str, unavailable: tuple[tuple[datetime, datetime], ...] = ()) -> dict:
    return {
        "id": bay_id,
        "name": bay_id,
        "workingHours": [{"dayOfWeek": 0, "startMinute": 480, "endMinute": 1080}],
        "unavailability": [
            {"startAt": iso(start), "endAt": iso(end)} for start, end in unavailable
        ],
    }


def task(
    task_id: str,
    duration: int = 60,
    start: datetime | None = None,
    end: datetime | None = None,
    prerequisites: tuple[str, ...] = (),
    qualifications: tuple[tuple[str, int], ...] = (("general", 1),),
    bay_required: bool = False,
    parts: tuple[tuple[str, int], ...] = (),
    status: str = "pending",
    work_order: str = "WO-0001",
) -> dict:
    return {
        "id": task_id,
        "workOrderId": work_order,
        "durationMinutes": duration,
        "window": {
            "startAt": iso(start or HORIZON_START),
            "endAt": iso(end or HORIZON_END),
        },
        "prerequisites": list(prerequisites),
        "qualificationRequirements": [
            {"qualification": name, "count": count} for name, count in qualifications
        ],
        "bayRequired": bay_required,
        "parts": [{"partId": part_id, "quantity": qty} for part_id, qty in parts],
        "status": status,
    }


def assignment(
    task_id: str,
    tech_ids: tuple[str, ...],
    start: datetime,
    end: datetime,
    bay_id: str | None = None,
) -> dict:
    return {
        "taskId": task_id,
        "startAt": iso(start),
        "endAt": iso(end),
        "technicianIds": list(tech_ids),
        "bayId": bay_id,
    }


def make_request(
    tasks: list[dict],
    technicians: list[dict],
    bays: list[dict] | None = None,
    parts: list[dict] | None = None,
    mode: str = "csp",
    baseline: list[dict] | None = None,
    affected: list[str] | None = None,
    limits: dict | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
) -> dict:
    return {
        "requestId": "test-request",
        "mode": mode,
        "slotMinutes": 30,
        "horizon": {
            "startAt": iso(start or HORIZON_START),
            "endAt": iso(end or HORIZON_END),
        },
        "tasks": tasks,
        "technicians": technicians,
        "bays": bays or [],
        "parts": parts or [],
        "baselineAssignments": baseline or [],
        "affectedTaskIds": affected or [],
        "limits": limits or {},
    }


def local(hour: int, minute: int = 0) -> datetime:
    """A facility-local time on the test Monday (PKT is UTC+5)."""

    return HORIZON_START + timedelta(hours=hour - 8, minutes=minute)
