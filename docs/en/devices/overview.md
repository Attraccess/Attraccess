# Devices

<!-- llms-description: What a device is in Attraccess (parts, states, events, actions, health), where devices come from, the Devices page, the Devices tile of a resource and the permissions. -->

A **device** is anything outside Attraccess that a flow can read or switch: a plug, a lock, a light, a meter, a PC, a controller or your own box with an HTTP or MQTT interface. All devices are in one list, and all of them are used in [flows](flows/overview.md) with the same six [device nodes](flows/device-nodes.md).

> [!WARNING]
> Devices and flows are for operation and convenience. They are **not a safety function**: never use them as an emergency stop, as personnel protection or instead of a safety circuit.

## Where devices come from

| Comes from    | Devices                                                                                                                                                                       | Set up in                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| **HTTP/MQTT** | Devices you define yourself, for example Tasmota plugs, Zigbee2MQTT sensors, ESPHome boards or any web interface. See [Self-Defined Devices](devices/self-defined-devices.md) | Devices page                  |
| **Companion** | PCs that run the [Companion app](devices/companion.md)                                                                                                                        | **Devices** → **Companion**   |
| **Shelly**    | Shelly plugs, switches, lights, covers, meters and inputs. See [Shelly](plugins/shelly/overview.md)                                                                           | The Shelly page of the plugin |
| **Matter**    | Matter devices and the devices behind a Matter bridge. See [Matter](plugins/matter/overview.md)                                                                               | The Matter page of the plugin |
| **WAGO**      | WAGO CC100 controllers. See [WAGO](plugins/wago/overview.md)                                                                                                                  | The WAGO page of the plugin   |
| Other plugins | Whatever the plugin offers. See [Devices of a Plugin](plugins/plugin-devices.md)                                                                                              | The page of the plugin        |

An MQTT server is not a device. It is the way to reach devices: set it up once under [MQTT Servers](devices/mqtt/server-setup.md) and use it for as many devices as you like.

## Terms

| Term       | Meaning                                                                                                                                                                                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Part**   | Something in the device that works on its own, such as one socket of a power strip or one channel of a controller. A device with only one part does not show it                                                                                                              |
| **State**  | A value the device has now: on or off, 12.5 W, locked, 21 °C. A **counter** is a number that only grows, such as an energy meter                                                                                                                                             |
| **Event**  | Something that happens once: a button press, a lock alarm, a message, a connected USB device                                                                                                                                                                                 |
| **Action** | Something the device can do: turn on, unlock, move to 50 %. An action can ask for values, such as a brightness                                                                                                                                                               |
| **Health** | Whether the device can be reached and works: **Reachable**, **Asleep** (it saves power and reports rarely; this is fine), **Outdated** (not heard for too long), **Not reachable**, **Fault** (it answers, but something is wrong), **Unknown** (Attraccess cannot tell yet) |

### "Not available" is never 0 or off

When Attraccess has no current value of a state, it shows **Not available** with the reason and, if there is one, the last known value with its time. A flow gets `available: false` and an empty value (`null`). Attraccess **never** turns a missing value into 0, "off" or "closed", and never takes the old value for the current one. A missing value also never starts a flow.

## The Devices page

Open **Devices** → **All devices** in the sidebar. You need the permission **Manage Resources** (`resources.update`).

The table shows every device with its status, some current values and the flows that use it. You can search, sort, and filter by **Comes from** and **Status**.

- **New device** defines a device of your own. **Find devices** looks on an MQTT server for devices that announce themselves. See [Self-Defined Devices](devices/self-defined-devices.md).
- **Open** shows one device: all its states with their current values, its events, its actions, and every flow that uses it (with a link to the node).
- **Edit** and **Delete** are there for devices you defined yourself. Every other device has **Go to …**, which opens the page where it is set up. Here you only see what it offers to flows.

If the notice **Not all devices can be shown** appears, at least one source of devices does not work now:

| Notice                                  | Meaning                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| … is not ready.                         | The plugin has started but cannot work yet, for example because the Matter sidecar is not connected              |
| … does not answer.                      | The plugin did not give its list of devices in time                                                              |
| … is missing, disabled or not licensed. | Flows use devices of a plugin that is not running. These flows cannot read or switch those devices until it runs |

### When a device is deleted

Before you delete a device that is used in flows, Attraccess lists these flows. You can still delete it. The nodes then keep their settings and show an error, a trigger of the deleted device starts nothing, and a node that reads or switches it fails. The same happens when a plugin loses the device, or when the plugin is removed, disabled or without a license. When the same device is back, the nodes work again without any change.

## Devices on the resource page

A resource has no list of devices of its own: the devices in its [flows](flows/overview.md#flows-of-a-resource) are its devices. People with **Manage Resources** see them in the **Devices** tile in the region **Running this machine** of the [detail page](resources/resource-details.md).

- The tile says **All reachable**, how many devices are not reachable, or how many problems there are.
- Opened, it lists every device with its status, the values the flows use, what needs attention, and the flows that use it.
- Devices that are not reachable, report a fault, need attention (for example a low battery or a rejected password) or no longer exist also appear under **Needs attention**, with a button to the device or the flow.
- Flows that are switched off count too. Devices that are used only in [global flows](flows/global-flows.md) are not shown.
- Without a device in its flows, the resource has no such tile.

## Who can do what

Everything about devices needs **Manage Resources** (`resources.update`): the Devices page, defining and testing devices, and using them in flows. The tile on the resource page also needs access to the resource.

> [!WARNING]
> Whoever may edit flows can use **every** device in them, door locks included, even without the permissions of the plugin the device comes from. A flow runs without asking again: an "Unlock" in a flow unlocks the door. Give `resources.update` only to people you trust with that, and check who can start a flow that opens something.

## Several API instances

Only one Attraccess instance per source of devices starts flows from device changes and events, so a change starts a flow once and not once per instance. If that instance stops, another one takes over within a few seconds. It starts with the values of that moment: what changed in between starts nothing.

Two things still need a single API instance: [Companion PCs](devices/companion.md) are connected to one instance only, and an MQTT server with a fixed client ID accepts only one connection with that ID. Run one instance when you use them.

## See Also

- [Self-Defined Devices](devices/self-defined-devices.md) -- Your own HTTP and MQTT devices
- [Device Nodes](flows/device-nodes.md) -- Use devices in flows
- [Meters](flows/energy-metering.md) -- Bill consumption from a device's counter
- [Companion PCs](devices/companion.md) -- Lock and watch PCs
