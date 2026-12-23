# Matter: Data Model and History

<!-- llms-description: Matter device data model: terminology, live devices and names, state and health, direct commands, Actuation History, uninstall, REST endpoints and audit entries. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

What does Attraccess know about a Matter device, and where does it come from? In short: everything current is read from the device, and everything past is in the audit log. Attraccess itself keeps no list of devices.

```mermaid
flowchart LR
  accTitle: Where the data about a Matter device comes from
  D[Matter device] --> S[Sidecar]
  S -->|name, values, health| L[Shown live]
  S -->|events, outcomes| H[Audit log<br>= history]
  C[Direct command] --> S
```

The [administration page](plugins/matter/admin-ui.md) shows this data, and users with `matter.devices.read` can read it through the [REST endpoints](#rest-endpoints). How the parts work together is in the [architecture](plugins/matter/architecture.md), in particular [Who owns what](plugins/matter/architecture.md#who-owns-what).

> [!WARNING]
> **Deleting the Matter plugin's data deletes the Matter fabric for good.** The fabric is stored in the plugin's database tables. Uninstalling the plugin keeps them, however it was installed, and installing it again continues with the same fabric. Only when the administrator also deletes the plugin's data are they dropped: **every device then has to be factory-reset and commissioned again**, and the only way back is a database backup from before. The plugin declares its data protected, so the delete needs the plugin name typed as confirmation. Take a [database backup](plugins/matter/backup-restore.md) first. Disabling or upgrading the plugin keeps the fabric. See [Disable, upgrade and uninstall](#disable-upgrade-and-uninstall).

## Terminology

| English             | Deutsch               | Meaning                                                                                                                                                                                   |
| ------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node                | Node                  | One device in the Attraccess fabric. Identified by the fabric and the node ID.                                                                                                            |
| Endpoint            | Endpoint              | An independently addressable part of a node, such as one socket of a power strip. Identified by node ID and endpoint number.                                                              |
| Bridged device      | Überbrücktes Gerät    | A device behind a Matter bridge. It appears as an endpoint of the bridge and has its own Unique ID.                                                                                       |
| Unique ID           | Eindeutige ID         | An identifier the device reports about itself (`uniqueId`).                                                                                                                               |
| NodeLabel           | NodeLabel             | The name stored on the device itself, at most 32 bytes (umlauts and other non-ASCII letters count as two or more).                                                                        |
| Cluster             | Cluster               | A group of attributes and commands an endpoint supports, such as On/Off.                                                                                                                  |
| Capability profile  | Fähigkeitsprofil      | What an endpoint can do (such as `onOff` or `temperature`), derived from its clusters. See [Standard Capability Profiles](plugins/matter/profiles.md).                                    |
| Requested State     | Angeforderter Zustand | The value Attraccess asked a device to take. It is a request, not a fact.                                                                                                                 |
| Accepted Command    | Angenommener Befehl   | The device answered the command with success. It does **not** mean the device physically did it.                                                                                          |
| Reported State      | Gemeldeter Zustand    | The value the device reports.                                                                                                                                                             |
| Uncertain Actuation | Unsichere Ausführung  | Whether a physical command took effect is unknown (timeout, lost connection, restart, no confirmation). It is never retried automatically and never later turned into success or failure. |

## Live devices

The device list, a device and its state are **read from the sidecar on every request**. Attraccess keeps no device registry and no cache.

- A device is in the list when it is in the fabric. A device that was removed is not in the list any more; its [history](#actuation-history) stays.
- A node ID is unique only **within a fabric**. Node IDs are large numbers (see [Who owns what](plugins/matter/architecture.md#who-owns-what)). Matter's 64-bit IDs travel as decimal strings.
- Devices and parts are addressed by **node ID and endpoint number**. The Matter `uniqueId` of the device, or of a bridged device, is returned too.
- When the sidecar cannot answer, the request fails and the page says why. It never shows old data as current.

| Answer                    | When                                                  |
| ------------------------- | ----------------------------------------------------- |
| `404 not_found`           | There is no such device or endpoint in the fabric     |
| `409 fabric_absent`       | There is no fabric yet                                |
| `503 sidecar_unavailable` | The sidecar is not connected or does not answer       |
| `503 storage_unavailable` | The sidecar has no storage attached: Matter is paused |
| `504 timeout`             | The sidecar did not answer in time                    |

### Names

Attraccess stores no names, descriptions or locations of its own. The name of a device **is its NodeLabel**, so every controller of the device sees the same name.

- A name has at most 32 bytes (UTF-8, as Matter counts it). Umlauts and other non-ASCII letters count as two or more, so "Küchentür Werkstatt Erdgeschoß" (30 letters, 33 bytes) is too long. A device refuses a longer name.
- It can be changed where the device allows it (`labelWritable`). Renaming needs `matter.devices.manage` and writes to the device, so the device must be reachable.
- A part (endpoint) shows its own label (NodeLabel, or a User or Fixed Label of the device) or, without one, its type and number. Only some parts, such as bridged devices, can be renamed.
- Renaming is recorded in the audit log as `matter.node_label_changed`.

`PUT /matter/nodes/:nodeId/label` takes `{ "endpointId": 0, "label": "Laser cutter plug" }`. `endpointId` defaults to `0`, the device itself.

## State

`GET /matter/nodes/:nodeId/endpoints/:endpointId/state` returns `{ nodeId, endpointId, states: [...], capabilities: [...] }`. `capabilities` holds the endpoint's matched [standard profiles](plugins/matter/profiles.md) with normalized values and units. `states` has one entry per state key with these fields:

| Field                | Meaning                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `stateKey`           | `<cluster>.<attribute>`, for example `onOff.onOff`                                            |
| `reported`           | The value the sidecar holds now, with `observedAt`, `quality` and `source`                    |
| `freshness`          | `fresh`, `stale` or `unknown`, derived from the device's [health](#health)                    |
| `requested`          | What the last command asked for, when and with which request ID                               |
| `command`            | `state`: `none`, `requested`, `accepted`, `reported` (confirmed), `uncertain` or `failed`     |
| `confirmed`          | `true` only when the last command was confirmed and the value still matches what it asked for |
| `uncertainActuation` | `true` while the outcome of the last command is unknown                                       |

A device that is `reachable`, `sleeping` or `faulted` is `fresh`, because a live subscription vouches for unchanged values. `stale` and `unreachable` devices are `stale`.

The command fields come from commands held in memory. After a restart of Attraccess they are empty; the outcomes are in the audit log.

## Direct commands

`POST /matter/nodes/:nodeId/endpoints/:endpointId/commands` sends one typed [profile command](plugins/matter/profiles.md#commands) to a device:

```json
{ "commandId": "<a new UUID>", "profileKey": "onOff", "command": "on", "confirm": true }
```

Dimmers take `"args": { "level": 128 }`. Raw cluster and command IDs are refused. An optional `x-correlation-id`
header (a UUID) is sent to the sidecar and recorded. Actions in [flows](plugins/matter/flow-node.md) use
the same service.

**The command ID makes a request safe to repeat.** A repeat with the same ID and the same body returns the remembered
outcome without sending anything. The same ID with a different device, command or arguments answers
`409 command_id_conflict`. Attraccess remembers up to 1,000 commands in memory. After a restart of Attraccess, the
sidecar still refuses to send the same request ID again for 10 minutes.

### Refused before anything is sent

A refusal answers `{ "result": "refused", "reason": "…" }`. Nothing is sent or audited.

| `reason`                             | Status | When                                                                                                |
| ------------------------------------ | ------ | --------------------------------------------------------------------------------------------------- |
| `unknown_device`, `unknown_endpoint` | 404    | No such device or endpoint in the fabric                                                            |
| `unknown_command`                    | 404    | The endpoint's profile has no such command                                                          |
| `invalid_arguments`                  | 400    | Missing, unknown or out-of-range argument                                                           |
| `unsupported_feature`                | 422    | The device's features or accepted commands exclude it                                               |
| `device_unreachable`                 | 409    | Health `unreachable` or `unknown`, or the bridge reports `Reachable` false (unknown does not block) |
| `device_faulted`                     | 409    | Health `faulted`: the device reports a fault, such as a jammed lock. Clear it at the device first   |
| `device_stale`                       | 409    | Health `stale`                                                                                      |
| `sidecar_unavailable`                | 503    | The plugin is not connected to the sidecar                                                          |
| `sidecar_incompatible`               | 503    | The sidecar does not offer commands                                                                 |
| `confirmation_required`              | 409    | A power-on, unlock or unbolt command without `confirm: true`                                        |
| `pin_required`                       | 409    | Unlock or unbolt on a lock that requires a PIN for remote operation                                 |
| `command_in_flight`                  | 409    | Another command for the same state of this endpoint has no result yet                               |
| `state_unknown`                      | 409    | `toggle` without a current On/Off value                                                             |

A missing permission answers `403` as on every route.

### Phases and results

The answer (and `GET /matter/commands/:commandId`) is the command's outcome: `commandId`, `correlationId`, `nodeId`,
`endpointId`, `profileKey`, `command`, `args`, `origin`, `confirmationGiven`, `requestedValue`, `requestedAt`,
`requestedBy`, `phase` (`requested`, `accepted`, `settled`), `result` (null while pending), `reason`, `acceptedAt`,
`rejectedStatus`, `rejectedAt`, `reportedAt`, `reportedValue`, `timedOutAt`, `lateReport` and `uncertainActuation`.
The POST answers as soon as the sidecar did; it does not wait for the confirmation. A rejection that arrives after the
command already ended `uncertain` fills in `rejectedAt` and `rejectedStatus`; the result stays `uncertain`.

```mermaid
flowchart TD
  accTitle: How a direct command ends
  A[Command sent] --> B{Answer of<br>the device?}
  B -->|refused| R[rejected]
  B -->|none| U[uncertain]
  B -->|accepted| C{Value reported<br>within 10 s?}
  C -->|yes| K[confirmed]
  C -->|no| E[Read the value once]
  E -->|as requested| K
  E -->|different| X[contradicted]
  E -->|read failed| N[unconfirmed]
```

After the device accepted the command, Attraccess waits up to 10 seconds for a report of the requested value. Without
one it reads the value **once** from the device (5 seconds). A read is never a second command.

| `result`                        | Meaning                                                                                                  | Uncertain Actuation |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------- |
| `confirmed`                     | Accepted, and a report since the request, or the confirmation read, shows it                             | no                  |
| `rejected`                      | The device refused it, with its status (`rejectedStatus`, such as `BUSY`)                                | no                  |
| `not_sent`                      | Provably never sent to the device                                                                        | no                  |
| `contradicted`                  | Accepted, but the value after the window differs from the requested one                                  | no                  |
| `unconfirmed`                   | Accepted, no matching report, and the read failed or Attraccess stopped                                  | yes                 |
| `uncertain`                     | No answer: `reason` is `timeout`, `sidecar_lost_before_acceptance` or `interrupted` (Attraccess stopped) | yes                 |
| `sidecar_lost_after_acceptance` | Accepted, then the sidecar connection dropped before a confirmation                                      | yes                 |

**A result never changes.** A command is **never sent again automatically**: not after a timeout, a disconnect, a
reconnect or a restart. A stopping plugin ends open commands as `uncertain` (`interrupted`) or, if the device had
accepted them, `unconfirmed`, and records this in the audit log. If Attraccess crashes, only the `requested` entry is
in the audit log. A report that arrives after an uncertain result is recorded as `lateReport` (`at`, `value`,
`matchesRequested`); the result stays.

A sleeping (intermittently connected) device may take longer than the 10 second invoke deadline. Such a command ends
as `uncertain` by design.

### Read now

`POST /matter/nodes/:nodeId/endpoints/:endpointId/read` reads the values of the endpoint's profiles fresh from the
device and returns the same shape as the state endpoint. Nothing on the device changes. One read per device at a time
(`409 read_in_flight`); other failures are `sidecar_unavailable` or `sidecar_incompatible` (503),
`device_unreachable` (409) and `timeout` (504).

## Health and Actuation History

The sidecar keeps one managed subscription per device and reports on it: attribute values as `device.state`, Matter
events as `device.event` and the subscription's health as `subscription.report`. Nobody creates or deletes these
subscriptions by hand: `POST /v1/subscriptions` and `DELETE /v1/subscriptions/{subscriptionId}` answer
`unsupported_capability`.

### Health

The sidecar derives each device's health from the subscription and from time passing:

| State         | Meaning                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `reachable`   | The device reported within its silence window. While the sidecar resubscribes inside the window, it stays `reachable`                                  |
| `sleeping`    | An intermittently connected device (an ICD, a sleepy end device) is not connected right now, but still inside its window                               |
| `stale`       | The sidecar is connected to the device, but the device has not reported within its window                                                              |
| `unreachable` | The sidecar is not connected to the device and the window has passed, or the sidecar saw an explicit loss (see below)                                  |
| `faulted`     | The device reports a fault that blocks it, such as a jammed lock or door. Clear it at the device; the next lock operation the device reports clears it |
| `unknown`     | The device has not been heard from yet since the sidecar started watching, or its health is not available                                              |

The **silence window** comes from what the device negotiated: the longest of the subscription's maximum interval, its
ICD idle duration, its ICD maximum check-in back-off and its session idle interval, plus a grace of half of that (at
least 30 seconds). While none of these is known, 10 minutes apply. A long-idle (LIT) lock that checks in once an hour
is therefore `sleeping` for about 90 minutes before it counts as `unreachable`.

Inside the window, silence alone never makes a device unreachable. Only an explicit loss does: `check_in_missed` or
`peer_left`. That applies to a device that may sleep too: a missed check-in is a loss, not sleep. The device page shows
the sidecar's last reason next to the state. An active fault survives a restart of the sidecar or of Attraccess.

A change to `unreachable` or `faulted`, and a return to `reachable` from `unreachable`, `stale` or `faulted`
(`recovered`), is recorded in the [Actuation History](#actuation-history). `sleeping`, `stale` and `unknown` are
expected states and are not recorded. A change is judged against the last state other than `unknown`.

### Recovery after missed observation

Attraccess can miss events: while it restarts, while Matter is paused, when a subscription is lost, when a device
restarts, or when the event stream cannot resume. Matter devices keep their own event log, so Attraccess then reads
the missed events from the device (`POST /v1/nodes/{nodeId}/events/read`). They are recorded with the device's own
timestamps and marked as recovered. If the device no longer holds the oldest ones, exactly one **history gap** entry
(`matter.history_gap`) names the lost range. A sleeping or unreachable device is read later.

Every event is checked against the history bookkeeping first, so a replayed stream, a new subscription's first report
and a recovery read never record the same event twice. Events from before Attraccess first watched a device are not
history.

A gap entry says events **may** have been missed, not that they were. Matter numbers a device's events across all its
fabrics, and the device shows another ecosystem's private events (for example its access control changes) only to that
ecosystem. Numbers used by such events look like a gap.

### Actuation History

The history of a device is a set of entries in the `matter` audit domain. It covers what happened to the device, never
telemetry. It is read from the audit log only, so it **stays after the device left the fabric**.

| Category      | Entries                                                                                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security`    | `matter.lock_operated`, `lock_operation_failed`, `lock_alarm`, `door_state_changed`, `lock_user_changed`, `lock_state_changed` (changed outside Attraccess), `command_outcome`, `administrators_changed`, `history_gap`, and commissioning, sharing and removal (see [Audit](#audit)) |
| `operational` | `matter.node_health_changed` (only `unreachable`, `faulted` and `recovered`, at most once per device and change in 15 minutes) and `matter.node_label_changed`                                                                                                                        |
| `ota`         | `matter.ota_update`, reserved for firmware updates; not used                                                                                                                                                                                                                          |

**Every entry can be read on its own.** It carries a snapshot of the device at that time: `subjectLabel`, `fabricId`,
`nodeId`, `endpointId`, `uniqueId`, `nodeLabel`, `vendorName`, `productName` and `serialNumber`, as far as they were
known. Numbers that stand for something (such as a lock operation type) come with a readable label
(`lockOperationTypeLabel`).

Entries about what the device did are attributed to the **system**, never to an Attraccess user who did not act. The
exception is the `requested` entry of a direct command, whose actor is the user who sent it. The detail `origin` says
where an actuation came from: `attraccess_command`, `external_fabric` (another ecosystem such as Apple Home), `manual`,
`keypad`, `automatic`, `schedule`, `device` or `unknown`. A `command_outcome` carries the user who requested the
command as `requestedBy`. That detail is in the audit log only; the history API leaves it out.

Entries made from the device have `observation` (`live` or `recovered`). Entries made from a device event (lock
operations, errors and alarms, door states, lock user changes) also carry the device's `eventNumber` and, when the
device has a clock, `deviceTimestamp`.

The history follows the audit log's settings. While audit recording is paused, or the `matter` domain is switched off
(see [Audit log](settings/audit-log.md#control-recording)), nothing is recorded, and those events are missing from the
history for good. Retention is the audit log's global retention period; the plugin keeps no copy.

`GET /matter/nodes/:nodeId/history` returns pages of 25 entries by default (`limit` up to 100), newest first, with
`nextCursor` for the next page. It takes the current fabric, or the newest fabric the audit log knows; `fabricId`
selects another one. It answers `503` while the audit log cannot be read, and `404` when there is no fabric to read a
history of.

## Disable, upgrade and uninstall

| Event                                                                                             | What happens to the Matter data                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin disabled or not loaded (plugins disabled globally, a failed load, a boot-guard quarantine) | Nothing is deleted. The sidecar loses its storage and pauses Matter until the plugin loads again. Events are recovered from the devices as far as they still hold them.                                                         |
| Plugin upgrade                                                                                    | The fabric and the connection settings are kept. One exception: see [Upgrading from an earlier Matter release](plugins/matter/operator.md#upgrading-from-an-earlier-matter-release).                                            |
| Plugin removed (any install type), data kept                                                      | The Matter tables are kept. Matter pauses until the plugin is installed again (by any method), and then continues with the same fabric ([Removing a Plugin](plugins/installing-plugins.md#removing-a-plugin)).                  |
| **Plugin data deleted** (on removal, or later under **Data of removed plugins**)                  | **All Matter tables are dropped, including the fabric.** Every device has to be factory-reset and commissioned again, unless you restore a database backup from before. Entries already in the audit log are not Matter tables. |

## REST endpoints

All endpoints are under `/api/matter/…`. Reading needs `matter.devices.read`. For the other keys see [Permissions](plugins/matter/permissions.md).

| Endpoint                                                                       | Purpose                                                                                                                  |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /matter/nodes`                                                            | The devices in the fabric now, with identity and health                                                                  |
| `GET /matter/nodes/:nodeId`                                                    | One device with endpoints, clusters, matched profiles and other administrators                                           |
| `GET /matter/nodes/:nodeId/health`                                             | The device's health                                                                                                      |
| `GET /matter/nodes/:nodeId/history?cursor=&limit=&fabricId=`                   | The device's Actuation History, newest first, from the audit log                                                         |
| `PUT /matter/nodes/:nodeId/label`                                              | Rename a device or part (`matter.devices.manage`)                                                                        |
| `GET /matter/nodes/:nodeId/endpoints/:endpointId/state`                        | The state entries and normalized profile values                                                                          |
| `POST /matter/nodes/:nodeId/endpoints/:endpointId/commands`                    | Send a direct command (`matter.devices.command-direct`)                                                                  |
| `GET /matter/commands/:commandId`                                              | A command's outcome, while Attraccess remembers it                                                                       |
| `POST /matter/nodes/:nodeId/endpoints/:endpointId/read`                        | Read now                                                                                                                 |
| `GET /matter/profiles`                                                         | The [profile catalogue](plugins/matter/profiles.md)                                                                      |
| `GET /matter/fabric`, `POST /matter/fabric/create`                             | The fabric status and storage state; create the fabric (`matter.devices.manage`)                                         |
| `GET /matter/overview`                                                         | Every battery and every active alarm of the devices in the fabric                                                        |
| `GET`, `PUT`, `DELETE /matter/connection`, `POST /matter/connection/reconnect` | Read, save or remove the connection to the sidecar; connect again (`matter.devices.manage`)                              |
| `GET /matter/connection/status`                                                | Whether the sidecar is connected                                                                                         |
| `GET`, `PUT /matter/battery-settings`                                          | From which battery level administrators are told (`matter.devices.manage`), see [Batteries](plugins/matter/batteries.md) |

Commissioning, sharing and removal have their own endpoints, see [Commissioning](plugins/matter/commissioning.md).

## Audit

The audit domain `matter` records the entries below, each shown with a readable name in the audit log. The subject of a
device entry shows a number derived from the fabric and node ID; the details carry the IDs and the snapshot described in
[Actuation History](#actuation-history). No entry contains the service token, fabric keys, a setup code or a sharing
code. Telemetry is never audited.

| Action                                                                            | When                                                                                                           |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `matter.connection_saved`, `connection_removed`, `connection_reconnect_requested` | The connection settings changed, or somebody chose to reconnect                                                |
| `matter.fabric_created`                                                           | The fabric was created                                                                                         |
| `matter.commissioning_started`                                                    | A commissioning attempt started; `attestationOverride` says whether it carries the development override        |
| `matter.commissioning_failed`                                                     | The attempt failed: failure code, step, attestation finding types and, for `already_commissioned`, the node ID |
| `matter.commissioning_interrupted`                                                | The attempt was interrupted: sidecar or plugin restart, lost connection or timeout                             |
| `matter.commissioning_cancelled`                                                  | The user cancelled the attempt                                                                                 |
| `matter.commissioning_attestation_overridden`                                     | The attempt went on although attestation failed (development override), with the finding types                 |
| `matter.node_commissioned`                                                        | A device joined; `attestation` is `verified` or `overridden`, with any warning finding types                   |
| `matter.commissioning_finished`                                                   | The naming step saved names                                                                                    |
| `matter.node_label_changed`                                                       | A device or part was renamed, with the previous name                                                           |
| `matter.node_removed_from_fabric`                                                 | The device left the Attraccess fabric                                                                          |
| `matter.node_force_removed_from_fabric`                                           | The sidecar forgot the device without contacting it                                                            |
| `matter.node_removal_failed`                                                      | A removal failed: mode (`normal` or `force`) and reason                                                        |
| `matter.node_shared`, `node_share_revoked`, `node_share_expired`                  | A sharing window was opened, closed by a user, or ran out                                                      |
| The history entries above                                                         | See [Actuation History](#actuation-history)                                                                    |

The subject of `matter.commissioning_started`, `_failed`, `_interrupted`, `_cancelled`, `_attestation_overridden` and
`_finished` is the commissioning session (`sessionRef` in the details).
