# HTTP Devices

<!-- llms-description: How to add and set up an HTTP device: address and login, states read over HTTP, actions as HTTP requests, with an example, limits and what happens after the update. -->

An **HTTP device** is any device or web service with an HTTP interface that becomes a [device](devices/overview.md) in Attraccess: you say once how it is reached, what can be read from it and what it can do. Every flow can then use it, without addresses or passwords in the flow. For devices that talk over an MQTT server, see [MQTT Devices](devices/mqtt-devices.md).

You need the permission **Manage Resources** (`resources.update`).

## Start

Open **Devices** → **All devices** and click **Add device**. Choose **HTTP device**; its page (`/devices/new/http`) opens. There is nothing to search for, so the ways to start are shown at once:

- **Start from a template**: **Switch (HTTP)** switches on and off with two paths, and reads the state if the device tells it. It asks for a few things and then opens the filled-in form.
- **Something else** → **Start empty**: you define the device yourself.

When the device is created, its [device page](devices/overview.md#the-device-page) opens.

## The form

The form has four cards: **Device**, **Connection**, **States** and **Actions**. An HTTP device has no events and cannot report itself whether it is online. A new device is entered in the cards on the add page and saved with **Create device**. A device that exists is changed on its page under **Settings**: there **General** (the name) is followed by the same cards with one **Save**. Changes you have not saved are lost when you leave, and Attraccess asks before.

### Device

| Field                      | Meaning                                                |
| -------------------------- | ------------------------------------------------------ |
| **Name**                   | Shown everywhere. You can change it at any time        |
| **Type**                   | Decides the icon and which devices are suggested first |
| **Manufacturer and model** | Optional, only for you                                 |

### Connection

The connection says how the device is reached. Click **Set up the address**:

- **Address** of the device, for example `http://192.168.1.20`. States and actions add their own path.
- **Login** is **None**, **Username and password** or **Access token** (sent as `Authorization: Bearer …`).
- Under **More settings** you can add **headers**; tick **Secret** for a header that holds a key.

**Test connection** checks the address. Any answer means that the connection works, except HTTP 401 and 403 (the login is wrong).

#### What is kept secret

Passwords, access tokens and headers marked as secret are stored encrypted. Attraccess never shows, exports or logs them again: the form only says **Stored. It is never shown.** To change one, click **Replace**.

- When you change the server in an address, enter its login again. This way a stored password is never sent to another server.
- A login belongs to its connection. It is not sent to other addresses, and not to another server a device redirects to.
- An address like `http://user:password@device` is refused. Use **Login** instead.

> [!WARNING]
> Only the login and secret headers are secret. **Everything else stays visible** to anyone who may edit devices or flows: paths, **query strings** such as `?apikey=…` and request content. They can also appear in flow logs. Use a login or a secret header for keys wherever the device allows it.

### States

A state is a value you can read, such as "On" or "Power". Attraccess asks the device for it over HTTP.

| Field                                                | Meaning                                                                                                                                                                                                                             |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Method**, **Path**                                 | The request that answers the value                                                                                                                                                                                                  |
| **Where the value is**                               | For JSON: the place of the value, for example `StatusSNS.ENERGY.Total` or `sensors[0].value`. A name with dots goes in brackets: `["power.total"]`. Empty: the whole text is the value                                              |
| **Kind of value**                                    | **On or off**, **Number**, **One of several choices**, **Text**, **Date and time**                                                                                                                                                  |
| **Text that means on / off**                         | Only when the device uses unusual words. `on`, `true` and `1` mean on, `off`, `false` and `0` mean off                                                                                                                              |
| **Unit**, **Multiply by**                            | The unit to show, and a factor such as `0.001` to turn W into kW                                                                                                                                                                    |
| **Counter that only grows, such as an energy meter** | Tick it for meters. A reset of the counter then does not start a flow                                                                                                                                                               |
| **Ask every (seconds)**                              | Default 30, at least 5. Attraccess only asks while a flow watches the state or somebody looks at it. A flow with **Device health changed** has it ask one state per connection. States with the same request are asked for together |

**Read now** shows the answer of the device and the value Attraccess takes from it.

### Actions

An action is something the device can do, such as switching on: an HTTP request.

| Field                                        | Meaning                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Method**, **Path**, **Content to send**    | The request. `Content-Type: application/json` is a header you add yourself if the device needs it |
| **Wait until the device or server answered** | On by default. Off: the flow goes on at once, and a failure only appears in the log               |
| **Give up after (seconds)**                  | 30 for new actions. Empty: no limit. Everything that started the flow waits that long too         |

**Try it** asks **Really run …?** and then **really does it**. Make sure nobody is in danger. A saved device can also be tried on the **Overview** of its page: see [Test actions](devices/overview.md#the-device-page).

#### When an action counts as done

| What happens                               | In the flow                                                 |
| ------------------------------------------ | ----------------------------------------------------------- |
| An answer with a status from 200 to 299    | **Done**. `data` is the answer                              |
| Any other status, for example 404 or 500   | **Failed**, with the status as the reason. `data` is `null` |
| No answer in time, or the connection broke | **Failed**. The device may have acted or not                |
| The device cannot be reached               | **Failed**. Nothing was sent                                |

An action is never repeated by itself.

#### Inputs

With **Inputs** a flow passes values to an action, for example a brightness or a text. Insert an input with **Insert input**; it appears as `{{args.brightness}}` in the path or content.

- Kinds: text, number (with limits and step), yes or no, one of several choices, color (`#rrggbb`), duration in seconds.
- An input that has to be filled in needs a value in the flow, or a **Preset value**.
- The value is inserted **as it is**. In a JSON content, put quotes around a text yourself: `{"name": "{{args.name}}"}`. In an address, characters such as spaces are not converted.

### Keys

Every state, action and input has a **Key** under **More settings**. Flows find it by this key, so it cannot be changed after saving. The name can be changed at any time.

## Examples

### A device with a web interface

A relay box answers `GET /api/status` with `{"relay": {"on": true, "watts": 12.5}}` and switches with `POST /api/relay`. It wants an access token.

1. **Add device** → **HTTP device** → **Something else** → **Start empty**, name it, type **Plug or switch**.
2. **Set up the address**: `http://192.168.1.30`, login **Access token**, and the token. Click **Test connection**.
3. **Add state** "On": path `/api/status`, **Where the value is** `relay.on`, kind **On or off**. Click **Read now**.
4. **Add state** "Power": the same path, `relay.watts`, kind **Number**, unit `W`. Both states use one request.
5. **Add action** "Switch on": method `POST`, path `/api/relay`, **Content to send** `{"on": true}`, and under **More settings** the header `Content-Type` with `application/json`. Do the same for "Switch off" with `false`.
6. **Create device**.

The same way you can send a message to a chat or any other web service: an action with an input "Text" and the content `{"text": "{{args.text}}"}`.

### Energy counter of a Tasmota plug

Tasmota reports its counter over MQTT only every five minutes. **For billing**, let Attraccess ask the plug instead, so it gets the counter of this moment. Add an HTTP device with the address `http://<address of the plug>` and a state with

| Field                  | Value                                           |
| ---------------------- | ----------------------------------------------- |
| **Path**               | `/cm?cmnd=Status%2010`                          |
| **Where the value is** | `StatusSNS.ENERGY.Total`                        |
| **Kind of value**      | Number, unit `kWh`, **Counter that only grows** |

## When a device counts as not reachable

| Situation                                                                | Result                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| The address does not answer                                              | **Not reachable**                                                   |
| An HTTP request is answered with an error status, and nothing else works | **Fault**                                                           |
| The device has only actions and no states                                | **Unknown**: Attraccess never asks it anything                      |
| An answer does not fit, for example a text where a number is expected    | Only this value is **Not available**. It is never taken as 0 or off |

When the connection is back, the first values are the new starting point. They start no flow, unless a node is set to [check the current value after an interruption](flows/device-nodes.md#after-an-interruption).

## Changing and deleting

- Open the device (⋮ menu of the list → **Edit**, or its page → **Settings**), change the cards and click **Save**. The name can also be changed on its own under **General**.
- Changes apply at once to every flow that uses the device. Nothing has to be restarted.
- **Delete** is in the header of the device page and in the ⋮ menu of the list. It also deletes the stored logins. Attraccess names the flows that use the device first.
- Creating, changing, deleting, renaming and trying out a device is recorded in the [audit log](settings/audit-log.md), without any secret.

## After updating

Devices you defined before HTTP and MQTT devices became two kinds were one kind. The update moves every one to its kind: a device that only used HTTP is now an HTTP device. A device that used HTTP and MQTT is split into `<name> (HTTP)` and `<name> (MQTT)`. The half with more states and actions keeps the original ID, the HTTP half on a tie. Flows are pointed to the half that has the state or action they use. The **Devices** list shows a notice that names the split devices and how many flow nodes could not be assigned and stayed with the device that kept the ID. Check these flows, then click **Dismiss**. The update cannot be undone: restore your backup to go back. See also [MQTT Devices](devices/mqtt-devices.md#after-updating).

## Limits

| What                                      | Limit                                                |
| ----------------------------------------- | ---------------------------------------------------- |
| Asking for a state                        | Every 5 seconds at most, every 30 seconds by default |
| Answer to a state                         | 10 seconds, 1 MiB                                    |
| Answer to an action                       | 10 MiB                                               |
| Action that does not wait for the answer  | Ends after 30 seconds at the latest                  |
| States and actions of a device            | 500 of each                                          |
| Inputs of an action, headers of a request | 50 each                                              |

## See Also

- [Devices](devices/overview.md) -- What a device is, the Devices page
- [MQTT Devices](devices/mqtt-devices.md) -- Devices that talk over an MQTT server
- [Device Nodes](flows/device-nodes.md) -- Use the device in flows
