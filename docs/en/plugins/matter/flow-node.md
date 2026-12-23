# Matter: Devices in Flows

<!-- llms-description: How Matter devices are used in flows: their parts, values, lock events and commands as devices, the fields of lock events, billing from an energy counter, sleeping devices and locks. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Every Matter device in the fabric is a [device](devices/overview.md) in Attraccess. You find it on the page **All devices** and use it in [flows](flows/overview.md) with the [device nodes](flows/device-nodes.md): start a flow from it, read a value, wait for it or control it. The settings, outputs and results of the nodes are described there. This page covers what is special about Matter.

## Parts, values and commands

- A **part** is an endpoint of the Matter device, for example one socket of a power strip. It is shown with its name, or what it is, and its number, such as "Left socket (1)". **Whole device (0)** has what concerns the device as a whole, for example the battery.
- The **states** are the values of the [profiles](plugins/matter/profiles.md), named "Profile: Value", for example "Energy: Energy imported" in kWh. You never need a cluster or attribute ID.
- The **actions** are the commands of the profiles, with the same arguments and limits as on the [device page](plugins/matter/admin-ui.md#controls). A command the device does not have is not offered.
- **Events** come from door locks only, see [below](#events-of-a-lock).
- A device behind a **bridge** is a part of the bridge. If the bridge cannot reach it, its values are not available, even when the bridge still answers with an old one.

Flows remember a device by its Matter node ID and a part by its endpoint number. After a factory reset or a new commissioning, the device has a new node ID. Select it again in the flow nodes.

## Reading values

- **Device, now** asks the device for the value. Use it for billing.
- **Battery devices that sleep cannot answer at once.** Use **Last known value** for them, but not for billing.
- Values that Attraccess works out itself, such as the health of the device or the condition of a lock, are always the last known ones.

## Controlling a device

- An action counts as **done** when the device reports the state you asked for. For a command that no value of the device shows, it is enough that the device accepted it.
- A door lock may take up to 30 seconds. Without a clear answer the action has failed, although the device **may have acted**. Connect the output **Failed**, for example to notify somebody.
- A command is **never sent twice**, not even after a timeout, a lost connection or a restart.
- While a device cannot be reached, a **Control device** node fails. With **On failure** set to **Fail flow** (the default, also for the devices picked in simple mode), the [flow stops with an error](flows/device-nodes.md#when-a-node-fails): in a flow for usage start, no session begins; in a flow for usage end, **the session is not ended** and keeps running; try again once the device is reachable. With the other two choices, the session begins or ends anyway, although the device was not switched. After a usage end, the device may still be on when it is reachable again.
- A jammed lock (reason `device_faulted`) and a lock that asks for a PIN (`pin_required`) refuse the command before anything is sent.
- The commands appear in the [history of the device](plugins/matter/data-model.md#actuation-history).

> [!WARNING]
> Switches, lights and other actuators are for convenience, **not a safety function**: people and machines must never depend on a flow for their safety. A lock command opens a door, and **a flow unlocks without asking again**. Check who can start and edit the flow.

## Events of a lock

The node [Device event](flows/device-nodes.md#device-event) offers these events of a door lock. Except for the last one, you can limit them, for example to one kind of alarm. The fields are under `device.data`:

| Event                  | Key                           | Fields in `device.data`                                                    |
| ---------------------- | ----------------------------- | -------------------------------------------------------------------------- |
| **Alarm**              | `doorLock.alarm`              | `alarm`                                                                    |
| **Door state changed** | `doorLock.doorStateChange`    | `doorState`                                                                |
| **Locked or unlocked** | `doorLock.lockOperation`      | `operationType`, `operationSource`, `userIndex`, `fabricIndex`             |
| **Operation failed**   | `doorLock.lockOperationError` | the same, and `operationError`                                             |
| **Lock user changed**  | `doorLock.lockUserChange`     | `dataType`, `dataOperation`, `operationSource`, `userIndex`, `fabricIndex` |

For example, `{{device.data.operationSource}}` is `keypad` when somebody used the keypad. PINs and other credentials are never part of an event.

Every event starts a flow at most once, also when the lock sends it again. A lock keeps its events for a while: the node can also start for events that happened while Attraccess was not connected.

## When the sidecar is not connected

Without the [sidecar](plugins/matter/operator.md), no Matter device can be read, switched or heard. Values are then not available, actions fail, and nothing starts a flow. When it is connected again, the first value of every device is a new starting point; see [After an interruption](flows/device-nodes.md#after-an-interruption).

## Bill a session from an energy counter

Use "Energy: Energy imported" as described in [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device). The value is in kWh, so set the price per kWh. Keep **Read from** on **Device, now**.

## Permissions

Using Matter devices in flows needs **Manage Resources** (`resources.update`) and **no Matter permission**. Whoever may edit flows sees every Matter device of the fabric, can read its values, can see who or what operated a lock (the source and the user's number in the lock), and can control every device, door locks included. See [Matter: Permissions](plugins/matter/permissions.md) and [Matter: Door Locks](plugins/matter/door-locks.md).
