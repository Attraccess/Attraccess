# Matter: Devices in Flows

<!-- llms-description: Use Matter devices in flows: switch a machine, read values, react to a door lock, bill energy, and what happens when a device does not answer. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

In a [flow](flows/overview.md), a Matter device works like every other device: it can start the flow, give a value or be switched. This page explains what is special about Matter. The nodes themselves are described under [Device Nodes](flows/device-nodes.md).

```mermaid
flowchart LR
  accTitle: Switching on a machine when a session starts
  start[Somebody starts the machine] --> control[Control device: plug on]
  control -->|Done| run[The session begins]
  control -->|Failed| msg[Tell somebody]
```

## Switch a machine with a plug

1. Open the machine and its **Flows**.
2. Add **Control device** after the node for the start of the session.
3. Choose the plug, the part (the socket) and **On**.
4. Do the same with **Off** after the node for the end of the session.
5. Save the flow and start the machine once to see that it works.

A device with several sockets has one **part** for each. **Whole device** holds what belongs to all of them, such as the battery.

## Controlling a device

- The node is **Done** when the device reports that it has switched. A door lock can take up to 30 seconds.
- Without a clear answer the node has **Failed**, although the device **may have switched**. Connect **Failed**, for example to a notification.
- Attraccess never sends a command twice by itself. Only [after an interruption](devices/overview.md#after-an-interruption) it restores what flows set last.

> [!WARNING]
> **On failure** is set to **Fail flow** at first. If the device can't be reached, no session begins, and a running session **is not ended**. See [When a node fails](flows/device-nodes.md#when-a-node-fails).

> [!WARNING]
> Matter devices are **not a safety function**: the safety of people and machines must never depend on a flow. A flow also **unlocks doors without asking again**. Check who may start and edit it.

## Reading a value

Under **Read from** you choose how fresh the value has to be:

| Choice               | Use it for                                                                        |
| -------------------- | --------------------------------------------------------------------------------- |
| **Device, now**      | Billing, and everything that has to be exact. The device is asked at that moment. |
| **Last known value** | Battery devices that sleep and can't answer at once. Never use it for billing.    |

**To bill the energy of a session**, use the value **Energy: Energy imported** (in kWh) with **Device, now** and follow [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device).

## Events of a lock

Door locks can start a flow with the node [**Device event**](flows/device-nodes.md#device-event), for example when somebody unlocks the door at the keypad. The values are in `device.data`:

| Event                  | Values in `device.data`                                                    |
| ---------------------- | -------------------------------------------------------------------------- |
| **Alarm**              | `alarm`                                                                    |
| **Door state changed** | `doorState`                                                                |
| **Locked or unlocked** | `operationType`, `operationSource`, `userIndex`, `fabricIndex`             |
| **Operation failed**   | the same, and `operationError`                                             |
| **Lock user changed**  | `dataType`, `dataOperation`, `operationSource`, `userIndex`, `fabricIndex` |

`{{device.data.operationSource}}` is `keypad`, for example, when somebody used the keypad. A PIN is never part of an event.

A lock keeps its events for a while. With **Also start for events missed while disconnected**, the flow also runs for what happened while Attraccess was not connected, just later.

## When it does not work

- **The device was reset or added again**: choose it again in every node. For Attraccess it is a new device.
- **The sidecar is not connected**: no Matter device can be read or switched, and none starts a flow. See [If the sidecar is not connected](plugins/matter/admin-ui.md#if-the-sidecar-is-not-connected).
- **A device behind a bridge is missing or unavailable**: it is a part of the bridge. Check the bridge and its app.
- **A lock refuses to unlock**: it is jammed, or it [needs a PIN](plugins/matter/door-locks.md).

You need the permission **Update Resources** to edit flows. It is enough to use every Matter device, including door locks (see [Permissions](plugins/matter/permissions.md)).
