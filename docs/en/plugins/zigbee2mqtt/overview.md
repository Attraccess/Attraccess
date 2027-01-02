# Zigbee2MQTT

<!-- llms-description: Connect Zigbee2MQTT to Attraccess: pair Zigbee devices, rename, switch and remove them, use them in flows, update their firmware and move a Gen4 Shelly to Zigbee. -->

With the **Zigbee2MQTT** plugin, the Zigbee devices of a [Zigbee2MQTT](https://www.zigbee2mqtt.io) installation are devices in Attraccess. You pair, name, test and remove them here, without writing topics or opening Zigbee2MQTT.

```mermaid
flowchart LR
  accTitle: Attraccess reaches Zigbee devices through an MQTT server and Zigbee2MQTT
  attraccess[Attraccess] <--> broker[MQTT server]
  broker <--> z2m[Zigbee2MQTT]
  z2m <-->|Zigbee| device[Plugs, sensors,<br/>buttons, locks]
```

> [!NOTE]
> Only available when the **Zigbee2MQTT** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md). You need the permission **Update Resources** (`resources.update`). The section in the settings also needs **Manage System Settings** (`system.settings.manage`). The plugin needs no paid licence.

## What you need

- Zigbee2MQTT 2.0 or newer with a Zigbee adapter.
- An [MQTT server](devices/mqtt/server-setup.md) that Zigbee2MQTT and Attraccess both use.

The plugin does not install Zigbee2MQTT and does not change its settings. The [balena](installation/balena-setup.md) and [Coolify](installation/overview.md#coolify) stacks come with Zigbee2MQTT and the MQTT server RabbitMQ: add RabbitMQ as an MQTT server in Attraccess first. With Coolify you also have to give the service `zigbee2mqtt` your Zigbee adapter, as the comments at the top of the compose file describe.

In both stacks, the MQTT server you enter in Zigbee2MQTT is `mqtt://rabbitmq:1883`; in Attraccess it is the host `rabbitmq` with port `1883`. Both sign in with the RabbitMQ login. On balena that is the user `attraccess` with the [password of the device](installation/balena-setup.md#show-the-passwords). On Coolify it is the values of `SERVICE_USER_RABBITMQ` and `SERVICE_PASSWORD_RABBITMQ`, listed under **Environment Variables** of the resource.

## Connect

1. Open **Devices** → **All devices** → **Add device** → **Zigbee device**.
2. Attraccess searches your MQTT servers. Press **Connect** at the Zigbee2MQTT it found.
3. Not listed? Press **Enter manually** and choose the **MQTT server** and enter the **Base topic**: the `base_topic` in the configuration of Zigbee2MQTT.

Every device that Zigbee2MQTT already knows appears by itself, and every group appears as a device too.

The connections are under **Settings** → **Zigbee2MQTT**, with their state, version and number of devices. There you edit a connection, add another or disconnect one. **Disconnect** takes the devices out of Attraccess and names the flows that use them. The Zigbee network stays as it is. If you change the MQTT server or the base topic of a connection, Attraccess asks first and names these flows too: the previous devices leave Attraccess, unless the same ones are found at the new place.

> [!NOTE]
> **RabbitMQ** hands out kept messages only for an exact topic. The search therefore finds only a Zigbee2MQTT with the base topic `zigbee2mqtt`, the default; enter any other base topic manually. A connection works at once either way. After a restart of Attraccess, a device that is offline can show as reachable until Zigbee2MQTT reports about it again.

## Pair a device

1. Hold the device close to the Zigbee adapter.
2. Open **Add device** → **Zigbee device** and press **Start pairing**. With several connections, choose one first. The Zigbee network is open for new devices for a bit over four minutes; the page shows the time left.
3. Put the device into pairing mode, usually by holding its button for about 5 seconds.
4. When Zigbee2MQTT has read the device, the page shows what it can do. Check the suggested name and press **Save and open** or **Save and pair another**. If several devices join, each has its own card; while others still wait for a name, **Save** keeps you on the page.

**Stop pairing** closes the network at once. Devices that are already in Zigbee2MQTT need no pairing: they are in the device list.

## Use the devices

The device page shows the values, **Test actions** and events, like every [device](devices/overview.md). In a flow, use the [device nodes](flows/device-nodes.md): for example, turn a plug on when a session starts, or start something when a button is pressed.

- Attraccess offers what Zigbee2MQTT says the device can do. **Send own message** sends JSON of your own to the device, for everything else.
- Locks and covers ask for a confirmation before a test.
- A value that is a password or the access data of a network is never shown.
- A battery device may report only rarely. It is then **Asleep**. While the MQTT server cannot be reached, all devices are **Not reachable**. Attraccess can only say that a single device is **Not reachable** if **Availability** is switched on in Zigbee2MQTT.

**Rename** and **Delete** work as for other devices. Rename writes the name to Zigbee2MQTT. **Delete takes the device out of the Zigbee network**; to use it again, pair it again.

Under **Settings** → **Zigbee** you find model, address, power supply and signal quality. **Set up again** lets Zigbee2MQTT read the device again. **Force removal** is for a device that is broken or gone; it names the flows that use the device before it removes it.

Groups are created and changed in Zigbee2MQTT.

### Billing

An energy counter of a Zigbee device can be the [reading of a billed meter](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device). Zigbee2MQTT reports energy in kWh.

> [!WARNING]
> Zigbee2MQTT sends the last value it knows together with the fresh one. A device that does not answer the question for its counter may report an older reading, and the session is then billed with it. Check with a test session that your device counts as expected.

## Replace MQTT devices

A device of Zigbee2MQTT that you added earlier as an [MQTT device](devices/mqtt-devices.md) is listed twice. Replace it, so your flows use the Zigbee device.

Attraccess points to MQTT devices that use the same topics as a Zigbee device, on **Devices** and under **Settings** → **Zigbee2MQTT**. **Review** lists them. This is a guess from the topics, so check each one. **Replace…** starts the replacement, **Keep both** hides the entry for everyone. You can also open any MQTT device and press **Replace with Zigbee device**.

1. Choose the Zigbee device.
2. Under **Match what your flows use**, check the values, events and actions that your flows use. Rows are filled in where it is clear. A message of the MQTT device can become one kind of an event, such as a double press.
3. Look at the flows. The list shows which are changed and which stay as they are, with the reason, and follows every change you make. Choose **No match** for a row that nothing on the Zigbee device stands for: its flows stay.
4. Press the button that changes the flows, such as **Change 2 flows**.

A flow is changed as a whole or not at all, and only where the Zigbee device means the same. A match does not change that. A flow stays as it is:

- if a value has another unit or kind, or a counter counts another way. Where only the unit is missing, set it on the MQTT device.
- if on and off mean the opposite. A door contact often reports `true` for closed on an MQTT device, while `true` means **Open** for a Zigbee device. Change such a flow by hand and turn its condition around.
- if the MQTT message does something else than the action of the Zigbee device, or sets more than it.
- if numbers are on another scale. Zigbee2MQTT counts brightness from 0 to 254, Attraccess in percent. An MQTT device that sends or shows the plain number means something else by 80. Change such a flow by hand.
- if a step reads or waits for a value that the MQTT device forgets when it is outdated or offline, and the Zigbee device keeps. The reason names the setting of the MQTT device to change if that is fine for you.
- if a step starts on a state that the Zigbee device never has. A device with a battery that is silent is **Asleep**, not **Not reachable**.
- if a later step reads something that the Zigbee device says differently, such as the data of the message or the name of the event.
- while somebody edits it or its resource is in use.

A Zigbee device confirms what it did. A step that switches something fails when no confirmation comes. With the MQTT device it was done once the message was sent. Steps that read a value still take the last reported one; choose in the step whether to ask the device instead.

A step can ignore a lost connection to the MQTT server, which Zigbee devices cannot. Switch the setting off in the flow, or tick **Also change steps that ignore a lost connection to the MQTT server**: these flows then react to a lost connection.

If you chose something other than **Restore the last state** for the MQTT device under [**After an interruption**](devices/overview.md#after-an-interruption), the Zigbee device takes that over as soon as a flow was changed, unless you already chose something for it. What Attraccess remembers of the MQTT device does not move: it remembers the Zigbee device from the next time a flow switches it.

The MQTT device stays. Once no flow uses it, you can **Delete** it, or press **Keep it**: Attraccess then no longer lists it as a possible duplicate.

## Firmware

Devices that Zigbee2MQTT can update have the tab **Firmware**. Press **Check for updates**, then **Install update**. The page shows the progress, and **Stop the update** ends it. Attraccess never installs anything by itself.

> [!WARNING]
> A device may switch off during an update. Do not update while the resource is in use.

## Pictures

Attraccess loads the picture of a model from `zigbee2mqtt.io`. That site then sees the IP address of your server and the models of your devices; nothing about Attraccess is sent. Switch **Load pictures from zigbee2mqtt.io** off under **Settings** → **Zigbee2MQTT** to use only the Zigbee2MQTT logo. You can always upload a [picture of your own](devices/overview.md#pictures-of-devices).

## Move a Gen4 Shelly to Zigbee

A Gen4 Shelly of the [Shelly plugin](plugins/shelly/overview.md) can work over Zigbee instead of Wi-Fi. Open the Shelly → **Settings** → **Zigbee** → **Switch to Zigbee**.

Before you start: the Shelly restarts and its outputs may switch, Matter stops working on it, and the change may reset settings of the Shelly. Make sure nothing runs on it.

Attraccess opens pairing, switches Zigbee on, waits until the Shelly has joined and Zigbee2MQTT has read it, and connects both entries. Keep the page open until it is done. While it waits, you see how long pairing stays open and can press **Stop**. If it cannot tell for certain which new device is the Shelly, it asks you.

If the switch stops halfway, press **Continue**, or **Back to Wi-Fi**, which restarts the Shelly and therefore asks first. A device that joined and was not recognised as the Shelly stays in Zigbee2MQTT; delete it there if it is the Shelly. Afterwards the list shows only the Zigbee device. The pages of both link to each other; the Shelly page still has firmware, admin password and connection.

**Your flows are changed to the Zigbee device** where it can do the same. A flow is changed as a whole or not at all. It stays as it is if the Zigbee device lacks a value, event or action (the Shelly's temperature, for example) or measures in another unit, if somebody is editing it, if it waits for a repair or if the resource is in use. Such flows are listed with the reason on the page of both devices; solve it and press **Try again**. Flows that read the energy counter are changed as well; the Zigbee device counts for itself, so its counter can differ from the one the Shelly showed. Your choice under **After an interruption** moves too, as [when you replace an MQTT device](#replace-mqtt-devices).

> [!WARNING]
> Some Shellys may stop answering over Wi-Fi in Zigbee mode. Flows that could not be changed then do not work until they are changed. Check the list after the switch.

**Back to Wi-Fi** is in the same place. Press **Check the flows** first to see what happens to them. **Back to Wi-Fi** then changes the flows back, removes the device from the Zigbee network and switches Zigbee off. Flows that the Shelly cannot take over stay as they are and stop working. While a session runs on the resource of one of the flows, or somebody edits one, it stops: nothing is removed and the Shelly stays on Zigbee. Try again when that is over.

If the Zigbee device is deleted, the plugin removed or the connection disconnected, the Shelly appears in the list again by itself. Its **Zigbee** settings say what happened, and **Back to Wi-Fi** switches Zigbee off and removes the link. Flows that use the Zigbee device cannot be changed back then: they are listed, change them by hand. If the Shelly does not answer over Wi-Fi, you can remove the link only.
