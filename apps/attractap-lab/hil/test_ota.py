"""Updating a reader over Wi-Fi through the real path: API -> websocket -> reader.

Every test makes the API offer an image with another version than the one the
reader runs (``run.sh`` builds it from the same sources), resets the reader so it
sends its firmware info, and follows the update on the console. Rejected images
leave the reader on the old version; the last test installs the good one, so the
reader runs the new version afterwards. Its Wi-Fi drops once during that download:
the reader reconnects, the API offers the update again and the download continues
where it stopped. On READER_PROFILE=secure-lab the images
are signed here with the lab key (the API's signer refuses lab keys); the
image signed with a foreign key must be refused by the reader's Secure Boot. That one image shows signature
checks on update are on: an unsigned or a signed-then-modified image fails in the same ESP-IDF verification
(esp_image_format.c), so the lab no longer downloads those two as well.

Rollback and anti-rollback are not tested: the application confirms its image
right after boot (nothing to roll back to without a crashing image), and a
rejected anti-rollback version needs the SECURE_VERSION eFuse burned first.
"""

import json
import re
import time

import pytest

from attractap_lab import ota_images
from attractap_lab.enrollment import latest_code
from attractap_lab.reader_screen import ReaderTestHooks, ReaderCommandError
from attractap_lab.workflow import send_reader_wifi

from conftest import PIN, PROFILE, read_heap, reboot_reader
from heap_floors import floors

UPDATE_SCREEN = "FirmwareUpdate"
# A download that takes longer than this has stalled (a typical one needs less than a minute).
UPDATE_TIMEOUT = 900
RESPONSE_LIMIT_SECONDS = 10
UNDERRUN = re.compile(r"LCD underrun")
CAMERA_EVERY_SECONDS = 8
# A download takes 20 s or more; this far in, the reader's Wi-Fi is reconnected once.
WIFI_DROP_AFTER_SECONDS = 8
# A reader with a crash to report sends the report right after it told the server its firmware.
CRASH_REPORT_SECONDS = 8
RESUMED = "Resuming OTA update at"
# Image kinds whose checksum and appended SHA-256 are intact, so the reader refuses them for the signature.
SIGNATURE_ONLY = ("wrong-signature",)


def version_pattern(version):
    return r"Version: " + re.escape(version) + r"(?![-\w.])"


@pytest.fixture
def images(ota, tmp_path):
    """Image files by kind; ``good`` is signed with the lab key on a secure lab reader."""
    good = ota["image"]
    if ota["secure"]:
        good = ota_images.lab_sign(ota["image"], tmp_path / "good-signed.bin")
    kinds = {
        "good": good,
        "bad-magic": ota_images.bad_magic(ota["image"], tmp_path / "bad-magic.bin"),
    }
    if ota["secure"]:
        kinds["wrong-signature"] = ota_images.foreign_sign(ota["image"], tmp_path / "foreign-signed.bin")
    yield kinds
    # Also after a failure: a reader that the reset power-cycles to recover it must not be offered the image
    # again, or it boots straight back into the update and never becomes idle.
    ota_images.offer(ota["directory"])


def start_update(target, reader, ota, image, version=None):
    """Offer ``image`` as ``version`` and reset the reader so it asks for firmware; returns the log mark."""
    offered = ota_images.with_version(ota["definition"], version or ota["version"])
    ota_images.offer(ota["directory"], offered, image)
    mark = reader["console"].mark()
    reboot_reader(target, reader)
    reader["console"].expect(r"Starting OTA firmware update", mark, 180)
    return mark


def stop_offering(ota):
    """Offer the version the reader runs: a refused update is not retried on the next boot."""
    ota_images.offer(ota["directory"], ota_images.with_version(ota["definition"], ota["base"]))


def api_version(api, admin, reader):
    status, record = api.call("GET", f"/attractap/readers/{reader['id']}", token=admin)
    assert status == 200, record
    return record["firmware"]["version"]


def wait_for_api_version(api, admin, reader, version, timeout=180):
    """The reader restarted on its own, reconnected and reported ``version`` in its firmware info."""
    deadline = time.monotonic() + timeout
    while (shown := api_version(api, admin, reader)) != version:
        assert time.monotonic() < deadline, f"API still shows {shown}, expected {version}"
        time.sleep(2)


def crash_reports(api, reader):
    rows, _ = api.sql('SELECT id, "resetReason" FROM attractap_crash_report WHERE "attractapId" = ? ORDER BY id',
                      reader["id"])
    return rows


def expect_planned_restart(api, reader, wire, wire_mark, reports_before):
    """After an aborted update the reader restarts itself: a software reset, which is no crash.

    Read from what the reader tells the server when it is back: its console does not survive the restart, and a
    reset by the harness would hide the reason behind its own ("USB").
    """
    info = wire.wait_for(wire_mark, "READER_FIRMWARE_INFO", "r2s", 90)["payload"]
    assert info["resetReason"] == "SW", f"the aborted update ended in a {info['resetReason']} reset"
    time.sleep(CRASH_REPORT_SECONDS)
    assert crash_reports(api, reader) == reports_before, "the aborted update was reported as a crash"


def boot_cleanly_on(target, reader, version, api, admin):
    """Reset the reader and check from its boot log that it runs ``version`` and is still paired.

    The reader restarts itself after an update, and its console connection does
    not survive that, so a reset by the harness reopens it and captures a whole boot.
    """
    console = reader["console"]
    mark = console.mark()
    reboot_reader(target, reader)
    console.expect(version_pattern(version), mark, 120)
    console.expect(r"Reader Authentication successful", mark, 120)
    wait_for_api_version(api, admin, reader, version, 60)
    with console.lock:
        assert latest_code(console.data[mark:]) is None, "the reader asked for a new pairing"
    return mark


# A wrong first byte is the firmware's own check, at the first chunk. A full image that fails esp_ota_end (a flipped
# byte, a bad signature) takes the same abort path in the firmware; the secure lab reader proves it with a foreign
# signature, which also shows the signature check on update is on. Each full image costs a whole download.
@pytest.mark.parametrize("kind", ["bad-magic", "wrong-signature"])
def test_rejected_image_leaves_the_reader_on_the_old_version(kind, target, reader, ota, images, api, admin, wire,
                                                             artifacts):
    if kind not in images:
        pytest.skip(f"{kind} images only exist for secure lab readers")
    console = reader["console"]
    reports = crash_reports(api, reader)
    mark = start_update(target, reader, ota, images[kind])
    try:
        refusal = console.expect(r"OTA aborted: ([^\r\n]*)", mark, UPDATE_TIMEOUT).group(1).decode()
        wire_mark = wire.mark()
    finally:
        stop_offering(ota)
    (artifacts / f"ota-rejected-{kind}.txt").write_text(refusal + "\n")
    expected = "Invalid firmware image header magic" if kind == "bad-magic" else r"esp_ota_end failed"
    assert re.search(expected, refusal), refusal
    if kind in SIGNATURE_ONLY:
        # esp_image_format.c: the image passed its checksum and appended hash; only the signature failed.
        log = console.since(mark)
        assert "Secure boot signature verification failed" in log and "image valid, signature bad" in log, kind
    assert "Firmware update complete" not in console.since(mark)
    # The reader restarts itself a few seconds after the refusal; a clean boot then shows the version it kept.
    expect_planned_restart(api, reader, wire, wire_mark, reports)
    after = boot_cleanly_on(target, reader, ota["base"], api, admin)
    assert not re.search(version_pattern(ota["version"]), console.since(after))


def test_other_image_during_an_update_restarts_the_reader(target, reader, ota, images, api, admin, wire):
    """The server offers another image while one is being downloaded: the reader aborts and restarts to take it."""
    console = reader["console"]
    reports = crash_reports(api, reader)
    mark = start_update(target, reader, ota, images["good"])
    try:
        time.sleep(3)
        ota_images.offer(ota["directory"], ota_images.with_version(ota["definition"], ota["version"] + "x"))
        send_reader_wifi(target, PIN)  # the server offers the image again when the reader reconnects
        console.expect(r"OTA aborted: Different firmware offered mid-update", mark, 120)
        wire_mark = wire.mark()
    finally:
        stop_offering(ota)
    expect_planned_restart(api, reader, wire, wire_mark, reports)
    boot_cleanly_on(target, reader, ota["base"], api, admin)


def test_update_to_the_new_version(target, reader, ota, images, api, admin, screenshot, artifacts):
    console = reader["console"]
    mark = start_update(target, reader, ota, images["good"])
    hooks = ReaderTestHooks(console.stream(), PIN)
    read_heap(console, reset=True)
    started = time.monotonic()
    summary = {"screens": [], "responseSeconds": [], "heap": [], "camera": []}
    last_camera = 0
    wifi_dropped = False
    screenshot("ota-start")
    try:
        while not re.search(rb"Firmware update complete", console.data[mark:]):
            assert time.monotonic() - started < UPDATE_TIMEOUT, "the update did not finish"
            asked = time.monotonic()
            try:
                screen = hooks.widgets()["screen"]
            except (ReaderCommandError, TimeoutError) as error:
                if re.search(rb"Firmware update complete", console.data[mark:]):
                    break  # the reader restarted under the command
                if console.lost:  # says nothing about the screen: the lab or the reader dropped the port
                    pytest.fail(f"the serial connection dropped during the flash write: {console.lost}")
                pytest.fail(f"the screen stopped answering during the flash write: {error}")
            latency = time.monotonic() - asked
            if screen == UPDATE_SCREEN:  # a reply from the restarted reader (another screen) is no measure
                summary["responseSeconds"].append(round(latency, 2))
            if screen not in summary["screens"]:
                summary["screens"].append(screen)
            try:
                heap = read_heap(console)
                summary["heap"].append({k: heap[k] for k in ("internalFree", "internalLargest", "windowMinFree", "windowMinLargest")})
            except Exception:  # the reader may restart right at the end of the transfer
                pass
            if time.monotonic() - last_camera > CAMERA_EVERY_SECONDS:
                last_camera = time.monotonic()
                name = f"ota-flash-{int(last_camera - started)}s"
                screenshot(name)
                summary["camera"].append(name)
            if not wifi_dropped and time.monotonic() - started > WIFI_DROP_AFTER_SECONDS:
                wifi_dropped = True
                send_reader_wifi(target, PIN)
            time.sleep(4)
    finally:
        log = console.since(mark)
        summary["seconds"] = round(time.monotonic() - started)
        summary["minFree"] = min((item["windowMinFree"] for item in summary["heap"]), default=0)
        summary["minLargest"] = min((item["windowMinLargest"] for item in summary["heap"]), default=0)
        summary["lcdUnderruns"] = len(UNDERRUN.findall(log))
        summary["resumed"] = log.count(RESUMED)
        (artifacts / "ota-update.json").write_text(json.dumps(summary, indent=1))
    assert UPDATE_SCREEN in summary["screens"], f"never showed the update screen: {summary['screens']}"
    assert summary["resumed"] >= 1, "the download did not continue after the Wi-Fi drop"
    assert max(summary["responseSeconds"]) < RESPONSE_LIMIT_SECONDS, summary["responseSeconds"]
    assert summary["lcdUnderruns"] == 0, f"{summary['lcdUnderruns']} LCD underruns during the update"
    limit = floors(PROFILE, "ota")
    assert summary["minFree"] >= limit["min_free"], f"free internal heap fell during the update: {summary['minFree']}"
    assert summary["minLargest"] >= limit["min_largest"], f"largest block fell during the update: {summary['minLargest']}"
    # It installs, restarts itself, reconnects and reports the new version to the API.
    wait_for_api_version(api, admin, reader, ota["version"])
    screenshot("ota-after")
    boot_cleanly_on(target, reader, ota["version"], api, admin)
