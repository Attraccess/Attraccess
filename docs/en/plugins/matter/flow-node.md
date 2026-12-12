# Matter: Flow Nodes

<!-- llms-description: The six Matter flow nodes: control a device, start a flow from a lock event, a value or a health change, read a value (such as an energy counter for billing) and wait for one. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The Matter plugin adds six nodes to [flows](flows/overview.md). They work in resource flows and in
[global flows](flows/global-flows.md):

| Node                                                          | Kind    | What it does                                                                       |
| ------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------- |
| [Matter control](#matter-control)                             | action  | Sends a command to one or more parts of a device                                   |
| [Matter state changed](#matter-state-changed)                 | trigger | Starts a flow when a value changes, reaches a state or crosses a limit             |
| [Matter event](#matter-event)                                 | trigger | Starts a flow when a door lock sends an event, such as an alarm                    |
| [Matter device health changed](#matter-device-health-changed) | trigger | Starts a flow when a device becomes unreachable, reachable again, stale or faulted |
| [Matter read state](#matter-read-state)                       | action  | Reads a value, for example an energy counter for billing                           |
| [Matter wait for state](#matter-wait-for-state)               | action  | Waits until a value meets a condition                                              |

See the [examples](#examples) for a metered and billed session, a running and an idle machine, and a notice about an
unreachable device.

## Matter control

The **Matter control** node sends one command to a Matter device and continues on what the device did. Use it, for
example, to switch on a machine's extraction fan when a usage starts, to close a valve at the end of the day or to unlock
a door.

### Settings

You set the node up from top to bottom. Each choice narrows the next:

| Setting        | What you choose                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Device**     | A device in the fabric. While the sidecar is unreachable, the list is empty and says so.                                                                 |
| **Parts**      | One or more parts of the device, such as the sockets of a power strip. Every selected part gets the command.                                             |
| **Command**    | A command that **every** selected part offers, named by profile and command (such as "Switch (On/Off): On"). Parts that are unreachable now still count. |
| Arguments      | The command's arguments, if it has any: the same fields, ranges and choices as on the [device page](plugins/matter/admin-ui.md#controls).                |
| **On failure** | What happens when the node itself fails: **Fail flow** (default), **Use failure output** or **Log and continue**.                                        |

The node shows the device, the parts and the command on the canvas.

> [!WARNING]
> Switches, lights and other actuators are convenience controls, **not a safety function**: a flow must never be what
> keeps a person or a machine safe. A lock command grants access to a door: check who can trigger the flow, and its
> conditions. The node itself does not repeat this.

The flow cannot be saved while the device, a part or the command is missing. It also reports a device that left the
fabric, a part that no longer exists and a part that no longer offers the command. While the sidecar is unreachable,
the saved choice stands.

### Outputs

| Output        | When                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **confirmed** | The device reported the requested state                                                                                                                                                                                               |
| **rejected**  | The device refused the command, or it reported a different state                                                                                                                                                                      |
| **uncertain** | No clear answer: the device may or may not have acted. This includes a device still on its way at the end of the confirmation window, such as a valve that still reports that it is moving                                            |
| **refused**   | The command was not sent: Attraccess refused it, for example because the device is unreachable, a lock is jammed (reason `device_faulted`) or requires a PIN, or it could not be sent (the sidecar is down, no session to the device) |
| **failure**   | The node itself failed and **On failure** is **Use failure output**                                                                                                                                                                   |

With several parts, the node continues on the **worst** outcome: refused, then rejected, then uncertain. It continues
on confirmed only when every part confirmed. The parts are controlled at the same time.

The outcomes are those of a [direct command](plugins/matter/data-model.md#phases-and-results), and so are the waits: a
lock may take up to 30 seconds to answer.

### Never sent twice

A command is **never repeated**: not on a timeout, a lost connection, a restart or a retry of the flow run. The
command ID comes from the flow run, the node and the part, so a run that is retried does not send the command again. A
node that runs twice within the same flow run gets the same command ID for each part and so sends the command only
once.
Design the flow so that an **uncertain** outcome is handled, for example by notifying someone.

### Payload

The node adds a `matter` object to the payload and passes everything else on:

```json
{
  "matter": {
    "outcome": "confirmed",
    "command": "onOff.on",
    "nodeId": "12",
    "endpoints": [{ "endpointId": 1, "commandId": "…", "outcome": "confirmed", "result": "confirmed", "reason": null }]
  }
}
```

`result` is the command's result (see [Phases and results](plugins/matter/data-model.md#phases-and-results)), `reason`
the refusal reason of a refused part, or `unexpected_error` when a part failed unexpectedly: that part is refused when
its command was never sent, and otherwise takes its command's result (uncertain while it has none). All parts of one run share one correlation ID, derived from the flow run, and the
command's audit entries carry the flow run and the node (`flowRunId`, `flowNodeId`), so the commands of a run can be
found together.

## Settings every other node shares

The nodes below work with one value, event or state of one device. From top to bottom:

| Setting    | What you choose                                                                                                                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Device** | A device in the fabric, from the same list as in **Matter control**                                                                                                                                                                    |
| **Part**   | One part of the device. Only parts that offer something for the node are listed, by their label or what they are. The only part with values of its own is preselected. **Whole device (0)** offers what concerns the device as a whole |
| **Value**  | A value the part offers, as "Profile: Value" with its unit, such as "Energy: Energy imported (kWh)": the values of the [profiles](plugins/matter/profiles.md)                                                                          |

A bridged device is a part of its bridge, and its **Reachable** value can be watched on its own. Nobody ever has to know
a cluster or attribute ID.

A node refers to its device by the Matter node ID and the endpoint number. It never moves to another device or part by
itself: after a factory reset or a new commissioning the device has a new node ID, so select it again.

The flow cannot be saved while a setting is missing or invalid, when the device has left the fabric, when the part no
longer exists, or when the part no longer offers the value or event. While the sidecar is unreachable, the saved choice
stands.

## Matter state changed

Starts a flow when a value changes.

| Setting                                                       | Meaning                                                                                                                                  |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Start when**: **Any change**                                | Every new value. For numbers, **Minimum change** (default 0) ignores smaller changes, measured from the value that last started the flow |
| **Start when**: **Becomes**                                   | For on/off and choice values: the value becomes the selected one                                                                         |
| **Start when**: **Rises above limit** / **Falls below limit** | For numbers: the value crosses **Limit**, in the unit shown. A value equal to the limit is neither above nor below                       |
| **Hysteresis**                                                | How far the value must go back past the limit before the flow can start again (default 0)                                                |
| **Also check the current value after (re)connecting**         | Off by default. See [What counts as a change](#what-counts-as-a-change)                                                                  |

The flow starts **once per crossing**. With a limit of 100 W and a hysteresis of 10 W, **Rises above limit** starts at 101 W and
can start again only after the power was at 90 W or less. Without a hysteresis, a value that hovers around the limit can
start the flow often.

### What counts as a change

Only a change Attraccess saw happen:

- The **first known value** is the baseline and starts nothing: after Attraccess or the plugin starts, after the node is
  added or its settings change, and after the flow is switched on again. A newly saved or enabled node is noticed within
  a few seconds (at most about ten).
- A value that arrives because the connection to the device or the sidecar was renewed updates the baseline and starts
  nothing.
- An unknown, stale or invalid value is ignored. It is never treated as 0 and never as a crossing.
- A part of a bridge that the bridge itself cannot reach has no usable value. The first value after it is reachable again
  is the baseline.
- A value that Attraccess reads from the device counts like one the device reports, so a change is not lost when a
  **Matter read state** node sees it first.

Turn on **Also check the current value after (re)connecting** to also start the flow once when the first value after a
start or reconnect meets the condition and the node did not know that already. The output then says
`"observation": "current"`. Because the node's memory does not survive a restart, **a restart of Attraccess while the
condition holds starts the flow once more**. With **Any change**, this only applies to a value that differs from an
earlier known one, so not after a restart.

> [!WARNING]
> Do not let **Any change** start a flow that reads the same value with **Matter read state** and **Device, now**. The
> reading is usually a little different, counts as the next change and starts the flow again, without end. Set a
> **Minimum change**, use a limit, or use the value the trigger already passes on.

When a flow does not keep up, at most 1,000 unfinished runs per node are kept. Further starts are dropped, with a warning
in the server log, until half of them have finished.

## Matter event

Starts a flow when a door lock sends an event. Other devices send no events that can start a flow; the node says so.

| Setting                                             | Meaning                                                                                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Event**                                           | **Alarm**, **Door state changed**, **Locked or unlocked**, **Operation failed** or **Lock user changed**                                                     |
| **Which alarm** (or door state, operation, error)   | **Any** by default. **Lock user changed** has no such filter                                                                                                 |
| **Also start for events missed while disconnected** | Off by default. On: also starts once for every event that happened while Attraccess was disconnected, possibly much later, with `"observation": "recovered"` |

Every event starts the flow at most once, also when the lock sends it again. Events from before Attraccess first watched
the lock never start a flow.

## Matter device health changed

Starts a flow when the health of a device changes: on **Any change**, or when it **becomes one of** the states you select
(**Reachable**, **Sleeping**, **Stale**, **Unreachable**, **Faulted**).

It starts on a change between two known states. "Unknown" never starts a flow and is skipped when comparing. Nothing
starts when the sidecar is disconnected or when the device is removed through Attraccess. When the health turns out to
be different after the sidecar is connected again, the flow starts once, with the state from before as `previousState`.

## Matter read state

Reads one value and passes it on.

| Setting        | Meaning                                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Read from**  | **Device, now** (default) or **Last reported value**                                                                  |
| **On failure** | What happens when the node itself fails, for example because the device has left the fabric: as in **Matter control** |

- **Device, now** asks the device for this value and waits for at most 5 seconds. Without an answer the node continues on
  **unavailable**. It **never** passes on an older value instead. Use it for billing.
- **Last reported value** takes what Attraccess already knows. If that is unknown or stale, the node continues on
  **unavailable**. Battery devices that sleep cannot answer **Device, now**; use this setting for them, but not for
  billing.

A value that Attraccess computes itself, such as the device's health or a lock's condition, has no **Read from** setting.
Any number of flows can read the same device at once. A part that its bridge cannot reach has no usable value, with the
reason `device_unreachable`, also when the bridge still answers with the last one.

With **Log and continue**, a **Matter read state** or **Matter wait for state** node that fails itself continues on
**output** without a value: `matter.available` is false, `matter.value` is `null` and `flowError.message` says why. Do not
use it for billing.

| Output          | When                                                                |
| --------------- | ------------------------------------------------------------------- |
| **output**      | The value is known                                                  |
| **unavailable** | No usable value; `matter.reason` says why                           |
| **failure**     | The node itself failed and **On failure** is **Use failure output** |

## Matter wait for state

Waits until a value meets a condition, then continues.

| Setting        | Meaning                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| **Condition**  | Numbers: above, below or equal to a value. Others: equal to a choice. Dates and texts cannot be waited for |
| **Timeout**    | From 1 second to 24 hours, 30 seconds by default                                                           |
| **On failure** | What happens when the node itself fails                                                                    |

| Output       | When                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **output**   | The value met the condition: at once when it already does and is not stale, otherwise with the first report that does. After an outage of the sidecar, the value is read again first |
| **timeout**  | It did not in time, also when the device was offline the whole time                                                                                                                  |
| **detached** | The device has left the fabric, or the part or value no longer exists, before or during the wait                                                                                     |
| **failure**  | The node itself failed and **On failure** is **Use failure output**                                                                                                                  |

> [!IMPORTANT]
> A wait holds up whatever started the flow. In a flow that starts or ends a session or opens a door, that action waits
> too. In a metering branch, reading and waiting count against the branch's timeout (30 seconds by default).

Waits are held in memory. A restart of Attraccess ends them without continuing; stopping or disabling the plugin ends the
run with the error that the wait was cancelled.

## Output of these nodes

Every node passes the payload on and sets one `matter` object, which replaces an earlier one. Use it in later nodes, for
example as `{{matter.value}}`.

**State changed**, **read** and **wait**:

```json
{
  "matter": {
    "available": true,
    "value": 12.345678,
    "unit": "kWh",
    "capability": "electricalEnergy.importedCumulative",
    "nodeId": "12",
    "endpointId": 1,
    "deviceName": "Plug workshop",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "freshness": "fresh",
    "stale": false,
    "quality": "good",
    "source": "device_read",
    "reason": null,
    "lastKnown": null
  }
}
```

| Field        | Meaning                                                                                                                                                                          |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `available`  | Whether there is a usable value                                                                                                                                                  |
| `value`      | A number in `unit`, true or false, or a stable key such as `locked`. **`null` whenever `available` is false, never 0**                                                           |
| `unit`       | The unit code, such as `kWh`, `W` or `Cel`, or `null`                                                                                                                            |
| `observedAt` | When the value was observed, by the sidecar's clock                                                                                                                              |
| `source`     | `device_read` (read from the device), `subscription` (reported by it) or `derived` (computed by Attraccess)                                                                      |
| `reason`     | Why there is no value: `not_reported`, `null_from_device`, `malformed`, `out_of_range`, `unsupported_feature`, `stale`, `device_unreachable`, `timeout` or `sidecar_unavailable` |
| `lastKnown`  | When there is no value but an older one is known: `{ "value": …, "observedAt": … }`                                                                                              |

- **Matter state changed** adds `previousValue` (for **Any change** the value the change is measured from) and
  `observation`: `live` or `current`.
- **Matter wait for state** adds `outcome`: `matched`, `timeout` or `detached`. For the last two, `available` is false.

**Matter event**: `data` holds the event's fields with readable names. PINs and other credentials are never part of it.

```json
{
  "matter": {
    "eventId": "event:1:30:4711",
    "event": "doorLock.lockOperation",
    "nodeId": "30",
    "endpointId": 1,
    "deviceName": "Front door",
    "observedAt": "2026-12-12T14:00:00.000Z",
    "observation": "live",
    "data": { "operationType": "unlock", "operationSource": "keypad", "userIndex": 4, "fabricIndex": null }
  }
}
```

| Event                         | Fields of `data`                                                           |
| ----------------------------- | -------------------------------------------------------------------------- |
| `doorLock.alarm`              | `alarm`                                                                    |
| `doorLock.doorStateChange`    | `doorState`                                                                |
| `doorLock.lockOperation`      | `operationType`, `operationSource`, `userIndex`, `fabricIndex`             |
| `doorLock.lockOperationError` | the same, and `operationError`                                             |
| `doorLock.lockUserChange`     | `dataType`, `dataOperation`, `operationSource`, `userIndex`, `fabricIndex` |

**Matter device health changed**:

```json
{
  "matter": {
    "nodeId": "12",
    "deviceName": "Plug workshop",
    "state": "unreachable",
    "previousState": "reachable",
    "reason": "subscription_lost",
    "fault": null,
    "since": "2026-12-12T14:00:00.000Z",
    "lastContactAt": "2026-12-12T13:58:30.000Z"
  }
}
```

## Examples

### Bill a session from an energy counter

A device with a lifetime energy counter ("Energy imported") can be the source of a
[meter](flows/energy-metering.md). In the flow of the resource, connect two branches:

```
Metering start      → Matter read state → Metering ready   (Baseline value: {{matter.value}})
Metering collection → Matter read state → Report meter     (mode total, value: {{matter.value}})
```

1. In both **Matter read state** nodes, select the device, its part and "Energy: Energy imported (kWh)", and keep **Read from** on
   **Device, now**.
2. Select the same meter in all four metering nodes. The values are in kWh: set the meter's price per kWh. No conversion
   is needed.
3. Leave **Observed at** empty. The sidecar's clock can differ from that of Attraccess, and a reading from the future is
   refused.

When the device does not answer, the read continues on **unavailable**. Leave that output unconnected: the metering
step then gets no reading and fails. At the start, the session does not begin. At the end, the session finishes and
the meter's charge stays **pending**. Because a later reading of the counter could include other use, a pending charge
cannot be collected afterwards; it can only be waived.

### Tell a running machine from an idle one

Two **Matter state changed** nodes on the plug's "Active power":

- **Rises above limit** 100 W with a hysteresis of 20 W → for example **Matter control**: extraction on
- **Falls below limit** 20 W with a hysteresis of 20 W → extraction off

Choose the limits between the power the machine draws when idle and when it works.

### Notify when a device is unreachable

**Matter device health changed** with **becomes one of**: **Unreachable** → a node that notifies, for example with the
text `{{matter.deviceName}} has been unreachable since {{matter.since}}`.

## Permissions

The Matter nodes need no Matter permission. They run as the system: whoever may edit the flow decides what they do, under the
[flow permissions](flows/overview.md). Those are `resources.update`, as for the WAGO plugin: a user with it sees every
Matter device of the fabric in the nodes' settings, can read their values, can see in a flow's runs who or what
operated a lock (the source and the user's number in the lock) and can control any of them, door locks included, without
a Matter key (see [Matter: Permissions](plugins/matter/permissions.md)). There is no confirmation step, so Unlock and Unbolt run without asking. Keep
this in mind for flows that lock or unlock a door (see [Matter: Door Locks](plugins/matter/door-locks.md)).

The nodes are also what links a Matter device to a resource: the resource's [Matter devices tile](plugins/matter/overview.md#on-the-resource-page)
lists the devices its flows name in any of the six nodes. The plugin finds those nodes, and starts flows, with the host
permission `TRIGGER_FLOWS`, which an administrator approves when updating to version 0.5.3 or later.
