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

> [!WARNING]
> The meter is connected to mains voltage. Have a qualified electrician do that wiring, with the supply isolated.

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

The transport uses the firmware's RS-485 direction control; it does not toggle GPIOs or require privileged mode.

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

The total current (shown as **Current**, `0x500a`) is not in this set: it can read 0 A even with a load
connected. Use **L1 current**, **L2 current** and **L3 current** instead.

A meter added with an earlier version of the WAGO plugin keeps the total current enabled. A flow, guard or feedback
that uses it can then see "no load" while a load is running, so change it to another reading. To switch the total
current off:

1. In flows, check all three phase currents instead. A guard or feedback uses only one reading, and one phase current
   does not show a load on the other phases: use **Active power** there.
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
  configuration is invalid"). Before downgrading, apply a configuration with every channel enabled, for example by choosing **Restore** on a version from before readings were disabled and applying it.

## Bus time for ten meters

The figures below are estimates calculated from the Modbus RTU frame sizes. The manual does not specify
the meter's response turnaround.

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

These figures cover only wire time and the assumed turnaround. In practice a request takes much longer: for
every RTU request the runtime also starts a Python process and opens the serial port
(`cc100-runtime/src/modbus/transport/serial.ts`). Expect about 0.6 to 0.8 s from one request to the next,
including the time to publish the values. At that rate the 4 requests of one meter take about 3 s, and the 40
requests of ten meters roughly half a minute. A new round starts only when the previous one has ended, so
readings then arrive less often than the default 5 s poll interval. From two meters on, set **Read every (seconds)**
to at least 4 s per meter on the port, for example 45 to 60 for ten meters. Above 90 s, readings are shown as stale
between two polls. The full-map row is a best
case: when a combined request returns a Modbus exception, the runtime reads that block again one register at a
time (`cc100-runtime/src/modbus/routing/adapter.ts`), which adds a request, and a process start, per register.
Enable only the readings you use before enabling the full map on many meters. The enabled-channel limit (256,
onboard I/O channels included) allows ten meters with up to 25 readings each when no onboard I/O is configured.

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

The runtime retries a read that ends in an RTU timeout or CRC failure once, after the port has been
closed and the bus has been quiet. Writes are never retried. An ambiguous failure that remains
quarantines the bus. Failed reads recover through a validated read probe after a quiet period; corrected
serial framing, unit and register settings are used by the probe. Failed writes never self-recover.
Faulted or old samples are not presented as current readings. Short `modbus_rtu_quarantined` faults can
occur from time to time; readings usually recover within seconds. After you correct a wrong serial
setting, the meter can take about 90 s to recover.
