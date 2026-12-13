"""First-fit scheduling baseline used for comparison with CSP."""

from __future__ import annotations

from dataclasses import dataclass

from .constraints import (
    assignment_conflicts,
    consume_parts,
    initial_parts,
    topological_order,
)
from .contracts import Assignment, Metrics, Request
from .domains import build_domain
from .metrics import SearchTimer
from .result import build_result, unscheduled_reason


@dataclass
class BaselineResult:
    assignments: dict[str, Assignment]
    metrics: Metrics
    reasons: dict[str, str]


def solve_baseline(request: Request) -> BaselineResult:
    timer = SearchTimer(limit_ms=request.limits.max_runtime_ms)
    task_map = request.task_map()
    remaining = initial_parts(request.parts)
    assigned: dict[str, Assignment] = {}
    reasons: dict[str, str] = {}
    states = 0

    for task in topological_order(request.tasks):
        domain = build_domain(task, request)
        states += 1
        chosen: Assignment | None = None
        for value in domain:
            if assignment_conflicts(task, value, assigned, task_map, remaining):
                continue
            if task.prerequisites and not all(p in assigned for p in task.prerequisites):
                continue
            chosen = value
            break
        if chosen is None or timer.expired():
            reasons[task.id] = unscheduled_reason(task, request, assigned, len(domain))
            continue
        assigned[task.id] = chosen
        remaining = consume_parts(task, remaining)

    metrics = Metrics(
        runtime_ms=timer.elapsed_ms,
        states_explored=states,
        backtracks=0,
        heuristic="first-fit",
    )
    return BaselineResult(assigned, metrics, reasons)


def baseline_response(request: Request) -> dict:
    result = solve_baseline(request)
    status = "feasible" if len(result.assignments) == len(request.tasks) else "partial"
    return build_result(request, status, result.assignments, result.metrics, result.reasons)
