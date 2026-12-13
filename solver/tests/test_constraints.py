from aeris_solver.constraints import (
    available_bays,
    candidate_teams,
    schedule_conflicts,
    topological_order,
)
from aeris_solver.contracts import Assignment, parse_request

from helpers import assignment, bay, make_request, task, tech, local


def _request(task_defs, techs, bays=()):
    return parse_request(make_request(tasks=list(task_defs), technicians=list(techs), bays=list(bays)))


def test_team_matches_the_required_qualification():
    request = _request(
        [task("T1", qualifications=(("electrical", 1),))],
        [tech("tech-1", ("general",)), tech("tech-2", ("electrical", "general"))],
    )
    teams = candidate_teams(request.tasks[0], request.technicians, local(9), local(10))
    assert teams == [("tech-2",)]


def test_mixed_qualification_team_uses_distinct_people():
    request = _request(
        [task("T1", qualifications=(("electrical", 1), ("general", 1)))],
        [tech("tech-1", ("general",)), tech("tech-2", ("electrical", "general"))],
    )
    teams = candidate_teams(request.tasks[0], request.technicians, local(9), local(10))
    assert teams == [("tech-1", "tech-2")]


def test_missing_qualification_yields_no_team():
    request = _request(
        [task("T1", qualifications=(("avionics", 1),))],
        [tech("tech-1", ("general",))],
    )
    assert candidate_teams(request.tasks[0], request.technicians, local(9), local(10)) == []


def test_bay_requirement_respects_availability():
    request = _request(
        [task("T1", bay_required=True)],
        [tech("tech-1")],
        [bay("bay-1"), bay("bay-2", unavailable=((local(9), local(10)),))],
    )
    assert available_bays(request.tasks[0], request.bays, local(9), local(10)) == ["bay-1"]
    assert available_bays(request.tasks[0], request.bays, local(11), local(12)) == [
        "bay-1",
        "bay-2",
    ]


def test_schedule_conflicts_flags_double_booking():
    request = _request(
        [task("T1"), task("T2")],
        [tech("tech-1")],
    )
    assignments = {
        "T1": Assignment("T1", local(9), local(10), ("tech-1",), None),
        "T2": Assignment("T2", local(9, 30), local(10, 30), ("tech-1",), None),
    }
    conflicts = schedule_conflicts(request.tasks, assignments, request.parts)
    assert any("booked by" in conflict for conflict in conflicts)


def test_topological_order_puts_prerequisites_first():
    request = _request(
        [task("T3", prerequisites=("T2",)), task("T2", prerequisites=("T1",)), task("T1")],
        [tech("tech-1")],
    )
    assert [task.id for task in topological_order(request.tasks)] == ["T1", "T2", "T3"]
