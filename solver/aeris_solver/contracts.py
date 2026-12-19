"""Request and response contracts for the AERIS solver.

The contract is deliberately plain: JSON in, JSON out, dataclasses in between.
Validation raises :class:`ContractError`; the entry point turns that into an
``invalid_request`` envelope with exit code 2.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


class ContractError(ValueError):
    """Raised when the incoming request does not match the contract."""


def parse_datetime(value: Any, field_name: str) -> datetime:
    if not isinstance(value, str) or not value.strip():
        raise ContractError(f"{field_name} must be an ISO-8601 string")
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError as exc:
        raise ContractError(f"{field_name} is not a valid ISO-8601 timestamp") from exc
    if parsed.tzinfo is None:
        raise ContractError(f"{field_name} must include a UTC offset or Z")
    return parsed.astimezone(timezone.utc)


def format_datetime(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _require(mapping: dict[str, Any], key: str, field_name: str) -> Any:
    if key not in mapping:
        raise ContractError(f"{field_name} is required")
    return mapping[key]


def _require_str(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ContractError(f"{field_name} must be a non-empty string")
    return value.strip()


def _require_int(value: Any, field_name: str, minimum: int = 0) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ContractError(f"{field_name} must be an integer")
    if value < minimum:
        raise ContractError(f"{field_name} must be >= {minimum}")
    return value


def _require_bool(value: Any, field_name: str) -> bool:
    if not isinstance(value, bool):
        raise ContractError(f"{field_name} must be a boolean")
    return value


@dataclass(frozen=True)
class WorkingHours:
    day_of_week: int
    start_minute: int
    end_minute: int


@dataclass(frozen=True)
class TimeRange:
    start: datetime
    end: datetime


@dataclass(frozen=True)
class QualificationRequirement:
    qualification: str
    count: int


@dataclass(frozen=True)
class PartRequirement:
    part_id: str
    quantity: int


@dataclass(frozen=True)
class Task:
    id: str
    work_order_id: str
    duration_minutes: int
    window_start: datetime
    window_end: datetime
    prerequisites: tuple[str, ...]
    qualification_requirements: tuple[QualificationRequirement, ...]
    bay_required: bool
    parts: tuple[PartRequirement, ...]
    status: str = "pending"

    @property
    def qualification_slots(self) -> tuple[str, ...]:
        slots: list[str] = []
        for requirement in self.qualification_requirements:
            slots.extend([requirement.qualification] * requirement.count)
        return tuple(slots)


@dataclass(frozen=True)
class Technician:
    id: str
    name: str
    qualifications: tuple[str, ...]
    working_hours: tuple[WorkingHours, ...]
    unavailability: tuple[TimeRange, ...]


@dataclass(frozen=True)
class Bay:
    id: str
    name: str
    working_hours: tuple[WorkingHours, ...]
    unavailability: tuple[TimeRange, ...]


@dataclass(frozen=True)
class PartStock:
    id: str
    available_qty: int


@dataclass(frozen=True)
class Assignment:
    task_id: str
    start: datetime
    end: datetime
    technician_ids: tuple[str, ...]
    bay_id: str | None


@dataclass(frozen=True)
class Limits:
    max_states: int = 50_000
    max_runtime_ms: int = 5_000
    slot_radius_slots: int | None = 12
    max_domain: int = 400


@dataclass(frozen=True)
class Request:
    request_id: str
    mode: str
    slot_minutes: int
    horizon_start: datetime
    horizon_end: datetime
    tasks: tuple[Task, ...]
    technicians: tuple[Technician, ...]
    bays: tuple[Bay, ...]
    parts: tuple[PartStock, ...]
    baseline_assignments: dict[str, Assignment]
    affected_task_ids: tuple[str, ...]
    limits: Limits
    existing_assignments: dict[str, Assignment] = field(default_factory=dict)

    def task_map(self) -> dict[str, Task]:
        return {task.id: task for task in self.tasks}

    def part_map(self) -> dict[str, int]:
        return {part.id: part.available_qty for part in self.parts}


@dataclass
class Metrics:
    runtime_ms: int = 0
    states_explored: int = 0
    backtracks: int = 0
    changed_task_count: int = 0
    disruption_cost: float = 0.0
    heuristic: str = "none"


def assignment_to_dict(assignment: Assignment | None) -> dict[str, Any] | None:
    if assignment is None:
        return None
    return {
        "taskId": assignment.task_id,
        "startAt": format_datetime(assignment.start),
        "endAt": format_datetime(assignment.end),
        "technicianIds": list(assignment.technician_ids),
        "bayId": assignment.bay_id,
    }


def parse_working_hours(raw: Any, field_name: str) -> tuple[WorkingHours, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list):
        raise ContractError(f"{field_name} must be a list")
    parsed: list[WorkingHours] = []
    for index, item in enumerate(raw):
        name = f"{field_name}[{index}]"
        if not isinstance(item, dict):
            raise ContractError(f"{name} must be an object")
        day = _require_int(_require(item, "dayOfWeek", name), f"{name}.dayOfWeek")
        if day > 6:
            raise ContractError(f"{name}.dayOfWeek must be between 0 and 6")
        start = _require_int(_require(item, "startMinute", name), f"{name}.startMinute")
        end = _require_int(_require(item, "endMinute", name), f"{name}.endMinute")
        if end <= start:
            raise ContractError(f"{name}.endMinute must be after startMinute")
        if end > 1440:
            raise ContractError(f"{name}.endMinute must be <= 1440")
        parsed.append(WorkingHours(day, start, end))
    return tuple(parsed)


def parse_ranges(raw: Any, field_name: str) -> tuple[TimeRange, ...]:
    if raw is None:
        return ()
    if not isinstance(raw, list):
        raise ContractError(f"{field_name} must be a list")
    parsed: list[TimeRange] = []
    for index, item in enumerate(raw):
        name = f"{field_name}[{index}]"
        if not isinstance(item, dict):
            raise ContractError(f"{name} must be an object")
        start = parse_datetime(_require(item, "startAt", name), f"{name}.startAt")
        end = parse_datetime(_require(item, "endAt", name), f"{name}.endAt")
        if end <= start:
            raise ContractError(f"{name}.endAt must be after startAt")
        parsed.append(TimeRange(start, end))
    return tuple(parsed)


def parse_task(raw: Any, index: int) -> Task:
    name = f"tasks[{index}]"
    if not isinstance(raw, dict):
        raise ContractError(f"{name} must be an object")
    task_id = _require_str(_require(raw, "id", name), f"{name}.id")
    work_order_id = _require_str(raw.get("workOrderId", "unknown"), f"{name}.workOrderId")
    duration = _require_int(
        _require(raw, "durationMinutes", name), f"{name}.durationMinutes", minimum=1
    )
    window = _require(raw, "window", name)
    if not isinstance(window, dict):
        raise ContractError(f"{name}.window must be an object")
    window_start = parse_datetime(_require(window, "startAt", f"{name}.window"), f"{name}.window.startAt")
    window_end = parse_datetime(_require(window, "endAt", f"{name}.window"), f"{name}.window.endAt")
    if window_end <= window_start:
        raise ContractError(f"{name}.window.endAt must be after startAt")

    prerequisites_raw = raw.get("prerequisites", [])
    if not isinstance(prerequisites_raw, list):
        raise ContractError(f"{name}.prerequisites must be a list")
    prerequisites = tuple(_require_str(value, f"{name}.prerequisites[]") for value in prerequisites_raw)

    qualifications_raw = raw.get("qualificationRequirements", [])
    if not isinstance(qualifications_raw, list):
        raise ContractError(f"{name}.qualificationRequirements must be a list")
    qualifications: list[QualificationRequirement] = []
    for q_index, item in enumerate(qualifications_raw):
        q_name = f"{name}.qualificationRequirements[{q_index}]"
        if not isinstance(item, dict):
            raise ContractError(f"{q_name} must be an object")
        qualification = _require_str(_require(item, "qualification", q_name), f"{q_name}.qualification")
        count = _require_int(_require(item, "count", q_name), f"{q_name}.count", minimum=1)
        qualifications.append(QualificationRequirement(qualification, count))

    parts_raw = raw.get("parts", [])
    if not isinstance(parts_raw, list):
        raise ContractError(f"{name}.parts must be a list")
    parts: list[PartRequirement] = []
    for p_index, item in enumerate(parts_raw):
        p_name = f"{name}.parts[{p_index}]"
        if not isinstance(item, dict):
            raise ContractError(f"{p_name} must be an object")
        part_id = _require_str(_require(item, "partId", p_name), f"{p_name}.partId")
        quantity = _require_int(_require(item, "quantity", p_name), f"{p_name}.quantity", minimum=1)
        parts.append(PartRequirement(part_id, quantity))

    bay_required = raw.get("bayRequired", False)
    bay_required = _require_bool(bay_required, f"{name}.bayRequired")
    status = raw.get("status", "pending")
    status = _require_str(status, f"{name}.status")

    return Task(
        id=task_id,
        work_order_id=work_order_id,
        duration_minutes=duration,
        window_start=window_start,
        window_end=window_end,
        prerequisites=prerequisites,
        qualification_requirements=tuple(qualifications),
        bay_required=bay_required,
        parts=tuple(parts),
        status=status,
    )


def parse_technician(raw: Any, index: int) -> Technician:
    name = f"technicians[{index}]"
    if not isinstance(raw, dict):
        raise ContractError(f"{name} must be an object")
    tech_id = _require_str(_require(raw, "id", name), f"{name}.id")
    tech_name = _require_str(raw.get("name", tech_id), f"{name}.name")
    qualifications_raw = raw.get("qualifications", [])
    if not isinstance(qualifications_raw, list):
        raise ContractError(f"{name}.qualifications must be a list")
    qualifications = tuple(
        _require_str(value, f"{name}.qualifications[]") for value in qualifications_raw
    )
    working_hours = parse_working_hours(raw.get("workingHours"), f"{name}.workingHours")
    unavailability = parse_ranges(raw.get("unavailability"), f"{name}.unavailability")
    return Technician(tech_id, tech_name, qualifications, working_hours, unavailability)


def parse_bay(raw: Any, index: int) -> Bay:
    name = f"bays[{index}]"
    if not isinstance(raw, dict):
        raise ContractError(f"{name} must be an object")
    bay_id = _require_str(_require(raw, "id", name), f"{name}.id")
    bay_name = _require_str(raw.get("name", bay_id), f"{name}.name")
    working_hours = parse_working_hours(raw.get("workingHours"), f"{name}.workingHours")
    unavailability = parse_ranges(raw.get("unavailability"), f"{name}.unavailability")
    return Bay(bay_id, bay_name, working_hours, unavailability)


def parse_part(raw: Any, index: int) -> PartStock:
    name = f"parts[{index}]"
    if not isinstance(raw, dict):
        raise ContractError(f"{name} must be an object")
    part_id = _require_str(_require(raw, "id", name), f"{name}.id")
    available = _require_int(_require(raw, "availableQty", name), f"{name}.availableQty")
    return PartStock(part_id, available)


def parse_assignment(raw: Any, field_name: str) -> Assignment:
    if not isinstance(raw, dict):
        raise ContractError(f"{field_name} must be an object")
    task_id = _require_str(_require(raw, "taskId", field_name), f"{field_name}.taskId")
    start = parse_datetime(_require(raw, "startAt", field_name), f"{field_name}.startAt")
    end = parse_datetime(_require(raw, "endAt", field_name), f"{field_name}.endAt")
    if end <= start:
        raise ContractError(f"{field_name}.endAt must be after startAt")
    technicians = raw.get("technicianIds", [])
    if not isinstance(technicians, list):
        raise ContractError(f"{field_name}.technicianIds must be a list")
    technician_ids = tuple(
        _require_str(value, f"{field_name}.technicianIds[]") for value in technicians
    )
    bay_id = raw.get("bayId")
    if bay_id is not None:
        bay_id = _require_str(bay_id, f"{field_name}.bayId")
    return Assignment(task_id, start, end, technician_ids, bay_id)


def parse_request(data: Any) -> Request:
    if not isinstance(data, dict):
        raise ContractError("request must be a JSON object")

    request_id = _require_str(data.get("requestId", "local"), "requestId")
    mode = _require_str(data.get("mode", "csp"), "mode")
    if mode not in {"csp", "repair", "baseline", "repair_baseline"}:
        raise ContractError(
            "mode must be 'csp', 'repair', 'baseline', or 'repair_baseline'"
        )

    slot_minutes = _require_int(data.get("slotMinutes", 30), "slotMinutes", minimum=1)
    if 1440 % slot_minutes != 0:
        raise ContractError("slotMinutes must divide a day evenly")

    horizon = _require(data, "horizon", "request")
    if not isinstance(horizon, dict):
        raise ContractError("horizon must be an object")
    horizon_start = parse_datetime(_require(horizon, "startAt", "horizon"), "horizon.startAt")
    horizon_end = parse_datetime(_require(horizon, "endAt", "horizon"), "horizon.endAt")
    if horizon_end <= horizon_start:
        raise ContractError("horizon.endAt must be after startAt")

    tasks_raw = data.get("tasks", [])
    technicians_raw = data.get("technicians", [])
    bays_raw = data.get("bays", [])
    parts_raw = data.get("parts", [])
    for field_name, value in (
        ("tasks", tasks_raw),
        ("technicians", technicians_raw),
        ("bays", bays_raw),
        ("parts", parts_raw),
    ):
        if not isinstance(value, list):
            raise ContractError(f"{field_name} must be a list")

    tasks = tuple(parse_task(raw, index) for index, raw in enumerate(tasks_raw))
    technicians = tuple(parse_technician(raw, index) for index, raw in enumerate(technicians_raw))
    bays = tuple(parse_bay(raw, index) for index, raw in enumerate(bays_raw))
    parts = tuple(parse_part(raw, index) for index, raw in enumerate(parts_raw))

    task_ids = [task.id for task in tasks]
    if len(task_ids) != len(set(task_ids)):
        raise ContractError("task ids must be unique")
    technician_ids = [tech.id for tech in technicians]
    if len(technician_ids) != len(set(technician_ids)):
        raise ContractError("technician ids must be unique")
    bay_ids = [bay.id for bay in bays]
    if len(bay_ids) != len(set(bay_ids)):
        raise ContractError("bay ids must be unique")
    part_ids = [part.id for part in parts]
    if len(part_ids) != len(set(part_ids)):
        raise ContractError("part ids must be unique")

    task_map = {task.id: task for task in tasks}
    for task in tasks:
        for prerequisite in task.prerequisites:
            if prerequisite == task.id:
                raise ContractError(f"task {task.id} cannot depend on itself")
            if prerequisite not in task_map:
                raise ContractError(
                    f"task {task.id} references unknown prerequisite {prerequisite}"
                )

    baseline_assignments: dict[str, Assignment] = {}
    baseline_raw = data.get("baselineAssignments", [])
    if not isinstance(baseline_raw, list):
        raise ContractError("baselineAssignments must be a list")
    for index, raw in enumerate(baseline_raw):
        assignment = parse_assignment(raw, f"baselineAssignments[{index}]")
        if assignment.task_id in baseline_assignments:
            raise ContractError(f"duplicate baseline assignment for {assignment.task_id}")
        baseline_assignments[assignment.task_id] = assignment

    affected_raw = data.get("affectedTaskIds")
    if affected_raw is None:
        conflict = data.get("conflict") or {}
        if isinstance(conflict, dict):
            affected_raw = conflict.get("affectedTaskIds", [])
        else:
            affected_raw = []
    if not isinstance(affected_raw, list):
        raise ContractError("affectedTaskIds must be a list")
    affected_task_ids = tuple(
        _require_str(value, "affectedTaskIds[]") for value in affected_raw
    )
    for task_id in affected_task_ids:
        if task_id not in task_map:
            raise ContractError(f"affected task {task_id} does not exist")

    existing_assignments: dict[str, Assignment] = {}
    existing_raw = data.get("existingApprovedAssignments", [])
    if not isinstance(existing_raw, list):
        raise ContractError("existingApprovedAssignments must be a list")
    for index, raw in enumerate(existing_raw):
        assignment = parse_assignment(raw, f"existingApprovedAssignments[{index}]")
        if assignment.task_id in existing_assignments:
            raise ContractError(
                f"duplicate existing approved assignment for {assignment.task_id}"
            )
        existing_assignments[assignment.task_id] = assignment

    limits_raw = data.get("limits") or {}
    if not isinstance(limits_raw, dict):
        raise ContractError("limits must be an object")
    limits = Limits(
        max_states=_require_int(limits_raw.get("maxStates", 50_000), "limits.maxStates", minimum=1),
        max_runtime_ms=_require_int(
            limits_raw.get("maxRuntimeMs", 5_000), "limits.maxRuntimeMs", minimum=1
        ),
        slot_radius_slots=(
            None
            if limits_raw.get("slotRadiusSlots") is None
            else _require_int(limits_raw["slotRadiusSlots"], "limits.slotRadiusSlots")
        ),
        max_domain=_require_int(limits_raw.get("maxDomain", 400), "limits.maxDomain", minimum=1),
    )

    if mode in {"repair", "repair_baseline"} and not affected_task_ids:
        raise ContractError("repair mode requires affectedTaskIds")

    return Request(
        request_id=request_id,
        mode=mode,
        slot_minutes=slot_minutes,
        horizon_start=horizon_start,
        horizon_end=horizon_end,
        tasks=tasks,
        technicians=technicians,
        bays=bays,
        parts=parts,
        baseline_assignments=baseline_assignments,
        affected_task_ids=affected_task_ids,
        limits=limits,
        existing_assignments=existing_assignments,
    )


def error_envelope(request_id: str | None, code: str, message: str) -> dict[str, Any]:
    return {
        "requestId": request_id,
        "status": "invalid_request" if code == "invalid_request" else "solver_error",
        "error": {"code": code, "message": message},
        "assignments": [],
        "unscheduled": [],
        "changes": [],
        "remainingConflicts": [],
        "metrics": {},
    }
