# Devices

<!-- llms-description: What a device is in Attraccess, which kind of device to choose, how to add, test and delete devices, the Devices tile of a resource and the permissions. -->

A **device** is anything outside Attraccess that it can read or switch: a plug, a lock, a light, a meter, a PC. Add the device once, then a [flow](flows/overview.md) decides what happens with it, for example "somebody starts the laser: turn its plug on".

```mermaid
flowchart LR
  accTitle: Attraccess switches a device through a flow, and the device switches the machine
  session([Somebody starts<br/>the machine]) --> flow[Flow in Attraccess<br/>what should happen?]
  flow -->|"turn on"| device[Device<br/>for example a plug]
  device --> machine[Machine<br/>gets power]
```

It also works the other way round: the plug reports its power, and a flow notices that the machine is running.

> [!WARNING]
> Devices and flows are for operation and convenience. They are **not a safety function**: never use them as an emergency stop, to protect people or instead of a safety circuit.

## Which kind do I have?

```mermaid
flowchart LR
  accTitle: Which kind of device fits
  what{{What do you<br/>want to connect?}}
  what -->|"a Shelly"| shelly[Shelly]
  what -->|"Matter logo on the box"| matter[Matter device]
  what -->|"Zigbee2MQTT"| zigbee[Zigbee device]
  what -->|"Tasmota, ESPHome<br/>or other MQTT"| mqtt[MQTT device]
  what -->|"a WAGO CC100"| wago[WAGO CC100 controller]
  what -->|"a 3D printer"| printer[3D printer]
  what -->|"a Windows, Mac<br/>or Linux PC"| pc[Companion app]
  what -->|"an iPad"| ipad[Companion for iPad]
  what -->|"something else<br/>with a web interface"| http[HTTP device]
```

Each kind has its own page: [Shelly](plugins/shelly/overview.md), [Matter](plugins/matter/overview.md), [Zigbee2MQTT](plugins/zigbee2mqtt/overview.md), [MQTT devices](devices/mqtt-devices.md), [WAGO](plugins/wago/overview.md), [3D printers](plugins/printers/overview.md), [Companion app](devices/companion.md), [Companion for iPad](devices/companion-ipad.md), [HTTP devices](devices/http-devices.md). Other plugins can add more kinds.

## Add a device

![The window Add device with the kinds HTTP device, MQTT device, Companion PC, Matter device, Shelly, 3D printer and WAGO CC100 controller](../../_media/app/en/devices-kinds.webp)

1. Open **Devices** → **All devices** and press **Add device**.
2. Choose the kind. MQTT devices and Shellys that are found by themselves are offered first.
3. On the page of the new device, press **Run** at one of the **Test actions** and see whether the real device reacts.

Then use it: open the resource, go to its flows and add a [device node](flows/device-nodes.md).

A kind is missing in the list when its plugin does not run or when you lack its permission. For a PC, the page offers the [Companion app](devices/companion.md) for download; the PC appears by itself once the app is connected.

## The Devices page

![The Devices page: a table with two plugs, their status, current values and the flows that use them](../../_media/app/en/devices-list.webp)

**Devices** → **All devices** lists every device, whatever kind it is, with its status, current values and the flows that use it. Click a row to open the device. The ⋮ menu has **Edit** and **Delete**.

| Status            | Meaning                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------- |
| **Reachable**     | All is well                                                                                 |
| **Asleep**        | It saves power and reports rarely. This is fine                                             |
| **App not open**  | Only iPads: the Attraccess app is not in front. This is normal while somebody uses the iPad |
| **Outdated**      | Attraccess has not heard from it for too long                                               |
| **Not reachable** | It does not answer. Check power and network                                                 |
| **Fault**         | It answers, but something is wrong, such as a wrong password                                |
| **Unknown**       | Attraccess cannot tell yet                                                                  |

The notice **Not all devices can be shown** means that a plugin is not ready, does not answer, or is missing, disabled or not licensed. **Open the settings** takes you there. Until it works again, flows cannot use its devices.

## The device page

![The page of a plug with its status, the current values energy and power, and the test actions Switch on and Switch off](../../_media/app/en/devices-page.webp)

- **Overview** shows the **Current values**, the **Test actions** and the **Events** that arrive while the page is open. **Read now** asks the device for fresh values.
- **Settings** has the name, everything the kind of device needs and the card [**Picture**](devices/overview.md#pictures-of-devices). A picture is saved as soon as you choose it. Devices that flows can switch or set also have the card [**After an interruption**](devices/overview.md#after-an-interruption).
- **Flows** lists the flows that use the device.
- Plugins can add tabs of their own, for example **Firmware · Shelly**.

> [!WARNING]
> **Test actions** switch the **real device**. Make sure nobody is in danger.

### The words used here and in flows

| Word       | Meaning                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| **State**  | A value the device has now: on, 12.5 W, locked. A **counter** is a number that only grows, such as a meter |
| **Event**  | Something that happens once: a button press, a lock alarm                                                  |
| **Action** | Something the device can do: turn on, unlock, move to 50 %                                                 |
| **Part**   | A piece that works on its own, such as one socket of a power strip                                         |

**Not available** means Attraccess has no current value. It is never treated as 0, "off" or "closed", and it never starts a flow.

### After an interruption

A plug or relay may switch itself on again when its power returns, although the session ended in the meantime. That is why Attraccess remembers what flows set last on each device and restores it when the device is back after a power cut or a lost connection. Under **Settings** you choose for each device, and select **Save**:

| Choice                               | What happens when the device is back                                          |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| **Restore the last state** (default) | Everything flows set last is set again: on, off, brightness, colour           |
| **Only switch off**                  | What a flow switched off is switched off again. Nothing is switched on or set |
| **Do nothing**                       | The device stays the way it comes back                                        |

> [!WARNING]
> With **Restore the last state**, **a machine can start by itself** during a running session when its power returns, even if its relay is set to stay off after a power cut. Restoring is a convenience and **not a safety function**: it takes a moment and can fail. Protect people with the safety devices of the machine.

- **What is remembered:** on and off, brightness, colour, colour temperature and similar values, for each part of the device. Never repeated are toggling, pulses, unlocking and everything else a door lock does, moving covers or gates, messages and print jobs. For HTTP and MQTT devices you say so yourself with [**Sets state**](devices/mqtt-devices.md#sets-state).
- **Only flows count.** Test actions, switching by hand and other apps change nothing about what is remembered. After an interruption or a restart of Attraccess, the state of the flows therefore replaces what somebody switched by hand.
- **If several flows switch the same device**, the last one counts.
- **Unlocking and opening doors is never restored.** What a flow sets on **Door unlocked** or **Door unlatched** is not repeated, and what was remembered for that state before is forgotten. What a flow sets on **Door locked** is restored as usual.
- **A failed session start** is not remembered.
- **If a session ends although a device failed**, that device is switched off when it is back. The steps after the failed one did not run, so other devices may still be on. What the flows of the session had switched on is no longer restored, so nothing starts without a session.
- **If a device refuses to switch off but the flow goes on** (**Log and continue** or **Use failure output**), "off" is remembered as soon as the session has ended. Attraccess then tries once more to switch it off, and again after the next interruption. Anything else a device refuses is not remembered: what was remembered before stays.
- **If a step no longer fits the device when a session ends**, for example because somebody deleted the action, nothing can be sent and the device stays as it is. Unless others are still using the resource, what its flows had switched on or set on this part of the device before is then no longer restored.
- **Attraccess asks the device first** and sends nothing if it is already as remembered. If it cannot tell whether the answer is current, it sends the action to be safe. If the device cannot be reached or does not confirm, Attraccess tries once more after about 30 seconds, and then not until the next interruption. If it rejects the action during such a restore, there is no second try. If an action of a flow does not reach a device that counts as reachable, Attraccess tries again shortly after. If the device was told but does not confirm in time, it may have done the action: Attraccess remembers it and sends it again only after the next interruption.
- **There is a gap** until the device is connected and checked. It usually lasts seconds, for some devices about a minute after a longer cut. A cut that is shorter than the time Attraccess needs to notice it goes unnoticed, and so does one of an [MQTT device without **Availability**](devices/mqtt-devices.md#availability) or an [HTTP device without a state](devices/http-devices.md#when-a-device-counts-as-not-reachable).
- **It is forgotten** when no enabled flow controls the part any more, and when the device is deleted or replaced. When you [replace a device](plugins/zigbee2mqtt/overview.md#replace-mqtt-devices), a choice other than **Restore the last state** moves to the new device if that one still has the default. What is remembered does not move.

> [!WARNING]
> Some relays switch themselves off again after a set time, for example one that opens a door when somebody presses a button. If this time is set in the device (auto-off or pulse time), Attraccess does not know about it and would switch the relay on again after an interruption. Choose **Only switch off** or **Do nothing** for such a device.

After an update from an older version, nothing is remembered until a flow switches the device the next time. The card shows what is remembered and what was restored last. Whenever Attraccess sent something to restore a device, this is in the [audit log](settings/audit-log.md#devices-of-all-sources). An attempt that did not reach the device is not.

### When a device is deleted

Attraccess first lists the flows that use the device. If you delete it anyway, these flows keep their nodes, but the nodes show an error: they no longer start anything, read or switch. The same happens when the plugin of the device is removed, disabled or without a license. When the same device comes back, the flows work again.

## Pictures of devices

Every device has a small picture next to its name: in the list, on its page, in the list behind the **Devices** tile of a resource, on the devices a search found and in the device picker of a flow node. Attraccess shows the first of these that it has:

1. **Your own picture**, uploaded for this device.
2. The **product picture**: the WAGO CC100 controller has its picture built in, and plugins can bring their own; the [Zigbee2MQTT plugin](plugins/zigbee2mqtt/overview.md#pictures) loads them from `zigbee2mqtt.io`, which you can switch off. HTTP and MQTT devices have none; upload your own.
3. The **logo** of the brand or project: Shelly, Tasmota, ESPHome or Zigbee2MQTT.
4. A neutral device icon. Matter devices, HTTP devices, Companion PCs, CESentry locks and devices that Attraccess does not recognize show it.

**Your own picture:** open the device → **Settings** → card **Picture** → **Upload picture** (JPEG, PNG or WebP). It applies to this device only. **Replace picture** exchanges it, **Remove picture** goes back to the product picture, the logo or the icon. Deleting the device also deletes your picture, at the latest about a minute later.

**What is recognized:** Attraccess reads this from the [announcement](devices/mqtt-devices.md#find-devices) of a device, and the templates for Tasmota and ESPHome set the logo. It guesses nothing from names or topics. MQTT devices that you added from a search before are looked up again when their MQTT server is connected; if your topic prefix is not `homeassistant`, one search with your prefix does it.

**No other sites:** Attraccess never loads a picture from another site for an HTTP or MQTT device. The logos come with Attraccess.

A picture that is not there yet is prepared in the background and appears by itself. The logos and product pictures belong to their owners.

## Devices on the resource page

![The Devices tile of a laser cutter with its two plugs](../../_media/app/en/devices-on-resource.webp)

The devices in the [flows of a resource](flows/overview.md#flows-of-a-resource) appear on its [detail page](resources/resource-details.md) in the tile **Devices**, also when the flow is switched off. Problems, such as a device that is not reachable or has a low battery, also show under **Needs attention**. A resource without a device in its flows has no such tile, and devices used only in [global flows](flows/global-flows.md) are not shown.

## Who can do what

Everything about devices needs the permission **Update Resources** (`resources.update`). Some kinds ask for more: Matter, for example, has its own permission for adding devices. Adding a [Companion PC](devices/companion.md) or iPad also needs **Manage System Settings**, and deleting one also needs **Delete Resources**.

> [!WARNING]
> Whoever may edit flows can use **every** device in them, door locks included, even without the plugin's own permissions. A flow does not ask again: "Unlock" in a flow unlocks the door. Give **Update Resources** only to people you trust with that, and check who can start a flow that opens something.

## Several API instances

This matters only when you run several API instances of Attraccess side by side. A change of a device still starts a flow only once. If the instance in charge stops, another one takes over within a few seconds; what changed in between starts nothing. The new one also checks the devices once and [restores](devices/overview.md#after-an-interruption) what differs.

Run a **single** instance when you use [Companion PCs](devices/companion.md) or iPads: each is connected to one instance only. [MQTT servers](devices/mqtt/server-setup.md) work with several instances, except with **Same ID for all servers** as [client ID](devices/mqtt/server-setup.md#client-id): the instances then throw each other out.
