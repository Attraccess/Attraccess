"""What brings a HIL reader back after a failed update: no image left on offer, and a stuck I2C bus power-cycled."""

import json
from pathlib import Path
import sys

import pytest

HIL = Path(__file__).parents[1] / "hil"
pytestmark = pytest.mark.skipif(not (HIL / "conftest.py").is_file(), reason="hil/ is not part of this package build")
MODULES = ("conftest", "test_ota", "support", "reader_reset", "reader_setup", "shards", "wire", "heap_floors")


@pytest.fixture
def hil(monkeypatch):
    """The HIL modules, imported as a secure lab run would import them."""
    monkeypatch.syspath_prepend(str(HIL))
    monkeypatch.setenv("READER_PROFILE", "secure-lab")
    before = {name: sys.modules.pop(name) for name in MODULES if name in sys.modules}
    import conftest
    import test_ota

    yield conftest, test_ota
    for name in MODULES:
        sys.modules.pop(name, None)
    sys.modules.update(before)


def test_the_offer_is_withdrawn_after_a_failed_update(hil, tmp_path):
    _, test_ota = hil
    image = tmp_path / "app.bin"
    image.write_bytes(bytes([0xE9]) + bytes(64))
    offered = tmp_path / "offered"
    definition = {"filenameOTA": "ota.bin", "version": "2"}
    fixture = test_ota.images.__wrapped__({"image": image, "secure": False, "directory": offered}, tmp_path)
    next(fixture)
    test_ota.ota_images.offer(offered, definition, image)

    # pytest finalizes a yield fixture by resuming it, also after a failed test.
    assert next(fixture, None) is None

    assert json.loads((offered / "firmwares.json").read_text()) == {"firmwares": []}


class Console:
    def __init__(self, log):
        self.data = log

    def mark(self):
        return len(self.data)

    def since(self, mark):
        return self.data[mark:].decode()

    def expect(self, pattern, since, timeout):
        pass


def test_a_secure_reader_with_a_stuck_bus_is_power_cycled(hil, monkeypatch):
    conftest, _ = hil
    steps = []
    monkeypatch.setattr(conftest, "STUCK_GRACE_SECONDS", 0)
    monkeypatch.setattr(conftest, "reader_power", lambda target: object())
    monkeypatch.setattr(conftest, "close_console", lambda *args: steps.append("closed"))
    monkeypatch.setattr(conftest, "power_cycle", lambda *args: steps.append("power-cycled"))
    monkeypatch.setattr(conftest, "reopen_and_check", lambda *args: steps.append("reopened"))
    console = Console(b"[NFC] INFO: Checking hardware\n[NFC] ERROR: SAMConfig failed\n")

    conftest.free_stuck_bus(None, None, console, 0)

    assert steps == ["closed", "power-cycled", "reopened"]
