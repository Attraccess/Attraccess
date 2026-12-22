"""Switch a held reader's USB power, through a network switch or a hub port.

Runs as root on the lab host; the labgrid account may only invoke it through
sudo. A place's power is either a Tasmota USB power switch in the reader's
cable or a port of a USB hub with per-port power switching.

A Tasmota switch's web password is generated here on first use and kept in a
file readable by root alone; a switch without a password gets it then.
Afterwards only this host can switch the reader or open the switch's web
interface.

A hub port is switched with uhubctl, by its exact location. A USB 3 hub is two
hubs on the bus, a USB 2 and a USB 3 one, and the port keeps its power while
either side has it on, so both are given. uhubctl's own pairing of the two
sides can pick the wrong USB 3 hub on hubs built from several identical chips
(it switched an internal link of the RSHTECH RSH-A16), so it runs with `-e`.
A port with a hub behind it is refused: cutting an internal link can hang
the whole hub.
"""

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from .reader_wifi import NAME, holder

# Tasmota's web user is fixed; its password holds at most 32 characters.
USER = "admin"
PASSWORD_BYTES = 24  # 32 URL-safe characters


# A USB device location as uhubctl and sysfs name it: bus-port[.port...].
LOCATION = re.compile(r"[0-9]+-[0-9]+(\.[0-9]+)*")
SYSFS_USB = Path("/sys/bus/usb/devices")
HUB_CLASS = "09"


class SwitchError(Exception):
    pass


def password(path):
    """Return the switches' password, generating it on first use."""
    path = Path(path)
    if not path.exists():
        secret = secrets.token_urlsafe(PASSWORD_BYTES)
        with tempfile.NamedTemporaryFile("w", dir=path.parent, prefix=".reader-switch-", delete=False) as out:
            out.write(secret + "\n")
        try:
            # A concurrent first use may have won; keep its password.
            os.link(out.name, path)
        except FileExistsError:
            pass
        finally:
            os.unlink(out.name)
    return path.read_text().strip()


def command(host, cmnd, secret=None, timeout=10.0):
    """Run a Tasmota command; return (HTTP status, JSON reply)."""
    query = {"user": USER, "password": secret} if secret is not None else {}
    query["cmnd"] = cmnd
    try:
        # With its HTTP API off, Tasmota only answers requests whose referer is
        # its own page at its IP address, not at its host name.
        name, _, port = host.partition(":")
        address = socket.gethostbyname(name) + (f":{port}" if port else "")
        request = Request(f"http://{address}/cm?{urlencode(query)}", headers={"Referer": f"http://{address}/"})
        with urlopen(request, timeout=timeout) as response:
            status, body = response.status, response.read()
    except HTTPError as error:
        status, body = error.code, error.read()
    except (URLError, OSError) as error:
        # The URL holds the password: report the reason only.
        raise SwitchError(f"{host}: {getattr(error, 'reason', error)}") from None
    try:
        return status, json.loads(body or b"{}")
    except ValueError:
        raise SwitchError(f"{host}: no JSON reply (HTTP {status}); is it a Tasmota switch?") from None


def secure(host, secret):
    """Give a switch without a password ours; fail if it has another one.

    Returns the switch's state ({"POWER": "ON" | "OFF"}).
    """
    status, _ = command(host, "Power")
    if status == 200:
        # The reply echoes the password: never print it.
        status, _ = command(host, f"WebPassword {secret}")
        if status != 200:
            raise SwitchError(f"{host}: setting its web password failed (HTTP {status})")
    status, reply = command(host, "Power", secret)
    if status == 401:
        raise SwitchError(f"{host}: the switch has another web password; reset it (README \"Reader power\")")
    if status != 200 or "POWER" not in reply:
        raise SwitchError(f"{host}: unexpected reply to Power (HTTP {status})")
    return reply


def switch(host, secret, on):
    state = "ON" if on else "OFF"
    status, reply = command(host, f"Power {state}", secret)
    if status != 200 or reply.get("POWER") != state:
        raise SwitchError(f"{host}: switching {state.lower()} failed (HTTP {status}, {reply})")


def hub_port(spec):
    """Validate a hub port {"hub": "1-8.4", "port": 4, "usb3Hub": "2-4.4" | None}."""
    hubs = [spec.get("hub"), spec.get("usb3Hub")]
    if not isinstance(spec.get("hub"), str) or not all(hub is None or LOCATION.fullmatch(str(hub)) for hub in hubs):
        raise SwitchError(f"invalid hub location in {spec}")
    port = spec.get("port")
    if not isinstance(port, int) or isinstance(port, bool) or not 1 <= port <= 14:
        raise SwitchError(f"invalid hub port in {spec}")
    return [hub for hub in hubs if hub is not None], port


def behind_port(hub, port, sysfs):
    """The device class of what is plugged into the port, or None when empty."""
    device = sysfs / f"{hub}.{port}"
    try:
        return (device / "bDeviceClass").read_text().strip()
    except FileNotFoundError:
        return None


def uhubctl(tool, hub, port, action, run=subprocess.run):
    """Run uhubctl on one hub's port; action None only reports the status."""
    args = [tool, "-e", "-l", hub, "-p", str(port)]
    if action is not None:
        args += ["-a", action]
    if action == "off":
        args += ["-r", "20"]  # some hubs need the request repeated before the port stays off
    try:
        result = run(args, check=True, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=30)
    except subprocess.CalledProcessError as error:
        raise SwitchError(f"uhubctl {hub} port {port}: {(error.stderr or error.stdout or '').strip() or error}") from None
    except (OSError, subprocess.TimeoutExpired) as error:
        raise SwitchError(f"uhubctl {hub} port {port}: {error}") from None
    return result.stdout


def port_powered(status, port):
    """Read a port's power from uhubctl's status output."""
    match = re.search(rf"^\s*Port {port}: [0-9a-f]{{4}} (\w+)", status, re.MULTILINE)
    if match is None:
        raise SwitchError(f"uhubctl reported no port {port}")
    return match.group(1) != "off"


def switch_hub_port(spec, action, tool="uhubctl", run=None, sysfs=None):
    """Switch or read a hub port; return "on" or "off"."""
    run = run or subprocess.run
    sysfs = sysfs or SYSFS_USB
    hubs, port = hub_port(spec)
    if not (sysfs / hubs[0]).exists():
        raise SwitchError(f"no hub at {hubs[0]}; is the hub plugged into the same host port?")
    # Over a USB 2 link only the USB 2 side exists, and it alone switches the port.
    hubs = hubs[:1] + [hub for hub in hubs[1:] if (sysfs / hub).exists()]
    for hub in hubs:
        if behind_port(hub, port, sysfs) == HUB_CLASS:
            raise SwitchError(f"{hub} port {port} leads to another hub; refusing to switch an internal link")
    if action == "get":
        powered = [port_powered(uhubctl(tool, hub, port, None, run), port) for hub in hubs]
        return "on" if any(powered) else "off"
    # Off: the USB 3 side first, so the port is never left powered by it alone
    # longer than needed; on: the reverse.
    for hub in (reversed(hubs) if action == "off" else hubs):
        uhubctl(tool, hub, port, action, run)
    return action


def main(argv=None):
    parser = argparse.ArgumentParser(description="Switch the USB power switch in a held reader's cable")
    parser.add_argument("action", choices=["on", "off", "get", "secure"],
                        help="secure only sets the password on a switch that has none")
    parser.add_argument("--place", help="the place (default for secure: every place with a switch)")
    parser.add_argument("--switches", required=True,
                        help='JSON file {"place": "switch host" | {"hub": "1-8.4", "port": 4, "usb3Hub": "2-4.4"}}')
    parser.add_argument("--password-file", required=True)
    parser.add_argument("--uhubctl", default="uhubctl")
    parser.add_argument("--coordinator", default="127.0.0.1:20408")
    parser.add_argument("--labgrid-client", default="labgrid-client")
    args = parser.parse_args(argv)
    if args.place is not None and not NAME.fullmatch(args.place):
        parser.error("invalid place name")
    if args.place is None and args.action != "secure":
        parser.error("--place is required")

    switches = json.loads(Path(args.switches).read_text())
    places = [args.place] if args.place is not None else sorted(switches)
    for place in places:
        if place not in switches:
            raise SystemExit(f"{place}: no power switch configured")
    if args.action in ("on", "off") and holder(args.place, args.coordinator, args.labgrid_client) is None:
        raise SystemExit(f"{args.place}: hold the place in a labgrid session first")

    if args.place is None:
        # secure only concerns network switches.
        places = [place for place in places if isinstance(switches[place], str)]
    secret = password(args.password_file) if any(isinstance(switches[place], str) for place in places) else None
    failed = False
    for place in places:
        host = switches[place]
        if isinstance(host, dict):
            try:
                if args.action == "secure":
                    raise SwitchError("a hub port has no password to set")
                state = switch_hub_port(host, args.action, args.uhubctl)
            except SwitchError as error:
                print(f"{place}: {error}", file=sys.stderr)
                failed = True
                continue
            print(f"{place}: hub port is {state}")
            continue
        try:
            state = secure(host, secret)["POWER"]
            if args.action in ("on", "off"):
                switch(host, secret, args.action == "on")
                state = args.action.upper()
        except SwitchError as error:
            print(f"{place}: {error}", file=sys.stderr)
            failed = True
            continue
        print(f"{place}: switch is {state.lower()}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
