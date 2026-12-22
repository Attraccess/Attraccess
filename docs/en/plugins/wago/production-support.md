# WAGO production support and compatibility

<!-- llms-description: States tested WAGO CC100 compatibility, broker settings, enforced and measured limits, runbooks and what is not promised. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

> **This integration is not production-ready and not qualified for physical use.** Only what this page lists as
> tested on hardware has been observed on a real controller. Nothing on it is a safety claim or a general hardware
> qualification. Read the [safety boundary](plugins/wago/safety-boundary.md) first. A penetration test and an
> external safety review have **not** been performed ([threat model](plugins/wago/threat-model.md)).

This page states what has been tested, what to configure, what was measured, and what is not promised.

## Tested compatibility

| Item                 | Value                                                                                                                                                                                                                                                                                                                                                                                                 | Status                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Controller           | WAGO CC100 `751-9301` (tested on hardware with firmware 31, see [hardware tests](#hardware-tests); firmware 32 not tested on hardware) and `751-9402` (hardware-tested on firmware 31 and 32; RS-485/Modbus on X11 not tested on hardware); `751-9401` and `751-9403` from WAGO documentation, not tested on hardware ([variants](plugins/wago/cc100-commissioning.md#supported-controller-variants)) | Single [hardware tests](#hardware-tests); the [lab exercises](#lab-exercises) have not been run |
| Firmware             | `04.09.01(31)` or `04.10.06(32)` on every variant (BSP `2024.12.0` alone does not identify it, see [FW31 support](plugins/wago/fw31-support.md))                                                                                                                                                                                                                                                      | Baseline                                                                                        |
| Runtime version      | `0.4.2` (`runtimeVersion` in `cc100-runtime/manifest.json`); the `751-9402` needs runtime `0.4.0` or later                                                                                                                                                                                                                                                                                            | Current                                                                                         |
| Protocol             | `1.0.0`, major version 1                                                                                                                                                                                                                                                                                                                                                                              | Current                                                                                         |
| Hardware profile     | `cc100-751-9301-fw31-digital-rtu-v1`, used for all four supported variants (legacy `digital-v1` releases are digital-only)                                                                                                                                                                                                                                                                            | Current                                                                                         |
| Runtime capabilities | `claim`, `claim-expiry-v1`, `heartbeat`, `configuration-v1`, `commands`, `state`, `measurement`, `fault`, `acknowledgement`, `credential-rotation-v1`, `front-panel-v1`, `runtime-update-gate-v1`, `bounded-messages-v1`, `channel-enabled-v1`, `measurement-on-change-v1`, `heartbeat-10s-v1`, `last-will-v1`                                                                                        | Current; a test keeps this list equal to the runtime's                                          |
| Attraccess host      | plugin SDK `attraccessVersion.min` `2.0.0-0` (`plugin.json`); no upper bound declared                                                                                                                                                                                                                                                                                                                 | Current                                                                                         |
| Broker               | RabbitMQ 4 with the MQTT plugin                                                                                                                                                                                                                                                                                                                                                                       | Reliability harness and fleet fixture                                                           |

### Modbus profiles

| Profile                                                                                                                                                         | Status                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WAGO 879-3020 (4PS) — Modbus RTU** (`wago-879-3020`)                                                                                                          | Read-only measurements; complete readable register map; connection settings in [879-3020 over RS-485](plugins/wago/879-3020-modbus-rtu.md). Read on one test set ([record](plugins/wago/879-3020-modbus-rtu.md#test-with-a-load-november-2026)); accuracy not verified; not qualified |
| **WAGO 879-3000 — Modbus RTU** (`wago-879-3000`)                                                                                                                | Built-in legacy profile; read-only measurements; kept loadable. Not hardware-qualified                                                                                                                                                                                                |
| **WAGO 879-3000 — UNQUALIFIED / map unverified** (`wago-879-3000-unverified`) and **WAGO 879-1300 — UNQUALIFIED / map unverified** (`wago-879-1300-unverified`) | Legacy references with an unverified register map, named so in the editor; kept loadable                                                                                                                                                                                              |

### Mixed versions

An older runtime keeps working with a newer server, and the other way round. A runtime without
`bounded-messages-v1` shows no drop counters (the diagnostics say so), sends no `omittedErrors`, and is not subject
to the new message caps. Configuration limits apply when a new revision or rollback is published and when a runtime
that has them receives one; a configuration that is already running is never refused for them.

A managed runtime updates automatically after the server is updated. The installed runtime keeps working until switch-over; outputs then follow their disconnect policies until the new runtime is confirmed. An unmanaged runtime (installed by hand, or enrolled before managed updates) is not updated until someone updates it by hand
([runbook 5](plugins/wago/recovery-runbooks.md#_5-runtime-upgrade-and-rollback)).

## Hardware tests

What has been observed on a real controller. A row covers only the combination it names.

| Date                       | Combination                                                                                                 | Result                                                                                                                                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| September and October 2026 | 879-3020 on a development CC100, no load                                                                    | Communication and decoding only ([record](plugins/wago/879-3020-modbus-rtu.md#development-device-evidence))                                                                                                          |
| 27 to 29 November 2026     | CC100 `751-9301`, firmware `04.09.01(31)`, runtime `0.3.12`–`0.3.15`, 879-3020 at 8N1                       | Outputs, meter readings with a load of unknown power, controller restart, unplugged RS-485, network cut and blocked broker ([record](plugins/wago/879-3020-modbus-rtu.md#test-with-a-load-november-2026))            |
| 18 December 2026           | CC100 `751-9402`, firmware `04.09.01(31)` and `04.10.06(32)`, runtime `0.4.0`, nothing wired to the outputs | Commissioning, one input read and one output switched from Attraccess ([variants](plugins/wago/cc100-commissioning.md#supported-controller-variants))                                                                |
| 22 December 2026           | CC100 `751-9301`, firmware `04.09.01(31)`, runtime `0.4.1`, 879-3020 at 8N1                                 | Three-phase kettle drawing about 5.9 kW, switched on DO1; imported energy agreed with the meter's display; total current read 0 A ([record](plugins/wago/879-3020-modbus-rtu.md#test-on-the-demo-set-december-2026)) |

Not run: a comparison with a known load or reference meter, a load run of 30 minutes or more, and restart or
connection loss with runtime `0.4.1`.

## Broker settings

- **One account per controller**, with the topic policy the enrollment flow requests (publish under its own
  `controllers/<hardwareId>/#`; subscribe only to its desired configuration, commands and credential rotation).
- **QoS 1** for controller publish and subscribe; the defaults of the MQTT server entry configured in Attraccess may
  stay at QoS 0.
- **Maximum message size: 2 MiB** (recommended). The largest legitimate message is a 1 MiB desired
  configuration. For RabbitMQ 4 set the MQTT packet-size limit for authenticated clients (for example
  `mqtt.max_packet_size_authenticated = 2097152`; check the key name against your RabbitMQ version's documentation).
  The Attraccess host does not cap MQTT message size itself, so this limit is the only host-side protection against a
  single oversized publish.
- Keep retained messages enabled: controllers publish retained state and reports, and the server publishes retained
  desired configurations.

## Limits the integration enforces

| Limit                                               | Value                                 | What happens beyond it                             |
| --------------------------------------------------- | ------------------------------------- | -------------------------------------------------- |
| Controller to server messages                       | 64 KiB, 8 nesting levels              | Ignored before parsing                             |
| Commands, claims, rotation messages to a controller | 64 KiB                                | Dropped, counted, no reply; the sender times out   |
| Desired configuration to a controller               | 1 MiB                                 | Dropped, counted, no reply                         |
| Messages handled at once per subscription           | 100, plus 100 waiting                 | Further messages dropped, counted, no reply        |
| Rejection report                                    | 50 errors, 64 KiB                     | Truncated, with a count of omitted errors          |
| Readiness errors in the status message              | 8 KiB                                 | Truncated, with a count of omitted errors          |
| Fault text                                          | 1 KiB                                 | Truncated                                          |
| Configuration size                                  | 1 MiB (whole desired message)         | Refused at publish, rollback and on the controller |
| Configuration nesting                               | 16 levels                             | Refused                                            |
| ID length                                           | 256 characters, no control characters | Refused                                            |
| Channels or physical points                         | 2048 each, enabled or not             | Refused                                            |
| Enabled channels                                    | 256                                   | Refused                                            |
| Worst-case status report                            | 64 KiB                                | Refused                                            |

A dropped command gets no reply, so it times out like a command to an offline controller. The drop counts by reason
(`oversized`, `overload`) are shown in the controller details and in [diagnostics](plugins/wago/diagnostics.md).

The runtime skips the configuration limits only when an incoming revision and hash equal its saved accepted
configuration. A replacement or reset controller has none, so a retained revision that was published before these
limits and exceeds them is rejected with `configuration_limit_exceeded`. Reduce the configuration and publish a new
revision ([runbook 4](plugins/wago/recovery-runbooks.md#_4-replace-a-controller)).

Runtimes older than `0.3.0` publish rejection reports of any size. The server ignores any controller message over
64 KiB or nested deeper than 8 levels, so a very large rejection from such a runtime leaves the revision shown as
published with no rejection. Update the runtime first
([runbook 5](plugins/wago/recovery-runbooks.md#_5-runtime-upgrade-and-rollback)).

Each built-in 879-3020 meter added on the **Inputs & outputs** page creates 131 physical points and 131 channels, of
which 10 recommended readings are enabled ([default readings](plugins/wago/879-3020-modbus-rtu.md#default-readings-and-enabling-more)).
Ten such meters on one CC100 make 1,310 points and channels with 100 enabled, within both limits; a configuration
with all 131 readings enabled on two meters is refused. Disabled channels need a runtime that advertises
`channel-enabled-v1`; the server does not publish a configuration with disabled channels to an older runtime.

The 10-meter statement is **calculated and checked in automated tests only, not on hardware**: tests show that the
editor, the server and the runtime accept that configuration and that the runtime reads only enabled channels, and the
[calculated bus time](plugins/wago/879-3020-modbus-rtu.md#bus-time-for-ten-meters) at 9600 baud is about 2.4 s per poll round
with the recommended readings. That figure covers only wire time plus an assumed 25 ms meter turnaround per request.
The largest cost is unmeasured: the runtime starts a Python process and opens the serial port for every RTU request,
which is 40 process starts per poll round for ten meters with the recommended readings. On the CC100 this may make a
round longer than the default 5 s poll interval, so the poll interval may need raising. Not verified: the process
start time on the CC100, the RS-485 unit load of ten meters on one CC100 segment, the meter's response turnaround, and
which baud rates the CC100 RS-485 port supports beyond the 9600 baud used on the development device.

## Measured limits

Every figure below is a **simulator measurement**: the real server plugin on the host's real MQTT services against a
RabbitMQ 4 container, with simulated controllers in another process. It says nothing about a physical CC100, and each
figure is only valid for the commit, machine, broker and duration recorded with it.

The harness runs the real `WagoService` and `WagoLiveState` on the host's real `MqttClientService` and
`PluginMqttService`. Commands enter where a flow's device action ends. Stubbed: the MQTT server entry
configured in Attraccess (QoS 0 defaults), encryption, metrics, the timer, and the plugin-context parts that need the
rest of the host: audit records, secret encryption, MQTT credential provisioning (the broker account is unchanged),
and the saved-flow query (no flows). The flow engine itself is not exercised.

Published limits are **half the highest passing step** of the sweep (1 to 128 controllers at 1 command/s per
controller, then a rising rate, five minutes per step). Recovery targets are **twice the slowest measured recovery**.
Recovery is measured from the moment an injected failure is lifted (for example when the 30 s broker outage ends), so
recovery figures and targets do not include the outage itself.
Run it with `pnpm nx run plugin-wago:reliability:sweep`; a quick check with `reliability:short`.

> **No sweep results are published yet.** The sweep takes about an hour on a quiet machine and has not been run on
> one. No limit or recovery target is stated here until it has. The 8-hour soak run is documented but not performed.

### Pass criteria

| Mode                                                    | Fails on                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Short (a few minutes, 4 controllers, each failure once) | a lost command (a command sent during a healthy period that is never answered), lost state, a host queue overflow, or a recovery over 180 s after the failure is lifted. A failure the harness could not inject at all fails the run as a harness error. Commands applied twice and the per-failure injection checks are reported in the summary but do not fail the run |
| Sweep step                                              | a lost command, lost state, a host queue overflow, a command applied twice, a controller drop, or a 95th-percentile acknowledgement over 2 s                                                                                                                                                                                                                             |

### Failures injected

Broker outage (30 s), connection loss, runtime restart, server restart with saved state, duplicate commands,
out-of-order state, oversized messages, rejected configurations, and credential rotation under load. The credential
rotation keeps the broker account unchanged, so it exercises the handoff, persistence and reconnect, not a broker
password change.

## Runbooks

[Recovery runbooks](plugins/wago/recovery-runbooks.md): configuration and runtime recovery, credential compromise, broker
outage, controller replacement, runtime upgrade and rollback, disaster recovery. Commissioning is destructive and
there is no workload backup or restore.

## Lab exercises

The recovery runbooks and the upgrade and rollback, broker-outage, credential-rotation and controller-replacement
exercises (including a destructive commissioning) are run on a real CC100 `751-9301` with FW31 and a person present.

> **Not yet performed.** They need a prepared CC100 and a person to run them. Results are added to this table, and
> the evidence recorded against the [evidence guide](plugins/wago/acceptance-evidence.md), before the integration is described as production-ready.

**Preconditions.** A CC100 that may be wiped, with no connected equipment (or only safety extra-low voltage (SELV/PELV) fixtures), a
reachable private IPv4 address, the factory or known SSH login, and a RabbitMQ 4 broker with an administrator
account. Record the commit, runtime version, firmware, broker version and operator.

| #   | Exercise                              | Steps                                                                             | Pass when                                                                                 | Result  | Evidence |
| --- | ------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------- | -------- |
| L1  | Destructive commissioning             | Run the [guided workflow](plugins/wago/cc100-commissioning.md) on the unit        | Fresh heartbeat, configuration applied, enrollment revoked; CODESYS stopped and disabled  | not run |          |
| L2  | Runtime upgrade                       | Install the previous runtime, then let the managed update install the current one | Disconnect policies from switch-over until confirmed; ready afterwards from the same boot | not run |          |
| L3  | Runtime rollback                      | Force a failing candidate image                                                   | Previous image restored; status shows the classified reason                               | not run |          |
| L4  | Unmanaged runtime after server update | Leave an unmanaged unit on the old runtime                                        | Keeps running; it is not updated until someone updates it by hand                         | not run |          |
| L5  | Broker outage                         | Stop the broker for 30 s, then 5 min                                              | Disconnect policy applied; recovery within 180 s after the broker is back; state matches  | not run |          |
| L6  | Credential rotation                   | Rotate under command load                                                         | Completed; commands still acknowledged                                                    | not run |          |
| L7  | Controller replacement                | Replace the unit, copy the configuration, republish                               | New unit ready; old registration removed                                                  | not run |          |
| L8  | Oversized and excess messages         | Publish a 70 KiB command and 150 commands at once                                 | Counters rise in diagnostics; the unit stays ready                                        | not run |          |

Evidence template for each row: date, operator, commit, runtime version, firmware, broker version, steps taken,
observed result, screenshots or log excerpts (without secrets), and anything that differed from the runbook.

## Support boundaries

- This is a beta integration. There are **no fixed response times, availability targets or maintenance periods**.
- Supported means: the combination listed under tested compatibility, installed through the guided commissioning
  workflow, with the safety circuits independent of Attraccess.
- Not supported: other CC100 models or firmware, the manual Docker installation as a production path, deploying
  without the guided workflow, using the integration as a safety function, and restoring a controller's previous
  workload.
- Deferred and not advertised: qualification of all four package assemblies, billing, telemetry history and
  arbitration.
- Open: the penetration test, the external safety review, the 8-hour run, the [lab exercises](#lab-exercises), accuracy
  against a known load, and acceptance of the complete journey by a nontechnical user.
