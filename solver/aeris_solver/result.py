"""Response construction shared by CSP and A*."""

from __future__ import annotations

from typing import Any

from .contracts import Assignment, Metrics, Request, Task, assignment_to_dict


def unscheduled_reason(
    task: Task,
    request: Request,
    assigned: dict[str, Assignment],
    domain_size: int,
) -> str:
    if domain_size == 0:
        if task.prerequisites:
            missing = [item for item in task.prerequisites if item not in assigned]
            if missing:
                return f"no feasible slot, team, or bay; prerequisite {missing[0]} is unscheduled"
        return "no feasible slot, team, or bay within the window"
    if any(
        request.part_map().get(requirement.part_id, 0) < requirement.quantity
        for requirement in task.parts
    ):
        return "insufficient parts in the snapshot"
    return "no conflict-free assignment found"


def build_result(
    request: Request,
    status: str,
    assignments: dict[str, Assignment],
    metrics: Metrics | None = None,
    reasons: dict[str, str] | None = None,
    changes: list[dict[str, Any]] | None = None,
    remaining_conflicts: list[str] | None = None,
) -> dict[str, Any]:
    ordered = [assignment_to_dict(assignments[task.id]) for task in request.tasks if task.id in assignments]
    unscheduled = []
    for task in request.tasks:
        if task.id in assignments:
            continue
        reason = (reasons or {}).get(task.id, "not scheduled")
        unscheduled.append({"taskId": task.id, "reason": reason, "conflicts": []})

    metrics = metrics or Metrics()
    return {
        "requestId": request.request_id,
        "status": status,
        "assignments": ordered,
        "unscheduled": unscheduled,
        "changes": changes or [],
        "remainingConflicts": remaining_conflicts or [],
        "metrics": {
            "runtimeMs": metrics.runtime_ms,
            "statesExplored": metrics.states_explored,
            "backtracks": metrics.backtracks,
            "changedTaskCount": metrics.changed_task_count,
            "disruptionCost": round(metrics.disruption_cost, 3),
            "heuristic": metrics.heuristic,
        },
    }
