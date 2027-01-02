# CC100 commissioning platform software

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

As of **2026-09-06**, commissioning is destructive. Existing applications and
workloads may stop working or be erased. Attraccess does not preserve, back up,
or restore preexisting CODESYS applications, retained PLC data, other workloads,
or their host settings. The [earlier preservation decision](plugins/wago/fw31-support.md) remains history.

## Guided setup

The [setup](plugins/wago/cc100-commissioning.md) is one confirmed action: **Erase and set up**. Before anything on the
controller changes, the server checks:

- the CC100 identity: a supported `751-9301`, `751-9401`, `751-9402` or `751-9403` on firmware `04.09.01(31)` or
  `04.10.06(32)`. The device-tree `model` and the DEVCONF suffix of the first `compatible` entry must form a known pair
  (see [supported controller variants](plugins/wago/cc100-commissioning.md#supported-controller-variants)).
  `/etc/os-release` is read as text; BSP `VERSION_ID="2024.12.0"` alone is insufficient.
- administrator rights, the vendor tools, the account tools of managed SSH and free storage;
- the runtime bundle of the server, the MQTT server settings and that the controller reaches that server.

Then, under an operation lock, it:

1. removes what an earlier setup or an earlier management left, and replaces WAGO's factory host keys;
2. stops and permanently disables CODESYS, including a stopped PLC enabled at boot, and verifies process and boot state
   before granting I/O;
3. prepares the firmware-installed vendor Docker runtime and activates it as needed. It pulls no engine or image from an
   external registry; unsupported packages, missing tools and ambiguous service states fail closed;
4. establishes persistent access limited to the required digital registers and rechecks output ownership and
   runtime-account permissions;
5. delivers the runtime with a restricted enrollment, creates managed access, registers the controller and waits for its
   live values.

Every step can be repeated. **Try again** and continuing after a restart of Attraccess run the same attempt from the
start, which brings the controller to the known state first. The entered password is never stored: a temporary key of
Attraccess stands in for it until managed access takes over.

## Hardware and reboot boundary

The installer follows the [runtime hardware contract](https://github.com/Attraccess/Attraccess/blob/main/apps/plugins/wago/cc100-runtime/HARDWARE.md)
and deploys with:

```text
--user 10001:10001 --cap-drop ALL --security-opt no-new-privileges
--network host --restart no
--env WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-rtu-v1
--mount type=bind,src=/sys/devices/platform/soc/44009000.spi/spi_master/spi0/spi0.0/din,dst=/run/attraccess-wago/io/din,readonly
--mount type=bind,src=/sys/kernel/dout_drv/DOUT_DATA,dst=/run/attraccess-wago/io/dout
--mount type=bind,src=/sys/devices/platform/led/leds/run-green/brightness,dst=/run/attraccess-wago/io/led-run-green
--mount type=bind,src=/sys/devices/platform/led/leds/run-red/brightness,dst=/run/attraccess-wago/io/led-run-red
```

On a `751-9402` the onboard I/O is on a coprocessor, so there are no DIN/DOUT registers.
The installer passes the shared-memory device instead of the two register mounts:

```text
--env WAGO_ONBOARD_IO=shared-memory
--device /dev/ONBOARD_IO:/run/attraccess-wago/io/onboard:rw
```

It grants UID `10001` the UIO device itself (mode `0600`, reapplied at every boot).
The runtime claims the coprocessor's write permission before its first request and
refuses to start while another owner holds it.

The two RUN LED mounts are optional status feedback. They are added only when the
files exist, and a failed LED grant never blocks I/O (see [RUN LED status](#run-led-status)).
Both DIN/DOUT sources must exist as the expected regular files, not substitute directories
or final-component symlinks. No root fallback, privileged mode, broad `/sys`,
`/dev`, host-root or Docker-socket mount is permitted. The protected runtime
state directory and separate read-only private CA mount retain their TLS contract.

The persistent boot hook `/etc/rc.d/S99_zz_attraccess_wago start` verifies CODESYS
disablement, ownership and narrow register access before starting Attraccess.
Docker's restart policy is `no`. A root-owned host supervisor permits at most five
crash restarts per supervisor run, repeating the complete host gate before each
start. It also checks the running writer on each cycle, with a two-second pause
between cycles. Observation errors, conflicts and retry exhaustion disable runtime
enablement and attempt bounded containment. Failed or unverifiable stopping remains
a failure requiring recovery; it is never reported as successful containment.
Startup also requires a bounded acknowledgement from a supervisor holding its
own lock; launching a background process alone is not a successful start receipt.

A Docker-daemon restart does not itself start the container. While runtime
enablement remains present, the supervisor or checked hook can resume it through
the full gate and within its limits. A failed observation during a daemon outage
can instead latch containment by removing `/etc/attraccess-wago/runtime-enabled`.
After that latch, neither hook startup nor controller reboot re-enables the runtime.
Hook `start` currently exits `0` without starting when enablement is absent; this
is a disabled no-op, not a successful runtime start.

Resolve the cause, then
[remove the controller and set it up again](plugins/wago/cc100-commissioning.md#recover-after-latched-containment).
Only an installation recreates enablement. There is no re-enable button or marker-edit step. The
[2026-09-06 security supersession](plugins/wago/fw31-support.md#security-follow-up-on-2026-09-06)
records the replaced intermediate restart policy.

Preflight verifies permissions as UID/GID 10001, without supplementary groups or
capabilities, using compatible privilege tooling and no-new-privileges. It tests
DIN read and DOUT read/write access without writing register test values.
Missing tooling, missing registers and unverifiable permissions fail closed.

Preparation explicitly stops both vendor runtime selections before forcing
selection `0`. It verifies absent PLC processes, a regular `rtsversion` containing
exactly `0`, absent `S98_runtime`, and no other enabled boot entry resolving to a
known PLC/runtime executable. The checks repeat after a persistence flush and
before runtime starts.

Output ownership inspection checks CODESYS processes/boot state and all containers,
including stopped containers. Exact output-file, ancestor-directory and canonical
symlink-alias mounts and other privileged containers conflict. Only the exact
`attraccess-wago` predecessor is excluded because the locked installer controls
its replacement. Before granting permissions, that predecessor must be verified
stopped with restart disabled.

The host guard rejects host account/group use of UID/GID 10001, unrelated processes
using that numeric identity, unverified user-namespace mappings and open writable
DOUT descriptors, including paths aliasing the same device/inode. An owned runtime
process is exempt only after full Docker ID, namespace mapping and cgroup checks.
Unknown or failed observations block startup. These are repeated observations,
not protection against every privileged host writer racing a check; exclusive
ownership remains an operating requirement.

Configuration directories and locks must have the expected root ownership,
restrictive permissions and file types. Boot publication uses a unique regular
staging file in the validated boot directory. Unsafe existing paths are rejected.

Docker commands select the controller's local Unix endpoint and discard inherited
remote-context settings. They never target the developer machine's daemon.

## RUN LED status

The runtime drives the CC100 RUN LED (green and red dies; both lit show yellow):

| Pattern                              | Meaning                                          |
| ------------------------------------ | ------------------------------------------------ |
| Steady yellow                        | Runtime process starting                         |
| Yellow blink                         | Connected, waiting to be claimed (pairing)       |
| Red blink                            | MQTT broker unreachable                          |
| Alternating green/yellow             | Claimed, no configuration accepted yet           |
| Mostly red, short gap                | Hardware or configuration fault; check readiness |
| Green heartbeat, periodic light show | Ready                                            |
| Off                                  | Runtime stopped (or LED access unavailable)      |

WAGO `ledserverd` leaves RUN at `STATIC_OFF` once CODESYS is disabled, so it does not
compete with the runtime. The LED is cosmetic: missing files or permissions only
disable it, and it is not a safety indicator.

## Cleanup and security

Removing a controller, **Stop setup** and the next setup attempt stop and remove the runtime and verify that the
container is gone. A missing or unreachable Docker daemon or a failed Docker query is not proof of a stopped writer;
the attempt then fails and can be repeated. None of these restores preexisting PLC programs, workloads, data or Docker
host settings, or re-enables CODESYS.

Pinned SSH, runtime checksum and manifest checks, TLS and enrollment revocation remain enforced. A container start
alone is not completion: the setup waits for a fresh permanent heartbeat and live values.

## Vendor references

WAGO's [direct I/O guide](https://github.com/WAGO/cc100-howtos/blob/main/HowTo_Access_Onboard_IO/README.md)
documents the exact registers, packed decimal access and least-significant bit
mapping. The official [CC100 firmware SDK](https://github.com/WAGO/cc100-firmware-sdk/tree/b2a09cc66ad07af54a34701d6cfc90f31aca5cd0)
provides the vendor Docker, runtime and boot scripts (that revision is FW30-V04.08.09).

Vendor activation can change boot links, routing, firewall and storage; the
vendor deactivate/remove actions are not general inverses. The destructive
product decision removes the obligation to restore old workloads/settings. It
does not remove component compatibility checks, durable operation ownership,
postcondition verification or minimum I/O privileges. The
[FW31 support record](plugins/wago/fw31-support.md) keeps the decision history.
