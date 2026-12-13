from datetime import timedelta

from aeris_solver.contracts import TimeRange, WorkingHours
from aeris_solver.time_model import (
    DEFAULT_WORKING_HOURS,
    fits_working_hours,
    local_minutes,
    overlaps,
    resource_available,
)

from helpers import HORIZON_START, local

MONDAY_DAYSHIFT = (WorkingHours(0, 8 * 60, 18 * 60),)


def test_monday_shift_fits():
    assert fits_working_hours(local(8), local(9), MONDAY_DAYSHIFT)
    assert fits_working_hours(local(17), local(18), MONDAY_DAYSHIFT)


def test_outside_shift_is_rejected():
    assert not fits_working_hours(local(7), local(8), MONDAY_DAYSHIFT)
    assert not fits_working_hours(local(17), local(19), MONDAY_DAYSHIFT)


def test_cross_midnight_is_rejected():
    start = local(23)
    assert not fits_working_hours(start, start + timedelta(hours=2), DEFAULT_WORKING_HOURS)


def test_unavailability_blocks_a_resource():
    unavailable = (TimeRange(local(9), local(10)),)
    assert resource_available(local(8), local(9), MONDAY_DAYSHIFT, unavailable)
    assert not resource_available(local(9), local(10), MONDAY_DAYSHIFT, unavailable)
    assert not resource_available(local(8, 30), local(9, 30), MONDAY_DAYSHIFT, unavailable)


def test_overlap_is_half_open():
    start = local(9)
    assert overlaps(start, start + timedelta(hours=1), start, start + timedelta(hours=1))
    assert not overlaps(
        start,
        start + timedelta(hours=1),
        start + timedelta(hours=1),
        start + timedelta(hours=2),
    )


def test_local_minutes_maps_pkt_to_utc():
    day, minutes = local_minutes(HORIZON_START)
    assert (day, minutes) == (0, 8 * 60)
