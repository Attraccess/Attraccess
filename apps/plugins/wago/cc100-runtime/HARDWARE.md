# CC100 Digital Hardware Contract

Status: implemented, **not production-ready and not qualified for physical use**.
Single hardware tests are listed in `docs/en/plugins/wago/production-support.md`;
they do not validate this whole contract. Software evidence applies only to its
recorded source snapshot, not later security revisions. Do not operate production
equipment with this artifact. No runtime behavior is safety-rated.

## Installer Contract

The commissioning service owns deployment; this runtime does not change host
permissions, stop PLC software, or mount hardware itself.

- Commissioning is destructive as of 2026-09-06: existing applications/workloads
  may stop working or be erased. Attraccess does not preserve, back up, or restore
  preexisting CODESYS programs or other workloads. The installer must always stop
  and permanently disable CODESYS, then verify its process and boot state before
  granting I/O access. Failure must block runtime launch.
- Verify a supported model (`751-9301`, `751-9401`, `751-9402` or `751-9403`, see [Variants](#variants))
  listed in `manifest.json` `hardware.models`, and firmware `04.09.01(31)` or `04.10.06(32)`, before selecting
  `WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-rtu-v1`, the profile named in `manifest.json`.
  The profile keeps its `751-9301` name but drives every supported variant.
- Mount only the two files listed in `manifest.json` at their exact container
  destinations. DIN is read-only; DOUT is read-write. Missing sources must fail
  installation, not become directories. No manual `WAGO_IO_PATHS` is supported.
  The 751-9402 has no DIN/DOUT: instead pass its I/O coprocessor block, WAGO's
  `/dev/ONBOARD_IO` link to the UIO device `UIO_SHM`, at `/run/attraccess-wago/io/onboard`
  (read-write, owned by UID 10001) and set `WAGO_ONBOARD_IO=shared-memory`
  (see [751-9402](#751-9402-io-coprocessor)).
- Run UID 10001, drop all capabilities, enable no-new-privileges. Provision only
  the necessary read access to DIN and read/write access to DOUT on the host.
  The installer persists this narrow grant through a supported boot hook. It must
  recheck CODESYS disablement and register access before starting Attraccess after
  reboot; failure blocks startup. Physical persistence/reboot validation remains
  required. Do not fall back to root or privileged mode.
- Ensure a single writer: no concurrent CODESYS program, second runtime
  container, or direct register writer. The runtime lock serializes its own
  writes, not independent host processes. The installer/host supervisor rejects
  UID/GID 10001 account or group collisions, unrelated processes using that
  identity, unverified user-namespace mappings, and unowned open writable DOUT
  descriptors, including aliases to the same inode. Owned-process exemptions
  require the full Docker ID, namespace mapping and cgroup. Unknown observations
  block startup. Repeated checks cannot prevent every privileged host race.
- Keep accepted runtime state in `/var/lib/attraccess-wago` across ordinary
  runtime restarts. A new enrollment uses fresh storage and credentials; cleanup
  is not a backup or restoration of preexisting workloads. Do not mount `/sys`,
  `/dev`, host root, or Docker socket.
- Optionally grant UID 10001 read/write on the RUN LED `brightness` files under
  `/sys/devices/platform/led/leds/run-{green,red}` and mount them at
  `/run/attraccess-wago/io/led-run-{green,red}`. They are status feedback only:
  absence or a failed grant never blocks I/O or startup.
- Guided deployment uses Docker restart policy `no`. The root-owned boot hook
  `/etc/rc.d/S99_zz_attraccess_wago start` starts host supervision, which repeats
  the complete gate before each of at most five crash restarts per supervisor
  run and periodically checks a running writer. Failed observation, conflict or
  retry exhaustion disables runtime enablement and attempts bounded containment.
  Unverified stopping remains a failure requiring recovery. After an ordinary
  daemon-only restart, the supervisor or checked hook can resume only while
  enablement remains present. Containment removes that enablement; hook `start`
  then exits `0` without starting anything, and reboot does not clear the latch.
  Resolve the cause and use the [wizard cleanup/recommissioning route](../../../../docs/en/plugins/wago/cc100-commissioning.md#recover-after-latched-containment).
  Only installation recreates enablement. Do not recreate its marker manually or
  start the container directly with Docker. This corrects the earlier hook-only
  recovery instruction and supersedes the intermediate restart policy
  recorded in the [2026-09-06 decision ledger](../../../../docs/en/plugins/wago/fw31-support.md#security-follow-up-on-2026-09-06).
- Require root-owned, restrictive configuration/lock paths and validated boot-hook
  publication. Before I/O, verify CODESYS processes are absent, runtime selection
  is `0`, standard and alternative enabled PLC boot entries are absent, and the
  executable Docker boot entry resolves to the expected vendor daemon script.
- Cleanup must verify the owned runtime is stopped or absent. An unavailable
  Docker daemon does not establish this; failed verification retains the error
  and recovery ownership. Cleanup never re-enables CODESYS or restores old workloads.
- Check retained `state.readiness` after deployment, not only
  `configuration/reported`. Readiness is a current software probe, not proof of
  correct wiring or relay operation. An actual command can still fail after a
  successful probe.

## Configuration Contract

Configuration-v1 keeps `{ id, hardwareProfile: '751-9301', channel }` physical
points. `hardwareProfile: '751-9301'` names the CC100 onboard DI/DO register set,
so the same points apply on the `751-9301`, `751-9401` and `751-9403`. Flat indices are deliberately unambiguous without an extra direction
field. `src/onboard-profile.ts` is the editor/installer reference:

| Channel | Name     | Direction | Packed Bit        |
| ------- | -------- | --------- | ----------------- |
| 0..3    | DO1..DO4 | output    | 0..3 in DOUT_DATA |
| 4..11   | DI1..DI8 | input     | 0..7 in din       |

Logical capabilities must agree with direction. Only digital I/O is implemented
by this profile. Analog, Pt1000 and other onboard firmware profiles are rejected.
The production router separately supports explicitly configured Modbus points;
those points are not mapped onto the onboard digital registers. The built-in
Modbus device profiles remain unqualified. The 879-3020 has been read on one test
set, which does not qualify the profile in general.
Output aliases and duplicate physical addresses are rejected to prevent
conflicting pulse/policy owners, including overlapping Modbus holding registers
across named actions and device aliases. Modbus register inputs require the
`measurement` capability and a matching named measurement transform; input-only
register channels are rejected at both backend and runtime boundaries. Unsupported snapshots never receive a success
configuration report. Old manually mapped installations must republish the
corrected channel mapping; the runtime does not guess legacy input addresses.

## Variants

Sources: WAGO/cc100-firmware-sdk FW30-V04.08.09, the FW28 and FW30 device trees, and
the product manuals m07519301, m07519401, m07519402 and m07519403. The shared variant
table lives in `../shared/cc100-variants.ts`.

| Order no.                  | DEVCONF  | Device-tree `model`         | First `compatible` entry              | Onboard I/O                                                                                                                    | Attraccess status                                                                    |
| -------------------------- | -------- | --------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 751-9301                   | `0x1011` | `CC100-751-9301`            | `wago,stm32mp151-cc100-751_9301-1011` | 8 DI (X12), 4 DO 0.5 A (X5), 2 AI 0-10 V (X14), 2 AO 0-10 V (X6), 2 RTD Pt1000/Ni1000 (X13), RS-485 (X11), 2 Ethernet, microSD | Supported; tested on hardware on FW31                                                |
| 751-9401                   | `0x1013` | `CC100-751-9401`            | `wago,stm32mp151-cc100-751_9301-1013` | As 751-9301, plus CAN/CANopen on X8                                                                                            | Supported from WAGO documentation (same DIN/DOUT registers); not tested on hardware  |
| 751-9402, 751-9402/000-001 | `0x1012` | `CC100-751-9401` (WAGO bug) | `wago,stm32mp151-cc100-751_9301-1012` | 8 DI, 8 configurable DIO (X5), 2 AI, 2 AIO, 2 RTD, 2 RS-485 (X8, X11), TPM, USB-C                                              | Supported through its I/O coprocessor; tested on hardware on FW31 and 32 (see below) |
| 751-9403                   | `0x1018` | `CC100-751-9403`            | `wago,stm32mp151-cc100-751_9301-1018` | 8 DI, 4 DO, no AI, 2 AO, 2 RTD, RS-485, DALI (X14)                                                                             | Supported from WAGO documentation; not tested on hardware                            |

The 751-9402 reports the 9401 model string on FW28 to FW32; commissioning tells them apart
by the `-1012` `compatible` entry. Model and first `compatible` entry must form one of these
pairs (the 751-9402 may also report `CC100-751-9402`), or commissioning refuses the
controller as an unrecognised model. Only the `wago,` vendor prefix, `cc100` and the
DEVCONF suffix of the `compatible` entry are checked
(`^wago,[a-z0-9_-]*cc100[a-z0-9_-]*-<DEVCONF>$`). The entries above come from the FW28/FW30
images; the FW31 and FW32 images carry the same ones, and a 751-9402 on FW28 and FW31 reported
exactly the table's strings. The 751-9412/000-001 "Secure CC100" (separate firmware line)
and every other model are not supported.

**Firmware.** Every supported variant must run `04.09.01(31)` or `04.10.06(32)`. Both
images ship the same `/etc/os-release` (PTXdist 2024.12.0, CTL); only `/etc/REVISIONS`
differs. `manifest.json` keeps `firmwareBaseline: "31"`, the oldest firmware the runtime
supports. Both images also ship WAGO's placeholder Dropbear host keys (ECDSA
`SHA256:JCfoAJTi…`, RSA 1039 `SHA256:Tq3usuUI…`, Ed25519 `SHA256:K1WQBPX6…`). FW32's
`/usr/sbin/setup_ssh_keys` replaces them on a regular boot, but not on the first one after a
firmware update. FW31 has no such script and never replaces them (a 751-9402 on FW31 kept all
three over several reboots). Commissioning replaces them itself with `dropbearkey` before it
changes anything else (`backend/commissioning/delivery/host-key-replacement.ts`).

The two images differ in parts commissioning checks. FW31 ships Dropbear 2025.88 and FW32
Dropbear 2025.89; managed access accepts both. WAGO's parameter provider `/usr/sbin/pp_codesys3`
has a different SHA-256 in each `root.ext4` (`f37752c0…` and `263e8b42…`); the CODESYS check
pins both. A firmware update keeps the old settings, including runtime selection `0` in
`/etc/specific/rtsversion`, but installs the image's default `/etc/rc.d/S98_runtime` link.
`config_runtime runtime-version=0` changes nothing when the selection is already `0`, so
preparation removes that link itself, as WAGO's `clear_runtime` does, and only when it points
to `/etc/init.d/runtime`.

**Shared register profile.** The 751-9401 and 751-9403 device trees enable the same
`din_spi` and `dout_drv` drivers as the 751-9301, so the same register profile applies:
DIN at `/sys/devices/platform/soc/44009000.spi/spi_master/spi0/spi0.0/din`, DOUT at
`/sys/kernel/dout_drv/DOUT_DATA`, RS-485 at `/dev/ttySTM1`. One runtime hardware profile
(`cc100-751-9301-fw31-digital-v1` / `-digital-rtu-v1`, names unchanged) drives all three.
DI1..DI8, DO1..DO4 and RS-485 Modbus are configurable; the other terminals (AI, AO,
RTD, CAN, DALI) are shown as not supported yet. `manifest.json` declares
`hardware.models: ["751-9301", "751-9401", "751-9402", "751-9403"]`; an older manifest with
`model: "751-9301"` is read as 751-9301 only, and delivery refuses a variant the bundled
runtime does not list.

### 751-9402 I/O coprocessor

`din_spi`, `dout_drv`, the ADC and the DAC are disabled in the 751-9402 device tree.
`/etc/init.d/load_m4_firmware` loads `/lib/firmware/0x1012_CM4.elf` onto the Cortex-M4
coprocessor through remoteproc (FW32 also links `0x101B_CM4.elf` to it). Linux exchanges
I/O data with it over shared memory, which FW31 and FW32 export as the UIO device `UIO_SHM`
(udev rule `50-wago-cc100-uio-shm.rules`, link `/dev/ONBOARD_IO`; FW28 used `/dev/mem`
at `0x10040000` instead). WAGO publishes no specification. Its own client is the
closed library `/usr/lib/libioaccess.so.0` (0.0.5 on FW31, 0.0.6 on FW32), used by
`pp_onboardio`, which serves the WBM I/O check. The layout below was read from that
library's exported functions and from dumps of the live block, and the runtime
re-implements only its digital part, in a Python helper inside the container
(`src/io/shared-memory.ts`), loading nothing from the host. Protocol version 3, the same
in FW31 and FW32:

| Offset          | Meaning                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `+0x00`         | magic `0x1012`                                                                                                               |
| `+0x10`         | protocol version (3)                                                                                                         |
| `+0x14`         | block size (`0x584`)                                                                                                         |
| `+0x18`         | write-permission owner; `0` is free                                                                                          |
| `+0x1c`         | descriptor count (22)                                                                                                        |
| `+0x20`/`+0x24` | coprocessor / host state; the host announces itself with `+0x24 = 2`, `+0x08 = +0x00`, waits while `+0x20 == 1`, then `4`    |
| `+0x28`/`+0x2c` | lock: the host writes `+0x2c = 2` and waits for `+0x28 == 4`, then releases with `+0x2c = 1`                                 |
| `+0xb4`         | descriptors, 56 bytes each: u16 kind A/B `+0`/`+4`, u16 channel A/B `+8`/`+10`, flags `+0x0c`, status `+0x14`, value `+0x18` |

Kinds: `0x64` digital input, `0x65` digital output, `0xa0` analog input, `0xb0` analog
output. X12 DI1..DI8 are inputs 21..28. Each X5 pin DIO1..DIO8 is one descriptor with input
1..8 and output 9..16; flags bit 7 selects output mode, bit 1 requests a configuration
change (acknowledged in status bit 1), bit 0 marks a new value. Status bit 2 is a channel
fault; status bit 0 of an X5 descriptor is clear while X5 has no field supply. Runtime
mapping: configuration-v1 DO1..DO4 drive X5 DIO1..DIO4 (outputs 9..12, switched to output
mode before the first write), DI1..DI8 read X12 DI1..DI8. DIO5..DIO8, the analog, RTD and
second RS-485 (X8) terminals are shown as not supported yet. RS-485 Modbus uses the X11 port
(`/dev/ttySTM1`, which WAGO names `/dev/ttyRUNTIME0`; `/dev/serial` points to the X8 port
`/dev/ttySTM2` on this model).

The X5 outputs are high-side switches of the field supply on X5 Uin+ (pin 1) and 0V
(pin 2), unlike the 751-9301, whose outputs are fed from the system supply. Without it the
outputs stay off; the controller and its inputs still work.

**Exclusivity.** `pp_onboardio` keeps the block open permanently, so open file descriptors
cannot tell writers apart. The block's write-permission owner word is WAGO's own contract:
the runtime claims it (`0x41ac0001`) before its first request and refuses to start while
another owner holds it. While the runtime holds it, the WBM I/O check cannot enter control
mode (WDA answers `Could Not Set Parameter`). CODESYS is disabled as on every variant. A
removal (`decommission`) switches the outputs off, returns every terminal in output mode to
input (also those an earlier runtime left switched) and releases the owner word. The installer grants UID 10001 the UIO device itself (mode 0600,
reapplied at every boot) and passes it as a Docker device; the guard that rejects other
containers also rejects one that has it passed through.

**Hardware evidence (2026-12-18, 751-9402 on FW28 and FW31, nothing wired to the outputs).**
On FW28, WAGO's library through a test program and the WDA I/O check both switched X5
DIO1. On FW31 (`04.09.01(31)`, updated from FW28 with WAGO's `fwupdate` and the `.raucb`
from the release `.wup`), a standalone native client of the protocol above:

- read X12 DI1 as `1` while X12 Uout+ (pin 1) was bridged to DI1 (pin 3), and `0` otherwise,
  in step with each bridge over 90 seconds;
- switched X5 DIO1 to output and toggled it 30 times, once a second; with 24 V on X5 Uin+ the
  DIO1 LED followed (without the field supply neither this client nor WAGO's I/O check lit it);
- blocked the WBM I/O check while it held the owner word, and released it afterwards.

FW32's library uses the same offsets and protocol version (compared instruction by
instruction).

**Commissioning evidence (2026-12-18, same 751-9402, nothing wired to the outputs).** Attraccess
commissioned it end to end on FW31 and, after WAGO's update to `04.10.06(32)`, again on FW32:
identity `751-9402`, CODESYS disabled, vendor Docker, runtime 0.4.0 with `/dev/ONBOARD_IO`
(`/dev/uio0`, owned by 10001, mode 0600), claim, and managed SSH (Dropbear 2025.88 on FW31,
2025.89 on FW32). On both, DIO1 switched from the Attraccess UI lit its LED with 24 V on X5 Uin+,
DI1 read `On` while bridged to X12 Uout+, and the runtime reconnected by itself after a restart
(FW31). Removing the controller on FW31 released the owner word and restored factory root access.
The FW32 run first stopped at the two update effects described under **Firmware** (stale
`S98_runtime`, new `pp_codesys3` digest).

## State Contract

Retained `<prefix>/v1/controllers/<hardwareId>/state` contains:

- `timestamp` (ISO 8601), per-boot `streamId`, and per-category `sequence`
  (contiguous within a running stream, durably reserved across restarts).
- `connected`, accepted `revision` and `contentHash`.
- `inputs`: logical input ID to boolean, independently extracted from each bit.
- `outputs`: logical output ID to boolean read from the output register.
- `commandedOutputs`: last successfully commanded values, not measured values.
- `readiness`: `configurationAccepted`, `hardwareAvailable`, `ready`, `errors`.

Read failures omit the corresponding value rather than publishing false or a
stale cached value. Errors include actionable mount/permission guidance and
per-channel `digital_read_failed` faults. Successful configuration acceptance
does not imply hardware availability. Input/output polling runs every 250 ms,
publishes changed state only, and does not overlap. Heartbeats refresh state
every 30 seconds. This is sampled state, not an edge-capture guarantee; pulses
shorter than the sampling interval may be missed.

The composed flow consumer parses boolean `inputs` and `outputs`, invalidates
missing/unavailable channels, and exposes their changes to flows. The canonical
envelope also applies to heartbeats, measurements, faults and acknowledgements.
The production runtime and simulator share this publication contract, command
expiry, revision guards, configuration barriers and pulse-shutdown retries.
Command expiry is rechecked at write admission after storage, guard reads and
I/O queues. Pulse shutdown obligations are saved before ON is attempted. Restart
schedules immediate OFF recovery using the locked accepted configuration, with
retries until shutdown and its durable state update succeed.

## Evidence And Limitations

WAGO's [direct I/O guide](https://github.com/WAGO/cc100-howtos/blob/main/HowTo_Access_Onboard_IO/README.md)
documents both sysfs paths, packed access, decimal values and LSB = DI1/DO1.
The [751-9301 product page](https://www.wago.com/global/controllers/compact-controller-100/p/751-9301)
specifies 8DI/4DO. This establishes the documented layout, not physical FW31
evidence. The 751-9401 and 751-9403 rely on the same documentation and their
device trees (see [Variants](#variants)); neither has been tested on hardware. The
751-9402 evidence is listed in [its section](#751-9402-io-coprocessor). Tests use temporary files and synthetic register bytes only.

On a `751-9301` (FW31, runtime 0.3.x, November 2026), reboot, duplicate commands and the
disconnect policies during a network cut and a broker block were exercised once. When the
runtime itself stopped for about 165 s, an output with a 120 s watchdog was still on after
the restart; the later fix covers an orderly stop, not a crash, and has automated tests only. The watchdog deadline across a
runtime stop, pulse completion/retry and guards/feedback remain to be exercised on isolated
test loads. Confirm minimum persistent permissions and exclusive ownership, and record image
digest and hardware evidence before a supported release.
