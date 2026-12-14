"""The resource page of the real Touch reader (ATT-1581): name, card, tiles and a main action that never scrolls.

An own session on a machine that offers a lot: "End session" must be complete on the panel at every scroll position,
every tile must be big enough for a finger, and the pages behind the tiles must give their memory back. Pictures are
in the artifacts (page-*.png, page-camera.png), the heap marks in ram-resource-page.json.
"""

import time

import pytest

from attractap_lab.reader_screen import find

from test_maintenance import wait_until
from test_nfc_cards import sign_out, signed_in, wait_for_usage, wait_idle
from test_nfc_flows import enroll_card, make_factory
from test_ram import ITERATIONS, Workload, tap_resource
from test_sessions import restarts
from test_z_billing import sign_in

PROFILE = "carol"  # the card sign_in uses
MACHINE = "Lab Laser"
PAGE = "ResourceDetailsScreen"
PANEL = 480
TOUCH_TARGET = 56  # the buttons are 60 px high
BACK = (42, 42)
FLOW_BUTTONS = ["Light", "Extraction", "Compressor", "Gate"]
SCROLL_UP, SCROLL_DOWN = (240, 350, 240, 190), (240, 190, 240, 350)


@pytest.fixture
def machine(api, admin, reader, laser, emulator, hooks):
    """A machine with flow buttons, a manual, a price and a maximum duration; the administrator has a card."""
    status, me = api.call("GET", "/users/me", token=admin)
    assert status == 200, me
    status, body = api.call("POST", "/projects", token=admin, form={"name": "Lab project with a rather long name"})
    assert status == 201, body
    project = body["id"]
    status, body = api.call("PUT", f"/resources/{laser['id']}", token=admin,
                            form={"documentationType": "markdown", "documentationMarkdown": "# Manual\n\nRead me."})
    assert status == 200, body
    api.sql('UPDATE resource SET "maxSessionDurationMinutes" = 480 WHERE id = ?', laser["id"])
    nodes = [{"id": f"lab-button-{index}", "type": "input.button", "position": {"x": 0, "y": 100 * index},
              "data": {"label": label}} for index, label in enumerate(FLOW_BUTTONS)]
    flows = f"/resources/{laser['id']}/flows"
    status, flow = api.call("POST", flows, {"name": "Lab buttons"}, token=admin)
    assert status == 201, flow
    status, body = api.call("PUT", f"{flows}/{flow['id']}/canvas", {"nodes": nodes, "edges": []}, token=admin)
    assert status == 200, body
    make_factory(api, emulator, PROFILE)
    enroll_card(api, admin, reader, emulator, hooks, me["id"], PROFILE)
    yield laser["id"]
    emulator.command("remove")
    api.call("DELETE", f"{flows}/{flow['id']}", token=admin)
    api.call("DELETE", f"/projects/{project}", token=admin)
    api.sql('UPDATE resource_usage SET "endTime" = now() WHERE "resourceId" = ? AND "endTime" IS NULL', laser["id"])
    api.sql('UPDATE resource SET "maxSessionDurationMinutes" = NULL WHERE id = ?', laser["id"])
    if signed_in(hooks):
        sign_out(hooks)
    make_factory(api, emulator, PROFILE)


@pytest.fixture
def picture(hooks, artifacts):
    def save(name):
        time.sleep(0.5)  # a screen change may still be drawing
        hooks.screenshot().save(artifacts / f"page-{name}.png")
    return save


def main_action(listing):
    found = find(listing, "End session")
    assert found, f"no main action to tap: {[widget['text'] for widget in listing['widgets']]}"
    return found[0]


def tile(listing, text):
    found = find(listing, text, "contains")
    return found[0] if found else None


def scroll_to(hooks, text):
    for swipe in [SCROLL_UP] * 4 + [SCROLL_DOWN] * 8:
        listing = hooks.widgets()
        widget = tile(listing, text)
        # The page cuts a row off at the edge of its scroll area: scroll until the middle is well inside.
        if widget and 160 < widget["cy"] < 370:
            return widget
        hooks.swipe(*swipe, duration_ms=400)
        time.sleep(0.6)
    raise AssertionError(f"{text} never appeared on the page")


def leave(hooks):
    """Back to the page: the button at the bottom where there is one, else the arrow at the top."""
    listing = hooks.widgets()
    # "Cancel" first: on the project page "Back" turns the pages of the list.
    button = next((text for text in ("Cancel", "Back") if find(listing, text)), None)
    if button:
        hooks.tap_text(button)
    else:
        hooks.tap(*BACK)


def open_page(reader, emulator, hooks):
    sign_in(reader, emulator, hooks)
    emulator.command("remove")
    tap_resource(hooks, MACHINE)
    hooks.wait_for(screen=PAGE, timeout=10)


def test_resource_page(api, admin, reader, machine, emulator, hooks, picture, screenshot, artifacts):
    before = restarts(artifacts)
    with Workload("resource-page", reader["console"], artifacts) as workload:
        wait_idle(hooks)
        open_page(reader, emulator, hooks)
        hooks.wait_for("Use resource", timeout=10)
        picture("free")
        hooks.tap_text("Use resource")
        wait_for_usage(api, admin, machine, lambda usage: usage is not None)
        hooks.wait_for("End session", screen=PAGE, timeout=15)
        picture("own-session")
        screenshot("page-camera")

        # The main action stays where it is while the rest scrolls, and everything is big enough for a finger.
        top = main_action(hooks.widgets())
        assert top["h"] >= TOUCH_TARGET and top["y"] + top["h"] <= PANEL, top
        for label in ["Extend", "Change project", "Documentation", *FLOW_BUTTONS]:
            widget = scroll_to(hooks, label)
            assert widget["h"] >= TOUCH_TARGET and widget["w"] >= 2 * TOUCH_TARGET, widget
            stop = main_action(hooks.widgets())
            assert (stop["x"], stop["y"], stop["w"], stop["h"]) == (top["x"], top["y"], top["w"], top["h"]), label
        scroll_to(hooks, FLOW_BUTTONS[-1])
        picture("scrolled")
        # The page refreshes its values meanwhile; that must not move it.
        place = tile(hooks.widgets(), FLOW_BUTTONS[-1])["y"]
        time.sleep(15)
        assert tile(hooks.widgets(), FLOW_BUTTONS[-1])["y"] == place, "the page jumped"

        for index in range(ITERATIONS):
            if not signed_in(hooks):
                open_page(reader, emulator, hooks)
            for label, screen in [("Extend", "ExtendSessionScreen"), ("Documentation", "DocumentationScreen"),
                                  ("Change project", None)]:
                scroll_to(hooks, label)
                hooks.tap_text(label, "contains")
                wait_until(lambda: hooks.screen() != PAGE if screen is None else hooks.screen() == screen,
                           f"the page behind {label}")
                if index == 0:
                    picture(label.lower().replace(" ", "-"))
                leave(hooks)
                hooks.wait_for(screen=PAGE, timeout=10)
            if index % 5 == 4:
                workload.sample()
                sign_out(hooks)
                wait_idle(hooks)

        if not signed_in(hooks):
            open_page(reader, emulator, hooks)
        scroll_to(hooks, FLOW_BUTTONS[-1])
        hooks.tap_text("End session")  # no machine check: the administrator manages maintenance
        wait_for_usage(api, admin, machine, lambda usage: usage is None)
        time.sleep(2)
        if signed_in(hooks):
            sign_out(hooks, timeout=20)
        wait_idle(hooks)
    assert restarts(artifacts) == before, "the reader restarted"
