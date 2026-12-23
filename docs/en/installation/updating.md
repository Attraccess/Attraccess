# Updating

<!-- llms-description: How to update Attraccess with Docker, Portainer or Coolify, which environment variables to delete, what 2.1 changes in flows, and how to move from SQLite to PostgreSQL. -->

How to update Attraccess to the latest version.

## Check if a new version is available

If you have the **Manage System Configuration** permission, Attraccess shows a banner at the top of every page when a newer release is available on GitHub. The banner links to:

- The full release notes for the new version
- This updating guide

You can also check manually at any time by comparing your running version (shown at `GET /api/version`) against the [GitHub releases page](https://github.com/Attraccess/Attraccess/releases).

## Before Updating

> [!TIP]
> Create a [backup](installation/backup-restore.md) of your data before each update.

Check the [release notes](https://github.com/Attraccess/Attraccess/releases) for breaking changes before updating.

> [!WARNING]
> **Updating to Attraccess 2.1 changes your flows. Make a [backup of the database](installation/backup-restore.md) first: without it there is no way back.**
>
> - MQTT, HTTP and Companion nodes are converted to [devices](devices/overview.md) automatically.
> - **A flow that cannot be converted with certainty is stopped. Nothing in it runs until you repair it.** A machine that such a flow switches on, switches off or bills is then no longer switched or billed by Attraccess.
> - **All flow nodes of plugins are removed**: Shelly, Matter, WAGO and those of other providers. You have to build them again.
> - Flow files exported before 2.1 can no longer be imported.
>
> Plan time for this, when no machine is in use. Read [Flows Now Use Devices](#flows-now-use-devices) **before** you update.

> [!WARNING]
> **Every installation has to delete some environment variables once.** Attraccess now needs only `DATABASE_URL` and stops until the old variables are gone. Keep `AUTH_SESSION_SECRET` for the first start. Read [Fewer environment variables](#fewer-environment-variables) **before** you update.

> [!WARNING]
> **Attractap readers pair again after the release that removes token sign-in (Attractap firmware 2.6.0).**
> Its first start deletes every reader record, together with reader names, resource links, per-reader
> settings and the card writer's reader choice. Every reader has to be paired again. Readers that still
> sign in with a token update over the air first and then show their pairing code. See [After the upgrade: every reader pairs again](attractap/pairing.md#after-the-upgrade-every-reader-pairs-again).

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

## Flows Now Use Devices

From Attraccess 2.1 on, flows work with [devices](devices/overview.md): a Shelly, a Matter lock, a Companion PC, or a device you define yourself, an [HTTP device](devices/http-devices.md) or an [MQTT device](devices/mqtt-devices.md). Six [device nodes](flows/device-nodes.md) replace the MQTT, HTTP and Companion nodes and the nodes of plugins. The first start of 2.1 converts all flows once. It also converts flows that come from a 1.x installation.

### Before the update

1. **Back up the database**, see [Backup & Restore](installation/backup-restore.md), and check that the backup is complete. Going back to the old version is only possible with this backup.
2. **Write down every plugin node**, or take screenshots: the device, what it does, limits, and what it is connected to. These nodes are gone after the update, and their settings with them. Export the flows too, as a record to look things up in.
3. **End all sessions and make the machines safe.** Attraccess does not switch anything during the update: a machine that is on stays on, and the flow that would switch it off may be stopped.
4. Update the plugins together with Attraccess. Versions of the Shelly, Matter and WAGO plugins for 2.0 offer no devices. Ask the makers of other plugins for a version that does.
5. Leave `AUTH_SESSION_SECRET` in place for the first start, see [Fewer environment variables](#fewer-environment-variables). Without it the start fails and nothing is changed.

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

Attraccess now runs on PostgreSQL only. This is a breaking change and ships in a major release. Installations of earlier releases that stored their data in `<STORAGE_ROOT>/attraccess.sqlite` move their data automatically on the first start.

### Before you upgrade

1. **Stop the old instance** (every container that uses the storage volume) and create a [backup](installation/backup-restore.md) of the storage volume (it contains `attraccess.sqlite`). The first start migrates the SQLite file in place, so this backup is the only untouched copy of it. A 1.x instance that keeps running would write into a file that has already been copied.
2. **Add a PostgreSQL service** and point `DATABASE_URL` at an **empty** database. The shipped Compose files (Docker Compose, Portainer, Coolify, balena) already contain one (`postgres:18.7-alpine`, not part of the Attraccess image); see [Docker Compose](installation/docker-compose.md) and [Portainer](installation/portainer.md). If you started Attraccess with a bare `docker run`, you must start a PostgreSQL container and set `DATABASE_URL` **before** you pull the new image, because the new version does not start without it.
3. Plan for disk space: the old SQLite file stays on disk after the import (see below), next to the new PostgreSQL data. The storage folder and the SQLite file must be writable by the Attraccess container, because the file is migrated in place and then moved. If the file still needs SQLite migrations, a read-only file stops the start before anything is imported (`attempt to write a readonly database`); otherwise the import finishes and only the move fails (see [Failure and retry](#failure-and-retry)).
4. Write down how your plugins are configured. Plugin data is not moved (see [Plugin data is not moved](#plugin-data-is-not-moved)).
5. **balena:** the update removes Duplicati together with its backup jobs, and Attraccess no longer starts until the new [restic sidecar](installation/backup-restore.md#balena-restic-sidecar) is set up. Copy the Duplicati settings and set the new variables **before** you update, as described in [balena: from Duplicati to the restic sidecar](#balena-from-duplicati-to-the-restic-sidecar).

Leave `AUTH_SESSION_SECRET` and the other variables of the old version in place for the first start. Attraccess needs the old secret to read the imported data, and tells you afterwards which variables to delete: see [Fewer environment variables](#fewer-environment-variables). The file in `sqlite-backup` still uses the old secret, so keep that value as long as you keep the file.

Do not set `DATABASE_TYPE=sqlite`: the start fails with a message that links to this page.

### balena: from Duplicati to the restic sidecar

Earlier balena releases backed up with Duplicati, which you set up in its web interface. The new release has no Duplicati: the update removes the service, its backup jobs and the settings you entered there. The new `backup` service (restic) takes its place and is set up with device variables. It **refuses to start without its settings, and Attraccess waits for it**: a device without backups does not go unnoticed. Read the Duplicati settings while Duplicati still runs, and set the new variables before the update.

**1. Read the Duplicati settings (old release, before the update).** Open the Duplicati web interface as before (port `8200` of the `duplicati` service, usually through a proxy host in Nginx Proxy Manager). For each backup job, choose **Export**, then **As command line**, and tick **Export passwords**. Keep the result in a password manager. The command holds the target URL with its options, `--passphrase` and `--retention-policy`; the schedule is not part of it, so also note it from the job's schedule page. Use them like this (value in the Duplicati export → setting of the sidecar):

- Target URL `s3://<bucket>/<folder>?s3-server-name=<server>&…` → `BACKUP_REPOSITORY=s3:https://<server>/<bucket>/<new folder>` (with `use-ssl=false`: `s3:http://…`; Amazon S3: `s3:s3.amazonaws.com/<bucket>/<new folder>`)
- `auth-username` (or `aws-access-key-id`) → `AWS_ACCESS_KEY_ID`
- `auth-password` (or `aws-secret-access-key`) → `AWS_SECRET_ACCESS_KEY`
- `s3-location-constraint` (region), if set → `AWS_DEFAULT_REGION`
- Target URL `b2://<bucket>/<folder>?auth-username=<key id>&auth-password=…` (or `b2-accountid`, `b2-applicationkey`) → `BACKUP_REPOSITORY=b2:<bucket>:<new folder>`, `B2_ACCOUNT_ID=<key id>`, `B2_ACCOUNT_KEY=<application key>`
- `--passphrase` → Not transferable: restic writes a new repository. Choose a new `BACKUP_PASSWORD`, and **keep the Duplicati passphrase** to read the old backups.
- Schedule page of the job (e.g. daily at 03:00; not in the export) → `BACKUP_SCHEDULE` (5-field cron, `0 3 * * *` is the default)
- `--retention-policy` (e.g. "smart" = `1W:1D,4W:1W,12M:1M`) → `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` (for "smart": `7`, `4`, `12`)

Use a **new folder** for the restic repository, not the folder of the Duplicati files: the two formats must not mix, and the old Duplicati backups stay readable next to it. The sidecar backs up the same volumes that were mounted into the shipped `duplicati` service, plus a dump of the PostgreSQL database; other folders you added to your Duplicati job are not carried over. Other Duplicati targets (SFTP, WebDAV, …) map to [restic repositories](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html); check that the sidecar can reach them before you update.

**2. Set the new variables, still on the old release.** Set `BACKUP_REPOSITORY`, `BACKUP_PASSWORD`, the credentials (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, …) and, if you need them, `BACKUP_SCHEDULE` and `BACKUP_KEEP_*` as **device** variables (not fleet variables, see [restic sidecar](installation/backup-restore.md#balena-restic-sidecar)). The `backup` service does not exist yet, so they cannot be service variables; balena restarts the running services once to apply them, which does no harm. If the device has to run without backups for now, set `BACKUP_DISABLED=true` instead: Attraccess then starts and logs a warning.

**3. Take a last Duplicati backup.** Once balena has applied the variables, stop the `attraccess` service in the balena dashboard (step 1 of [Before you upgrade](#before-you-upgrade)): stopping it before step 2 is not enough, because applying the variables can start it again. Run the job with its **Start** button on the Duplicati home page and wait until it succeeds. This backup holds the untouched `attraccess.sqlite`. Leave `attraccess` stopped until the update.

**4. Update the device to version 2.0.3** and let it start once: this version imports the SQLite file. A newer release stops on a device that still uses SQLite. Update to the newest release afterwards, as described in [Updating a balena device](installation/balena-update.md).

**5. Check the sidecar.** Its log shows `backups enabled: schedule …`, and Attraccess starts. The start only checks the settings themselves (present and valid), not that the target works, so run a first backup right away and list it:

```bash
balena-engine exec -it <backup container> attraccess-backup backup
balena-engine exec -it <backup container> attraccess-backup snapshots
```

If the `attraccess` service logs `waiting for the backup service` instead, the `backup` service log names the setting that is missing or invalid. Fix the variable; the services restart and Attraccess starts on its own. If the backup itself ends with `BACKUP FAILED`, the lines before it name the cause (address, credentials, a wrong password for an existing repository); until the next successful run the [`BackupFailed`](monitoring/prometheus-grafana.md#backup-alerts) alert fires.

**6. Keep the old Duplicati backups** until the restic snapshots reach back far enough for you. To restore one of them later, install Duplicati anywhere (for example on a laptop), open **Restores** and choose **Direct restore from backup files**, and enter the target URL and passphrase from step 1. Then delete the Duplicati folder in the bucket.

If the device was already updated without step 1, the Duplicati settings are gone with the service; take the address and the credentials of the target from your storage provider instead.

### What happens on the first start

On every start Attraccess waits for PostgreSQL and applies the pending database migrations **before** it checks the license, starts plugins, accepts HTTP requests or talks to devices. On the first start of 2.0 these are:

1. The baseline migration creates the PostgreSQL schema, equal to the last SQLite schema.
2. The import migration looks for `<STORAGE_ROOT>/attraccess.sqlite`. Without the file it does nothing (a new installation) and logs `No SQLite file at <file>: nothing to import.` Check that line if you expected an import: the import runs only once, so a first start without the file (volume not mounted, other `STORAGE_ROOT`) leaves an empty installation. With the file, it first applies the released SQLite migrations **to the file itself**, so the file is changed in place.
3. It copies every core table into PostgreSQL in **one transaction**. Identifiers and sequences are preserved (new identifiers continue after the highest one SQLite ever issued), points in time are stored as UTC (a time without offset counts as UTC), decimal values stay exact, JSON is kept, and balances are taken as they are, not applied twice. Foreign keys are checked before the commit.
4. After the commit the SQLite file is moved out of the way (see below). Later migrations, for example the global forms, then run on the imported data like on any other installation.

The import migration runs only once. Large installations take longer to start the first time.

### Where the SQLite file goes

After a successful import the SQLite file and its `-wal`, `-shm` and `-journal` files are moved to `<STORAGE_ROOT>/sqlite-backup/`. An existing file is never overwritten: if `sqlite-backup/attraccess.sqlite` already exists, the new file gets a UTC timestamp in its name, for example `attraccess-20261121T093000123Z.sqlite`.

Attraccess **keeps the file and never deletes it**. Delete it yourself once you have verified the installation and have a PostgreSQL backup. The file in `sqlite-backup/` is the migrated file, not the original: to go back to 1.x, restore the storage-volume backup you made before the upgrade.

### Plugin data is not moved

The import copies only the core tables. Tables PostgreSQL has no table for, which are the tables of plugins, their `plugin_migrations_*` tables and the plugin storage bookkeeping, are not copied. Their names are logged once as a warning that also names the backup file.

Plugins therefore start with empty storage on PostgreSQL. Install their 2.0 builds as usual and set them up again; plugins built for 1.x do not load on 2.0 (see [Upgrading to Attraccess 2.0](plugins/installing-plugins.md#upgrading-to-attraccess-20)). The old plugin data stays in the backup file (and in your pre-upgrade backup).

### Failure and retry

If the import fails before the commit, nothing is imported, the SQLite file stays where it is, and the API stops with an error. A row that cannot be stored (an invalid point in time, a broken foreign key, a violated constraint) fails the whole import; the message names the table, the row (by its key) and the column or constraint; a broken foreign key names the constraint and up to five offending keys. Other values of the row are never shown. Correct or delete the row in `attraccess.sqlite` (for example with the `sqlite3` tool, on a copy first) or report the message on GitHub, then start again: the next start retries the import. The file may already be at the last SQLite schema by then, which is harmless. Each migration runs in its own transaction, so the baseline stays applied; the import empties the baseline's seed rows before it copies.

- **PostgreSQL already holds users and the SQLite file exists.** The start fails with an error that names the file, and nothing is changed. Either empty the PostgreSQL database (drop and recreate the database or its schema) and start again, or, if PostgreSQL already holds your data, move the SQLite file out of the storage folder. This also happens when an earlier start imported the file but stopped before moving it (the log then shows `Copied <rows> rows into PostgreSQL (committed).`): PostgreSQL holds your data, so move the file to `<STORAGE_ROOT>/sqlite-backup/`.
- **Two instances start at once.** The migrations run under a PostgreSQL advisory lock: one instance runs them, the other logs `Waiting for another instance to finish the database migrations...`, waits and then finds nothing left to do.
- **Moving the file fails after the commit** (for example because a file named `sqlite-backup` is in the way). Attraccess logs a warning and starts anyway: the data is already in PostgreSQL and the import counts as done, so it never runs again. Move or delete `attraccess.sqlite` (and its `-wal`, `-shm` and `-journal` files) yourself.

### Log lines to look for

Follow the start with `docker compose logs -f attraccess`. The import logs under `SqliteImport`:

```text
Importing the SQLite database <file> into PostgreSQL...
Brought the SQLite file to the last SQLite migration (N migration(s) applied).
Copied <rows> rows into PostgreSQL (committed).
SQLite import complete: <rows> rows in <n> tables; the SQLite file is at <path>.
  <table>: <rows>
Not imported (plugin data and other tables PostgreSQL has no table for): ...
```

The completion line is followed by one line per table. Before that, `DatabaseStartup` logs `Database: PostgreSQL <url> (schema ...)` with the password removed from the URL.

## License server and telemetry after an upgrade

Versions with the [license server](installation/license-server.md) contact `https://license.attraccess.com` by themselves after the upgrade: the instance registers in the background and sends a daily telemetry report with counts, totals and install facts, stored with the instance URL (not anonymous; see [Privacy / GDPR](installation/license-server.md#privacy-gdpr)). Nobody has to do anything for this to start.

To opt out **before** updating, add the variables to your configuration first:

```bash
LICENSE_SERVER_ENABLED=false   # no contact at all
# or only:
TELEMETRY_ENABLED=false        # license sync stays, no telemetry
```

Keys you pasted stay **manual** and are never touched.

## Docker Compose

```bash
cd /path/to/attraccess

# Pull the latest image
docker compose pull

# Restart the container with the new image
docker compose up -d
```

Attraccess runs database migrations automatically on startup. Read [Before Updating](#before-updating) first.
Upgrading from 1.x needs extra steps, see [Moving from SQLite to PostgreSQL](#moving-from-sqlite-to-postgresql).

`docker compose pull` also pulls the Matter sidecar. If you use the Matter plugin, update the sidecar before the plugin:
pull and recreate it (`docker compose up -d matter-sidecar`), then update the plugin under **Settings → Plugins**. Until
both match, the Matter page shows `incompatible`; Attraccess keeps running. The sidecar keeps no data, so this is safe.
See [Matter: upgrades and version skew](plugins/matter/operator.md#upgrades-and-version-skew).

With [automatic plugin updates](plugins/installing-plugins.md#automatic-updates) on, the Matter plugin can update
before the new sidecar image is pulled. Update the sidecar image first, or set the Matter plugin's **Plugin automatic
update policy** to **Off** ([settings for a single plugin](plugins/installing-plugins.md#settings-for-a-single-plugin)).

## Plain Docker

```bash
# Stop and remove the running container (data volumes are preserved)
docker stop attraccess && docker rm attraccess

# Pull the latest image from Docker Hub or GHCR
docker pull attraccess/attraccess:latest
# or:
docker pull ghcr.io/attraccess/attraccess:latest

# Recreate the container with the same volumes/env you used before, plus DATABASE_URL of a
# PostgreSQL service you started first (see "Moving from SQLite to PostgreSQL")
docker run -d --name attraccess ... attraccess/attraccess:latest
```

## Portainer

1. Open Portainer
2. Navigate to **Stacks** → `attraccess`
3. Click **Pull and redeploy**
4. Confirm the action

## Pinning a specific version

By default the `latest` tag tracks the newest release. To pin to a specific version, replace `latest` with the desired semver tag (for example `v0.1.2`) in your `docker-compose.yml`:

```yaml
services:
  attraccess:
    image: attraccess/attraccess:v0.1.2
```

Then run `docker compose up -d` to apply.

## Troubleshooting

If problems occur after an update:

1. Check the logs:
   ```bash
   docker compose logs -f attraccess
   ```
2. Restore a [backup](installation/backup-restore.md) if needed
3. Report issues on [GitHub](https://github.com/Attraccess/Attraccess/issues)

## See Also

- [Backup & Restore](installation/backup-restore.md)
- [Common Issues](faq/common-issues.md)
