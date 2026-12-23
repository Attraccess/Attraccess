# MQTT Message Explorer

<!-- llms-description: How to watch live MQTT messages and send test messages for any configured MQTT server, on the server page and in the flow editor, with the limits. -->

The message explorer shows what your devices send over MQTT right now, and lets you send test messages. Use it to find out which topics a device uses, or why a flow does not start.

![The message explorer with the filter zigbee2mqtt/# and the messages of three plugs](../../../_media/app/en/mqtt-explorer.webp)

You need the permission **Update Resources** (`resources.update`). Everyone with it can read all messages of your MQTT servers, so do not send passwords over MQTT.

## Watching messages

1. Open **Devices** → **MQTT Servers**, select the server and open the section **Message explorer**.
2. Enter a **topic filter** and press **Subscribe**. `#` shows everything. `zigbee2mqtt/#` shows only what is below `zigbee2mqtt`. `+` stands for one level, as in `devices/+/status`.
3. Press a button on the device or switch it: its message appears at the top.

**Pause** stops the display; messages sent meanwhile are not shown. **Clear** empties the list. After you change the filter, press **Apply filter**.

Messages that the MQTT server has kept (retained) appear right after you subscribe. They are missing when somebody else is already watching the same filter, and always [with RabbitMQ](devices/mqtt/server-setup.md#rabbitmq-with-mqtt-plugin).

## Sending a test message

1. Under **Publish a message**, enter the **Topic** and the **Payload**, for example `ON`.
2. Press **Publish**.

> [!WARNING]
> This is a real message: devices that listen to the topic react and switch, and flows can start. **Retain** makes the MQTT server keep the message and send it again to every device that connects later. Leave it off for commands.

## In the flow editor

Press **MQTT explorer** (the antenna) in the toolbar of the flow editor. The explorer opens next to the flow and offers the topics of the devices in this flow as buttons. The button appears when at least one MQTT server exists.

**Use topic in this flow** at a message turns its topic into part of a device and adds a node for it:

1. Choose a **Device**, or **New device** and a name.
2. **Use as**: **State** (the last message is the current value) or **Event** (every message counts).
3. For a state, choose the **Value in the message**, its **Type** and unit.
4. Choose the **Node** and press **Use topic**.

The device is saved at once, the flow only when you press **Save** in the editor.

## Limits

| What            | Limit                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------- |
| List            | The latest 500 messages. Long messages are shortened to 8 KiB                               |
| Busy topics     | At most 50 messages every quarter second. The explorer says how many were left out          |
| Watched filters | 8 per person at the same time, over all browser tabs                                        |
| Sent message    | Up to 256 KiB                                                                               |
| Topic filter    | Shared and exclusive subscriptions (`$share/…`, `$queue/…`, `$exclusive/…`) are not allowed |

If the MQTT server refuses the connection, the explorer says that the live stream is unavailable. Wait 30 seconds before you try again.

Watching uses a connection of its own (client ID `attraccess-x-…`), so it neither slows down nor starts your flows. Watching and sending are recorded in the [audit log](settings/audit-log.md), without the content of the messages.
