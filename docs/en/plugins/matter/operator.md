# Matter: Operator Guide

<!-- llms-description: Run the Matter sidecar next to Attraccess: token, firewall, updates, connecting by hand, configuration variables, token change and troubleshooting. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

This page is for the person who runs the server. The **sidecar** is a small service that speaks Matter for Attraccess. It has to run in the same network as the Matter devices, on a **Linux** host. It stores nothing: all data is in the Attraccess database.

```mermaid
flowchart LR
  accTitle: Where the sidecar runs
  app[Attraccess container] -->|HTTPS| sidecar[Sidecar on the host network]
  sidecar <-->|LAN| devices[Matter devices in the LAN]
```

## Run it as a container

The [Docker Compose files](installation/docker-compose.md#matter-sidecar), the Coolify file and the balena file already contain the sidecar. You only give it a token:

1. Create a random token. Never make up your own.

   ```bash
   openssl rand -base64 48
   ```

2. Enter it as `MATTER_SIDECAR_AUTH_TOKEN`:
   - **Docker Compose**: in `.env`
   - **balena**: nothing to do. The device creates the token itself.
   - **Coolify**: nothing to do, it creates the token itself
3. Start both services again, for example with `docker compose up -d`.
4. Open the [firewall](#firewall).
5. Install the Matter plugin. **Settings → Matter → Infrastructure** shows **Connected**.

Without a token, the sidecar waits and does nothing. Attraccess runs without it.

The images are `ghcr.io/attraccess/matter-sidecar` and, on Docker Hub, `attraccess/matter-sidecar`. Use `latest` with a release of Attraccess and `next` with a nightly one. Plan about 512 MB of memory.

> [!NOTE]
> The container needs the network of the host (`network_mode: host`), because Matter finds devices with mDNS and IPv6. Docker Desktop on macOS and Windows can't do this.

### Firewall

| Port                  | Allow from                      | Why                             |
| --------------------- | ------------------------------- | ------------------------------- |
| TCP 8581              | The Docker networks of the host | Attraccess talks to the sidecar |
| UDP 5353              | The local network               | Finding devices (mDNS)          |
| UDP, for example 5540 | The local network               | Talking to devices              |

For example with ufw:

```bash
ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp
```

The last port is a different one after every start. To fix it, add `MATTER_SIDECAR_MATTER_PORT: 5540` to the `environment` of the service `matter-sidecar` (in the Coolify file: `- MATTER_SIDECAR_MATTER_PORT=5540`; on balena: a device variable).

> [!WARNING]
> The sidecar listens on **all** network interfaces of the host. Block port 8581 from the internet.

### Upgrades and version skew

The sidecar and the plugin have to match. Always update in this order:

1. The sidecar: pull the new image and start the container again.
2. The Matter plugin.

In between, Matter pauses and shows **Incompatible**. Attraccess itself keeps running. If you update the plugin by hand, use a fixed version of the image instead of `latest`.

## If something does not work

**Settings → Matter → Infrastructure** shows the state of the connection.

| State                        | What to do                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Not configured**           | Set the token (see above), or [enter the address and the token](#connecting-by-hand).                                                                    |
| **Degraded – Unavailable**   | Is the sidecar running? Does the firewall allow TCP 8581 from the Docker networks? Attraccess connects again by itself.                                  |
| **Degraded – Unauthorized**  | Attraccess and the sidecar have different tokens. Use the same one.                                                                                      |
| **Degraded – Incompatible**  | See [An incompatible combination](#an-incompatible-combination).                                                                                         |
| **Degraded – Misconfigured** | Check the address and the certificate. If the host name is refused, add it to `MATTER_SIDECAR_ALLOWED_HOSTS`. The page names the variable that is wrong. |

The **Health** tab shows more:

| What you see                             | What to do                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Storage detached**                     | Normal while Attraccess or the database restarts. Matter goes on by itself.                            |
| **Held by another instance**             | A second Attraccess uses the same sidecar. Every installation needs its own.                           |
| **Insecure connection**                  | Use `https://`, or run the sidecar on the same machine.                                                |
| **Storage failed**                       | Look into the logs of the sidecar and Attraccess. Check the database too.                              |
| A device is **Stale** or **Unreachable** | Check its power and Wi-Fi. A sleeping lock can take up to about 90 minutes to be shown as unreachable. |
| The history of a device stays empty      | Under **Settings → Audit log → Logging settings**, recording and the domain **Matter** have to be on.  |

You can also ask the sidecar itself, on its host:

```bash
curl -k https://127.0.0.1:8581/health/live
curl -k https://127.0.0.1:8581/health/ready
curl -k -H "Authorization: Bearer $MATTER_SIDECAR_AUTH_TOKEN" https://127.0.0.1:8581/version
```

`/health/live` answers when the sidecar runs. `/health/ready` answers `503` until Attraccess has connected, so don't use it for an automatic restart. `/version` shows the installed version.

### An incompatible combination

Attraccess, the Matter plugin and the sidecar have to come from releases that fit together. The page shows what it **received** and which combinations are **supported**.

1. Compare both lists.
2. Update or downgrade the part that does not fit, usually the sidecar.
3. Start the sidecar again.

Only the first three numbers count: `0.5.4` and `0.5.4-nightly.…` fit together. matter.js, shown in the same lists, must be exactly the same version.

## Power cuts and unreachable devices

- **After a power cut**, the WAGO Home Relay 6A Wi-Fi (2757-1109) restores its outputs: an output that was on switches on again. **A machine connected to it can therefore start by itself when the power returns**, even with nobody there.
- **As soon as the relay is connected again**, Attraccess [restores what flows set last](devices/overview.md#after-an-interruption): if the session ended during the power cut, the output is switched off. Until then the machine can run. During a running session the output is switched on again unless you choose **Only switch off** or **Do nothing** for the device.
- **While a device is unreachable**, a session can neither be started nor ended if its flow is set to **Fail flow** (see [Controlling a device](plugins/matter/flow-node.md#controlling-a-device)).

> [!WARNING]
> The relay is **not a safety function**.

## Provided by the deployment

With the container setup above, Attraccess gets the connection from its environment. **Infrastructure** then shows it as **Provided by the deployment**, and you can't change it there.

| Variable of Attraccess                                          | Meaning                                                                 |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `MATTER_SIDECAR_URL`                                            | Address of the sidecar, for example `https://host.docker.internal:8581` |
| `MATTER_SIDECAR_AUTH_TOKEN` or `MATTER_SIDECAR_AUTH_TOKEN_FILE` | The token, the same as for the sidecar. Set only one of the two.        |
| `MATTER_SIDECAR_CA_FILE`                                        | Only if the sidecar uses your own certificate: the file with its CA     |

Address and token must both be set. Restart Attraccess after every change.

## Connecting by hand

Without these variables, you enter the connection in Attraccess:

1. Open **Settings → Matter → Infrastructure**.
2. Enter the **Sidecar URL** and the token.
3. Add the **CA certificate** only if the sidecar uses your own certificate.
4. Select **Save**. After a few seconds you see **Connected**.

The token is stored encrypted and never shown again. If you change the address or the certificate, you have to enter it again. **Remove configuration** disconnects Matter; your devices stay in the database.

### TLS or loopback is required

The connection carries the keys of your devices. It works only encrypted, or on the same machine:

- **Same machine, without containers**: `http://127.0.0.1:8581`. There is nothing to set.
- **Container on the host** (standard): `https://host.docker.internal:8581`. There is nothing to set: the certificate is made from the token.
- **Another machine**: `https://<name>:8581`. Set `MATTER_SIDECAR_BIND_HOST=0.0.0.0`, `MATTER_SIDECAR_ALLOWED_HOSTS=<name>` and your own certificate for the sidecar.
- **Behind a reverse proxy on its machine**: `https://example.com/matter`. Set `MATTER_SIDECAR_ALLOWED_HOSTS=example.com`. The proxy has to remove the path, pass on WebSockets and the `Authorization` header and allow messages of 16 MiB.

## Configuration of the sidecar

The sidecar reads these variables when it starts. If one is wrong, it stops and names it. The image already sets what the standard installation needs.

| Variable                                                         | Meaning                                                                                                              |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN` or `…_AUTH_TOKEN_FILE`               | The token, 32 to 512 characters without spaces. A file is safer than a variable.                                     |
| `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` or `…_PREVIOUS_FILE`        | The old token while you [change it](#changing-the-token)                                                             |
| `MATTER_SIDECAR_BIND_HOST`                                       | Address to listen on. The image sets `0.0.0.0`. Preset: `127.0.0.1`.                                                 |
| `MATTER_SIDECAR_ALLOWED_HOSTS`                                   | Names under which it may be reached, separated by commas. Required if it is not only reachable on its own machine.   |
| `MATTER_SIDECAR_PORT`                                            | TCP port for Attraccess. Preset: `8581`.                                                                             |
| `MATTER_SIDECAR_MATTER_PORT`                                     | UDP port for the devices. Preset: a free port.                                                                       |
| `MATTER_SIDECAR_TLS_CERT_FILE` and `MATTER_SIDECAR_TLS_KEY_FILE` | Your own certificate and key (PEM). Set both or none.                                                                |
| `MATTER_SIDECAR_DCL_REFRESH`                                     | Fetch the list of trusted manufacturers from the internet. Preset: `true`.                                           |
| `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE`                      | Lets administrators add devices that fail the check. **For development only, never in production.** Preset: `false`. |

### Attestation trust store

When you add a device, the sidecar checks whether it is genuine and certified. The list for this check comes with the sidecar, so it also works offline. With internet access (HTTPS), the sidecar keeps the list up to date from the official Matter register. `MATTER_SIDECAR_DCL_REFRESH=false` turns that off; then revoked certificates are only noticed after an update of the sidecar.

## Changing the token

Change the token if somebody may have seen it: whoever has it can control every device and pretend to be the sidecar.

**Standard installation**: set the new token for both services and restart both. Matter pauses for that time.

**Connected by hand**, almost without a pause:

1. Set the new token as `MATTER_SIDECAR_AUTH_TOKEN` and the old one as `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS`. Restart the sidecar.
2. In **Infrastructure**, select **Replace**, enter the new token and **Save**.
3. Remove `MATTER_SIDECAR_AUTH_TOKEN_PREVIOUS` and restart the sidecar.

## Upgrading from an earlier Matter release

This is only for you if your sidecar still uses `MATTER_SIDECAR_STORAGE_DIR`.

> [!WARNING]
> The update starts Matter **from zero**. You have to reset every device and add it again. Old Matter backup files and recovery keys no longer work.

1. Reset every device to factory settings.
2. Update the sidecar, then the plugin. The connection settings stay.
3. Remove `MATTER_SIDECAR_STORAGE_DIR` and its volume from your installation, and delete the old folder. It contains old keys.
4. [Set up Matter](plugins/matter/admin-ui.md#setting-up-matter) and [add the devices](plugins/matter/commissioning.md) again.

For developers: [Architecture](plugins/matter/architecture.md) and [Data Model and History](plugins/matter/data-model.md).
