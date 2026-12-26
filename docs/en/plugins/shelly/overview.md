# Shelly

<!-- llms-description: Add Shelly plugs, switches, lights, covers and meters over the network or Bluetooth, use them in flows, bill from their energy counter and manage passwords, firmware and MQTT. -->

With the **Shelly** plugin, Attraccess talks directly to the Shelly devices on your network: switch a machine on with a session, bill the energy it used, react to a push button. No cloud and no MQTT server are needed.

```mermaid
flowchart LR
  accTitle: Attraccess switches a machine through a Shelly and reads its energy counter
  attraccess[Attraccess] -->|"turn on, turn off"| shelly[Shelly plug]
  shelly -->|"state, power,<br/>energy counter"| attraccess
  shelly --> machine[Machine]
```

> [!NOTE]
> Only available when the **Shelly** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md). You need the permission **Update Resources** (`resources.update`).

## Add a Shelly

```mermaid
flowchart LR
  accTitle: Which way to add a Shelly
  wifi{{Is it already<br/>in your Wi-Fi?}} -->|yes| found{{Is it in the list?}}
  wifi -->|"no, it is new"| ble[Set it up<br/>over Bluetooth]
  found -->|yes| done[Press Open]
  found -->|no| ip[Enter an address]
```

![The page Add a new Shelly with two found devices and the buttons Enter an address and Set up a new Shelly over Bluetooth](../../../_media/app/en/devices-shelly-add.webp)

1. Open **Devices** → **All devices** → **Add device** → **Shelly**. The search starts at once and adds **every** Shelly it finds.
2. Press **Open** at your device. On its page, try **Turn on** under **Test actions**.
3. If the device has an admin password, enter it under **Settings** → **Shelly admin password**.

**Nothing found?** When Attraccess runs in a container (Docker), it does not see your network. Enter the **subnet** of your Shellys, for example `192.168.1.0/24`, and press **Start discovery**. Only private networks up to `/22` are allowed.

**Enter an address** adds a Shelly whose IP address you know. If it is protected, enter its password there too; with a wrong password it is not added. A device that has never answered appears in the list only when it does.

The name you give when adding a Shelly stays: it cannot be renamed in Attraccess later.

Shelly devices show the Shelly logo as their [picture](devices/overview.md#pictures-of-devices). Attraccess ships no product photos of Shelly devices; you can upload your own for each device. The logo belongs to its owner.

## Set up a new device over Bluetooth

This joins a factory-new Shelly to your Wi-Fi from your browser.

You need:

- Chrome or Edge on a computer or an Android phone, and Attraccess opened over **HTTPS**
- a Shelly Gen2, Gen3 or Gen4 close by; Gen1 does not work
- a **2.4 GHz** Wi-Fi

1. Choose **Add device** → **Shelly** → **Set up a new Shelly over Bluetooth**, press **Select device** and pick the Shelly in the list of the browser.
2. Choose your Wi-Fi and enter its password. For a hidden Wi-Fi, choose **Other network (enter name)**.
3. Enter a **New admin password** twice. It protects the Shelly from others in your network. The username is always `admin`.
4. Change the name if you like.
5. Leave **Switch off Bluetooth on the device after setup** ticked, unless the Shelly passes on signals of BLU or BTHome devices.
6. Press **Start setup** and keep the page open until it finishes. The Shelly is then added.

The Wi-Fi password goes straight from your browser to the Shelly. Attraccess never sees it.

| Problem                                | Help                                                                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Shelly does not offer its settings | On some Gen2 devices, first switch on **RPC over Bluetooth** in the web interface of the Shelly, or join it to the Wi-Fi with its own access point |
| The Bluetooth connection breaks off    | Press **Start over**. If the Shelly is already in the Wi-Fi, find it with the search                                                               |
| The Shelly restarts and is not added   | Wait until it is online, find it with the search and store its admin password                                                                      |
| Bluetooth could not be switched off    | Switch it off in the web interface of the Shelly                                                                                                   |

## Shelly devices in flows

Use a Shelly like every [device](devices/overview.md) with the [device nodes](flows/device-nodes.md). It has a part for everything it can do, numbered from 0 as on the Shelly:

| Part                                                     | You can read                                                                    | You can do                                            | It reports                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------ |
| **Switch**                                               | On or off; if it measures: power, voltage, current, energy counter, temperature | Turn on, turn off, toggle                             |                                                                    |
| **Light** (also RGB, RGBW, CCT)                          | On or off, brightness, measurements                                             | Turn on, turn off, toggle, set brightness (no colors) |                                                                    |
| **Cover**                                                | Open, closed, moving; position, once calibrated on the Shelly                   | Open, close, stop, move to position                   |                                                                    |
| **Input**                                                | On or off, when set up as a switch                                              |                                                       | Pressed briefly, twice, three times, long, when set up as a button |
| **Power meter**, **Energy meter**, **Three-phase meter** | Power, voltage, current, energy counter in kWh                                  |                                                       |                                                                    |
| **Temperature sensor**                                   | Temperature                                                                     |                                                       |                                                                    |

- An action counts as done when the Shelly confirms it, within 20 seconds. It is never sent twice.
- **Set brightness** does not turn a light on.
- When you change the mode of an input or a device on the Shelly itself, its parts change too. Check the flows that use them.

### Older devices (Gen1)

Newer Shellys report changes at once. Gen1 devices cannot do that: Attraccess asks them **every 5 seconds**.

- Changes arrive up to 5 seconds late, and **short button presses can be missed**. Do not use a Gen1 button for anything important.
- The admin password of a Gen1 device travels unencrypted. Keep these devices in a network of their own.

### When the address or the device changes

- **New IP address:** open **Add device** → **Shelly** once. The search finds the device again and the flows go on working. A fixed address in your router saves you this.
- **Replaced Shelly:** it is a new device. Choose it in the flow nodes.

## Billing from the energy counter

Use the **Energy counter** as the [reading of a billed meter](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device). Attraccess asks for it at the start and at the end of the session.

> [!WARNING]
> **Some Shellys lose their counter.** Gen1 relays, plugs and lights start at 0 after a power cut or restart. A session in between is billed too low or stays open. Gen1 energy meters (EM, 3EM) keep their totals.
>
> - Let the Shelly switch the machine; do not cut the power of the Shelly itself.
> - Never reset a counter that you use for billing.
> - Some Gen1 devices without a meter report a fixed power that somebody entered. Do not bill from it.

## Look after your devices

Everything is on the page of the Shelly (**Devices** → **All devices**):

| What you want                    | Where                                                               |
| -------------------------------- | ------------------------------------------------------------------- |
| Address, model, check again      | **Settings** → **Shelly connection**                                |
| Admin password                   | **Settings** → **Shelly admin password**                            |
| MQTT settings of the Shelly      | **Settings** → **Shelly MQTT**                                      |
| Install firmware, stable or beta | Tab **Firmware**. The Shelly restarts and is offline for a moment   |
| Uptime, Wi-Fi signal, outputs    | Tab **Diagnostics**                                                 |
| Firmware of all Shellys at once  | **Settings** in the sidebar → section **Shelly**                    |
| Delete                           | ⋮ in the header of the page. This does not change the Shelly itself |

### Admin passwords

A password protects the web interface of the Shelly. Attraccess stores it encrypted, never shows it again and uses it for everything it does with the device. The card **Shelly connection** says how it stands:

| Shown                 | What to do                                                                       |
| --------------------- | -------------------------------------------------------------------------------- |
| **Password stored**   | Nothing                                                                          |
| **Password missing**  | Enter the password under **Shelly admin password** and press **Check and store** |
| **Password rejected** | It was changed on the Shelly. Enter the new one.                                 |

After a factory reset the Shelly has no password any more, and Attraccess forgets the old one.

### MQTT

Attraccess does not need MQTT to use a Shelly. **Shelly MQTT** is for other software: it connects the Shelly to your MQTT server.

1. Switch MQTT on and choose an **Attraccess MQTT server**. This copies host, port and TLS, not the login.
2. Check the host: the Shelly needs an address that it can reach itself, such as `192.168.1.20`. `localhost` or `mosquitto` does not work.
3. Enter username and password, or choose **Create broker user automatically**. This works with a RabbitMQ server and the [RabbitMQ plugin](plugins/rabbitmq/overview.md); the user may only use the topics of this Shelly.
4. Save. The Shelly restarts, and **its outputs switch off briefly**.

- Switching MQTT on for a Gen1 device switches its Shelly Cloud off. Gen1 devices have no MQTT over TLS.
- An automatic user is removed when you delete the device, switch MQTT off or choose another login. If that fails, Attraccess shows its name so that you can remove it by hand; when you delete the device, this is only in the server log.
- A Gen4 device in Zigbee mode is reached through [Zigbee2MQTT](plugins/zigbee2mqtt/overview.md) instead.

### Zigbee

A Gen4 Shelly with a Zigbee radio can work over Zigbee instead: **Settings** → **Zigbee** → **Switch to Zigbee**. See [Move a Gen4 Shelly to Zigbee](plugins/zigbee2mqtt/overview.md#move-a-gen4-shelly-to-zigbee).
