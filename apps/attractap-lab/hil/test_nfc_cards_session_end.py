"""The reader's "Is the machine OK?" question before the card holder's own session ends.

The other tests answer "Machine is OK". These cover the rest: Cancel, "Needs maintenance" with a
reason typed on the on-screen keyboard, and a question nobody answers.

The file name sorts it right after ``test_nfc_cards.py``, which enrolls alice's card.
"""

import time

import pytest

from test_nfc_cards import (
    CHECK_SCREEN, IDLE_SCREEN, SESSION_TIMEOUT_SECONDS, ask_to_end_session, login, requires, sign_out, signed_in,
    wait_for_usage,
)

REASON_SCREEN = "MaintenanceReasonScreen"
SUMMARY_SCREEN = "SessionSummaryScreen"
# Typed key by key on the reader's keyboard; the reader asks for at least three characters.
REASON = "saw"


@pytest.fixture
def laser_session(api, admin, reader, resource, laser, emulator, users, state, hooks):
    """Alice's running session on the laser, started by touch; yields its usage id."""
    requires(state, "alice-card")
    login(reader, emulator, hooks)
    try:
        hooks.tap_text("Lab Laser", "contains")
        hooks.tap_text("Use resource", timeout=10)
        usage = wait_for_usage(api, admin, laser["id"], lambda usage: usage is not None)
        assert usage["userId"] == users["alice"], usage
        yield usage["id"]
    finally:
        # A failed test may leave the session open; the next test's reset ends it, with a signed-out reader.
        time.sleep(2)
        if signed_in(hooks):
            sign_out(hooks)


def running_usage(api, admin, resource_id):
    status, active = api.call("GET", f"/resources/{resource_id}/usage/active", token=admin)
    assert status == 200, active
    usage = (active or {}).get("usage")
    return usage and usage["id"]


def open_requests(api, admin, resource_id):
    status, page = api.call("GET", f"/resources/{resource_id}/maintenance-requests", token=admin)
    assert status == 200, page
    return page["data"]


def new_requests(api, admin, resource_id, before):
    return [request for request in open_requests(api, admin, resource_id) if request["id"] not in before]


def test_needs_maintenance_files_a_request_and_ends_the_session(api, admin, laser, users, laser_session, hooks,
                                                                screenshot):
    before = {request["id"] for request in open_requests(api, admin, laser["id"])}
    ask_to_end_session(hooks)
    screenshot("session-end-check")
    assert running_usage(api, admin, laser["id"]) == laser_session, "the session ended before the answer"
    hooks.tap_text("Cancel")
    hooks.wait_for("End session", timeout=10)
    assert running_usage(api, admin, laser["id"]) == laser_session, "Cancel ended the session"

    ask_to_end_session(hooks)
    hooks.tap_text("Needs maintenance")
    hooks.wait_for("Next", screen=REASON_SCREEN, timeout=10)
    for key in REASON:
        hooks.tap_text(key)
    screenshot("session-end-reason")
    assert running_usage(api, admin, laser["id"]) == laser_session, "the session ended before the reason"
    hooks.tap_text("Next")
    try:
        hooks.wait_for(screen=SUMMARY_SCREEN, timeout=20)
        # The widget hooks list only what can be touched, not the summary's texts: the picture shows what it says.
        screenshot("session-end-filed")
        wait_for_usage(api, admin, laser["id"], lambda usage: usage is None)
        created = new_requests(api, admin, laser["id"], before)
        assert [request["reason"] for request in created] == [REASON], created
        assert created[0]["createdByUser"]["id"] == users["alice"], created
    finally:
        # Read again: the request may be filed although a wait above failed.
        for request in new_requests(api, admin, laser["id"], before):
            status, body = api.call("POST", f"/resources/{laser['id']}/maintenance-requests/{request['id']}/resolve",
                                    {"action": "dismiss"}, token=admin)
            assert status in (200, 201), body


def test_unanswered_check_signs_out_and_keeps_the_session(api, admin, laser, laser_session, hooks):
    """Nobody answers: the question must not hold the reader, and nothing is ended or filed."""
    before = open_requests(api, admin, laser["id"])
    # Taken before the tap that restarts the reader's sign-in timeout, so the reader can never seem early.
    tapped = time.monotonic()
    ask_to_end_session(hooks)
    while True:
        listing = hooks.widgets()
        if listing["screen"] == IDLE_SCREEN and not signed_in(hooks):
            break
        assert time.monotonic() - tapped < SESSION_TIMEOUT_SECONDS + 15, f"reader stayed on {listing['screen']}"
        time.sleep(2)
    assert time.monotonic() - tapped >= SESSION_TIMEOUT_SECONDS, f"the reader left {CHECK_SCREEN} early"
    assert running_usage(api, admin, laser["id"]) == laser_session
    assert open_requests(api, admin, laser["id"]) == before
    status, body = api.call("PUT", f"/resources/{laser['id']}/usage/end", {"usageId": laser_session}, token=admin)
    assert status == 200, body
