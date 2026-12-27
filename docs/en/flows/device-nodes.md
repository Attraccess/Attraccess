# Device Nodes

<!-- llms-description: The six flow nodes for devices (triggers, read, wait, control) with settings, outputs, exact data, limits, interruptions, failures and examples. -->

Six nodes let a flow react to [devices](devices/overview.md), read them and switch them. They work with every device: plugs, locks, sensors, PCs, and your own [HTTP](devices/http-devices.md) and [MQTT devices](devices/mqtt-devices.md).

![The settings of the node Control device](../../_media/app/en/flows-node-settings.webp)

| I want to …                                          | Node                                            | Kind       |
| ---------------------------------------------------- | ----------------------------------------------- | ---------- |
| start when a value changes or crosses a limit        | [Device state changed](#device-state-changed)   | Trigger    |
| start when something happens, such as a button press | [Device event](#device-event)                   | Trigger    |
| start when a device goes offline or comes back       | [Device health changed](#device-health-changed) | Trigger    |
| know a value, such as an energy counter              | [Read device state](#read-device-state)         | Processing |
| wait until a value fits or something happens         | [Wait for device](#wait-for-device)             | Processing |
| switch, unlock or send something                     | [Control device](#control-device)               | Action     |

> [!WARNING]
> **A flow does what it says, without asking again.** "Unlock" in a flow unlocks the door. Check who can start the flow, and when. Flows are **not a safety function**.

## Settings They Share

Fill in a node from top to bottom: first the **Device**, then the **Part** if it has several (such as one socket of a power strip), then what to do.

Rarely needed settings are under **Advanced**. One of them is the **Name of the result**: later nodes find the result under this name, normally `device`. Does a flow use several device nodes? Then give each a name, such as `meter` and `door`, and use `{{meter.value}}` and `{{door.value}}`. A name has up to 64 letters, digits, `_` or `-`.

You can save a node that is not complete. It is marked, a trigger then starts nothing, and any other node fails.

## Device state changed

Starts a flow when a value changes.

| Setting                                                | Meaning                                                                                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| **State**                                              | The value to watch, such as the power                                                                                      |
| **Start when**                                         | **Any change**, **Becomes** a certain value, or for numbers **Rises above limit** and **Falls below limit**                |
| **Value to reach**                                     | For **Becomes**                                                                                                            |
| **Limit**                                              | In the unit of the value. Exactly on the limit is neither above nor below                                                  |
| **Minimum change**                                     | For numbers with **Any change**. Smaller changes start nothing. Many small steps add up                                    |
| **Hysteresis**                                         | How far the value must go back before the flow can start again. See below                                                  |
| **Minimum time between two starts**                    | Changes in between start nothing. A crossed limit is not forgotten: the flow starts afterwards if the value is still there |
| **Also check the current value after an interruption** | Normally off. See [below](#after-an-interruption)                                                                          |

### Limits and hysteresis

A limit starts the flow **once per crossing**. A value that wobbles around the limit would start it again and again. The hysteresis stops that:

```mermaid
flowchart LR
  accTitle: With a limit of 100 watts and a hysteresis of 20 watts the flow starts at 101 watts and again only after the power was at 80 watts or less
  A["Power 101 W<br/><b>flow starts</b>"] --> B["95 W, 104 W, 99 W<br/>nothing"] --> C["80 W or less<br/>ready again"] --> D["101 W<br/><b>flow starts</b>"]
```

This is **Rises above limit** 100 W with a hysteresis of 20 W. Read the power a few times while the machine works and while it idles. Put the limit well between the two, and make the hysteresis larger than the wobble.

### What counts as a change

Only a change that Attraccess has seen itself:

- The first value it knows is only the starting point. That is so after a restart, after a lost connection, and after you saved or switched on the flow.
- A value that is not available or outdated is ignored. It never counts as 0.
- A counter that falls, because the device restarted, only sets a new starting point.

### After an interruption

What changed while the device was not connected normally starts nothing. With **Also check the current value after an interruption** the first value afterwards is checked:

- **Becomes**, **Rises above** and **Falls below** start the flow if the condition is true now. **After a restart of Attraccess the flow starts once more if it is still true.**
- **Any change** starts it if the value differs from the last one before the interruption, but not after a restart of Attraccess.

> [!WARNING]
> A flow can start itself again and again: for example when **Any change** of a plug starts a flow that switches this plug, or reads the same number again. Use **Becomes** or a **Minimum change** instead, and use the value the trigger already passes on.

## Device event

Starts a flow when something happens on the device: a button is pressed, a lock raises an alarm, a message arrives.

Choose the **Event**. Some events have filters, such as the kind of alarm; empty or **Any** means all. The same event starts a flow only once.

Devices that can report later what you missed, such as Matter door locks, have **Also start for events missed while disconnected** under **Advanced**. The start can then come much later.

## Device health changed

Starts a flow when a device goes offline, comes back or reports a fault.

**Start when** is **Any change** or **Becomes one of**: **Reachable**, **Asleep**, **Outdated**, **Not reachable**, **Fault**. A state that is not known yet starts nothing.

| Under **Advanced**                                       | Meaning                                                                                                                                                   |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Also check the health found at a start of Attraccess** | For **Becomes one of**. The first state after a restart of Attraccess or of the plugin can start the flow too, so it can start twice for the same problem |
| **Ignore a lost connection to the MQTT server**          | For MQTT devices. Without it, all of them count as not reachable while the connection to the server is lost                                               |

## Read device state

Reads one value and passes it on.

| Setting        | Meaning                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **State**      | The value to read                                                                                                                               |
| **Read from**  | **Device, now** asks the device and waits up to 5 seconds, or **Last known value**. Only for devices that can be asked: Matter, Shelly and HTTP |
| **On failure** | See [When a node fails](#when-a-node-fails)                                                                                                     |

Continues at **Output** with the value, or at **Unavailable** when there is none, for example because the device is offline. An old value never passes for a new one.

## Wait for device

Waits until a value fits or something happens, then continues.

| Setting                         | Meaning                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Wait for**                    | **A state** or **An event**                                                                     |
| **Condition**, **Compare with** | For a state: **Equals**, **Above** or **Below**. If it fits already, the flow continues at once |
| **Event**                       | The next one counts, not an earlier one                                                         |
| **Timeout**                     | Normally 30 seconds, at most 24 days                                                            |
| **When the time is over**       | **Continue at the timeout output** (**Time is over**) or **Count as a failure**                 |
| **On failure**                  | See [When a node fails](#when-a-node-fails)                                                     |

> [!WARNING]
> In a flow that starts or ends a session or opens a door, **the person waits too**, and on a [shared machine](flows/payloads-variables-templates.md#active-sessions-on-shared-machines) everybody else as well. Keep the timeout short there.

A restart of Attraccess ends the wait. To send a command and wait for the answer, use one **Control device** with an [answer topic](devices/mqtt-devices.md#actions), not two nodes: the answer often comes before the second node listens.

## Control device

Runs an action of the device, such as switch on, unlock or send a message.

| Setting                  | Meaning                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Parts**                | One or more. All do the same at the same time                                                                      |
| **Action**               | What to do                                                                                                         |
| The fields of the action | For example a brightness. Enter a fixed value, or choose **Use a value from the flow** and enter `{{meter.value}}` |
| **On failure**           | See [When a node fails](#when-a-node-fails)                                                                        |

It continues at **Done** when the device has confirmed. Some devices cannot confirm, such as a PC or a plain MQTT message; then **Done** only means "sent".

A flow **never repeats** an action by itself. If a device could confirm but does not, nobody knows whether it did it, and the node fails.

What a flow switched or set stays remembered: when the device was away and comes back, Attraccess [restores it](devices/overview.md#after-an-interruption), without running the flow again. You can change that for each device.

## When a node fails

**Read device state**, **Wait for device** and **Control device** have the setting **On failure** under **Advanced**:

| Choice                  | What happens                                                                     | Good for                                    |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| **Fail flow** (default) | The flow stops. The start or end of the session or the door action **fails too** | Power on at the start: no power, no session |
| **Use failure output**  | The flow continues at **Failed**. Connect this output, or it ends there          | Doing something else instead                |
| **Log and continue**    | The flow continues as if it had worked                                           | Messages, power off at the end              |

With **Fail flow** at the end of a session, people can [try again, and the second failed try ends the session anyway](resources/usage-tracking.md#if-a-session-cannot-be-ended), depending on the machine's settings. An [iPad](devices/companion-ipad.md) that is locked at the end always needs **Fail flow**.

**Unavailable** and **Time is over** are not failures. If nothing is connected there, the flow just ends at this point.

## What the nodes pass on

The rest of this page is a reference for those who use the results in templates or **If** nodes.

A node keeps all data that came in and adds one object under the **Name of the result**; an older one with this name is replaced. Every result has `deviceName`, `provider`, `deviceId` and `part`.

### Result with a state

From **Device state changed**, **Read device state** and **Wait for device**:

```json
{
  "device": {
    "deviceName": "Laser plug",
    "provider": "shelly",
    "deviceId": "A8032AB12345",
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

| Field                | Meaning                                                                                |
| -------------------- | -------------------------------------------------------------------------------------- |
| `value`              | A number, `true`, `false` or a text. **`null` when there is no usable value, never 0** |
| `available`          | Whether there is a usable value                                                        |
| `unit`               | Such as `kWh` or `°C`, or `null`                                                       |
| `observedAt`         | When it was measured                                                                   |
| `freshness`, `stale` | `fresh`, `stale` (outdated) or `unknown`                                               |
| `quality`            | `good`, or `inferred` when Attraccess concluded the value                              |
| `reason`             | Why there is no value: `device_unreachable`, `timeout`, `stale`, `not_reported` …      |
| `lastKnown`          | An older value, if there is no usable one: `value` and `observedAt`                    |
| `previousValue`      | Only **Device state changed**: the value before                                        |
| `observation`        | Only triggers: `live`, or `current` after an interruption                              |
| `outcome`            | Only **Wait for device**: `matched` or `timeout`                                       |

### Result with an event

From **Device event** and **Wait for device**:

```json
{
  "device": {
    "deviceName": "Badge printer",
    "provider": "mqtt",
    "deviceId": "3f0c9c0e-6a1b-4c7e-9d58-2b1f0e7a4c65",
    "part": "main",
    "event": "printed",
    "eventId": null,
    "data": { "topic": "printer/done", "payload": { "pages": 2 } },
    "observedAt": "2026-12-12T14:00:00.000Z",
    "observation": "live"
  }
}
```

`data` depends on the device: `topic` and `payload` for an MQTT message, the details of the [Companion event](devices/companion.md#events) for a PC, or of the [lock event](plugins/matter/flow-node.md#events-of-a-lock) for a lock. `eventId` is often `null`. `observation` is `recovered` for an event reported later. When a wait ends without the event, `data` is `null` and `outcome` is `timeout`.

### Result with a health change

`health` and `previousHealth` are `reachable`, `sleeping`, `stale`, `unreachable` or `faulted`. `since` is the time of the change, `reason` the cause if the device gives one. `part` is `null`. For the first state after a start of Attraccess `previousHealth` is `null`.

### Result of an action

`action` is the action, `data` the answer of the device (for an HTTP action the response, for an MQTT action with an answer topic `topic` and `payload`), and `outcome` one of these:

| `outcome`     | Meaning                                                                | Output     |
| ------------- | ---------------------------------------------------------------------- | ---------- |
| `confirmed`   | The device did it                                                      | **Done**   |
| `sent`        | Sent. This device does not confirm                                     | **Done**   |
| `unconfirmed` | No confirmation in time. **It may have happened or not**               | **Failed** |
| `rejected`    | The device refused                                                     | **Failed** |
| `unreachable` | Not reached, nothing was done                                          | **Failed** |
| `refused`     | Attraccess did not send it, for example because a value is not allowed | **Failed** |

With several parts the worst result counts, and `parts` has the result of each.

### After a failure

With **Use failure output** or **Log and continue** the result holds what is known (`available`, `outcome`, `reason`), and `flowError.message` the error text. `flowError.kind` is `transport-dispatch` (not reached), `acknowledgement-timeout` (no confirmation or time over), `controller-rejection` (refused) or `node-failure`.

## Examples

See the [recipes](flows/recipes.md) and [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device). Two more:

**Message when a device is offline:** **Device health changed**, **Becomes one of** **Not reachable** → **Control device** with your chat and the text `{{device.deviceName}} is offline since {{device.since}}`.

**Open the door only when the machine stands still:** **Door unlocked** → **Read device state** of the "Running" input, name `machine` → **If** `machine.value` is equal to `false` → **True** → **Control device**: unlock. Connect **Unavailable** to an [**Error**](flows/node-types.md#error) node, so the door stays locked when nobody knows. This is a convenience, not a safety function.
