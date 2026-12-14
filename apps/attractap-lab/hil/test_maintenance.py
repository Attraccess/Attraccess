"""Maintenance, problem reports and faults at the real Touch reader (ATT-1567).

The administrator signs in with an emulated card and does the everyday work behind the gear by touch:
reads the reason, types one, starts and finishes a maintenance, handles a problem report and marks a
machine as healthy. Every step is checked on the server. Pictures of the screens are in the artifacts
(manage-*.png), and the reader's internal heap is checked over all of it (ram-maintenance.json).
"""

import time

import pytest

from test_nfc_cards import MANAGE, login, sign_out, signed_in, wait_idle
from test_nfc_flows import enroll_card, make_factory
from test_ram import Workload, tap_resource

PROFILE = "carol"
MACHINE = "Lab Laser"


def wait_until(done, what, timeout=15):
    deadline = time.monotonic() + timeout
    while not done():
        assert time.monotonic() < deadline, f"waited {timeout}s for {what}"
        time.sleep(0.3)


@pytest.fixture
def picture(hooks, artifacts):
    def save(name):
        time.sleep(0.5)  # a screen change may still be drawing
        hooks.screenshot().save(artifacts / f"manage-{name}.png")
    return save


@pytest.fixture
def manager(api, admin, reader, resource, laser, emulator, hooks):
    """The administrator has a card and an English reader; the machine has nothing open."""
    status, me = api.call("GET", "/users/me", token=admin)
    assert status == 200, me

    def clean():
        api.sql("UPDATE resource_maintenance SET \"completedAt\" = now() WHERE \"resourceId\" = ? AND \"completedAt\" IS NULL",
                laser["id"])
        api.sql('DELETE FROM resource_maintenance_request WHERE "resourceId" = ? AND status = \'open\'', laser["id"])
        api.sql('DELETE FROM resource_health_state WHERE "resourceId" = ?', laser["id"])

    clean()
    make_factory(api, emulator, PROFILE)
    enroll_card(api, admin, reader, emulator, hooks, me["id"], PROFILE)
    yield me
    # A reader that does not answer must not leave its machine in maintenance for the next test.
    try:
        if signed_in(hooks):
            sign_out(hooks)
    finally:
        clean()
        make_factory(api, emulator, PROFILE)


def maintenances(api, machine):
    found, _ = api.sql('SELECT id, reason, "endTime", "completedAt" FROM resource_maintenance '
                       'WHERE "resourceId" = ? ORDER BY id', machine)
    return found


def open_machine(reader, emulator, hooks):
    wait_idle(hooks)
    login(reader, emulator, hooks, PROFILE)
    tap_resource(hooks, MACHINE)
    hooks.wait_for(MANAGE, match="contains", timeout=15)


def test_maintenance_at_the_reader(api, admin, reader, laser, manager, users, emulator, hooks, picture, artifacts):
    machine = laser["id"]
    before = len(maintenances(api, machine))
    with Workload("maintenance", reader["console"], artifacts) as workload:
        # Start one with a typed reason and an expected end.
        open_machine(reader, emulator, hooks)
        hooks.tap_text(MANAGE, "contains")
        hooks.wait_for("Start maintenance", match="contains", timeout=15)
        picture("menu")
        hooks.tap_text("Start maintenance", "contains")
        hooks.tap_text("Your own text", "contains", timeout=10)
        hooks.wait_for("Apply", timeout=10)
        for key in "motor":
            hooks.tap_text(key)
        picture("typing")
        hooks.tap_text("Apply")
        hooks.tap_text("1 day", timeout=10)
        picture("start")
        hooks.tap_text("Start now")
        wait_until(lambda: len(maintenances(api, machine)) == before + 1, "the maintenance on the server")
        _, reason, end, completed = maintenances(api, machine)[-1]
        assert reason == "motor" and end and not completed
        workload.sample()

        # Everybody sees the reason, also without signing in.
        hooks.wait_for("motor", match="contains", screen="ResourceDetailsScreen", timeout=15)
        picture("in-maintenance")
        sign_out(hooks)
        wait_idle(hooks)
        tap_resource(hooks, MACHINE)
        hooks.wait_for(screen="Lockscreen", timeout=10)
        picture("locked")  # plain text is no widget: this picture is the evidence for the reason
        hooks.tap(42, 42)  # back

        # Finish it.
        open_machine(reader, emulator, hooks)
        hooks.tap_text(MANAGE, "contains")
        hooks.tap_text("Finish maintenance", "contains", timeout=15)
        hooks.wait_for("Finish", timeout=10)
        picture("finish")
        hooks.tap_text("Finish")
        wait_until(lambda: maintenances(api, machine)[-1][3] is not None, "the finished maintenance")
        workload.sample()

        # A problem report becomes a maintenance.
        wait_until(lambda: hooks.screen() == "ResourceDetailsScreen", "the details after finishing")
        status, body = api.call("POST", f"/resources/{machine}/maintenance-requests",
                                {"reason": "The fan makes a grinding noise."}, token=api.login("alice"))
        assert status == 201, body
        hooks.tap_text(MANAGE, "contains", timeout=15)
        hooks.tap_text("Reported problems", "contains", timeout=15)
        hooks.wait_for("Dismiss", timeout=15)
        picture("report")
        hooks.tap_text("Start maintenance")
        hooks.tap_text("Start now", timeout=10)
        wait_until(lambda: len(maintenances(api, machine)) == before + 2, "the maintenance from the report")
        assert maintenances(api, machine)[-1][1] == "The fan makes a grinding noise."
        sign_out(hooks, timeout=20)
        api.sql('UPDATE resource_maintenance SET "completedAt" = now() WHERE "resourceId" = ?', machine)

        # A fault is gone after one confirmation.
        api.sql('INSERT INTO resource_health_state ("resourceId", identifier, status, reason, source, "lastReportedAt") '
                "VALUES (?, 'Cooling', 'unhealthy', 'No signal', 'payload', now())", machine)
        open_machine(reader, emulator, hooks)
        hooks.tap_text("No signal", "contains", timeout=15)  # the card; the page behind it has the button
        hooks.wait_for("Mark as healthy", timeout=15)
        picture("fault")
        hooks.tap_text("Mark as healthy")
        hooks.tap_text("It works", timeout=10)
        wait_until(lambda: not api.sql('SELECT id FROM resource_health_state WHERE "resourceId" = ? '
                                       "AND status = 'unhealthy'", machine)[0], "the removed fault")
        workload.sample()
        sign_out(hooks, timeout=20)
        wait_idle(hooks)
