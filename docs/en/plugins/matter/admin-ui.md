# Matter: Administration Page

<!-- llms-description: The Matter administration page under Devices: its tabs, who sees what, degraded states, the device lifecycle UI, live updates and what is still coming. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

**Devices → Matter** is the one place to look after Matter in Attraccess. It has a single entry in the sidebar and
several tabs below it. The address of each tab can be bookmarked or shared; the browser's back and forward buttons and a
reload keep your place.

```text
 Matter
 ┌───────────────────────────────────────────────────────────────────────────────────────┐
 │ ⚠ Matter sidecar unreachable                                                          │
 │   Unreachable since 12:03. [Open Infrastructure] [Retry now]                          │
 ├───────────────────────────────────────────────────────────────────────────────────────┤
 │ Devices │ Infrastructure │ Thread Network │ Commissioning │ Health │ Software Updates │
 ├───────────────────────────────────────────────────────────────────────────────────────┤
 │ Show: [All active ▾]   ( ) Include archived and removed                               │
 │ ┌─────────────────────────────────────────────────────────────────────────────────┐   │
 │ │ Plug (7)   [Unclaimed] [Reachable]                                              │   │
 │ │ ⚠ Unclaimed device – cannot be used in flows until claimed.                     │   │
 │ │ Acme / Plug · Software 1.0.3 · 2 parts · last seen 12:01                        │   │
 │ │ [Claim] [Archive] [Force remove] [Details]                                      │   │
 │ └─────────────────────────────────────────────────────────────────────────────────┘   │
 └───────────────────────────────────────────────────────────────────────────────────────┘
```

On a phone the tabs become a drop-down list above the content.

## Who sees what

The page opens for users with `matter.devices.read` or `thread.network.read`. Each tab then checks its own key, and users
only see the tabs they may use. A link to a tab you may not see takes you to the first tab you may. The keys are described
in [Matter: Permissions](plugins/matter/permissions.md).

| Tab              | Visible with                                   | Actions need                                                                                          |
| ---------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Devices          | `matter.devices.read`                          | `matter.devices.manage`: claim, repair, relink, archive, restore, force remove, names, reconciliation |
| Infrastructure   | `matter.devices.read`                          | `matter.devices.manage`: settings, fabric, recovery key, backup, restore                              |
| Thread Network   | `thread.network.read`                          | `thread.network.manage` (no action yet)                                                               |
| Commissioning    | `matter.devices.commission`                    | –                                                                                                     |
| Health           | `matter.devices.read` or `thread.network.read` | – (Thread cards need `thread.network.read`)                                                           |
| Software Updates | `matter.devices.read`                          | `matter.devices.manage` (approve and apply, later)                                                    |

Read-only users see no edit or lifecycle button at all, and Attraccess never sends a request their permissions would be
refused for.

## Degraded states

While the sidecar is not connected, a banner on every tab says why and where to fix it: **not set up**, **connecting**,
**unreachable**, **token rejected**, **incompatible** or **misconfigured**. It shows since when, when the next attempt
happens, and links to **Infrastructure**. Users with `matter.devices.manage` also get **Retry now**, which reconnects at
once instead of waiting for the next attempt. A warning about an unencrypted connection (plain `http` to another
machine) appears in the same place.

The rest of the page stays usable: the device list shows what Attraccess last knew, and a failing request only affects the
section it belongs to. If the whole Matter page ever crashes, Attraccess contains it; the rest of the application keeps
working.

## Setting up Matter

Devices join Attraccess's own Matter network identity, the **fabric**. On a fresh installation there is none yet. While
the sidecar is connected but has no fabric, a **Set up Matter first** banner appears below the connection banner on every
tab except Infrastructure and Commissioning (there the fabric card and the Commissioning notice offer the same). Users with `matter.devices.manage` get **Set up
Matter**, which opens the setup dialog in place: you stay on the tab you were on. Everyone else reads that an
administrator with **Manage Matter devices** has to set it up.

The setup dialog explains the fabric and offers two ways:

- **Set up new** creates a new fabric. After an explicit confirmation (**Create**), Attraccess creates the fabric, a
  recovery key and the first backup, then shows the recovery key once. The dialog cannot be closed until you confirm you
  saved the key. If a recovery key already existed, this step is skipped.
- **Restore from backup** opens the restore wizard, for example after a reinstallation. It is disabled with the reason
  when a restore is not possible (for example over an unencrypted connection).

Opening or closing the dialog creates nothing; nothing is ever created or restored automatically. Afterwards the banner
disappears and the Commissioning tab shows the flow without a reload.

The order follows what has to be fixed first: while the sidecar is not connected, only the connection banner shows. When
the fabric needs recovery, a **Matter needs recovery** banner leads to the recovery on Infrastructure (**Open
recovery**, or **Open Infrastructure** for users who may only read); it never offers to set up a new fabric. See [Matter: Backup and Recovery](plugins/matter/backup-restore.md).

## Devices

The list shows each device with its name (or product name and node ID), lifecycle state, its health (reachable,
sleeping, stale, unreachable, faulted; a sleeping device is not shown as offline), vendor
and product, software and hardware version, the number of parts and when it was last seen. **Show** filters by state;
archived and removed devices are hidden unless you include them.

Devices that need a decision come first and are explained:

| State     | Meaning                                                                                | What you can do                                                  |
| --------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Unclaimed | The device is in the fabric, but nobody has taken it over. It cannot be used in flows. | **Claim** (with an optional name), **Archive**, **Force remove** |
| Detached  | The record lost its device (no longer listed, or the fabric changed). Not usable.      | **Repair**, **Relink**, **Archive**, **Force remove**            |
| Claimed   | In use.                                                                                | **Repair**, **Force remove** (on the detail page)                |
| Archived  | Hidden from the list, not usable.                                                      | **Restore**, **Force remove**                                    |
| Removed   | Gone from Attraccess; history is kept.                                                 | –                                                                |

Unclaimed and detached devices change nothing but through these actions: no test controls and no "use" button (**Read now** only reads). **Relink** asks you to
choose the unclaimed device that replaced the detached one. If vendor, product or serial number differ, you confirm that
in a second step. **Force remove** asks for a confirmation that says it only removes the device from Attraccess: it does
not factory-reset the device and does not remove it from the Matter fabric. See
[Matter: Data Model and Lifecycle](plugins/matter/data-model.md) for what each action does.

**Reconciliation** shows the result of the last comparison with the sidecar's inventory, and **Run reconciliation now**
starts one.

### One device

**Details** opens the device on its own page (`/matter/devices/<id>`) with a link back to the list. It shows

- the identity the device reports: vendor, product, serial number, hardware and software version, attestation,
- name, description and location, editable for a claimed device (at most 100, 500 and 100 characters),
- **Parts of this device**: the endpoints as a tree, with the same one-sentence explanation as the naming step. Each
  part is titled by its name, or by its everyday type and number (such as "Socket (part 1)" or "Unknown kind of part
  (part 3)"); a named part shows that type label beside the name. A chip adds the primary profile in plain words (such
  as "Switch") when the type label does not already say it. Parts that only serve the device (the device itself, a
  bridge's aggregator, software updates, power supply) carry a one-line explanation and no name field. If the device
  has no other part, or the part already has a name, it has a name field in place of the explanation. Every other part
  has an editable name. Each part shows the bridge it sits behind and whether the bridge sees it, and its capabilities: every matched [standard profile](plugins/matter/profiles.md) with its values and units,
  **Supported** or **Partially supported**, **Tested by Attraccess** or **Not tested by Attraccess** (information
  only), **Stale** markers, why a value is unknown, counter resets and wraps with the value before them, the period of
  periodic energy values, dimmer levels as a percentage, and on switches the note that they are not a machine-safety
  authorization. Parts with commands can have [test controls](#test-controls), and **Read now** reads the values
  fresh from the device. Other current state (such as a lock's) follows with **Current** or
  **Stale** markers and the time of the observation,
- **Health**: the state and since when, the last sign of life, the report interval, how long the device may stay
  silent, its power-saving mode, an active fault, and a notice while events may have been missed,
- a value found different after a period nobody observed the device carries **Changed while not observed**,
- where the device is used in flows (not available yet: the page says "Not used in any flow"),
- **History**: what the device reported, newest first, with where it came from (another ecosystem, the keypad, an
  Attraccess command), recovered entries marked as such, and **Show older entries** for more. It is read from the audit
  log; when that cannot be read, the page says so instead of showing an empty history,
- a collapsed **Diagnostics** section with raw device types, cluster, attribute and command IDs, the capabilities and
  matched profiles (with what is missing) as JSON, the clusters no profile reads yet, and for each endpoint where every
  capability value came from. You never need it to use a device; it is meant for support.

### Test controls

Users with `matter.devices.command-direct` see test controls on each capability of a claimed device that has commands:
**On**, **Off** and **Toggle**, and for dimmers a level (0 to 254) with **Set level**. A command the device cannot take
now is disabled, with the reason in plain words. Next to the controls the page says that they are **not a
machine-safety control**.

The controls start **locked**. **Unlock test controls** opens a dialog that says they switch the real device at once,
that On/Off is not a machine-safety control and that a command that timed out is never repeated. Unlock only after
ticking **I understand that these buttons switch the real device**. From then on commands are sent without further questions. **Lock test controls**, leaving the
page or reloading locks them again; the unlock is not stored.

Under each capability the page shows the outcome of its last command and updates it live: waiting for confirmation,
confirmed, rejected (with the device's status), not sent, contradicted, unconfirmed, uncertain ("may or may not have
switched; not repeated"), a late report, or why the command was refused. If no answer arrives, pressing the same button
again repeats the request with the same command ID: the command is sent at most once. If Attraccess never received the
first request, it is sent now. The outcomes are described under
[Direct commands](plugins/matter/data-model.md#direct-commands).

**Read now** (needs only `matter.devices.read`, no unlock) reads the part's values from the device.

### Help texts

Name, location and description fields say what they are for, with an example and where the value appears. The naming
step, the device page and the claim dialog use the same texts. Matter terms (fabric, sidecar, commissioning, setup and
sharing code, recovery key, part, attestation, reconciliation, claimed and unclaimed) carry a visible one-sentence
explanation where they first appear, and a **?** button that opens more detail. The button opens on a click, a tap, or
Enter or Space, and is named by its question (for example "What is a fabric?"). See
[Matter terms in plain words](plugins/matter/overview.md#matter-terms-in-plain-words).

## Infrastructure

The connection status (state, sidecar, matter.js and wire versions, compatibility, capabilities), the **connection
settings** and the **fabric and backup** section. While the sidecar is not connected, the versions are marked **last
known**. The settings form checks the URL (`http` or `https`), the token (32 to 512 printable characters) and the CA
certificate (PEM) while you type. If another administrator saves different settings while you edit, the form tells you,
keeps your edits and asks you to reload before you can save, so nothing is overwritten silently. **Clear CA certificate**
can be undone until you save. The token is never shown again after saving. Everything else about the connection is in
[Matter: Operator Guide](plugins/matter/operator.md), the fabric and backups in
[Matter: Backup and Recovery](plugins/matter/backup-restore.md). Without a fabric, the fabric card offers **Set up
Matter**, which opens the same setup dialog as the banner.

## Thread Network, Commissioning and Software Updates

Thread and Software Updates exist so that the address and the permission are in place, but the functions come with later plugin versions.
Each says so, based on what the sidecar reports (feature families `thread`, `commissioning` and `ota`):

- **Thread Network** explains that Thread is not set up and gives guidance for sharing the 2.4 GHz band between Thread,
  Zigbee and Wi-Fi. Sections for the dataset, Border Routers, radio co-processors and SMLIGHT diagnostics are
  placeholders.
- **Commissioning** is a guided flow on its own page: prepare the device, enter or scan the code, watch the progress, name
  the device. When the sidecar does not report the `commissioning` family, the tab says so and offers no input. The code
  input appears only once a fabric exists: without one, the tab explains why and offers **Set up Matter** (or names who
  has to do it); while the sidecar is not connected or the fabric needs recovery, it says so instead. Sharing,
  removal from the fabric and the device's other administrators are not on this tab: a device's own page shows them. See
  [Commissioning, Sharing and Removal](plugins/matter/commissioning.md).
- **Software Updates** lists the software each device runs now. Finding, approving and applying updates comes with OTA
  support.

## Health

One page with connection, compatibility, fabric, backup, reconciliation and event counters, device health counts, the feature families the sidecar
supports and, for users with `thread.network.read`, a Thread placeholder. A card that is not healthy links to the tab where
you can fix it. The connection cards follow the status, which the page checks every 5 seconds; fabric, backup and
reconciliation refresh every 30 seconds. Both pause while the browser tab is in the background.

## Live updates

The device list, a device and its state update without reloading the page: Attraccess pushes a short "something changed"
signal and the page reads the new data through the normal, permission-checked API. If live updates are unavailable, the page
says that what you see may be out of date and refreshes itself about every 15 seconds until they work again.
