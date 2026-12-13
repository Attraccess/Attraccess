# MQTT Message Explorer

<!-- llms-description: How to watch live MQTT messages and publish test messages for any configured MQTT server, who may use the explorer and where to find it. -->

The message explorer lets you watch live MQTT messages and publish test messages for any MQTT server configured in Attraccess. It works with every broker (Mosquitto, RabbitMQ, EMQX, ...). Use it to test [devices](devices/self-defined-devices.md) and flows that use MQTT.

## Who can use it

Everyone who can edit resources (permission `resources.update`) -- the same permission that is needed for the MQTT server pages and the flow editor. Other users do not see the explorer and the server refuses their requests.

> **Note:** Message payloads are visible to everyone with this permission. Do not publish secrets to topics you do not want resource editors to read.

## Where to find it

### On the MQTT server page

Open **Devices → MQTT Servers** and select a server. The **Message explorer** card shows messages from this server.

### In the flow editor

Click the **MQTT explorer** button (antenna icon) in the flow editor toolbar. The button appears when at least one MQTT server exists.

- On a desktop screen the explorer opens as a panel on the right of the canvas. The canvas stays fully usable: edit nodes, save and open node settings while the explorer is open.
- On a small screen the explorer opens as a drawer.
- The server is preselected from the flow: the MQTT server that the devices of most nodes of the flow use, including changes you have not saved yet. Use the server selector at the top of the panel to switch. Switching restarts a running subscription and clears the log.
- The topic filter starts with the first topic of the devices in your flow, or `#` (all topics) if they use none.
- The topics of the devices in your flow are offered as buttons. Press one to fill the topic filter or the publish topic. Topics that contain templates (`{{ ... }}`) are skipped.
- Closing the panel ends the subscription. Opening it again starts fresh. Attraccess remembers in your browser whether the panel was open.

Watching and publishing do not change the flow.

#### Use a topic in the flow

**Use topic in this flow** at a message turns its topic into a part of a device and places a node for it on the canvas:

1. **Device**: choose a device, or **New device** and a name.
2. **Use as**: **State** (the last message is the current value) or **Event** (each message on the topic is an event).
3. For a state: **Value in the message** (the whole message, or one value of a JSON message), its **Type** and unit.
4. **Node**: add a new node, or use one that is already on the canvas.
5. Click **Use topic**.

The device is saved at once. The flow changes only when you click **Save** in the editor. You can refine the device later under **Devices** → **All devices**.

## Watching messages

1. Enter a **topic filter** (default `#`, all topics) and press **Subscribe**.
2. Messages appear newest first. The log keeps the latest 500 messages.
3. Use **Pause** to stop the live stream (messages sent meanwhile are not shown), **Clear** to empty the log and **Apply filter** to start a new subscription with a changed filter.

Payloads are shown as formatted JSON, as text, or as a hex preview if they are binary. Long payloads are clipped to 8 KiB on screen.

Retained messages arrive right after you subscribe, but only when the explorer starts a new broker subscription for the filter. If someone is already watching the same filter on the same server (or stopped watching it less than 10 seconds ago), you join that subscription and see new messages only.

### Limits

| Limit                | Value                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Topic filter         | `+` and `#` wildcards, each filling a whole level (`#` only at the end), up to 256 bytes. Control characters and shared or exclusive subscriptions (`$share/...`, `$queue/...`, `$exclusive/...`) are not allowed |
| Topic (publishing)   | No `+` or `#` and no control characters, up to 1024 bytes                                                                                                                                                         |
| Payload (watching)   | Payloads over 64 KiB are shortened (marked **truncated**). The display shows at most 8 KiB                                                                                                                        |
| Payload (publishing) | Up to 256 KiB                                                                                                                                                                                                     |
| Busy topics          | At most 50 messages (and about 512 KiB) are delivered every quarter second. Further messages are dropped and the explorer shows how many                                                                          |
| Open explorers       | At most 8 watched filters per person at the same time, across all browser tabs. Further subscriptions are refused                                                                                                 |
| Failed subscriptions | If the broker refuses the connection or the subscription, the explorer reports the stream as unavailable and does not try that filter again for 30 seconds                                                        |

Prefer a narrow filter such as `devices/+/status` on busy brokers.

## Publishing messages

Fill in the **Topic** (no `+` or `#`), an optional **Payload**, the **QoS** and whether the message should be **retained**, then press **Publish**.

A publish request through the API that leaves out QoS or retain uses the server's default publish settings. With QoS 1 or 2, publishing fails if the broker does not acknowledge the message within 10 seconds.

Publishing uses the same connection as the actions of your devices. The message therefore behaves like a real message: devices in Attraccess that use the topic take it as a value or an event and start flows, and real devices that listen on the topic react. Use it with care.

## Its own broker connection

For watching, the explorer does not use the connection that devices and flows use. For every watched filter it opens its own short-lived connection to the broker, with a client ID starting with `attraccess-x-`. The connection opens when the first person starts watching the filter, is shared by everyone watching it, and closes about 10 seconds after the last person stops. A broad filter such as `#` therefore does not slow down your flows and does not trigger them. You may see these connections in the broker's connection list.

Changing the MQTT server's connection settings (host, port, credentials or TLS), or deleting it, closes its explorer connections. Open explorers reconnect with the new settings within about 10 seconds. Renaming the server or changing its publish defaults keeps them open.

## Audit log

Subscribing and publishing are written to the audit log (domain **Administration**, subject **MQTT server**): the topic, and for publishing also size, QoS and retain. The payload is never recorded.

A subscription is recorded once per person, server and filter within 5 minutes, so pausing, resuming or reloading does not add a record each time. Long topics and server names are shortened to 256 characters in the record.

## See Also

- [MQTT Server Setup](devices/mqtt/server-setup.md)
- [Flow Editor](flows/flow-editor.md)
- [Self-Defined Devices](devices/self-defined-devices.md)
