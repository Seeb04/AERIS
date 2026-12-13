"""CSP initial scheduling: backtracking, MRV, forward checking."""

from __future__ import annotations

from dataclasses import dataclass

from .constraints import (
    assignment_conflicts,
    consume_parts,
    initial_parts,
    topological_order,
)
from .contracts import Assignment, Metrics, Request, Task
from .domains import build_domain
from .metrics import SearchTimer
from .result import build_result, unscheduled_reason


@dataclass
class CSPResult:
    assignments: dict[str, Assignment]
    metrics: Metrics
    reasons: dict[str, str]
    status: str


def solve_csp(request: Request) -> CSPResult:
    timer = SearchTimer(limit_ms=request.limits.max_runtime_ms)
    tasks = topological_order(request.tasks)
    task_map = request.task_map()
    domains = {task.id: build_domain(task, request) for task in tasks}
    remaining_parts = initial_parts(request.parts)

    best: dict[str, Assignment] = {}
    best_count = -1
    states = 0
    backtracks = 0
    timed_out = False
    existing = request.existing_assignments

    def consistent(task: Task, value: Assignment, assigned: dict[str, Assignment], remaining: dict[str, int]) -> bool:
        merged = dict(existing)
        merged.update(assigned)
        return not assignment_conflicts(task, value, merged, task_map, remaining)

    def select(assigned: dict[str, Assignment], remaining: dict[str, int]):
        best_task: Task | None = None
        best_values: list[Assignment] | None = None
        best_key: tuple[int, int, str] | None = None
        for task in tasks:
            if task.id in assigned:
                continue
            if any(prerequisite not in assigned for prerequisite in task.prerequisites):
                continue
            values = [
                value
                for value in domains[task.id]
                if consistent(task, value, assigned, remaining)
            ]
            key = (len(values), -task.duration_minutes, task.id)
            if best_key is None or key < best_key:
                best_key, best_task, best_values = key, task, values
        return best_task, best_values or []

    def search(assigned: dict[str, Assignment], remaining: dict[str, int]) -> bool:
        nonlocal states, backtracks, timed_out, best, best_count
        states += 1
        if states > request.limits.max_states:
            timed_out = True
            return False
        if states % 256 == 0 and timer.expired():
            timed_out = True
            return False
        if len(assigned) == len(tasks):
            return True

        task, values = select(assigned, remaining)
        if task is None:
            return len(assigned) == len(tasks)

        for value in values:
            assigned[task.id] = value
            if len(assigned) > best_count:
                best = dict(assigned)
                best_count = len(assigned)
            if search(assigned, consume_parts(task, remaining)):
                return True
            del assigned[task.id]
            backtracks += 1
            if timed_out:
                return False
        return False

    solved = search({}, remaining_parts)

    if solved:
        status = "feasible"
        assignments = best
    elif timed_out:
        status = "timeout"
        assignments = best
    elif best_count > 0:
        status = "partial"
        assignments = best
    else:
        status = "infeasible"
        assignments = {}

    reasons = {
        task.id: unscheduled_reason(task, request, assignments, len(domains[task.id]))
        for task in request.tasks
        if task.id not in assignments
    }
    metrics = Metrics(
        runtime_ms=timer.elapsed_ms,
        states_explored=states,
        backtracks=backtracks,
        heuristic="mrv-forward-checking",
    )
    return CSPResult(assignments, metrics, reasons, status)


def csp_response(request: Request) -> dict:
    result = solve_csp(request)
    return build_result(
        request,
        result.status,
        result.assignments,
        result.metrics,
        result.reasons,
    )
