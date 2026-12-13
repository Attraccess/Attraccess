"""Documentation and introductions on the real reader (ATT-1568).

The documentation test opens a long document with pictures again and again: what matters is that
every picture's memory comes back, in internal RAM, in PSRAM and in LVGL's own pool. The pictures
are public ones, because the server fetches documentation pictures from public addresses only;
``HIL_PICTURES`` (space separated URLs) replaces them.

Alice's and Bob's cards are enrolled here when no earlier module did. Bob introduces.

This module runs before the card tests, which start from unknown cards and people without an introduction to the
machine: the cards enrolled and the introductions given here go again at the end.
"""

import base64
import json
import os
import time

import pytest

from attractap_lab.reader_screen import find
from conftest import read_heap
from test_nfc_cards import MANAGE, enroll, login, present, sign_out, signed_in, wait_idle
from test_nfc_flows import make_factory
from test_ram import Workload

MEDIA = "https://raw.githubusercontent.com/Attraccess/Attraccess/main/docs/_media"
PICTURES = os.environ.get("HIL_PICTURES", " ".join([
    f"{MEDIA}/login-wallpaper-blue.jpg", f"{MEDIA}/dark-flow-editor.png", f"{MEDIA}/attractap/card-prompt.png",
    f"{MEDIA}/dark-resources-desktop.png",
])).split()
ROUNDS = int(os.environ.get("HIL_DOCUMENTATION_ROUNDS", "8"))
DOCUMENTATION = "DocumentationScreen"
# What a round of reading may keep: caches and fragments, far less than one picture (about 400 KB of PSRAM).
PSRAM_TOLERANCE = 64_000
LVGL_TOLERANCE = 4_000
LVGL_MIN_FREE = 20_000

PARAGRAPH = ("Beim Fräsen entsteht Staub. Die Absaugung muss laufen, bevor die Spindel startet. Filterstand am "
             "Manometer prüfen: ab 2,5 kPa den Beutel **wechseln** und den vollen Beutel verschließen. ")


def long_document():
    chapter = "\n\n".join([
        "### Ablauf", "1. Sichtprüfung: Kabel, Spannzange, Fräser\n2. Werkstück spannen\n   - mindestens 4 Spannpratzen",
        PARAGRAPH * 3, "> Nie in die laufende Maschine greifen.",
        "| Material | ⌀ | U/min |\n| --- | --- | --- |\n" + "\n".join(f"| Multiplex {n} | 6 mm | 18 000 |" for n in range(8)),
        "```\nG21 (mm)\nG0 X0 Y0 Z5\n```"])
    pictures = "\n\n".join(f"![Bild {n + 1}]({url})\n\n{PARAGRAPH}" for n, url in enumerate(PICTURES))
    parts = ["# Lab Mill", "## Bilder", pictures]
    for number in range(1, 13):
        parts += [f"## Kapitel {number}", chapter]
    return "\n\n".join(parts)


@pytest.fixture(scope="module")
def mill(api, admin, resource, users):
    """The resource Bob introduces, with the long document."""
    api.call("PATCH", "/settings", {"app": {"url": "https://attraccess.example.org"}}, token=admin)
    status, body = api.call("PUT", f"/resources/{resource}", token=admin,
                            form={"documentationType": "markdown", "documentationMarkdown": long_document()})
    assert status == 200, body
    yield resource
    for user in (users["alice"], api.create_user("carol")):
        revoke(api, admin, resource, user)


def give_user_role(api, user):
    """The suite's users have no role; asking for an introduction needs what every member may: read resources."""
    api.sql('INSERT INTO user_role ("userId", "roleId", source) SELECT ?::int, id, \'manual\' FROM role '
            "WHERE key = 'user' AND NOT EXISTS (SELECT 1 FROM user_role WHERE \"userId\" = ?::int)", user, user)


@pytest.fixture(scope="module")
def cards(api, admin, reader, emulator, users, resource):
    enrolled = []
    for user, profile in (("alice", "alice"), ("bob", "bob")):
        give_user_role(api, users[user])
        status, owned = api.call("GET", f"/attractap/cards?userId={users[user]}", token=admin)
        assert status == 200, owned
        uid = emulator.command("profiles.get", {"id": profile})["uid"]
        if not any(card["uid"].lower() == uid and card.get("isActive", True) for card in owned):
            enrolled.append(profile)
            enroll(api, admin, reader, emulator, users[user], profile)
    yield
    for profile in enrolled:
        make_factory(api, emulator, profile)


def introduced(api, admin, resource, user):
    status, body = api.call("GET", f"/resources/{resource}/introductions", token=admin)
    assert status == 200, body
    entries = body["data"] if isinstance(body, dict) else body
    # A withdrawn introduction stays in the list, with its history.
    return any(entry["receiverUserId"] == user and
               max(entry["history"], key=lambda item: item["id"])["action"] == "grant" for entry in entries)


def revoke(api, admin, resource, user):
    if introduced(api, admin, resource, user):
        status, body = api.call("DELETE", f"/resources/{resource}/introductions/{user}/revoke", {}, token=admin)
        assert status in (200, 204), body
        assert not introduced(api, admin, resource, user)


def open_details(hooks):
    hooks.tap_text("Lab Mill", "contains", timeout=15)
    hooks.wait_for(screen="ResourceDetailsScreen", timeout=10)


def scroll(hooks, times, down=True):
    for _ in range(times):
        hooks.swipe(240, 380 if down else 160, 240, 160 if down else 380, duration_ms=250)
        time.sleep(0.3)


def wait_for_pictures(hooks, timeout=40):
    """No picture near the visible part is still on its way."""
    deadline = time.monotonic() + timeout
    while find(hooks.widgets(), "Loading picture", "contains"):
        assert time.monotonic() < deadline, "a picture never arrived"
        time.sleep(0.5)


def pictures_sent(wire, mark):
    """The pictures the reader fetched to their last byte."""
    complete = set()
    for message in wire.messages(mark, "GET_DOCUMENTATION_IMAGE", "s2r"):
        piece = message["payload"]
        if piece.get("data"):
            if piece["offset"] + len(base64.b64decode(piece["data"])) >= piece["size"]:
                complete.add(piece["image"])
    return sorted(complete)


def test_documentation_memory(reader, mill, cards, emulator, hooks, wire, artifacts):
    console = reader["console"]
    login(reader, emulator, hooks)
    samples = []
    with Workload("documentation", console, artifacts) as workload:
        for index in range(ROUNDS):
            if not signed_in(hooks):
                login(reader, emulator, hooks)
            open_details(hooks)
            scroll(hooks, 2)  # below the request for an introduction
            hooks.tap_text("Documentation", timeout=10)
            mark = wire.mark()
            hooks.tap_text("Bilder", "contains", timeout=25)
            hooks.wait_for(screen=DOCUMENTATION, timeout=20)
            time.sleep(2)
            wait_for_pictures(hooks)
            if index == 0:
                hooks.screenshot().save(artifacts / "documentation-picture.png")
            for _ in range(8):  # through all pictures and back up
                wait_for_pictures(hooks)
                assert not find(hooks.widgets(), "Picture: ", "contains"), "a picture fell back to its description"
                scroll(hooks, 2)
            scroll(hooks, 6, down=False)
            wait_for_pictures(hooks)
            shown = pictures_sent(wire, mark)
            assert len(shown) == len(PICTURES), f"only the pictures {shown} arrived"
            reading = read_heap(console)
            hooks.tap_text("Back", timeout=5)
            time.sleep(1)
            hooks.tap_text("Kapitel 1", "contains", timeout=10)
            time.sleep(2)
            if index == 0:
                hooks.screenshot().save(artifacts / "documentation-text.png")
                scroll(hooks, 2)
                hooks.screenshot().save(artifacts / "documentation-table.png")
            while hooks.screen() == DOCUMENTATION:
                hooks.tap_text("Back", timeout=5)
                time.sleep(1)
            sign_out(hooks)
            wait_idle(hooks)
            samples.append({"round": index, "pictures": len(shown), "reading": reading, "idle": read_heap(console)})
            (artifacts / "documentation-memory.json").write_text(json.dumps(samples, indent=1))
            workload.sample()
    first, last = samples[0]["idle"], samples[-1]["idle"]
    assert last["psramFree"] >= first["psramFree"] - PSRAM_TOLERANCE, (first, last)
    assert last["lvglFree"] >= first["lvglFree"] - LVGL_TOLERANCE, (first, last)
    assert min(item["reading"]["lvglFree"] for item in samples) >= LVGL_MIN_FREE, samples


def test_ask_for_an_introduction(api, admin, reader, mill, cards, emulator, users, hooks, artifacts):
    revoke(api, admin, mill, users["alice"])
    login(reader, emulator, hooks)
    open_details(hooks)
    hooks.tap_text("Request introduction", timeout=15)
    hooks.wait_for("Send request", timeout=10)
    hooks.screenshot().save(artifacts / "introduction-request.png")
    hooks.tap_text("Send request")
    hooks.wait_for("OK", timeout=20)
    hooks.screenshot().save(artifacts / "introduction-request-sent.png")
    hooks.tap_text("OK")
    hooks.wait_for("Ask again", timeout=15)
    found, _ = api.sql("SELECT count(*) FROM message WHERE \"senderId\" = ?", users["alice"])
    assert int(found[0][0]) >= 1


def tap_card_until(emulator, hooks, profile, done, tries=4):
    for _ in range(tries):
        present(emulator, profile)
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            if done():
                emulator.command("remove")
                return
            time.sleep(0.4)
        emulator.command("remove")
        time.sleep(2)
        if find(hooks.widgets(), "Try again"):
            hooks.tap_text("Try again")
    raise AssertionError(f"{profile}'s card was not accepted; on {hooks.widgets()}")


def test_give_an_introduction_by_card(api, admin, reader, mill, cards, emulator, users, hooks, artifacts):
    revoke(api, admin, mill, users["alice"])
    login(reader, emulator, hooks, "bob")
    open_details(hooks)
    hooks.tap_text(MANAGE, "contains", timeout=10)
    hooks.tap_text("Give introduction", "contains", timeout=10)
    time.sleep(2)
    tap_card_until(emulator, hooks, "alice", lambda: bool(find(hooks.widgets(), "Other card")))
    assert not introduced(api, admin, mill, users["alice"]), "nothing may be saved before the confirmation"
    hooks.screenshot().save(artifacts / "introduction-confirm.png")
    hooks.tap_text("Give introduction")
    hooks.wait_for("Next person", timeout=20)
    hooks.screenshot().save(artifacts / "introduction-saved.png")
    assert introduced(api, admin, mill, users["alice"])
    assert signed_in(hooks) or find(hooks.widgets(), "Done"), "the introducer stays signed in"
    hooks.tap_text("Done")


def test_mass_introduction_at_the_reader(api, admin, reader, mill, cards, emulator, users, hooks, wire, artifacts):
    """One person by card, one with the phone's number; a machine session of somebody else goes on meanwhile."""
    revoke(api, admin, mill, users["alice"])
    carol = api.create_user("carol")
    revoke(api, admin, mill, carol)
    status, body = api.call("POST", f"/resources/{mill}/usage/start", {}, token=admin)
    assert status in (200, 201), body
    try:
        login(reader, emulator, hooks, "bob")
        open_details(hooks)
        hooks.tap_text(MANAGE, "contains", timeout=10)
        hooks.tap_text("Mass introduction", "contains", timeout=10)
        mark = wire.mark()
        hooks.tap_text("Start", timeout=10)
        hooks.wait_for(screen="MassIntroductionScreen", timeout=20)
        assert not signed_in(hooks), "the introducer is signed out"
        hooks.screenshot().save(artifacts / "mass-introduction-running.png")
        started = wire.wait_for(mark, "MASS_INTRODUCTION_START", "s2r")
        start = started["payload"]
        tap_card_until(emulator, hooks, "alice", lambda: introduced(api, admin, mill, users["alice"]))
        # The number the reader shows now; each is valid for 15 s, the first one for what was left of its own.
        elapsed = (time.time() - started["t"]) * 1000 - start["codeChangesInMs"]
        code = start["codes"][0 if elapsed < 0 else 1 + int(elapsed // 15_000)]
        public_id = start["joinUrl"].split("massIntroduction=")[1]
        status, body = api.call("POST", "/mass-introductions/redeem", {"publicId": public_id, "code": code},
                                token=api.login("carol"))
        assert status == 200, body
        assert introduced(api, admin, mill, carol)
        # Nobody is signed in any more, so the reader speaks its own language (German).
        hooks.tap_text("Beenden", timeout=10)
        hooks.wait_for("Fertig", timeout=15)
        hooks.screenshot().save(artifacts / "mass-introduction-summary.png")
        joined = [message["payload"] for kind in ("MASS_INTRODUCTION_RESULT", "MASS_INTRODUCTION_UPDATE")
                  for message in wire.messages(mark, kind, "s2r")]
        assert {"alice", "carol"} <= {person.get("displayName") for person in joined}, joined
        status, _ = api.call("POST", "/mass-introductions/redeem", {"publicId": public_id, "code": code},
                             token=api.login("carol"))
        assert status == 404, "ending at the reader ends it everywhere"
        status, active = api.call("GET", f"/resources/{mill}/usage/active", token=admin)
        assert active["usage"], "the machine session goes on"
        hooks.tap_text("Fertig")
    finally:
        emulator.command("remove")
        status, body = api.call("PUT", f"/resources/{mill}/usage/end", {}, token=admin)
    assert status == 200, body
