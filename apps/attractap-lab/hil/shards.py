"""Which lab reader runs which HIL test: HIL_SHARD=<index>/<count> keeps one shard of the suite (conftest.py)."""

import zlib

# CI runs the suite on all lab readers at once, each with one shard. The readers run the same
# application code (the variants differ in I2C addresses, IO expander, power button and the secure profile), so a test
# runs on one reader, except for the checks of each board's own hardware paths, which run on every reader. Shards, in
# CI's matrix order: 0 Touch V2 plain (attractap-touch-v2-1), 1 Touch V1 plain (attractap-touch-1), 2 Touch V2 secure-lab
# (attractap-touch-v2-secure-1). Whole modules move together: tests in a module build on each other (``state``).
# A test id entry wins over its module's entry; only tests that need nothing from earlier tests have one. A module
# missing here goes to a shard by a stable hash of its name. The seconds are estimates from the nightly of
# 2026-12-16 (Touch V2 plain) after the loop cuts; rebalance from the test durations of a run when one reader runs long.
EVERY_READER = "every reader"
PLACEMENT = {
    # Each board's own hardware: touch controller, NFC radio, reset and power paths.
    "test_hardware.py": EVERY_READER,
    "test_nfc_cards.py::test_reader_detects_emulated_card": EVERY_READER,
    "test_pairing.py::test_reboot_stays_paired": EVERY_READER,
    "test_pairing.py::test_power_cycle_stays_paired": EVERY_READER,
    # Touch V2 plain: the conversion (only its plain build has it) and the memory workloads whose floors were measured
    # on the plain profile.
    "test_secure_conversion.py": {0},  # ~330 s
    "test_resource_page.py": {0},  # ~150 s
    "test_resource_pictures.py": {0},  # ~100 s
    "test_sessions.py": {0},  # ~190 s
    "test_maintenance.py": {0},  # ~60 s
    "test_crash_upload.py": {0},  # ~165 s, plain profile only
    "test_z_billing.py": {0},  # ~85 s
    "test_pairing.py": {0},  # ~60 s besides the checks above
    "test_connection_help.py": {0},  # skips behind the API relay, so in CI
    # Touch V1: the card radio flows, and the plain update.
    "test_nfc_cards.py": {1},  # ~280 s
    "test_nfc_flows.py": {1},  # ~390 s
    "test_nfc_cards_session_end.py": {1},  # ~65 s
    "test_ota.py": {1},  # an image kind added later
    "test_ota.py::test_update_to_the_new_version": {1, 2},  # ~300 s each: plain and Secure Boot update
    "test_ota.py::test_rejected_image_leaves_the_reader_on_the_old_version[bad-magic]": {1},  # ~50 s
    # Touch V2 secure-lab: what runs only there, and workloads with a secure-lab floor.
    "test_ota.py::test_rejected_image_leaves_the_reader_on_the_old_version[wrong-signature]": {2},  # ~250 s
    "test_efuse_report.py": {2},
    "test_introductions.py": {2},  # ~240 s
    "test_ram.py": {2},  # ~210 s
    "test_z_matrix_extra.py": {2},  # ~190 s
    # Opt-in modules: they skip unless asked for.
    "test_ble.py": {0},
    "test_bt_setup.py": {0},
    "test_ui_selftest.py": {0},
    "test_z_reservations.py": {0},  # ~110 s with HIL_RESERVATIONS=1
}


def parse_shard(value):
    """``(index, count)`` from HIL_SHARD ("1/3"); None runs every test."""
    if not value:
        return None
    index, _, count = value.partition("/")
    index, count = int(index), int(count)
    if not 0 <= index < count:
        raise ValueError(f"HIL_SHARD must be <index>/<count> with 0 <= index < count, not {value!r}")
    return index, count


def shards_of(nodeid, count):
    """The shards a test runs on: its own entry, its module's, or one by a stable hash of the module."""
    path, _, name = nodeid.partition("::")
    module = path.rsplit("/", 1)[-1]
    placement = PLACEMENT.get(f"{module}::{name}", PLACEMENT.get(module))
    if placement is None:
        return {zlib.crc32(module.encode()) % count}
    if placement == EVERY_READER:
        return set(range(count))
    return {shard for shard in placement if shard < count} or {max(placement) % count}


def select_shard(config, items, shard):
    index, count = shard
    keep, drop = [], []
    for item in items:
        (keep if index in shards_of(item.nodeid, count) else drop).append(item)
    if drop:
        config.hook.pytest_deselected(items=drop)
        items[:] = keep
