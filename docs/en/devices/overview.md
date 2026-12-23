# Devices

<!-- llms-description: What a device is in Attraccess (parts, states, events, actions, health), where devices come from, the Devices page, the Devices tile of a resource and the permissions. -->

A **device** is anything outside Attraccess that a flow can read or switch: a plug, a lock, a light, a meter, a PC, a controller or your own box with an HTTP interface or on an MQTT server. All devices are in one list, and all of them are used in [flows](flows/overview.md) with the same six [device nodes](flows/device-nodes.md).

> [!WARNING]
> Devices and flows are for operation and convenience. They are **not a safety function**: never use them as an emergency stop, as personnel protection or instead of a safety circuit.

## Where devices come from

| Comes from      | Devices                                                                                                                                            | Added with                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **HTTP device** | Web services and devices with a web interface. See [HTTP Devices](devices/http-devices.md)                                                         | **Add device**              |
| **MQTT device** | Devices on one of your MQTT servers, for example Tasmota plugs, Zigbee2MQTT sensors or ESPHome boards. See [MQTT Devices](devices/mqtt-devices.md) | **Add device**              |
| **Companion**   | PCs that run the [Companion app](devices/companion.md)                                                                                             | **Devices** → **Companion** |
| **Shelly**      | Shelly plugs, switches, lights, covers, meters and inputs. See [Shelly](plugins/shelly/overview.md)                                                | **Add device**              |
| **Matter**      | Matter devices and the devices behind a Matter bridge. See [Matter](plugins/matter/overview.md)                                                    | **Add device**              |
| **WAGO**        | WAGO CC100 controllers. See [WAGO](plugins/wago/overview.md)                                                                                       | **Add device**              |
| **CESentry**    | CESentry locks                                                                                                                                     | **Add device**              |
| Other plugins   | Whatever the plugin offers. See [Devices of a Plugin](plugins/plugin-devices.md)                                                                   | **Add device**              |

Every device of a plugin is added, viewed, tested and edited on the same pages of Attraccess as HTTP and MQTT devices. Plugins have no sidebar item or device page of their own for this. What concerns a plugin as a whole, such as the Matter connection or the default MQTT server of WAGO, is a section of its own under **Settings**.

An MQTT server is not a device. It is the way to reach devices: set it up once under [MQTT Servers](devices/mqtt/server-setup.md) and use it for as many devices as you like.

## Pictures of devices

Every device has a small picture next to its name: in the list, on its page, in the **Devices** tile of a resource, on the devices a search found and in the device picker of a flow node. Attraccess shows the first of these that it has:

1. **Your own picture**, uploaded for this device.
2. The **product picture**: MQTT devices from Zigbee2MQTT get the picture of their model from [zigbee2mqtt.io](https://www.zigbee2mqtt.io), the WAGO CC100 controller has its picture built in, and plugins can bring their own.
3. The **logo** of the brand or project: Shelly, Tasmota, ESPHome or Zigbee2MQTT.
4. A neutral device icon. Matter devices, HTTP devices, Companion PCs, CESentry locks and devices that Attraccess does not recognize show it.

**Your own picture:** open the device → **Settings** → card **Picture** → **Upload picture** (JPEG, PNG or WebP). It applies to this device only. **Replace picture** exchanges it, **Remove picture** goes back to the product picture, the logo or the icon. Deleting the device also deletes your picture, at the latest about a minute later.

**What is recognized:** Attraccess reads this from the [announcement](devices/mqtt-devices.md#find-devices) of a device, and the templates for Tasmota, ESPHome and Zigbee2MQTT set the logo. It guesses nothing from names or topics. MQTT devices that you added from a search before are looked up again when their MQTT server is connected; if your topic prefix is not `homeassistant`, one search with your prefix does it.

**Downloads from zigbee2mqtt.io:** Attraccess loads each model once, keeps the picture and serves it itself, so your browser never talks to that site and stored pictures also work without internet. The site sees the IP address of your server and the models it is asked for, including those of devices that were only found in a search. Switch this off under **Settings** → **General** → **Device pictures** → **Download product pictures** (permission **Manage System Settings**). Nothing is requested then; pictures that are already there stay.

A picture that is not there yet is fetched in the background and appears by itself. The logos and product pictures belong to their owners.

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

The table shows every device with its status, some current values and the flows that use it. You can search, sort, and filter by **Comes from** and **Status**. A link such as `/devices?provider=shelly` opens the list with the filter for one source already set.

- **Add device** opens a list with **one entry for every kind of device**: **HTTP device**, **MQTT device**, **Matter device**, **Shelly**, **WAGO CC100 controller**, **CESentry lock** and what other installed plugins offer, each with a short description. You can search it. Choose one and the page of that kind opens (`/devices/new/<kind>`); it decides how the device is added. An **MQTT device** shows what was found on your MQTT servers first. **Shelly** shows the Shellys found on your network first, then **Enter an address** and **Set up a new Shelly over Bluetooth**. A kind you may not use is not listed (Matter, for example, asks for its own permission to add a device). See [HTTP Devices](devices/http-devices.md), [MQTT Devices](devices/mqtt-devices.md) and the page of the plugin.
- The ⋮ menu of a row has **Open** (the [device page](#the-device-page)), **Edit** (its **Settings** tab) and, for devices that can be deleted, **Delete**, which asks first.

If the notice **Not all devices can be shown** appears, at least one source of devices does not work now. **Open the settings** takes you to the settings of that plugin:

| Notice                                  | Meaning                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| … is not ready.                         | The plugin has started but cannot work yet, for example because the Matter sidecar is not connected              |
| … does not answer.                      | The plugin did not give its list of devices in time                                                              |
| … is missing, disabled or not licensed. | Flows use devices of a plugin that is not running. These flows cannot read or switch those devices until it runs |

## The device page

A device has one page, whatever it comes from: `/devices/<source>/<device>/<tab>`. Its header shows the name, the source and the **Status**, and **Delete** for devices that can be deleted. A notice with **Take a look** appears when the device needs attention, for example because of a low battery. The page has these tabs:

| Tab              | Content                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**     | **Current values** (marked **Live** while they arrive by themselves) with **Read now**, **Test actions** and the **Events** seen while the page is open. One block per part                                                                                                                                                                  |
| **Settings**     | The cards of the device, each with its own **Save**: **General** with the name for most devices, then the cards the plugin adds. HTTP and MQTT devices show their form there: **General** (the name) and the cards of their kind, with one **Save**. Every device also has the card **Picture**; a picture is saved as soon as you choose it |
| **Flows**        | Every flow that uses the device, with a link to the node                                                                                                                                                                                                                                                                                     |
| _Title · Source_ | Tabs of the plugin, for example **Firmware · Shelly**. They appear only while the plugin is running and the device exists                                                                                                                                                                                                                    |

- **Current values** change on the page by themselves, as the device reports them. **Read now** asks the device itself and shows what it answers; a value that cannot be read stays **Not available**.
- **Test actions** run an action **once on the real device**. Make sure nobody is in danger. Arguments, if the action has any, are entered next to it. The result says whether the device confirmed the action, rejected it, was not reachable and so on, with the time it took. An action that its plugin marks as needing a confirmation, such as unlocking a Matter door lock, first asks for one with the name of the device; Attraccess also refuses such a run on its own when it was not confirmed. Actions of HTTP and MQTT devices do not ask. Flows are not asked: only your test is.
- **Events** lists the last events that arrive while the page is open. It does not keep a history.
- The **name** can be changed under **Settings** (in **General**) when the source allows it. Otherwise the page says **This device cannot be renamed here.** **Delete** removes the device from Attraccess and, depending on the plugin, from the plugin too. Attraccess names the flows that use it first.
- When the device or its plugin is gone, the page says so and offers only what is left: the flows that still refer to it.

You need **Manage Resources** (`resources.update`) for all of this. Plugins can add further permissions for their own parts, for example to add a device.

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

Everything about devices needs **Manage Resources** (`resources.update`): the Devices page, adding, renaming, deleting and testing devices, and using them in flows. Plugins can ask for more for their own parts, as Matter does for adding, renaming and deleting a device, and CESentry for renaming and deleting one. The tile on the resource page also needs access to the resource.

> [!WARNING]
> Whoever may edit flows can use **every** device in them, door locks included, even without the permissions of the plugin the device comes from. A flow runs without asking again: an "Unlock" in a flow unlocks the door. Give `resources.update` only to people you trust with that, and check who can start a flow that opens something.

## Several API instances

Only one Attraccess instance per source of devices starts flows from device changes and events, so a change starts a flow once and not once per instance. If that instance stops, another one takes over within a few seconds. It starts with the values of that moment: what changed in between starts nothing.

Two things still need a single API instance: [Companion PCs](devices/companion.md) are connected to one instance only, and an MQTT server with a fixed client ID accepts only one connection with that ID. Run one instance when you use them.

## See Also

- [HTTP Devices](devices/http-devices.md) -- Web services and devices with a web interface
- [MQTT Devices](devices/mqtt-devices.md) -- Devices on your MQTT servers
- [Devices from Plugins](plugins/plugin-devices.md) -- How plugins add their devices to these pages
- [Device Nodes](flows/device-nodes.md) -- Use devices in flows
- [Meters](flows/energy-metering.md) -- Bill consumption from a device's counter
- [Companion PCs](devices/companion.md) -- Lock and watch PCs
