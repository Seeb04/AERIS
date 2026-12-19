import pytest
from datetime import timedelta

from aeris_solver.contracts import ContractError, parse_request
from aeris_solver.csp import solve_csp

from helpers import HORIZON_START, assignment, make_request, task, tech


def test_unknown_prerequisite_is_rejected():
    data = make_request(
        tasks=[task("T1", prerequisites=("missing",))],
        technicians=[tech("tech-1")],
    )
    with pytest.raises(ContractError, match="unknown prerequisite"):
        parse_request(data)


def test_duplicate_task_ids_are_rejected():
    data = make_request(
        tasks=[task("T1"), task("T1")],
        technicians=[tech("tech-1")],
    )
    with pytest.raises(ContractError, match="unique"):
        parse_request(data)


def test_naive_datetime_is_rejected():
    data = make_request(tasks=[task("T1")], technicians=[tech("tech-1")])
    data["horizon"]["startAt"] = "2026-12-14T08:00:00"
    with pytest.raises(ContractError, match="UTC offset"):
        parse_request(data)


def test_repair_requires_affected_tasks():
    data = make_request(
        tasks=[task("T1")],
        technicians=[tech("tech-1")],
        mode="repair",
    )
    with pytest.raises(ContractError, match="affectedTaskIds"):
        parse_request(data)


def test_duplicate_existing_approved_assignments_are_rejected():
    duplicate = assignment(
        "T1",
        ("tech-1",),
        HORIZON_START,
        HORIZON_START + timedelta(hours=1),
    )
    data = make_request(tasks=[task("T1")], technicians=[tech("tech-1")])
    data["existingApprovedAssignments"] = [duplicate, dict(duplicate)]
    with pytest.raises(ContractError, match="duplicate existing approved assignment"):
        parse_request(data)


def test_prerequisite_cycle_is_rejected():
    data = make_request(
        tasks=[task("T1", prerequisites=("T2",)), task("T2", prerequisites=("T1",))],
        technicians=[tech("tech-1"), tech("tech-2")],
    )
    request = parse_request(data)
    with pytest.raises(ContractError, match="cycle"):
        solve_csp(request)
