from aeris_solver.astar import solve_repair
from aeris_solver.constraints import schedule_conflicts
from aeris_solver.contracts import parse_request
from aeris_solver.repair_baseline import solve_naive_repair

from helpers import assignment, local, make_request, task, tech


def _repair_request(techs, tasks, baseline, affected):
    return parse_request(
        make_request(
            tasks=tasks,
            technicians=techs,
            mode="repair",
            baseline=baseline,
            affected=affected,
        )
    )


def test_astar_moves_the_conflicted_task():
    request = _repair_request(
        [tech("tech-1", unavailable=((local(9), local(10)),)), tech("tech-2")],
        [task("T1"), task("T2")],
        [assignment("T1", ("tech-1",), local(9), local(10)), assignment("T2", ("tech-1",), local(10), local(11))],
        ["T1"],
    )
    result = solve_repair(request)
    assert result.status == "repaired"
    assert result.assignments["T1"].start != local(9)
    assert result.assignments["T2"].start == local(10)
    assert result.changes and result.changes[0]["taskId"] == "T1"
    assert schedule_conflicts(request.tasks, result.assignments, request.parts) == []


def test_astar_reports_when_no_repair_exists():
    request = _repair_request(
        [tech("tech-1", unavailable=((local(8), local(18)),))],
        [task("T1")],
        [assignment("T1", ("tech-1",), local(9), local(10))],
        ["T1"],
    )
    result = solve_repair(request)
    assert result.status == "repair_not_found"
    assert result.assignments == {}
    assert result.changes == []
    assert result.remaining_conflicts


def test_repair_includes_dependent_tasks():
    request = _repair_request(
        [tech("tech-1", unavailable=((local(9), local(10)),)), tech("tech-2")],
        [task("T1", duration=60), task("T2", duration=60, prerequisites=("T1",))],
        [assignment("T1", ("tech-1",), local(9), local(10)), assignment("T2", ("tech-1",), local(10), local(11))],
        ["T1"],
    )
    result = solve_repair(request)
    assert result.status == "repaired"
    assert result.assignments["T1"].end <= result.assignments["T2"].start
    assert {change["taskId"] for change in result.changes} <= {"T1", "T2"}


def test_astar_keeps_untouched_tasks_in_place():
    request = _repair_request(
        [tech("tech-1", unavailable=((local(9), local(10)),)), tech("tech-2")],
        [task("T1"), task("T2")],
        [assignment("T1", ("tech-1",), local(9), local(10)), assignment("T2", ("tech-1",), local(10), local(11))],
        ["T1"],
    )
    result = solve_repair(request)
    assert result.assignments["T2"] == request.baseline_assignments["T2"]


def test_naive_repair_is_deterministic_baseline():
    request = _repair_request(
        [tech("tech-1", unavailable=((local(9), local(10)),)), tech("tech-2")],
        [task("T1")],
        [assignment("T1", ("tech-1",), local(9), local(10))],
        ["T1"],
    )
    first = solve_naive_repair(request)
    second = solve_naive_repair(request)
    assert first.assignments == second.assignments
    assert first.status == "repaired"
