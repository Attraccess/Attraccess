# Matter: Commissioning, Sharing and Removal

<!-- llms-description: Add an IP-reachable or Bluetooth Matter device to the Attraccess fabric, share it with another ecosystem and remove it: codes, carriers, Wi-Fi credentials, attestation, multi-admin. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

This page covers devices that are already on your network (Ethernet or Wi-Fi) and Bluetooth-only devices that have no network yet. [Bluetooth commissioning](#commissioning-over-bluetooth) reaches such a device through its setup Bluetooth radio and joins it to Wi-Fi. Thread commissioning is not part of it. The page builds on the [administration page](plugins/matter/admin-ui.md), the [operator guide](plugins/matter/operator.md) and [Permissions](plugins/matter/permissions.md).

## Commissioning a device

Before you start, power the device on. A new or factory-reset device is ready to pair; a device that another app already controls needs a sharing code from that app (see [Multi-admin](#multi-admin)). A new Wi-Fi device must be within Bluetooth range of the browser or a reader.

Open **Devices → All devices → Add device → Matter device**. The entry is listed only for users with `matter.devices.commission`. The page (`/devices/new/matter`) opens straight on the code and has three steps:

1. **Code.** Scan, upload or type the code (see [Input forms](#input-forms)). A scanned or uploaded code starts at once; a typed one starts with **Add device**. Attraccess works out from the code how to reach the device (see [Reaching the device](#reaching-the-device)); when it needs Bluetooth, the [Bluetooth step](#commissioning-over-bluetooth) follows on its own.
2. **Adding.** Each step is listed with its live state: **Finding the device**, **Checking the setup code** (PASE), **Reading the device**, **Checking that the device is genuine** (attestation), **Adding it to Attraccess** (the fabric), **Connecting to the device** (CASE) and **Reading its parts**. Over Bluetooth, **Connecting over Bluetooth** comes before the code check and **Connecting it to Wi-Fi** before **Connecting to the device**. **Stop** ends the attempt after a confirmation.
3. **Name.** The heading says **Device added**. Give the device a name and, where parts allow it, names for the parts, then **Save**. **Skip** is fine too; the device is already in the fabric.

After a successful commissioning the device is in the device list. There is no separate step to add it. **Open the device** on the last step opens its page. A user with only `matter.devices.commission` can still name the device in step 3.

### First: a fabric

Commissioning adds the device to Attraccess's Matter **fabric**, so one has to exist first. Until it does, the page shows no code input. Instead it explains why and offers **Set up Matter**, which opens the setup dialog on the same page; when it is done, the page shows the steps above without a reload. Setting up needs `matter.devices.manage`; other users read that an administrator with **Manage Matter devices** has to do it. While the sidecar is not connected, or Matter is paused, the page says so instead. See [Setting up Matter](plugins/matter/admin-ui.md#setting-up-matter).

### Input forms

The code step offers three ways in. All of them lead to the same request:

- **Scan.** Hold the QR code in front of the camera. A setup code gets a green outline and commissioning starts; any other code gets a red one that says so. With several cameras, choose one below the picture. The browser decodes the picture itself. Browsers allow the camera only in a secure context, that is over HTTPS or on `localhost`. Elsewhere the page says the camera cannot be used here; upload a photo or type the code instead.
- **Upload a photo.** Pick a photo of the QR code (up to 20 MB). It is decoded in your browser, never uploaded, and starts like a scan.
- **Type.** Paste the QR payload (`MT:…`) or type the manual code: 11 or 21 digits. Spaces and hyphens are ignored. **Add device** (or Enter) starts.

A **sharing code** from another ecosystem (see [Multi-admin](#multi-admin)) is entered the same way as a setup code: scanned, uploaded or typed.

Attraccess checks the code in the browser first (the manual code's check digit, the `MT:` prefix). An invalid code is rejected immediately, before any request. The server checks it again.

A setup code is never sent over plain HTTP to another machine.

### Reaching the device

There is no transport to choose: like a phone, Attraccess decides from the code.

- **A QR code** says how its device can be found. If it names Bluetooth only, the [Bluetooth step](#commissioning-over-bluetooth) opens at once, without the minute of searching the network, and the network is not searched unless you choose **It's already on my network** there (for a device that is already on your network or on Thread, even though its sticker names Bluetooth only). If it names the IP network, commissioning starts on the network; when it names Bluetooth too, Bluetooth follows if the device is not found there. A QR code that names neither (only Soft-AP, Wi-Fi PAF or NFC, or nothing) is treated like a manual code.
- **A manual code** (11 or 21 digits) says nothing about it. Commissioning starts on the network. If the device does not answer there (`device_not_found`, after about a minute of searching), the Bluetooth step follows on its own, without a click, with a one-line note that the device did not answer on the network.

While a network attempt that can continue over Bluetooth is still searching for the device, the progress step says "If the device is not found within a minute, Attraccess switches to Bluetooth." in place of "This can take a few minutes." and offers **Use Bluetooth now**: it cancels the network attempt and opens the Bluetooth step at once, with the same code.

Each try is a separate attempt: the network attempt ends and is audited as `device_not_found` (or `cancelled` after **Use Bluetooth now**), then the Bluetooth attempt, once started, has its own time limit. Any other failure of the network attempt is shown on the failure screen.

The Bluetooth path handles Wi-Fi devices only. It is offered when the server has Bluetooth for plugins and something on the page can carry it: this browser, or a reader that is available. Otherwise every code goes to the network path, and a QR code that names Bluetooth only opens a Bluetooth step that shows no fields, only what is needed: open the page in Chrome or Edge, or have an administrator turn on **Allow plugins to use Bluetooth** on a reader. When the page is not opened over HTTPS, it asks for the secure address of Attraccess instead. **It's already on my network** is offered there too. When readers are set up but none is reachable, it also says "No reader is reachable right now"; when the server could not read its reader list, it says so, with the cause.

The Bluetooth fallback lives in the page's memory only. If the page is reloaded during a network attempt, a `device_not_found` failure shows the failure screen; where Bluetooth can be used, it offers **Try Bluetooth**, which goes back to the code step: enter the code again and it goes straight to the Bluetooth step.

### Setup codes are never stored

Setup and sharing codes exist only in memory. They travel in the body of a request, never in a URL, and are never written to the database, the audit log, logs, events, the browser storage or error messages. The page keeps the code in its memory only as long as it may still need it (for the Bluetooth step, for a network attempt that can continue over Bluetooth, or for the development override of attestation) and clears it when the session ends otherwise or you leave the page. A reload drops it.

### When something goes wrong

Each failure has its own screen with one short sentence on what to do next. A Bluetooth carrier failure shows its [reason](#carrier-unavailable) in place of that sentence. The screens offer **Try again**, which goes back to the code step, and where it helps a button to the device or to **Devices**. Attestation finding types are not shown on the screen; the development override dialog lists them.

| Failure code           | Screen                                 | What it means                                                                                                                                        | What to do                                                                                                                                                                     |
| ---------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `invalid_code`         | The setup code is not valid            | The sidecar could not read the code                                                                                                                  | Check the code and enter it again                                                                                                                                              |
| `network_unsupported`  | This device cannot use Wi-Fi           | The device has neither Wi-Fi nor Ethernet, for example a Thread-only device                                                                          | Commission it on the network once it is there; Attraccess does not commission Thread devices                                                                                   |
| `device_not_found`     | The device was not found               | Nothing answered on the network                                                                                                                      | Bring the device onto the same network as the sidecar, check that its pairing window is open, start again; for a new Wi-Fi device choose **Try Bluetooth** where it is offered |
| `wifi_failed`          | The device could not join the Wi-Fi    | Wrong password, the SSID was not found, or the device sees only a 5 GHz network, as far as it reports it                                             | Check the SSID and password, use a 2.4 GHz network if the device needs one, start again                                                                                        |
| `ble_disconnected`     | The Bluetooth connection dropped       | The link dropped before the device joined Wi-Fi: the device went out of range, or the browser tab that carried it was closed, reloaded or signed out | Move the reader or bridge closer, check the signal, start again                                                                                                                |
| `wrong_device`         | That was a different device            | The chosen device's discriminator, vendor or product does not match the code                                                                         | Choose the device that matches the setup code and start again. The browser chooser shows no discriminator, so this often appears as `pase_failed`                              |
| `pase_failed`          | The code was not accepted              | The device refused the passcode, or a different device was chosen                                                                                    | Check the code for typos, or open a new pairing window on the device; a used or expired sharing code needs a new one                                                           |
| `carrier_unavailable`  | Could not connect over Bluetooth       | The browser or reader could not open or keep the link; the screen names the reason                                                                   | See [the carrier reasons](#carrier-unavailable), then start again                                                                                                              |
| `attestation_failed`   | The device could not be verified       | The device could not be proven genuine; the override dialog lists the finding types                                                                  | See [Attestation](#attestation). Nothing was changed on the device                                                                                                             |
| `already_commissioned` | This device is already added           | The device already holds the Attraccess fabric                                                                                                       | Open the existing device from the screen. If it is not in the list, factory-reset the device and add it again                                                                  |
| `fabric_full`          | The device has no room for another app | The device cannot hold another fabric                                                                                                                | Remove the device from one of its other controllers, or factory-reset it, and start again                                                                                      |
| `case_failed`          | The device stopped answering           | The device joined, but the secure reconnect (CASE) could not be completed                                                                            | Check that the device is on the network and start again                                                                                                                        |
| `timeout`              | This took too long                     | The device did not finish in time                                                                                                                    | Start again                                                                                                                                                                    |
| `cancelled`            | Stopped                                | You stopped the attempt                                                                                                                              | Start again                                                                                                                                                                    |
| `interrupted`          | Adding was interrupted                 | The sidecar or the plugin restarted, or the connection dropped (see below)                                                                           | Start again with the code. If the device had already joined, it is in the device list                                                                                          |
| `internal`             | Adding the device failed               | An unexpected error stopped the attempt                                                                                                              | Check **Devices** first: the device may have joined. Otherwise start again                                                                                                     |

Only one commissioning, removal, share or fabric creation runs at a time. A second start answers **busy**. While there is no fabric, or Matter is paused, nothing can be commissioned.

### Interruption means restart

A commissioning attempt is never resumed. If the sidecar restarts, the plugin restarts, the network drops or the attempt times out, it ends as **interrupted** and is audited. On the Bluetooth path, losing the carrier also ends it: closing or refreshing the tab that carries the link, logging out, or a reader that goes away. The tab sends a heartbeat every 5 seconds; about 10 seconds without one end the attempt. The reader's Bluetooth session and its temporary endpoint end with the attempt. The device rolls back a partial setup by itself. Choose **Try again** and enter the code again. If the device joined just before the interruption, it is in the device list, so check **Devices** first.

### Naming the device

The last step, headed **Device added**, is optional; **Skip** keeps the device as it is.

- **Name**: what people at your space call the device, for example "Laser cutter plug". Attraccess writes it to
  the device (its NodeLabel), so other controllers of the device see it too. It has at most 32 bytes: umlauts and other non-ASCII letters count as two or more, so a name with umlauts holds fewer than 32 letters. The field shows how many bytes the name uses.
- **Names of its parts (optional)**: one device can have several parts that work on their own. Only parts whose name the
  device allows to be written, typically bridged devices, have a name field. Other parts show their own label or their
  type and number, such as "Socket (part 1)". Where it is known, a name field also shows what its part is and can do,
  such as "Switch (On/Off) · Plug", "Power" or "Energy", in the same words as the device page, so the parts of one
  device can be told apart before you name them.

You can rename later on the device page under **Settings** → **General** (needs `matter.devices.manage`). There is no description or location field. If
writing a name fails, the step stays open, so you can try again.

## Commissioning over Bluetooth

A Bluetooth-only device has no network connection yet. Over Bluetooth, the commissioning page talks to the device through its setup Bluetooth radio, and the device joins Wi-Fi during commissioning. The path handles Wi-Fi devices only; a device without Wi-Fi or Ethernet ends with `network_unsupported`.

### One screen

The Bluetooth step, headed **Add over Bluetooth**, is one screen: the Wi-Fi network the device joins, then one button. Attraccess picks who carries the Bluetooth traffic and names it ("Connects through this browser." or "Connects through an Attractap reader."):

- **This browser** is used where Web Bluetooth works. It connects the browser directly to the device.
- **An Attractap reader** (or [BLE Bridge](attractap/ble-bridge.md)) near the device is used otherwise.

Only when both can be used does the step offer a switch, **Use a reader instead** or **Use this browser instead**. **Back** returns to the code (it stays in the field), and for a QR code that names Bluetooth only **It's already on my network** is offered.

Both carry the same encrypted Matter session; only the carrier differs. The sidecar always runs the commissioning. The browser forwards the encrypted bytes and never sees fabric credentials; the reader never sees them either.

### This browser (Web Bluetooth)

| Browser                                                                              | Support                                       |
| ------------------------------------------------------------------------------------ | --------------------------------------------- |
| Chromium: Chrome or Edge on desktop, Chrome on Android                               | Official, supported                           |
| A browser with `navigator.bluetooth` that is not Chromium, for example Bluefy on iOS | Best effort, not supported; it may still work |
| Without `navigator.bluetooth`, or outside a secure context                           | Not used; a reader carries the link instead   |

The browser path needs a secure context, so open the page over HTTPS or on `localhost`. Where the browser cannot do Web Bluetooth, a reader is used; without one either, the step says what to do (see [Reaching the device](#reaching-the-device)). A browser that is not Chromium but has Web Bluetooth shows "This browser may not work. Chrome or Edge work best."

Enter the Wi-Fi network, then choose **Choose device and add**. It opens the browser's device chooser, filtered to Matter devices; that click is the one Chrome requires. As soon as you choose the device, commissioning starts. Where the browser can read the chosen device's advertisement and it names a different device than the code, nothing starts: the step says the device does not look like the one the code belongs to, and the same button chooses again. A closed chooser or a blocked Bluetooth permission is named the same way.

### Wi-Fi credentials

The Bluetooth path asks for the Wi-Fi network the device should join: the **Wi-Fi name** (SSID) and the **Wi-Fi password**.

- Both stay in memory only for that one attempt. The Wi-Fi name used last is kept in the page's memory and prefilled for the next device, until you leave the page (a reload or sign-out included); the password never is.
- They travel only in the body of the commissioning request, never in a URL.
- The sidecar uses them only inside the encrypted PASE session. It never stores them, never writes them to the audit log or logs, and they appear in no event, error message or browser storage.
- The password field is masked and has a show toggle. It is never prefilled. Most devices need a 2.4 GHz network.
- Leave the password empty for an open network.

### Attractap reader or BLE Bridge

Only readers and bridges with **Allow plugins to use Bluetooth** are used; with the switch off, a reader does not appear at all. A [bridge](attractap/ble-bridge.md) starts with the switch on; on a reader an administrator turns it on in the reader editor. A listed reader that is offline, or whose firmware cannot do Bluetooth for plugins at all, is disabled with the note "Offline or needs an update"; if no reader is available, the step says "No reader is reachable right now". A reader whose firmware does Bluetooth for plugins but is too old to report BLE service data is listed as available: its scan fails and says to update the firmware over the air (see [Firmware requirements](#firmware-requirements)).

1. With one available reader or bridge, it is used, named in the step ("Connects through the reader “Workshop”."), and scans right away. With several, choose one and it scans. A scan takes up to 10 seconds; **Search again** repeats it.
2. The found devices appear as a grid of cards, each with its signal (**Strong**, **Medium** or **Weak**, or **Unknown** when the reader could not measure it) and the reader that found it, strongest first; a long grid scrolls. The devices whose discriminator fits the setup code are marked **Matches the code**: a QR code names the full discriminator, a manual (numeric) code only its upper 4 bits, so with a manual code several devices can fit. When exactly one device fits, it is chosen for you and its card is highlighted.
3. To choose another device, click its card; the chosen card is highlighted. Enter the Wi-Fi network and choose **Add device**. The reader connects to the device and carries the session. If the chosen device does not fit the code, **Add device** stays unavailable and the page says it does not look like the device the code belongs to, as on the browser path.

If the server has Bluetooth for plugins but could not read its reader list, the page still offers Bluetooth through this browser; no switch to a reader is offered.

Placement matters. Move the reader or bridge closer to the device and check its signal in the list; a weak signal loses the link in the middle of commissioning. A reader holds one Bluetooth job at a time: while your commissioning session uses it, other plugins cannot scan or connect through it. The block ends with the session.

### Security

The Bluetooth link between the reader or bridge and the device has no Bluetooth-level security: the firmware never pairs or bonds, and anyone in radio range can record the traffic. That is acceptable because PASE encrypts the commissioning traffic from the first Matter message, including the Wi-Fi credentials. Nothing readable passes over the link.

The browser carries only the BTP bytes of the same encrypted session. Setup codes stay in the page's memory and in the request, as on the network path, and fabric credentials never leave the sidecar.

### Carrier unavailable

A Bluetooth attempt whose carrier cannot reach the device fails as `carrier_unavailable`; a link lost later fails as `ble_disconnected`. The failure screen adds the reason:

| Reason                 | What it means                                                          | What to do                                                                     |
| ---------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `reader_busy`          | The reader runs another plugin's Bluetooth job; nothing is queued      | Wait a moment, then start again                                                |
| `reader_offline`       | The reader or bridge is not connected to the server                    | Check its network, then start again                                            |
| `reader_firmware`      | The firmware cannot report BLE service data (`no-service-data`)        | Update Attraccess; the reader or bridge then updates itself. Start again       |
| `reader_access_denied` | **Allow plugins to use Bluetooth** is off, or was turned off meanwhile | Turn it on in the reader editor, then start again                              |
| `out_of_range`         | The device was not found, or the connection failed                     | Move the reader, bridge or computer closer, check the signal, then start again |
| `endpoint_conflict`    | Another plugin already uses the device's address on that reader        | Remove it in that plugin, then start again                                     |
| `browser_failed`       | The browser could not open the GATT connection to the device           | Check that Bluetooth is on and the device is in pairing mode, then start again |
| `browser_gone`         | The tab that carried the link was closed, reloaded or signed out       | Start again and keep the tab open                                              |
| any other              | The carrier lost the device                                            | Put the device back into pairing mode, keep it close, then start again         |

A `wrong_device` failure means the chosen device's discriminator, vendor or product does not match the setup code. The browser chooser cannot show the discriminator, so on the browser path this is often only detected at PASE, as `pase_failed`.

### Firmware requirements

The reader and bridge path needs firmware that announces BLE service data (`READER_FIRMWARE_INFO.capabilities.ble.serviceData`). A Matter device carries its discriminator, vendor and product in the service data of its advertisement, and the reader filters on that data. Until a reader or bridge is updated over the air, it reports `READER_UNSUPPORTED` with detail `no-service-data`, which becomes `carrier_unavailable` with reason `reader_firmware` here.

The reader and bridge builds share the same code, so both gain service data with the same release. Update readers and bridges over the air, as described in [Firmware Updates](attractap/firmware-updates.md). The browser path does not need reader firmware.

## Attestation

Attestation proves that a device is a genuine, certified product. Attraccess is **strict**: any error-level finding fails the attempt. That includes an untrusted manufacturer root (PAA), a broken certificate chain, signature or nonce, a revoked device, a test certificate and a Certification Declaration of type "test". If the trust store is unavailable and no seed exists, it fails as well. Warnings are allowed and recorded, by finding type only.

### Trust store

The sidecar ships with a snapshot of the production certificate roots of the CSA Distributed Compliance Ledger (DCL). It works offline from this seed. When the DCL is reachable, the sidecar refreshes the data (production entries only, test certificates are never accepted) and keeps it in memory. After a restart it starts again from the seed. Set `MATTER_SIDECAR_DCL_REFRESH=false` to turn the refresh off. Revocation data is only as fresh as the last refresh or seed build. See the [operator guide](plugins/matter/operator.md#attestation-trust-store).

### Development override

Development devices usually carry test certificates and fail attestation. For this case an operator can enable `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE=true` on the sidecar. It is off by default, and the sidecar logs a warning at start-up when it is on. **Keep it unset in production.**

With the flag on, the failed attestation screen offers **Add anyway (development only)**. It needs:

- the sidecar flag,
- `matter.devices.commission` **and** `matter.devices.manage`,
- an explicit risk confirmation for each attempt: tick **I understand the risk.** and choose **Add without verification**.

A failed attempt always ends. The override starts a **new** attempt with the confirmation. You do not enter the code again: the browser re-sends the code it still holds in memory from the failed attempt. It never stores it. The device is then added with attestation **unverified**, and the device page notes that it was overridden. The override is audited as a dangerous action with the finding types.

## Multi-admin

A Matter device can belong to several fabrics at once, for example Attraccess and a phone ecosystem.

- **Inbound.** To add a device that another ecosystem (Apple Home, Google Home, SmartThings, Home Assistant, …) already controls, use that ecosystem's "share" or "add to another app" function. It shows a sharing code. Enter it like any other code; the device must still be in its sharing window (a few minutes).
- **Outbound.** On the **Settings** tab of a device's page, in the card **Fabric and sharing**, **Share with another controller** asks for a confirmation, then opens a commissioning window and shows a one-time manual code and QR code with a countdown. The page always opens the window for 3 minutes. The API (`POST /api/matter/nodes/:id/share` with `timeoutSec`) accepts 180 to 900 seconds and also defaults to 180. **Close window** ends it early, after which the code no longer works. Have the other app ready on its code screen before you open the window, and add the device right away. If the window closes before the other app has finished, open a new one. The code is shown once and is neither stored nor logged. A removed device cannot be shared. Needs `matter.devices.commission`. Opening, closing and the end of the window are audited without the code.
- **Other administrators.** The **Details** tab of the device page lists the device's other fabrics read-only as **Managed outside Attraccess** (fabric index, vendor, label). One ecosystem can appear more than once: in our test, Apple Home was listed as two administrators. Attraccess never attributes anything another fabric does to an Attraccess user.

## Removing a device

On the **Settings** tab of a device's page, in the card **Fabric and sharing**, with `matter.devices.commission`:

| Action                       | What happens                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Remove from fabric**       | The sidecar asks the reachable device to remove **the Attraccess fabric only**, then forgets the device. Other ecosystems' fabrics stay untouched. If the device cannot be reached, nothing changes and the page offers Force remove from fabric. |
| **Force remove from fabric** | The sidecar forgets the device **without contacting it**. The device may still hold Attraccess credentials: factory-reset it or remove it in its other controller.                                                                                |

The API is `POST /api/matter/nodes/:nodeId/remove` with `{ "mode": "normal" | "force", "confirm": true }`.

If the device does not answer in time (`timeout`), the outcome is uncertain: the device may still complete the removal
after Attraccess gave up waiting. Check the device list before you force remove it.

Removal never resets the device. The device leaves the device list; its history stays in the audit log. Commissioning the
device again adds it with a new node ID.
