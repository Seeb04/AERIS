from aeris_solver.constraints import schedule_conflicts
from aeris_solver.contracts import parse_request
from aeris_solver.csp import solve_csp

from helpers import bay, make_request, task, tech


def _solve(data):
    request = parse_request(data)
    return request, solve_csp(request)


def test_feasible_schedule_covers_every_task():
    request, result = _solve(
        make_request(
            tasks=[task("T1"), task("T2")],
            technicians=[tech("tech-1"), tech("tech-2")],
            bays=[bay("bay-1")],
        )
    )
    assert result.status == "feasible"
    assert set(result.assignments) == {"T1", "T2"}
    assert schedule_conflicts(request.tasks, result.assignments, request.parts) == []


def test_qualification_constraint_selects_the_right_technician():
    _, result = _solve(
        make_request(
            tasks=[task("T1", qualifications=(("electrical", 1),))],
            technicians=[tech("tech-1", ("general",)), tech("tech-2", ("electrical",))],
        )
    )
    assert result.status == "feasible"
    assert result.assignments["T1"].technician_ids == ("tech-2",)


def test_prerequisite_finishes_before_dependent_starts():
    _, result = _solve(
        make_request(
            tasks=[task("T1", duration=60), task("T2", duration=60, prerequisites=("T1",))],
            technicians=[tech("tech-1")],
            bays=[bay("bay-1")],
        )
    )
    assert result.status == "feasible"
    first = result.assignments["T1"]
    second = result.assignments["T2"]
    assert first.end <= second.start


def test_parts_shortage_returns_a_partial_schedule():
    _, result = _solve(
        make_request(
            tasks=[task("T1", parts=(("P1", 1),)), task("T2", parts=(("P1", 1),))],
            technicians=[tech("tech-1"), tech("tech-2")],
            parts=[{"id": "P1", "availableQty": 1}],
        )
    )
    assert result.status == "partial"
    assert len(result.assignments) == 1
    assert len(result.reasons) == 1


def test_unsatisfiable_qualification_is_reported():
    _, result = _solve(
        make_request(
            tasks=[task("T1", qualifications=(("avionics", 1),))],
            technicians=[tech("tech-1", ("general",))],
        )
    )
    assert result.status == "infeasible"
    assert "T1" in result.reasons
    assert "no feasible slot" in result.reasons["T1"]


def test_state_limit_is_reported_as_timeout():
    _, result = _solve(
        make_request(
            tasks=[task("T1"), task("T2")],
            technicians=[tech("tech-1"), tech("tech-2")],
            limits={"maxStates": 1},
        )
    )
    assert result.status == "timeout"
    assert result.metrics.states_explored >= 1


def test_solver_is_deterministic():
    data = make_request(
        tasks=[task("T1"), task("T2"), task("T3")],
        technicians=[tech("tech-1"), tech("tech-2")],
        bays=[bay("bay-1")],
    )
    _, first = _solve(data)
    _, second = _solve(data)
    assert first.assignments == second.assignments


def test_independent_tasks_may_overlap():
    _, result = _solve(
        make_request(
            tasks=[task("T1"), task("T2")],
            technicians=[tech("tech-1"), tech("tech-2")],
        )
    )
    assert result.assignments["T1"].start == result.assignments["T2"].start
