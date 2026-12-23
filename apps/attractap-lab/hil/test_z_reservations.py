"""Sliding a booking along the day bar of the reservations plugin on the real reader.

Opt-in: ``HIL_RESERVATIONS=1`` makes ``run.sh`` build the reservations plugin of this checkout into the API it starts.
carol books a time tomorrow through the plugin's REST API, opens it on the reader and changes it on the "Change
booking" screen. A finger slides along the bar: the reader sends exactly one tap, with the minute where the finger
let go, and the server answers with the booking's middle there. A plain tap still picks. Every step is on the wire
(the lab API's wiretap) and in the artifacts (reservations-*.png).
"""

import datetime
import os
import re
import time

import pytest

from attractap_lab.reader_screen import find

from test_nfc_cards import enroll, sign_out, signed_in
from test_nfc_flows import make_factory
from test_ram import tap_resource
from test_z_billing import sign_in

pytestmark = pytest.mark.skipif(os.environ.get("HIL_RESERVATIONS") != "1",
                                reason="needs HIL_RESERVATIONS=1: run.sh installs the reservations plugin")

MACHINE = "Lab Laser"
RANGE = re.compile(r"\d\d:\d\d-\d\d:\d\d")


def timeline_of(message):
    """The timeline node of a UI_SCREEN_OPEN on the wire."""
    def find_node(node):
        if node.get("t") == "timeline":
            return node
        return next((found for child in node.get("c", []) if (found := find_node(child))), None)
    return find_node(message["payload"]["body"])


@pytest.fixture
def booking(request, api, admin, reader, laser, emulator):
    """carol, with a card and an hour on the laser tomorrow, and reservations switched on there."""

    def switch_off():
        api.call("PUT", f"/reservations/resources/{laser['id']}/settings", {"enabled": False}, token=admin)
        emulator.command("remove")
        make_factory(api, emulator, "carol")

    # Also when the setup fails half way: the next module finds the laser and the card as they were.
    request.addfinalizer(switch_off)
    carol = api.create_user("carol")
    status, body = api.call("POST", f"/resources/{laser['id']}/introductions/{carol}/grant", {}, token=admin)
    assert status in (200, 201), body
    status, body = api.call("PUT", f"/reservations/resources/{laser['id']}/settings", {"enabled": True}, token=admin)
    assert status in (200, 201), body
    make_factory(api, emulator, "carol")
    enroll(api, admin, reader, emulator, carol, "carol")
    token = api.login("carol")
    tomorrow = datetime.datetime.now(datetime.timezone.utc).date() + datetime.timedelta(days=1)
    start = datetime.datetime.combine(tomorrow, datetime.time(9, 0), datetime.timezone.utc)
    status, created = api.call("POST", "/reservations",
                               {"resourceId": laser["id"], "startTime": start.isoformat(), "durationMinutes": 60},
                               token=token)
    assert status in (200, 201), created
    yield created
    api.call("POST", f"/reservations/{created['id']}/cancel", {}, token=token)


def test_slide_the_booking_along_the_day_bar(reader, emulator, hooks, wire, booking, artifacts):
    def shot(name):
        time.sleep(1.5)
        hooks.screenshot().save(artifacts / f"reservations-{name}.png")

    def plugin_screen(title, timeout=20):
        deadline = time.monotonic() + timeout
        while True:
            screen = hooks.widgets().get("pluginScreen")
            if screen and screen["title"] == title and not screen["waiting"] and "timeline" in screen:
                return screen
            assert time.monotonic() < deadline, f"no plugin screen {title!r}: {screen}"
            time.sleep(0.3)

    def answer(mark, timeout=20):
        """The one UI_ACTION on the bar after ``mark`` and the screen the server answered with."""
        opened = wire.wait_for(mark, "UI_SCREEN_OPEN", "s2r", timeout=timeout)
        time.sleep(2)  # a second message would come right after the first
        actions = [m for m in wire.messages(mark, "UI_ACTION", "r2s") if m["payload"].get("actionId") == "bar"]
        assert len(actions) == 1, f"the bar sent {len(actions)} taps: {actions}"
        return actions[0]["payload"]["value"], timeline_of(opened)

    try:
        sign_in(reader, emulator, hooks)
        tap_resource(hooks, MACHINE)
        hooks.wait_for(screen="ResourceDetailsScreen", timeout=15)
        # A reader with tiles keeps the own bookings behind the Reserve tile ("1 booking of yours"); one without
        # tiles lists them on the resource page.
        deadline, opened = time.monotonic() + 20, False
        while True:
            listing = hooks.widgets()
            own = [w for w in listing["widgets"] if w["hittable"] and w["text"] and RANGE.search(w["text"])]
            if own:
                break
            assert time.monotonic() < deadline, f"the booking never showed: {[w['text'] for w in listing['widgets']]}"
            tile = find(listing, "booking of yours", "contains")
            if tile and not opened:
                hooks.tap(tile[0]["cx"], tile[0]["cy"])
                opened = True
            time.sleep(0.5)
        hooks.tap(own[0]["cx"], own[0]["cy"])
        mark = wire.mark()
        hooks.tap_text("Change time", timeout=15)
        screen = plugin_screen("Change booking")
        # The page of the booking may still arrive after the mark: the change screen is the one with the bar.
        bar = timeline_of(wire.wait_for(mark, "UI_SCREEN_OPEN", "s2r", where=lambda m: timeline_of(m) is not None))
        assert bar["drag"] == "move", bar
        shot("before")

        area, span = screen["timeline"], bar["spanMinutes"]
        x_of = lambda minute: area["x"] + minute * area["w"] // span  # noqa: E731
        y = area["y"] + 20
        before = sum(bar["selected"]) // 2
        target = min(span - 60, before + 4 * 60)
        mark = wire.mark()
        hooks.swipe(x_of(before), y, x_of(target), y, duration_ms=900)
        value, moved = answer(mark)
        plugin_screen("Change booking")
        shot("after-slide")
        assert abs(value - target) <= 2 * span // area["w"] + 1, (value, target)
        middle = sum(moved["selected"]) // 2
        assert abs(middle - value) <= 30 and middle > before + 120, (before, value, moved["selected"])

        # A tap puts the middle of the booking where it touched, as before the slide.
        mark = wire.mark()
        hooks.tap(x_of(before), y)
        value, tapped = answer(mark)
        plugin_screen("Change booking")
        shot("after-tap")
        assert abs(sum(tapped["selected"]) // 2 - before) <= 30, (before, value, tapped["selected"])
    finally:
        emulator.command("remove")
        if signed_in(hooks):
            sign_out(hooks)
