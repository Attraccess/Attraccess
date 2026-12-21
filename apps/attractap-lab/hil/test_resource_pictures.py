"""Pictures of resources on the real reader (ATT-1574).

The reader lists the resources with their pictures (72 px thumbnails), shows the picture behind the lock screen of
one resource and as the header of its details, and keeps all of them in PSRAM. What matters here is that every
round of looking at them gives its memory back: in internal RAM, in PSRAM and in LVGL's own pool, and that the
pictures arrive piece by piece with one decode at a time. Pictures are the lab's own (the repository's wallpaper and
the API's test machine), uploaded as a person does it; the API cuts them around the main object.

Alice's card is enrolled here when no earlier module did.
"""

import json
import os
import time
from pathlib import Path

import pytest

from attractap_lab.reader_screen import find
from conftest import read_heap
from test_introductions import cards, give_user_role  # noqa: F401  (the fixture and its helper)
from test_nfc_cards import login, sign_out, signed_in, wait_idle
from test_ram import Workload

ROOT = Path(__file__).resolve().parents[3]
PICTURES = {
    "mill": ROOT / "docs/_media/login-wallpaper-blue.jpg",
    "laser": ROOT / "apps/api/src/attractap/reader-images/test-pictures/machine-left.jpg",
}
ROUNDS = int(os.environ.get("HIL_PICTURE_ROUNDS", "3"))
# A round may keep caches and fragments, far less than one big picture (about 460 KB of PSRAM).
PSRAM_TOLERANCE = 64_000
LVGL_TOLERANCE = 4_000


def upload(api, admin, resource_id, path):
    status, body = api.call("PUT", f"/resources/{resource_id}", token=admin,
                            form={"image": (path.name, path.read_bytes(), "image/jpeg")})
    assert status == 200, body


def remove_picture(api, admin, resource_id):
    """Takes the picture away, as the web's "remove image" does (deleteImage of the update)."""
    status, body = api.call("PUT", f"/resources/{resource_id}", token=admin, form={"deleteImage": "true"})
    assert status == 200, body


@pytest.fixture(scope="module")
def pictured(api, admin, resource, laser):
    """Both resources on the reader have a picture while this module runs. The resources are the session's: the
    pictures go again afterwards, so later modules see the reader as they always did."""
    try:
        upload(api, admin, resource, PICTURES["mill"])
        upload(api, admin, laser["id"], PICTURES["laser"])
        yield {"mill": resource, "laser": laser["id"]}
    finally:
        for resource_id in (resource, laser["id"]):
            remove_picture(api, admin, resource_id)


def fetched(wire, mark):
    """(resource, variant) of every picture the reader fetched to its last byte since ``mark``."""
    asked = {}
    for message in wire.messages(mark, "GET_RESOURCE_IMAGE", "r2s"):
        payload = message["payload"]
        asked[payload["requestId"]] = (payload["resourceId"], payload["variant"])
    complete = set()
    for message in wire.messages(mark, "GET_RESOURCE_IMAGE", "s2r"):
        piece = message["payload"]
        if piece.get("size") and piece.get("data") and piece["requestId"] in asked:
            # 4 base64 characters carry 3 bytes
            if piece["offset"] + len(piece["data"]) * 3 // 4 - piece["data"].count("=") >= piece["size"]:
                complete.add(asked[piece["requestId"]])
    return complete


def wait_for_pictures(wire, mark, wanted, timeout=60):
    deadline = time.monotonic() + timeout
    while not wanted <= fetched(wire, mark):
        assert time.monotonic() < deadline, f"missing pictures {sorted(wanted - fetched(wire, mark))}"
        time.sleep(0.5)


def test_resource_pictures_memory(reader, pictured, cards, emulator, hooks, wire, artifacts):  # noqa: F811
    console = reader["console"]
    mill, laser = pictured["mill"], pictured["laser"]
    samples = []
    with Workload("resource-pictures", console, artifacts) as workload:
        for index in range(ROUNDS):
            wait_idle(hooks)
            mark = wire.mark()
            # Every round loads the pictures again: the list is asked for afresh, so a changed version is
            # one more reason to download; the first round also has the thumbnails to fetch.
            wait_for_pictures(wire, 0, {(mill, "thumb"), (laser, "thumb")})
            if index == 0:
                hooks.screenshot().save(artifacts / "pictures-list-signed-out.png")
            # The lock screen of one resource: its picture behind the clock.
            hooks.tap_text("Lab Laser", "contains", timeout=15)
            hooks.wait_for(screen="Lockscreen", timeout=10)
            wait_for_pictures(wire, mark, {(laser, "background")})
            time.sleep(2)
            if index == 0:
                hooks.screenshot().save(artifacts / "pictures-lock.png")
            login(reader, emulator, hooks)
            try:
                hooks.wait_for(screen="ResourceDetailsScreen", timeout=5)
            except TimeoutError:
                # Signing in from the lock screen can land on the list: open the resource from there.
                hooks.tap_text("Lab Laser", "contains", timeout=15)
                hooks.wait_for(screen="ResourceDetailsScreen", timeout=15)
            wait_for_pictures(wire, mark, {(laser, "banner"), (laser, "badge")})
            time.sleep(2)
            if index == 0:
                hooks.screenshot().save(artifacts / "pictures-details.png")
            reading = read_heap(console)
            hooks.tap_text("\uf053", timeout=10)  # the chevron-left back button has no caption
            time.sleep(2)
            if index == 0:
                hooks.screenshot().save(artifacts / "pictures-list-signed-in.png")
            assert not find(hooks.widgets(), "Loading", "contains"), "a picture is still loading"
            sign_out(hooks)
            wait_idle(hooks)
            time.sleep(2)
            samples.append({"round": index, "reading": reading, "idle": read_heap(console)})
            (artifacts / "pictures-memory.json").write_text(json.dumps(samples, indent=1))
            workload.sample()
    first, last = samples[0]["idle"], samples[-1]["idle"]
    assert last["psramFree"] >= first["psramFree"] - PSRAM_TOLERANCE, (first, last)
    assert last["lvglFree"] >= first["lvglFree"] - LVGL_TOLERANCE, (first, last)
