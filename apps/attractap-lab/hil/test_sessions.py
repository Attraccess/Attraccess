"""Sessions at the real Touch reader (ATT-1569): sessions on other machines, stop warnings, other people's sessions.

The administrator has a card and, at the same time, a full reader: ten machines, many running sessions on one
of them, and own sessions on machines that are not at this reader. Pictures of the screens are in the artifacts
(sessions-*.png), and the reader's internal heap is checked over all of it (ram-sessions.json).
"""

import time

import pytest

from attractap_lab.reader_screen import find

from test_maintenance import wait_until
from test_nfc_cards import MANAGE, login, present, sign_out, signed_in, wait_idle
from test_nfc_flows import enroll_card, make_factory
from test_ram import ITERATIONS, KEPT_RESOURCES, Workload, create_resources, tap_resource

PROFILE = "carol"
MACHINE = "Lab Laser"
PEOPLE = 8
WARNING_SECONDS = 300
BACK = (42, 42)
HIDE = ("Hide", "Ausblenden")  # a signed-out reader speaks the server's default language


@pytest.fixture
def picture(hooks, artifacts):
    def save(name):
        time.sleep(0.5)  # a screen change may still be drawing
        hooks.screenshot().save(artifacts / f"sessions-{name}.png")
    return save


class Floor:
    """Sessions written straight into the run's database, so a stop can be any number of seconds away."""

    def __init__(self, api, admin, reader, attached):
        self.api, self.admin, self.reader, self.attached = api, admin, reader, attached

    def push(self):
        mark = self.reader["console"].mark()
        status, body = self.api.call("PATCH", f"/attractap/readers/{self.reader['id']}",
                                     {"name": "Lab Reader", "connectedResourceIds": self.attached}, token=self.admin)
        assert status == 200, body
        self.reader["console"].expect(rf"Resource list updated: {len(self.attached)} resources", mark, 60)

    def start(self, user, machine, stops_in):
        rows, _ = self.api.sql(
            'INSERT INTO resource_usage ("usageAction", "resourceId", "userId", "startTime", "isFinalized", "autoEndAt", '
            '"maxAutoEndAt") '
            "VALUES ('usage', ?, ?, now() - interval '20 minutes', true, "
            "date_trunc('milliseconds', now()) + ?::int * interval '1 second', "
            "date_trunc('milliseconds', now()) + interval '6 hours') RETURNING id", machine, user, stops_in)
        return rows[0][0]

    def seconds_left(self, usage):
        rows, _ = self.api.sql('SELECT extract(epoch FROM "autoEndAt" - now())::int FROM resource_usage WHERE id = ?', usage)
        return rows[0][0]

    def has_ended(self, usage):
        rows, _ = self.api.sql('SELECT "endTime" IS NOT NULL FROM resource_usage WHERE id = ?', usage)
        return rows[0][0]


@pytest.fixture
def floor(api, admin, reader, resource, laser, emulator, hooks):
    """Ten machines, eight people on one of them, and the administrator (with a card) at two machines elsewhere."""
    status, me = api.call("GET", "/users/me", token=admin)
    assert status == 200, me
    machines = create_resources(api, admin, KEPT_RESOURCES, lambda index: f"Lab machine {index:02d}")
    elsewhere, others = machines[:2], machines[2:]
    attached = [resource, laser["id"], *others]
    floor = Floor(api, admin, reader, attached)
    api.sql('UPDATE resource SET "maxParallelSessions" = 10, "maxSessionDurationMinutes" = 480, '
            '"askMaintenanceCheckOnSessionEnd" = false WHERE id = ?', laser["id"])
    floor.sessions = [floor.start(api.create_user(f"person{index}"), laser["id"], 3600 + 60 * index)
                      for index in range(PEOPLE)]
    floor.elsewhere = [floor.start(me["id"], machine, 7200) for machine in elsewhere]
    floor.me, floor.others = me["id"], others
    make_factory(api, emulator, PROFILE)
    enroll_card(api, admin, reader, emulator, hooks, me["id"], PROFILE)
    floor.push()
    yield floor
    emulator.command("remove")
    for machine in [laser["id"], *machines]:
        api.sql('UPDATE resource_usage SET "endTime" = now() WHERE "resourceId" = ? AND "endTime" IS NULL', machine)
    api.sql('UPDATE resource SET "maxParallelSessions" = 1, "maxSessionDurationMinutes" = NULL, '
            '"askMaintenanceCheckOnSessionEnd" = true WHERE id = ?', laser["id"])
    floor.attached = [resource, laser["id"]]
    floor.push()
    hide_warning(hooks)
    if signed_in(hooks):
        sign_out(hooks)
    make_factory(api, emulator, PROFILE)


def hide_warning(hooks):
    """Tap the warning away; True if there was one."""
    listing = hooks.widgets()
    text = next((text for text in HIDE if find(listing, text)), None)
    if text:
        hooks.tap_text(text)
    return bool(text)


def restarts(artifacts):
    return (artifacts / "reader-serial.log").read_bytes().count(b"rst:0x")


def back(hooks, screen):
    hooks.tap(*BACK)
    hooks.wait_for(screen=screen, timeout=10)


def open_other_sessions(hooks):
    tap_resource(hooks, MACHINE)
    hooks.tap_text(MANAGE, "contains", timeout=15)
    hooks.tap_text("Other sessions", "contains", timeout=15)
    hooks.wait_for("Extend", screen="OtherSessionsScreen", timeout=15)


def test_session_pages_give_their_memory_back(reader, floor, emulator, hooks, picture, artifacts):
    """Every new page, opened and closed ``HIL_RAM_ITERATIONS`` times with many sessions: no reset, no leak."""
    before = restarts(artifacts)
    with Workload("sessions", reader["console"], artifacts) as workload:
        for index in range(ITERATIONS):
            if not signed_in(hooks):
                login(reader, emulator, hooks, PROFILE)
                emulator.command("remove")
            hooks.tap_text("2 sessions on other machines", "contains", timeout=15)
            hooks.wait_for("Stop", screen="SessionsElsewhereScreen", timeout=10)
            if index == 0:
                picture("elsewhere")
            hooks.tap(*BACK)
            open_other_sessions(hooks)
            if index == 0:
                picture("others")
            hooks.swipe(240, 400, 240, 120)
            hooks.tap_text("Extend")
            hooks.wait_for("+1 h", screen="ExtendSessionScreen", timeout=10)
            hooks.tap_text("Back")
            hooks.wait_for(screen="OtherSessionsScreen", timeout=10)
            hooks.tap(*BACK)
            hooks.wait_for("Other sessions", match="contains", screen="ManageScreen", timeout=10)
            back(hooks, "ResourceDetailsScreen")
            hooks.tap(*BACK)
            time.sleep(0.5)
            if index % 5 == 4:
                workload.sample()
                sign_out(hooks)
                wait_idle(hooks)
        if signed_in(hooks):
            sign_out(hooks)
        wait_idle(hooks)
    assert restarts(artifacts) == before, "the reader restarted"


def test_extend_and_end_by_touch(reader, floor, emulator, hooks, picture):
    login(reader, emulator, hooks, PROFILE)
    emulator.command("remove")
    left = [floor.seconds_left(usage) for usage in floor.sessions]
    open_other_sessions(hooks)
    hooks.tap_text("Extend")
    hooks.tap_text("+1 h", timeout=10)
    # Any row: the hook taps the frontmost match, not the topmost one.
    wait_until(lambda: sum(floor.seconds_left(usage) > before + 3000 for usage, before in zip(floor.sessions, left)) == 1,
               "the extension of one person on the server")
    hooks.wait_for(screen="OtherSessionsScreen", timeout=15)
    picture("extended")
    running = [usage for usage in floor.sessions if not floor.has_ended(usage)]
    hooks.tap_text("End", timeout=10)
    hooks.wait_for("Cancel", timeout=10)
    picture("end-question")
    hooks.tap_text("End")
    # Ending shows "Usage ended" once the refreshed list is here, then returns to the page by itself. The page
    # is still on screen before that, and a tap on Back in between would only dismiss the notice. Look for the
    # notice first: it is gone again by the time the server check has finished.
    hooks.wait_for(screen="StatusScreen", timeout=15)
    wait_until(lambda: sum(map(floor.has_ended, running)) == 1, "the ended session on the server")
    hooks.wait_for(screen="OtherSessionsScreen", timeout=15)
    back(hooks, "ManageScreen")
    sign_out(hooks)

    login(reader, emulator, hooks, PROFILE)
    emulator.command("remove")
    hooks.tap_text("2 sessions on other machines", "contains", timeout=15)
    hooks.tap_text("Stop", timeout=10)
    hooks.wait_for("Cancel", timeout=10)
    picture("elsewhere-question")
    hooks.tap_text("End")
    wait_until(lambda: sum(map(floor.has_ended, floor.elsewhere)) == 1, "the stopped session elsewhere")
    sign_out(hooks, timeout=20)


@pytest.fixture
def silent_device(api, admin, laser):
    """Ending a session on the laser switches off a device that does not answer."""
    status, device = api.call("POST", "/devices/http", {"name": "Silent plug", "definition": {
        "actions": [{"key": "off", "name": "Off", "request": {"connectionId": None, "path": "http://127.0.0.1:9/off"}}],
    }}, token=admin)
    assert status == 201, device
    flows = f"/resources/{laser['id']}/flows"
    status, flow = api.call("POST", flows, {"name": "Lab silent plug"}, token=admin)
    assert status == 201, flow
    nodes = [{"id": "lab-stopped", "type": "input.resource.usage.stopped", "position": {"x": 0, "y": 0}, "data": {}},
             {"id": "lab-off", "type": "output.device.control", "position": {"x": 0, "y": 200},
              "data": {"provider": "http", "deviceId": device["id"], "parts": ["main"], "action": "off", "label": "off",
                       "failureBehavior": "fail-flow"}}]
    edges = [{"id": "lab-edge", "source": "lab-stopped", "target": "lab-off",
              "sourceHandle": "output", "targetHandle": "input"}]
    status, body = api.call("PUT", f"{flows}/{flow['id']}/canvas", {"nodes": nodes, "edges": edges}, token=admin)
    assert status == 200, body
    yield device["id"]
    api.call("DELETE", f"{flows}/{flow['id']}", token=admin)
    api.call("DELETE", f"/devices/http/{device['id']}", token=admin)


def test_end_that_a_device_prevents_can_be_forced(reader, floor, silent_device, emulator, hooks, picture):
    login(reader, emulator, hooks, PROFILE)
    emulator.command("remove")
    running = [usage for usage in floor.sessions if not floor.has_ended(usage)]
    open_other_sessions(hooks)
    hooks.tap_text("End", timeout=10)
    hooks.wait_for("Cancel", timeout=10)
    hooks.tap_text("End")
    hooks.wait_for("End anyway", screen="SessionEndFailureScreen", timeout=30)
    picture("end-failed")
    assert not any(map(floor.has_ended, running)), "the first failed try ended a session"
    hooks.tap_text("End anyway")
    hooks.wait_for("Cancel", timeout=10)
    picture("force-question")
    hooks.tap_text("End")
    wait_until(lambda: sum(map(floor.has_ended, running)) == 1, "the forced end on the server")
    picture("forced")
    sign_out(hooks, timeout=20)


def warn(floor, hooks, machine):
    """Own session on ``machine`` that reaches the five-minute mark a few seconds from now."""
    wait_idle(hooks)
    usage = floor.start(floor.me, machine, WARNING_SECONDS + 12)
    floor.push()
    hooks.wait_for(screen="StopWarningScreen", timeout=40)
    return usage


def test_card_on_the_stop_warning_extends(reader, floor, emulator, hooks, picture, screenshot):
    """The full screen counts down while the card is read; the card leads to extending, twice in a row."""
    machine = floor.others[0]
    floor.api.sql('UPDATE resource SET "maxSessionDurationMinutes" = 480 WHERE id = ?', machine)
    for index in range(2):
        usage = warn(floor, hooks, machine)
        if index == 0:
            picture("warning")
            screenshot("stop-warning-camera")
        present(emulator, PROFILE)
        hooks.wait_for("+1 h", screen="ExtendSessionScreen", timeout=15)
        emulator.command("remove")
        if index == 0:
            picture("warning-extend")
        hooks.tap_text("+1 h")
        wait_until(lambda: floor.seconds_left(usage) > 3600, "the extension on the server")
        floor.api.sql('UPDATE resource_usage SET "endTime" = now() WHERE id = ?', usage)
        floor.push()
        sign_out(hooks, timeout=20)


def test_stop_warning_is_hidden_by_touch_and_stays_on_the_lock_screen(reader, floor, emulator, hooks, picture, screenshot):
    machine = floor.others[0]
    floor.api.sql('UPDATE resource SET "maxSessionDurationMinutes" = 480 WHERE id = ?', machine)
    warn(floor, hooks, machine)
    assert hide_warning(hooks)
    wait_idle(hooks)
    picture("list-after-hide")
    tap_resource(hooks, "Lab machine 02")
    hooks.wait_for(screen="Lockscreen", timeout=10)
    picture("lock-screen")
    screenshot("stop-lock-camera")
    present(emulator, PROFILE)
    hooks.wait_for("+1 h", screen="ExtendSessionScreen", timeout=15)
    emulator.command("remove")
    hooks.tap_text("Back")
    sign_out(hooks, timeout=20)
    assert not hide_warning(hooks), "a hidden warning came back"
