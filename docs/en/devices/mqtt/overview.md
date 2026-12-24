# MQTT & IoT

<!-- llms-description: Explains MQTT in plain words, with the post office as a picture, and shows the way from an MQTT server to devices that flows use. -->

MQTT is a simple way for devices to send each other short messages. Smart plugs, sensors and machine controllers use it, and Attraccess can talk to them with it.

## What is MQTT?

Think of a **post office with labelled boxes**:

- A plug drops a note into the box `workshop/laser/power`: "38 W".
- Everybody who has asked for this box gets a copy at once, Attraccess too.
- To switch the plug, Attraccess drops the note "ON" into the box the plug is watching.

Nobody has to know anybody else. Everyone only needs the address of the post office and the label of the box.

```mermaid
flowchart LR
  accTitle: The MQTT server passes messages between devices and Attraccess, like a post office
  plug[Smart plug] -->|"38 W"| server{{MQTT server<br/>the post office}}
  sensor[Door sensor] -->|"open"| server
  server <-->|"gets the notes,<br/>sends ON"| attraccess[Attraccess]
```

| MQTT word               | In the picture                                                                  |
| ----------------------- | ------------------------------------------------------------------------------- |
| **MQTT server, broker** | The post office. It passes the messages on                                      |
| **Topic**               | The label of a box, such as `workshop/laser/power`                              |
| **Payload**             | What is written on the note, for example `ON` or `{"power": 38}`                |
| **Publish**             | Drop a note into a box                                                          |
| **Subscribe**           | Ask for a copy of everything that arrives in a box. `#` means "all boxes below" |
| **Retained**            | The last note stays pinned to the box, so whoever asks later still sees it      |

## What do I need?

- **An MQTT server.** Attraccess does not include one. [Mosquitto](devices/mqtt/server-setup.md#mosquitto-with-docker) is free and runs next to Attraccess.
- **Devices that speak MQTT**, for example Tasmota plugs, Zigbee2MQTT or ESPHome boards.

A [Shelly](plugins/shelly/overview.md) or a [Matter device](plugins/matter/overview.md) needs no MQTT.

## The way to your first device

```mermaid
flowchart LR
  accTitle: From the MQTT server to the first flow
  server[Connect the<br/>MQTT server] --> join[Point the plug<br/>at it] --> device[Add the<br/>device] --> flow[Build<br/>a flow]
```

1. [Connect the MQTT server](devices/mqtt/server-setup.md).
2. Enter the same server in the settings of the plug or sensor.
3. [Add the MQTT device](devices/mqtt-devices.md). Attraccess finds many devices by itself.
4. [Use it in a flow](devices/mqtt/examples.md), for example to switch a machine on with a session.

You write down topics only once, in the device. Flows just say "turn on the laser plug".

> [!WARNING]
> MQTT and flows are not a safety function. Emergency stops, door interlocks and other protection for people belong in the machine itself.

If the MQTT server is unreachable for 5 minutes, the people in charge get a [system alert](settings/system-alerts.md).
