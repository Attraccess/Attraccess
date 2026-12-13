# MQTT Examples

<!-- llms-description: Practical MQTT examples: switching a relay for a session, a temperature alert, several devices at once, and asking a device for its reading. -->

Practical examples of how to use MQTT with Attraccess to control machines, receive sensor data and automate equipment.

> [!NOTE]
> All examples assume that you have [connected an MQTT broker](devices/mqtt/server-setup.md) and know the basics of [Flows](flows/overview.md). The general way is always the same: describe the device once as a [self-defined device](devices/self-defined-devices.md), then use it in flows with the [device nodes](flows/device-nodes.md).

Example messages depend on your device. Look at them in the [Message Explorer](devices/mqtt/message-explorer.md) first.

## Example 1: Machine Power Control via MQTT Relay

**Goal:** Turn a machine on when a user starts using it, and turn it off when they stop.

**You need** a relay or smart plug connected to your MQTT broker that listens on a topic such as `workshop/laser/power`.

### The device

Create a device "Laser power" with your MQTT server as the connection and two actions:

| Action       | Topic                  | Message |
| ------------ | ---------------------- | ------- |
| **Turn on**  | `workshop/laser/power` | `ON`    |
| **Turn off** | `workshop/laser/power` | `OFF`   |

If the relay reports back what it did, enter that topic under **The device answers on a topic**. Without it, Attraccess only knows that the message was sent, not that the relay switched.

Also add the state "On" when the relay reports it on a topic, for example `workshop/laser/state`. Flows and the Devices page can then use it.

### The flow

Create a flow in the settings of the laser cutter:

1. **Usage started** → **Control device**: "Laser power", **Turn on**.
2. **Usage stopped** → **Control device**: "Laser power", **Turn off**.

On a machine for several people at the same time, add an [If on `activeSessions`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines). Otherwise the machine is switched off while others still work.

<!-- TODO: Screenshot of the power control flow in the editor -->

> [!TIP]
> Many relays (Tasmota, Zigbee2MQTT, ESPHome) need no typing at all: [Find devices](devices/self-defined-devices.md#find-devices) reads their topics from the broker. Shelly devices have [a plugin of their own](plugins/shelly/overview.md).

## Example 2: Temperature Alert

**Goal:** Get a message when a 3D printer becomes too hot.

**You need** a sensor that publishes to a topic such as `workshop/3dprinter/temperature`. Common messages are a plain number (`42.5`) or JSON (`{"value": 42.5}`).

### The device

Create a device "3D printer" with the state "Temperature":

| Field                  | Value                                                         |
| ---------------------- | ------------------------------------------------------------- |
| **Topic**              | `workshop/3dprinter/temperature`                              |
| **Where the value is** | `value` for the JSON message, empty for the plain number      |
| **Kind of value**      | **Number**                                                    |
| **Unit**               | `°C`                                                          |
| **Outdated after**     | A bit longer than the time between two messages of the sensor |

### The flow

1. **Device state changed**: "3D printer", "Temperature", **Rises above limit**, limit `250`, hysteresis `10`. The flow starts once when the temperature rises above 250 °C, and again only after it was at 240 °C or less.
2. **Control device** with your notification service, a [device with a web interface](devices/self-defined-devices.md#a-device-with-a-web-interface), and the text `{{device.deviceName}}: {{device.value}} {{device.unit}}`.

A silent sensor is not a cool printer: add a second flow with **Device health changed** that tells you when the device is **Unreachable** or **Not heard for too long**.

> [!WARNING]
> This is a notification, not a fire protection device.

<!-- TODO: Screenshot of the sensor monitoring flow -->

## Example 3: Several Devices at a Session Start

**Goal:** Switch on the machine, the dust extraction and the lights when a session starts.

Create one device for each, with actions like in example 1. Then connect **Usage started** to three **Control device** nodes. They run at the same time.

| Device              | Topic                       | Message |
| ------------------- | --------------------------- | ------- |
| **Laser cutter**    | `workshop/laser/power`      | `ON`    |
| **Dust extraction** | `workshop/extraction/power` | `ON`    |
| **Room light**      | `workshop/lights/zone3`     | `ON`    |

Keep **On failure** at **Fail flow** for the machine, so that a session does not start without power. For the light, **Log and continue** is enough.

Do the same with **Usage stopped** and the action **Turn off**.

> [!TIP]
> To let the extraction start later, put a [**Wait**](flows/node-types.md#wait) node in front of it. The session start then waits as well, so keep the time short.

## Example 4: Ask a Device and Use Its Answer

**Goal:** Read the energy counter of a Tasmota plug exactly when a session starts and ends.

Tasmota reports its counter only every few minutes, but answers a question at once. Give the device "Plug laser" an action:

| Field                             | Value                     |
| --------------------------------- | ------------------------- |
| **Name**                          | "Ask for the counter"     |
| **Topic**                         | `shop/plug/cmnd/Status`   |
| **Message**                       | `10`                      |
| **The device answers on a topic** | `shop/plug/stat/STATUS10` |

Then bill with it as described in [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device), with **Control device** in place of **Read device state** and `{{device.data.payload.StatusSNS.ENERGY.Total}}` as the value in **Metering ready** and **Report meter**.

## Example 5: React to Every Message

**Goal:** Do something for each scanned code or each finished part.

Such messages are **events**, not states: the same code twice means two scans. Add an event with the topic to the device and start the flow with **Device event**. The message is in `{{device.data.payload}}`, or with JSON for example `{{device.data.payload.code}}`.

## See Also

- [Overview](devices/mqtt/overview.md) -- What is MQTT?
- [Server Setup](devices/mqtt/server-setup.md) -- Connect Attraccess to an MQTT broker
- [Self-Defined Devices](devices/self-defined-devices.md) -- All settings, with Tasmota, Zigbee2MQTT and ESPHome
- [Device Nodes](flows/device-nodes.md) -- The nodes used here
- [Flow Editor](flows/flow-editor.md) -- How to use the visual editor
