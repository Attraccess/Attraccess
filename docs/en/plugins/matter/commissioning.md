# Matter: Commissioning, Sharing and Removal

<!-- llms-description: Add an IP-reachable Matter device to the Attraccess fabric, share it with another ecosystem and remove it: codes, steps, attestation, multi-admin. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

This page covers devices that are already on your network (Ethernet or Wi-Fi). Thread and Bluetooth commissioning are not part of it. It builds on the [administration page](plugins/matter/admin-ui.md), the [operator guide](plugins/matter/operator.md) and [Permissions](plugins/matter/permissions.md).

## Commissioning a device

Open **Devices → Matter → Commissioning**. The tab needs `matter.devices.commission`. It is a full page with four steps:

1. **Prepare device.** Power it on, connect it to the network and, if it was set up before, put it into pairing mode or get a sharing code from its other controller.
2. **Enter or scan code.** Use one of the input forms below, then **Start commissioning**.
3. **Progress.** Each protocol step is listed with its live state: **Finding the device**, **Secure pairing with the setup code** (PASE), **Reading the device**, **Checking the device certificate** (attestation), **Adding the device to the Attraccess fabric**, **Connecting securely** (CASE) and **Reading the device's parts**. **Cancel** stops the attempt after a confirmation.
4. **Name and finish.** Give the device a name and, where parts allow it, names for the parts, then **Save and finish**. **Skip naming** is fine too; the device is already in the fabric.

After a successful commissioning the device is in the device list. There is no separate step to add it. A user with only `matter.devices.commission` can still name the device in step 4.

### First: a fabric

Commissioning adds the device to Attraccess's Matter **fabric**, so one has to exist first. Until it does, the tab shows no code input. Instead it explains why and offers **Set up Matter**, which opens the setup dialog on the same tab; when it is done, the tab shows the steps above without a reload. Setting up needs `matter.devices.manage`; other users read that an administrator with **Manage Matter devices** has to do it. While the sidecar is not connected, or Matter is paused, the tab says so instead. See [Setting up Matter](plugins/matter/admin-ui.md#setting-up-matter).

### Input forms

The code step offers three tabs. All of them lead to the same request:

- **Scan with camera.** The browser decodes the QR code. Browsers allow the camera only in a secure context, that is over HTTPS or on `localhost`. Over plain HTTP the tab says the camera is not available; use one of the other tabs.
- **Upload image.** Pick a picture of the QR code. It is decoded in your browser and never uploaded.
- **Type or paste.** Paste the QR payload (`MT:…`) or type the manual code: 11 or 21 digits. Spaces and hyphens are ignored.

A **sharing code** from another ecosystem (see [Multi-admin](#multi-admin)) is entered the same way as a setup code: scanned, uploaded or typed.

Attraccess checks the code in the browser first (the manual code's check digit, the `MT:` prefix). An invalid code is rejected immediately, before any request. The server checks it again.

A setup code is never sent over plain HTTP to another machine.

### Setup codes are never stored

Setup and sharing codes exist only in memory. They travel in the body of a request, never in a URL, and are never written to the database, the audit log, logs, events, the browser storage or error messages. The page clears the code when the session ends or you leave it.

### When something goes wrong

Each failure has its own screen with what to do next. The screens offer **Start again**, which goes back to the code step, and where it helps a button to the device or to **Devices**.

| Failure code           | Screen                                           | What it means                                                              | What to do                                                                                                           |
| ---------------------- | ------------------------------------------------ | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `invalid_code`         | The setup code is not valid                      | The sidecar could not read the code                                        | Check the code and enter it again                                                                                    |
| `device_not_found`     | The device was not found                         | Nothing answered on the network                                            | Bring the device onto the same network as the sidecar, check that its pairing window is open, start again            |
| `pase_failed`          | The code was not accepted                        | The device refused the passcode                                            | Check the code for typos, or open a new pairing window on the device; a used or expired sharing code needs a new one |
| `attestation_failed`   | The device could not be verified                 | The device could not be proven genuine; the screen lists the finding types | See [Attestation](#attestation). Nothing was changed on the device                                                   |
| `already_commissioned` | This device is already in the Attraccess fabric  | The device already holds the Attraccess fabric                             | Open the existing device from the screen. If it is not in the list, factory-reset the device and add it again        |
| `fabric_full`          | The device has no room for another administrator | The device cannot hold another fabric                                      | Remove the device from one of its other controllers, or factory-reset it, and start again                            |
| `case_failed`          | The secure connection failed                     | The device joined, but the secure reconnect (CASE) could not be completed  | Check that the device is on the network and start again                                                              |
| `timeout`              | Commissioning took too long                      | The device did not finish in time                                          | Start again                                                                                                          |
| `cancelled`            | Commissioning was cancelled                      | You cancelled                                                              | Start again                                                                                                          |
| `interrupted`          | Commissioning was interrupted                    | The sidecar or the plugin restarted, or the connection dropped (see below) | Start again with the code. If the device had already joined, it is in the device list                                |
| `internal`             | Commissioning failed                             | An unexpected error stopped the attempt                                    | Check **Devices** first: the device may have joined. Otherwise start again                                           |

Only one commissioning, removal, share or fabric creation runs at a time. A second start answers **busy**. While there is no fabric, or Matter is paused, nothing can be commissioned.

### Interruption means restart

A commissioning attempt is never resumed. If the sidecar restarts, the plugin restarts, the network drops or the attempt times out, it ends as **interrupted** and is audited. The device rolls back a partial setup by itself. Choose **Start again** and enter the code again. If the device joined just before the interruption, it is in the device list, so check **Devices** first.

### Naming the device

The last step, **Name the device**, is optional; **Skip naming** keeps the device as it is.

- **Device name**: what people at your space call the device, for example "Laser cutter plug". Attraccess writes it to
  the device (its NodeLabel), so other controllers of the device see it too. It has at most 32 bytes: umlauts and other non-ASCII letters count as two or more, so a name with umlauts holds fewer than 32 letters. The field shows how many bytes the name uses.
- **Name the parts (optional)**: one device can have several parts that work on their own. Only parts whose name the device
  allows to be written, typically bridged devices, have a name field. Other parts show their own label or their type and
  number, such as "Socket (part 1)".

You can rename later on the device page (needs `matter.devices.manage`). There is no description or location field. If
writing a name fails, the step stays open, so you can try again.

## Attestation

Attestation proves that a device is a genuine, certified product. Attraccess is **strict**: any error-level finding fails the attempt. That includes an untrusted manufacturer root (PAA), a broken certificate chain, signature or nonce, a revoked device, a test certificate and a Certification Declaration of type "test". If the trust store is unavailable and no seed exists, it fails as well. Warnings are allowed and recorded, by finding type only.

### Trust store

The sidecar ships with a snapshot of the production certificate roots of the CSA Distributed Compliance Ledger (DCL). It works offline from this seed. When the DCL is reachable, the sidecar refreshes the data (production entries only, test certificates are never accepted) and keeps it in memory. After a restart it starts again from the seed. Set `MATTER_SIDECAR_DCL_REFRESH=false` to turn the refresh off. Revocation data is only as fresh as the last refresh or seed build. See the [operator guide](plugins/matter/operator.md#attestation-trust-store).

### Development override

Development devices usually carry test certificates and fail attestation. For this case an operator can enable `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE=true` on the sidecar. It is off by default, and the sidecar logs a warning at start-up when it is on. **Keep it unset in production.**

With the flag on, the failed attestation screen offers **Add anyway (development override)**. It needs:

- the sidecar flag,
- `matter.devices.commission` **and** `matter.devices.manage`,
- an explicit risk confirmation for each attempt: tick **I understand the risk and want to add this device without verification** and choose **Add without verification**.

A failed attempt always ends. The override starts a **new** attempt with the confirmation. You do not enter the code again: the browser re-sends the code it still holds in memory from the failed attempt. It never stores it. The device is then added with attestation **unverified**, and the device page notes that it was overridden. The override is audited as a dangerous action with the finding types.

## Multi-admin

A Matter device can belong to several fabrics at once, for example Attraccess and a phone ecosystem.

- **Inbound.** To add a device that another ecosystem (Apple Home, Google Home, SmartThings, Home Assistant, …) already controls, use that ecosystem's "share" or "add to another app" function. It shows a sharing code. Enter it like any other code; the device must still be in its sharing window (a few minutes).
- **Outbound.** On a device's page, **Share with another controller** asks for a confirmation, then opens a commissioning window and shows a one-time manual code and QR code with a countdown. The page always opens the window for 3 minutes. The API (`POST /api/matter/nodes/:id/share` with `timeoutSec`) accepts 180 to 900 seconds and also defaults to 180. **Close window** ends it early, after which the code no longer works. The code is shown once and is neither stored nor logged. A removed device cannot be shared. Needs `matter.devices.commission`. Opening, closing and the end of the window are audited without the code.
- **Other administrators.** The device page lists the device's other fabrics read-only as **Managed outside Attraccess** (fabric index, vendor, label). Attraccess never attributes anything another fabric does to an Attraccess user.

## Removing a device

On a device's page, with `matter.devices.commission`:

| Action                       | What happens                                                                                                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Remove from fabric**       | The sidecar asks the reachable device to remove **the Attraccess fabric only**, then forgets the device. Other ecosystems' fabrics stay untouched. If the device cannot be reached, nothing changes and the page offers Force remove from fabric. |
| **Force remove from fabric** | The sidecar forgets the device **without contacting it**. The device may still hold Attraccess credentials: factory-reset it or remove it in its other controller.                                                                                |

The API is `POST /api/matter/nodes/:nodeId/remove` with `{ "mode": "normal" | "force", "confirm": true }`.

If the device does not answer in time (`timeout`), the outcome is uncertain: the device may still complete the removal
after Attraccess gave up waiting. Check the device list before you force remove it.

Removal never resets the device. The device leaves the device list; its history stays in the audit log. Commissioning the
device again adds it with a new node ID.
