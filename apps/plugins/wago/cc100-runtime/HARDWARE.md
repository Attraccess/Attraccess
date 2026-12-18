# CC100 Digital Hardware Contract

Status: implemented, **not physically validated**. Software evidence applies only
to its recorded source snapshot, not later security revisions. ATT-1056
and ATT-984 remain open. Do not operate production equipment with this artifact.
No runtime behavior is safety-rated.

## Installer Contract

The commissioning service owns deployment; this runtime does not change host
permissions, stop PLC software, or mount hardware itself.

- Commissioning is destructive as of 2026-09-06: existing applications/workloads
  may stop working or be erased. Attraccess does not preserve, back up, or restore
  preexisting CODESYS programs or other workloads. The installer must always stop
  and permanently disable CODESYS, then verify its process and boot state before
  granting I/O access. Failure must block runtime launch.
- Verify a supported model (`751-9301`, `751-9401` or `751-9403`, see [Variants](#variants))
  listed in `manifest.json` `hardware.models`, and firmware `04.09.01(31)`, before selecting
  `WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-rtu-v1`, the profile named in `manifest.json`.
  The profile keeps its `751-9301` name but drives all three supported variants.
- Mount only the two files listed in `manifest.json` at their exact container
  destinations. DIN is read-only; DOUT is read-write. Missing sources must fail
  installation, not become directories. No manual `WAGO_IO_PATHS` is supported.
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
Modbus device profiles remain unqualified pending isolated hardware evidence.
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

| Order no.                  | DEVCONF  | Device-tree `model`         | First `compatible` entry              | Onboard I/O                                                                                                                    | Attraccess status                                                                   |
| -------------------------- | -------- | --------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 751-9301                   | `0x1011` | `CC100-751-9301`            | `wago,stm32mp151-cc100-751_9301-1011` | 8 DI (X12), 4 DO 0.5 A (X5), 2 AI 0-10 V (X14), 2 AO 0-10 V (X6), 2 RTD Pt1000/Ni1000 (X13), RS-485 (X11), 2 Ethernet, microSD | Supported; hardware-qualified on FW31                                               |
| 751-9401                   | `0x1013` | `CC100-751-9401`            | `wago,stm32mp151-cc100-751_9301-1013` | As 751-9301, plus CAN/CANopen on X8                                                                                            | Supported from WAGO documentation (same DIN/DOUT registers); not tested on hardware |
| 751-9402, 751-9402/000-001 | `0x1012` | `CC100-751-9401` (WAGO bug) | `wago,stm32mp151-cc100-751_9301-1012` | 8 DI, 8 configurable DIO (X5), 2 AI, 2 AIO, 2 RTD, 2 RS-485 (X8, X11), TPM, USB-C                                              | Detected and refused (see below)                                                    |
| 751-9403                   | `0x1018` | `CC100-751-9403`            | `wago,stm32mp151-cc100-751_9301-1018` | 8 DI, 4 DO, no AI, 2 AO, 2 RTD, RS-485, DALI (X14)                                                                             | Supported from WAGO documentation; not tested on hardware                           |

The 751-9402 reports the 9401 model string; commissioning tells them apart by the
`-1012` `compatible` entry. Model and first `compatible` entry must form one of these
pairs, or commissioning refuses the controller as an unrecognised model. Only the
`wago,` vendor prefix, `cc100` and the DEVCONF suffix of the `compatible` entry are
checked (`^wago,[a-z0-9_-]*cc100[a-z0-9_-]*-<DEVCONF>$`): the entries above come from
the FW28/FW30 images, and FW31's device tree is not public. A 751-9402 whose firmware
reports `CC100-751-9402` is also detected, and refused. The
751-9412/000-001 "Secure CC100" (separate firmware line) and every other model are
not supported.

**Shared register profile.** The 751-9401 and 751-9403 device trees enable the same
`din_spi` and `dout_drv` drivers as the 751-9301, so the same register profile applies:
DIN at `/sys/devices/platform/soc/44009000.spi/spi_master/spi0/spi0.0/din`, DOUT at
`/sys/kernel/dout_drv/DOUT_DATA`, RS-485 at `/dev/ttySTM1`. One runtime hardware profile
(`cc100-751-9301-fw31-digital-v1` / `-digital-rtu-v1`, names unchanged) drives all three.
DI1..DI8, DO1..DO4 and RS-485 Modbus are configurable; the other terminals (AI, AO,
RTD, CAN, DALI) are shown as not supported yet. `manifest.json` declares
`hardware.models: ["751-9301", "751-9401", "751-9403"]`; an older manifest with
`model: "751-9301"` is read as 751-9301 only, and delivery refuses a variant the bundled
runtime does not list. Every supported variant must run firmware `04.09.01(31)`.

**751-9402.** `din_spi`, `dout_drv`, the ADC and the DAC are disabled in its device tree.
`/etc/init.d/load_m4_firmware` loads `/lib/firmware/0x1012_CM4.elf` onto the Cortex-M4
coprocessor through remoteproc, and Linux exchanges I/O data with it over a UIO
shared-memory device (udev rule `50-wago-cc100-uio-shm.rules`, name `UIO_SHM`, symlink
`/dev/ONBOARD_IO`). No public documentation of the shared-memory layout exists: WAGO/cc100-howtos,
all WAGO GitHub repositories and a GitHub code search turned up nothing. Its consumers
are closed `wago_intern` CODESYS components; only ELF symbol names such as
`DIO_viaSPI`, `Access_openShm`, `aout.c` and `iadc.c` hint at it. Attraccess therefore
detects the 751-9402 and refuses it before changing anything on the controller.
Supporting it needs WAGO's interface specification.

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
device trees (see [Variants](#variants)); neither has been tested on hardware. Tests use temporary files and synthetic register bytes only.

Physical startup/reboot, disconnect, pulse completion/retry, duplicate commands,
guards/feedback and all configured policies remain to be exercised on isolated
test loads. Confirm minimum persistent permissions and exclusive ownership,
capture image digest and hardware evidence in ATT-984, and only then release.
