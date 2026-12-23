# MQTT Examples

<!-- llms-description: Practical MQTT examples: switching a machine for a session, a temperature alert, several devices at once, asking a device for its reading and reacting to every message. -->

Five recipes for MQTT devices in [flows](flows/overview.md). The way is always the same: describe the device once as an [MQTT device](devices/mqtt-devices.md), then use it in a flow.

You need a [connected MQTT server](devices/mqtt/server-setup.md). The topics here are examples: look up the ones of your device in the [message explorer](devices/mqtt/message-explorer.md).

## Example 1: Switch a Machine with a Session

**Goal:** the machine gets power when somebody starts a session, and is off again afterwards.

```mermaid
flowchart LR
  accTitle: Usage started turns the machine on, usage stopped turns it off
  started([Usage started]) --> on[Control device<br/>Laser power: Turn on]
  stopped([Usage stopped]) --> off[Control device<br/>Laser power: Turn off]
```

1. [Add the plug or relay](devices/mqtt-devices.md). Tasmota, Zigbee2MQTT and ESPHome need hardly any typing. For any other relay, define two actions:

   | Action       | Topic                  | Message |
   | ------------ | ---------------------- | ------- |
   | **Turn on**  | `workshop/laser/power` | `ON`    |
   | **Turn off** | `workshop/laser/power` | `OFF`   |

2. If the relay reports back what it did, enter that topic under **The device answers on a topic**. Without it, Attraccess only knows that the message was sent.
3. Open the flows of the machine and build the flow in the picture.
4. Start a session and see whether the machine gets power.

> [!NOTE]
> On a machine for several people at the same time, add an [If on `activeSessions`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines). Otherwise the machine is switched off while others still work.

## Example 2: Temperature Alert

**Goal:** get a message when a 3D printer becomes too hot.

```mermaid
flowchart LR
  accTitle: A temperature above the limit sends a message
  sensor([Device state changed<br/>Temperature rises above 250 °C]) --> notify[Control device<br/>send a message]
```

1. Create a device "3D printer" with the state "Temperature":

   | Field                  | Value                                                         |
   | ---------------------- | ------------------------------------------------------------- |
   | **Topic**              | `workshop/3dprinter/temperature`                              |
   | **Where the value is** | `value` for `{"value": 42.5}`, empty for the plain number     |
   | **Kind of value**      | **Number**, unit `°C`                                         |
   | **Outdated after**     | A bit longer than the time between two messages of the sensor |

2. Start the flow with **Device state changed**: "Temperature", **Rises above limit**, limit `250`, hysteresis `10`. It starts once above 250 °C, and again only after the temperature was at 240 °C or less.
3. Send the message with **Control device** and a [web service as device](devices/http-devices.md#a-device-with-a-web-interface). Text: `{{device.deviceName}}: {{device.value}} {{device.unit}}`.
4. A silent sensor is not a cool printer: add a second flow that starts with **Device health changed** and reports **Not reachable** and **Outdated**.

> [!WARNING]
> This is a notification, not fire protection.

## Example 3: Several Devices at a Session Start

**Goal:** switch on the machine, the dust extraction and the light together.

```mermaid
flowchart LR
  accTitle: Usage started turns on three devices at the same time
  started([Usage started]) --> laser[Laser cutter<br/>Turn on]
  started --> extraction[Dust extraction<br/>Turn on]
  started --> light[Room light<br/>Turn on]
```

1. Add one device for each.
2. Connect **Usage started** to three **Control device** nodes. They run at the same time.
3. Keep **On failure** at **Fail flow** for the machine, so that no session starts without power. For the light, **Log and continue** is enough.
4. Do the same with **Usage stopped** and **Turn off**.

To let the extraction start later, put a [**Wait**](flows/node-types.md#wait) node in front of it. The session start waits as well, so keep the time short.

## Example 4: Ask a Device and Use Its Answer

**Goal:** read the energy counter of a Tasmota plug exactly when a session starts and ends.

Tasmota reports its counter only every few minutes, but answers a question at once:

```mermaid
sequenceDiagram
  accTitle: Attraccess asks the plug for its counter and gets the answer on another topic
  participant A as Attraccess
  participant P as Tasmota plug
  A->>P: cmnd/plug/STATUS: 10
  P-->>A: stat/plug/STATUS10: counter 12.71 kWh
```

1. Give the device an action "Ask for the counter":

   | Field                             | Value                |
   | --------------------------------- | -------------------- |
   | **Topic**                         | `cmnd/plug/STATUS`   |
   | **Message**                       | `10`                 |
   | **The device answers on a topic** | `stat/plug/STATUS10` |

2. Bill with it as described in [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device), with **Control device** in place of **Read device state** and `{{device.data.payload.StatusSNS.ENERGY.Total}}` as the value.

## Example 5: React to Every Message

**Goal:** do something for each scanned code or each finished part.

Such messages are **events**, not states: the same code twice means two scans.

1. Add an [event](devices/mqtt-devices.md#events) with the topic to the device.
2. Start the flow with **Device event**.
3. Use the message as `{{device.data.payload}}`, or with JSON for example `{{device.data.payload.code}}`.
