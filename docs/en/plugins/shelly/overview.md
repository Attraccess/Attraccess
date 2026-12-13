# Shelly

<!-- llms-description: The Shelly plugin manages Shelly devices on your network (discovery, Bluetooth setup, admin passwords, firmware, MQTT) and offers them to flows: outputs, lights, covers, inputs and measurements. -->

> [!NOTE]
> Only available when the **Shelly** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **Shelly** plugin keeps a registry of the Shelly devices on your network and lets you manage them from Attraccess.
The registry does not change the devices when you add or remove an entry.

## Prerequisites

- Attraccess 2.1.0-beta.0 or newer and the `shelly` plugin, installed as described in
  [Installing Plugins](plugins/installing-plugins.md). It needs `PLUGIN_STORAGE` for its own tables, `MANAGE_SECRETS`
  to store device admin passwords encrypted, and `ACCESS_MQTT_SERVERS` for the [MQTT](#mqtt) settings (creating and
  removing broker users). Automatic updates never install a version that asks for more permissions than you approved:
  an administrator has to approve it first.
- Upgrading a 1.x (SQLite) installation does not move the plugin's data: the plugin starts empty on PostgreSQL and
  has to be set up again (see [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql)).
- Shelly devices that the Attraccess server can reach over the network by IP address. A new device that is not on the
  network yet can be set up over Bluetooth (see below), but it still has to end up reachable by IP address.
- Users need the **Manage Resources** permission (`resources.update`) to open the page.
- If Attraccess runs in a container, its network is not your LAN. Enter the subnet of your devices when you
  discover them.

## Where it appears

**Shelly** in the **Devices** group of the sidebar opens the **Shelly Devices** page, a table with device, address, model, auth state and
firmware. For a device with authentication, the auth column shows whether Attraccess has its admin password:
**Password stored**, **Password missing** or **Password rejected**.

## Admin passwords

Attraccess stores each protected device's admin password once and uses it for every call that needs it: device info,
firmware checks and updates, and changing the password. You are not asked for it again.

- The password is checked against the device before it is stored. A wrong password is refused, and an unreachable
  device cannot be unlocked until it answers again.
- It is stored encrypted on the server (with a key derived from the server's `AUTH_SESSION_SECRET`) and is never
  shown, returned or exported. There is one password per device, shared by everyone who can manage resources. The
  username is always `admin`.
- A protected device without a stored password offers only **Store admin password** and **Delete device** in its
  menu. **Store admin password** probes the device again, checks the password and stores it. If the device no longer
  has authentication (for example after a factory reset), nothing is stored and the device is unlocked.
- If the device rejects the stored password (it was changed or the device was reset outside Attraccess), the call
  fails, the row shows **Password rejected** and only **Store admin password** and **Delete device** remain.
  The same happens if the password can no longer be decrypted, for example after `AUTH_SESSION_SECRET` changed.
- When Attraccess finds a device without authentication (for example after a factory reset), it forgets the stored
  password. If the device gets a password again, it shows **Password missing** until you store the new one.
- The stored password is only sent the way its device generation expects it (Gen1 Basic, Gen2 and later Digest). If a
  probe finds a device of another generation at the address, Attraccess forgets the stored password as well.
- Devices found by **Discover** are added without a password. Store it from the device's menu.

## What you can do

- **Set up over Bluetooth:** join a factory-reset device to your Wi-Fi from your browser, see
  [Set up a new device over Bluetooth](#set-up-a-new-device-over-bluetooth).
- **Add device:** enter the device's IP address. Attraccess probes `GET /shelly` to detect the generation and model.
  The name is optional. For a device with authentication, you can also enter its **Admin password**: Attraccess checks
  it against the device and stores it. If the password is wrong (or the device does not answer), nothing is added, so
  you can correct it. Without a password the device is added with **Password missing**.
- **Discover:** the **Discover devices** drawer listens for devices announcing over mDNS, then probes every address of
  a subnet. Leave the subnet empty to scan the server's own networks. Only private ranges up to a /22 are allowed.
  Everything found is added to the registry.
- **View device info:** name, generation, timezone, uptime, network and Wi-Fi signal, and the output state with power,
  voltage and current.
- **Set admin password:** set or change the admin password that protects the device's local web interface and API.
  Only the new password is asked for: Attraccess authenticates with the stored one and stores the new one afterwards.
- **Manage firmware:** check for updates on the stable and beta channel and install them. The device reboots during
  the update and is offline for a moment.
- **Configure MQTT:** point the device's own MQTT client at a broker, see [MQTT](#mqtt).
- **Re-probe device** to refresh its generation, model and auth state, and **Delete device** to remove it from the
  registry. Before deleting, Attraccess lists the flows that use the device. If Attraccess created a broker user for
  the device, deleting the device removes that user as well.

## Shelly devices in flows

A registered Shelly is a [device](devices/overview.md). You find it on the page **All devices** and use it in [flows](flows/device-nodes.md), for example to switch on a machine's extraction when a usage starts, to react to a push button or to bill the energy used.

The device has a part for everything it reports: outputs, inputs, meters. Attraccess reads the parts from the device itself. They are numbered from 0, as on the device.

| Part                                                     | States                                                                                                                    | Actions                                                   | Events                                                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Switch**                                               | **State**; with metering also power, voltage, current, energy counter and temperature, as far as the device measures them | **Turn on**, **Turn off**, **Toggle**                     |                                                                                                                 |
| **Light** (also RGB, RGBW, CCT)                          | **State**, **Brightness**, measurements                                                                                   | **Turn on**, **Turn off**, **Toggle**, **Set brightness** |                                                                                                                 |
| **Cover**                                                | **State** (open, closed, opening, closing, stopped, calibrating), **Position** (0 % closed, 100 % open), measurements     | **Open**, **Close**, **Stop**, **Move to position**       |                                                                                                                 |
| **Input**                                                | **State** (on or off) when it is set up as a switch                                                                       |                                                           | **Pressed briefly**, **Pressed twice**, **Pressed three times**, **Pressed long** when it is set up as a button |
| **Power meter**, **Energy meter**, **Three-phase meter** | Power, voltage, current, **Energy counter** in kWh; a three-phase meter has the total and the phases A, B and C           |                                                           |                                                                                                                 |
| **Temperature sensor**                                   | **Temperature**                                                                                                           |                                                           |                                                                                                                 |

Good to know:

- **Position** and **Move to position** exist only when the cover is calibrated on the device. Attraccess does not calibrate it.
- **Set brightness** changes the brightness only. A light that is off stays off and uses it when it is turned on.
- Colour and colour temperature cannot be set from a flow.
- If you change the mode of an input or the profile of a device (for example two outputs to one cover), its parts change too. Flow nodes that use a part that no longer exists show an error.
- An action counts as done when the device confirmed it. It waits up to 20 seconds and is **never sent twice**: a toggle sent twice undoes itself.
- A value the device does not report is **not available**. It is never 0.

### Gen1 devices are asked every 5 seconds

Shelly Gen2 and later report changes at once over a connection that Attraccess opens. Gen1 devices cannot do that. Attraccess asks them **every 5 seconds**, as long as a flow uses them or somebody looks at them. So:

- Changes arrive up to 5 seconds late. An output that goes on and off again in between is not noticed.
- **Short button presses can be missed.** Do not use a Gen1 button for anything that must not be lost. Most Gen1 devices know only short and long presses.
- Attraccess sends the admin password of a protected Gen1 device with every request as HTTP Basic, which anyone on the same network can read. Keep these devices in a network of their own.

### The device is recognized by its hardware ID

Flows remember a Shelly by its hardware ID (its MAC address), not by its IP address.

- When the IP address changes, the flows keep working as soon as Attraccess knows the new address: **Discover** finds the device again and updates its entry. Fixed addresses (DHCP reservations) save you this.
- If another Shelly answers at the stored address, Attraccess does not switch it. The device counts as not reachable.
- A replacement device is a new device. Select it in the flow nodes.
- A device that has never answered is only listed on the Shelly page and cannot be used in flows yet. Attraccess keeps asking.

## Billing from the energy counter

Use the **Energy counter** of the part as the [reading of a billed meter](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device). Attraccess asks the device for the value at the start and at the end of the session.

> [!WARNING]
> **Many Shelly devices can lose their counter.** Gen1 relays, plugs and lights start at 0 again after a restart or a power cut. Any counter can be reset on the device or by a factory reset. If that happens during a session, the charge stays open or is too low (see [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device)).
>
> - Do not switch off the power of the Shelly itself while a session runs. Let it switch the machine behind it.
> - Gen1 energy meters (EM, 3EM) keep their totals.
> - Never reset a counter that is used for billing.

Some Gen1 devices without a meter report a fixed power that somebody entered in their settings. Do not bill from it.

## On the resource page

People with **Manage Resources** see the Shelly devices that a resource's flows use in the tile [Devices](devices/overview.md#devices-on-the-resource-page) of its detail page. **Needs attention** shows a device that is not reachable, whose admin password is missing or rejected, or that no longer exists.

## MQTT

**Configure MQTT** in a device's menu shows the device's own MQTT settings (on or off, broker host and port, TLS, username,
client ID, topic prefix) and whether the device reports itself **Connected** to the broker. You can change them and
save: Attraccess sends them to the device (Gen1 `/settings/mqtt`, Gen2 and later `MQTT.SetConfig`). Attraccess itself
does not use this connection yet.

- Choosing an **Attraccess MQTT server** copies only the host, port and TLS setting of an MQTT server configured in
  Attraccess, never its username or password. Every field stays editable: the device often has to use another
  address than Attraccess, for example the host's LAN IP instead of a Docker hostname such as `mosquitto`. For
  `localhost`, `127.*`, `::1` and single-word names the drawer reminds you that the device must reach the address from
  its own network. On a Gen1 device, choosing a server that uses TLS shows a warning: enter the broker's plain MQTT
  port instead.
- **Credentials:**
  - **Manual:** enter the username and password the device uses on the broker. Leave the password empty to keep the
    device's current one; it is required when MQTT was off on the device or the username changes. The username of a
    broker user Attraccess created for the device cannot be used here.
  - **Create broker user automatically:** offered when the selected Attraccess MQTT server has a broker plugin that can
    create users (for example the RabbitMQ plugin). Attraccess creates the user `shelly-<device id>` (the Shelly's own
    ID, for example `shelly-shellypro1-a8032ab12345`), allowed only on the device's own topics, and sends its password
    to the device. Saving again replaces the password. Switching to
    manual credentials or another server, switching MQTT off, or deleting the device removes the user. If removing it
    fails, Attraccess shows the username so you can remove it on the broker by hand.
- Passwords are never stored in Attraccess or shown again. For an automatically created user, Attraccess keeps only
  its username and server, so it can replace or remove it later.
- **TLS** (Gen2 and later): off, on with the device's built-in certificate authorities, or on without certificate
  checks. Custom CA certificates are not supported. Gen1 devices have no MQTT over TLS.
- Turning MQTT on for a Gen1 device turns off Shelly Cloud on that device.
- The device restarts to apply the settings; its outputs switch off briefly. The drawer then waits up to a minute for
  the device to connect. If it does not, check that the device can reach the broker address, the credentials and the
  TLS setting, then use **Check again**.
- A Gen4 device running in Zigbee mode is reached through Zigbee2MQTT instead. The drawer explains this and its MQTT
  settings cannot be changed.

## Set up a new device over Bluetooth

A factory-reset Shelly is not on your network, so Attraccess cannot reach it by IP address. **Set up over Bluetooth**
connects to it from your browser, gives it an admin password and your Wi-Fi, adds it to the registry and stores its
admin password, so the device is ready to use without another prompt.

**Requirements**

- Chrome or Edge on a desktop or Android device. Firefox and Safari do not support Web Bluetooth.
- Attraccess opened over HTTPS or on `localhost`. Browsers only allow Bluetooth on secure pages.
- A Shelly Gen2, Gen3 or Gen4 device, within Bluetooth range. Gen1 devices cannot be set up over Bluetooth. On some
  Gen2 firmware, **RPC over Bluetooth** must be enabled in the device's web interface first. Without it, join the
  device to your Wi-Fi through its own access point and use **Add device** or **Discover**.
- A 2.4 GHz Wi-Fi network. Shelly devices cannot join 5 GHz networks.

**Steps**

1. On the **Shelly Devices** page, choose **Set up over Bluetooth** and then **Select device**. Pick the Shelly in the
   browser's list (its name starts with `Shelly`). Attraccess shows its model, generation, device ID, MAC address and
   firmware. If nothing happens and a message says Bluetooth is off, switch Bluetooth on on your computer.
2. Pick your Wi-Fi network from the list the device scanned. For a hidden network, or if the scan fails, choose
   **Other network (enter name)** and type its name. Enter the Wi-Fi password; leave it empty for an open network.
3. Enter the password in **New admin password** and **Confirm admin password**. It is required: it is set on the device before the Wi-Fi, so the device is
   never on your network unprotected. The username is `admin`. If the device already has an admin password, enter its
   current password in **Current admin password** instead.
4. Optionally change the name. It defaults to the device's Bluetooth name.
5. Decide on **Switch off Bluetooth on the device after setup**, which is ticked by default. Leave it ticked unless you
   use the device as a BLU or BTHome gateway. While Bluetooth is on, anyone nearby can try to connect.
6. Choose **Start setup**. Attraccess sets the admin password, configures the Wi-Fi, waits for the device to get an IP
   address (up to 60 seconds), adds it to the registry, stores its admin password and then switches Bluetooth off if
   requested. Keep the drawer open until it finishes.

**Good to know**

- The Wi-Fi password goes from your browser straight to the device over Bluetooth. It is not sent to the Attraccess
  server, not stored and not logged.
- The admin password goes to the device over Bluetooth too. Once the device is added, your browser also sends it to
  the Attraccess server, which checks it against the device and stores it encrypted (see
  [Admin passwords](#admin-passwords)). If that fails, the setup still finishes; store the password later with
  **Store admin password** in the device's menu.
- If the device needs to restart to apply the Wi-Fi settings, it restarts and is not added yet. Add it with
  **Discover** or **Add device** once it is online, then store its admin password. Bluetooth stays on in that case.
- If a device with that IP address is already in the registry, nothing is added, but the new admin password is stored
  for it. Bluetooth is still switched off if you asked for it.
- If the Bluetooth link drops, choose **Start over**. A device that already joined your Wi-Fi can be added with **Discover**.
- If the device refuses to switch Bluetooth off, it stays set up and registered. Switch Bluetooth off in the device's
  web interface. If the device does not confirm it, Attraccess says so; check Bluetooth there too.

## See also

- [Installing Plugins](plugins/installing-plugins.md)
- [Developing Plugins](plugins/developing-plugins.md)
