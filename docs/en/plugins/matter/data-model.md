# Matter: Data Model and Lifecycle

<!-- llms-description: Matter device data model: terminology, nodes, endpoints, lifecycle, state semantics, reconciliation, device health, Actuation History, admin actions and data retention. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

> **Uninstalling the Matter plugin deletes all Matter data in Attraccess.** The host drops the plugin's declared tables on uninstall, which removes all `plugin_matter_*` tables: the device records, your names, descriptions and locations, and the connection settings. The Matter fabric in the sidecar is **not** touched, so after a reinstall the previously commissioned nodes reappear as **Unclaimed** and have to be claimed again. Flow nodes that referenced the old records lose their references. This is the one exception to "Matter data is never silently dropped". Disabling and upgrading the plugin keep all data (see [Disable, upgrade and uninstall](#disable-upgrade-and-uninstall)).

This page describes how Attraccess records Matter devices, what the stored state means, and which administrator actions exist. It builds on the [architecture](plugins/matter/architecture.md). The [administration page](plugins/matter/admin-ui.md) shows this data, and users with `matter.devices.read` can read it through the REST endpoints listed [below](#rest-endpoints).

## Terminology

| English               | Deutsch                  | Meaning                                                                                                                                                                                                                 |
| --------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node                  | Node                     | One commissioned Matter device as Attraccess knows it. Identified by the fabric and the node ID.                                                                                                                        |
| Endpoint              | Endpoint                 | An independently addressable part of a node, such as one socket of a power strip. Identified by node and endpoint ID.                                                                                                   |
| Bridged device        | Überbrücktes Gerät       | A device behind a Matter bridge. It appears as an endpoint of the bridge and has its own unique ID.                                                                                                                     |
| Cluster               | Cluster                  | A group of attributes and commands an endpoint supports, such as On/Off.                                                                                                                                                |
| Capability profile    | Fähigkeitsprofil         | What an endpoint can do (such as `onOff` or `temperature`), derived from its clusters; the first match (refined by device type) is its primary profile. See [Standard Capability Profiles](plugins/matter/profiles.md). |
| Requested State       | Angeforderter Zustand    | The value Attraccess asked a device to take. It is a request, not a fact.                                                                                                                                               |
| Accepted Command      | Angenommener Befehl      | The device answered the command with success (protocol acceptance). It does **not** mean the device physically did it.                                                                                                  |
| Reported State        | Gemeldeter Zustand       | The last value the device reported, with the time it was observed.                                                                                                                                                      |
| Stale                 | Veraltet                 | The last report is older than the time it should have been refreshed within. Shown as freshness `stale`.                                                                                                                |
| External State Change | Externe Zustandsänderung | The device reported a different value although no command was in flight: someone used the device directly.                                                                                                              |
| Fault                 | Störung                  | The device or sidecar reported a fault for a value. The value's quality is `fault` until a good report arrives.                                                                                                         |
| Uncertain Actuation   | Unsichere Ausführung     | Whether a physical command took effect is unknown (timeout, lost connection, restart, no confirmation). It is never retried automatically and never later turned into success or failure.                               |
| Unclaimed             | Nicht übernommen         | The sidecar lists the node, but no administrator has taken it over. Quarantined: nothing can use it.                                                                                                                    |
| Claimed               | Übernommen               | An administrator took the node over.                                                                                                                                                                                    |
| Detached              | Getrennt                 | The record exists in Attraccess, but the sidecar does not list it (any more) in the expected fabric. Nothing is deleted.                                                                                                |
| Archived              | Archiviert               | Set aside by an administrator. Reconciliation leaves it alone.                                                                                                                                                          |
| Removed               | Entfernt                 | Retired. The row stays as history. The same identity can appear again later as a new record.                                                                                                                            |

## Who is authoritative for what

- The **sidecar** is authoritative for the fabric: which nodes and endpoints exist and their protocol identity (vendor, product, serial number, software version, attestation, clusters).
- **Attraccess** is authoritative for names, descriptions, locations, lifecycle decisions, the audit log and the stable IDs.

Reconciliation never writes to the sidecar and never overwrites a name, description or location. An administrator's edit never changes protocol identity.

## Stable references

Every node and endpoint has an Attraccess-generated UUID. Flow nodes refer to these UUIDs, never to raw Matter IDs, so a reference survives a [relink](#actions). In the audit log, an entry's subject shows a number derived from the UUID; the full UUID is in the entry's details (`nodeRef`, `endpointRef`, `fabricRef`, see [Audit](#audit)). Matter's 64-bit IDs are stored as decimal strings. A node ID is only unique **within a fabric**, so a node is always identified by the fabric **and** the node ID; the same node ID on another fabric is a different node.

The data model has no column that links a Matter record to an Attraccess resource. Such links live only in flow node configuration.

## Lifecycle

| State       | Meaning                                            | Leaves with                                                                                                                    |
| ----------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `unclaimed` | Listed by the sidecar, not taken over (quarantine) | Claim, archive, force-remove, relink as the source (to `removed`, merged), or reconciliation when the sidecar stops listing it |
| `claimed`   | Taken over by an administrator                     | Force-remove, or reconciliation when the sidecar stops listing it                                                              |
| `detached`  | Known to Attraccess, not listed by the sidecar     | Reconciliation (not for `fabric_mismatch`) or repair when it is listed again, relink, archive, force-remove                    |
| `archived`  | Set aside; reconciliation never changes it         | Restore (to `detached`), force-remove                                                                                          |
| `removed`   | Retired; the row is kept as history                | Nothing                                                                                                                        |

A detached node records why: `absent_from_sidecar` (the sidecar no longer lists it), `fabric_absent` (the sidecar has no fabric) or `fabric_mismatch` (the sidecar runs a different fabric, see [below](#restored-databases-and-replaced-sidecars)). A node detached with `fabric_mismatch` stays detached even if its original fabric returns; only repair or relink brings it back.

```text
 sidecar lists a new node ─► unclaimed ───claim───► claimed
                              │     ▲                │   ▲
                   not listed │     │ re-attach      │   │ re-attach
                              ▼     │                ▼   │
                           ┌───────────────────────────────────┐
                           │             detached              │
                           └───────────────────────────────────┘

 re-attach      listed again (reconciliation, not for fabric_mismatch) or repair:
                back to claimed if the node was ever claimed, otherwise unclaimed
 relink         detached ─► claimed or unclaimed, as for re-attach (same UUID, new identity);
                the unclaimed source node ─► removed (merged)
 archive        detached or unclaimed ─► archived
 restore        archived ─► detached
 force-remove   any state except removed ─► removed
```

Reconciliation never claims a node on its own, never deletes a record and never silently adds one.

## Reconciliation

Reconciliation compares the sidecar's node list with Attraccess's records. It runs when the connection reaches `connected`, when the event stream asks for it, when observation of a device broke (see [Recovery after missed observation](#recovery-after-missed-observation)), after a successful commissioning, and on demand (`POST /matter/reconciliation`). Runs never overlap: triggers that arrive during a run are merged into one follow-up run. There is no timer.

It changes something **only** when the sidecar answers `inventory.list` with `authoritative: true`. In every other case nothing changes and the result is recorded:

| `lastResult`                | When                                                                     |
| --------------------------- | ------------------------------------------------------------------------ |
| `applied`                   | An authoritative inventory was applied                                   |
| `skipped_unavailable`       | The sidecar is not connected, is degraded, or does not support inventory |
| `skipped_non_authoritative` | The sidecar answered with `authoritative: false` (a partial view)        |
| `failed`                    | A timeout or another error                                               |

With an authoritative inventory:

1. A node the sidecar lists that Attraccess does not know becomes **unclaimed** (audit `matter.node_quarantined`).
2. A claimed or unclaimed record the sidecar does not list becomes **detached** (`matter.node_detached`).
3. A detached record whose exact identity (fabric and node ID) is listed again is **re-attached**: back to claimed if it was ever claimed, otherwise unclaimed (`matter.node_reattached`). A record detached with `fabric_mismatch` is the exception: it stays detached, and the run summary only notes it.
4. An archived record is never changed. If it reappears, the run summary only notes it.
5. Endpoints, clusters and capabilities are refreshed. Vanished ones are marked removed, never deleted. A bridged endpoint whose bridged unique ID changed is retired (reason `replaced`) and a new record is created, so a flow reference never silently points at different hardware.

The `lastSeenAt` of nodes and endpoints is the sidecar's observation time, not the time of the run. Running it again against the same answer therefore changes nothing and writes no audit entries.

### Restored databases and replaced sidecars

If the Attraccess database is restored from another time, or the sidecar storage is reset or replaced, the sidecar reports a fabric that differs from the one Attraccess knew. Then:

- The old fabric becomes `absent`; its claimed and unclaimed nodes become **detached** with `fabric_mismatch`. They stay detached even if the old fabric returns later; only repair or relink brings them back.
- The new fabric's nodes become **unclaimed**. They are **never matched automatically**, even when node IDs or serial numbers are equal, because that could bind a flow to the wrong physical device. Matching is explicit only, through [relink](#actions).
- The audit log gets `matter.fabric_mismatch_detected`.

If the sidecar has no fabric at all, the claimed and unclaimed nodes become detached with `fabric_absent`. What happens next depends on the fabric the sidecar reports later:

- The **same** fabric: the `fabric_absent` nodes are re-attached by exact identity, as above.
- A **different** fabric (a wiped sidecar first comes up without a fabric and only then with a new one): this is the same restore mismatch. The `fabric_absent` nodes become `fabric_mismatch`, and the audit log gets `matter.fabric_mismatch_detected`.

If the Attraccess database is **older** than the sidecar, the nodes it does not know are quarantined as unclaimed. If it is **newer**, the nodes the sidecar no longer lists are detached.

## Commissioning, removal and other administrators

Commissioning (see [Commissioning](plugins/matter/commissioning.md)) creates the node directly as `claimed` by the commissioning user, with its endpoints, in one transaction. Removing a node from the fabric, or forcing the removal, sets `lifecycleState` to `removed` with `removalReason` `removed_from_fabric` or `forced_from_fabric`; the record-only force-remove keeps its own reason. Endpoints are retired and history stays. A `removed` node is never claimed again; commissioning the device again creates a new record.

A node carries its other administrators (fabric index, vendor ID, fabric label and whether the fabric is Attraccess's own) as a JSON text column `administrators`. Plugin storage migration 3 adds it together with the boolean column `attestation_overridden`, which marks a node commissioned with the development attestation override (see [Commissioning](plugins/matter/commissioning.md#development-override)). Both columns are nullable; rows written before the migration carry null. It is shown read-only. Actions of an external fabric are never attributed to an Attraccess user: such audit and history entries carry no `userId`.

## Actions

All actions need `matter.devices.manage`, validate their input, are audited and answer `409` for a transition that is not allowed and `404` for an unknown ID.

| Action       | From                                      | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claim        | `unclaimed`                               | Takes the node over, with an optional name.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Relink       | `detached` (target), `unclaimed` (source) | Moves the source's protocol identity, endpoints, clusters and state onto the detached record. Its UUID, names and flow references stay. The record returns to the state it had before it was detached: claimed if it was ever claimed, otherwise unclaimed. Relink does not claim implicitly. The source becomes `removed` (merged). If vendor, product or serial number differ, the call answers `409` unless `confirmIdentityMismatch: true` is sent.                    |
| Repair       | `unclaimed`, `claimed`, `detached`        | Re-reads one node from the sidecar and refreshes identity, endpoints and capabilities. Re-attaches a detached node the sidecar reports with the same identity. Answers `409` ("Run a reconciliation first") when the node's fabric is not the active one, so two fabrics are never active at once; `409` when the sidecar runs a different fabric, has no fabric or does not report the node; `503` when the sidecar cannot answer. Nothing changes in any of these cases. |
| Archive      | `detached`, `unclaimed`                   | Sets the node aside.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Restore      | `archived`                                | Back to `detached`, with the reason it was detached with (for a node archived while unclaimed: `absent_from_sidecar`, or `fabric_mismatch` when its fabric is no longer the active one). A node detached by a fabric mismatch stays `fabric_mismatch`, so it is not re-attached by itself. Any other node is re-attached by the next reconciliation if the sidecar lists it.                                                                                               |
| Force-remove | any state except `removed`                | Retires the record and its endpoints. History stays. **Attraccess only:** the sidecar is not touched, so if it still lists the node, the next reconciliation quarantines it again as a **new** unclaimed record. Needs `confirm: true`.                                                                                                                                                                                                                                    |
| Edit         | any state except `removed`                | Changes name, description or location (and nothing else).                                                                                                                                                                                                                                                                                                                                                                                                                  |

The relink request is sent to the detached target (`POST /matter/nodes/:id/relink`) with this body:

```json
{ "sourceNodeId": "<the source record's id (UUID), not its Matter nodeId>", "confirmIdentityMismatch": true }
```

`confirmIdentityMismatch` is optional. Endpoints are matched by endpoint ID (and by bridged unique ID when known); the state rows of a matched endpoint are replaced by the source's current state.

A sidecar release that cannot read single nodes answers `unsupported_capability`; repair then answers `503` and changes nothing.

## State

Each endpoint has one row per state key such as `onOff.onOff`, updated in place. High-frequency reports only update that row. They create no history and no audit entries.

`GET /matter/endpoints/:id/state` returns `{ endpointRef, states: [...], capabilities: [...] }`. `capabilities` holds the endpoint's matched [standard profiles](plugins/matter/profiles.md) with normalized values and units. `states` has one entry per state key with these fields:

| Field                    | Meaning                                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stateKey`               | `<cluster>.<attribute>`, for example `onOff.onOff`                                                                                                                                                   |
| `reported`               | The last value, when it was observed and received, where it came from (`subscription_report`, `read`, `command_response`) and its quality                                                            |
| `freshness`              | `fresh`, `stale` or `unknown` (never reported), computed when you read it from `observedAt` and `staleAfterMs`                                                                                       |
| `staleAfterMs`           | Milliseconds after `observedAt` at which the value counts as stale: 600000 (10 minutes) by default, or twice the subscription's maximum interval when known                                          |
| `requested`              | The value asked for, when, by whom, with the request ID and correlation ID                                                                                                                           |
| `command`                | `none`, `requested`, `accepted`, `reported` (confirmed), `uncertain` or `failed`, with the accepted and reported times                                                                               |
| `confirmed`              | `true` only when a report equal to the requested value arrived **after** the request, that report resolved the accepted command, and no external state change happened since                         |
| `externalChange`         | A report that differs from the last one while no command was in flight (`requested` or `accepted`), also after a command settled; the requested value arriving after an uncertain command is not one |
| `fault`                  | A fault code, message and time, cleared by the next good report                                                                                                                                      |
| `changedWhileUnobserved` | `{ at }` when a reconciliation found the value different after a period nobody observed the device (see [Recovery](#recovery-after-missed-observation)), else `null`                                 |
| `uncertainActuation`     | `true` while the command is `uncertain`                                                                                                                                                              |

**Accepted never means done.** An accepted command is shown as accepted until it has a result: a matching report, the confirmation read, or a lost connection or restart (see [Phases and results](plugins/matter/data-model.md#phases-and-results)). "After the request" compares the plugin's own receive time with the request time, so a device or sidecar clock running behind does not matter. An `uncertain` command stays uncertain until a new request: a later report updates the value and is recorded as a late report, nothing more.

**Reconciliation never resolves a command.** A value from a reconciliation snapshot or from a new subscription's first report was not watched as it changed. It updates the current value (and may set `changedWhileUnobserved`) but never confirms or fails a command and is no late report.

An external state change is also recorded after a command has settled (`reported` or `failed`), for example when somebody switches the device back by hand. `confirmed` then becomes `false`.

A fault report sets quality `fault` and the fault fields but keeps the last good reported value. It neither confirms a command nor counts as an external state change. The next good report clears the fault.

Retired endpoints (removed from the sidecar, replaced bridged hardware, a force-removed node) keep their state rows, so `GET /matter/endpoints/:id/state` still answers for them.

The record of requested commands is bounded: the newest 1,000 rows, and nothing older than 30 days. A command ID is
recognised as a repeat only while its row is kept.

## Direct commands

`POST /matter/endpoints/:id/commands` sends one typed [profile command](plugins/matter/profiles.md#commands) to a device:

```json
{ "commandId": "<a new UUID>", "profileKey": "onOff", "command": "on", "confirm": true }
```

Dimmers take `"args": { "level": 128 }`. Raw cluster and command IDs are refused. An optional `x-correlation-id`
header (a UUID) is stored with the command and sent to the sidecar. The same service will serve the command flow node.

**The command ID makes a request safe to repeat.** The plugin stores the command before it sends it and sends it only
once. A repeat with the same ID and the same body returns the stored outcome without sending anything; the same ID
with a different endpoint, command or arguments answers `409 command_id_conflict`.

### Refused before anything is sent

The checks run in this order. A refusal answers `{ "result": "refused", "reason": "…" }`; nothing is sent, stored or
audited.

| `reason`                                                | Status | When                                                                                                                                                        |
| ------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unknown_endpoint`, `unknown_device`, `unknown_command` | 404    | No such endpoint or device, or the endpoint's profile has no such command                                                                                   |
| `invalid_arguments`                                     | 400    | Missing, unknown or out-of-range argument                                                                                                                   |
| `not_claimed`                                           | 409    | The device is not claimed                                                                                                                                   |
| `unsupported_feature`                                   | 422    | The device's features or accepted commands exclude it                                                                                                       |
| `device_unreachable`                                    | 409    | Health `unreachable`, `faulted`, `detached` or `unknown` (while the sidecar is connected), or the bridge reports `Reachable` false (unknown does not block) |
| `device_stale`                                          | 409    | Health `stale`                                                                                                                                              |
| `sidecar_unavailable`                                   | 503    | The plugin is not connected to the sidecar                                                                                                                  |
| `sidecar_incompatible`                                  | 503    | The sidecar does not offer commands                                                                                                                         |
| `confirmation_required`                                 | 409    | A power-on command without `confirm: true`                                                                                                                  |
| `command_in_flight`                                     | 409    | Another command for the same state of this endpoint has no result yet                                                                                       |
| `state_unknown`                                         | 409    | `toggle` without a current On/Off value                                                                                                                     |

A missing permission answers `403` as on every route.

### Phases and results

The answer (and `GET /matter/commands/:commandId`) is the command's outcome: `commandId`, `correlationId`,
`endpointRef`, `profileKey`, `command`, `args`, `origin`, `confirmationGiven`, `requestedValue`, `requestedAt`, `requestedBy`, `phase`
(`requested`, `accepted`, `settled`), `result` (null while pending), `reason`, `acceptedAt`, `rejectedStatus`,
`rejectedAt`, `reportedAt`, `reportedValue`, `timedOutAt`, `lateReport` and `uncertainActuation`. The POST answers as
soon as the sidecar did; it does not wait for the confirmation. A rejection that arrives after the command already ended
`uncertain` fills in `rejectedAt` and `rejectedStatus`; the result stays `uncertain`.

After the device accepted the command, Attraccess waits up to 10 seconds for a report of the requested value. Without
one it reads the value **once** from the device (5 seconds). A read is never a second command.

| `result`                        | Meaning                                                                                                    | Uncertain Actuation |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------- |
| `confirmed`                     | Accepted, and a report since the request, or the confirmation read, shows it                               | no                  |
| `rejected`                      | The device refused it, with its status (`rejectedStatus`, such as `BUSY`)                                  | no                  |
| `not_sent`                      | Provably never sent to the device                                                                          | no                  |
| `contradicted`                  | Accepted, but the value after the window differs from the requested one                                    | no                  |
| `unconfirmed`                   | Accepted, no matching report, and the read failed or Attraccess restarted                                  | yes                 |
| `uncertain`                     | No answer: `reason` is `timeout`, `sidecar_lost_before_acceptance` or `interrupted` (Attraccess restarted) | yes                 |
| `sidecar_lost_after_acceptance` | Accepted, then the sidecar connection dropped before a confirmation                                        | yes                 |

**A result never changes.** A command is **never sent again automatically**: not after a timeout, a disconnect, a
reconnect or a restart. On start the plugin closes commands left pending as `uncertain` (`interrupted`) or, if the
device had accepted them, `unconfirmed`; a restored backup does the same. A live report that arrives after an
uncertain result is recorded as `lateReport` (`at`, `value`, `matchesRequested`); the result stays.

A sleeping (intermittently connected) device may take longer than the 10 second invoke deadline. Such a command ends
as `uncertain` by design.

### Read now

`POST /matter/endpoints/:id/read` reads the values of the endpoint's profiles fresh from the device and returns the
same shape as the state endpoint. Nothing on the device changes. One read per device at a time (`409 read_in_flight`);
other failures are `sidecar_unavailable` or `sidecar_incompatible` (503), `device_unreachable` (409) and `timeout`
(504).

### What is stored

Each command row keeps the request (ID, endpoint, profile and command, arguments, origin `direct` or `flow`, the
confirmation flag, requester, correlation ID, requested value and time), the acceptance or rejection (time and status),
the report that confirmed or contradicted it (time and value), the timeout, whether it is an Uncertain Actuation, the
result and reason, and a late report. The rows are part of Matter backups.

### Events

The sidecar's `device.state` and `command.outcome` events update the state rows:

- Both payloads may carry an optional `fabricId`. When present, the event applies only to the node of that fabric. Events only reach the active fabric.
- A report older than the stored one is ignored (out-of-order delivery). A report observed more than 5 minutes in the future (relative to the plugin's clock) is ignored, and so is a value larger than 4 KiB serialized.
- A `command.outcome` applies only if it names the endpoint the command was recorded for.
- Events for unknown, removed or archived endpoints are ignored and only counted.
- Events wait in a bounded queue (10,000) and are written in batches (200 per transaction). Beyond the bound they are dropped and counted.

`GET` and `POST /matter/reconciliation` return the counters since the plugin started as `events`: `applied`, `outOfOrder`, `unknownEndpoint`, `inactiveNode`, `unmappedCluster`, `unknownCommand`, `futureTimestamp`, `oversizedValue` and `dropped`.

## Health and Actuation History

The sidecar keeps one managed subscription per node and reports on it: attribute values as `device.state`, Matter events
as `device.event` and the subscription's health as `subscription.report`. Nobody creates or deletes these subscriptions
by hand: `POST /v1/subscriptions` and `DELETE /v1/subscriptions/{subscriptionId}` answer `unsupported_capability`.

### Health

Each node has a health state, derived from the subscription reports and from time passing:

| State         | Meaning                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `reachable`   | The device reported within its silence window. While the sidecar resubscribes inside the window, the node stays `reachable`                 |
| `sleeping`    | An intermittently connected device (an ICD, a sleepy end device) is not connected right now, but still inside its window. It is not offline |
| `stale`       | The sidecar is connected to the device, but the device has not reported within its window                                                   |
| `unreachable` | The sidecar is not connected to the device and the window has passed, or the sidecar reported an explicit loss (see below)                  |
| `faulted`     | The device reports a fault that blocks it, such as a jammed lock or door. The next successful lock operation clears it                      |
| `detached`    | The node is detached (see [Lifecycle](#lifecycle))                                                                                          |
| `unknown`     | The plugin is not connected to the sidecar, or the sidecar has not reported the node since the plugin connected                             |

The **silence window** comes from what the device negotiated: the longest of the subscription's maximum interval, its
ICD idle duration, its ICD maximum check-in back-off and its session idle interval, plus a grace of half of that (at
least 30 seconds). Only while none of these is known, 10 minutes apply. A long-idle (LIT) lock that checks in once an
hour is therefore `sleeping` for about 90 minutes before it counts as `unreachable`.

Inside the window, silence alone never makes a node unreachable. Only an explicit loss does: the sidecar reports
`check_in_missed` or `peer_left`. That applies to a device that may sleep too: a missed check-in is a loss, not sleep.
The device page shows the sidecar's last reason (for example "Check-in missed" or "Reconnecting") next to the state.

A change to `unreachable` or `faulted`, and a return to `reachable` from `unreachable`, `stale` or `faulted`
(`recovered`), is recorded in the [Actuation History](#actuation-history). `sleeping`, `stale` and `unknown` are expected
states and are not recorded. A change is judged against the last state other than `unknown`: a node that was
`unreachable` before a sidecar outage and `reachable` after it has recovered, and a fault that lasts through the outage
is not recorded a second time.

### Recovery after missed observation

Observation can break: the subscription is lost, the device restarts, the sidecar restarts, or the plugin's event
stream misses events. A live change in the device's number of administrators also refreshes its administrator list.
The plugin then reconciles explicitly, records the trigger as `lastTrigger` in the reconciliation status (shown on the
**Health** tab) and runs the steps below. The triggers are:

| Trigger                      | When                                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| `subscription_reestablished` | A node's subscription came back after it was lost                        |
| `node_restarted`             | The device restarted (once per restart, not once per report)             |
| `administrators_changed`     | The device's fabric count changed live: another ecosystem joined or left |
| `sidecar_restart`            | The sidecar restarted                                                    |
| `missed_sequence`            | The plugin's event stream missed events                                  |
| `fabric_mismatch`            | The sidecar runs a different fabric                                      |
| `connect`                    | The connection to the sidecar reached `connected`                        |
| `commissioned`               | A commissioning succeeded                                                |
| `manual`                     | An administrator started a run (`POST /matter/reconciliation`)           |

Triggers that arrive during a run are merged; the run is recorded under the one that says most about missed state. The
steps are:

1. apply the inventory as before,
2. apply the sidecar's current values (`GET /v1/state`). A value that differs from the stored one is marked
   **changed while not observed** with the time it was found. It is not an external change, no transition is invented
   and nothing is audited for it,
3. read the events the device still holds from the first event number it may have missed (`POST
/v1/nodes/{nodeId}/events/read`). They are recorded with the device's own timestamps and marked as recovered. If
   the device no longer holds the oldest ones, exactly one **history gap** entry (`matter.history_gap`) names the lost
   range. A sleeping or unreachable device stays pending and is read on the next run.

Every event passes a dedup ledger first (by fabric ID, node ID and event number; command outcomes by request ID and
outcome), so a replayed stream, a new subscription's first report and a recovery read never record the same event
twice. Events a new subscription delivers from before the plugin first watched the node are not history.

The plugin stores its position in the sidecar's event stream and resumes from it after a restart. If the sidecar no
longer has those events, the stream asks for a reconciliation, and the steps above recover what can be recovered. Events
that reached the plugin but could not be stored (its queue was full, or a write failed) are handled the same way: the
plugin reads those nodes' events again from the first one it missed and reconciles with the trigger `missed_sequence`.

A gap entry says events **may** have been missed, not that they were. Matter numbers a device's events across all its
fabrics, and the device returns another ecosystem's private events (for example its access control changes) only to
that ecosystem. Numbers used by such events look like a gap to Attraccess.

### Actuation History

A node's history is a set of entries in the `matter` audit domain. It covers what the device reported, never telemetry:

| Category      | Entries                                                                                                                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `security`    | `matter.lock_operated`, `lock_operation_failed`, `lock_alarm`, `door_state_changed`, `lock_user_changed`, `lock_state_changed` (changed outside Attraccess), `command_outcome`, `administrators_changed`, `history_gap` |
| `operational` | `matter.node_health_changed` (only `unreachable`, `faulted` and `recovered`, at most once per node and transition in 15 minutes)                                                                                        |
| `ota`         | `matter.ota_update`, reserved for firmware updates; nothing records it yet                                                                                                                                              |

`matter.reconciliation_run` belongs to the fabric, not to a node, so it is in the audit log but not in a node's history.
It is recorded only when a run failed, recovered events, found a gap, or followed a sidecar restart, missed events or a
fabric mismatch. Of the lifecycle entries in [Audit](#audit), the history shows the node's commissioning
(`matter.node_commissioned`) and its removal from the fabric (`matter.node_removed_from_fabric`,
`matter.node_force_removed_from_fabric`). The others (claimed, archived and so on) are in the audit log only.

Every entry in a node's history is attributed to the **system**, never to an Attraccess user who did not act; the one
exception is the `requested` entry of a direct command, whose actor is the user who sent it. The
detail `origin` says where an actuation came from: `attraccess_command`, `external_fabric` (another ecosystem such as
Apple Home), `manual`, `keypad`, `automatic`, `schedule`, `device` or `unknown`. A remote operation on Attraccess's own
fabric counts as `attraccess_command` only when a command of the plugin explains it. A `command_outcome` carries the
user who requested the command as `requestedBy`. That detail is in the audit log only: the history API leaves it out.

Every entry has `nodeRef` and `observation` (`live` or `recovered`). Only entries made from a device event (lock
operations, errors and alarms, door states, lock user changes) carry the device's `eventNumber` and, when the device has
a clock, `deviceTimestamp`. The others have no event number:

- `command_outcome` is keyed by its request ID and outcome: `requested` (with the user as actor, see
  [Direct commands](#direct-commands)), then one result, and a late report if one arrives (`lateReport`,
  `matchesRequested`). It also records `reason`, `command`, `profile`, `confirmed`, `commandOrigin` and the
  correlation ID,
- `node_health_changed` is derived by the plugin,
- `lock_state_changed` comes from a changed attribute value,
- `history_gap` names the lost range as `fromEventNumber` and `toEventNumber`,
- `administrators_changed` comes from the device's fabric count (OperationalCredentials `CommissionedFabrics`):
  `change` is `fabric_added` or `fabric_removed`. The first count the plugin sees is the baseline and is not recorded.

The history follows the audit log's settings. While audit recording is paused, or the `matter` domain is switched off
(see [Audit log](settings/audit-log.md#control-recording)), nothing is recorded, and those events are missing from the
history for good. Retention is the audit log's global retention period; the plugin keeps no copy.

`GET /matter/nodes/:id/history` returns pages of 25 entries by default (`limit` up to 100), newest first, with
`nextCursor` for the next page. Because the node's lifecycle entries are skipped, the plugin reads on (up to five
times) to fill a page; after a long run of lifecycle entries a page can still be short, and `nextCursor` still leads
on. A malformed cursor (not a positive whole number) returns an empty page, not an error.

## Disable, upgrade and uninstall

| Event                                                                                             | What happens to the Matter data                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin disabled or not loaded (plugins disabled globally, a failed load, a boot-guard quarantine) | Nothing is changed or deleted. No reconciliation runs, and stored state simply becomes stale by its timestamps. On the next load, a reconciliation runs after the connection is up.                         |
| Plugin upgrade                                                                                    | Only additive neutral migrations run. All data is kept.                                                                                                                                                     |
| **Plugin uninstall**                                                                              | **All Matter tables and rows are dropped**, including the connection settings. The fabric in the sidecar is unaffected. After a reinstall, nodes reappear as unclaimed; names and flow references are lost. |

Export what you need before you uninstall, and plan to claim your nodes again afterwards.

## REST endpoints

All endpoints are under `/api/matter/…`. Reading needs `matter.devices.read`, every change to Attraccess records needs `matter.devices.manage` (see [Permissions](plugins/matter/permissions.md)). Only `POST /matter/endpoints/:id/commands` sends a command to a device; it needs `matter.devices.command-direct` (see [Direct commands](#direct-commands)).

| Endpoint                                                                                 | Purpose                                                                                      |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /matter/nodes?lifecycleState=&includeInactive=`                                     | List nodes (archived and removed are hidden unless requested)                                |
| `GET /matter/nodes/:id`                                                                  | One node with endpoints, clusters, capabilities and matched profiles                         |
| `PATCH /matter/nodes/:id`, `PATCH /matter/endpoints/:id`                                 | Edit `displayName`, `description`, `location`                                                |
| `POST /matter/nodes/:id/claim`, `relink`, `repair`, `archive`, `restore`, `force-remove` | The actions above                                                                            |
| `GET /matter/endpoints/:id/state`                                                        | `{ endpointRef, states, capabilities }`: the state entries and normalized profile values     |
| `POST /matter/endpoints/:id/commands`                                                    | Send a direct command (`matter.devices.command-direct`)                                      |
| `GET /matter/commands/:commandId`                                                        | A command's outcome (`matter.devices.read`)                                                  |
| `POST /matter/endpoints/:id/read`                                                        | Read now (`matter.devices.read`)                                                             |
| `GET /matter/profiles`                                                                   | The [profile catalogue](plugins/matter/profiles.md)                                          |
| `GET /matter/nodes/:id/health`                                                           | The node's health (also part of `GET /matter/nodes` and `/nodes/:id`)                        |
| `GET /matter/nodes/:id/history?cursor=&limit=`                                           | The node's Actuation History, newest first, from the audit log (503 while it cannot be read) |
| `GET /matter/reconciliation`, `POST /matter/reconciliation`                              | Last result and the event counters (`events`); run a reconciliation now                      |

## Audit

The audit domain `matter` records `matter.node_quarantined`, `matter.node_detached`, `matter.node_reattached`, `matter.node_claimed`, `matter.node_relinked`, `matter.node_repaired`, `matter.node_archived`, `matter.node_restored`, `matter.node_force_removed`, `matter.node_metadata_updated`, `matter.endpoint_metadata_updated` and `matter.fabric_mismatch_detected`. They appear in the audit log UI with readable names, for example "Matter node quarantined". An entry's subject shows a number derived from the plugin UUID; the full UUID is in the entry's details (`nodeRef`, `endpointRef`, `fabricRef`). Entries carry only IDs, enums and flags, never device free text or secrets. The details of `matter.node_detached` and `matter.node_reattached` include `fabricId` and `nodeId`. Telemetry is never audited. The Actuation History entries are described in [Actuation History](#actuation-history).

Commissioning, sharing and removal from the fabric (see [Commissioning](plugins/matter/commissioning.md)) record:

| Action                                        | When                                                                                                            |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `matter.commissioning_started`                | A commissioning attempt started; `attestationOverride` says whether it carries the development override         |
| `matter.commissioning_failed`                 | The attempt failed: failure code, step, attestation finding types and, for `already_commissioned`, the node ID  |
| `matter.commissioning_interrupted`            | The attempt was interrupted: sidecar or plugin restart, lost connection or timeout                              |
| `matter.commissioning_cancelled`              | The user cancelled the attempt                                                                                  |
| `matter.commissioning_attestation_overridden` | The attempt went on although attestation failed (development override), with the finding types                  |
| `matter.node_commissioned`                    | The node was registered as claimed; `attestation` is `verified` or `overridden`, with any warning finding types |
| `matter.commissioning_finished`               | The naming step saved a name, a location or endpoint names                                                      |
| `matter.node_removed_from_fabric`             | The device left the Attraccess fabric, with the previous state and the new fabric generation                    |
| `matter.node_force_removed_from_fabric`       | The sidecar forgot the node without contacting the device, with the previous state and the new generation       |
| `matter.node_removal_failed`                  | A removal failed: mode (`normal` or `force`) and reason                                                         |
| `matter.node_shared`                          | A sharing window was opened, with its length in seconds                                                         |
| `matter.node_share_revoked`                   | A user closed the sharing window; `closed` says whether the device still had it open                            |
| `matter.node_share_expired`                   | The sharing window ran out                                                                                      |

The subject of `matter.commissioning_started`, `matter.commissioning_failed`, `matter.commissioning_interrupted`, `matter.commissioning_cancelled` and `matter.commissioning_attestation_overridden` is the commissioning session (`sessionRef` in the details); the subject of the others is the node. No entry ever contains a setup code or a sharing code.

Reconciliation entries (`matter.node_quarantined`, `matter.node_detached`, `matter.node_reattached`, `matter.fabric_mismatch_detected`) carry `initiator`: `system` when an automatic trigger ran the reconciliation, `administrator` for a manual `POST /matter/reconciliation`. Automatic entries show **System or anonymous** as the actor; manual ones name the user who started them.
