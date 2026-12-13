# MQTT & IoT

<!-- llms-description: Introduces MQTT and IoT: why use MQTT with Attraccess, how it works, and how topics become devices that flows use. -->

MQTT is a lightweight messaging protocol widely used in IoT (Internet of Things) applications. Attraccess can connect to MQTT brokers to exchange commands and status messages with machine controllers, sensors and other devices in production facilities and labs.

## What is MQTT?

MQTT (Message Queuing Telemetry Transport) is a protocol designed for sending and receiving small messages between devices. It works on a publish/subscribe model:

- **Publish** -- A device sends a message to a topic (e.g. `workshop/laser/power`)
- **Subscribe** -- A device listens for messages on a topic
- **Broker** -- A server that routes messages between publishers and subscribers

## Why Use MQTT with Attraccess?

| Use Case              | Description                                                      |
| --------------------- | ---------------------------------------------------------------- |
| **Machine Control**   | Turn machines on/off when a user starts or ends a usage session  |
| **Sensor Monitoring** | Receive data from sensors (temperature, power consumption, etc.) |
| **Billing**           | Bill the energy a smart plug counts                              |
| **Automation**        | Trigger actions based on machine states or user activity         |

> [!WARNING]
> MQTT and flows are not a safety function. Emergency stops, door interlocks and other protection for people belong in the machine itself.

## How It Works in Attraccess

1. You connect Attraccess to an MQTT broker (see [Server Setup](devices/mqtt/server-setup.md)).
2. You create a [self-defined device](devices/self-defined-devices.md) and tell Attraccess which topics it uses: **states** (the last message is the current value), **events** (each message counts) and **actions** (Attraccess publishes a message). For many devices Attraccess [finds this out by itself](devices/self-defined-devices.md#find-devices).
3. [Flows](flows/overview.md) use the device with the six [device nodes](flows/device-nodes.md): start when a value changes, read a value, wait, or run an action.

Topics and payloads are written down once, in the device. Flows only choose the device and, for example, "Turn on".

> [!NOTE]
> Attraccess does not include a built-in MQTT broker. You need to run a separate broker such as Mosquitto, RabbitMQ, or HiveMQ.

## Getting Started

1. Set up an MQTT broker (or use an existing one)
2. [Connect Attraccess to the broker](devices/mqtt/server-setup.md)
3. Connect your machines and sensors to the same broker
4. Create the devices under **Devices** → **All devices** and test them there
5. Use them in flows, see the [examples](devices/mqtt/examples.md)

> [!TIP]
> For a pilot, connect a machine controller or relay to your MQTT broker and create a flow that enables the machine during an authorized usage session.

## See Also

- [Server Setup](devices/mqtt/server-setup.md) -- Connect Attraccess to an MQTT broker
- [Examples](devices/mqtt/examples.md) -- Practical MQTT integration examples
- [Self-Defined Devices](devices/self-defined-devices.md) -- All settings of an MQTT device
- [Flows & Automation](flows/overview.md) -- Create automation workflows
- [Device Nodes](flows/device-nodes.md) -- Use devices in flows
