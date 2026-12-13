"""Naive repair baseline: keep approved work, move only the conflicted task."""

from __future__ import annotations

from dataclasses import dataclass

from .astar import expand_affected
from .constraints import assignment_conflicts, consume_parts, initial_parts
from .contracts import Assignment, Metrics, Request
from .domains import build_domain
from .result import build_result, unscheduled_reason


@dataclass
class NaiveRepairResult:
    assignments: dict[str, Assignment]
    metrics: Metrics
    reasons: dict[str, str]
    status: str


def solve_naive_repair(request: Request) -> NaiveRepairResult:
    affected = expand_affected(request)
    task_map = request.task_map()
    baseline = request.baseline_assignments

    assigned: dict[str, Assignment] = {
        task_id: value for task_id, value in baseline.items() if task_id in task_map
    }
    for task in affected:
        assigned.pop(task.id, None)

    remaining = initial_parts(request.parts)
    for task_id in assigned:
        remaining = consume_parts(task_map[task_id], remaining)

    reasons: dict[str, str] = {}
    changed = 0
    for task in affected:
        domain = build_domain(task, request)
        choice: Assignment | None = None
        for value in domain:
            if assignment_conflicts(task, value, assigned, task_map, remaining):
                continue
            choice = value
            break
        if choice is None:
            reasons[task.id] = unscheduled_reason(task, request, assigned, len(domain))
            continue
        if choice != baseline.get(task.id):
            changed += 1
        assigned[task.id] = choice
        remaining = consume_parts(task, remaining)

    complete = all(task.id in assigned for task in request.tasks)
    if complete:
        status = "repaired"
    elif any(task.id in assigned for task in affected):
        status = "partial"
    else:
        status = "repair_not_found"

    metrics = Metrics(
        runtime_ms=0,
        states_explored=len(affected),
        changed_task_count=changed,
        heuristic="naive",
    )
    return NaiveRepairResult(assigned, metrics, reasons, status)


def naive_repair_response(request: Request) -> dict:
    result = solve_naive_repair(request)
    return build_result(
        request, result.status, result.assignments, result.metrics, result.reasons
    )
