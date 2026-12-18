# Matter: Operator Guide

<!-- llms-description: Operator guide for the Matter sidecar: build and start, configuration, connecting Attraccess, topologies, credential rotation and device troubleshooting. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

> **What the sidecar does.** The sidecar runs Matter: it commissions, shares and removes devices (see [Commissioning](plugins/matter/commissioning.md)) and keeps one subscription per device, over which it streams state, events and health to the plugin. It **stores nothing**: the plugin keeps the fabric in the Attraccess database. Read the [architecture](plugins/matter/architecture.md) and the [data model](plugins/matter/data-model.md) first. When you upgrade, deploy the sidecar first and then the plugin: a mismatched pair shows as `incompatible`.

## Build and start

```bash
pnpm nx run matter-sidecar:build
export MATTER_SIDECAR_AUTH_TOKEN="$(openssl rand -base64 48)"   # keep this value: the plugin needs it
node dist/apps/matter-sidecar/main.js
```

The build bundles the sidecar into `dist/apps/matter-sidecar/main.js` and stamps the current Git revision. matter.js is loaded from `node_modules` at run time, so the pinned release is the one that runs. Node.js `>=26.13.0 <27` is required.

The sidecar **refuses to start without a service token** (see below). It needs no storage directory and no volume. It **never creates a fabric on its own**: an administrator does that in Attraccess. Until the Attraccess plugin has connected and attached its storage, the sidecar runs no Matter networking and answers `503 storage_unavailable`. **Once a fabric exists and the storage is attached, it opens Matter networking** (mDNS and UDP on `MATTER_SIDECAR_MATTER_PORT`, which defaults to a free port chosen at start), so the host and any container network must allow that traffic. By default it listens on `127.0.0.1` only. Prefer `MATTER_SIDECAR_AUTH_TOKEN_FILE` (a file or a deployment secret) over the environment variable where you can, because environment variables are visible to other processes of the same user.

## Configuration

All settings are environment variables, validated before the sidecar listens. An empty variable counts as unset. A missing or invalid value stops only the sidecar and prints which variable to fix.

| Variable                                                       | Default      | Range                             | Meaning                                                                                                                                                                                                     |
| -------------------------------------------------------------- | ------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN` / `MATTER_SIDECAR_AUTH_TOKEN_FILE` | **required** | 32–512 printable ASCII characters | The service token. The file variant is read at start-up and surrounding whitespace is trimmed. Set only one of the two.                                                                                     |
| `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` / `…_PREVIOUS_FILE`       | unset        | same                              | The old token, accepted alongside the current one while you rotate it.                                                                                                                                      |
| `MATTER_SIDECAR_BIND_HOST`                                     | `127.0.0.1`  | an address                        | Address to listen on. Anything but loopback needs the next two rows.                                                                                                                                        |
| `MATTER_SIDECAR_ALLOWED_HOSTS`                                 | unset        | comma-separated names             | Extra `Host` names accepted besides loopback. **Required** when the bind address is not loopback.                                                                                                           |
| `MATTER_SIDECAR_TLS_CERT_FILE` / `MATTER_SIDECAR_TLS_KEY_FILE` | unset        | PEM file paths                    | Serve HTTPS and WSS. Set both or neither.                                                                                                                                                                   |
| `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE`                         | `false`      | `true` / `false`                  | Allow a non-loopback bind **without** TLS. Logs a warning. **Matter does not run in this mode**: the storage channel is refused.                                                                            |
| `MATTER_SIDECAR_PORT`                                          | `8581`       | `0`–`65535`                       | TCP port (`0` picks a free port)                                                                                                                                                                            |
| `MATTER_SIDECAR_MATTER_PORT`                                   | `0`          | `0`–`65535`                       | UDP port of the controller's Matter endpoint once a fabric exists (`0` picks a free port). Matter discovery uses mDNS (UDP 5353).                                                                           |
| `MATTER_SIDECAR_MAX_MESSAGE_BYTES`                             | `1048576`    | `1`–`16777216`                    | Largest request body and WebSocket message. The storage channel has its own limit of 16 MiB.                                                                                                                |
| `MATTER_SIDECAR_REQUEST_DEADLINE_MS`                           | `10000`      | `1`–`60000`                       | Request deadline                                                                                                                                                                                            |
| `MATTER_SIDECAR_SHUTDOWN_GRACE_MS`                             | `5000`       | `1`–`60000`                       | Time allowed for shutdown                                                                                                                                                                                   |
| `MATTER_SIDECAR_REPLAY_MAX_EVENTS`                             | `1000`       | `1`–`100000`                      | Events kept for replay                                                                                                                                                                                      |
| `MATTER_SIDECAR_REPLAY_MAX_AGE_MS`                             | `300000`     | `1`–`86400000`                    | Maximum age of replayable events                                                                                                                                                                            |
| `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE`                    | `false`      | `true` / `false`                  | Development only: lets an administrator commission a device whose attestation fails, after an explicit confirmation. The sidecar logs a warning at start-up when it is on. **Keep it unset in production.** |
| `MATTER_SIDECAR_DCL_REFRESH`                                   | `true`       | `true` / `false`                  | Refresh the attestation trust store from the CSA DCL when it is reachable. `false` uses the bundled seed and the cached copy only.                                                                          |
| `MATTER_SIDECAR_CLIENT_QUEUE_BYTES`                            | `1048576`    | `1`–`67108864`                    | Per-WebSocket-client queue budget, including the replay after a reconnect                                                                                                                                   |

The sidecar refuses to start (and names the variable to fix) when: there is no token, a token has the wrong length or characters, both `X` and `X_FILE` are set, the bind address is not loopback and there is no allowed host, the bind address is not loopback without TLS and without `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`, or only one of the certificate and key files is set.

### Storage

The sidecar has **no storage of its own**. Its Matter data lives in the Attraccess database and reaches the sidecar over the [storage channel](plugins/matter/architecture.md#the-storage-channel). Back it up with the normal [database backup](plugins/matter/backup-restore.md). You can move or replace the sidecar without copying anything.

- **Matter pauses while Attraccess restarts**, and while the database or the connection is down. Devices keep working on their own. Missed device events are read again afterwards, as far as the devices still hold them.
- **One owner.** With several Attraccess API instances, only one owns the storage. The others are refused the storage with `storage_owned` until it disconnects; they can still read and operate devices through the sidecar. All instances must use the same database.
- **Pausing is normal.** `GET /health/ready` answers 503 while no storage is attached. Do not use it as a liveness probe, and do not make the Attraccess service wait for the sidecar to be ready: the sidecar only becomes ready after Attraccess has connected.

The fabric is in one of two states, shown in the **Matter** section under **Settings** once the storage is attached:

| State           | Meaning                                       |
| --------------- | --------------------------------------------- |
| `uninitialized` | No fabric exists. An administrator creates it |
| `initialized`   | A fabric exists                               |

### TLS or loopback is required

The storage channel carries the fabric secrets. The sidecar and the plugin only use it over **TLS** or **loopback**:

- Sidecar bound to loopback (the default): works with `http://127.0.0.1:8581`.
- Sidecar reachable over a network: it must serve TLS itself (`MATTER_SIDECAR_TLS_CERT_FILE` and `MATTER_SIDECAR_TLS_KEY_FILE`), and the sidecar URL must start with `https://`.
- Plain HTTP on a non-loopback address (`MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true`) is refused with `insecure_transport`, even behind a TLS-terminating reverse proxy. The same applies when the plugin is given an `http://` URL to another machine.

### Generating a token

```bash
openssl rand -base64 48
```

Any 32–512 printable ASCII characters work (no spaces). Treat the token like a password. The sidecar also accepts it from a file: `MATTER_SIDECAR_AUTH_TOKEN_FILE=/run/secrets/matter-token`.

### Attestation trust store

Commissioning verifies each device against the production certificate roots and Certification Declaration signers of the CSA Distributed Compliance Ledger (DCL). The sidecar build ships a snapshot as `apps/matter-sidecar/trust/dcl-seed.json` (with its `builtAt` date), so it works offline. When the DCL is reachable the sidecar refreshes the data (production entries only) and keeps it in memory; after a restart it starts from the shipped snapshot again. That needs optional outbound HTTPS from the sidecar to the CSA DCL; set `MATTER_SIDECAR_DCL_REFRESH=false` to forbid it. Revocation data is only as fresh as the last refresh or seed build.

**Release checklist:** before each Matter release run `node apps/matter-sidecar/scripts/refresh-dcl-seed.mjs` (it needs access to the DCL), commit the changed `dcl-seed.json` and confirm that `builtAt` is recent.

Setup and sharing codes are secrets: the sidecar redacts them from its logs and never stores them. See [Commissioning](plugins/matter/commissioning.md).

## Connect Attraccess to the sidecar

1. Install the Matter plugin (it needs Attraccess 2.0 or newer). It asks for the `PLUGIN_STORAGE` and `MANAGE_SECRETS` permissions.
2. Open **Settings → Matter → Infrastructure** (visible to users with `matter.devices.read`; changing the settings needs `matter.devices.manage`, see [Permissions](plugins/matter/permissions.md) and [Matter: Administration Page](plugins/matter/admin-ui.md)).
3. Enter the **sidecar URL** (for example `http://127.0.0.1:8581`) and the **token**, then **Save**. Add the **CA certificate** only if the sidecar uses a private CA. It is added to Node.js's default trust store (the bundled root certificates plus any `NODE_EXTRA_CA_CERTS`), not used instead of it.

Over `http://` the URL must point to this machine (loopback). The page shows the connection state and polls it every five seconds; while the sidecar is not connected, a banner on every tab shows the reason, and **Retry now** reconnects at once instead of waiting for the next attempt. After saving, it should reach **Connected** within seconds and show the sidecar, matter.js and wire versions (marked **last known** while it is not connected). The form checks the URL, the token and the CA certificate while you type. The token is stored encrypted and is never shown again; use **Replace** to enter a new one. Changing the URL or the CA certificate asks for the token again: a stored token is only sent to the endpoint it was entered for. **Remove configuration** deletes the settings and disconnects; Matter pauses.

| State                    | What to do                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Not configured           | Enter URL and token.                                                                                                                                                                                                                                         |
| Degraded – unavailable   | Check that the sidecar runs, and the URL, port and firewall. The page shows when the next attempt happens. It reconnects by itself once the sidecar is back.                                                                                                 |
| Degraded – unauthorized  | The sidecar rejected the token. Compare it with `MATTER_SIDECAR_AUTH_TOKEN` (or the previous token during a rotation) and enter it again.                                                                                                                    |
| Degraded – incompatible  | The page shows the received and the supported combination. **Upgrade or downgrade** Attraccess, the plugin or the sidecar to a supported combination. If the page says this Attraccess version does not report its version, Attraccess is older than 1.11.0. |
| Degraded – misconfigured | Check the URL (and path prefix), and that the CA certificate matches the sidecar certificate and host name. If the page says the Host name is not allowed, add that name to `MATTER_SIDECAR_ALLOWED_HOSTS`. Certificate verification cannot be turned off.   |

A warning appears when the URL is plain `http` to an address other than this machine: the token would cross the network unencrypted.

## Topologies

- **Same host, loopback (recommended).** Run the sidecar next to Attraccess with the defaults. URL `http://127.0.0.1:8581`. No TLS needed: traffic never leaves the machine. With containers this needs a shared network namespace.
- **Container network or second host.** The sidecar listens on the network and serves TLS itself:
  `MATTER_SIDECAR_BIND_HOST=0.0.0.0`, `MATTER_SIDECAR_ALLOWED_HOSTS=matter-sidecar` (the name Attraccess uses), `MATTER_SIDECAR_TLS_CERT_FILE` and `MATTER_SIDECAR_TLS_KEY_FILE`. Enter the CA in the Matter section under Settings. URL `https://matter-sidecar:8581`. Do not publish the port to the internet. Plain HTTP does not work here.
- **Reverse proxy on the sidecar's host, with TLS and a path prefix.** The sidecar stays on loopback and the proxy terminates TLS and forwards `https://example.com/matter/…` to it. The proxy must strip the prefix, forward WebSocket upgrades (`/v1/events`, `/v1/storage` and `/v1/commissioning/ble`) and the `Authorization` header, and pass a `Host` name listed in `MATTER_SIDECAR_ALLOWED_HOSTS`. Allow WebSocket messages of up to 16 MiB. URL `https://example.com/matter` leads to `/matter/v1/...`. A proxy on another host needs TLS on the sidecar as well.

## Credential rotation

Rotate the token without rebuilding anything and without a lasting interruption:

1. Set the **new** token as `MATTER_SIDECAR_AUTH_TOKEN` and the **old** one as `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` (deployment secrets or files), then restart the sidecar. The plugin may show _unavailable_ for a few seconds while the sidecar restarts, then reconnects by itself, because the old token is still accepted. Matter pauses for that time.
2. Enter the **new** token in the Matter section under Settings (**Replace**, then **Save**). The plugin reconnects with it.
3. Remove `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` and restart the sidecar.

Token files are read at start-up only, so each step needs a restart.

## Health and version

```bash
curl http://127.0.0.1:8581/health/live
curl http://127.0.0.1:8581/health/ready
curl -H "Authorization: Bearer $MATTER_SIDECAR_AUTH_TOKEN" http://127.0.0.1:8581/version
```

- `/health/live` answers `{"status":"live"}` whenever the process runs.
- `/health/ready` answers 200 with `"status":"ready"` once configuration, matter.js start-up, the transport **and the storage attachment** succeeded. Without attached storage it answers 503 with `"starting"`, and 503 with `"draining"` while the sidecar shuts down. `checks` lists `configuration`, `matterPlatform`, `transport`, `storage` and `shuttingDown`.
- `/version` needs the token. It reports `build.version` and `build.commit` (the Git revision the sidecar was built from), `sidecar` (the sidecar release), `matterJs` (the matter.js release actually loaded) and `wireVersion` (`1`).

`/health/live` and `/health/ready` are anonymous, so container probes work, and reveal no versions. `/version` needs the token but no compatibility headers, so it stays usable while you troubleshoot a version mismatch. Without a valid token the answer is HTTP 401, and nothing about versions is revealed.

## An incompatible combination

A `/v1/` request, or a WebSocket upgrade to `/v1/events`, `/v1/storage` or `/v1/commissioning/ble`, with an unsupported release combination fails with HTTP 409:

```json
{
  "error": {
    "code": "incompatible_release",
    "message": "Attraccess, the Matter plugin and the Matter sidecar are not a supported combination. Upgrade or downgrade one of them to a supported combination.",
    "correlationId": "5a1f6c0e-6f55-4a53-9a6e-2c6d6b0f5b1c",
    "retryable": false,
    "details": {
      "received": { "wireVersion": 1, "attraccess": "1.10.0", "plugin": "0.5.4-alpha.0", "sidecar": "0.5.4-alpha.0" },
      "problems": [],
      "running": { "sidecar": "0.5.4-alpha.0", "matterJs": "0.18.0" },
      "supported": [
        {
          "wireVersion": 1,
          "attraccess": "^2.1.0-beta.0",
          "plugin": "0.5.4-alpha.0",
          "sidecar": "0.5.4-alpha.0",
          "matterJs": "0.18.0"
        }
      ]
    }
  }
}
```

Malformed or missing release values are never echoed; they appear as `null` in `received` and are listed in `problems` (for example `plugin:malformed`).

Plugin and sidecar versions are compared by `major.minor.patch`; a prerelease or nightly suffix is ignored. The npm release `0.5.4` and nightly builds such as `0.5.4-nightly.<run>.<attempt>` therefore work with a sidecar that reports `0.5.4-alpha.0`. Plugin packages and sidecars built before this rule was introduced (ATT-1374) still compare the full version, so a mix of old and new shows as `incompatible`. An old sidecar reports the same `0.5.4-alpha.0`, so its version does not tell it apart: compare `build.commit` from `/version` with the commit of the installed plugin package (`gitHead`, or `attraccess.publishedCommit`, in the npm package, for example `npm view @attraccess/plugin-matter@<version> gitHead`). Always build the sidecar from that commit (`git checkout <commit>`, then [Build and start](#build-and-start)).

To fix it, compare `received` with `supported`, then **upgrade or downgrade** Attraccess, the Matter plugin or the sidecar until all three match a supported combination. Use `/version` to see what the sidecar runs. A wrong wire version answers HTTP 426 and names the supported version. There is no fallback to another wire version: a mismatched sidecar must be upgraded or downgraded.

## Troubleshooting devices

The **Health** tab of the **Matter** section under Settings shows device health counts and the storage state. A device's own page shows its health and its history. The states and entries are described in the [data model](plugins/matter/data-model.md#health-and-actuation-history).

- **Matter is paused (`storage_unavailable`).** Check the storage state on the Health tab. _Held by another instance_: another Attraccess instance holds the storage. _Insecure connection_: use TLS or loopback. _Storage failed_: check the sidecar log, the database and that `AUTH_SESSION_SECRET` has not changed.
- **Sleeping or offline.** `sleeping` is a battery or other intermittently connected device between check-ins; it is not offline. It counts as `unreachable` only once its silence window has passed, or when the sidecar sees a missed check-in or that the device left. For a long-idle lock that can take about 90 minutes.
- **Stale.** The sidecar is connected to the device, but the device has not reported within its window. Check the device's network (Wi-Fi, Thread) and power.
- **Gaps in the history.** A `history_gap` entry means the device no longer held some events when they could be read again, for example after a long outage. The entry names the event numbers that may have been missed. On a device shared with another ecosystem, a gap can also be that ecosystem's private events, which the device shows only to it (see [Data model](plugins/matter/data-model.md#recovery-after-missed-observation)).
- **No history at all.** The Actuation History is stored in the audit log. While audit recording is paused, or the `matter` domain is switched off under **Settings → Audit log → Logging settings**, nothing is recorded, and those events stay missing.

## Upgrading from an earlier Matter release

> [!WARNING]
> This release starts Matter **clean**. The upgrade removes the old Matter tables. **The old fabric is gone: create a new fabric and commission every device again.** Factory-reset each device first. Old Matter backup files and recovery keys cannot be used any more.

The connection settings are kept. Then:

1. Upgrade the sidecar, then the plugin.
2. Remove `MATTER_SIDECAR_STORAGE_DIR` and its volume from your deployment. The old directory holds keys of the old fabric: delete it.
3. Make sure the connection uses TLS or loopback (see [TLS or loopback is required](#tls-or-loopback-is-required)).
4. Create the fabric under **Settings → Matter → Network** and commission your devices.

## Shutdown

`SIGTERM` and `SIGINT` shut the sidecar down gracefully: it reports unready, writes out the Matter data it still holds to the plugin, refuses new work, closes WebSocket clients with code 1001, finishes in-flight requests and exits within the grace period. Repeated signals are safe. A request or client error never crashes the process, and a fatal error ends only the sidecar, with an actionable message on stderr. If the port is already taken, the message says to set `MATTER_SIDECAR_PORT` to a free port. Attraccess keeps running.

## Security notes

- Every request except `/health/live` and `/health/ready` needs `Authorization: Bearer <token>`. Keep the token secret, give it to the sidecar through a secret or file, and rotate it with the procedure above when it may have leaked. There is no lockout; the token's length and randomness protect it, so use a generated one.
- Keep the default loopback bind unless the sidecar must be reached across a network. For a remote bind, use TLS (and enter the CA in the Matter section under Settings). `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE=true` sends the token unencrypted and Matter does not run with it.
- Requests with a browser `Origin` header are refused with HTTP 403, and a `Host` that is neither loopback nor in `MATTER_SIDECAR_ALLOWED_HOSTS` is refused too. The check runs before authentication.
- Storage traffic carries the fabric secrets. The sidecar decides from its own configuration: bound to a non-loopback address without its own TLS, it refuses the storage channel with `insecure_transport` (HTTP 403). The plugin encrypts every value before it stores it.
- Failed authentications are logged at warn level (rate-limited) and never include the token or the header value. Setup codes, Wi-Fi credentials, Thread datasets and fabric secrets never appear in logs, events or health output.
- [Bluetooth commissioning](plugins/matter/commissioning.md#commissioning-over-bluetooth) needs no Bluetooth hardware on the sidecar's host. The admin's browser or an Attractap reader carries the Bluetooth link, and the plugin relays its bytes over one WebSocket per attempt (`/v1/commissioning/ble`). They are encrypted by the Matter pairing session (PASE).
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
