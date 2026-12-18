# Matter: Administration Page

<!-- llms-description: The Matter administration page under Devices: its tabs, who sees what, degraded states, the live device list, device page and controls, batteries, fabric, health and live updates. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

**Devices → Matter** is the one place to look after Matter in Attraccess. It has a single entry in the sidebar and
several tabs below it. The address of each tab can be bookmarked or shared; the browser's back and forward buttons and a
reload keep your place.

```text
 Matter
 ┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
 │ ⚠ Matter sidecar unreachable                                                                    │
 │   Unreachable since 12:03. [Open Infrastructure] [Retry now]                                    │
 ├─────────────────────────────────────────────────────────────────────────────────────────────────┤
 │ Devices │ Batteries │ Infrastructure │ Thread Network │ Commissioning │ Health │ Software Updates │
 └─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

On a phone the tabs become a drop-down list above the content.

## Who sees what

The page opens for users with `matter.devices.read` or `thread.network.read`. Each tab then checks its own key, and users
only see the tabs they may use. A link to a tab you may not see takes you to the first tab you may. The keys are described
in [Matter: Permissions](plugins/matter/permissions.md).

| Tab              | Visible with                                   | Actions need                                                                                 |
| ---------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Devices          | `matter.devices.read`                          | `matter.devices.manage`: rename. `matter.devices.commission`: remove, share                  |
| Batteries        | `matter.devices.read`                          | –                                                                                            |
| Infrastructure   | `matter.devices.read`                          | `matter.devices.manage`: connection settings, create the fabric, battery notification levels |
| Thread Network   | `thread.network.read`                          | `thread.network.manage` (no action yet)                                                      |
| Commissioning    | `matter.devices.commission`                    | –                                                                                            |
| Health           | `matter.devices.read` or `thread.network.read` | – (Thread cards need `thread.network.read`)                                                  |
| Software Updates | `matter.devices.read`                          | `matter.devices.manage` (approve and apply, later)                                           |

Read-only users see no edit button, and Attraccess never sends a request their permissions would be refused for.

## Degraded states

While the sidecar is not connected, a banner on every tab says why and where to fix it: **not set up**, **connecting**,
**unreachable**, **token rejected**, **incompatible** or **misconfigured**. It shows since when, when the next attempt
happens, and links to **Infrastructure**. Users with `matter.devices.manage` also get **Retry now**, which reconnects at
once instead of waiting for the next attempt. A warning about an unencrypted connection (plain `http` to another
machine) appears in the same place. Over such a connection Matter does not run (see the
[operator guide](plugins/matter/operator.md#tls-or-loopback-is-required)).

Devices are read live from the sidecar. When the sidecar cannot answer, or Matter is paused, the page says that the
devices are not available. It never shows old data. If the whole Matter page ever crashes, Attraccess contains it; the
rest of the application keeps working.

## Setting up Matter

Devices join Attraccess's own Matter network identity, the **fabric**. On a fresh installation there is none yet. While
the sidecar is connected but has no fabric, a **Set up Matter first** banner appears. Users with
`matter.devices.manage` get **Set up Matter**; the dialog explains the fabric and creates it after a confirmation.
Everyone else reads that an administrator with **Manage Matter devices** has to do it. Attraccess never creates a fabric
on its own.

There is nothing to save or download: the fabric is stored in the Attraccess database and is part of its
[normal backup](plugins/matter/backup-restore.md).

## Devices

The list shows the devices that are in the fabric **now**, read live from the sidecar: name (NodeLabel, or product name
and node ID), health (reachable, sleeping, stale, unreachable, faulted; a sleeping device is not shown as offline),
vendor and product, software and hardware version and the number of parts. A device that left the fabric is not in the
list; its history stays in the audit log.

Two chips show what needs attention without opening the device:

- **Battery 8%**: the device's weakest battery, as a percentage, as the level the device reports (**OK**, **Low** or
  **Critical**) or as **unknown**. It is red when the battery is critical, and yellow when it asks for attention (low,
  due for replacement, or a charging fault).
- **Alarm: …** in red, naming what is wrong (smoke, a leak, a jammed lock) for as long as the device reports it.

### One device

**Details** opens the device on its own page (`/matter/devices/<nodeId>`) with a link back to the list. It shows

- the identity the device reports: vendor, product, serial number, hardware and software version and attestation, and
  its node ID,
- the **name** (the device's NodeLabel, at most 32 bytes; umlauts and other non-ASCII letters count as two or more). Where the device allows it, users with
  `matter.devices.manage` can rename it. The new name is written to the device,
- the **parts** of the device. Each part shows its own label or, without one, its type and number (such as "Socket
  (part 1)"). It shows its capabilities: every matched [standard profile](plugins/matter/profiles.md) with its values and
  units, **Supported** or **Partially supported**, **Tested by Attraccess** or **Not tested by Attraccess** (information
  only), and why a value is unknown. A value that is not reported reads "unknown", never 0. An alarm (smoke, a leak, a
  jammed lock) is a red chip, a value that asks for attention (low battery, a door left ajar) a yellow one. Each
  capability shows the warning its profile names: every lock a **physical-security
  warning** to everyone who can see the device (whoever can unlock it opens a door), switches, lights and other
  actuators the note that they are **not a safety function**. A part behind a bridge also shows the
  bridge's view of it,
- **Health**: the state and since when, the last sign of life, the report interval, the power-saving mode and an active
  fault,
- **History**: what happened to the device, newest first, with where it came from (another ecosystem, the keypad, an
  Attraccess command), recovered entries marked as such. It is read from the audit log; when that cannot be read, the page
  says so instead of showing an empty history,
- the device's other administrators, **Share with another controller** and removal (see
  [Commissioning, Sharing and Removal](plugins/matter/commissioning.md)),
- a collapsed **Diagnostics** section with the Unique ID, raw device types, clusters, attribute and command IDs and the
  matched profiles. You never need it to use a device; it is meant for support.

### Removing a device

On the device page, with `matter.devices.commission`: **Remove from fabric** asks the device to leave the Attraccess
fabric. **Force remove from fabric** forgets it without contacting it. Both need a confirmation. See
[Removing a device](plugins/matter/commissioning.md#removing-a-device).

### Controls

Users with `matter.devices.command-direct` see controls on each capability that has commands. They are built from the
[profile manifest](plugins/matter/profiles.md#one-manifest), grouped as the profile groups them (such as lift and tilt
for a covering), and flows offer exactly the same:

- a button for a command without arguments (**On**, **Lock**, **Stop**),
- a slider with an exact number field for a level, a position or a colour temperature, with its range below,
- a number field for a duration, marked **optional** where it may be left empty,
- side-by-side choices for a mode. A fan offers only the modes its mode sequence allows,
- a switch for a yes/no argument and a colour picker for a colour light.

A command the device cannot take now is disabled, with the reason in plain words. A command the device lacks the
feature for says so in its place: a lock without the unbolting feature shows **This lock cannot unbolt.** Next to
every control except a lock's the page says that it is **not a machine-safety control**.

The controls start **locked**. **Unlock test controls** opens a dialog that says they switch the real device at once,
that they are not a machine-safety control and that a command that timed out is never repeated. Unlock only after
ticking **I understand that these buttons switch the real device**. From then on commands are sent without further
questions, with one exception: **Unlock** and **Unbolt** on a door lock ask in a dialog every time ("Unlock this
door?", "Unbolt this door?"). **Lock test controls**, leaving the page or reloading locks them again; the unlock is not
stored. Door locks are described in [Matter: Door Locks](plugins/matter/door-locks.md).

Under each capability the page shows the outcome of its last command and updates it live: waiting for confirmation,
confirmed, rejected (with the device's status), not sent, contradicted, unconfirmed, uncertain ("may or may not have
switched; not repeated"), a late report, or why the command was refused. If no answer arrives, pressing the same button
again repeats the request with the same command ID: the command is sent at most once. If Attraccess never received the first request, it is sent now. The outcomes are described under
[Direct commands](plugins/matter/data-model.md#direct-commands).

**Read now** (needs only `matter.devices.read`, no unlock) reads the part's values from the device.

### Help texts

Matter terms (fabric, sidecar, commissioning, setup and sharing code, part, attestation) carry a visible one-sentence
explanation where they first appear, and a **?** button that opens more detail. The button opens on a click, a tap, or
Enter or Space, and is named by its question (for example "What is a fabric?"). See
[Matter terms in plain words](plugins/matter/overview.md#matter-terms-in-plain-words).

## Batteries

Every battery in the fabric in one table: the **Device** (a link to its page), the **Charge** in percent, the **Level**
the device reports, **Replacement needed** (with the battery type and number the device names, such as "4 × AA", and a
charging fault), **Last replaced** and
the device's **Health**. A charge the device does not report reads "unknown", never 0. The table can be searched and
sorted; it starts with the lowest charge, unknown charges last. **Last replaced** says **Not seen yet** until
Attraccess has seen a replacement. A device that cannot be read right now is left out. Notifications about batteries
are described in [Matter: Batteries and Alarms](plugins/matter/batteries.md).

## Infrastructure

The connection status (state, sidecar, matter.js and wire versions, compatibility, capabilities), the **connection
settings** and the **fabric**. The fabric card creates the fabric and shows the fabric ID, the root certificate fingerprint and the storage state. It also warns that deleting the plugin's data deletes the fabric: uninstalling keeps the data unless you choose to delete it too (see [Disable, upgrade and uninstall](plugins/matter/data-model.md#disable-upgrade-and-uninstall)). While the sidecar is not connected, the versions are marked **last known**. The settings form
checks the URL (`http` or `https`), the token (32 to 512 printable characters) and the CA certificate (PEM) while you
type. If another administrator saves different settings while you edit, the form tells you, keeps your edits and asks
you to reload before you can save. **Clear CA certificate** can be undone until you save. The token is never shown again
after saving. Everything else about the connection is in the [Operator Guide](plugins/matter/operator.md).

When the deployment provides the connection (the shipped Docker Compose, Coolify and balena setups), the settings are
read-only and marked **Provided by the deployment**: the page shows the URL, that a token is set (never the token), the
CA certificate when it comes from a CA file, and whether the certificate is checked against the CA derived from the
token, a CA file or not at all (`http` to this machine). **Save**, **Replace** and **Remove configuration** are
disabled, with the reason. The notice names the variables, `MATTER_SIDECAR_URL` and `MATTER_SIDECAR_AUTH_TOKEN` or
`MATTER_SIDECAR_AUTH_TOKEN_FILE`, and says to change them where Attraccess is deployed (the Docker Compose `.env`,
Coolify or balena variables) and restart Attraccess. A wrong deployment value shows here, naming the variable to fix.
When the sidecar rejects the token, the status hint says to set the same token for the sidecar and Attraccess and
restart both. See [Provided by the deployment](plugins/matter/operator.md#provided-by-the-deployment).

Users with `matter.devices.manage` also see **Battery notifications**: **Low battery at or below (%)** (default 20) and
**Critical at or below (%)** (default 10). Both are whole numbers, and the critical level must be lower than the low one. The
form checks this while you type. See [Matter: Batteries and Alarms](plugins/matter/batteries.md#notifications).

## Thread Network, Commissioning and Software Updates

Thread and Software Updates exist so that the address and the permission are in place, but the functions come with later
plugin versions. Each says so, based on what the sidecar reports (feature families `thread`, `commissioning` and `ota`):

- **Thread Network** explains that Thread is not set up and gives guidance for sharing the 2.4 GHz band between Thread,
  Zigbee and Wi-Fi. Sections for the dataset, Border Routers, radio co-processors and SMLIGHT diagnostics are
  placeholders.
- **Commissioning** is a guided flow on its own page: enter or scan the code, watch the progress, name the device. The code input appears only once a fabric exists: without one, the tab explains why and offers **Set up
  Matter** (or names who has to do it). See [Commissioning, Sharing and Removal](plugins/matter/commissioning.md).
- **Software Updates** lists the software each device runs now. Finding, approving and applying updates comes with OTA
  support.

## Health

One page with the sidecar connection and compatibility, the **storage state**, the fabric, device health counts, the
feature families the sidecar supports and, for users with `thread.network.read`, a Thread placeholder. A card that is not
healthy links to the tab where you can fix it.

| Storage state            | Meaning                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| Storage attached         | Matter runs                                                                                            |
| Attaching storage        | Matter is paused while Attraccess attaches its storage                                                 |
| Storage detached         | Matter is paused. Attraccess attaches again once the sidecar is connected                              |
| Held by another instance | Another Attraccess instance holds the storage. Use one sidecar per Attraccess installation             |
| Insecure connection      | Matter needs TLS, or a sidecar on the same machine (loopback)                                          |
| Storage failed           | Matter could not start from the storage. Check the logs and that `AUTH_SESSION_SECRET` has not changed |

## Live updates

The device list, a device and its state update without reloading the page: Attraccess pushes a short "something changed"
signal and the page reads the new data through the normal, permission-checked API. If live updates are unavailable, the
page says that what you see may be out of date and refreshes itself about every 15 seconds until they work again.
