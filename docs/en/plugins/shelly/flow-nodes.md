# Shelly: State Flow Nodes

<!-- llms-description: The Shelly flow nodes that start a flow when an output switches or the power crosses a limit, and read the energy counter of a Shelly to bill a session. -->

> [!NOTE]
> Only available when the **Shelly** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The Shelly plugin adds three nodes to [flows](flows/overview.md). They work in resource flows and in
[global flows](flows/global-flows.md):

| Node                                                                  | Kind    | What it does                                                                    |
| --------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------- |
| [Shelly control](plugins/shelly/overview.md#flow-node-shelly-control) | action  | Switches an output                                                              |
| [Shelly state changed](#shelly-state-changed)                         | trigger | Starts a flow when an output switches, or when its power or energy changes      |
| [Shelly read state](#shelly-read-state)                               | action  | Reads an output, its power or its energy counter, for example to bill a session |

This page describes the last two. See the [examples](#examples) for a metered session and a power limit.

## Device, part and value

Both nodes work with one value of one device. From top to bottom:

| Setting    | What you choose                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Device** | A device of the registry. Add it on the Shelly page first                                                                                                                                                     |
| **Part**   | **Kind** (for example **Switch output**, a light, a cover or a meter) and **Which one**, as the device reports them. If there is only one, it is preselected. A 3-phase meter offers its total and each phase |
| **Value**  | **Output** (on or off), **Power (W)** or **Energy counter (kWh)**: only what the part reports. A Shelly without power metering offers no power and no energy                                                  |

Energy is always in kWh and power in W, whatever the device itself counts in. A few Shellys without a meter, such as the
Gen1 Shelly 1, still report a power: the fixed value entered in their own settings, not a measurement.

The settings of a node can only be saved when all of them are set and valid and the device has the chosen part and value.
While the device cannot be read, the saved choice stands and can be saved.

When the device is deleted from the registry or loses the part later, saving the flow marks the node with an error and
says what is wrong. Such a flow is stored all the same: until you correct the node, **Shelly state changed** starts
nothing and **Shelly read state** gives no value.

## Shelly state changed

Starts a flow when a value changes.

| Setting                                                       | Meaning                                                                                                                                  |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Start when**: **Any change**                                | Every new value. For numbers, **Minimum change** (default 0) ignores smaller changes, measured from the value that last started the flow |
| **Start when**: **Becomes**                                   | For **Output**: it becomes **On** or **Off**                                                                                             |
| **Start when**: **Rises above limit** / **Falls below limit** | For numbers: the value crosses **Limit**, in the unit shown. A value equal to the limit is neither above nor below                       |
| **Hysteresis**                                                | How far the value must go back past the limit before the flow can start again (default 0)                                                |
| **Also check the current value after (re)connecting**         | Off by default. See [What counts as a change](#what-counts-as-a-change)                                                                  |

The flow starts **once per crossing**. With a limit of 100 W and a hysteresis of 10 W, **Rises above limit** starts at
101 W and can start again only after the power was at 90 W or less.

- **Any change** of the energy counter or the power of a running machine starts the flow very often. Set a **Minimum
  change**, or use a limit.
- A flow that switches the same Shelly it is started by can start itself again and again. Use **Becomes** instead of
  **Any change**, and never switch back to the value that starts the flow.

### What counts as a change

Only a change Attraccess saw happen:

- The **first known value** is the baseline and starts nothing: after Attraccess or the plugin starts, and after the
  node is added or its settings change. A newly saved node is noticed within a few seconds, at most about 30.
- The first value after a gap updates the baseline and starts nothing. A gap is every time without a value: the device was
  offline, did not answer a poll, or gave no usable value.
- A missing value is never treated as 0 or off and never as a crossing.

Turn on **Also check the current value after (re)connecting** to also start the flow once when the first value after a
start or reconnect meets the condition and the node did not know that already. The output then says
`"observation": "current"`. Because the node's memory does not survive a restart, **a restart of Attraccess while the
condition holds starts the flow once more**. With **Any change**, this only applies to a value that differs from an
earlier known one, so not after a restart.

When a flow does not keep up, at most 1,000 unfinished runs per node are kept. Further starts are dropped, with a warning
in the server log, until half of them have finished.

### How Attraccess observes the device

Only devices named in a **Shelly state changed** node are observed, those in switched-off flows included. Nothing is
changed on the device, and it needs no MQTT, cloud or script.

- **Gen2 and later** report changes themselves over one connection that Attraccess keeps open to the device
  (`ws://<address>/rpc`), usually within a second or two. How often a device reports its power and energy is up to the
  device.
- **Gen1** devices cannot do that. Attraccess asks them every 5 seconds (`GET /status`), so a change is noticed up to
  about 5 seconds late, and an output that is switched on and off again in between **goes unnoticed**.
- With both, a short power peak between two reports or polls can go unnoticed.
- If a device does not answer, Attraccess tries again after a growing pause of up to one minute. If its admin password
  is missing or rejected, Attraccess stops trying until you [store the current one](plugins/shelly/overview.md#admin-passwords).

## Shelly read state

Reads one value and passes it on. The node asks the device at that moment and waits for at most 5 seconds. It **never**
passes on an older value instead.

| Output          | When                                                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **output**      | The value is known                                                                                                                 |
| **unavailable** | No usable value, for example because the device is offline; `shelly.reason` says why                                               |
| **failure**     | The node itself failed, for example because the device was deleted from the registry, and **On failure** is **Use failure output** |

**On failure** has the same choices as in [Shelly control](plugins/shelly/overview.md#flow-node-shelly-control).
With **Log and continue**, a node that fails itself continues on **output** without a value: `shelly.available` is false,
`shelly.value` is `null` and `flowError.message` says why. Do not use it for billing.

## Output of these nodes

Each node passes the payload on and sets a `shelly` object, replacing an earlier one. Use it in later nodes, for example
as `{{shelly.value}}`.

```json
{
  "shelly": {
    "available": true,
    "value": 12.345678,
    "unit": "kWh",
    "capability": "energy",
    "deviceId": 3,
    "component": { "kind": "switch", "id": 0 },
    "deviceName": "Workshop plug",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "source": "device_read",
    "reason": null
  }
}
```

| Field        | Meaning                                                                                 |
| ------------ | --------------------------------------------------------------------------------------- |
| `available`  | Whether there is a usable value                                                         |
| `value`      | A number in `unit`, or true or false. **`null` whenever `available` is false, never 0** |
| `unit`       | `kWh`, `W` or `null`                                                                    |
| `capability` | `output`, `power` or `energy`                                                           |
| `observedAt` | When Attraccess got the value, by its own clock; `null` when the device gave no status  |
| `source`     | `device_read` (Attraccess asked the device) or `subscription` (the device reported it)  |
| `reason`     | Why there is no value: see below                                                        |

| `reason`                                                                           | Meaning                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `device_unreachable`, `timeout`                                                    | The device is offline, has another address, or answers too slowly. Also after **Log and continue** when the node itself failed, for example because the device was deleted: see `flowError.message` |
| `password_missing`, `password_rejected`                                            | The device is protected; store its current admin password                                                                                                                                           |
| `generation_unknown`                                                               | Probe the device again on the Shelly page                                                                                                                                                           |
| `device_error`                                                                     | The device answered with an error                                                                                                                                                                   |
| `not_reported`, `null_from_device`, `malformed`, `out_of_range`, `invalid_reading` | The device answered, but not with a usable value for this part                                                                                                                                      |

**Shelly state changed** adds `previousValue` (with **Any change**, the value the change is measured from) and
`observation`: `live` or `current`.

## Examples

### Bill a session from a Shelly

A Shelly with power metering can be the source of a [meter](flows/energy-metering.md). In the flow of the resource,
connect two branches:

```
Metering start      → Shelly read state → Metering ready   (Baseline value: {{shelly.value}})
Metering collection → Shelly read state → Report meter     (Cumulative total, value: {{shelly.value}})
```

1. In both **Shelly read state** nodes, select the device, its part and **Energy counter (kWh)**.
2. Select the same meter in all four metering nodes. The values are in kWh: set the meter's price per kWh. No
   conversion is needed.

When the device does not answer, the read continues on **unavailable**. Leave that output unconnected: the metering step
then gets no reading and fails. At the start, the session does not begin. At the end, the session finishes and the
meter's charge stays **pending**; it is never billed as 0. Because a later reading of the counter could include other
use, a pending charge cannot be collected afterwards; it can only be waived.

**Never reset the energy counter of a Shelly that is billed**, neither in its app nor in its web interface. A counter
below the last reading is refused, and the charge of the running session stays pending too. Once the counter has passed
that reading again, Attraccess cannot notice the reset, and **too little is billed**.

> [!WARNING]
> Gen1 relays, plugs and lights with power metering (for example Shelly 1PM, 1L and Plug S) start their counter at 0
> again after every restart or power cut. A restart during a session therefore leaves its charge pending or, if the
> counter has passed the last reading again by the next one, bills too little. Use a device that keeps its counter where
> power cuts are likely. Gen1 energy meters (EM, 3EM) keep their totals.

### React to a power limit

Two **Shelly state changed** nodes on the **Power (W)** of a machine's plug:

- **Rises above limit** 100 W with a hysteresis of 20 W → for example **Shelly control**: extraction on (on another
  Shelly)
- **Falls below limit** 20 W with a hysteresis of 20 W → extraction off

Choose the limits between the power the machine draws when idle and when it works. The power of many machines fluctuates
while they run: read it a few times under load and when idle, keep both limits well away from those values, and choose a
hysteresis that is larger than the fluctuation. Otherwise one run can start the flow several times.

## Security

- The nodes run as the system: whoever may edit the flow (`resources.update`) can read every device of the registry with
  them.
- A **Gen1** device gets its admin password as HTTP Basic authentication, which anyone on the local network can read.
  While a **Shelly state changed** node names the device, the password is sent **at every poll**, every 5 seconds. Keep
  such devices in a separate network.
- Gen2 and later never receive the password itself (Digest). The values they report are not encrypted.
