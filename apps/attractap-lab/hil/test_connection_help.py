"""The reader explains why it does not connect, and comes back by itself (ATT-2064).

Every test moves the paired reader to a broken server on this machine and gives it the lab API's address back at the
end. The reader has to reach this machine on any port, so the module skips behind the API relay (CI).
HIL_CONNECTION_HELP_LONG=1 adds the tests that wait 15 minutes each for a restart that must not happen.
"""

import json
import os
import re
import socket
import time

import pytest

import faulty_server
from attractap_lab.workflow import send_reader_wifi
from conftest import PIN, api_host
from faulty_server import FaultyServer
from test_pairing import close_console, reopen_console

pytestmark = pytest.mark.skipif(bool(os.environ.get("API_RELAY_SSH")), reason="the reader reaches only the relay's port")
wss_run = pytest.mark.skipif(os.environ.get("HIL_WSS") != "1", reason="set HIL_WSS=1: the reader has to trust the lab's authority")
long_run = pytest.mark.skipif(os.environ.get("HIL_CONNECTION_HELP_LONG") != "1", reason="set HIL_CONNECTION_HELP_LONG=1")

SCREEN = "ConnectionProblemScreen"
BLUETOOTH = ("Help over Bluetooth", "Hilfe per Bluetooth")
RETRY = ("Try again", "Erneut versuchen")
SETTINGS = ("Settings", "Einstellungen")
# The settings open behind the PIN keypad; its keyboard symbol (top right) leaves them again.
LEAVE_PIN_KEY = "\uf11c"
SESSION = r"Secure session established"
# Two attempts with the back-off between them, each with its follow-up check.
SHOWN_SECONDS = 75
# The longest pause between two attempts (60 s), and the connection itself.
RECONNECT_SECONDS = 90


def diagnosis(hooks):
    return hooks.command("api.status.get")["diagnosis"]


def wait_cause(hooks, cause, timeout):
    deadline = time.monotonic() + timeout
    seen = None
    while time.monotonic() < deadline:
        try:
            seen = diagnosis(hooks)
        except TimeoutError:
            continue
        if seen["cause"] == cause:
            return seen
        time.sleep(0.5)
    raise AssertionError(f"the reader never showed {cause}: {seen}")


def texts(hooks):
    return [widget["text"] for widget in hooks.widgets()["widgets"] if widget["text"]]


class Lab:
    """The reader, and the server it is told to use."""

    def __init__(self, reader, hooks, home, artifacts):
        self.console = reader["console"]
        self.hooks = hooks
        self.home = home
        self.artifacts = artifacts

    def use(self, hostname, port, use_ssl=False):
        mark = self.console.mark()
        answer = self.hooks.command("api.configuration.set", {"hostname": hostname, "port": port, "useSSL": use_ssl})
        assert answer.get("success"), answer
        return mark

    def go_home(self):
        return self.use(*self.home)

    def try_again(self):
        self.hooks.tap_text(next(text for text in texts(self.hooks) if text in RETRY))

    def expect_problem(self, cause, timeout=SHOWN_SECONDS):
        seen = wait_cause(self.hooks, cause, timeout)
        self.hooks.wait_for(screen=SCREEN, timeout=10)
        # The hooks list what can be tapped; the address, the explanation and the QR code are in the screenshot.
        assert any(text in RETRY for text in texts(self.hooks)), texts(self.hooks)
        self.hooks.screenshot().save(self.artifacts / f"connection-help-{cause}.png")
        return seen

    def expect_session(self, mark, timeout=RECONNECT_SECONDS):
        started = time.monotonic()
        self.console.expect(SESSION, mark, timeout)
        deadline = time.monotonic() + 10
        while self.hooks.screen() == SCREEN:
            assert time.monotonic() < deadline, "the error screen stayed although the reader is connected"
            time.sleep(0.3)
        return time.monotonic() - started


@pytest.fixture
def lab(reader, hooks, artifacts):
    before = hooks.command("api.status.get")
    assert before["diagnosis"]["cause"] == "none", before
    lab = Lab(reader, hooks, (before["hostname"], before["port"], before["useSSL"]), artifacts)
    yield lab
    mark = reader["console"].mark()
    now = hooks.command("api.status.get")
    if (now["hostname"], now["port"], now["useSSL"]) != lab.home:
        mark = lab.go_home()
        lab.expect_session(mark)


@pytest.fixture
def server():
    server = FaultyServer(int(os.environ["API_PORT"]))
    yield server
    server.close()


@pytest.fixture
def here(hooks):
    return api_host(hooks.command("network.status.get")["wifi_ip"])


def test_proxy_without_websockets(lab, server, here):
    """The reader names the proxy, and connects once it is repaired."""
    server.mode = faulty_server.NO_UPGRADE
    lab.use(here, server.port)
    seen = lab.expect_problem("proxy-websocket")
    assert seen["httpStatus"] in (200, 404), seen
    mark = lab.console.mark()
    server.mode = faulty_server.FORWARD
    print(f"connected by itself after {lab.expect_session(mark):.0f} s")


@wss_run
def test_proxy_without_websockets_over_https(lab, server, here):
    """The customer's fault: with a good certificate, it never looks like a certificate search."""
    server.tls = faulty_server.trusted(here)
    mark = lab.use(here, server.port, True)
    lab.expect_session(mark)
    server.mode = faulty_server.NO_UPGRADE
    server.drop_connections()
    deadline = time.monotonic() + 150
    while (seen := diagnosis(lab.hooks))["cause"] != "proxy-websocket":
        assert not seen["searchingCertificate"], seen
        assert time.monotonic() < deadline, seen
        time.sleep(0.5)
    mark = lab.console.mark()
    server.mode = faulty_server.FORWARD
    lab.expect_session(mark)


@wss_run
def test_renewed_certificate(lab, server, here):
    """A certificate that stops being valid is named, also while the reader looks for another authority, and the
    reader comes back once the server has a good one again."""
    good = faulty_server.trusted(here)
    server.tls = good
    mark = lab.use(here, server.port, True)
    lab.expect_session(mark)
    server.tls = faulty_server.self_signed(here)
    server.drop_connections()
    lab.expect_problem("certificate", timeout=150)
    lab.console.expect("Searching the whole certificate list again", mark, 5)
    time.sleep(20)
    assert lab.hooks.screen() == SCREEN and diagnosis(lab.hooks)["cause"] == "certificate"
    mark = lab.console.mark()
    server.tls = good
    lab.expect_session(mark, timeout=180)


@pytest.mark.parametrize("mode, cause", [
    (faulty_server.SERVER_DOWN, "server-down"),
    (faulty_server.OTHER_SERVER, "address"),
    (faulty_server.HTTPS_REDIRECT, "ssl-mismatch"),
])
def test_http_answers(lab, server, here, mode, cause):
    """Each fault shows its own cause; "Try again" keeps it while it lasts and connects at once when it is gone."""
    server.mode = mode
    lab.use(here, server.port)
    lab.expect_problem(cause)
    before = server.connections
    lab.try_again()
    deadline = time.monotonic() + 15
    while server.connections == before:
        assert time.monotonic() < deadline, "Try again made no attempt"
        time.sleep(0.2)
    time.sleep(3)
    assert lab.hooks.screen() == SCREEN
    assert diagnosis(lab.hooks)["cause"] == cause
    mark = lab.console.mark()
    server.mode = faulty_server.FORWARD
    lab.try_again()
    lab.expect_session(mark, timeout=20)


def test_unknown_name(lab):
    lab.use("attraccess.invalid", 443, True)
    lab.expect_problem("address")


def test_unreachable_server(lab, here):
    with socket.create_server(("0.0.0.0", 0)) as free:
        port = free.getsockname()[1]
    lab.use(here, port)
    lab.expect_problem("unreachable", timeout=120)


def test_attempts_go_on_after_one_that_fails_at_once(lab):
    """An attempt can be over before the client's start returns; every next address still gets its own attempt."""
    for port in range(2001, 2031):
        mark = lab.use("127.0.0.1", port)
        lab.console.expect("Connection attempt failed", mark, 15)


def test_settings_while_an_attempt_runs(lab):
    """"Settings" answers at once although the running attempt waits for a server that stays silent."""
    lab.use("192.0.2.1", 8080)
    lab.expect_problem("unreachable", timeout=120)
    mark = lab.console.mark()
    lab.try_again()
    lab.console.expect("Connecting to WebSocket|reusing existing client", mark, 10)
    lab.hooks.tap_text(next(text for text in texts(lab.hooks) if text in SETTINGS))
    try:
        started = time.monotonic()
        while time.monotonic() - started < 25:
            asked = time.monotonic()
            assert lab.hooks.screen() != SCREEN
            assert time.monotonic() - asked < 3, "the reader stood still"
            time.sleep(0.5)
        assert "ESP-ROM" not in lab.console.since(mark), "the reader restarted"
    finally:
        # Open settings pause the connection attempts, which would fail the fixture's way home too.
        lab.hooks.tap_text(LEAVE_PIN_KEY)


def test_ssl_switch_on_for_a_plain_server(lab, server, here):
    lab.use(here, server.port, True)
    lab.expect_problem("ssl-mismatch")


def test_ssl_switch_off_for_an_https_server(lab, server, here):
    server.tls = faulty_server.self_signed(here)
    lab.use(here, server.port, False)
    lab.expect_problem("ssl-mismatch")


def test_self_signed_certificate(lab, server, here):
    """The search tries every certificate authority, in well under two minutes, and only then shows the error."""
    server.tls = faulty_server.self_signed(here)
    started = time.monotonic()
    lab.use(here, server.port, True)
    lab.expect_problem("certificate", timeout=200)
    seconds = time.monotonic() - started
    print(f"full certificate search: {seconds:.0f} s, {server.connections} connections")
    assert seconds < 120


def test_wrong_name_on_the_certificate(lab, server, here):
    """ESP-IDF reports no reason on the reader (flags 0), so the error comes after the full search."""
    server.tls = faulty_server.self_signed("another.example")
    mark = lab.use(here, server.port, True)
    seen = wait_cause(lab.hooks, "certificate", 200)
    print(json.dumps(seen), lab.console.since(mark).count("Connection attempt failed"))


def test_short_outage_shows_nothing(lab, server, here):
    """A reader that was connected keeps quiet for the first minute."""
    mark = lab.use(here, server.port)
    lab.expect_session(mark)
    server.mode = faulty_server.SERVER_DOWN
    server.drop_connections()
    started = time.monotonic()
    while time.monotonic() - started < 50:
        assert lab.hooks.screen() != SCREEN, f"error screen after {time.monotonic() - started:.0f} s"
        time.sleep(1)
    lab.expect_problem("server-down", timeout=90)
    mark = lab.console.mark()
    server.mode = faulty_server.FORWARD
    lab.expect_session(mark)


def test_no_wifi(lab, target):
    answer = lab.hooks.command("network.wifi.credentials.set", {"ssid": "att-2064-no-such-network", "password": "not-a-network"})
    assert "error" not in answer, answer
    try:
        wait_cause(lab.hooks, "network", 90)
        lab.hooks.wait_for(screen=SCREEN, timeout=10)
        lab.hooks.screenshot().save(lab.artifacts / "connection-help-network.png")
    finally:
        mark = lab.console.mark()
        send_reader_wifi(target, PIN)
    lab.expect_session(mark, timeout=120)


def test_bluetooth_help_on_a_paired_reader(lab, server, here):
    """The button opens the window, attempts go on behind it, and it closes by itself once the reader is back."""
    opened = r'Bluetooth setup open as "([^"]+)"'
    mark = lab.console.mark()
    server.tls = faulty_server.self_signed("another.example")
    lab.use(here, server.port, True)
    lab.expect_problem("certificate", timeout=200)
    assert not re.search(opened, lab.console.since(mark)), "a paired reader opened Bluetooth by itself"
    lab.hooks.tap_text(next(text for text in texts(lab.hooks) if text in BLUETOOTH))
    lab.console.expect(opened, mark, 15)
    assert not any(text in BLUETOOTH for text in texts(lab.hooks)), "the button stayed while the window is open"
    lab.hooks.screenshot().save(lab.artifacts / "connection-help-bluetooth-open.png")
    attempts = server.connections
    time.sleep(75)
    assert server.connections > attempts, "no attempt while Bluetooth was open"
    heap = lab.hooks.command("system.heap.get")
    print("internal heap with Bluetooth open:", json.dumps(heap))
    mark = lab.go_home()
    lab.expect_session(mark)
    lab.console.expect("Bluetooth setup closed", mark, 30)


def test_bluetooth_help_outlasts_an_unreachable_server(lab, here):
    """The restart after 90 s without any answer waits while somebody uses the Bluetooth window."""
    with socket.create_server(("0.0.0.0", 0)) as free:
        port = free.getsockname()[1]
    mark = lab.use(here, port)
    lab.expect_problem("unreachable", timeout=120)
    lab.hooks.tap_text(next(text for text in texts(lab.hooks) if text in BLUETOOTH))
    lab.console.expect("Bluetooth setup open as", mark, 15)
    time.sleep(120)
    assert "ESP-ROM" not in lab.console.since(mark) and not lab.console.lost, "the reader restarted with Bluetooth open"
    lab.expect_problem("unreachable")
    mark = lab.go_home()
    lab.expect_session(mark)
    lab.console.expect("Bluetooth setup closed", mark, 30)


def test_new_address_forgets_the_old_servers_session_error(lab, server, here):
    """After "secure connection fails" at one server, the next address shows its own fault at once."""
    server.mode = faulty_server.NO_SUBPROTOCOL
    lab.use(here, server.port)
    lab.expect_problem("session-failed", timeout=120)
    lab.use("attraccess.invalid", 443, True)
    seen = lab.expect_problem("address")
    assert seen["lastCause"] == "address", seen


def restarted(target, reader, mark):
    """Whether the reader restarted itself since ``mark``. Such a restart ends the serial connection, so reopen it."""
    console = reader["console"]
    if not console.lost and "ESP-ROM" not in console.since(mark):
        return False
    close_console(target, reader)
    time.sleep(3)
    reopen_console(target, reader)
    return True


def test_missing_card_reader_module(lab, target, reader, api, admin):
    """The reader restarts once for it, then says so, stays connected, and works again once the module answers."""
    mark = lab.console.mark()
    lab.hooks.command("rfid.module.hide", {"hidden": True})
    restarts = 0
    try:
        deadline = time.monotonic() + 150
        while True:
            assert time.monotonic() < deadline, "the module error never came"
            if restarted(target, reader, mark):
                restarts += 1
                mark = lab.console.mark()
                continue
            try:
                if lab.hooks.screen() == SCREEN and diagnosis(lab.hooks)["readerModuleMissing"]:
                    break
            except TimeoutError:
                pass
            time.sleep(1)
        assert restarts == 1, restarts
        lab.hooks.screenshot().save(lab.artifacts / "connection-help-reader-module.png")
        time.sleep(30)
        assert lab.hooks.screen() == SCREEN
        assert lab.hooks.command("api.status.get")["status"] == "authenticated"
        assert not restarted(target, reader, mark), "the reader restarted again"
    finally:
        lab.hooks.command("rfid.module.hide", {"hidden": False})
    deadline = time.monotonic() + 60
    while lab.hooks.screen() == SCREEN:
        assert time.monotonic() < deadline, "the module error stayed"
        time.sleep(1)


@long_run
@pytest.mark.parametrize("fault", ["server-down", "certificate", "unreachable"])
def test_no_restart_loop(lab, target, reader, server, here, fault):
    """15 minutes of an answering server never restart the reader; an unreachable one does it at most once."""
    port = server.port
    if fault == "server-down":
        server.mode = faulty_server.SERVER_DOWN
    elif fault == "certificate":
        server.tls = faulty_server.self_signed(here)
    else:
        server.close()
    mark = lab.use(here, port, fault == "certificate")
    restarts = 0
    deadline = time.monotonic() + 15 * 60
    while time.monotonic() < deadline:
        time.sleep(5)
        if restarted(target, reader, mark):
            restarts += 1
            mark = lab.console.mark()
    print(f"{fault}: {restarts} restarts in 15 minutes")
    assert restarts <= (1 if fault == "unreachable" else 0)
    lab.expect_problem(fault)
