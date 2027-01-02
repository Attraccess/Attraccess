"""Floors for the reader's internal heap under the HIL workloads (bytes).

Measured on the Touch V2 (plain: place attractap-touch-v2-1, secure-lab: place
attractap-touch-v2-secure-1) with the lab test image: DEBUG logging, test hooks and
16-row display bounce buffers (about 32 KB).
``min_free`` is the lowest free internal heap and ``min_largest`` the smallest
largest free block that the reader's 50 ms sampler saw during a workload
(``windowMinFree`` / ``windowMinLargest`` of system.heap.reset / .get). Both include
the 32 KB that ESP-IDF reserves for allocations that must be internal (Wi-Fi, task
stacks, key material on the secure profile); ordinary allocations cannot use it and
fall back to PSRAM, so a largest block of 31,744 is that reserve, untouched.

Each floor is 70 % of the lowest value seen over the measuring runs, rounded down
to 1000 bytes ("seen" below). A run that goes under a floor lost a third of the
headroom the workload had: a larger TLS or websocket buffer, a new always-on task,
a bigger bounce buffer, an allocation that moved back from PSRAM. The floors are a
regression alarm, not a proof the reader never runs out; ``busy-day``
(test_ram.test_busy_day) is the plausible worst case.
Raise a floor when a change gives the headroom back; lower one only with a
measured reason, in the same commit.

Seen (free / largest block), measured 2027-01-02 on 2.34.1, a build of 2.34.0 that moved the three
resource lists (about 40 KB) from static internal RAM to PSRAM. ``wss://`` is ``HIL_WSS=1`` with TLS 1.3:

    workload        plain               secure-lab          secure-lab, wss://
    card-reads      122,383 / 49,152    117,007 / 40,960    104,723 / 31,744
    reconnects      121,327 / 47,104    116,843 / 40,960    103,659 / 31,744
    resource-list   122,019 / 47,104    117,091 / 43,008    104,367 / 31,744
    ota             120,895 / 32,768    115,171 / 38,912    103,159 / 31,744
    busy-day        114,783 / 40,960    109,559 / 36,864     97,023 / 31,744
    documentation   not measured        111,563 / 31,744    not measured

It ships as 2.35.1 together with the connection help of 2.35.0. That version was measured once per
reader: up to 6 KB less free memory in single workloads, far above every floor.

Just before, on 2.34.0, static data had grown by about 25 KB since 2.6.1 and the secure-lab update over
``wss://`` went down to 62,675 (with heap tracing), below its floor. Workloads that are not in this table, and
all floors for the largest block, still come from the older measurements below.

Measured 2026-11-19 on firmware 2.5.1. The floors were
raised then: malloc() takes internal RAM only for blocks up to 1 KB, three task
stacks and the secure profile's TLS record buffers moved to PSRAM, the API sends a
reader only the 10 resources it shows, and the BLE stack is released when idle.
Before that the busy day left 37,591 (plain) and 30,763 (secure-lab), and with
plugin BLE 23,619 and 5,971:

    workload        plain               secure-lab
    card-reads      109,039 / 31,744    104,751 / 31,744
    reconnects      110,003 / 31,744    103,703 / 31,744
    resource-list   105,691 / 31,744    101,319 / 31,744
    ota             110,451 / 36,864    104,107 / 31,744
    busy-day        100,847 / 31,744     96,547 / 31,744
    busy-day-ble     74,727 / 31,744     72,439 / 30,720

``maintenance`` (test_maintenance.py) was measured on 2026-12-12 on firmware 2.20.0, plain only: 83,387 / 27,648.
``sessions`` (test_sessions.py) was measured on 2026-12-13 on firmware 2.21.0, plain only: 74,567 / 31,744.

``busy-day-ble`` is the busy day of a run with ``HIL_BLE=1``: each session also does
a plugin BLE exchange, and the BLE stack takes about 24 KB while it is up. Every
other window starts once the reader has released the stack, so its floor holds with
and without ``HIL_BLE``.

``documentation`` (test_introductions.py) reads a long document with four pictures eight
times. It was measured 2026-12-12 on firmware 2.22.0, on secure-lab only: 79,963 / 31,744.
The pictures themselves are in PSRAM, which came back to the byte after every round.

``resource-pictures`` (test_resource_pictures.py) goes six times through the list with its
thumbnails, a lock screen with its background, and the details with banner and badge. It was
measured 2026-12-13 on firmware 2.23.0, on plain only, in two runs: 86,587 and 85,923 / 31,744
(lowest internal heap since boot 59,115). The free PSRAM after sign-out varied between runs
(3,256,152 in one, 3,190,544 in the other); the test asserts that every round returns to the
first round's value within its tolerance. Secure-lab has no measured floor yet and falls back
to the default.

``resource-page`` (test_resource_page.py) opens the pages behind the tiles of an own session
twenty times. It was measured 2026-12-14 on firmware 2.28.0, on plain only, in three runs:
lowest 73,739 / 29,696.

Over ``wss://`` (``HIL_WSS=1``, measured 2026-11-20) the plain reader stays within
about 1 KB of the table above (busy-day 100,103 / 31,744) and keeps its floors. On
secure-lab the outer TLS session takes another 10 to 15 KB, so it has its own floors
(``WSS_FLOORS``), from the lower of a TLS 1.3 and a TLS 1.2 run:

    workload        TLS 1.3             TLS 1.2
    card-reads       91,559 / 31,744     94,103 / 31,744
    reconnects       90,763 / 31,744     92,883 / 31,744
    resource-list    88,707 / 31,744     86,879 / 31,744
    ota              92,375 / 31,744     not measured
    busy-day         81,739 / 31,744     87,359 / 31,744
    busy-day-ble     57,295 / 24,576     60,739 / 26,624
"""
import os

FLOORS = {
    "plain": {
        "card-reads": {"min_free": 85_000, "min_largest": 22_000},
        "reconnects": {"min_free": 84_000, "min_largest": 22_000},
        "resource-list": {"min_free": 85_000, "min_largest": 22_000},
        "ota": {"min_free": 84_000, "min_largest": 25_000},
        "busy-day": {"min_free": 80_000, "min_largest": 22_000},
        "busy-day-ble": {"min_free": 52_000, "min_largest": 22_000},
        "maintenance": {"min_free": 58_000, "min_largest": 19_000},
        "sessions": {"min_free": 52_000, "min_largest": 22_000},
        "resource-pictures": {"min_free": 72_000, "min_largest": 22_000},
        "resource-page": {"min_free": 51_000, "min_largest": 20_000},
    },
    "secure-lab": {
        "card-reads": {"min_free": 81_000, "min_largest": 22_000},
        "reconnects": {"min_free": 81_000, "min_largest": 22_000},
        "resource-list": {"min_free": 81_000, "min_largest": 22_000},
        "ota": {"min_free": 80_000, "min_largest": 22_000},
        "busy-day": {"min_free": 76_000, "min_largest": 22_000},
        "busy-day-ble": {"min_free": 50_000, "min_largest": 21_000},
        "documentation": {"min_free": 78_000, "min_largest": 22_000},
    },
}
# With HIL_WSS=1 these replace the profile's floors above.
WSS_FLOORS = {
    "secure-lab": {
        "card-reads": {"min_free": 73_000, "min_largest": 22_000},
        "reconnects": {"min_free": 72_000, "min_largest": 22_000},
        "resource-list": {"min_free": 73_000, "min_largest": 22_000},
        "ota": {"min_free": 72_000, "min_largest": 22_000},
        "busy-day": {"min_free": 67_000, "min_largest": 22_000},
        "busy-day-ble": {"min_free": 40_000, "min_largest": 17_000},
    },
}
# A workload without a measured floor must at least leave this much.
DEFAULT = {"min_free": 20_000, "min_largest": 10_000}


def floors(profile, workload):
    table = FLOORS.get(profile, {})
    if os.environ.get("HIL_WSS") == "1":
        table = {**table, **WSS_FLOORS.get(profile, {})}
    return table.get(workload, DEFAULT)
