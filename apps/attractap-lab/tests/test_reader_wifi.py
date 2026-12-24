"""Host-side Wi-Fi provisioning: device lookup, claim check and serial line."""

import json
import os
import select
import termios
import threading
import tty

import pytest

from attractap_lab import reader_wifi


def test_reader_device_uses_the_readers_serial(tmp_path):
    config = tmp_path / "exporter.yaml"
    config.write_text(
        "reader-1:\n"
        "  USBSerialPort: {match: {ID_SERIAL_SHORT: 'AA:BB'}}\n"
        "  NfcEmulatorSerial: {cls: USBSerialPort, match: {ID_SERIAL_SHORT: 'CC:DD'}}\n"
    )
    by_id = tmp_path / "by-id"
    by_id.mkdir()
    (by_id / "usb-Espressif_USB_JTAG_serial_debug_unit_AA:BB-if00").touch()
    (by_id / "usb-Espressif_USB_JTAG_serial_debug_unit_CC:DD-if00").touch()
    assert reader_wifi.reader_device(config, "reader-1", by_id).endswith("_AA:BB-if00")
    with pytest.raises(SystemExit):
        reader_wifi.reader_device(config, "unknown", by_id)


def test_command_line_is_one_bounded_line():
    line = reader_wifi.command_line("Lab", 'pa"ss', "4711")
    assert line.startswith(b"\nCMND network.wifi.credentials.set ") and line.endswith(b"\n")
    payload = json.loads(line.split(b" ", 2)[2])
    assert payload == {"authCode": "4711", "ssid": "Lab", "password": 'pa"ss'}
    with pytest.raises(SystemExit):
        reader_wifi.command_line("Lab", "x" * 300, "4711")


@pytest.mark.parametrize("owner", [None, "attractap-lab-janitor/janitor"])
def test_refuses_unclaimed_or_parking_readers(tmp_path, monkeypatch, owner):
    monkeypatch.setattr(reader_wifi, "holder", lambda *args: owner)
    sent = []
    monkeypatch.setattr(reader_wifi, "send", lambda *args: sent.append(args))
    credentials = tmp_path / "wifi.json"
    credentials.write_text('{"ssid": "Lab", "password": "secret123"}')
    with pytest.raises(SystemExit):
        reader_wifi.main(["--place", "reader-1", "--auth-code", "4711", "--credentials", str(credentials),
                          "--exporter-config", str(tmp_path / "missing.yaml")])
    assert sent == []


def test_rejects_unsafe_arguments():
    with pytest.raises(SystemExit):
        reader_wifi.main(["--place", "../x", "--auth-code", "4711", "--credentials", "c", "--exporter-config", "e"])
    with pytest.raises(SystemExit):
        reader_wifi.main(["--place", "reader-1", "--auth-code", "1 2", "--credentials", "c", "--exporter-config", "e"])


@pytest.fixture
def reader_tty():
    """A pty standing in for the reader's tty: ``(reader side, console handle, device path)``."""
    reader, console = os.openpty()
    try:
        yield reader, console, os.ttyname(console)
    finally:
        os.close(reader)
        os.close(console)


def send_and_receive(reader, device, line):
    """What the reader side gets from ``send``; read meanwhile, as macOS drains a pty only once it is read."""
    received = []
    thread = threading.Thread(target=lambda: received.append(os.read(reader, 100)), daemon=True)
    thread.start()
    reader_wifi.send(device, line)
    thread.join(5)
    return b"".join(received)


def test_send_leaves_an_open_console_alone(reader_tty):
    """The session's ser2net keeps its settings and unread input; VMIN=0 or a flush made it hang up."""
    reader, console, device = reader_tty
    tty.setraw(console)  # VMIN=1, as ser2net sets it
    settings = termios.tcgetattr(console)
    os.write(reader, b"unread reader log")
    assert select.select([console], [], [], 5)[0]
    assert send_and_receive(reader, device, b"\nCMND x {}\n") == b"\nCMND x {}\n"
    assert termios.tcgetattr(console) == settings
    assert select.select([console], [], [], 0)[0], "the console's unread input was discarded"
    assert os.read(console, 100) == b"unread reader log"


def test_send_makes_an_unused_tty_raw(reader_tty):
    """Without a console the tty may still echo the reader's output back to it and translate newlines."""
    reader, console, device = reader_tty
    settings = termios.tcgetattr(console)
    settings[1] |= termios.OPOST | termios.ONLCR
    settings[3] |= termios.ICANON | termios.ECHO
    termios.tcsetattr(console, termios.TCSANOW, settings)
    assert send_and_receive(reader, device, b"\nCMND x {}\n") == b"\nCMND x {}\n"
    raw = termios.tcgetattr(console)
    assert not raw[3] & (termios.ICANON | termios.ECHO)
    assert raw[6][termios.VMIN] in (1, b"\x01")
