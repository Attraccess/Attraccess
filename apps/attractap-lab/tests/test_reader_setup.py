"""A failed HIL reader setup frees the serial port, retries Wi-Fi once and is not repeated forever (ATT-1610)."""

from pathlib import Path
import re
import sys

import pytest

HIL = Path(__file__).parents[1] / "hil"
pytestmark = pytest.mark.skipif(not (HIL / "reader_setup.py").is_file(), reason="hil/ is not part of this package build")


@pytest.fixture
def reader_setup(monkeypatch):
    monkeypatch.syspath_prepend(str(HIL))
    import reader_setup

    yield reader_setup
    sys.modules.pop("reader_setup", None)


class Target:
    """Records driver (de)activations; ``deactivate_error`` is raised by deactivate."""

    def __init__(self, deactivate_error=None):
        self.calls = []
        self.deactivate_error = deactivate_error

    def deactivate(self, driver):
        self.calls.append(("deactivate", driver))
        if self.deactivate_error:
            raise self.deactivate_error


class Console:
    """A reader log: each send of the credentials appends the next scripted reply lines."""

    def __init__(self, *replies):
        self.data = b""
        self.replies = list(replies)
        self.stopped = 0
        self.timeouts = 0

    def stop(self):
        self.stopped += 1

    def mark(self):
        return len(self.data)

    def reply(self):
        self.data += self.replies.pop(0)

    def expect(self, pattern, since, timeout):
        match = re.compile(pattern.encode()).search(self.data, since)
        if match:
            return match
        self.timeouts += 1
        raise AssertionError(f"reader log did not show /{pattern}/ within {timeout}s (timeout {self.timeouts})")


ACCEPTED = b"RESP network.wifi.credentials.set {\"ok\":true}\n"
GOT_IP = ACCEPTED + b"Got IP 10.0.0.42\n"


class Wifi:
    """The send and reset callables of connect_wifi, counting their calls."""

    def __init__(self, console, send_error=None):
        self.console = console
        self.send_error = send_error
        self.sent = 0
        self.resets = 0
        self.notes = []

    def send(self):
        self.sent += 1
        if self.send_error:
            raise self.send_error
        self.console.reply()

    def reset(self):
        self.resets += 1

    def connect(self, reader_setup):
        return reader_setup.connect_wifi(self.console, self.send, self.reset, log=self.notes.append)


def run_setup(reader_setup, target, console, secure, wipes, fail_before_console=False):
    """A failing reader setup with the fixture's cleanup; ``wipes`` records the driver calls each wipe saw."""
    opened = None
    try:
        if fail_before_console:
            raise ConnectionError("RFC2217 negotiation timed out")
        opened = console
        raise AssertionError("reader log did not show /Got IP/ within 60s")
    finally:
        wipe = (lambda target: wipes.append(list(target.calls))) if secure else None
        reader_setup.cleanup(target, "serial", opened, wipe)


@pytest.mark.parametrize("secure", [False, True])
def test_failed_setup_closes_the_serial_port_on_every_profile(reader_setup, secure):
    target, console, wipes = Target(), Console(), []

    with pytest.raises(AssertionError, match="Got IP"):
        run_setup(reader_setup, target, console, secure, wipes)

    assert console.stopped == 1
    assert target.calls == [("deactivate", "serial")]
    # The secure wipe still runs, after the port is closed.
    assert wipes == ([[("deactivate", "serial")]] if secure else [])


def test_setup_that_failed_before_the_console_still_closes_the_port(reader_setup):
    target, wipes = Target(), []

    with pytest.raises(ConnectionError):
        run_setup(reader_setup, target, Console(), True, wipes, fail_before_console=True)

    assert target.calls == [("deactivate", "serial")]
    assert wipes == [[("deactivate", "serial")]]


def test_a_failing_deactivate_does_not_hide_the_setup_error(reader_setup):
    target, wipes = Target(deactivate_error=RuntimeError("driver not active")), []

    with pytest.raises(AssertionError, match="Got IP"):
        run_setup(reader_setup, target, Console(), True, wipes)

    assert target.calls == [("deactivate", "serial")]
    assert wipes == [[("deactivate", "serial")]]


def test_a_failing_console_stop_does_not_stop_the_release(reader_setup):
    class BrokenConsole(Console):
        def stop(self):
            raise OSError("capture thread gone")

    target = Target()
    reader_setup.release_serial(target, "serial", BrokenConsole())

    assert target.calls == [("deactivate", "serial")]


def test_wifi_on_the_first_try_needs_no_reset(reader_setup):
    wifi = Wifi(Console(GOT_IP))

    assert wifi.connect(reader_setup) == "10.0.0.42"
    assert (wifi.sent, wifi.resets, wifi.notes) == (1, 0, [])


def test_a_missed_wifi_join_resets_the_reader_and_sends_again_once(reader_setup):
    wifi = Wifi(Console(ACCEPTED, GOT_IP))

    assert wifi.connect(reader_setup) == "10.0.0.42"
    assert (wifi.sent, wifi.resets) == (2, 1)
    assert len(wifi.notes) == 1 and wifi.notes[0].startswith("Wi-Fi retry: the reader got no IP address")


def test_a_reader_that_rejoins_while_it_boots_counts(reader_setup):
    console = Console(ACCEPTED, ACCEPTED)
    wifi = Wifi(console)
    rejoin = wifi.reset

    def reset():
        rejoin()
        console.data += b"Got IP 10.0.0.43\n"

    wifi.reset = reset

    assert wifi.connect(reader_setup) == "10.0.0.43"
    assert (wifi.sent, wifi.resets) == (2, 1)


def test_two_missed_wifi_joins_fail_clearly(reader_setup):
    wifi = Wifi(Console(ACCEPTED, ACCEPTED))

    with pytest.raises(AssertionError, match="no IP address on the lab Wi-Fi after 2 attempts") as failure:
        wifi.connect(reader_setup)

    assert (wifi.sent, wifi.resets) == (2, 1)
    assert len(wifi.notes) == 1
    # The cause is the first attempt's timeout, not the second's.
    assert str(failure.value.__cause__).endswith("(timeout 1)")


def test_a_refused_second_send_is_not_hidden_by_the_first_reply(reader_setup):
    wifi = Wifi(Console(ACCEPTED, b'RESP network.wifi.credentials.set {"error":"BUSY"}\n'))

    with pytest.raises(reader_setup.WifiCredentialsFailed, match="BUSY"):
        wifi.connect(reader_setup)

    assert (wifi.sent, wifi.resets) == (2, 1)


def test_a_refused_credential_is_not_retried(reader_setup):
    wifi = Wifi(Console(b"RESP network.wifi.credentials.set {\"error\":\"UNAUTHORIZED\"}\n"))

    with pytest.raises(reader_setup.WifiCredentialsFailed, match="UNAUTHORIZED"):
        wifi.connect(reader_setup)

    assert (wifi.sent, wifi.resets) == (1, 0)


def test_no_credentials_reply_is_not_retried(reader_setup):
    wifi = Wifi(Console(b""))

    with pytest.raises(reader_setup.WifiCredentialsFailed, match="did not answer the Wi-Fi credentials within 30 s"):
        wifi.connect(reader_setup)

    assert (wifi.sent, wifi.resets) == (1, 0)


def test_a_failed_credentials_command_is_not_retried(reader_setup):
    wifi = Wifi(Console(), send_error=OSError("attractap-lab-reader-wifi exited with 1"))

    with pytest.raises(OSError):
        wifi.connect(reader_setup)

    assert (wifi.sent, wifi.resets) == (1, 0)


def attempt(attempts, flashed, error=None):
    """One reader fixture setup: check the cap, then 'flash' and maybe fail."""
    attempts.check()
    with attempts.counted():
        flashed.append(True)
        if error:
            raise error


def test_setup_stops_after_two_failures_and_quotes_the_first(reader_setup):
    attempts, flashed = reader_setup.SetupAttempts(), []
    for error in (AssertionError("no IP after 2 attempts"), RuntimeError("second")):
        with pytest.raises(type(error)):
            attempt(attempts, flashed, error)

    with pytest.raises(AssertionError) as refused:
        attempt(attempts, flashed)

    assert len(flashed) == 2
    assert str(refused.value) == (
        "reader setup already failed 2 times in this run, not trying again: AssertionError: no IP after 2 attempts")


def test_a_rerun_after_one_failure_still_sets_up(reader_setup):
    attempts, flashed = reader_setup.SetupAttempts(), []
    with pytest.raises(AssertionError):
        attempt(attempts, flashed, AssertionError("Wi-Fi glitch"))

    attempt(attempts, flashed)
    attempt(attempts, flashed)

    assert len(flashed) == 3


def test_a_skip_is_not_a_failed_setup(reader_setup):
    attempts = reader_setup.SetupAttempts(limit=1)
    with pytest.raises(pytest.skip.Exception):
        with attempts.counted():
            pytest.skip("no reader on this place")

    attempts.check()
