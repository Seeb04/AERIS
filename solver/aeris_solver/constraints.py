"""Shared hard constraints for CSP, A*, baselines, and approval checks."""

from __future__ import annotations

from datetime import datetime

from .contracts import Assignment, Bay, PartStock, Task, Technician
from .time_model import resource_available


def candidate_teams(
    task: Task,
    technicians: tuple[Technician, ...],
    start: datetime,
    end: datetime,
) -> list[tuple[str, ...]]:
    slots = task.qualification_slots
    if not slots:
        return [()]

    available = [
        tech
        for tech in technicians
        if resource_available(start, end, tech.working_hours, tech.unavailability)
    ]
    if len(available) < len(slots):
        return []

    results: set[tuple[str, ...]] = set()

    def place(index: int, used: frozenset[str], chosen: tuple[str, ...]) -> None:
        if index == len(slots):
            results.add(tuple(sorted(chosen)))
            return
        qualification = slots[index]
        for tech in available:
            if tech.id in used or qualification not in tech.qualifications:
                continue
            place(index + 1, used | {tech.id}, chosen + (tech.id,))

    place(0, frozenset(), ())
    return sorted(results)


def available_bays(
    task: Task,
    bays: tuple[Bay, ...],
    start: datetime,
    end: datetime,
) -> list[str]:
    if not task.bay_required:
        return [None]  # type: ignore[list-item]
    return [
        bay.id
        for bay in bays
        if resource_available(start, end, bay.working_hours, bay.unavailability)
    ]


def parts_fit(task: Task, remaining: dict[str, int]) -> bool:
    for requirement in task.parts:
        if remaining.get(requirement.part_id, 0) < requirement.quantity:
            return False
    return True


def assignment_conflicts(
    task: Task,
    assignment: Assignment,
    assigned: dict[str, Assignment],
    task_map: dict[str, Task],
    remaining_parts: dict[str, int],
    check_parts: bool = True,
) -> list[str]:
    conflicts: list[str] = []

    for other_id, other in assigned.items():
        if other_id == task.id:
            continue
        if assignment.start < other.end and other.start < assignment.end:
            shared = set(assignment.technician_ids) & set(other.technician_ids)
            if shared:
                conflicts.append(
                    f"technician {', '.join(sorted(shared))} is booked by {other_id}"
                )
            if assignment.bay_id is not None and assignment.bay_id == other.bay_id:
                conflicts.append(f"bay {assignment.bay_id} is booked by {other_id}")

    for prerequisite in task.prerequisites:
        prerequisite_assignment = assigned.get(prerequisite)
        if prerequisite_assignment and assignment.start < prerequisite_assignment.end:
            conflicts.append(f"prerequisite {prerequisite} finishes after this task starts")

    for other_id, other in assigned.items():
        other_task = task_map.get(other_id)
        if other_task and task.id in other_task.prerequisites:
            if other.start < assignment.end:
                conflicts.append(f"dependent task {other_id} starts before this task finishes")

    if check_parts and not parts_fit(task, remaining_parts):
        conflicts.append("insufficient parts")

    return conflicts


def schedule_conflicts(
    tasks: tuple[Task, ...],
    assignments: dict[str, Assignment],
    parts: tuple[PartStock, ...],
) -> list[str]:
    """Validate a complete schedule. Used by tests and approval checks."""

    task_map = {task.id: task for task in tasks}
    conflicts: list[str] = []

    for task_id in assignments:
        if task_id not in task_map:
            conflicts.append(f"assignment references unknown task {task_id}")

    for task_id, assignment in assignments.items():
        task = task_map.get(task_id)
        if task is None:
            continue
        others = {key: value for key, value in assignments.items() if key != task_id}
        conflicts.extend(
            f"{task_id}: {reason}"
            for reason in assignment_conflicts(
                task, assignment, others, task_map, {}, check_parts=False
            )
        )

    required: dict[str, int] = {}
    for task_id in assignments:
        task = task_map.get(task_id)
        if task is None:
            continue
        for requirement in task.parts:
            required[requirement.part_id] = (
                required.get(requirement.part_id, 0) + requirement.quantity
            )
    available = {part.id: part.available_qty for part in parts}
    for part_id, quantity in required.items():
        if quantity > available.get(part_id, 0):
            conflicts.append(
                f"part {part_id}: required {quantity}, available {available.get(part_id, 0)}"
            )

    return conflicts


def consume_parts(task: Task, remaining: dict[str, int]) -> dict[str, int]:
    updated = dict(remaining)
    for requirement in task.parts:
        updated[requirement.part_id] = updated.get(requirement.part_id, 0) - requirement.quantity
    return updated


def initial_parts(parts: tuple[PartStock, ...]) -> dict[str, int]:
    return {part.id: part.available_qty for part in parts}


def topological_order(tasks: tuple[Task, ...]) -> list[Task]:
    """Prerequisites first, then by window start and id. Raises on a cycle."""

    from .contracts import ContractError

    task_map = {task.id: task for task in tasks}
    pending = {task.id: set(task.prerequisites) for task in tasks}
    ordered: list[Task] = []

    while pending:
        ready = [
            task_map[task_id]
            for task_id, prerequisites in pending.items()
            if not prerequisites
        ]
        if not ready:
            raise ContractError("task prerequisites contain a cycle")
        ready.sort(key=lambda task: (task.window_start, task.id))
        for task in ready:
            ordered.append(task)
            del pending[task.id]
        for prerequisites in pending.values():
            prerequisites.difference_update(task.id for task in ready)

    return ordered
