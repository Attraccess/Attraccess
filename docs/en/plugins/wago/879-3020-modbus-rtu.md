# WAGO 879-3020 (4PS) over CC100 RS-485

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The CC100 runtime supports read-only measurements from the WAGO 879-3020 (4PS) over its
two-wire RS-485 interface. Select the **WAGO 879-3020 (4PS) — Modbus RTU** device profile.

## Connection

The [WAGO 4PU/4PS/2PU CT manual, V1.6](https://www.tme.eu/Document/cb78e7d2f399e5b3e36d23003a167a48/879-3020-en.pdf), appendix 3,
documents these factory settings:

| Setting            | Value         |
| ------------------ | ------------- |
| Transport          | Modbus RTU    |
| CC100 serial path  | `/dev/serial` |
| Slave/unit address | `1`           |
| Baud rate          | `9600`        |
| Data bits          | `8`           |
| Parity             | Even          |
| Stop bits          | `1`           |

Meter terminals 7 and 8 are the RS-485 connection. Follow the meter and CC100
terminal markings for polarity and the manual's bus termination requirements.
Use the meter's actual settings if they have been changed.

## Runtime release

Install a release declaring hardware profile
`cc100-751-9301-fw31-digital-rtu-v1`. Despite its name, this profile drives the
`751-9301`, `751-9401` and `751-9403`, which share the RS-485 port on X11
(`/dev/ttySTM1`). Legacy `digital-v1` releases retain their
digital-only deployment and do not provide serial access.

The installer checks the root-owned `/dev/serial` alias to `/dev/ttySTM1`, the
character device's root/dialout ownership and `0660` permissions, and the firmware's
RS-485 boot configuration. It maps only that device, read/write, into the container
as `/dev/serial`, and adds its existing host dialout GID to UID 10001. The runtime
remains unprivileged, drops all capabilities, and uses the existing supervised
startup checks. Serial checks run again before supervised starts.

On the development FW31 device, the STM32 UART reports RS-485 enabled with kernel
direction control and 1 ms delays before and after sending. The transport uses the
firmware's direction control; it does not toggle GPIOs or require privileged mode.

## Configure measurements

1. Open the controller's device page (**Devices → All devices**, filter **Comes from** = **WAGO**) and select the **Configuration · WAGO** tab. The **Inputs & outputs**
   front panel opens.
2. On the **CC100 onboard I/O** card, select the RS-485 port summary (for example
   `RS-485 port · 9600 E1`) to open **RS-485 port settings**. Set baud rate, parity and stop bits
   to the meter's settings; the defaults (9600, even, 1) match its factory settings. These settings
   apply to every device on the CC100 RS-485 port, which uses a 1000 ms response timeout.
3. Select **Add Modbus device**. The new device uses the **WAGO 879-3020 (4PS) — Modbus RTU**
   profile on the CC100 RS-485 port, the next free Modbus address and a 5-second read interval.
   It gets every channel at once, with the recommended readings enabled (see
   [Default readings](#default-readings-and-enabling-more)).
4. In the device settings, enter a **Name**, set **Modbus address** to the meter's address
   (factory default 1), adjust the readings if needed, and select **Done**.
5. Select **Apply to controller**, check the current output levels and any affected flows, and
   confirm. When the controller has applied the configuration, the device card shows live
   readings.

The profile exposes all 131 documented, non-reserved FC03 values from appendix
A3.2, pages 34–38. The controller front panel groups them into expandable sections:

- Electrical measurements: voltage, current, active/reactive/apparent power and
  power factor for L1, L2 and L3, totals, frequency and phase-to-phase voltages.
- Active and reactive energy: total, imported and exported counters, all four
  tariffs, phase counters and resettable day counters.
- Quadrant energy: Q1–Q4 totals and their tariff counters.
- Meter information: serial/type codes, firmware/hardware/protocol versions,
  communication settings, phase directions/quadrants, checksums, status words,
  tariff, S0 settings and display settings.

Each value is a named measurement channel, available to diagnostics and flows.
Existing five-channel configurations retain their identities and transforms;
resaving the device adds the missing channels; which ones and whether they are enabled depends on
the CC100 runtime (see the rules below). The profile has no write actions.
Reserved addresses are never requested. Model-specific registers that return a
valid Modbus exception are isolated so available measurements still publish.

## Default readings and enabling more

A meter added on the **Inputs & outputs** front panel gets a point and a channel for all 131 values, but
only these 10 readings are enabled:

| Reading                      | Measurement ID                           | Address            |
| ---------------------------- | ---------------------------------------- | ------------------ |
| Voltage L1, L2, L3           | `voltage-l1`, `voltage-l2`, `voltage-l3` | `0x5002`–`0x5007`  |
| Frequency                    | `frequency`                              | `0x5008`           |
| Current L1, L2, L3           | `current-l1`–`current-l3`                | `0x500c`–`0x5011`  |
| Active power (total)         | `active-power`                           | `0x5012`           |
| Imported and exported energy | `import-energy`, `export-energy`         | `0x600c`, `0x6018` |

The total current (shown as **Current**, `0x500a`) is not in this set: it stayed at 0 A with a load connected on
the one tested set ([test record](#test-on-the-demo-set-december-2026)). Use **L1 current**, **L2 current** and
**L3 current** instead.

A meter added with an earlier version of the WAGO plugin keeps the total current enabled. To switch it off:

1. Change flows, guards and feedback that use it to the phase currents.
2. Open the meter's settings and turn off **Current**.
3. Select **Done**, then **Apply to controller**.

**Recommended readings only** also switches it off, but it resets the whole meter to the 10 readings above. Other
readings you enabled are then switched off too.

The other 121 channels are stored with `enabled: false`. The controller does not poll, publish or
command a disabled channel, and it does not count it against the limit of 256 enabled channels. A
disabled channel keeps its ID, name and calibration, so enabling it later does not change flows that
reference other channels. The recommended set lives in the plugin
(`WAGO_879_3020_DEFAULT_ENABLED` in `modbus/wago-879-3020.ts`), not in the profile, so the built-in
profile version and custom copies of it are unchanged.

To choose readings, open the meter's settings (gear icon on its card). Each register has a switch,
grouped by section. **Enable section** and **Disable section** switch a whole section;
**Recommended readings only** restores the 10 readings above. A meter on a custom copy of the map has
**Disable all unused readings** instead: it disables every reading that no guard, feedback or flow
uses. A reading that a guard or feedback uses cannot be switched off; the drawer names the output that
uses it, and the section and bulk actions skip it. The drawer shows how many channels the whole
controller would have enabled, for example "20 of 256 channels enabled on this controller". Select **Done**,
then **Apply to controller**. A card shows **Disabled** for a reading whose channel is disabled and **Not configured** for a
register that has no channel.

Rules:

- Existing configurations are not changed automatically. A meter that was published with all 131
  readings enabled stays that way until you press **Recommended readings only** (or switch
  readings) and apply.
- Saving an existing meter again adds its missing registers. With a runtime that advertises
  `channel-enabled-v1` they are added as disabled channels. With an older runtime only the missing
  recommended readings are added, and they are enabled; for a meter that has only the original five
  channels that is the five other recommended readings, and the other 121 registers get no channel at
  all.
- Only Modbus measurement channels without an action can be disabled. A guard or feedback cannot use
  a disabled channel.
- Disabling a channel that flows read is listed as a flow impact before you apply: those flows see the
  reading as unavailable.
- Disabled channels need a CC100 runtime that advertises `channel-enabled-v1`. With an older runtime
  the server refuses to publish a configuration that disables channels, a new meter gets only the 10
  recommended channels (no disabled ones), and the switches are locked with a note to update the
  CC100 runtime. A device that would exceed 256 channels on such a runtime cannot be saved; update the
  runtime, or remove registers or devices. Until the controller status has loaded, the page does not
  know which runtime is installed: it shows that it is checking and does not offer **Add Modbus
  device**.
- Downgrading is not supported while channels are disabled. A server or runtime version without
  `enabled` support rejects a stored configuration that contains `enabled: false` ("persisted
  configuration is invalid"). Before downgrading, publish a revision with every channel enabled, for
  example by rolling back to a revision from before readings were disabled. This procedure has not
  been tested on hardware.

## Bus time for ten meters

The figures below are **calculated** from the Modbus RTU frame sizes. They are not measured on
hardware: the meter's response turnaround is not specified in the manual and has not been measured,
and neither the RS-485 unit load of ten meters on one CC100 segment nor the CC100's supported baud
range has been verified.

Assumptions: 9600 baud with the factory 8E1 framing (11 bits per byte, about 1.15 ms per byte), a
3.5-character silent interval (about 4 ms) before every frame, FC03 requests of 8 bytes and responses
of 5 bytes plus 2 bytes per register. As the runtime does today, only adjacent enabled registers are
combined into one request (up to 120 registers); a disabled register between two enabled ones splits
the request.

| Per meter               | Requests | Registers | Bytes on the wire | Wire time incl. silent intervals |
| ----------------------- | -------- | --------- | ----------------- | -------------------------------- |
| 10 recommended readings | 4        | 20        | 92                | about 0.14 s                     |
| All 131 readings        | 7        | 240       | 571               | about 0.71 s                     |

Each request also waits for the meter to answer. With an assumed turnaround of 25 ms per request, one
meter takes about 0.24 s with the recommended readings and about 0.9 s with the full map. Ten meters on
one bus therefore need about 2.4 s of wire and turnaround time per poll round with the recommended
readings and about 9 s with every reading enabled.

These figures cover only wire time and the assumed turnaround. In practice a request takes much longer,
probably because the runtime starts a Python process and opens the serial port for every RTU request
(`cc100-runtime/src/modbus/transport/serial.ts`). In the
[December 2026 test](#test-on-the-demo-set-december-2026) with one meter, requests followed each other at
about 0.6 to 0.8 s, including the time to publish the values. At that rate the 4 requests of one meter take
about 3 s, and the 40 requests of ten meters roughly half a minute. The figure for ten meters is extrapolated
from one meter and **not tested**. A new round starts only when the previous one has ended, so readings then
arrive less often than the default 5 s poll interval. For ten meters, set **Read every (seconds)** to a
value from 30 to 60; above 90 s, readings are shown as stale between two polls. The full-map row is a best case: when a combined request returns a Modbus
exception, the runtime reads that block again one register at a time
(`cc100-runtime/src/modbus/routing/adapter.ts`), which adds a request, and a process start, per
register. Enable only the readings you use before enabling the full map on many meters. The enabled-channel limit (256, onboard I/O channels included) allows ten meters with up to 25
readings each when no onboard I/O is configured.

Register addresses are zero-based hexadecimal wire addresses. Electrical and
energy quantities use IEEE 754 float32 ABCD byte order. kW, kvar, kVA, kWh and
kvarh are converted to W, var, VA, Wh and varh respectively. Frequency, ratios,
metadata and S0 settings carry their own units; codes have readable labels or hex
formatting. Total/net energy and resettable day counters use live readings so a
legitimate decrease or reset is preserved rather than treated as a counter fault.
Dedicated import/export and quadrant counters remain cumulative.

The runtime reads adjacent fields together, up to 120 registers per request,
without crossing undocumented gaps. Each block receives its actual acquisition
timestamp; no previous sweep is republished as a new sample. A protocol exception
may fall back to individual reads; ambiguous RTU timeouts and CRC failures do not.

The pulse-width row in A3.2 lists two words, overlapping the pulse-type register
at `0x4022`. The profile uses the single word at `0x4021` specified by the FC06
setting in A3.3, keeping pulse type separate. Timer values use packed decimal (BCD) digits,
consistent with A3.3: `0x0030` is 30 ms and `0x0025` is 25 seconds.
BCD decoding precedes scaling and integer milli-unit publication.

This profile expects the meter's standard float data format (`0x4026 = 1`).
It has no write actions and does not change the meter's configuration or counters.
Engineering values are explicitly rounded to three decimal places before the
strict integer milli-unit MQTT encoding. This removes float32 representation
noise (for example, `232.07000732421875 V` becomes `232070 mV`), while custom profiles that omit `decimalPlaces` keep exact values.
Rounding is a transport resolution, not a claim about the meter's accuracy.

The runtime retries a read that ends in an RTU timeout or CRC failure once, after
the port has been closed and the bus has been quiet. Writes are never retried. An
ambiguous failure that remains quarantines the bus. Failed reads
recover through a validated read probe after a quiet period; corrected serial
framing, unit and register settings are used by the probe. Failed writes never
self-recover. Faulted or old samples are not presented as current readings.

## Development-device evidence

On 2026-09-26, the connected meter (then misidentified as 879-3000) responded at address 1 / 9600 / 8N1. FC03
reads confirmed meter code `0x1112` (4PS / 879-3020), baud setting `6`, parity setting `2`, and
standard data format `1`. Repeated reads through the production Node/Python
transport returned approximately 232-233 V on L1 and zero current, power, and
energy under the connected no-load conditions. This verified communication and
decoding on that setup only. A later test with a load is recorded under
[Test with a load, November 2026](#test-with-a-load-november-2026).

The serial-enabled release was then installed through guided commissioning, and
all five named channels were published as configuration revision 1. After fixing
float32 precision handling, the final build delivered all five measurements through
MQTT and the web diagnostics screen. A three-minute observation verified fresh
source timestamps, advancing sequences for every channel, no measurement faults,
and an online controller throughout. Voltage varied approximately 232-235 V;
current, power, and both energy counters remained zero in the no-load setup.

On 2026-10-03, the meter's communication menu confirmed address 1, 9600 baud,
and no parity. Configuration revision 14 uses those actual settings (8N1), a
2000 ms response timeout, and the built-in `wago-879-3020` profile. The temporary
custom profile used during the runtime upgrade was removed; the existing I/O and
measurement channel identities were preserved.

After the managed runtime update, changing parity from even to none recovered
the quarantined bus without restarting the CC100 runtime. All five measurement
timestamps and sequences advanced, with no read faults and an online controller.
The web interface showed approximately 237 V, 0 A, 0 W, 697 Wh imported energy,
and 0 Wh exported energy. The diagnostics backend now clears a measurement read
fault only after a newer successful acquisition, so old timeout flags no longer
hide recovered readings.

The expanded map was applied as revision 15 on the same development controller.
All 131 documented values returned current samples with no read faults, and every
channel's source timestamp and sequence advanced across repeated observations.
L1/L2/L3 reported approximately 235–237 V, frequency 50 Hz, phase currents and
power zero, and imported active energy 697 Wh. Meter code was `0x1112`, address
1, baud code 6, parity code 2, and standard float data-format code 1. The existing
onboard I/O and original five measurement identities were preserved.

The timer register returned `0x0030`, matching the manual's 30 ms example.
The profile explicitly decodes packed decimal timer digits before scaling;
plain binary interpretation would incorrectly show 48 ms. This verifies the
register representation, not the electrical timing of the physical S0 output.

## Test with a load, November 2026

One test set was read with a load connected. The runtime versions are those of the
test. Only the readings and the energy counter have been checked again with a later runtime, in the
[December test](#test-on-the-demo-set-december-2026); the other checks have not been repeated.

| Item            | Tested                                                                               |
| --------------- | ------------------------------------------------------------------------------------ |
| Date            | 27 to 29 November 2026                                                               |
| Controller      | WAGO CC100 `751-9301`, firmware `04.09.01(31)`                                       |
| Runtime         | `0.3.12` to `0.3.15`                                                                 |
| Meter           | WAGO 879-3020 (4PS), Modbus address 1                                                |
| Serial settings | 9600 baud, **8N1** (the meter's setting; the factory default in the manual is 8E1)   |
| Load            | A small three-phase load switched by a contactor on DO1. **Its power was not known** |
| Reference       | None: no reference meter and no nameplate comparison                                 |

| Check                                  | Runtime           | Observed                                                                                                                                                                                                                                                     |
| -------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Readings with the load                 | `0.3.12`–`0.3.15` | About 120–155 W total, 230–237 V, about 0.2 A per phase, 50 Hz; total current 0 A (see the open points). 0 W with the contactor off                                                                                                                          |
| Energy counter                         | `0.3.12`          | 2114 to 2117 Wh in 80 s at 134 W (about 3 Wh expected from the meter's own power value). The counter steps by 1 Wh and the meter was only compared with itself, so this is not an accuracy check                                                             |
| Controller power cycle                 | `0.3.12`          | Outputs stayed off after boot. The controller was online again about 4 minutes after the power was cut. Meter readings are recorded as current 12 minutes after the cut; the record starts there, so the time of their return is not known. No repair needed |
| RS-485 cable unplugged and reconnected | `0.3.12`          | Every meter reading was flagged as faulty within seconds, and after a controller restart with the cable still unplugged no values were shown. After reconnecting, all readings were current again in about 40 s without a restart                            |
| Network cut and blocked broker         | `0.3.12`–`0.3.14` | Stale while disconnected, online again without repair (details below)                                                                                                                                                                                        |
| Expired and repeated commands          | `0.3.12`          | An expired command and one for an old configuration revision were rejected. A repeated command ID was answered as a duplicate and the output did not change                                                                                                  |

Details of the network cut and the blocked broker:

- With `0.3.14` the controller was shown as stale after 14–20 s and as online 2–6 s after the link returned.
- The last values were marked as stale while disconnected. After the link returned, the power reading was still
  stale in one check after 20 s, and current in the other checks after 45–76 s.
- With `0.3.14` the outputs followed their disconnect settings; the switch-off times were not measured.
- With `0.3.12`, `hold` and `watchdog` outputs were switched off about 10 s after the cut, against their settings.

Open points:

- On 29 November the runtime (`0.3.15`) stopped once for about 165 s while the controller stayed reachable. The
  cause is not known. Values were shown as stale and the runtime came back without repair. An output with a
  120 s `watchdog` was still on after the restart. Later runtimes save the start of the outage when they are stopped
  in an orderly way, and when they start again they switch such an output off if its time is up. While no runtime is running, the
  output stays on, and after a crash the 120 s count from the restart. This is covered by automated tests and **not verified on
  hardware**.
- Accuracy of power and energy against a known load or a reference meter: **not run**, neither here nor in the
  [December test](#test-on-the-demo-set-december-2026).
- The total **Current** reading (register `0x500A`) showed 0 A in every logged sample with the load on, while
  each phase current showed about 0.2 A.
- Short `modbus_rtu_quarantined` faults occurred from time to time; readings recovered within seconds.
- After a wrong serial setting is corrected, the meter can take about 90 s to recover.

This test covers this one set. It does not qualify the 879-3020 or the profile in general, and it says
nothing about firmware 32.

## Test on the demo set, December 2026

The same controller as in November, commissioned anew, was read with a larger load. The goal was to see that
Attraccess shows what the meter measures; the accuracy of the meter was not tested.

| Item            | Tested                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| Date            | 22 December 2026                                                                                                    |
| Controller      | WAGO CC100 `751-9301`, firmware `04.09.01(31)`                                                                      |
| Runtime         | `0.4.1`                                                                                                             |
| Meter           | WAGO 879-3020 (meter code `0x1112`), Modbus address 1                                                               |
| Serial settings | 9600 baud, **8N1**                                                                                                  |
| Load            | A water kettle drawing from all three phases, switched by a contactor on DO1. **Its rating plate was not recorded** |
| Reference       | The meter's own display for imported energy. No reference meter and no rating plate comparison for power            |

| Check                     | Observed                                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Load off                  | 0 W and 0 A before and after the run                                                                                                                                                                                                       |
| Load on                   | 5.83–5.95 kW total, 228.9–230.8 V, 8.4–8.7 A on each of the three phases, total current 0 A, 49.9–50.0 Hz                                                                                                                                  |
| Imported energy           | 2440 Wh before and 2930 Wh after about 5 minutes. The meter's display showed 2.44 kWh and 2.93 kWh. Over 296 s at full load the counter rose by 480 Wh, and the average shown power times that time is 482 Wh. Exported energy stayed 0 Wh |
| Switching from Attraccess | DO1 was turned on and off with the device action; the controller confirmed both                                                                                                                                                            |

Result: the imported energy in Attraccess agreed with the meter's display, and the phase voltages, phase
currents and total power are consistent with each other. The meter's display was compared for imported energy
only. Open points:

- The total **Current** reading (register `0x500A`) stayed at 0 A under load, as in November. Attraccess reads
  the register without a fault; why it holds no value on this meter is not known. Use the L1, L2 and L3 current
  readings.
- Check of the shown power against this load: **not run** (no rating plate value, no reference meter).
- About four minutes into the run, the runtime began to read the meter in more and smaller requests. Values still
  refreshed about every 5 s, but the bus was busier. Runtime `0.4.2` removes the cause; this is covered
  by an automated test and **not verified on hardware**.
- A run of 30 minutes or more: **not run**; the kettle switches itself off.
- Restart and connection loss with runtime `0.4.1`: **not run**. The November results are from the same
  controller with runtime `0.3.12`–`0.3.14`.
