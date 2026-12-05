# Matter: Architecture

<!-- llms-description: Architecture of the Matter integration: a plugin plus a sidecar, versioned REST and WebSocket contract, errors and events. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

> **What exists.** A versioned contract, a standalone sidecar, and a plugin that connects to it securely, commissions devices, keeps the [device data model](plugins/matter/data-model.md) current from managed subscriptions, manages the fabric with encrypted [backup and recovery](plugins/matter/backup-restore.md) and sends [direct commands](plugins/matter/data-model.md#direct-commands). Flow nodes, Thread and firmware updates follow in later tickets (see [What comes later](#what-comes-later)). Matter On/Off is not a machine-safety control.

## Plugin plus sidecar

Matter ships as two cooperating parts, not as built-in Attraccess code:

- **The Matter plugin** (`apps/plugins/matter`) is an installable Attraccess plugin. In this release it connects to the sidecar and offers an admin page (**Devices → Matter**) for the connection settings and for the fabric, its encrypted backups and recovery. It keeps the [device data model](plugins/matter/data-model.md) (nodes, endpoints, state, lifecycle) and reconciles it with the sidecar once the sidecar can list nodes; there is no device UI yet. It needs the `PLUGIN_STORAGE` and `MANAGE_SECRETS` permissions.
- **The Matter sidecar** (`apps/matter-sidecar`) is a separate Node.js process. It is the only code that loads [matter.js](https://github.com/project-chip/matter.js) (`@matter/main`, pinned to one exact release). It can start and run without the Attraccess API, a database, a Matter fabric or any commissioned device. Once an administrator creates the fabric, the sidecar persists it in its own storage directory (`MATTER_SIDECAR_STORAGE_DIR`) and opens Matter networking (mDNS and UDP). It never creates, restores or overwrites a fabric on its own.

A shared library, `libs/matter-contract`, defines every request, response and event once, with runtime validation (Zod). The sidecar and the plugin both use it. It never imports matter.js, core code, database entities or plugins.

Because the sidecar is a separate process, a sidecar crash, restart or version problem cannot terminate Attraccess. If Attraccess rejects the plugin (for example on a host version mismatch), core and other plugins keep running.

## One wire version, strict release combinations

There is exactly **one** wire-protocol version: `1`. There are no previous-version schemas, migrations, translation layers or fallback negotiation. A request or WebSocket upgrade with a missing, malformed or unsupported wire version is rejected before any handler runs.

A matching wire version is not enough. Attraccess, the Matter plugin and the sidecar must form a **supported combination**. The single authoritative table is `COMPATIBILITY_TABLE` in `libs/matter-contract/src/compatibility.ts`:

| Component      | Supported                                                   |
| -------------- | ----------------------------------------------------------- |
| Wire version   | `1`                                                         |
| Attraccess     | `^2.0.0-0` (prereleases of a matching version are accepted) |
| Matter plugin  | `0.5.1`, with or without a prerelease or build suffix       |
| Matter sidecar | `0.5.1`, with or without a prerelease or build suffix       |
| matter.js      | exactly `0.18.0` (plugin and sidecar share one release)     |

The plugin's `attraccess.host` (`package.json`) and `attraccessVersion.min` (`plugin.json`) are derived from the same table, and a test checks that they match. Plugin and sidecar versions match on `major.minor.patch`, because publishing changes the suffix (see the [operator guide](plugins/matter/operator.md#an-incompatible-combination)). Every new `major.minor.patch` of the plugin or sidecar needs a table update; otherwise the sidecar rejects it. An incompatible change therefore needs at least a new patch number, never only a new suffix. The Attraccess range is deliberately a range, so a new Attraccess 2.x release does not by itself require a sidecar release.

Release headers are compatibility information, **not authentication**; authentication is the service token (see [Security model](#security-model)). A mismatched sidecar must be upgraded or downgraded.

## Versioned REST and WebSocket contract

The contract covers nine feature families: `health`, `fabric`, `backup`, `commissioning`, `inventory`, `commands`, `subscriptions`, `thread` and `ota`. Operations for families that are not implemented yet are still defined and validate their input, so later tickets only fill in behavior.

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
| `insecure_transport`               | 403       | The sidecar serves plain HTTP on a non-loopback address and was asked for a backup or restore                  |
| `not_found` / `method_not_allowed` | 404 / 405 | Unknown path or method                                                                                         |
| `incompatible_release`             | 409       | Unsupported release combination                                                                                |
| `fabric_exists`                    | 409       | A fabric already exists, so `fabric.create` is refused                                                         |
| `recovery_required`                | 409       | The fabric storage needs an administrator's recovery decision (see [Fabric states](#fabric-states))            |
| `busy`                             | 409       | A snapshot or restore is already running                                                                       |
| `restore_failed`                   | 409       | The restore commit failed verification; the sidecar swapped its previous storage back                          |
| `reconciliation_required`          | 409       | Reserved; in this release an impossible replay arrives as a WebSocket message (see below)                      |
| `payload_too_large`                | 413       | Body over the limit                                                                                            |
| `invalid_backup`                   | 422       | A staged backup payload is corrupt or incompatible                                                             |
| `unsupported_wire_version`         | 426       | Wire version missing, malformed or not `1`                                                                     |
| `internal_error`                   | 500       | Unexpected failure; no internal text is returned                                                               |
| `unsupported_capability`           | 501       | The family is defined but not available                                                                        |
| `sidecar_unavailable`              | 503       | The sidecar is shutting down, or (WebSocket only) 64 event stream clients are already connected                |
| `timeout`                          | 504       | The request deadline passed                                                                                    |

`GET /v1/capabilities` lists each family with `defined`, `available` and, when unavailable, a `reason`. In this release `health`, `fabric`, `backup`, `commissioning`, `inventory`, `commands` and `subscriptions` are available; `thread` and `ota` are not. A request for an unavailable family is validated and then answered with `unsupported_capability`. Placeholders never fake success: no fake commissioning, no empty inventory presented as authoritative, no fake completed command.

**Timeouts and physical commands.** Requested, accepted and reported outcomes are distinct values. When a request for a physical operation times out, the result is reported as `uncertain` with `retryable: false`. An ambiguous physical command is never retried automatically.

**Commands** (`POST /v1/nodes/{nodeId}/commands`) invoke one cluster command on a paired node and answer `accepted` (the device returned SUCCESS: protocol acceptance, not physical completion), `failed` with `failureCode` (the device's status such as `UNSUPPORTED_COMMAND`, `CONSTRAINT_ERROR` or `BUSY`, or `not_sent` when it provably never left: no session, unknown node, endpoint or command, no controller) or `uncertain` (deadline passed or session lost after sending). Every outcome is also published as a `command.outcome` event, including one that arrives after the answer already said `uncertain`. The request ID is the idempotency key: a repeat within 10 minutes never invokes again (the last 1,000 are kept in memory), and the sidecar never retries an invoke itself.

**Attribute reads** (`POST /v1/nodes/{nodeId}/attributes/read`, family `subscriptions`, up to 16 profile attributes of one endpoint) read fresh values from the device, not from the subscription cache, return them with `observedAt` and publish them as `device.state` events with `source: "read"`. They change nothing on the device.

## Fabric states

The sidecar reports its fabric with `fabricStatus`: `state`, `reason`, `fabricId`, `fabricGeneration`, `rootCertFingerprint`, `storageInstanceId` and `storageSchemaVersion`.

| State               | Meaning                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `uninitialized`     | No fabric exists. `fabric.create` creates the single controller fabric (409 `fabric_exists` if there already is one).         |
| `initialized`       | A fabric exists and its storage is healthy.                                                                                   |
| `recovery_required` | The storage is unusable or inconsistent; `reason` says why. The sidecar refuses `fabric.create` with 409 `recovery_required`. |

`fabricGeneration` increases with every fabric change (creation `0 → 1`, restore). The sidecar emits `fabric.changed` (`fabricGeneration`, `fabricId`, `state`) whenever it changes. The `storageInstanceId` identifies one storage directory, so a swapped or wiped volume is detectable.

The plugin keeps its own record of the fabric (ID, root certificate fingerprint, generation, storage instance) and compares it with what the sidecar reports. A difference puts the plugin into a **recovery** state, which blocks every plugin action that changes the fabric until an administrator decides. The recorded mismatch is one of `sidecar_uninitialized`, `fabric_changed`, `generation_behind`, `generation_ahead`, `storage_instance_changed` or `sidecar_recovery_required`. The administrator can restore a backup, accept the sidecar's fabric, or start a new fabric (see [Backup and Recovery](plugins/matter/backup-restore.md#degraded-states-and-recovery)).

## Backup and two-phase restore

The `backup` family has six operations (all under `/v1/backup/`): `snapshot`, `restore.stage`, `restore.commit`, `restore.rollback`, `restore.finalize` and `restore.abort`. They require a sidecar that serves HTTPS or listens on loopback (`insecure_transport` otherwise). `snapshot` and `restore.stage` accept a request body up to 64 MiB; the others use the general limit.

- **`snapshot`** returns the sidecar's storage as a header plus a base64 payload. The header carries the storage schema version, the sidecar and matter.js versions, the fabric facts, a payload SHA-256 and its size, and the creation time. It needs an initialized fabric.
- **Restore is two-phase** so that the sidecar and the plugin database never end up half-restored:
  1. `restore.stage` validates the payload and returns a `stageId` plus the fabric facts. Nothing live changes (422 `invalid_backup` for a corrupt or incompatible payload).
  2. `restore.commit` swaps the storage in, keeps the previous one as a rollback copy and verifies the result. If verification fails, the sidecar swaps back by itself and answers 409 `restore_failed`. On success it sets `fabricGeneration` to `max(staged, live) + 1`, advances counters and the node ID allocator by a safe margin and emits `fabric.changed`.
  3. The plugin then replaces its tables in **one database transaction**.
  4. `restore.finalize` deletes the rollback copy, or `restore.rollback` swaps the previous storage back if the plugin step failed. `restore.abort` discards staged data before a commit.
- **Consistency check.** The plugin compares `fabricGeneration` (plus fabric ID and storage instance) with its record on every connect. A sidecar whose generation is behind or ahead of the plugin's record, for example because only one side was restored, is a mismatch and triggers the recovery state above.
- A restore onto a sidecar in `recovery_required` or `uninitialized` is allowed. The sidecar never creates a fabric during a restore.

The plugin wraps these operations in an encrypted backup file with a recovery key; see [Backup and Recovery](plugins/matter/backup-restore.md) for the file, the key and the administrator workflow.

## Events, ordering, replay and duplicates

Every event carries an event ID, schema version, timestamp, correlation context, stream instance ID and sequence number. Events the sidecar raises itself carry a correlation context with empty initiator fields. Initial lifecycle and capability events use the same envelope as future feature events.

- **Ordering** is guaranteed only within one sidecar run (one stream instance ID). Ordering across restarts is not promised.
- **Delivery is at least once.** Consumers must drop duplicates by event ID.
- **Resume.** A client connects to `/v1/events` (WebSocket), receives `hello` with the stream instance ID and head cursor, then sends `{"type":"resume","wireVersion":1}` with an optional `cursor`. The server replays everything after the cursor and continues live with no gap and no duplicate.
- **Reconciliation.** If the cursor is malformed, expired, evicted, in the future or from an earlier sidecar run, the server sends `reconciliation-required` with `"snapshot": "unavailable"` and closes the connection with code 1000. No snapshot travels with it and none is fabricated: the plugin reconciles through the REST snapshot (`GET /v1/state`) and reads missed device events from the devices (see [Health and Actuation History](plugins/matter/data-model.md#health-and-actuation-history)).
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
- **TLS.** `MATTER_SIDECAR_TLS_CERT_FILE` and `MATTER_SIDECAR_TLS_KEY_FILE` (both or neither) make the sidecar serve HTTPS and WSS. A non-loopback bind **without** TLS is refused at startup unless `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true` is set explicitly, which is meant only for a trusted container network or a TLS-terminating reverse proxy; the sidecar logs a warning when it is used. Certificates are read at start-up; renewing them needs a restart. Mutual TLS is not supported.
- Commissioning secrets (setup codes), Thread dataset material and fabric secrets appear only in requests, never in responses, events, health output or logs. The one exception is a backup snapshot, which carries fabric storage by design; it is refused over plain HTTP from a remote address, and the plugin encrypts it before storing it.
- A generic Matter "On" cannot authorize operating a machine. Direct commands need their own permission, and power-on (later also unlock and unbolt) an explicit confirmation as well (see [Permissions](plugins/matter/permissions.md#confirmation-for-direct-commands)).

## The plugin connects to the sidecar

An administrator configures the connection in the web UI (**Devices → Matter**): the sidecar URL, the service token and, optionally, a CA certificate. That CA is added to Node.js's default trust store (the bundled root certificates plus any `NODE_EXTRA_CA_CERTS`); it does not replace it. The URL may be `http` or `https` and may carry a path prefix for a reverse proxy (`https://host/prefix` leads to `/prefix/v1/...`). The token is stored encrypted by the host (`MANAGE_SECRETS`) in a table of its [plugin storage](plugins/plugin-storage.md) (`PLUGIN_STORAGE`), is never shown again and never appears in logs, errors, status responses or audit entries. Only users with the `matter.devices.manage` permission can read or change the settings; `matter.devices.read` shows the connection status (see [Permissions](plugins/matter/permissions.md)). Every change is recorded in the audit log without secrets.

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

**Event stream.** The plugin sends `resume` with its last cursor after each reconnect, drops events whose ID it has already delivered (a bounded set of 2,000 IDs) and detects a sequence gap within one stream instance. On a fresh start it has no cursor yet, so it resumes from the head cursor named in `hello` (sequence 0 while the stream is empty): nothing published between `hello` and `resume` is lost, and a link that drops before the first event still resumes. Events from before that `hello` are not replayed and do not count as a gap. Because the plugin holds a cursor from then on, a sidecar restart raises "reconciliation required" even if no event had arrived. On `reconciliation-required` (an expired, evicted, future or earlier-run cursor) or a gap, it clears its cursor and seen IDs, signals "reconciliation required" to the Matter features inside the plugin and reconnects fresh; nothing is skipped silently. It pings every 30 seconds and reconnects when nothing at all arrives for two intervals, which catches half-open connections. After a 1013 close (slow client) it reconnects with its last cursor.

**Requests** carry the wire version, `X-Attraccess-Version`, `X-Matter-Plugin-Version`, `X-Matter-Sidecar-Version` (the sidecar release the table pairs with the plugin), `X-Correlation-Id` and `X-Request-Deadline-Ms`. Responses are validated against the contract. A timeout of a physical operation is reported as `uncertain`.

**One wire version.** There is no fallback and no previous-version support. A sidecar that speaks a different wire version, or has a different `major.minor.patch`, **must be upgraded or downgraded** to the supported combination.

## Generated contract documents

`pnpm nx run matter-contract:export-contracts` writes OpenAPI 3.1 and JSON Schema documents to `dist/contracts/matter/` (`openapi.json`, `json-schema.json`). The output is deterministic, ignored by Git and never committed. `pnpm nx run matter-contract:test-artifacts` validates them with example payloads.

## What comes later

- [ATT-1000](https://linear.app/attraccess/issue/ATT-1000): production packaging and deployment.
- Later Matter feature tickets: the command flow node, the Door Lock profile, the bridge model, Thread and OTA. The sidecar still answers `unsupported_capability` for Thread and OTA.

See also the [operator guide](plugins/matter/operator.md).
