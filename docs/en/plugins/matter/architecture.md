# Matter: Architecture

<!-- llms-description: Architecture of the Matter integration: a plugin plus a sidecar, versioned REST and WebSocket contract, errors and events. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Matter is a standard for smart home devices of many makers. Attraccess speaks it with the help of a second program next to it, the **sidecar**. This page is for developers: it shows the parts, who stores what, and how they talk. To set Matter up, read the [operator guide](plugins/matter/operator.md) instead.

```mermaid
flowchart TD
  accTitle: The parts of the Matter integration
  B[Browser] --> A[Attraccess]
  A --- P[Matter plugin<br>stores the data]
  P -->|REST and WebSocket| S[Matter sidecar<br>speaks Matter]
  S <-->|your network| D[Matter devices]
  P --> DB[(Database)]
```

What the parts do together: they commission devices, show them [live](plugins/matter/data-model.md), write their history to the audit log, send [direct commands](plugins/matter/data-model.md#direct-commands) and let [flows](plugins/matter/flow-node.md) use them. Thread and firmware updates of Matter devices are [not supported](#not-supported).

> [!WARNING]
> Matter On/Off is not a machine-safety control.

## Plugin plus sidecar

Matter ships as two cooperating parts, not as built-in Attraccess code:

- **The Matter plugin** (`apps/plugins/matter`) is an installable Attraccess plugin. It connects to the sidecar and plugs its devices into the Attraccess device pages and offers a **Matter** section under **Settings**. It needs the `PLUGIN_STORAGE` and `MANAGE_SECRETS` permissions.
- **The Matter sidecar** (`apps/matter-sidecar`) is a separate Node.js process. It is the only code that loads [matter.js](https://github.com/project-chip/matter.js) (`@matter/main`, pinned to one exact release). It keeps nothing on disk.

A shared library, `libs/matter-contract`, defines every request, response and event once, with runtime validation (Zod). The sidecar and the plugin both use it. It never imports matter.js, core code, database entities or plugins.

Because the sidecar is a separate process, a sidecar crash, restart or version problem cannot terminate Attraccess. If Attraccess rejects the plugin (for example on a host version mismatch), core and other plugins keep running. Attraccess core contains nothing Matter-specific.

## Who owns what

**The sidecar owns behaviour, not data.**

- It runs matter.js: commissioning, attestation, secure sessions (CASE), subscriptions, commands, events, attribute reads and writes (the only write is the device name, its NodeLabel).
- It derives the health of each device: `reachable`, `sleeping`, `stale`, `unreachable` or `faulted`, with a reason.
- It serves the live device list from matter.js data.
- Its matter.js storage is a driver that forwards every read and write to the plugin. It writes nothing to disk.
- Without attached storage it runs no Matter networking, answers `503 storage_unavailable` (retryable) and reports not ready. Losing the storage pauses Matter. Attaching it again resumes Matter without a restart.
- On every attach it advances the message counters and the node ID allocator by a safety margin, with a minimum that grows with time. So a restored, older database never reuses a value. That is why node numbers are large.
- Only one plugin can be attached at a time. A second Attraccess API instance is refused the storage with `storage_owned` until the first one disconnects. Only the storage is exclusive: that instance is still connected to the sidecar and can still read and operate devices through it.
- It never creates a fabric on its own.

**The plugin owns the one store and the Attraccess side.** Its tables hold only:

| Content             | What it is                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Connection settings | Sidecar URL, service token (encrypted) and CA certificate                                                                                        |
| matter.js storage   | The fabric and everything else matter.js and the sidecar keep, including matter.js's copy of what the devices reported. Values are encrypted.    |
| History bookkeeping | The position in the event stream, per device the last event number and where to read again from, and keys that prevent duplicate history entries |

- A write is committed in PostgreSQL before the sidecar gets an answer.
- The admin page and the REST API read devices live from the sidecar. There is no cache. When the sidecar cannot answer, you see that it is unavailable, never old data.
- Devices are addressed by node ID and endpoint number. The API returns the device's Matter `uniqueId` too; the device page shows it only under **Diagnostics**.
- Commands are held in memory only. Every outcome goes to the audit log. A command is never retried automatically.
- Audit entries are snapshots that can be read on their own. The [history](plugins/matter/data-model.md#actuation-history) is read from the audit log only, also for devices that have left.

**Flows.** Matter devices are not linked to resources. The plugin offers them to Attraccess as [devices](plugins/plugin-devices.md), and the settings of the [device nodes](plugins/matter/flow-node.md) are the only link: a node refers to a device by its Matter node ID and to a part by its endpoint number, also for a bridged device, and never moves to another one by itself. What a trigger node last judged and which waits are running is held in memory only. The devices that flows name are watched through the sidecar's event stream; a report never causes a read.

**Stored nowhere, on purpose:**

- a second copy of facts about the fabric
- a fabric generation or storage instance ID
- a device registry or cache of Attraccess's own
- the last reported values, outside matter.js's own storage
- lifecycle states
- names, descriptions or locations in Attraccess (the name is the device's NodeLabel)
- any link between a Matter device and a resource
- a separate Matter backup file or recovery key (see [Backup and Restore](plugins/matter/backup-restore.md))

## How they talk

The plugin opens all connections. The sidecar never connects to Attraccess.

1. **REST** requests under `/v1/`.
2. The **event stream**, a WebSocket at `/v1/events`.
3. The **storage channel**, a WebSocket at `/v1/storage`.
4. The **Bluetooth channel**, a WebSocket at `/v1/commissioning/ble`, open only while a device is commissioned over Bluetooth.

All of them use the same service token, release headers and [wire version](#one-wire-version-strict-release-combinations).

### The storage channel

```mermaid
sequenceDiagram
  accTitle: How the sidecar stores something
  participant P as Matter plugin
  participant S as Sidecar
  P->>S: attach
  S->>P: get, keys, values
  P-->>S: data of the fabric
  S-->>P: attached, Matter runs
  S->>P: commit
  Note over P: saved in the database
  P-->>S: done
  P->>S: detach (plugin stops)
```

The plugin connects and sends `attach`. The sidecar then sends storage requests (`get`, `keys`, `values`, `contexts`, `commit`), each with an ID, and the plugin answers each one. A `commit` is a transaction: all changes or none, and it is answered only after the database committed it. When Matter runs, the sidecar sends `attached` with the state of the fabric. A stopping plugin sends `detach`, so the sidecar can write out what it still holds.

- **One owner.** A second attach is refused with `storage_owned`. The sidecar detects a dead connection by ping, closes it and frees the storage.
- **Timeouts.** If a request fails or gets no answer within 10 seconds, the sidecar closes the channel and pauses Matter. The plugin attaches again after a delay that grows with each attempt.
- **Secrets.** Storage traffic carries the fabric secrets. It is allowed only over TLS or loopback. Otherwise it is refused with `insecure_transport`, even with `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE`.
- **Size.** One message is at most 16 MiB.

### The Bluetooth channel

A new Wi-Fi device is not in the network yet, so it is commissioned over Bluetooth. The sidecar runs the whole commissioning; a **carrier** (the administrator's browser or an Attractap reader) only moves bytes to and from the device.

The plugin opens one channel per commissioning session and sends `attach` with the session ID. The sidecar then sends `connect`, `write`, `read` and `disconnect` requests, and the plugin passes them to the carrier. Data from the device arrives as `indication`. Setup codes and Wi-Fi passwords cannot be read on the way: the traffic is encrypted between the sidecar and the device.

- The plugin has 30 seconds to attach a carrier; each request must be answered within 45 seconds.
- When the carrier loses the device or the channel closes, the session ends.
- `release` says that the carrier is no longer needed.

## One wire version, strict release combinations

There is exactly **one** wire-protocol version: `1`. There are no previous-version schemas, migrations, translation layers or fallback negotiation. A request or WebSocket upgrade with a missing, malformed or unsupported wire version is rejected before any handler runs.

A matching wire version is not enough. Attraccess, the Matter plugin and the sidecar must form a **supported combination**. The single authoritative table is `COMPATIBILITY_TABLE` in `libs/matter-contract/src/compatibility.ts`:

| Component      | Supported                                                        |
| -------------- | ---------------------------------------------------------------- |
| Wire version   | `1`                                                              |
| Attraccess     | `^2.1.0-beta.0` (prereleases of a matching version are accepted) |
| Matter plugin  | `0.5.4`, with or without a prerelease or build suffix            |
| Matter sidecar | `0.5.4`, with or without a prerelease or build suffix            |
| matter.js      | exactly `0.18.2` (plugin and sidecar share one release)          |

The plugin's `attraccess.host` (`package.json`) and `attraccessVersion.min` (`plugin.json`) are derived from the same table and must match it. Plugin and sidecar versions match on `major.minor.patch`, because publishing changes the suffix (see the [operator guide](plugins/matter/operator.md#an-incompatible-combination)). Every new `major.minor.patch` of the plugin or sidecar needs a table update; otherwise the sidecar rejects it. An incompatible change therefore needs at least a new patch number, never only a new suffix. The Attraccess range is deliberately a range, so a new Attraccess 2.x release does not by itself require a sidecar release.

Release headers are compatibility information, **not authentication**; authentication is the service token (see [Security model](#security-model)). A mismatched sidecar must be upgraded or downgraded.

## Versioned REST and WebSocket contract

The contract covers eight feature families: `health`, `fabric`, `commissioning`, `inventory`, `commands`, `subscriptions`, `thread` and `ota`. Operations of families that are not available are defined as well and validate their input.

Unversioned endpoints (`/health/live`, `/health/ready`, `/version`) need no compatibility headers, so operators can troubleshoot (all but the two health probes still need the token). Everything under `/v1/` needs the token and these headers:

| Header                     | Meaning                                |
| -------------------------- | -------------------------------------- |
| `X-Matter-Wire-Version`    | `1`                                    |
| `X-Attraccess-Version`     | the running Attraccess release         |
| `X-Matter-Plugin-Version`  | the plugin release                     |
| `X-Matter-Sidecar-Version` | the sidecar release the caller expects |

Also: `Authorization: Bearer <token>` (required) and, optionally, `X-Correlation-Id` (a UUID; one is generated otherwise) and `X-Request-Deadline-Ms`, which can only shorten the configured request deadline, never extend it. Unknown versioned paths (for example `/v2/...`) return 404 and never fall through to `/v1`.

Identifiers that Matter defines as 64-bit (node and fabric IDs) travel as decimal strings. matter.js objects never cross the wire.

## Errors and capabilities

Every error uses one envelope: `{ "error": { "code", "message", "correlationId", "retryable", "outcome"?, "details"? } }`.

| Code                               | HTTP      | Meaning                                                                                                        |
| ---------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------- |
| `validation_failed`                | 400       | Invalid path parameters or body (for WebSocket messages, see [Events](#events-ordering-replay-and-duplicates)) |
| `unauthorized`                     | 401       | Missing, malformed or wrong service token (checked before any version check)                                   |
| `forbidden_origin`                 | 403       | Browser `Origin`, or a `Host` that is neither loopback nor in `MATTER_SIDECAR_ALLOWED_HOSTS`                   |
| `insecure_transport`               | 403       | Secrets would travel over plain HTTP on a non-loopback address (the storage channel, for example)              |
| `attestation_override_disabled`    | 403       | The development override for attestation is not enabled                                                        |
| `not_found` / `method_not_allowed` | 404 / 405 | Unknown path, method or device                                                                                 |
| `incompatible_release`             | 409       | Unsupported release combination                                                                                |
| `fabric_exists`                    | 409       | A fabric already exists, so `fabric.create` is refused                                                         |
| `fabric_absent`                    | 409       | There is no fabric yet                                                                                         |
| `label_not_writable`               | 409       | This device or part has no name that can be written                                                            |
| `label_rejected`                   | 409       | The device refused the name, for example because it is too long for it                                         |
| `storage_owned`                    | 409       | Another plugin instance holds the storage channel                                                              |
| `busy`                             | 409       | Another fabric operation is running                                                                            |
| `already_commissioned`             | 409       | The device is already in the fabric                                                                            |
| `device_unreachable`               | 409       | The device did not answer                                                                                      |
| `payload_too_large`                | 413       | Body over the limit                                                                                            |
| `unsupported_wire_version`         | 426       | Wire version missing, malformed or not `1`                                                                     |
| `internal_error`                   | 500       | Unexpected failure; no internal text is returned                                                               |
| `unsupported_capability`           | 501       | The family is defined but not available                                                                        |
| `sidecar_unavailable`              | 503       | The sidecar is shutting down, or (WebSocket only) 64 event stream clients are already connected                |
| `storage_unavailable`              | 503       | No storage is attached: Matter is paused. Retryable                                                            |
| `timeout`                          | 504       | The request deadline passed                                                                                    |

`GET /v1/capabilities` lists each family with `defined`, `available` and, when unavailable, a `reason`. `health`, `fabric`, `commissioning`, `inventory`, `commands` and `subscriptions` are available; `thread` and `ota` are not. A request for an unavailable family is validated and then answered with `unsupported_capability`. Placeholders never fake success: no fake commissioning, no empty inventory presented as authoritative, no fake completed command.

**Timeouts and physical commands.** Requested, accepted and reported outcomes are distinct values. When a request for a physical operation times out, the result is reported as `uncertain` with `retryable: false`. An ambiguous physical command is never retried automatically.

**Commands** (`POST /v1/nodes/{nodeId}/commands`) invoke one cluster command on a paired node and answer `accepted` (the device returned SUCCESS: protocol acceptance, not physical completion), `failed` with `failureCode` (the device's status such as `UNSUPPORTED_COMMAND`, `CONSTRAINT_ERROR` or `BUSY`, or `not_sent` when it provably never left: no session, unknown node, endpoint or command, no controller) or `uncertain` (deadline passed or session lost after sending). Every outcome is also published as a `command.outcome` event, including one that arrives after the answer already said `uncertain`. The request ID is the idempotency key: a repeat within 10 minutes never invokes again (the last 1,000 are kept in memory), and the sidecar never retries an invoke itself.

**Attribute reads** (`POST /v1/nodes/{nodeId}/attributes/read`, family `subscriptions`, up to 16 profile attributes of one endpoint) read fresh values from the device, not from the subscription cache, return them with `observedAt` and publish them as `device.state` events with `source: "read"`. They change nothing on the device.

The attributes the sidecar forwards and the plugin may read or write are defined once in the contract (`PROFILE_CLUSTERS` in `libs/matter-contract`, published as `x-profile-attributes` in the OpenAPI document; `all` means every attribute of the cluster except the global ones from 0xFFF8). Writes also refuse the security and fabric clusters. Profiles must not read or write anything outside the set.

## Fabric states

`GET /v1/fabric` reports `state`, `fabricId` and `rootCertFingerprint` (the SHA-256 of the public root certificate).

| State           | Meaning                                                                 |
| --------------- | ----------------------------------------------------------------------- |
| `uninitialized` | No fabric exists. `fabric.create` creates the single controller fabric. |
| `initialized`   | A fabric exists. Creating another one answers 409 `fabric_exists`.      |

Without attached storage the request answers `503 storage_unavailable`. The sidecar emits `fabric.changed` (`state`, `fabricId`) when the fabric is created and when a device joins or leaves it.

## Events, ordering, replay and duplicates

Every event carries an event ID, schema version, timestamp, correlation context, stream instance ID and sequence number. Events the sidecar raises itself carry a correlation context with empty initiator fields. All events use the same envelope.

- **Ordering** is guaranteed only within one sidecar run (one stream instance ID). Ordering across restarts is not promised.
- **Delivery is at least once.** Consumers must drop duplicates by event ID.
- **Resume.** A client connects to `/v1/events` (WebSocket), receives `hello` with the stream instance ID and head cursor, then sends `{"type":"resume","wireVersion":1}` with an optional `cursor`. The server replays everything after the cursor and continues live with no gap and no duplicate.
- **Reconciliation.** If the cursor is malformed, expired, evicted, in the future or from an earlier sidecar run, the server sends `reconciliation-required` with `"snapshot": "unavailable"` and closes the connection with code 1000. No snapshot travels with it and none is fabricated: the plugin reads the current state (`GET /v1/state`) and reads missed device events from the devices (see [Health and Actuation History](plugins/matter/data-model.md#health-and-actuation-history)).
- **Bounds.** Replay is bounded in memory by count (default 1,000 events) and age (default 5 minutes); idle events expire too.
- **Client limit.** At most 64 WebSocket clients may be connected at once. A further upgrade is refused with 503 `sidecar_unavailable`. The version check comes first, so a client with a wrong version always gets 409 or 426, even when the limit is reached.
- **First-message timeout.** A client that does not send `resume` within 30 seconds of connecting is closed with code 1008. A `ping` (`{"type":"ping","wireVersion":1}`, answered with `pong`) does not count: only `resume` stops the timer.
- **Invalid messages.** A binary, non-JSON or off-contract message, or a second `resume` on the same connection, is answered with an `error` message (`validation_failed`, carrying the upgrade's correlation ID) and the connection is closed with code 1008.
- **Slow clients.** Each client has a queue budget that also counts error messages and the replay sent after `resume`. A client that exceeds it is closed with code 1013 and told to reconnect with its last cursor. Keep the budget larger than the replay a reconnecting client may need.
- **Oversized messages.** The WebSocket parser closes them with code 1009 (message too big) before application code sees them.

## Security model

The sidecar controls physical equipment, so it never trusts a caller by network position alone.

- **Service authentication.** Every request and every WebSocket upgrade must carry `Authorization: Bearer <token>`. The only exceptions are `GET /health/live` and `GET /health/ready`, which stay anonymous for container probes and reveal no versions. `/version`, everything under `/v1/` and the `/v1/events` upgrade need the token (`/version` still needs no compatibility headers).
- **The token** is 32–512 printable ASCII characters (use `openssl rand -base64 48`). It comes from `MATTER_SIDECAR_AUTH_TOKEN` or `MATTER_SIDECAR_AUTH_TOKEN_FILE`; a second, `…_PREVIOUS` token is accepted alongside it while you rotate. Without a token the sidecar refuses to start. Tokens are compared in constant time. A failed authentication is logged at warn level (rate-limited), never with the token or the header.
- **Check order.** The sidecar checks, in this order: (1) `Origin` and `Host` (403), (2) **authentication (401)**, (3) draining (503, for `/v1` and the event stream), (4) wire version and release combination (426 / 409), (5) the WebSocket client cap (503). An unauthenticated caller therefore learns nothing about versions or the compatibility table, not even whether a path exists.
- **Browsers.** A request with a browser `Origin` header is always refused with 403, and the sidecar offers no CORS. Browsers talk to Attraccess, never to the sidecar.
- **Bind address and Host allow-list.** By default the sidecar binds to `127.0.0.1` and accepts only loopback `Host` names. `MATTER_SIDECAR_BIND_HOST` opts into another address; then `MATTER_SIDECAR_ALLOWED_HOSTS` (a comma-separated list of the host names clients use) is required, and any other `Host` is refused with 403.
- **TLS.** `MATTER_SIDECAR_TLS_CERT_FILE` and `MATTER_SIDECAR_TLS_KEY_FILE` (both or neither) make the sidecar serve HTTPS and WSS. A non-loopback bind **without** TLS is refused at startup unless `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true` is set explicitly; the sidecar then logs a warning, and Matter does not run: the [storage channel](#the-storage-channel) is refused, also behind a TLS-terminating reverse proxy. Certificates are read at start-up; renewing them needs a restart. Mutual TLS is not supported.
- Commissioning secrets (setup codes) and Thread dataset material appear only in requests, never in responses, events, health output or logs. Fabric secrets travel only over the [storage channel](#the-storage-channel), which needs TLS or loopback, and the plugin encrypts them before it stores them.
- A generic Matter "On" cannot authorize operating a machine. Direct commands need their own permission, and power-on, unlock and unbolt an explicit confirmation as well (see [Permissions](plugins/matter/permissions.md#confirmation-for-direct-commands)).

## The plugin connects to the sidecar

An administrator configures the connection in the web UI (**Settings → Matter → Infrastructure**): the sidecar URL, the service token and, optionally, a CA certificate. That CA is added to Node.js's default trust store (the bundled root certificates plus any `NODE_EXTRA_CA_CERTS`); it does not replace it. The URL may be `http` or `https` and may carry a path prefix for a reverse proxy (`https://host/prefix` leads to `/prefix/v1/...`). The token is stored encrypted by the host (`MANAGE_SECRETS`) in a table of its [plugin storage](plugins/plugin-storage.md) (`PLUGIN_STORAGE`), is never shown again and never appears in logs, errors, status responses or audit entries. Only users with the `matter.devices.manage` permission can read or change the settings; `matter.devices.read` shows the connection status (see [Permissions](plugins/matter/permissions.md)). Every change is recorded in the audit log without secrets.

The plugin starts the connection without waiting for the sidecar. **A missing, restarting, rejecting or incompatible sidecar never stops Attraccess or the plugin from loading**; the plugin shows an explicit state instead:

| State                        | Meaning                                                                                                                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `not_configured`             | No URL and token saved yet.                                                                                                                                                                                    |
| `connecting`                 | An attempt is in progress.                                                                                                                                                                                     |
| `connected`                  | The sidecar answered, the combination is supported and the event stream is open.                                                                                                                               |
| `degraded` / `unavailable`   | Refused, DNS failure, network error, timeout or 503. Retried automatically.                                                                                                                                    |
| `degraded` / `unauthorized`  | The sidecar answered 401. Check the token.                                                                                                                                                                     |
| `degraded` / `incompatible`  | 409 or 426, or the Attraccess or plugin release is not in the table (or Attraccess does not report its version). Upgrade or downgrade to a supported combination.                                              |
| `degraded` / `misconfigured` | A bad URL or path prefix, a CA certificate or TLS failure, or a `Host` name the sidecar refuses (add it to `MATTER_SIDECAR_ALLOWED_HOSTS`). Certificate verification is always on; there is no way to skip it. |

**Reconnecting.** After a failure the plugin retries with exponential backoff and full jitter (base 1 s, cap 60 s). The backoff starts over after a connection stayed up for 30 seconds. `unauthorized`, `incompatible` and `misconfigured` retry at the 60 s cap. Saving or removing settings reconnects immediately, with no Attraccess restart. Requests are **never retried automatically**; only the connection probe (`/version`, `/v1/capabilities`) repeats.

**Event stream.** The plugin stores its cursor in the database and sends `resume` with it after each reconnect or restart. It drops events whose ID it has already delivered (a bounded set of 2,000 IDs) and detects a sequence gap within one stream instance. On its very first start it has no cursor, so it resumes from the head cursor named in `hello`: nothing published between `hello` and `resume` is lost. On `reconciliation-required` (an expired, evicted, future or earlier-run cursor) or a gap, it clears its cursor, reads the current state and the missed device events again and reconnects; nothing is skipped silently. It pings every 30 seconds and reconnects when nothing at all arrives for two intervals, which catches half-open connections. After a 1013 close (slow client) it reconnects with its last cursor.

**Requests** carry the wire version, `X-Attraccess-Version`, `X-Matter-Plugin-Version`, `X-Matter-Sidecar-Version` (the sidecar release the table pairs with the plugin), `X-Correlation-Id` and `X-Request-Deadline-Ms`. Responses are validated against the contract. A timeout of a physical operation is reported as `uncertain`.

**One wire version.** There is no fallback and no previous-version support. A sidecar that speaks a different wire version, or has a different `major.minor.patch`, **must be upgraded or downgraded** to the supported combination.

## Generated contract documents

`pnpm nx run matter-contract:export-contracts` writes OpenAPI 3.1 and JSON Schema documents to `dist/contracts/matter/` (`openapi.json`, `json-schema.json`); `openapi.json` also carries `x-compatibility` and `x-profile-attributes`. The output is deterministic, ignored by Git and never committed. `pnpm nx run matter-contract:test-artifacts` validates them with example payloads.

## Not supported

- **Thread networks and firmware updates (OTA)** of Matter devices. The contract defines both, and the sidecar answers `unsupported_capability`.

See also the [operator guide](plugins/matter/operator.md).
