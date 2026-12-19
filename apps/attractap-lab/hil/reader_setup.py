"""Steps of the HIL ``reader`` fixture that must not leave the run stuck (ATT-1610).

A Wi-Fi miss during setup once left the reader's serial port open on the lab host: the setup's
cleanup closed the port only on the secure profile, so every rerun's esptool failed with "Device or
resource busy". This module frees the port on every profile, retries the Wi-Fi step once and
stops setting the reader up after two failed setups in one run. It does not import labgrid, so the
unit tests in tests/test_reader_setup.py cover it with fakes.
"""

import contextlib

CREDENTIALS_RESPONSE = r"RESP network\.wifi\.credentials\.set ([^\r\n]*)"
GOT_IP = r"Got IP (\d+\.\d+\.\d+\.\d+)"
RESPONSE_SECONDS = 30
GOT_IP_SECONDS = 60
# The setup that failed and the one rerun of its test (HIL_RERUNS=1).
SETUP_ATTEMPTS = 2


def release_serial(target, driver, console):
    """Stop the console capture and close the reader's serial port.

    Runs on every profile and also when no console was opened yet. Never raises: it runs in a
    ``finally``, where an error would hide the one that ended the setup. Unlike
    ``attractap_lab.serial_recovery.close_console`` it accepts a missing console and a console whose
    ``stop`` fails.
    """
    if console is not None:
        with contextlib.suppress(Exception):
            console.stop()
    with contextlib.suppress(Exception):
        target.deactivate(driver)


def cleanup(target, driver, console, wipe=None):
    """The reader fixture's ``finally``: close the serial port, then run ``wipe`` (the secure profile's
    erase), which needs the port closed. Runs after a failed setup as well as after the session."""
    release_serial(target, driver, console)
    if wipe is not None:
        wipe(target)


def connect_wifi(console, send_credentials, reset, log=print):
    """Send the lab Wi-Fi credentials and return the address the reader got.

    If the reader shows no ``Got IP`` in time, ``reset`` hardware-resets it (and reopens the
    console) and the credentials are sent once more. An error reply, no reply at all or a failed
    ``send_credentials`` is a real fault and is not retried.
    """
    mark = console.mark()
    send_credentials()
    try:
        return _got_ip(console, mark)
    except AssertionError as timeout:
        log(f"Wi-Fi retry: the reader got no IP address within {GOT_IP_SECONDS} s; "
            "resetting it and sending the credentials again")
        # Marked before the reset: a reader that rejoins with the stored credentials while it
        # boots logs its address before the credentials arrive again.
        mark = console.mark()
        reset()
        send_credentials()
        try:
            return _got_ip(console, mark)
        except AssertionError:
            raise AssertionError(
                "reader got no IP address on the lab Wi-Fi after 2 attempts (credentials sent, reader reset, "
                f"credentials sent again, {GOT_IP_SECONDS} s each)"
            ) from timeout


def _got_ip(console, mark):
    """Wait for the credentials reply after ``mark``, then for the address; only the latter may time out."""
    try:
        response = console.expect(CREDENTIALS_RESPONSE, mark, RESPONSE_SECONDS).group(1)
    except AssertionError as error:
        raise WifiCredentialsFailed(f"reader did not answer the Wi-Fi credentials within {RESPONSE_SECONDS} s") from error
    if b"error" in response.lower():
        raise WifiCredentialsFailed(f"reader refused the Wi-Fi credentials: {response.decode(errors='replace')}")
    return console.expect(GOT_IP, mark, GOT_IP_SECONDS).group(1).decode()


class WifiCredentialsFailed(Exception):
    """The reader did not accept the credentials: not a Wi-Fi miss, so it is not retried."""


class SetupAttempts:
    """Counts failed reader setups in this run and refuses more than ``limit``.

    pytest-rerunfailures discards a failed session fixture, so every test's rerun would set the
    reader up again, about two minutes each. After ``limit`` failures the setup fails at once.
    """

    def __init__(self, limit=SETUP_ATTEMPTS):
        self.limit = limit
        self.failures = []

    def check(self):
        """Raise without touching the reader once the setup has failed ``limit`` times."""
        if len(self.failures) >= self.limit:
            raise AssertionError(
                f"reader setup already failed {len(self.failures)} times in this run, not trying again: "
                f"{self.failures[0]}"
            )

    def failed(self, error):
        """Record a failed setup (as text: the exception would keep the failed setup's frames alive)."""
        self.failures.append(f"{type(error).__name__}: {error}")

    @contextlib.contextmanager
    def counted(self):
        """Record an error raised inside the block as a failed setup."""
        try:
            yield
        except Exception as error:
            self.failed(error)
            raise
