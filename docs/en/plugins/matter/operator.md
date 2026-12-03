# Matter: Operator Guide

<!-- llms-description: Operator guide for the Matter sidecar: build and start, configuration, connecting Attraccess, topologies, credential rotation and device troubleshooting. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

> **What the sidecar does.** The sidecar holds a persistent Matter fabric with encrypted backup and recovery (see [Backup and Recovery](plugins/matter/backup-restore.md)). It commissions, shares and removes devices (see [Commissioning](plugins/matter/commissioning.md)), lists them for reconciliation and keeps one subscription per device, over which it streams state, events and health to the plugin. Read the [architecture](plugins/matter/architecture.md) and the [data model](plugins/matter/data-model.md) first. When you upgrade, deploy the sidecar first and then the plugin: a mismatched pair shows as `incompatible`.

## Build and start

```bash
pnpm nx run matter-sidecar:build
export MATTER_SIDECAR_AUTH_TOKEN="$(openssl rand -base64 48)"   # keep this value: the plugin needs it
node dist/apps/matter-sidecar/main.js
```

The build bundles the sidecar into `dist/apps/matter-sidecar/main.js` and stamps the current Git revision. matter.js is loaded from `node_modules` at run time, so the pinned release is the one that runs. Node.js `>=26.13.0 <27` is required.

The sidecar **refuses to start without a service token** (see below). Starting it loads matter.js and opens the storage directory (see `MATTER_SIDECAR_STORAGE_DIR` below). It **never creates a fabric on its own**: an administrator does that in Attraccess. While no fabric exists, the sidecar opens no Matter ports. **Once a fabric exists, it opens Matter networking** (mDNS and UDP on `MATTER_SIDECAR_MATTER_PORT`, which defaults to a free port chosen at start), so the host and any container network must allow that traffic. By default it listens on `127.0.0.1` only. Prefer `MATTER_SIDECAR_AUTH_TOKEN_FILE` (a file or a deployment secret) over the environment variable where you can, because environment variables are visible to other processes of the same user.

## Configuration

All settings are environment variables, validated before the sidecar listens. An empty variable counts as unset. A missing or invalid value stops only the sidecar and prints which variable to fix.

| Variable                                                       | Default            | Range                             | Meaning                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN` / `MATTER_SIDECAR_AUTH_TOKEN_FILE` | **required**       | 32–512 printable ASCII characters | The service token. The file variant is read at start-up and surrounding whitespace is trimmed. Set only one of the two.                                                                                     |
| `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` / `…_PREVIOUS_FILE`       | unset              | same                              | The old token, accepted alongside the current one while you rotate it.                                                                                                                                      |
| `MATTER_SIDECAR_BIND_HOST`                                     | `127.0.0.1`        | an address                        | Address to listen on. Anything but loopback needs the next two rows.                                                                                                                                        |
| `MATTER_SIDECAR_ALLOWED_HOSTS`                                 | unset              | comma-separated names             | Extra `Host` names accepted besides loopback. **Required** when the bind address is not loopback.                                                                                                           |
| `MATTER_SIDECAR_TLS_CERT_FILE` / `MATTER_SIDECAR_TLS_KEY_FILE` | unset              | PEM file paths                    | Serve HTTPS and WSS. Set both or neither.                                                                                                                                                                   |
| `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE`                         | `false`            | `true` / `false`                  | Allow a non-loopback bind **without** TLS, for a trusted container network or a TLS-terminating reverse proxy. Logs a warning. Backup and restore requests are refused in this mode.                        |
| `MATTER_SIDECAR_PORT`                                          | `8581`             | `0`–`65535`                       | TCP port (`0` picks a free port)                                                                                                                                                                            |
| `MATTER_SIDECAR_MATTER_PORT`                                   | `0`                | `0`–`65535`                       | UDP port of the controller's Matter endpoint once a fabric exists (`0` picks a free port). Matter discovery uses mDNS (UDP 5353).                                                                           |
| `MATTER_SIDECAR_STORAGE_DIR`                                   | `./matter-storage` | a directory path                  | Where the sidecar keeps the Matter fabric and its state. Relative to the working directory. Optional. See [Storage](#storage).                                                                              |
| `MATTER_SIDECAR_MAX_MESSAGE_BYTES`                             | `1048576`          | `1`–`16777216`                    | Largest request body and WebSocket message. The backup endpoints have their own 64 MiB request body limit.                                                                                                  |
| `MATTER_SIDECAR_REQUEST_DEADLINE_MS`                           | `10000`            | `1`–`60000`                       | Request deadline                                                                                                                                                                                            |
| `MATTER_SIDECAR_SHUTDOWN_GRACE_MS`                             | `5000`             | `1`–`60000`                       | Time allowed for shutdown                                                                                                                                                                                   |
| `MATTER_SIDECAR_REPLAY_MAX_EVENTS`                             | `1000`             | `1`–`100000`                      | Events kept for replay                                                                                                                                                                                      |
| `MATTER_SIDECAR_REPLAY_MAX_AGE_MS`                             | `300000`           | `1`–`86400000`                    | Maximum age of replayable events                                                                                                                                                                            |
| `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE`                    | `false`            | `true` / `false`                  | Development only: lets an administrator commission a device whose attestation fails, after an explicit confirmation. The sidecar logs a warning at start-up when it is on. **Keep it unset in production.** |
| `MATTER_SIDECAR_DCL_REFRESH`                                   | `true`             | `true` / `false`                  | Refresh the attestation trust store from the CSA DCL when it is reachable. `false` uses the bundled seed and the cached copy only.                                                                          |
| `MATTER_SIDECAR_CLIENT_QUEUE_BYTES`                            | `1048576`          | `1`–`67108864`                    | Per-WebSocket-client queue budget, including the replay after a reconnect                                                                                                                                   |

The sidecar refuses to start (and names the variable to fix) when: there is no token, a token has the wrong length or characters, both `X` and `X_FILE` are set, the bind address is not loopback and there is no allowed host, the bind address is not loopback without TLS and without `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`, only one of the certificate and key files is set, or the storage directory cannot be created or written to.

### Storage

The sidecar keeps the Matter fabric in `MATTER_SIDECAR_STORAGE_DIR` (default `./matter-storage`, relative to the working directory). It creates the directory with mode `0700` and its files with `0600`. If the directory cannot be created or written to, the sidecar refuses to start and says so.

> [!WARNING]
> Give the sidecar **its own persistent volume** for this directory, **not** the Attraccess volume. The fabric is the identity of your devices; if the directory is lost, devices commissioned since the last backup have to be factory-reset. The Attraccess volume backup does not contain it. See [Backup and Recovery](plugins/matter/backup-restore.md).

The fabric is in one of three states, shown in `/health/ready` and in the Matter page:

| State               | Meaning                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uninitialized`     | No fabric exists. An administrator creates one, or restores a backup.                                                                                 |
| `initialized`       | A fabric exists and the storage is healthy.                                                                                                           |
| `recovery_required` | The storage is present but unusable or inconsistent. The sidecar creates and changes nothing until an administrator restores, accepts or starts anew. |

A restore that was interrupted, for example because the sidecar crashed or was stopped during it, leaves the fabric in `recovery_required` with the reason `restore_interrupted`. The previous storage is kept; restore a backup in Attraccess.

The sidecar never deletes storage that may be the only copy of a fabric. Broken storage that a restore replaced and rollback copies that an interrupted or unfinished restore left behind are moved into `quarantine-<timestamp>-<id>` directories inside `MATTER_SIDECAR_STORAGE_DIR`, with mode `0700`, and the sidecar logs a warning naming each one. **They contain fabric keys**, so treat them like the storage itself: keep them only as long as you need them for analysis or as a last copy, then delete them manually. The sidecar never removes them.

### Generating a token

```bash
openssl rand -base64 48
```

Any 32–512 printable ASCII characters work (no spaces). Treat the token like a password. The sidecar also accepts it from a file: `MATTER_SIDECAR_AUTH_TOKEN_FILE=/run/secrets/matter-token`.

### Attestation trust store

Commissioning verifies each device against the production certificate roots and Certification Declaration signers of the CSA Distributed Compliance Ledger (DCL). The sidecar build ships a snapshot as `apps/matter-sidecar/trust/dcl-seed.json` (with its `builtAt` date), so it works offline. When the DCL is reachable the sidecar refreshes the data (production entries only) and caches it in its storage. That needs optional outbound HTTPS from the sidecar to the CSA DCL; set `MATTER_SIDECAR_DCL_REFRESH=false` to forbid it. Revocation data is only as fresh as the last refresh or seed build.

**Release checklist:** before each Matter release run `node apps/matter-sidecar/scripts/refresh-dcl-seed.mjs` (it needs access to the DCL), commit the changed `dcl-seed.json` and confirm that `builtAt` is recent.

Setup and sharing codes are secrets: the sidecar redacts them from its logs and never stores them. See [Commissioning](plugins/matter/commissioning.md).

## Connect Attraccess to the sidecar

1. Install the Matter plugin (it needs Attraccess 2.0 or newer). It asks for the `PLUGIN_STORAGE` and `MANAGE_SECRETS` permissions.
2. Open **Devices → Matter → Infrastructure** (visible to users with `matter.devices.read`; changing the settings needs `matter.devices.manage`, see [Permissions](plugins/matter/permissions.md) and [Matter: Administration Page](plugins/matter/admin-ui.md)).
3. Enter the **sidecar URL** (for example `http://127.0.0.1:8581`) and the **token**, then **Save**. Add the **CA certificate** only if the sidecar uses a private CA. It is added to Node.js's default trust store (the bundled root certificates plus any `NODE_EXTRA_CA_CERTS`), not used instead of it.

The page shows the connection state and polls it every five seconds; while the sidecar is not connected, a banner on every tab shows the reason, and **Retry now** reconnects at once instead of waiting for the next attempt. After saving, it should reach **Connected** within seconds and show the sidecar, matter.js and wire versions (marked **last known** while it is not connected). The form checks the URL, the token and the CA certificate while you type. The token is stored encrypted and is never shown again; use **Replace** to enter a new one. Changing the URL or the CA certificate asks for the token again: a stored token is only sent to the endpoint it was entered for. **Remove configuration** deletes the settings and disconnects.

| State                    | What to do                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Not configured           | Enter URL and token.                                                                                                                                                                                                                                         |
| Degraded – unavailable   | Check that the sidecar runs, and the URL, port and firewall. The page shows when the next attempt happens. It reconnects by itself once the sidecar is back.                                                                                                 |
| Degraded – unauthorized  | The sidecar rejected the token. Compare it with `MATTER_SIDECAR_AUTH_TOKEN` (or the previous token during a rotation) and enter it again.                                                                                                                    |
| Degraded – incompatible  | The page shows the received and the supported combination. **Upgrade or downgrade** Attraccess, the plugin or the sidecar to a supported combination. If the page says this Attraccess version does not report its version, Attraccess is older than 1.11.0. |
| Degraded – misconfigured | Check the URL (and path prefix), and that the CA certificate matches the sidecar certificate and host name. If the page says the Host name is not allowed, add that name to `MATTER_SIDECAR_ALLOWED_HOSTS`. Certificate verification cannot be turned off.   |

A warning appears when the URL is plain `http` to an address other than this machine: the token would cross the network unencrypted.

## Topologies

- **Same host, loopback (recommended).** Run the sidecar next to Attraccess with the defaults. URL `http://127.0.0.1:8581`. No TLS needed: traffic never leaves the machine.
- **Container network.** Put the sidecar and Attraccess on a private network that only they share:
  `MATTER_SIDECAR_BIND_HOST=0.0.0.0`, `MATTER_SIDECAR_ALLOWED_HOSTS=matter-sidecar` (the name Attraccess uses), and either TLS (`MATTER_SIDECAR_TLS_CERT_FILE`/`…_KEY_FILE`, with the CA entered in the Matter page) or `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`. Do not publish the port to the host network or the internet. URL `https://matter-sidecar:8581` with TLS, or `http://matter-sidecar:8581` with `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`; in that case the Matter page shows the **Insecure connection** warning, which is expected.
- **Reverse proxy with TLS and a path prefix.** The proxy terminates TLS and forwards `https://example.com/matter/…` to the sidecar. The proxy must strip the prefix, forward WebSocket upgrades and the `Authorization` header, and pass a `Host` name listed in `MATTER_SIDECAR_ALLOWED_HOSTS`. URL `https://example.com/matter` leads to `/matter/v1/...`.

## Credential rotation

Rotate the token without rebuilding anything and without a lasting interruption:

1. Set the **new** token as `MATTER_SIDECAR_AUTH_TOKEN` and the **old** one as `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` (deployment secrets or files), then restart the sidecar. The plugin may show _unavailable_ for a few seconds while the sidecar restarts, then reconnects by itself, because the old token is still accepted.
2. Enter the **new** token in the Matter page (**Replace**, then **Save**). The plugin reconnects with it.
3. Remove `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` and restart the sidecar.

Token files are read at start-up only, so each step needs a restart.

## Health and version

```bash
curl http://127.0.0.1:8581/health/live
curl http://127.0.0.1:8581/health/ready
curl -H "Authorization: Bearer $MATTER_SIDECAR_AUTH_TOKEN" http://127.0.0.1:8581/version
```

- `/health/live` answers `{"status":"live"}` whenever the process runs.
- `/health/ready` answers 200 with `"status":"ready"` once configuration, matter.js start-up and the transport succeeded. It answers 503 with `"draining"` while the sidecar shuts down. The sidecar opens its port only after start-up, so `"starting"` never reaches a caller in this release. The `fabric` field (`uninitialized`, `initialized` or `recovery_required`) is reported separately and never affects readiness.
- `/version` needs the token. It reports `build.version` and `build.commit` (the Git revision the sidecar was built from), `sidecar` (the sidecar release), `matterJs` (the matter.js release actually loaded), `storageSchemaVersion` (the version of the sidecar's storage schema) and `wireVersion` (`1`).

`/health/live` and `/health/ready` are anonymous, so container probes work, and reveal no versions. `/version` needs the token but no compatibility headers, so it stays usable while you troubleshoot a version mismatch. Without a valid token the answer is HTTP 401, and nothing about versions is revealed.

## An incompatible combination

A `/v1/` request, or a WebSocket upgrade to `/v1/events`, with an unsupported release combination fails with HTTP 409:

```json
{
  "error": {
    "code": "incompatible_release",
    "message": "Attraccess, the Matter plugin and the Matter sidecar are not a supported combination. Upgrade or downgrade one of them to a supported combination.",
    "correlationId": "5a1f6c0e-6f55-4a53-9a6e-2c6d6b0f5b1c",
    "retryable": false,
    "details": {
      "received": { "wireVersion": 1, "attraccess": "1.10.0", "plugin": "0.5.1-alpha.0", "sidecar": "0.5.1-alpha.0" },
      "problems": [],
      "running": { "sidecar": "0.5.1-alpha.0", "matterJs": "0.18.0" },
      "supported": [
        {
          "wireVersion": 1,
          "attraccess": "^2.0.0-0",
          "plugin": "0.5.1-alpha.0",
          "sidecar": "0.5.1-alpha.0",
          "matterJs": "0.18.0"
        }
      ]
    }
  }
}
```

Malformed or missing release values are never echoed; they appear as `null` in `received` and are listed in `problems` (for example `plugin:malformed`).

Plugin and sidecar versions are compared by `major.minor.patch`; a prerelease or nightly suffix is ignored. The npm release `0.5.1` and nightly builds such as `0.5.1-nightly.<run>.<attempt>` therefore work with a sidecar that reports `0.5.1-alpha.0`. Plugin packages and sidecars built before this rule was introduced (ATT-1374) still compare the full version, so a mix of old and new shows as `incompatible`. An old sidecar reports the same `0.5.1-alpha.0`, so its version does not tell it apart: compare `build.commit` from `/version` with the commit of the installed plugin package (`gitHead`, or `attraccess.publishedCommit`, in the npm package, for example `npm view @attraccess/plugin-matter@<version> gitHead`). Always build the sidecar from that commit (`git checkout <commit>`, then [Build and start](#build-and-start)).

To fix it, compare `received` with `supported`, then **upgrade or downgrade** Attraccess, the Matter plugin or the sidecar until all three match a supported combination. Use `/version` to see what the sidecar runs. A wrong wire version answers HTTP 426 and names the supported version. There is no fallback to another wire version: a mismatched sidecar must be upgraded or downgraded.

## Troubleshooting devices

The **Health** tab of the Matter page shows device health counts and the last reconciliation, with the trigger that started it. A device's own page shows its health and its Actuation History. The states and entries are described in the [data model](plugins/matter/data-model.md#health-and-actuation-history).

- **Sleeping or offline.** `sleeping` is a battery or other intermittently connected device between check-ins; it is not offline. It counts as `unreachable` only once its silence window has passed, or when the sidecar reports a missed check-in or that the device left. For a long-idle lock that can take about 90 minutes.
- **Stale.** The sidecar is connected to the device, but the device has not reported within its window. Check the device's network (Wi-Fi, Thread) and power.
- **Gaps in the history.** A `history_gap` entry means the device no longer held some events when the plugin could read them again, for example after a long sidecar outage. The entry names the event numbers that may have been missed. Nothing more can be recovered. On a device shared with another ecosystem, a gap can also be that ecosystem's private events, which the device shows only to it (see [Data model](plugins/matter/data-model.md#recovery-after-missed-observation)).
- **Reconciliation triggers.** The Health tab shows why the last reconciliation ran: a sidecar restart, missed events, a device restart, a restored subscription, an administrator change, a fabric mismatch, the connection, a commissioning or a manual run. Frequent device restarts or restored subscriptions point to an unstable device or network.
- **No history at all.** The Actuation History is stored in the audit log. While audit recording is paused, or the `matter` domain is switched off under **Settings → Audit log → Logging settings**, nothing is recorded, and those events stay missing.

## Shutdown

`SIGTERM` and `SIGINT` shut the sidecar down gracefully: it reports unready, refuses new work, closes WebSocket clients with code 1001, finishes in-flight requests and exits within the grace period. Repeated signals are safe. A request or client error never crashes the process, and a fatal error ends only the sidecar, with an actionable message on stderr. If the port is already taken, the message says to set `MATTER_SIDECAR_PORT` to a free port. Attraccess keeps running.

## Security notes

- Every request except `/health/live` and `/health/ready` needs `Authorization: Bearer <token>`. Keep the token secret, give it to the sidecar through a secret or file, and rotate it with the procedure above when it may have leaked. There is no lockout; the token's length and randomness protect it, so use a generated one.
- Keep the default loopback bind unless the sidecar must be reached across a network. For a remote bind, use TLS (and enter the CA in the Matter page) or a trusted private network. `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true` sends the token unencrypted and must not cross an untrusted network.
- Requests with a browser `Origin` header are refused with HTTP 403, and a `Host` that is neither loopback nor in `MATTER_SIDECAR_ALLOWED_HOSTS` is refused too. The check runs before authentication.
- Backup and restore requests carry fabric secrets. The sidecar decides from its own configuration: when it is bound to a non-loopback address without its own TLS (`MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`), it refuses them with `insecure_transport` (HTTP 403), even behind a TLS-terminating reverse proxy. Use TLS on the sidecar itself or a loopback bind. The request body limit is 64 MiB for `backup.snapshot` and `backup.restore.stage`, independent of `MATTER_SIDECAR_MAX_MESSAGE_BYTES`; the other backup operations use the general limit.
- Failed authentications are logged at warn level (rate-limited) and never include the token or the header value. Setup codes, Thread datasets and fabric secrets never appear in logs, events or health output.
- Certificates and token files are read at start-up. Renew or rotate them with a restart.

## Checks and generated documents

```bash
pnpm nx run-many -t lint,typecheck,test -p matter-contract,matter-sidecar
pnpm nx run matter-sidecar:test-integration   # real local HTTP and WebSocket, simulated Matter features
pnpm nx run matter-sidecar:test-built         # the built process
pnpm nx run matter-contract:export-contracts  # writes dist/contracts/matter/
pnpm nx run matter-contract:test-artifacts
pnpm nx run-many -t lint,typecheck,test,e2e,pack-test -p plugin-matter   # e2e runs the plugin against the real sidecar, including SIGTERM/SIGKILL
```

The tests simulate Matter features and devices. Real commissioning, devices, Thread and OTA are untested until later tickets.
