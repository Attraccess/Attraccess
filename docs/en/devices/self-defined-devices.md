# Self-Defined Devices (HTTP and MQTT)

<!-- llms-description: How to define your own HTTP or MQTT device with connections, states, events and actions, test it, and find devices, with examples for Tasmota, Zigbee2MQTT, ESPHome and HTTP. -->

Any device with an HTTP or MQTT interface can become a [device](devices/overview.md) in Attraccess: you say once how it is reached, what can be read from it and what it can do. Every flow can then use it, without topics, addresses or passwords in the flow.

You need the permission **Manage Resources** (`resources.update`).

## Start

Open **Devices** → **All devices** and click **New device**. There are three ways to start:

| Way                                     | Use it when                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **[Start from a template](#templates)** | You have a common device, such as a Tasmota plug. The template fills in everything; change it freely |
| **[Find devices](#find-devices)**       | The device announces itself on an MQTT server for Home Assistant, as Zigbee2MQTT and ESPHome can     |
| **Start empty**                         | Anything else                                                                                        |

For MQTT, [connect the MQTT server](devices/mqtt/server-setup.md) first.

## The form

### Device

| Field                                              | Meaning                                                                                                                                                                                                                                  |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**                                           | Shown everywhere. You can change it at any time                                                                                                                                                                                          |
| **Type**                                           | Decides the icon and which devices are suggested first                                                                                                                                                                                   |
| **Manufacturer and model**                         | Optional, only for you                                                                                                                                                                                                                   |
| **The device reports itself whether it is online** | Many MQTT devices publish "online" and "offline" on a topic of their own (last will). Enter the topic and both texts. The device then counts as not reachable when it says so, **and has no values until it has said that it is online** |

### Connections

A connection says how the device is reached. Most devices need one; a device can also have several, for example MQTT for its values and HTTP for an action.

- **Add MQTT server**: choose one of your [MQTT servers](devices/mqtt/server-setup.md). Its login is stored with the server.
- **Add HTTP address**: the **Address** of the device, for example `http://192.168.1.20`. States and actions add their own path. **Login** is **None**, **Username and password** or **Access token** (sent as `Authorization: Bearer …`). Under **More settings** you can add **headers**; tick **Secret** for a header that holds a key.

**Test connection** checks an address. Any answer means that the connection works, except HTTP 401 and 403 (the login is wrong).

#### Suggestions from live messages

While the form is open, it listens to every MQTT server of its connections and suggests what it sees there. Each MQTT connection shows **Listening for messages on …** and how many topics were seen. **Pause** stops listening and keeps the suggestions so far; the form also stops while its browser tab is in the background.

- **Topic** fields list the topics seen on the server of their connection. Type part of a topic to narrow the list.
- **Where the value is** lists the places in the JSON messages of the topic, each with its last value, for example `ENERGY.Power — 12.4`.
- Fields for a text of the device (**Text that means on / off**, **Text of the device** of a choice, **Value** of an event, **Text when online** and **Text when offline**) list the values seen at that place.
- **Message** of an action shows the last messages on its topic. Click one to fill it in.

You can always type something else. Suggestions only come from messages that arrive while the form is open; messages the server keeps (retained) appear at once, others when the device sends next. Retained messages only come with a new subscription: while another form or the message explorer listens to the same server, or did so less than about a minute ago (for example before a reload), they do not come again. Then wait a minute and open the form again. Listening subscribes to `#`, like the [MQTT Message Explorer](devices/mqtt/message-explorer.md), needs the same permission (`resources.update`) and is written to the audit log as a message subscription. Nothing of it is stored. If the server refuses or too many listen at once, the connection says **Suggestions from live messages are not available right now**; the form works as before.

#### What is kept secret

Passwords, access tokens and headers marked as secret are stored encrypted. Attraccess never shows, exports or logs them again: the form only says **Stored. It is never shown.** To change one, click **Replace**.

- When you change the server in an address, enter its login again. This way a stored password is never sent to another server.
- A login belongs to its connection. It is not sent to other addresses, and not to another server a device redirects to.
- An address like `http://user:password@device` is refused. Use **Login** instead.

> [!WARNING]
> Only the login and secret headers are secret. **Everything else stays visible** to anyone who may edit devices or flows: paths, **query strings** such as `?apikey=…`, topics and message texts. They can also appear in flow logs. Use a login or a secret header for keys wherever the device allows it.

### States

A state is a value you can read, such as "On" or "Power".

| Field                                                | Meaning                                                                                                                                                                                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Connection**                                       | MQTT server: the device sends the value by itself. HTTP address: Attraccess asks for it                                                                                                                                             |
| **Topic** (MQTT)                                     | The topic on which the device reports the value, without `+` or `#`                                                                                                                                                                 |
| **Method**, **Path** (HTTP)                          | The request that answers the value                                                                                                                                                                                                  |
| **Where the value is**                               | For JSON: the place of the value, for example `ENERGY.Power` or `sensors[0].value`. A name with dots goes in brackets: `["power.total"]`. Empty: the whole text is the value                                                        |
| **Kind of value**                                    | **On or off**, **Number**, **One of several choices**, **Text**, **Date and time**                                                                                                                                                  |
| **Text that means on / off**                         | Only when the device uses unusual words. `on`, `true` and `1` mean on, `off`, `false` and `0` mean off                                                                                                                              |
| **Unit**, **Multiply by**                            | The unit to show, and a factor such as `0.001` to turn W into kW                                                                                                                                                                    |
| **Counter that only grows, such as an energy meter** | Tick it for meters. A reset of the counter then does not start a flow                                                                                                                                                               |
| **Ask every (seconds)** (HTTP)                       | Default 30, at least 5. Attraccess only asks while a flow watches the state or somebody looks at it. A flow with **Device health changed** has it ask one state per connection. States with the same request are asked for together |
| **Outdated after** (MQTT)                            | Minutes without a message after which the value no longer counts. Empty: the last value stays valid however long the device is silent. Set it for measured values                                                                   |

**Read now** shows the answer of the device and the value Attraccess takes from it. **Topic**, **Where the value is** and the texts suggest what the MQTT server sent (see [Suggestions from live messages](#suggestions-from-live-messages)).

### Events

An event is something that happens once, such as a button press or a scanned code. Events need an MQTT server.

- **Topic**: every message on it is the event. `+` stands for any one level, `#` for everything below. Topics that only partly overlap, such as `plug/+/state` and `plug/a/+`, can make some brokers deliver a message twice, so the event happens twice. Use one wider topic or separate ones.
- **Only messages with a certain value count**: for example only those where `action` is `single`.
- **Messages the MQTT server kept count too**: off by default. A server can keep (retain) the last message of a topic and send it again whenever Attraccess connects. Turned on, the event can happen right after a start of Attraccess.

A flow gets `data.topic` and `data.payload` of the message. Text that is valid JSON is read as JSON.

**Listen for 30 seconds** shows the first message that counts, and those that do not. The fields suggest topics, places and values seen on the server; for a topic with `+` or `#` they come from all topics it matches.

### Actions

An action is something the device can do, such as switching on: an MQTT message or an HTTP request.

| Field                                            | Meaning                                                                                                                                                                                      |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**, **Message** (MQTT)                    | What is sent, and where                                                                                                                                                                      |
| **The MQTT server keeps the message**            | Whether the message is sent as retained. For commands, usually **No**: a kept "ON" would switch the device on again when it reconnects                                                       |
| **The device answers on a topic**                | The topic of the answer and how long to wait (default 10 seconds). The action then only counts as done when an answer arrives. Attraccess listens before it sends, and ignores kept messages |
| **Method**, **Path**, **Content to send** (HTTP) | The request. `Content-Type: application/json` is a header you add yourself if the device needs it                                                                                            |
| **Wait until the device or server answered**     | On by default. Off: the flow goes on at once, and a failure only appears in the log                                                                                                          |
| **Give up after (seconds)**                      | 30 for new actions. Empty: no limit. Everything that started the flow waits that long too                                                                                                    |

**Try it** asks **Really run …?** and then **really does it**. Make sure nobody is in danger.

#### When an action counts as done

| What happens                                              | In the flow                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| HTTP: an answer with a status from 200 to 299             | **Done**. `data` is the answer                                                             |
| HTTP: any other status, for example 404 or 500            | **Failed**, with the status as the reason. `data` is `null`                                |
| HTTP: no answer in time, or the connection broke          | **Failed**. The device may have acted or not                                               |
| HTTP: the device cannot be reached                        | **Failed**. Nothing was sent                                                               |
| MQTT without an answer topic: the server took the message | **Done**. This only means that the message was sent, **not that the device did something** |
| MQTT with an answer topic: the answer came                | **Done**. `data` has the `topic` and `payload` of the answer                               |
| MQTT with an answer topic: no answer in time              | **Failed**. The device may have acted or not                                               |
| MQTT: the server is not connected                         | **Failed**. Nothing was sent                                                               |

An action is never repeated by itself.

#### Inputs

With **Inputs** a flow passes values to an action, for example a brightness or a text. Insert an input with **Insert input**; it appears as `{{args.brightness}}` in the topic, path, message or content.

- Kinds: text, number (with limits and step), yes or no, one of several choices, color (`#rrggbb`), duration in seconds.
- An input that has to be filled in needs a value in the flow, or a **Preset value**.
- The value is inserted **as it is**. In a JSON message, put quotes around a text yourself: `{"name": "{{args.name}}"}`. In an address, characters such as spaces are not converted.

### Keys

Every state, event, action and input has a **Key** under **More settings**. Flows find it by this key, so it cannot be changed after saving. The name can be changed at any time.

## Templates

Each template asks for a few things and then opens the filled-in form.

| Template                | What you get                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tasmota plug (MQTT)** | Online state, on/off, power, energy counter, voltage, current; switch on, off, toggle, ask for the switch state. Switching waits for the answer of the plug |
| **Zigbee2MQTT plug**    | On/off, power, energy counter, voltage, current; switch on, off, toggle                                                                                     |
| **Zigbee2MQTT sensor**  | Temperature and humidity, a contact, motion or a water leak, with the battery                                                                               |
| **Switch (HTTP)**       | Switch on and off with two paths, and the state if the device tells it                                                                                      |
| **Switch (MQTT)**       | Switch on and off with two texts on one topic, and the state if the device tells it                                                                         |
| **ESPHome over MQTT**   | Online state, a switch, a power sensor and an energy sensor                                                                                                 |

## Find devices

Many devices announce themselves for Home Assistant ("MQTT discovery"), and Attraccess understands this too.

1. Turn on the announcement in the device. In Zigbee2MQTT this is the Home Assistant integration. In ESPHome it is on by default with `mqtt:`. In Tasmota it is the command `SetOption19 1`, if your version still has it; otherwise use the [Tasmota template](#tasmota-plug).
2. Open **Devices** → **All devices** → **Find devices** and choose the MQTT server. Keep the **Topic prefix** `homeassistant` unless you changed it in the devices.
3. Click **Search**. It takes a few seconds.
4. Select the devices you want and add them. Devices you have already added are marked.

The result is an ordinary self-defined device that you can change. Attraccess does not follow later changes of the announcement: add the device again if it changed a lot.

**Supported:** switches, lights (on/off and brightness), sensors, on/off sensors, covers (open, close, stop, position), locks, numbers, selections and buttons.

**Not supported:** other kinds of entities, values that Home Assistant calculates with a longer template, light colors, white tones and effects, the tilt of slats, locks that need a code, on/off sensors that switch themselves off after a time, and messages that are not text. If a device reports its online state on several topics, only a part is taken over. The list shows what is left out and why.

## Examples

### Tasmota plug

1. In Tasmota open **Configuration** → **MQTT**. Enter your MQTT server and note the **Topic**, for example `tasmota_1A2B3C`.
2. In Attraccess choose **New device** → **Tasmota plug (MQTT)**, the MQTT server, and enter the topic. Click **Continue**, check the name and click **Create device**.
3. On the device page, the plug shows **Reachable** and its values.

The template uses Tasmota's usual topics:

| Topic                        | Used for                                                           |
| ---------------------------- | ------------------------------------------------------------------ |
| `tele/tasmota_1A2B3C/LWT`    | Online state (`Online`, `Offline`)                                 |
| `stat/tasmota_1A2B3C/POWER`  | On or off, and the answer to a switch command                      |
| `tele/tasmota_1A2B3C/SENSOR` | `ENERGY.Power`, `ENERGY.Total`, `ENERGY.Voltage`, `ENERGY.Current` |
| `cmnd/tasmota_1A2B3C/POWER`  | `ON`, `OFF`, `TOGGLE`                                              |

If you changed the **Full Topic** in Tasmota, change the topics in the form.

Tasmota sends its measurements only every five minutes. For limits such as "power above 100 W" set `PowerDelta` in Tasmota, so it also reports every larger change. **For billing**, let Attraccess ask the plug instead, so it gets the counter of this moment: add an HTTP address `http://<address of the plug>` to the device and a state with

| Field                  | Value                                           |
| ---------------------- | ----------------------------------------------- |
| **Path**               | `/cm?cmnd=Status%2010`                          |
| **Where the value is** | `StatusSNS.ENERGY.Total`                        |
| **Kind of value**      | Number, unit `kWh`, **Counter that only grows** |

### Zigbee2MQTT sensor

1. Choose **New device** → **Zigbee2MQTT sensor**, the MQTT server, and enter the **Friendly name** as shown in Zigbee2MQTT, for example `door_workshop`.
2. Choose what it measures, for example **Door or window contact**.
3. Tick **Availability is switched on in Zigbee2MQTT** only if it is. It is off by default there, and then the device would never count as online here.

The device reads `zigbee2mqtt/door_workshop`. For a Zigbee button, add an event instead: topic `zigbee2mqtt/button_laser`, **Only messages with a certain value count**, place `action`, value `single`.

### A device with a web interface

A relay box answers `GET /api/status` with `{"relay": {"on": true, "watts": 12.5}}` and switches with `POST /api/relay`. It wants an access token.

1. **New device** → **Start empty**, name it, type **Plug or switch**.
2. **Add HTTP address**: `http://192.168.1.30`, login **Access token**, and the token. Click **Test connection**.
3. **Add state** "On": path `/api/status`, **Where the value is** `relay.on`, kind **On or off**. Click **Read now**.
4. **Add state** "Power": the same path, `relay.watts`, kind **Number**, unit `W`. Both states use one request.
5. **Add action** "Switch on": method `POST`, path `/api/relay`, **Content to send** `{"on": true}`, and under **More settings** the header `Content-Type` with `application/json`. Do the same for "Switch off" with `false`.
6. **Create device**.

The same way you can send a message to a chat or any other web service: an action with an input "Text" and the content `{"text": "{{args.text}}"}`.

### ESPHome

1. Give the board an `mqtt:` section in its ESPHome configuration, with your MQTT server and a `topic_prefix`, for example `laser`.
2. Choose **New device** → **ESPHome over MQTT**, enter the prefix and the names of the switch and the sensors as in their topics: `relay` for `laser/switch/relay/state`.

Other sensors of the board are at `laser/sensor/<name>/state`: add them as further states.

## When a device counts as not reachable

| Situation                                                                   | Result                                                              |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| None of the connections the device uses works                               | **Not reachable**                                                   |
| The device says that it is offline                                          | **Not reachable**. None of its MQTT values count                    |
| The device has not yet said that it is online, or has not sent anything yet | **Unknown**. It has no MQTT values yet                              |
| An HTTP request is answered with an error status, and nothing else works    | **Fault**                                                           |
| All values are older than **Outdated after**                                | **Outdated**                                                        |
| The device has only HTTP actions and no states                              | **Unknown**: Attraccess never asks it anything                      |
| The MQTT server is disconnected                                             | Every value over this server is **Not available**                   |
| An answer does not fit, for example a text where a number is expected       | Only this value is **Not available**. It is never taken as 0 or off |

When the connection is back, the first values are the new starting point. They start no flow, unless a node is set to [check the current value after an interruption](flows/device-nodes.md#after-an-interruption).

## Changing and deleting

- Changes apply at once to every flow that uses the device. Nothing has to be restarted, also not after a change of the MQTT server.
- Deleting a device also deletes its stored logins. Attraccess names the flows that use it first.
- An MQTT server cannot be deleted while devices use it. Attraccess names them.
- Creating, changing, deleting and trying out a device is recorded in the [audit log](settings/audit-log.md), without any secret.

## Limits

| What                                               | Limit                                                        |
| -------------------------------------------------- | ------------------------------------------------------------ |
| Asking for a state over HTTP                       | Every 5 seconds at most, every 30 seconds by default         |
| Answer to a state                                  | 10 seconds, 1 MiB                                            |
| Answer to an action                                | 10 MiB                                                       |
| HTTP action that does not wait for the answer      | Ends after 30 seconds at the latest                          |
| Connections of a device                            | 100                                                          |
| States, events and actions of a device             | 500 of each                                                  |
| Inputs of an action, headers of a request          | 50 each                                                      |
| Answers to MQTT actions with the same answer topic | One at a time: a second action waits until the first is over |

## See Also

- [Devices](devices/overview.md) -- What a device is, the Devices page
- [Device Nodes](flows/device-nodes.md) -- Use the device in flows
- [MQTT Server Setup](devices/mqtt/server-setup.md) -- Connect an MQTT server
- [MQTT Message Explorer](devices/mqtt/message-explorer.md) -- Find out what a device sends
