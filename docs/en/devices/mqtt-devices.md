# MQTT Devices

<!-- llms-description: How to add an MQTT device: find it on your MQTT servers, start from a template (Tasmota, ESPHome) or define its states, events and actions yourself. -->

An **MQTT device** is a device that sends and receives messages over one of your [MQTT servers](devices/mqtt/server-setup.md): Tasmota plugs, Zigbee sensors behind Zigbee2MQTT, ESPHome boards and many more. New to MQTT? Read [what MQTT is](devices/mqtt/overview.md) first.

![The page Add a new MQTT device with three devices found on the MQTT server](../../_media/app/en/devices-mqtt-found.webp)

```mermaid
flowchart TD
  accTitle: Three ways to add an MQTT device
  start([Add device → MQTT device]) --> found{{Is it under<br/>Found on your MQTT servers?}}
  found -->|yes| add[Press Add]
  found -->|no| template{{Is there a template?}}
  template -->|yes| fill[Enter its topic or name]
  template -->|no| empty[Start empty and<br/>define it yourself]
```

You need the permission **Update Resources** (`resources.update`) and a [connected MQTT server](devices/mqtt/server-setup.md).

## Find devices

Many devices announce themselves for Home Assistant ("MQTT discovery"). Attraccess understands these announcements too.

1. Turn on the announcement in the device:
   - **Zigbee2MQTT:** switch on the Home Assistant integration.
   - **ESPHome:** it is on by default with `mqtt:`.
   - **Tasmota:** run the command `SetOption19 1`. If your version no longer has it, use the [template](#tasmota-plug).
2. Open **Devices** → **All devices** → **Add device** → **MQTT device**. Attraccess searches all your MQTT servers for a few seconds.
3. Press **Add** at your device, check the name and confirm with **Add device**.

If a device is missing, press **Search again**. Under **Advanced** you can change the **Topic prefix**; keep `homeassistant` unless you changed it in the devices. The list says which server could not be searched, and which parts of a device cannot be taken over.

> [!NOTE]
> **With RabbitMQ the search usually finds nothing.** The search reads announcements that the MQTT server has kept, and RabbitMQ does not hand these out to a search. Restart the device while the search runs, or use a template. Mosquitto has no such limit.

Later changes of the announcement are not followed: add the device again if it changed a lot.

Found devices show a [picture](devices/overview.md#pictures-of-devices) if Attraccess recognizes them: the logo of Zigbee2MQTT, Tasmota or ESPHome.

## Templates

Press **My device is not listed**. Choose the template, the MQTT server (only asked when you have several) and enter what it asks for. Press **Continue**, check the name and press **Create device**.

| Template                | What you get                                                             |
| ----------------------- | ------------------------------------------------------------------------ |
| **Tasmota plug (MQTT)** | On/off, power, energy counter, voltage, current, online state; switching |
| **ESPHome over MQTT**   | Online state, a switch, a power sensor and an energy sensor              |
| **Switch (MQTT)**       | Anything that switches with two texts on one topic                       |

### Tasmota plug

1. In Tasmota open **Configuration** → **MQTT**, enter your MQTT server and note the **Topic**, for example `tasmota_1A2B3C`.
2. In Attraccess choose the template **Tasmota plug (MQTT)** and enter that topic.

If you changed the **Full Topic** in Tasmota, change the topics in the form too.

Tasmota sends measurements only every five minutes. For limits such as "power above 100 W" set `PowerDelta` in Tasmota, so it also reports larger changes at once. **For billing**, add the same plug as an [HTTP device](devices/http-devices.md#examples): then Attraccess asks for the counter at the right moment.

### Zigbee2MQTT

Use the [Zigbee2MQTT plugin](plugins/zigbee2mqtt/overview.md): it offers the devices of Zigbee2MQTT without topics to type. Devices that you added as MQTT devices before keep working, and you can [replace them by their Zigbee device](plugins/zigbee2mqtt/overview.md#replace-mqtt-devices): your flows then use the Zigbee device.

### ESPHome

1. Give the board an `mqtt:` section with your MQTT server and a `topic_prefix`, for example `laser`.
2. Choose **ESPHome over MQTT** and enter the prefix and the names as in the topics: `relay` for `laser/switch/relay/state`.

Add further sensors as further states: `laser/sensor/<name>/state`.

## Define a device yourself

**Start empty** opens the form. An existing device has the same cards on its page under **Settings**. Changes apply at once to every flow that uses the device.

> [!TIP]
> While the form is open, it listens to the MQTT server and **suggests topics, places and values** it sees. Press a button on the device, and what it sends appears in the lists. If a list stays empty, wait for the next message of the device.

> [!WARNING]
> **Topics and messages stay visible** to anyone who may edit devices or flows, and can appear in flow logs. Do not put passwords into them. The login of the MQTT server is stored with the server and stays hidden.

### Availability

Many devices publish "online" and "offline" on a topic of their own. Tick **The device reports itself whether it is online** and enter the topic and both texts. The device then has no values until it has said that it is online.

### States

A state is a value you can read, such as "Power".

| Field                                                | Meaning                                                                                                                                                   |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**                                            | Where the device reports the value, without `+` or `#`                                                                                                    |
| **Where the value is**                               | For JSON the place of the value, for example `ENERGY.Power` or `sensors[0].value`; a name with dots in brackets: `["power.total"]`. Empty: the whole text |
| **Kind of value**                                    | On or off, number, one of several choices, text, or date and time                                                                                         |
| **Text that means on / off**                         | Only for unusual words. `on`, `true`, `1` and `off`, `false`, `0` are understood                                                                          |
| **Unit**, **Multiply by**                            | The unit to show, and a factor: `0.001` turns W into kW                                                                                                   |
| **Counter that only grows, such as an energy meter** | Tick it for meters. A reset of the counter then does not start a flow                                                                                     |
| **Outdated after**                                   | Minutes of silence after which the value no longer counts. Set it for measured values. Empty: the last value counts forever                               |

**Read now** shows what the device sent and what Attraccess takes from it.

### Events

An event is something that happens once, such as a button press.

- **Topic**: every message on it is the event. `+` stands for one level, `#` for everything below. Avoid topics that overlap, such as `plug/+/state` and `plug/a/+`: the event can then happen twice.
- **Only messages with a certain value count**, for example only `action` = `single`.
- **Messages the MQTT server kept count too** is off by default. Turned on, an old message can start a flow when Attraccess starts.

**Listen for 30 seconds** shows which message counts and which does not. In a flow, `data.topic` and `data.payload` hold the message.

### Actions

An action is a message that Attraccess sends, for example to switch on.

| Field                                        | Meaning                                                                                     |
| -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Topic**, **Message**                       | What is sent, and where                                                                     |
| **The MQTT server keeps the message**        | Usually **No**: a kept "ON" would switch the device on again when it reconnects             |
| **The device answers on a topic**            | The action then only counts as done when the answer arrives in time (10 seconds by default) |
| **Wait until the device or server answered** | On by default. Off: the flow goes on at once, and a failure only appears in the log         |
| **Give up after (seconds)**                  | 30 for new actions. Everything that started the flow waits that long too. Empty: no limit   |

> [!WARNING]
> Without an answer topic, "done" only means that the message was sent, **not that the device did something**. A flow never repeats an action by itself; only [after an interruption](devices/overview.md#after-an-interruption) Attraccess restores what the action set last, if it [sets a state](#sets-state).

**Try it** really runs the action. Make sure nobody is in danger.

#### Inputs

With **Inputs** a flow passes a value to an action, for example a brightness. **Insert input** puts it into the topic or message as `{{args.brightness}}`. It is inserted as it is: in JSON, write the quotes around a text yourself, `{"name": "{{args.name}}"}`. An input that has to be filled in needs a value in the flow or a **Preset value**.

#### Sets state

Under **Sets state** you say which lasting state an action leaves the device in, for example _on_ or the brightness from an input. Attraccess can then [restore it after an interruption](devices/overview.md#after-an-interruption). Do not add a state for anything that must never happen by itself: opening, unlocking, toggling, a pulse, or a relay that switches itself off again, such as one for a door opener.

Templates and **Find devices** fill it in for switches and lights. Two actions with exactly the keys `on` and `off` count as on and off by themselves: Attraccess restores them even if you enter nothing here. You can change this for each device under [**After an interruption**](devices/overview.md#after-an-interruption). For all other actions, nothing is restored until you add a state.

### Keys

Flows find a state, event, action or input by its **Key** (under **More settings**). It cannot be changed after saving; the name can.

## When a device counts as not reachable

| Situation                                       | Shown as                                      |
| ----------------------------------------------- | --------------------------------------------- |
| The device says that it is offline              | **Not reachable**                             |
| It has not sent anything yet                    | **Unknown**                                   |
| All values are older than **Outdated after**    | **Outdated**                                  |
| It has only actions and no states               | **Unknown**                                   |
| The MQTT server is disconnected                 | Its values are **Not available**              |
| A value does not fit, such as text for a number | Only this value is **Not available**, never 0 |

When the connection is back, the first values start no flow, unless a node is set to [check the current value after an interruption](flows/device-nodes.md#after-an-interruption).

A device without an **Availability** topic does not say that it was away. What flows set is then restored only after the MQTT server or Attraccess was gone, or after its values were **Outdated**.

## Limits

- One device uses one MQTT server. A device on two servers is two devices.
- Up to 500 states, 500 events and 500 actions per device, and 50 inputs per action.
- Actions with the same answer topic run one after the other.
- The search takes over switches, lights (on/off and brightness), sensors, covers, locks, numbers, selections and buttons. Not taken over: light colors, slat tilt, locks that need a code, and values that Home Assistant calculates with a longer template.
