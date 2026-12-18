# MQTT Devices

<!-- llms-description: How to add and set up an MQTT device: find it on your MQTT servers or define it with availability, states, events and actions, with examples for Tasmota, Zigbee2MQTT and ESPHome. -->

An **MQTT device** is any device that talks over one of your [MQTT servers](devices/mqtt/server-setup.md) and becomes a [device](devices/overview.md) in Attraccess: you say once which topics it uses, what can be read from it and what it can do. Every flow can then use it, without topics or passwords in the flow. For devices with a web interface, see [HTTP Devices](devices/http-devices.md).

You need the permission **Manage Resources** (`resources.update`). [Connect the MQTT server](devices/mqtt/server-setup.md) first.

## Start

Open **Devices** → **All devices** and click **Add device**. Choose **MQTT device**; its page (`/devices/new/mqtt`) opens.

1. **Found on your MQTT servers** comes first. Attraccess searches all your MQTT servers at once, and each found device says on which server it was found. Choose the ones you want: see [Find devices](#find-devices).
2. Click **My device is not listed** if yours is not among them. Then choose **[Start from a template](#templates)** or **Start empty**. Attraccess asks for the MQTT server only here, and not when you have just one.

When the device is created, its [device page](devices/overview.md#the-device-page) opens.

## The form

The form has six cards: **General**, **MQTT server**, **Availability**, **States**, **Events** and **Actions**. A new device is entered in them on the add page and saved with **Create device**. A device that exists is changed on its page under **Settings**: there the same cards follow, **General** (name, type, model) first, with one **Save**. Changes you have not saved are lost when you leave, and Attraccess asks before.

### General

| Field                      | Meaning                                                |
| -------------------------- | ------------------------------------------------------ |
| **Name**                   | Shown everywhere. You can change it at any time        |
| **Type**                   | Decides the icon and which devices are suggested first |
| **Manufacturer and model** | Optional, only for you                                 |

### MQTT server

An MQTT device uses exactly one of your [MQTT servers](devices/mqtt/server-setup.md). Its login is stored with the server, so the device holds no password. A device that has to use two servers is two devices.

> [!WARNING]
> **Topics and message texts stay visible** to anyone who may edit devices or flows, and can appear in flow logs. Do not put keys or passwords into them where the device allows another way.

#### Suggestions from live messages

While the form is open, it listens to the device's MQTT server and suggests what it sees there. The **MQTT server** card shows **Listening for messages on …** and how many topics were seen. **Pause** stops listening and keeps the suggestions so far; the form also stops while its browser tab is in the background.

- **Topic** fields list the topics seen on the server. Type part of a topic to narrow the list.
- **Where the value is** lists the places in the JSON messages of the topic, each with its last value, for example `ENERGY.Power — 12.4`.
- Fields for a text of the device (**Text that means on / off**, **Text of the device** of a choice, **Value** of an event, **Text when online** and **Text when offline**) list the values seen at that place.
- **Message** of an action shows the last messages on its topic. Click one to fill it in.

You can always type something else. Suggestions only come from messages that arrive while the form is open; messages the server keeps (retained) appear at once, others when the device sends next. Retained messages only come with a new subscription: while another form or the message explorer listens to the same server, or did so less than about a minute ago (for example before a reload), they do not come again. Then wait a minute and open the form again. Listening subscribes to `#`, like the [MQTT Message Explorer](devices/mqtt/message-explorer.md), needs the same permission (`resources.update`) and is written to the audit log as a message subscription. Nothing of it is stored. If the server refuses or too many listen at once, the card says **Suggestions from live messages are not available right now**; the form works as before.

### Availability

| Field                                              | Meaning                                                                                                                                                                                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The device reports itself whether it is online** | Many MQTT devices publish "online" and "offline" on a topic of their own (last will). Enter the topic and both texts. The device then counts as not reachable when it says so, **and has no values until it has said that it is online** |

### States

A state is a value you can read, such as "On" or "Power".

| Field                                                | Meaning                                                                                                                                                                      |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**                                            | The topic on which the device reports the value, without `+` or `#`                                                                                                          |
| **Where the value is**                               | For JSON: the place of the value, for example `ENERGY.Power` or `sensors[0].value`. A name with dots goes in brackets: `["power.total"]`. Empty: the whole text is the value |
| **Kind of value**                                    | **On or off**, **Number**, **One of several choices**, **Text**, **Date and time**                                                                                           |
| **Text that means on / off**                         | Only when the device uses unusual words. `on`, `true` and `1` mean on, `off`, `false` and `0` mean off                                                                       |
| **Unit**, **Multiply by**                            | The unit to show, and a factor such as `0.001` to turn W into kW                                                                                                             |
| **Counter that only grows, such as an energy meter** | Tick it for meters. A reset of the counter then does not start a flow                                                                                                        |
| **Outdated after**                                   | Minutes without a message after which the value no longer counts. Empty: the last value stays valid however long the device is silent. Set it for measured values            |

**Read now** shows what the device sent and the value Attraccess takes from it. **Topic**, **Where the value is** and the texts suggest what the MQTT server sent (see [Suggestions from live messages](#suggestions-from-live-messages)).

### Events

An event is something that happens once, such as a button press or a scanned code.

- **Topic**: every message on it is the event. `+` stands for any one level, `#` for everything below. Topics that only partly overlap, such as `plug/+/state` and `plug/a/+`, can make some brokers deliver a message twice, so the event happens twice. Use one wider topic or separate ones.
- **Only messages with a certain value count**: for example only those where `action` is `single`.
- **Messages the MQTT server kept count too**: off by default. A server can keep (retain) the last message of a topic and send it again whenever Attraccess connects. Turned on, the event can happen right after a start of Attraccess.

A flow gets `data.topic` and `data.payload` of the message. Text that is valid JSON is read as JSON.

**Listen for 30 seconds** shows the first message that counts, and those that do not. The fields suggest topics, places and values seen on the server; for a topic with `+` or `#` they come from all topics it matches.

### Actions

An action is something the device can do, such as switching on: an MQTT message that Attraccess publishes.

| Field                                        | Meaning                                                                                                                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**, **Message**                       | What is sent, and where                                                                                                                                                                      |
| **The MQTT server keeps the message**        | Whether the message is sent as retained. For commands, usually **No**: a kept "ON" would switch the device on again when it reconnects                                                       |
| **The device answers on a topic**            | The topic of the answer and how long to wait (default 10 seconds). The action then only counts as done when an answer arrives. Attraccess listens before it sends, and ignores kept messages |
| **Wait until the device or server answered** | On by default. Off: the flow goes on at once, and a failure only appears in the log                                                                                                          |
| **Give up after (seconds)**                  | 30 for new actions. Empty: no limit. Everything that started the flow waits that long too                                                                                                    |

**Try it** asks **Really run …?** and then **really does it**. Make sure nobody is in danger. A saved device can also be tried on the **Overview** of its page: see [Test actions](devices/overview.md#the-device-page).

#### When an action counts as done

| What happens                                         | In the flow                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Without an answer topic: the server took the message | **Done**. This only means that the message was sent, **not that the device did something** |
| With an answer topic: the answer came                | **Done**. `data` has the `topic` and `payload` of the answer                               |
| With an answer topic: no answer in time              | **Failed**. The device may have acted or not                                               |
| The server is not connected                          | **Failed**. Nothing was sent                                                               |

An action is never repeated by itself.

#### Inputs

With **Inputs** a flow passes values to an action, for example a brightness or a text. Insert an input with **Insert input**; it appears as `{{args.brightness}}` in the topic, path, message or content.

- Kinds: text, number (with limits and step), yes or no, one of several choices, color (`#rrggbb`), duration in seconds.
- An input that has to be filled in needs a value in the flow, or a **Preset value**.
- The value is inserted **as it is**. In a JSON message, put quotes around a text yourself: `{"name": "{{args.name}}"}`.

### Keys

Every state, event, action and input has a **Key** under **More settings**. Flows find it by this key, so it cannot be changed after saving. The name can be changed at any time.

## Templates

Each template asks for a few things and then opens the filled-in form.

| Template                | What you get                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tasmota plug (MQTT)** | Online state, on/off, power, energy counter, voltage, current; switch on, off, toggle, ask for the switch state. Switching waits for the answer of the plug |
| **Zigbee2MQTT plug**    | On/off, power, energy counter, voltage, current; switch on, off, toggle                                                                                     |
| **Zigbee2MQTT sensor**  | Temperature and humidity, a contact, motion or a water leak, with the battery                                                                               |
| **Switch (MQTT)**       | Switch on and off with two texts on one topic, and the state if the device tells it                                                                         |
| **ESPHome over MQTT**   | Online state, a switch, a power sensor and an energy sensor                                                                                                 |

## Find devices

Many devices announce themselves for Home Assistant ("MQTT discovery"), and Attraccess understands this too.

1. Turn on the announcement in the device. In Zigbee2MQTT this is the Home Assistant integration. In ESPHome it is on by default with `mqtt:`. In Tasmota it is the command `SetOption19 1`, if your version still has it; otherwise use the [Tasmota template](#tasmota-plug).
2. Open **Devices** → **All devices** → **Add device** → **MQTT device**. Attraccess searches all your MQTT servers at once and shows **Found on your MQTT servers** ("Searching… This takes a few seconds."). Each device names its server (**on** …). Servers that could not be searched are listed with the reason.
3. Under **Advanced** you can change the **Topic prefix**. Keep `homeassistant` unless you changed it in the devices. **Search again** repeats the search.
4. Click **Add** at the device you want, check the name and confirm with **Add device**. Devices you have already added are marked **Already added as**.

The result is an ordinary MQTT device that you can change. Attraccess does not follow later changes of the announcement: add the device again if it changed a lot.

**Supported:** switches, lights (on/off and brightness), sensors, on/off sensors, covers (open, close, stop, position), locks, numbers, selections and buttons.

**Not supported:** other kinds of entities, values that Home Assistant calculates with a longer template, light colors, white tones and effects, the tilt of slats, locks that need a code, on/off sensors that switch themselves off after a time, and messages that are not text. If a device reports its online state on several topics, only a part is taken over. The list shows what is left out and why.

## Examples

### Tasmota plug

1. In Tasmota open **Configuration** → **MQTT**. Enter your MQTT server and note the **Topic**, for example `tasmota_1A2B3C`.
2. In Attraccess choose **Add device** → **MQTT device** → **My device is not listed** → **Tasmota plug (MQTT)**, the MQTT server, and enter the topic. Click **Continue**, check the name and click **Create device**.
3. On the device page, the plug shows **Reachable** and its values under **Current values**.

The template uses Tasmota's usual topics:

| Topic                        | Used for                                                           |
| ---------------------------- | ------------------------------------------------------------------ |
| `tele/tasmota_1A2B3C/LWT`    | Online state (`Online`, `Offline`)                                 |
| `stat/tasmota_1A2B3C/POWER`  | On or off, and the answer to a switch command                      |
| `tele/tasmota_1A2B3C/SENSOR` | `ENERGY.Power`, `ENERGY.Total`, `ENERGY.Voltage`, `ENERGY.Current` |
| `cmnd/tasmota_1A2B3C/POWER`  | `ON`, `OFF`, `TOGGLE`                                              |

If you changed the **Full Topic** in Tasmota, change the topics in the form.

Tasmota sends its measurements only every five minutes. For limits such as "power above 100 W" set `PowerDelta` in Tasmota, so it also reports every larger change. **For billing**, let Attraccess ask the plug instead, so it gets the counter of this moment: add an [HTTP device](devices/http-devices.md#examples) for the same plug that reads `StatusSNS.ENERGY.Total` from `/cm?cmnd=Status%2010`.

### Zigbee2MQTT sensor

1. Choose **Add device** → **MQTT device** → **My device is not listed** → **Zigbee2MQTT sensor**, the MQTT server, and enter the **Friendly name** as shown in Zigbee2MQTT, for example `door_workshop`.
2. Choose what it measures, for example **Door or window contact**.
3. Tick **Availability is switched on in Zigbee2MQTT** only if it is. It is off by default there, and then the device would never count as online here.

The device reads `zigbee2mqtt/door_workshop`. For a Zigbee button, add an event instead: topic `zigbee2mqtt/button_laser`, **Only messages with a certain value count**, place `action`, value `single`.

### ESPHome

1. Give the board an `mqtt:` section in its ESPHome configuration, with your MQTT server and a `topic_prefix`, for example `laser`.
2. Choose **Add device** → **MQTT device** → **My device is not listed** → **ESPHome over MQTT**, enter the prefix and the names of the switch and the sensors as in their topics: `relay` for `laser/switch/relay/state`.

Other sensors of the board are at `laser/sensor/<name>/state`: add them as further states.

## When a device counts as not reachable

| Situation                                                                   | Result                                                              |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| The device says that it is offline                                          | **Not reachable**. None of its MQTT values count                    |
| The device has not yet said that it is online, or has not sent anything yet | **Unknown**. It has no MQTT values yet                              |
| All values are older than **Outdated after**                                | **Outdated**                                                        |
| The device has only actions and no states                                   | **Unknown**: Attraccess has nothing to judge by                     |
| The MQTT server is disconnected                                             | Every value over this server is **Not available**                   |
| An answer does not fit, for example a text where a number is expected       | Only this value is **Not available**. It is never taken as 0 or off |

When the connection is back, the first values are the new starting point. They start no flow, unless a node is set to [check the current value after an interruption](flows/device-nodes.md#after-an-interruption).

## Changing and deleting

- Open the device (⋮ menu of the list → **Edit**, or its page → **Settings**), change the cards and click **Save**.
- Changes apply at once to every flow that uses the device. Nothing has to be restarted, also not after a change of the MQTT server.
- **Delete** is in the header of the device page and in the ⋮ menu of the list. Attraccess names the flows that use the device first.
- An MQTT server cannot be deleted while devices use it. Attraccess names them.
- Creating, changing, deleting, renaming and trying out a device is recorded in the [audit log](settings/audit-log.md), without any secret.

## After updating

Devices you defined before HTTP and MQTT devices became two kinds were one kind. The update moves every one to its kind: a device that only used MQTT is now an MQTT device. A device that used several MQTT servers is split by server, and one that used HTTP and MQTT is split in two, named `<name> (HTTP)` and `<name> (MQTT)` (with several servers `<name> (MQTT <server>)`). The half with more states and actions keeps the original ID, the HTTP half on a tie. Flows are pointed to the half that has the state, event or action they use. A flow node that names none of them, such as a health node, stays with the device that kept the ID. The **Devices** list shows a notice that names the split devices and how many flow nodes could not be assigned. Check these flows, then click **Dismiss**. The update cannot be undone: restore your backup to go back.

## Limits

| What                                               | Limit                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| States, events and actions of a device             | 500 of each                                                  |
| Inputs of an action                                | 50                                                           |
| Answers to MQTT actions with the same answer topic | One at a time: a second action waits until the first is over |

## See Also

- [Devices](devices/overview.md) -- What a device is, the Devices page
- [HTTP Devices](devices/http-devices.md) -- Devices with a web interface
- [Device Nodes](flows/device-nodes.md) -- Use the device in flows
- [MQTT Server Setup](devices/mqtt/server-setup.md) -- Connect an MQTT server
- [MQTT Message Explorer](devices/mqtt/message-explorer.md) -- Find out what a device sends
