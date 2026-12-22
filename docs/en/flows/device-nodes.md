# Device Nodes

<!-- llms-description: The six flow nodes for devices (state changed, event, health changed, read, wait, control) with their settings, outputs, the exact data they pass on, limits, interruptions, failures and examples. -->

Six flow nodes work with every [device](devices/overview.md), whether it comes from a plugin (Shelly, Matter, WAGO), is a [Companion PC](devices/companion.md) or is an [HTTP device](devices/http-devices.md) or an [MQTT device](devices/mqtt-devices.md) that you defined. They work in resource flows and in [global flows](flows/global-flows.md) and are in the group **Devices** of the node palette.

| Node                                            | Type                           | What it does                                                        |
| ----------------------------------------------- | ------------------------------ | ------------------------------------------------------------------- |
| [Device state changed](#device-state-changed)   | `input.device.state-changed`   | Starts a flow when a value changes or crosses a limit               |
| [Device event](#device-event)                   | `input.device.event`           | Starts a flow when something happens, such as a button press        |
| [Device health changed](#device-health-changed) | `input.device.health-changed`  | Starts a flow when a device becomes unreachable, reachable, faulted |
| [Read device state](#read-device-state)         | `processing.device.read-state` | Reads a value, for example an energy counter                        |
| [Wait for device](#wait-for-device)             | `processing.device.wait`       | Waits for a value or an event                                       |
| [Control device](#control-device)               | `output.device.control`        | Runs an action, such as "Turn on"                                   |

> [!WARNING]
> **A flow does what it says without asking again.** An "Unlock" in a flow unlocks the door, with no confirmation and no permission of the plugin. Check who can start the flow and under which conditions. Flows are **not a safety function**: never rely on one to keep a person or a machine safe.

## Settings all nodes share

You set a node up from top to bottom. Each choice decides what you can choose next.

| Setting                | Meaning                                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Device**             | Any device. The list shows only devices that offer something for this node                                                                                                                                                     |
| **Part**               | The part of the device, such as one socket of a power strip. Only shown when there is more than one                                                                                                                            |
| **Name of the result** | The name under which later nodes find the result, `device` by default. Use your own names when a flow has several device nodes, for example `meter` and `door`: then `{{meter.value}}` and `{{door.value}}` are both available |

The name has up to 64 letters, digits, `_` or `-`, and does not start with a digit. `resource`, `variables`, `flowError` and words of the template language such as `this` and `true` are not allowed.

Settings you rarely need are in the collapsed **Advanced** section of the [node dialog](flows/flow-editor.md#configuring-nodes): **Name of the result**, **On failure**, **Hysteresis**, **Minimum time between two starts**, **Also check the current value after an interruption**, **Also start for events missed while disconnected**, **Ignore a lost connection to the MQTT server** and **Also check the health found at a start of Attraccess**. The section opens by itself when one of them differs from its default.

A flow with an incomplete node is saved, but the node is marked and fails when it runs; an incomplete trigger starts nothing. While a plugin is not running, a node keeps its settings and can still be saved.

## Device state changed

Starts a flow when a value changes.

| Setting                                                | Meaning                                                                                                                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **State**                                              | The value to watch                                                                                                                                          |
| **Start when**                                         | **Any change**, **Becomes** (a certain value; not for numbers), **Rises above limit** or **Falls below limit** (only numbers)                               |
| **Value to reach**                                     | For **Becomes**                                                                                                                                             |
| **Limit**                                              | In the unit of the state. A value equal to the limit is neither above nor below                                                                             |
| **Hysteresis**                                         | How far the value has to go back before the flow can start again. Default 0                                                                                 |
| **Minimum change**                                     | For numbers with **Any change**. Smaller changes do not start the flow. Measured from the value that last started it, so many small steps add up. Default 0 |
| **Minimum time between two starts**                    | Default 0. Changes in between do not start the flow. A crossed limit is not lost: the flow starts when the time is over, if the value is still on that side |
| **Also check the current value after an interruption** | Off by default. See [After an interruption](#after-an-interruption)                                                                                         |

### Limits and hysteresis

A limit starts the flow **once per crossing**, not with every value above it. With **Rises above limit** 100 W and a hysteresis of 20 W, the flow starts at 101 W. It can start again only after the power was at 80 W or less. Without a hysteresis, a value that wavers around the limit can start the flow again and again.

Choose limits well away from the usual values. Read the power a few times while the machine works and while it idles, and make the hysteresis larger than the wavering.

### What counts as a change

Only a change that Attraccess saw happen:

- The **first known value** is the starting point and starts nothing. This applies after a start of Attraccess or of the plugin, after a connection is back, and after the node is new, changed or its flow is switched on again.
- A value that is **not available**, outdated or from a faulted device is ignored. It is never 0 and never a crossing.
- A **counter** that falls, because the device was restarted or reset, only sets a new starting point.

### After an interruption

By default, what changed while the device was not connected starts nothing. Turn on **Also check the current value after an interruption** to look at the first value afterwards:

- **Becomes**, **Rises above** and **Falls below**: the flow starts when the condition holds now and the node did not know it yet. This is also checked after every start of Attraccess, so **a restart while the condition holds starts the flow once more**.
- **Any change**: the flow starts when the value differs from the last one known before the interruption. Not after a restart of Attraccess, because nothing is remembered over it.

Such a start has `"observation": "current"`.

> [!WARNING]
> A flow can start itself again and again:
>
> - **Any change** starts a flow that switches the same device. Use **Becomes** instead, and do not switch back to the value that starts the flow.
> - **Any change** of a number starts a flow that reads the same value with **Device, now**: the new reading is a little different and counts as the next change. Use the value the trigger already passes on, or set a **Minimum change**.

If a flow does not keep up, at most 1,000 unfinished runs per node are kept. Further starts are dropped, with a warning in the server log.

## Device event

Starts a flow when something happens on the device.

| Setting                                             | Meaning                                                                                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Event**                                           | What the device offers, such as a button press, a lock alarm or a message                                                                                                |
| Filters                                             | Some events can be narrowed down, for example a lock alarm by its kind or a USB device by its vendor ID. Empty or **Any** means every one                                |
| **Also start for events missed while disconnected** | Only for devices that can tell about them afterwards, such as Matter door locks. Off by default. The start may then come much later and has `"observation": "recovered"` |

The same event starts a flow only once, even if the device sends it twice.

## Device health changed

Starts a flow when a device becomes reachable or not.

**Start when** is **Any change** or **Becomes one of**. For the second, choose the **States**: **Reachable**, **Asleep**, **Outdated**, **Not reachable**, **Fault**.

The flow starts only on a change between two known states. "Unknown", as after a start of Attraccess, starts nothing and is skipped.

| Setting                                                  | Meaning                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Also check the health found at a start of Attraccess** | Only with **Becomes one of**. Starts the flow when the first known state after a start of Attraccess is one of the chosen ones. The same applies after a restart or an interruption of the plugin, so the flow can start again for the same state. `previousHealth` is then `null`. Saving the flow or switching it on does not check. Off by default |
| **Ignore a lost connection to the MQTT server**          | Only for MQTT devices. A device counts as not reachable while Attraccess has no connection to its MQTT server. Turn this on when only what the device says about itself should start the flow. Off by default                                                                                                                                         |

## Read device state

Reads one value and passes it on.

| Setting        | Meaning                                                                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **State**      | The value to read                                                                                                                                                                         |
| **Read from**  | **Device, now** asks the device and waits up to 5 seconds. **It never passes on an older value instead.** **Last known value** takes what Attraccess already knows, unless it is outdated |
| **On failure** | See [When a node fails](#when-a-node-fails)                                                                                                                                               |

**Device, now** is only offered where a device can be asked: Matter, Shelly and your HTTP devices. A value over MQTT, a WAGO channel and a PC only report by themselves, so the node always takes the last reported value.

| Output          | When                                                                                                             |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Output**      | There is a value                                                                                                 |
| **Unavailable** | There is no usable value: the device is offline, did not answer or the value is outdated. `reason` says why      |
| **Failed**      | The node itself failed, for example because the device was deleted, and **On failure** is **Use failure output** |

## Wait for device

Waits until something is the case or happens, then continues.

| Setting                         | Meaning                                                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Wait for**                    | **A state** or **An event**                                                                                                  |
| **Condition**, **Compare with** | For a state: **Equals**, and for numbers also **Above** and **Below**. If the value already fits, the flow continues at once |
| **Event** and filters           | For an event: the next one counts. Events from before the wait, and events missed while disconnected, do not                 |
| **Timeout**                     | Default 30 seconds, at most 24 days                                                                                          |
| **When the time is over**       | **Continue at the timeout output** (default) or **Count as a failure**                                                       |
| **On failure**                  | See [When a node fails](#when-a-node-fails)                                                                                  |

| Output           | When                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Output**       | The value fits or the event happened                                                                                       |
| **Time is over** | It did not in time, also when the device was offline the whole time                                                        |
| **Failed**       | The node itself failed, for example because the device was deleted meanwhile, and **On failure** is **Use failure output** |

> [!IMPORTANT]
> **Whatever started the flow waits too.** In a flow that starts or ends a session or opens a door, the person waits. On a [shared machine](flows/payloads-variables-templates.md#active-sessions-on-shared-machines), everybody else waits as well. Keep the timeout short there.

A restart of Attraccess ends a wait; it does not go on afterwards.

To send a command and wait for the answer of a device, do not use two nodes. Give the action [an answer topic](devices/mqtt-devices.md#actions): a device often answers before the second node has started to listen.

## Control device

Runs one action.

| Setting                  | Meaning                                                                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Parts**                | One or more parts. All of them do the action at the same time                                                                                                                                                                            |
| **Action**               | An action that every chosen part offers                                                                                                                                                                                                  |
| The inputs of the action | For example a brightness. Choose a fixed value, or **Use a value from the flow** and enter a template such as `{{meter.value}}`. A number is rounded to the nearest step of the device; a value outside the allowed range fails the node |
| **On failure**           | See [When a node fails](#when-a-node-fails)                                                                                                                                                                                              |

| Output     | When                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Done**   | The device confirmed the action. Some devices cannot confirm, such as a PC or a plain MQTT message: then **Done** only means that the command was sent, and `outcome` is `sent` |
| **Failed** | Everything else, if **On failure** is **Use failure output**: the device refused, was not reachable, or could confirm but did not in time                                       |

| `outcome`     | Meaning                                                                        | Output     |
| ------------- | ------------------------------------------------------------------------------ | ---------- |
| `confirmed`   | The device did it                                                              | **Done**   |
| `sent`        | Sent; this device does not confirm this action                                 | **Done**   |
| `unconfirmed` | Sent, but no confirmation came in time. **The device may have done it or not** | **Failed** |
| `rejected`    | The device refused it                                                          | **Failed** |
| `unreachable` | The device could not be reached, nothing was done                              | **Failed** |
| `refused`     | Attraccess did not send it, for example because an input is not allowed        | **Failed** |

With several parts, the worst result counts. `parts` has the result of each.

An action is **never repeated**, not after a timeout and not after a failure: a "Toggle" sent twice would undo itself.

## When a node fails

**Read device state**, **Wait for device** and **Control device** have the setting **On failure**:

| Choice                  | Result                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Fail flow** (default) | The flow stops with an error. In a flow that starts or ends a session or opens a door, **that action fails too**               |
| **Use failure output**  | The flow continues at **Failed**. Connect this output; without a connection, the branch just ends there                        |
| **Log and continue**    | The flow continues at the normal output, although it failed. Use it for things that do not matter much, such as a notification |

With the last two, the name of the result holds what is known about the failure (`available: false`, an empty `value`, `outcome`, `reason`), so an earlier value never passes for the new one. In addition, `{{flowError.message}}` has the error text and `flowError.kind` one of `transport-dispatch` (not reachable), `acknowledgement-timeout` (no confirmation, or the time of a wait is over), `controller-rejection` (the device refused) and `node-failure`.

No value (**Unavailable**) and the end of a wait (**Time is over**) are not failures: they have outputs of their own. If nothing is connected there, the branch ends.

## What the nodes pass on

Each node keeps all data that came in and sets one object under the **Name of the result**. An older object with this name is replaced completely. These examples use the name `device`.

Every result has `provider` and `deviceId` (how Attraccess names the device), `deviceName` and `part`. `part` is `main` for a device with one part, and `null` for a health change and for an action on several parts.

### Result with a state

From **Device state changed**, **Read device state** and **Wait for device**:

```json
{
  "device": {
    "provider": "shelly",
    "deviceId": "A8032AB12345",
    "deviceName": "Plug laser",
    "part": "switch:0",
    "state": "energy",
    "available": true,
    "value": 12.345678,
    "unit": "kWh",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "freshness": "fresh",
    "stale": false,
    "quality": "good",
    "reason": null,
    "lastKnown": null
  }
}
```

| Field           | Meaning                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `available`     | Whether there is a usable value                                                                              |
| `value`         | A number, `true` or `false`, or a text. **`null` whenever `available` is false, never 0**                    |
| `unit`          | For example `kWh`, `W`, `°C`, or `null`                                                                      |
| `observedAt`    | When the value was observed                                                                                  |
| `freshness`     | `fresh`, `stale` (outdated) or `unknown`. `stale` is the same as true or false                               |
| `quality`       | `good`, or `inferred` when Attraccess concluded the value, for example "locked" after a lock command to a PC |
| `reason`        | Why there is no value, for example `device_unreachable`, `timeout`, `stale`, `not_reported`                  |
| `lastKnown`     | When there is no value but an older one is known: `{ "value": …, "observedAt": … }`                          |
| `previousValue` | Only **Device state changed**: the value before. For **Any change**, the value the change is measured from   |
| `observation`   | Only triggers: `live`, or `current` after an interruption                                                    |
| `outcome`       | Only **Wait for device**: `matched` or `timeout`                                                             |

### Result with an event

From **Device event** and **Wait for device**:

```json
{
  "device": {
    "provider": "mqtt",
    "deviceId": "3f0c9c0e-6a1b-4c7e-9d58-2b1f0e7a4c65",
    "deviceName": "Badge printer",
    "part": "main",
    "event": "printed",
    "eventId": null,
    "data": { "topic": "printer/done", "payload": { "pages": 2 } },
    "observedAt": "2026-12-12T14:00:00.000Z",
    "observation": "live"
  }
}
```

`eventId` is `null` unless the device gives its events an ID, as Matter door locks, WAGO faults and messages kept by an MQTT server do. Do not rely on it for ordinary MQTT messages. `data` depends on the device: for an MQTT message `topic` and `payload`, for a PC the details of the [Companion event](devices/companion.md#events), for a lock the details of the [lock event](plugins/matter/flow-node.md#events-of-a-lock). When a wait ends without the event, `eventId`, `data` and `observedAt` are `null` and `outcome` is `timeout`.

### Result with a health change

```json
{
  "device": {
    "provider": "matter",
    "deviceId": "12",
    "deviceName": "Plug workshop",
    "part": null,
    "health": "unreachable",
    "previousHealth": "reachable",
    "reason": "…",
    "since": "2026-12-12T14:00:00.000Z"
  }
}
```

`health` is `reachable`, `sleeping`, `stale`, `unreachable` or `faulted`. `previousHealth` is one of these too, or `null` when the flow started for the first state found (**Also check the health found at a start of Attraccess**). `reason` is what the device or its plugin gives as the cause, or `null`.

### Result of an action

```json
{
  "device": {
    "provider": "http",
    "deviceId": "3f0c9c0e-6a1b-4c7e-9d58-2b1f0e7a4c65",
    "deviceName": "Relay box",
    "part": "main",
    "action": "switch-on",
    "outcome": "confirmed",
    "reason": null,
    "data": { "relay": { "on": true } }
  }
}
```

`data` is what the device answered: for an HTTP action the answer (JSON or text; `null` when it has an error status), for an MQTT action with an answer topic `topic` and `payload`, otherwise what the plugin passes on or `null`. With several parts, `parts` lists `part`, `outcome`, `reason` and `data` of each.

## Examples

### Power on for a session

1. **Usage started** → **Control device**: the plug, action **Turn on**. Keep **Fail flow**: if the plug does not answer, the session does not start.
2. **Usage stopped** → **Control device**: **Turn off**. Here **Log and continue** lets the person end the session even when the plug does not answer.

On a machine for several people, add an **If** on [`activeSessions`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines).

### Is the machine running?

Two **Device state changed** nodes on the power of the machine's plug:

- **Rises above limit** 100 W, hysteresis 20 W → [**Record operation started**](flows/node-types.md#record-operation-started)
- **Falls below limit** 20 W, hysteresis 20 W → [**Record operation stopped**](flows/node-types.md#record-operation-stopped)

### Bill the energy of a session

See [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device).

### Notify when a device is offline

**Device health changed**, **Becomes one of**: **Not reachable** → **Control device** with a [web service you defined](devices/http-devices.md#a-device-with-a-web-interface) and the text `{{device.deviceName}} has been unreachable since {{device.since}}`.

### Open the door only when the machine stands still

**Door unlocked** → **Read device state** of the machine's "Running" input, name `machine` → **If** path `machine.value` `=` `false` → **True** → **Control device**: unlock. Connect **Unavailable** to an [**Error**](flows/node-types.md#error) node, so the door stays locked when nobody knows. This is a convenience, not a safety function.

## See Also

- [Devices](devices/overview.md) -- What a device is, the Devices page
- [HTTP Devices](devices/http-devices.md) -- Web services and devices with a web interface
- [MQTT Devices](devices/mqtt-devices.md) -- Devices on an MQTT server
- [Payloads, Variables & Templates](flows/payloads-variables-templates.md) -- Use the results in later nodes
- [Node Types](flows/node-types.md) -- All other nodes
