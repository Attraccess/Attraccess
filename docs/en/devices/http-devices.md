# HTTP Devices

<!-- llms-description: How to add an HTTP device or web service: address and login, values read over HTTP, actions as HTTP requests, with worked examples and limits. -->

An **HTTP device** is a device or web service that Attraccess talks to like a browser does: it opens an address and reads the answer. Use it for relay boxes, machines and services with a web interface (HTTP API) that have no kind of their own.

```mermaid
sequenceDiagram
  accTitle: Attraccess asks an HTTP device for a value and tells it to switch
  participant A as Attraccess
  participant D as Device
  A->>D: How are you? (GET /api/status)
  D-->>A: on, 12.5 W
  A->>D: Switch on! (POST /api/relay)
  D-->>A: OK
```

The manual of the device tells you which addresses it knows. You need the permission **Update Resources** (`resources.update`).

## Add an HTTP device

1. Open **Devices** → **All devices** → **Add device** → **HTTP device**.
2. Choose how to start:
   - **Switch (HTTP)**: a template for anything that switches on and off with two paths. Enter the address and the paths, then press **Continue**.
   - **Start empty**: define everything yourself, as in the [example below](#a-device-with-a-web-interface).
3. Fill in the form and press **Create device**.

![The form of an HTTP device with the cards General, Connection, States and Actions](../../_media/app/en/devices-http-form.webp)

Later you find the same form on the page of the device under **Settings**. Changes apply at once to every flow that uses the device.

## Examples

### A device with a web interface

A relay box answers `GET /api/status` with `{"relay": {"on": true, "watts": 12.5}}` and switches with `POST /api/relay`. It wants an access token.

1. **Start empty** and enter a name.
2. **Connection**: address `http://192.168.1.30`, login **Access token** and the token. Press **Test connection**.
3. **Add state** "On": path `/api/status`, **Where the value is** `relay.on`, kind **On or off**. Press **Read now**.
4. **Add state** "Power": the same path, `relay.watts`, kind **Number**, unit `W`.
5. **Add action** "Switch on": method `POST`, path `/api/relay`, **Content to send** `{"on": true}`, and under **More settings** the header `Content-Type` with `application/json`. Do the same for "Switch off" with `false`.
6. **Create device**.

A message to a chat works the same way: an action with the [input](#inputs) "Text" and the content `{"text": "{{args.text}}"}`.

### Energy counter of a Tasmota plug

Tasmota reports its counter over MQTT only every five minutes. **For billing**, let Attraccess ask the plug instead. Add an HTTP device with the address `http://<address of the plug>` and this state:

| Field                  | Value                                           |
| ---------------------- | ----------------------------------------------- |
| **Path**               | `/cm?cmnd=Status%2010`                          |
| **Where the value is** | `StatusSNS.ENERGY.Total`                        |
| **Kind of value**      | Number, unit `kWh`, **Counter that only grows** |

## The form in detail

### Connection

- **Address**: for example `http://192.168.1.20`. States and actions add their own path. A device with several addresses gets more with **Add another address**.
- **Login**: **None**, **Username and password** or **Access token** (sent as `Authorization: Bearer …`).
- **More settings**: headers. Tick **Secret** for a header that holds a key.

**Test connection** says whether the device answers. An answer 401 or 403 means that the login is wrong.

#### What is kept secret

Passwords, access tokens and secret headers are stored encrypted and never shown again. Press **Replace** to change one. When you change the server in an address, enter the login again: a stored password is never sent to another server.

> [!WARNING]
> **Everything else stays visible** to anyone who may edit devices or flows, and can appear in flow logs: paths, addresses with `?apikey=…` and request content. Put keys into the login or a secret header wherever the device allows it.

### States

A state is a value that Attraccess asks the device for.

| Field                                                | Meaning                                                                                                                                                  |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Method**, **Path**                                 | The request that answers the value                                                                                                                       |
| **Where the value is**                               | For JSON the place of the value, for example `relay.watts` or `sensors[0].value`; a name with dots in brackets: `["power.total"]`. Empty: the whole text |
| **Kind of value**                                    | On or off, number, one of several choices, text, or date and time                                                                                        |
| **Text that means on / off**                         | Only for unusual words. `on`, `true`, `1` and `off`, `false`, `0` are understood                                                                         |
| **Unit**, **Multiply by**                            | The unit to show, and a factor: `0.001` turns W into kW                                                                                                  |
| **Counter that only grows, such as an energy meter** | Tick it for meters. A reset of the counter then does not start a flow                                                                                    |
| **Ask every (seconds)**                              | 30 by default, at least 5. Attraccess only asks while a flow watches the value or somebody looks at it                                                   |

**Read now** shows the answer of the device and what Attraccess takes from it.

### Actions

An action is a request that makes the device do something.

| Field                                        | Meaning                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Method**, **Path**, **Content to send**    | The request                                                                               |
| **Wait until the device or server answered** | On by default. Off: the flow goes on at once, and a failure only appears in the log       |
| **Give up after (seconds)**                  | 30 for new actions. Everything that started the flow waits that long too. Empty: no limit |

An action is **done** when the device answers with a status from 200 to 299. Any other status, or no answer in time, is a **failure**; without an answer, the device may still have acted. A flow never repeats an action by itself; only [after an interruption](devices/overview.md#after-an-interruption) Attraccess restores what the action set last, if it [sets a state](#sets-state).

> [!WARNING]
> **Try it** really runs the action. Make sure nobody is in danger.

#### Inputs

With **Inputs** a flow passes a value to an action, for example a brightness. **Insert input** puts it into the path or content as `{{args.brightness}}`. It is inserted as it is: in JSON, write the quotes around a text yourself, `{"name": "{{args.name}}"}`; in a path, spaces are not converted. An input that has to be filled in needs a value in the flow or a **Preset value**.

#### Sets state

Under **Sets state** you say which lasting state an action leaves the device in, for example _on_ or the brightness from an input. Attraccess can then [restore it after an interruption](devices/overview.md#after-an-interruption). Do not add a state for anything that must never happen by itself: opening, unlocking, toggling, a pulse, or a relay that switches itself off again, such as one for a door opener.

Templates fill it in for switches and lights. Two actions with exactly the keys `on` and `off` count as on and off by themselves: Attraccess restores them even if you enter nothing here. You can change this for each device under [**After an interruption**](devices/overview.md#after-an-interruption). For all other actions, nothing is restored until you add a state.

### Keys

Flows find a state, action or input by its **Key** (under **More settings**). It cannot be changed after saving; the name can.

## When a device counts as not reachable

| Situation                                       | Shown as                                       |
| ----------------------------------------------- | ---------------------------------------------- |
| The address does not answer                     | **Not reachable**                              |
| The device answers only with errors             | **Fault**                                      |
| It has only actions and no states               | **Unknown**: Attraccess never asks it anything |
| A value does not fit, such as text for a number | Only this value is **Not available**, never 0  |

When the connection is back, the first values start no flow, unless a node is set to [check the current value after an interruption](flows/device-nodes.md#after-an-interruption).

Attraccess keeps asking a device whose state it should [restore after an interruption](devices/overview.md#after-an-interruption), even if no flow waits for its values. This needs at least one state: a device **without any state** is never asked, so Attraccess does not notice when it was away. What flows set on it is then restored only after a restart of Attraccess. Add a state, for example whether it is on.

## Limits

- An HTTP device has no events: it cannot tell Attraccess something by itself.
- Answer to a state: at most 10 seconds and 1 MiB. Answer to an action: at most 10 MiB.
- An action that does not wait for the answer ends after 30 seconds at the latest.
- Up to 500 states and 500 actions per device, 50 inputs per action and 50 headers per request.
- Deleting the device also deletes its stored logins.
