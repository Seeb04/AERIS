"""A* conflict repair over a bounded neighbourhood of an approved schedule."""

from __future__ import annotations

import heapq
import itertools
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from .constraints import (
    assignment_conflicts,
    consume_parts,
    initial_parts,
)
from .contracts import Assignment, Metrics, Request, Task, assignment_to_dict
from .domains import build_domain
from .metrics import SearchTimer
from .result import build_result
from .time_model import slot_delta

IMMUTABLE_STATUSES = {"in_progress", "completed", "cancelled"}
TEAM_CHANGE_COST = 0.5
BAY_CHANGE_COST = 0.5
SLOT_SHIFT_COST = 0.1


@dataclass
class RepairResult:
    assignments: dict[str, Assignment]
    changes: list[dict[str, Any]]
    metrics: Metrics
    status: str
    remaining_conflicts: list[str]


def expand_affected(request: Request) -> list[Task]:
    affected = {task_id for task_id in request.affected_task_ids}
    changed = True
    while changed:
        changed = False
        for task in request.tasks:
            if task.id in affected or task.status in IMMUTABLE_STATUSES:
                continue
            if any(prerequisite in affected for prerequisite in task.prerequisites):
                affected.add(task.id)
                changed = True
    return [
        task
        for task in request.tasks
        if task.id in affected and task.status not in IMMUTABLE_STATUSES
    ]


def move_cost(
    task: Task,
    value: Assignment,
    baseline: Assignment | None,
    slot_minutes: int,
) -> float:
    if baseline is None:
        return 1.0
    same = (
        value.start == baseline.start
        and value.end == baseline.end
        and value.technician_ids == baseline.technician_ids
        and value.bay_id == baseline.bay_id
    )
    if same:
        return 0.0
    cost = 1.0
    cost += SLOT_SHIFT_COST * abs(slot_delta(baseline.start, value.start, slot_minutes))
    if value.technician_ids != baseline.technician_ids:
        cost += TEAM_CHANGE_COST
    if value.bay_id != baseline.bay_id:
        cost += BAY_CHANGE_COST
    return cost


def solve_repair(request: Request) -> RepairResult:
    timer = SearchTimer(limit_ms=request.limits.max_runtime_ms)
    task_map = request.task_map()
    affected = expand_affected(request)
    conflict = request.affected_task_ids

    if not affected:
        metrics = Metrics(runtime_ms=0, heuristic="baseline-repair")
        return RepairResult(
            {}, [], metrics, "repair_not_found", ["affected tasks are locked or missing"]
        )

    affected_ids = [task.id for task in affected]
    baseline = request.baseline_assignments

    fixed: dict[str, Assignment] = {
        task_id: value
        for task_id, value in baseline.items()
        if task_id not in affected_ids and task_id in task_map
    }
    for task in request.tasks:
        if task.id in affected_ids or task.id not in baseline:
            continue
        fixed[task.id] = baseline[task.id]

    remaining_after_fixed = initial_parts(request.parts)
    for task_id in fixed:
        remaining_after_fixed = consume_parts(task_map[task_id], remaining_after_fixed)

    domains: dict[str, list[Assignment]] = {}
    for task in affected:
        base = baseline.get(task.id)
        start_range = None
        if base is not None and request.limits.slot_radius_slots is not None:
            radius = timedelta(minutes=request.limits.slot_radius_slots * request.slot_minutes)
            start_range = (base.start - radius, base.start + radius)
        domains[task.id] = build_domain(task, request, start_range=start_range)

    def combined(state: tuple[Assignment | None, ...]) -> dict[str, Assignment]:
        merged = dict(fixed)
        for task_id, value in zip(affected_ids, state):
            if value is not None:
                merged[task_id] = value
        return merged

    def remaining_for(state: tuple[Assignment | None, ...]) -> dict[str, int]:
        remaining = dict(remaining_after_fixed)
        for task_id, value in zip(affected_ids, state):
            if value is not None:
                remaining = consume_parts(task_map[task_id], remaining)
        return remaining

    def consistent(task: Task, value: Assignment, state: tuple[Assignment | None, ...]) -> bool:
        merged = dict(request.existing_assignments)
        merged.update(combined(state))
        return not assignment_conflicts(
            task, value, merged, task_map, remaining_for(state)
        )

    def select(state: tuple[Assignment | None, ...]):
        best_task: Task | None = None
        best_values: list[Assignment] | None = None
        best_key: tuple[int, str] | None = None
        for index, task in enumerate(affected):
            if state[index] is not None:
                continue
            values = [value for value in domains[task.id] if consistent(task, value, state)]
            key = (len(values), task.id)
            if best_key is None or key < best_key:
                best_key, best_task, best_values = key, task, values
        return best_task, best_values or []

    def heuristic(state: tuple[Assignment | None, ...]) -> int:
        remaining = remaining_for(state)
        merged = dict(request.existing_assignments)
        merged.update(combined(state))
        estimate = 0
        for index, task in enumerate(affected):
            if state[index] is not None:
                continue
            base = baseline.get(task.id)
            if base is None:
                estimate += 1
                continue
            if assignment_conflicts(task, base, merged, task_map, remaining):
                estimate += 1
        return estimate

    start_state: tuple[Assignment | None, ...] = tuple([None] * len(affected))
    counter = itertools.count()
    frontier: list[tuple[float, int, float, tuple[Assignment | None, ...]]] = []
    start_h = heuristic(start_state)
    heapq.heappush(frontier, (float(start_h), next(counter), 0.0, start_state))
    best_g: dict[tuple[Assignment | None, ...], float] = {start_state: 0.0}

    states = 0
    timed_out = False
    goal: tuple[Assignment | None, ...] | None = None

    while frontier:
        if states % 256 == 0 and timer.expired():
            timed_out = True
            break
        _, _, cost, state = heapq.heappop(frontier)
        if cost > best_g.get(state, cost):
            continue
        states += 1
        if states > request.limits.max_states:
            timed_out = True
            break
        if all(value is not None for value in state):
            goal = state
            break

        task, values = select(state)
        if task is None:
            continue
        index = affected_ids.index(task.id)
        for value in values:
            new_state = list(state)
            new_state[index] = value
            frozen = tuple(new_state)
            added = move_cost(task, value, baseline.get(task.id), request.slot_minutes)
            new_cost = round(cost + added, 6)
            if new_cost >= best_g.get(frozen, float("inf")):
                continue
            best_g[frozen] = new_cost
            estimate = new_cost + heuristic(frozen)
            heapq.heappush(frontier, (estimate, next(counter), new_cost, frozen))

    metrics = Metrics(
        runtime_ms=timer.elapsed_ms,
        states_explored=states,
        backtracks=0,
        heuristic="baseline-repair",
    )

    if goal is None:
        status = "timeout" if timed_out else "repair_not_found"
        metrics.changed_task_count = 0
        metrics.disruption_cost = 0.0
        conflict_reason = (
            [f"no feasible repair within limits for tasks: {', '.join(conflict)}"]
            if conflict
            else ["no feasible repair within limits"]
        )
        return RepairResult({}, [], metrics, status, conflict_reason)

    final = combined(goal)
    changes: list[dict[str, Any]] = []
    disruption = 0.0
    for task in affected:
        before = baseline.get(task.id)
        after = final[task.id]
        if before == after:
            continue
        changes.append(
            {
                "taskId": task.id,
                "from": assignment_to_dict(before),
                "to": assignment_to_dict(after),
            }
        )
        disruption += move_cost(task, after, before, request.slot_minutes)

    metrics.changed_task_count = len(changes)
    metrics.disruption_cost = disruption
    return RepairResult(final, changes, metrics, "repaired", [])


def repair_response(request: Request) -> dict:
    result = solve_repair(request)
    return build_result(
        request,
        result.status,
        result.assignments,
        result.metrics,
        changes=result.changes,
        remaining_conflicts=result.remaining_conflicts,
    )
