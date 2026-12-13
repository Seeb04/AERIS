"""Candidate assignment generation shared by every search component."""

from __future__ import annotations

from datetime import datetime, timedelta

from .constraints import available_bays, candidate_teams
from .contracts import Assignment, Request, Task
from .time_model import iter_slot_starts


def build_domain(
    task: Task,
    request: Request,
    start_range: tuple[datetime, datetime] | None = None,
    max_domain: int | None = None,
) -> list[Assignment]:
    duration = timedelta(minutes=task.duration_minutes)
    earliest = max(task.window_start, request.horizon_start)
    latest = min(task.window_end, request.horizon_end) - duration
    if start_range is not None:
        earliest = max(earliest, start_range[0])
        latest = min(latest, start_range[1])
    if latest < earliest:
        return []

    limit = max_domain if max_domain is not None else request.limits.max_domain
    values: list[Assignment] = []

    for start in iter_slot_starts(earliest, latest, request.slot_minutes):
        end = start + duration
        if end > task.window_end or end > request.horizon_end:
            continue
        teams = candidate_teams(task, request.technicians, start, end)
        if not teams:
            continue
        bays = available_bays(task, request.bays, start, end)
        if not bays:
            continue
        for team in teams:
            for bay_id in bays:
                values.append(Assignment(task.id, start, end, team, bay_id))
                if len(values) >= limit:
                    return values

    return values
