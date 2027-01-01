# Updating

<!-- llms-description: How to update Attraccess with Docker, Portainer or Coolify, which environment variables to delete, and the special steps for 2.1 (flows) and for coming from 1.x (SQLite). -->

Updates bring bug fixes, security fixes and new features. Small, frequent updates go wrong less often than one big step a year.

```mermaid
flowchart LR
  accTitle: The steps of an update
  A[Read the notes] --> B[Make a backup]
  B --> C[Load the new version]
  C --> D[Check that it works]
```

Attraccess adapts its database by itself when the new version starts. Going back to an older version is only possible with a backup.

## Check if a new version is available

If you may manage the system settings, a banner on every page tells you about a new version. You can also look under **Settings → About**: it shows your version, the latest one and whether an update is available.

![The About section with the installed and the latest version](../../_media/app/en/settings-about.webp)

## Before Updating

1. Read the [release notes](https://github.com/Attraccess/Attraccess/releases) of all versions between yours and the new one.
2. Make a [backup](installation/backup-restore.md).
3. Choose a time when no machine is in use.
4. Check in this table whether your update needs extra steps:

| You update from                                                 | Read this first                                                                                                                                                        |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any version that sets `AUTH_SESSION_SECRET`                     | [Fewer environment variables](#fewer-environment-variables). **Every installation** has to delete some variables once.                                                 |
| balena                                                          | [Update a balena device](installation/balena-update.md)                                                                                                                |
| Any version that sets a variable with `SSL_`                    | [SSL settings now take effect](#ssl-settings-now-take-effect). Attraccess may switch between `http` and `https`, or not start.                                         |
| Any version with SAML and a stored Service Provider certificate | [SAML sign-in requests are signed only when switched on](#saml-sign-in-requests-are-signed-only-when-switched-on). Signing in may stop working.                        |
| A version before **2.1**                                        | [Flows Now Use Devices](#flows-now-use-devices). Some flows may be stopped, and all plugin nodes are removed.                                                          |
| A version **1.x**                                               | [Moving from SQLite to PostgreSQL](#moving-from-sqlite-to-postgresql). You need a database service, and plugins start empty.                                           |
| A version before the license server                             | [License server and telemetry](#license-server-and-telemetry-after-an-upgrade). It starts by itself.                                                                   |
| Attractap firmware before **2.6.0**                             | [Every reader pairs again](attractap/pairing.md#after-the-upgrade-every-reader-pairs-again). The first start deletes all readers with their names, links and settings. |
| balena with **Duplicati**                                       | [From Duplicati to the restic sidecar](#balena-from-duplicati-to-the-restic-sidecar). Attraccess does not start without the new backup settings.                       |

> [!WARNING]
> **Attraccess stops until the old variables are gone.** It now needs only `DATABASE_URL`. Keep `AUTH_SESSION_SECRET` for the first start, and read [Fewer environment variables](#fewer-environment-variables) **before** you update.

> [!WARNING]
> **Updating to 2.1 can stop flows that switch or bill machines.** Such a machine is then no longer switched off or billed by Attraccess until you repair the flow. Make a backup of the database first: without it there is no way back.

> [!WARNING]
> **Do you set a variable that starts with `SSL_`?** Attraccess may switch between `http` and `https`, or not start. Read [SSL settings now take effect](#ssl-settings-now-take-effect) **before** you update.

## Docker Compose

In the folder with your `docker-compose.yml`:

```bash
# Load the new version
docker compose pull

# Start it
docker compose up -d
```

Then check:

1. `docker compose logs -f attraccess` shows no errors.
2. Sign in, start and end a session on one machine.
3. Under **Settings → Plugins**, update the plugins.

**With the Matter plugin:** update the sidecar before the plugin. The commands above do that. Until both match, the Matter page shows `incompatible`, and Attraccess keeps running. If [plugins update by themselves](plugins/installing-plugins.md#automatic-updates), the plugin may be faster; load the sidecar first or set the **Plugin automatic update policy** of the Matter plugin to **Off** ([settings for a single plugin](plugins/installing-plugins.md#settings-for-a-single-plugin)). More: [Matter: upgrades and version skew](plugins/matter/operator.md#upgrades-and-version-skew).

## Companion PCs

The [Companion app](devices/companion.md#updates-of-the-app) on your PCs installs the version that comes with your server by itself, once the PC is unlocked. Its updates carry the signature of the Attraccess project. Updates from a server that you build yourself are not installed automatically: install the app on those PCs by hand. A Mac that was set up from a DMG file needs one installation by hand. On Linux, check after the update from 1.8 to 1.9 that the app is running, and start it by hand if it is not: until then Attraccess cannot lock that PC.

[Companion for iPad](devices/companion-ipad.md#_1-build-and-install-the-app) never updates itself: build, sign and install its new versions by hand.

## Portainer

1. Open **Stacks** → `attraccess` → **Editor**.
2. Click **Update the stack**.
3. Switch on **Re-pull image and redeploy** and confirm.

## Coolify

Open the resource and redeploy it with the newest images. If the [compose file](https://github.com/Attraccess/Attraccess/blob/main/coolify.docker-compose.yml) has changed, copy the new one first and add your own changes again.

## Plain Docker

```bash
# Stop and remove the running container (data volumes are preserved)
docker stop attraccess && docker rm attraccess

# Load the new version
docker pull ghcr.io/attraccess/attraccess:latest

# Create the container again with the same volumes and variables you used before
docker run -d --name attraccess ... ghcr.io/attraccess/attraccess:latest
```

Coming from 1.x, you also need a [PostgreSQL service](#moving-from-sqlite-to-postgresql) and `DATABASE_URL`.

## Pinning a specific version

`latest` always means the newest release. To stay on one version, write it into your `docker-compose.yml`, for example `v2.0.3`:

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:v2.0.3
```

Then run `docker compose up -d`.

## Troubleshooting

1. Read the log: `docker compose logs -f attraccess`. The last lines name the cause.
2. If you need the old version back, restore the [backup](installation/backup-restore.md) from before the update **and** start the old version. An old version cannot open a database that a new one has changed.
3. Tell us about the problem on [GitHub](https://github.com/Attraccess/Attraccess/issues).

## Fewer environment variables

There are now fewer settings to fill in: Attraccess needs only `DATABASE_URL`. It creates its own [main secret](settings/security.md#main-secret) and keeps it in the storage directory, in the folder `secrets`. The address, sign-in and proxy options and upload limits are settings in the browser. [Moved to Settings](installation/environment-variables.md#moved-to-settings) lists where each value is now.

These variables are gone: `AUTH_SESSION_SECRET`, `ATTRACCESS_URL`, `ATTRACCESS_PUBLIC_INTERNET_URL`, `ATTRACCESS_FRONTEND_URL`, `ATTRACCESS_TRUSTED_ORIGINS`, `TRUST_PROXY`, `SESSION_COOKIE_MAX_AGE`, `MAX_FILE_SIZE_BYTES`, `CACHE_MAX_AGE_DAYS` and `MCP_OAUTH_CLIENTS`.

**Every existing installation has to be edited once.** The update takes two starts: the first one still reads the old variables and moves their values, the second one runs without them.

> [!WARNING]
>
> - **Do not delete `AUTH_SESSION_SECRET` before the first start with the new version.** Your stored passwords and keys are encrypted with it.
> - An installation that follows the tag `latest` stops after the image is pulled, until you have deleted the lines. If your images are updated automatically, [pin the version](#pinning-a-specific-version) until you have time for this.
> - **Every Coolify installation is affected**, also when you never changed a variable: the Compose file sets some of them.
> - On a balena device, follow [Update a balena device](installation/balena-update.md) instead.

### What everyone has to do again

The update keeps users, resources, bookings, readers, cards and plugins. These are lost on purpose, because they were tied to the old secret:

- Everyone is signed out and has to sign in again.
- API tokens and connected MCP clients: create the tokens again and connect the clients again.
- Two-factor recovery codes: users create new ones in their account. The authenticator app itself keeps working.
- Links in e-mails to reset a password or confirm an address that nobody has opened yet: request them again.

### Update in two starts

1. **Back up the database and the storage directory**, both from the same time, see [Backup & Restore](installation/backup-restore.md). Write down the value of `AUTH_SESSION_SECRET` too.
2. **Leave all variables as they are**, get the new version and start it. Attraccess checks the old secret, encrypts everything with the new main secret in one step and copies the values of the other variables to Settings. If anything is wrong, it changes nothing and says what to do. An address that is already in Settings stays; a different one from the variables becomes an [approved website](settings/security.md#approved-websites).
3. **Attraccess then stops with one message** that names every old variable that is still set:

   ```text
   Attraccess does not start while these environment variables are set: AUTH_SESSION_SECRET, ATTRACCESS_URL.
   Your data is ready for this version: …
   It is safe to delete them now. Remove them from your compose file, .env file or hosting panel, then start again.
   ```

   The container restarts and repeats the message until the variables are gone. That is harmless.

4. **Delete these variables** (see [Where to delete them](#where-to-delete-them)) and start again. A variable without a value counts as deleted.
5. Sign in and check **Settings → General** and **Settings → Security**. If the log of the first start said that a value was invalid and was not copied, enter it there.
6. **Make a new backup** of the database and the storage directory. From now on the storage directory holds the main secret: a backup of the database alone is not enough.

If you run several API instances, stop all of them before the update, give them the same storage directory and start one first. See [Several API instances](installation/backup-restore.md#several-api-instances).

### Where to delete them

- **Docker Compose:** in `docker-compose.yml`, the lines under `environment:` of the `attraccess` service, and the same names in `.env`. Then run `docker compose up -d`.
- **Plain Docker:** leave out the `-e` options, and delete the lines from the file you pass with `--env-file`. Create the container again with the same volumes.
- **Portainer:** open **Stacks** → your stack → **Editor**, delete the lines, delete the names under **Environment variables** too, and click **Update the stack**.
- **Coolify:**
  1. Before you deploy the new version, open **Environment Variables** of the resource and copy the value of `SERVICE_BASE64_64_AUTHSESSION`. This is your `AUTH_SESSION_SECRET`.
  2. If Coolify loads the Compose file from the Git repository, the new file no longer passes the old secret. Add a variable `AUTH_SESSION_SECRET` with the copied value for the first start. If you pasted the Compose file into Coolify, keep its lines for the first start.
  3. Deploy, and wait for the message from step 3 above.
  4. Delete `AUTH_SESSION_SECRET`, `ATTRACCESS_URL` and `ATTRACCESS_PUBLIC_INTERNET_URL` from a pasted Compose file **and** from **Environment Variables**: Coolify passes everything listed there to the container. Keep the line `SERVICE_FQDN_ATTRACCESS_3000`, it connects your domain. Deploy again.
- **Own server or source installation:** in the `.env` file, the service unit or wherever you set the variables.
- **balena:** see [Update a balena device](installation/balena-update.md).

### If the first start stops with another message

Nothing was changed in these cases. Fix the cause and start again.

| Message                                                                                              | What to do                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `… holds data encrypted with AUTH_SESSION_SECRET, which is not set`                                  | Set `AUTH_SESSION_SECRET` to the value the earlier version used, for this one start.                                                                                    |
| `AUTH_SESSION_SECRET is not the secret this database was written with, or a stored value is damaged` | Look up the value the earlier version really used, for example in your backup or in the old container. Watch for quotes and spaces.                                     |
| `AUTH_SESSION_SECRET opens the stored data, but not all of it`                                       | The message names the values that stay closed. See [Values under an earlier secret](#values-under-an-earlier-secret).                                                   |
| `These environment variables have an invalid value: …`                                               | Correct the values, or delete these variables and enter them in Settings later.                                                                                         |
| `The main secret of this installation is missing`                                                    | The storage directory is not the one of this database. Mount the right volume, or restore the storage and the database of the same backup.                              |
| `The main secret in … does not belong to this database`                                              | Restore the storage and the database of the same backup.                                                                                                                |
| `The main secret file in … is damaged`, `The main secret in … cannot be read`                        | Check the owner and the permissions of the file `secrets/main-secret`, or restore the storage and the database of the same backup. Do not delete the file.              |
| `previous-secrets.json in … cannot be read`                                                          | Correct the file: it has to be valid JSON, and the user Attraccess runs as (`10001` in the Docker image) has to be allowed to read it.                                  |
| `The main secret cannot be stored in …`                                                              | Make the storage directory, or the folder in `MAIN_SECRET_DIR`, writable for the user the message names (`10001` in the Docker image): `chown -R 10001:10001 <folder>`. |
| `This database has no main secret yet`                                                               | This instance runs with `SKIP_DATABASE_MIGRATIONS`. Start the instance that runs the migrations first.                                                                  |

If the message from step 3 says `Some stored values cannot be read`, an earlier version wrote to the database after the update, or a value is damaged. Values the current `AUTH_SESSION_SECRET` opens were moved. For the named ones, set the `AUTH_SESSION_SECRET` that earlier version used and start once more before you delete the variables. If you do not know it, delete the variables and enter these credentials again once Attraccess runs.

A **new** installation that sets one of the old variables stops with the message from step 3 too. Delete the variable and start again.

#### Values under an earlier secret

If `AUTH_SESSION_SECRET` was changed at some time without converting the data, some stored credentials still belong to the value before. The earlier version could not use them either. The same message appears when a stored value is damaged, or when a text such as a name happens to look like an encrypted value (`v1.` and many letters). Choose one way:

- **Enter them again.** Start the earlier version, open the places the message names, enter the credentials once more or delete them, change a name that only looks encrypted, and update again.
- **Give Attraccess the earlier secret too**, if you still know it. With Attraccess stopped, store it in the storage directory, then start again with `AUTH_SESSION_SECRET` as before:

  ```bash
  docker compose run --rm --no-deps -T --entrypoint sh attraccess -c \
    'umask 077 && mkdir -p /app/storage/secrets && cat > /app/storage/secrets/previous-secrets.json \
     && chown -R 10001:10001 /app/storage/secrets' <<'EOF'
  [{ "kind": "session-secret", "secret": "THE-EARLIER-SECRET" }]
  EOF
  ```

  Write a `"` in the secret as `\"` and a `\` as `\\`.

### Return to the version before

Stop Attraccess, restore the database **and** the storage directory from the backup you made before the update, set the old variables again and start the previous version. Everything that happened since the backup is lost.

You can also restore a database backup from before the update into the new version. Attraccess then converts it again. It finds the old secret in the storage directory (`secrets/previous-secrets.json`). If that folder is missing, for example because you restored the old storage too, set `AUTH_SESSION_SECRET` once more for one start and delete it afterwards.

## SSL settings now take effect

Only if you set a variable that starts with `SSL_`. Check it before you update, and change only these. Leave the [old variables](#fewer-environment-variables) as they are for the first start:

| You have set                                                                               | What to do                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Both `SSL_KEY_FILE` and `SSL_CERT_FILE`, behind a proxy with HTTPS                         | Remove both. Otherwise the proxy no longer reaches Attraccess.                                                                                                                                                                       |
| Both, without a proxy, and you use Attractap readers                                       | Readers accept only certificates from a public authority such as Let's Encrypt. If yours is another one, remove both. Otherwise follow the steps below.                                                                              |
| Both, without a proxy and without readers                                                  | Follow the steps below. The port now answers only `https`.                                                                                                                                                                           |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES=false`, or another word for off such as `0` or `no` | This now means off, and `https` becomes `http`. Set it to `true` to keep `https`. If you want `http`, [switch it off in the right order](installation/ssl-setup.md#option-2-self-signed-certificates), otherwise you cannot sign in. |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` to a text that means neither on nor off            | Attraccess does not start. Use `true` or `false`.                                                                                                                                                                                    |
| Only one of the two files, or files and a self-signed certificate                          | Attraccess does not start. [Choose one option](installation/ssl-setup.md).                                                                                                                                                           |

If Attraccess now uses your own certificate:

1. Check that your files are [readable and complete](installation/ssl-setup.md#option-3-your-own-certificate).
2. After the update, set **Settings → General → Application URL** to the `https` address.
3. Switch your Attractap readers to SSL, [as described here](installation/ssl-setup.md#option-3-your-own-certificate).
4. If you use Prometheus, [set `scheme: https`](monitoring/prometheus-grafana.md#customising-the-bundled-configs).

## SAML sign-in requests are signed only when switched on

Only if you use [SAML](user-management/sso-saml.md) with a stored **Service Provider certificate** and **private key**. Until now these alone made Attraccess sign its sign-in requests. Now the switch **Sign AuthnRequests** decides. While an **Identity Provider logout URL** is set, requests are always signed.

If your service only accepts signed requests, turn **Sign AuthnRequests** on before you update. Otherwise nobody can sign in through it after the update.

## Flows Now Use Devices

From Attraccess 2.1 on, flows work with [devices](devices/overview.md): a Shelly, a Matter lock, a Companion PC, or a device you define yourself, an [HTTP device](devices/http-devices.md) or an [MQTT device](devices/mqtt-devices.md). Six [device nodes](flows/device-nodes.md) replace the MQTT, HTTP and Companion nodes and the nodes of plugins. The first start of 2.1 converts all flows once. It also converts flows that come from a 1.x installation.

```mermaid
flowchart TD
  accTitle: What happens to a flow during the update to 2.1
  A[Your flow] --> B{Can it be converted with certainty?}
  B -->|Yes| C[It runs on with devices]
  B -->|No| D[It is stopped until you repair it]
  A -.->|nodes of plugins| E[Removed, build them again]
```

### Before the update

1. **Back up the database**, see [Backup & Restore](installation/backup-restore.md), and check that the backup is complete. Going back to the old version is only possible with this backup.
2. **Write down every plugin node**, or take screenshots: the device, what it does, limits, and what it is connected to. These nodes are gone after the update, and their settings with them. Export the flows too, as a record to look things up in.
3. **End all sessions and make the machines safe.** Attraccess does not switch anything during the update: a machine that is on stays on, and the flow that would switch it off may be stopped.
4. Update the plugins together with Attraccess. Versions of the Shelly, Matter and WAGO plugins for 2.0 offer no devices. Ask the makers of other plugins for a version that does.
5. Leave `AUTH_SESSION_SECRET` in place for the first start, see [Fewer environment variables](#fewer-environment-variables). Without it, the start fails and nothing is changed.

### What the update does

- **MQTT and HTTP nodes** become actions and events of HTTP devices and MQTT devices: one HTTP device for every resource or global flow with HTTP nodes and one MQTT device for every MQTT server its nodes use. The actions have names such as "Publish ON to workshop/laser/power". You can rename everything later on the page **All devices**.
- **Online messages of Zigbee2MQTT, Tasmota and Shelly** (`zigbee2mqtt/<name>/availability`, `tele/<name>/LWT`, `<name>/online`) become the **online report** of the device: the device itself then shows whether it is reachable. A flow that only sets the health of a resource from such a message starts with **Device health changed** instead. Identifiers and reasons stay as they are. The update also recognises names of your own if a flow uses other topics of the same device, such as `<name>/command/switch:0`. If it is not sure, the message becomes an event like any other.
- **Companion nodes** point to the same PC as before.
- **Login data** in HTTP nodes moves, encrypted, to the connection of the device and is no longer shown. This covers the headers `Authorization`, `Proxy-Authorization` and `Cookie`, headers whose name contains `token`, `key`, `secret` or `auth`, and `user:password@` in an address. **Passwords in a query string (`?token=…`) stay visible.** Move them to a header. The same goes for the password in `user:password@` when the user name is an expression such as `{{variables.flow.user}}`. So does a login inside an expression, for example `{{#if day}}secret{{/if}}` in a header: it becomes a setting of the node.
- **Names in templates** are changed along with the nodes: `{{payload.value}}` after an MQTT message becomes `{{device.data.payload.value}}`. If a flow needs two results at once, the second one is called `device2`.
- Positions, connections, names and the switched-on state of a flow stay as they were.
- **Plugin nodes** (every node whose type starts with `plugin.`) are removed with their connections. **What came after them no longer runs.**

Everything happens in one step. If anything goes wrong, nothing is changed and the start fails with a message.

### Flows that are stopped

The update only converts a flow when it then does **exactly** what it did before. It stops the others. Typical reasons:

- A name in a template can come from two different nodes, depending on the path the run took.
- A template uses all data at once, for example `{{json this}}`, or builds names while it runs.
- A template is broken or uses an unknown function.
- The MQTT server or the PC of a node no longer exists, or a setting is missing or invalid.
- A node that adds billing items comes after an HTTP request or a waiting MQTT node. The answer could have set the quantity or the reference of the item, and the update cannot tell. When you repair the flow, keep the fixed values of the node, or set them from the answer with **Set payload**.

> [!WARNING]
> **A stopped flow does nothing at all**: no trigger, no button, no metering. If it switched a machine on at the start of a session, the machine stays off. If it switched the machine **off** at the end, **the machine stays on**. Sessions on a billed meter may not start, or their charge stays open. Flows that send to a stopped flow fail at that point. Other flows go on as usual.

The old flow is kept, encrypted. You see it in these places: **Stopped** in the flow lists, **Needs attention** on the detail page of the resource, and the server log.

Open the flow to [repair it](flows/flow-editor.md#a-flow-that-is-stopped). The page lists every problem with its reason and what to do. **Fix with AI** writes a request for an AI chat such as ChatGPT or Claude. You paste the answer, check the flow on the canvas and save it. Attraccess itself sends nothing to an AI. It runs again only after you saved it.

### After the update

1. Look at the flows of every resource and at the [global flows](flows/global-flows.md). Repair everything that is **Stopped**.
2. Build the plugin nodes again with [device nodes](flows/device-nodes.md). Use your notes. The pages for [Shelly](plugins/shelly/overview.md#shelly-devices-in-flows), [Matter](plugins/matter/flow-node.md) and [WAGO](plugins/wago/cc100-runtime.md#controllers-in-flows) list what each device offers. Meters that were read through a plugin node need this too: see [Bill a session from the counter of a device](flows/energy-metering.md#bill-a-session-from-the-counter-of-a-device).
3. **Test every machine**: start a session, end it, and check that it switches and bills as expected. Test doors and locks too.
4. Export the flows again if you keep files as a backup. Old files are rejected, but the editor then opens the same repair page for the file.

The log of the first start names every flow that was changed. A flow without a line is as it was. Look for `DevicesInCore`:

```text
Flow "Laser power" (ID 12, resource "Laser cutter") was converted to devices
Flow "Door" (ID 15, resource "Workshop") could not be converted and is stopped until it is repaired (8c1f…: ambiguous_name)
Flow "Extraction" (ID 18, resource "Table saw") changed: 2 plugin node(s) were removed (plugin.shelly.control)
```

### What is slightly different

Converted flows do what they did before, with these exceptions:

- **After a failed HTTP request with Log and continue**, the old names now mean the answer of the failed request, which is empty. Before, they could still hold the values from before the request.
- **Session of the flow:** after an HTTP answer or a received MQTT message, the nodes for billing items and for ending a session use the session that started the flow. Before, they used the newest session of the resource, or the one a field of the same name in the answer named. On a machine for several people: if the session that started the flow has already ended, **End active session** now fails instead of ending another one.
- **Repeated online messages:** a flow that now starts with **Device health changed** starts when the device goes online or offline, and once after a start of Attraccess. The same message again, for example after the MQTT server was away, no longer starts it. The health of the resource is the same, unless another flow changed it under the same identifier in the meantime.
- **Online messages with other content:** a message that is neither the word for online nor the one for offline, such as an empty one, no longer changes the health of the resource. Before, such a flow took everything except "online" as offline.
- **Switching on a converted online flow:** the flow sets the health at the next change of the device or the next start of Attraccess. Before, it did so at once if the MQTT server had kept the last message.
- **Health:** when an HTTP answer contains a field `health`, it no longer overrides what a node **Set health state** later in the flow sets. The log names these nodes. If you relied on it, decide with an **If** node on `device.data.health.status` and use two **Set health state** nodes.
- `{{#each this}}` over an answer no longer runs over `resource` too.
- An answer that is a text or a list, followed by **Set payload**, now has an effect. Before, it was lost.
- Fields of an answer whose name contains a dot, such as `ENERGY.Power` or `1-0:1.8.0`, are now found at every depth by **If**, **Set payload** and **Get variables**. Before, only those at the top of the answer were. In templates, write such names in brackets: `{{device.data.[ENERGY.Power]}}`.
- The texts of error messages are different. Change flows that compare such a text.

Nodes that were saved before there was a setting **On failure** still end their branch when they fail.

### Going back

There is no way to undo the conversion. To return to the old version, stop Attraccess, restore the **database backup from before the update** and start the old version. Everything that happened since the backup is then lost, also sessions and bookings.

## Moving from SQLite to PostgreSQL

Attraccess 1.x kept its data in the file `attraccess.sqlite` in the storage folder. From 2.0 on it uses PostgreSQL. The first start copies your data by itself.

```mermaid
flowchart TD
  accTitle: The first start after coming from 1.x
  A[Old version stopped, backup made] --> B[Empty PostgreSQL ready]
  B --> C[First start of the new version]
  C --> D{Everything copied?}
  D -->|Yes| E[The SQLite file moves to sqlite-backup]
  D -->|No| F[Nothing is copied, the start stops with a message]
  F -->|Fix the cause| C
```

### Before you upgrade

1. **Stop the old version**, meaning every container that uses the storage volume. A 1.x that keeps running would write into a file that has already been copied.
2. **Make a [backup](installation/backup-restore.md) of the storage volume.** The first start changes the SQLite file, so this backup is the only untouched copy.
3. **Add a PostgreSQL service** and set `DATABASE_URL` to an **empty** database. Our files for [Docker Compose](installation/docker-compose.md), [Portainer](installation/portainer.md), Coolify and balena already contain one. With a bare `docker run`, start PostgreSQL yourself **before** you load the new image.
4. **Check the disk space.** The old file stays next to the new database.
5. **Check that Attraccess may write** to the storage folder and the SQLite file. A read-only file can stop the start (`attempt to write a readonly database`).
6. **Write down how your plugins are set up.** [Their data is not moved](#plugin-data-is-not-moved).
7. **On balena:** first set up the [new backups](#balena-from-duplicati-to-the-restic-sidecar), then update to **2.0.3**, which copies the data. A newer version stops on a device that still uses SQLite.

Leave `AUTH_SESSION_SECRET` and the other variables of the old version in place for the first start. Attraccess needs the old secret to read the copied data and tells you afterwards [which variables to delete](#fewer-environment-variables). The file in `sqlite-backup` still uses the old secret, so keep that value as long as you keep the file.

Then load the new version as described above. Do not set `DATABASE_TYPE=sqlite`; Attraccess then refuses to start.

### What happens on the first start

1. Attraccess waits for PostgreSQL and creates the tables.
2. It looks for `<STORAGE_ROOT>/attraccess.sqlite`, brings the file up to date and copies everything **in one step**: all or nothing. IDs, times, amounts and balances stay exactly the same.
3. It moves the SQLite file away and starts as usual.

This takes longer than usual if you have a lot of data.

> [!WARNING]
> The copy runs **only once**. If the first start does not find the file, for example because the volume is missing or `STORAGE_ROOT` is different, you get an empty installation, and the log says `No SQLite file at <file>: nothing to import.` Then empty the PostgreSQL database, correct the cause and start again.

### Log lines to look for

Watch the start with `docker compose logs -f attraccess`:

```text
Importing the SQLite database <file> into PostgreSQL...
Brought the SQLite file to the last SQLite migration (N migration(s) applied).
Copied <rows> rows into PostgreSQL (committed).
SQLite import complete: <rows> rows in <n> tables; the SQLite file is at <path>.
  <table>: <rows>
Not imported (plugin data and other tables PostgreSQL has no table for): ...
```

After that, there is one line per table.

### Where the SQLite file goes

After a successful copy, the SQLite file is in `<STORAGE_ROOT>/sqlite-backup/`. If a file with this name is already there, the new one gets the time in its name, for example `attraccess-20261121T093000123Z.sqlite`.

Attraccess never deletes it. Delete it yourself once everything works and you have a PostgreSQL backup.

> [!NOTE]
> This file has been changed by the update. To go back to 1.x, use the backup you made before.

### Plugin data is not moved

Only the data of Attraccess itself is copied. Plugins start empty: install their versions for 2.0 and set them up again. Versions for 1.x don't load; see [Upgrading to Attraccess 2.0](plugins/installing-plugins.md#upgrading-to-attraccess-20). The old plugin data stays in the SQLite file and in your backup.

### Failure and retry

If the copy fails, nothing has been copied, the SQLite file stays where it is, and Attraccess stops with a message. Correct the cause and start again; the next start repeats the copy.

| What you see                                                        | What to do                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A message that names a table and a row                              | This row cannot be stored. Correct or delete it in `attraccess.sqlite` with the tool `sqlite3`, on a copy first. Or send us the message on GitHub. Other values of the row are never shown.                                                                                                          |
| PostgreSQL already contains users, and the SQLite file is there     | Nothing was changed. **If PostgreSQL holds your data**, move the SQLite file to `<STORAGE_ROOT>/sqlite-backup/`. That is the case when the log of an earlier start says `Copied <rows> rows into PostgreSQL (committed).` **If not**, empty the PostgreSQL database (delete it and create it again). |
| "Waiting for another instance to finish the database migrations..." | Two instances started at once. Wait; one of them does the work.                                                                                                                                                                                                                                      |
| A warning that the file could not be moved                          | Your data is already in PostgreSQL, and Attraccess runs. Move or delete `attraccess.sqlite` and its `-wal`, `-shm` and `-journal` files yourself.                                                                                                                                                    |

### balena: from Duplicati to the restic sidecar

Older balena releases made backups with Duplicati. The new one uses the service `backup` (restic), which you set up with variables. The update **removes Duplicati with its jobs and settings**, and **Attraccess waits until the new backup settings are there**. So keep this order:

```mermaid
flowchart TD
  accTitle: The order of the switch from Duplicati to restic
  A[1 Read the Duplicati settings] --> B[2 Set the new variables]
  B --> C[3 Last Duplicati backup]
  C --> D[4 Update the device]
  D --> E[5 Check the new backup]
```

**1. Read the Duplicati settings, still on the old release.** Open Duplicati as before (port `8200` of the service `duplicati`, usually through a proxy host). For each backup job, choose **Export**, then **As command line**, and tick **Export passwords**. Keep the result in a password manager. Also note the schedule from the job's schedule page; it is not in the export.

The first line of each pair is from the Duplicati export, the second is your new variable:

```text
S3 storage
  s3://<bucket>/<folder>?s3-server-name=<server>&…
  BACKUP_REPOSITORY=s3:https://<server>/<bucket>/<new folder>

S3 storage with use-ssl=false
  s3://<bucket>/<folder>?s3-server-name=<server>&use-ssl=false&…
  BACKUP_REPOSITORY=s3:http://<server>/<bucket>/<new folder>

Amazon S3
  s3://<bucket>/<folder>?…
  BACKUP_REPOSITORY=s3:s3.amazonaws.com/<bucket>/<new folder>

Backblaze B2
  b2://<bucket>/<folder>?auth-username=<key id>&auth-password=…
  BACKUP_REPOSITORY=b2:<bucket>:<new folder>
```

The other values:

| In the Duplicati export                                            | New variable                                                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `auth-username` or `aws-access-key-id` with an `s3://` address     | `AWS_ACCESS_KEY_ID`                                                                                        |
| `auth-password` or `aws-secret-access-key` with an `s3://` address | `AWS_SECRET_ACCESS_KEY`                                                                                    |
| `s3-location-constraint` (region), if set                          | `AWS_DEFAULT_REGION`                                                                                       |
| `auth-username` or `b2-accountid` with a `b2://` address           | `B2_ACCOUNT_ID`                                                                                            |
| `auth-password` or `b2-applicationkey` with a `b2://` address      | `B2_ACCOUNT_KEY`                                                                                           |
| `--passphrase`                                                     | Cannot be reused. Choose a new `BACKUP_PASSWORD`, and **keep the old passphrase** to read the old backups. |
| Schedule, e.g. daily at 03:00                                      | `BACKUP_SCHEDULE`, a cron expression with 5 fields (`0 3 * * *` is the default)                            |
| `--retention-policy`, e.g. "smart" = `1W:1D,4W:1W,12M:1M`          | `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` (for "smart": `7`, `4`, `12`)             |

Use a **new folder** for the new backups; the two formats must not mix. The new service saves the same volumes as the shipped Duplicati, plus the PostgreSQL database. Other folders you had added yourself are not included. For other targets (SFTP, WebDAV, …) see the [restic documentation](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) and check before the update that the device can reach them.

**2. Set the new variables, still on the old release.** Set `BACKUP_REPOSITORY`, `BACKUP_PASSWORD`, the sign-in values and, if you want, `BACKUP_SCHEDULE` and `BACKUP_KEEP_*` as **device** variables, not as fleet variables ([why](installation/backup-restore.md#balena-restic-sidecar)). balena then restarts the services once; that does no harm. If the device has to run without backups for now, set `BACKUP_DISABLED=true` instead.

**3. Make a last Duplicati backup.** When balena has applied the variables, stop the service `attraccess` in the balena dashboard. Stopping it before step 2 is not enough, because applying the variables can start it again. Then run the job with **Start** in Duplicati and wait until it succeeds. This backup holds the untouched `attraccess.sqlite`. Leave `attraccess` stopped until the update.

**4. Update the device to version 2.0.3** and let it start once: this version copies the SQLite file. A newer release stops on a device that still uses SQLite. Update to the newest release afterwards, as described in [Update a balena device](installation/balena-update.md).

**5. Check the new backup.** The log of the service `backup` shows `backups enabled: schedule …`, and Attraccess starts. Attraccess checks only that the settings are valid, not that the target works. So make a first backup right away and list it:

```bash
balena-engine exec -it <backup container> attraccess-backup backup
balena-engine exec -it <backup container> attraccess-backup snapshots
```

- If `attraccess` logs `waiting for the backup service`, the log of `backup` names the missing or invalid setting. Correct it; the rest happens by itself.
- If the backup ends with `BACKUP FAILED`, the lines before it name the cause: the address, the sign-in, or a wrong password for an existing repository. The alert [`BackupFailed`](monitoring/prometheus-grafana.md#backup-alerts) stays on until a backup succeeds.

**6. Keep the old Duplicati backups** until the new ones reach back far enough. To restore an old one, install Duplicati anywhere, open **Restores**, choose **Direct restore from backup files**, and enter the address and passphrase from step 1. Delete the Duplicati folder only after that.

If the device was already updated without step 1, the Duplicati settings are gone. Take the address and the sign-in from your storage provider.

## License server and telemetry after an upgrade

From the version with the [license server](installation/license-server.md) on, Attraccess connects to `https://license.attraccess.com` by itself. The connection is for the license, and Attraccess also sends one report a day with counts. The report is stored with the address of your installation, so it is not anonymous; see [Privacy / GDPR](installation/license-server.md#privacy-gdpr).

If you don't want that, add one of these lines to your configuration **before** the update:

```bash
# No contact at all
LICENSE_SERVER_ENABLED=false
# Or: only no daily report
TELEMETRY_ENABLED=false
```

Do you have a paid license? Then contact us before you switch the license server off: [contact@attraccess.com](mailto:contact@attraccess.com).

## See Also

- [Backup & Restore](installation/backup-restore.md)
- [Common Issues](faq/common-issues.md)
