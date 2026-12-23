# Update a balena device

<!-- llms-description: How to update an existing balena device to the version that creates its passwords itself - fresh backup first, two starts, which device and fleet variables to delete, and how to go back. -->

From this version on, a balena device creates its [main secret](settings/security.md#main-secret) and the passwords of all tools itself, so there are fewer variables to fill in. An existing device is converted once. Afterwards Attraccess stops until you have deleted the old variables. Plan about an hour in which no machine is in use.

The general part of the update is in [Fewer environment variables](installation/updating.md#fewer-environment-variables), also what everyone has to do again: sign in, create API tokens, connect MCP clients and create two-factor recovery codes.

## Before you start

1. **The device has to run version 2.0.3 or later**, and this version must have started once. A 1.x device still keeps its data in SQLite: the update stops there without changing anything. Update it to 2.0.3 first, see [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql).
2. **Run a fresh backup** in a terminal of the service `backup`, and check that it is listed. This backup is your way back:

   ```bash
   attraccess-backup backup
   attraccess-backup snapshots
   ```

3. **Write down all device and fleet variables with their values**, above all `AUTH_SESSION_SECRET`, `BACKUP_REPOSITORY` and `BACKUP_PASSWORD`.
4. **Check the free space.** The update keeps a copy of the database on the device, in addition to the space a backup needs. The first successful backup after the update removes it. With `BACKUP_DISABLED=true` nothing removes it: once the device works, delete it in a terminal of the service `backup` with `rm -r /var/lib/backup/before-update`.
5. **Do not delete any variable yet.** The first start needs the old values.
6. **Optional: set `ATTRACCESS_BASE_DOMAIN`** to the address the device already has, only the name without `https://`. The device then creates the [addresses](installation/balena-setup.md#addresses) that are still missing. Proxy hosts you set up yourself stay as they are. Use the name for this one device only, and do not change the address people already use: passkeys belong to it. If the device has had no address of its own so far, enter the new one after the update under **Settings → General** too: sign-in is refused at an address Attraccess does not know. Without this variable the device works as before, only without these addresses.

> [!WARNING]
> **Several devices in one fleet:** a fleet variable applies to all of them. Delete old fleet variables only after **every** device of the fleet has made the first start with the new version. Until then, a device that has not been converted still needs them. You can pin the devices to a release and update them one after another.

## Update

1. **Update the device to the new release.** The service `setup` runs first. It saves a dump of the database on the device, replaces the passwords of the database, Grafana, Nginx Proxy Manager, RabbitMQ and config-ui, and enters the new RabbitMQ password in Attraccess and Zigbee2MQTT. Its log says:

   ```text
   setup: this device runs an earlier release: updating its passwords. …
   setup: saved the database before the update
   setup: every service has its values
   setup: these variables are no longer needed, delete them: …
   ```

2. **Attraccess converts its data and then stops** with a message that names the old variables that are still set. Its container may restart a few times. That is harmless.
3. **Delete the variables** named in the logs of `setup` and `attraccess`, in the device variables and in the fleet variables (see the list below). The services restart, and Attraccess starts.
4. **Show the new passwords** with [`attraccess-passwords`](installation/balena-setup.md#show-the-passwords) and store them, with the main secret, in a password manager.
5. Sign in to Attraccess and check **Settings → General** and **Settings → Security**. The values of the old variables are there now. If people reach the device through Nginx Proxy Manager and **Trusted proxies** under Security is empty, enter `1`: otherwise all visitors share the limit for sign-in attempts.
6. **Check your MQTT devices.** Devices with their own login in RabbitMQ keep it. A device that signs in as `attraccess` needs the new RabbitMQ password.
7. **Run a new backup.** It now contains the main secret. The last backup from before the update stays in the repository with the tag `before-update`, whatever the retention says.

### Variables to delete

- **The old secret:** `AUTH_SESSION_SECRET`. If you never set it, there is nothing to do.
- **Settings that moved to the browser:** `ATTRACCESS_URL`, `ATTRACCESS_PUBLIC_INTERNET_URL`, `ATTRACCESS_FRONTEND_URL`, `ATTRACCESS_TRUSTED_ORIGINS`, `TRUST_PROXY`, `SESSION_COOKIE_MAX_AGE`, `MAX_FILE_SIZE_BYTES`, `CACHE_MAX_AGE_DAYS`, `MCP_OAUTH_CLIENTS`.
- **Passwords the device now creates:** `POSTGRES_PASSWORD`, `DATABASE_URL` (only if it points to the database of the device), `GF_SECURITY_ADMIN_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`, `RABBITMQ_DEFAULT_PASS`, `INITIAL_ADMIN_PASSWORD`, `CONFIG_UI_PASSWORD`, `MATTER_SIDECAR_AUTH_TOKEN`.
- **No longer needed:** `HETZNER_ZONE_ID`.

**Keep** all `BACKUP_*` variables, the credentials of the backup target, `TZ` and your other settings. Keep `DATABASE_URL` if your database runs on another server; save that database yourself before the update.

After the update, a password variable is an optional override. If you want a password of your own for a tool, set its variable again with a **new** value once Attraccess is running. `POSTGRES_PASSWORD` is the exception: the device refuses a value that is not the current password of the database.

### DNS records at Hetzner

The device now uses the new Hetzner Console instead of the old DNS Console. If you used the automatic DNS records, move the zone to the Hetzner Console, create an API token there and replace the value of `HETZNER_API_TOKEN`. See [With Hetzner](installation/balena-setup.md#with-hetzner).

## Going back

1. Set the old variables again, including `AUTH_SESSION_SECRET`, and put the device back on the release it had before.
2. Stop all services except `postgres` and `backup`.
3. The database still has its new password. Open a terminal of the service `postgres`, start `psql -U attraccess attraccess`, enter `\password` and type the password the old release uses: your `POSTGRES_PASSWORD`, or the value in the file `.env.docker-compose` of that release if you never set one.
4. In a terminal of the service `backup`, remove the addresses the new version created. The earlier Nginx Proxy Manager does not start with them, and your own come back with the backup:

   ```bash
   rm -f /external-storage/proxy/data/nginx/proxy_host/*.conf /external-storage/config-ui/proxy.json
   ```

5. Restore the backup you made before the update, in the same terminal. In the list it has the tag `before-update` if the new version has already made a backup. It also brings back the old logins of the tools:

   ```bash
   attraccess-backup snapshots
   attraccess-backup restore --force <snapshot id>
   ```

6. Restart all services.

Everything that happened since the backup is lost. You can update the device again later: the device notices that it went back and replaces the passwords once more. When its log says so, restart all services one more time.

## Troubleshooting

| Message in the log                                                            | What to do                                                                               |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `This device still keeps its data in SQLite`                                  | Go back to version 2.0.3, let it start once and update again. Nothing was changed.       |
| `None of the known passwords opens the database on this device`               | Set `POSTGRES_PASSWORD` to the password the database has now. It is then replaced.       |
| `The database could not be saved before the update`                           | Often the storage of the device is full. Make room and restart. Nothing was changed.     |
| `WARNING: the password of the MQTT server "…" in Attraccess cannot be read`   | Enter the RabbitMQ password again for this MQTT server in Attraccess.                    |
| `these MQTT servers in Attraccess use a user "attraccess" on another address` | If one of them is this device, enter the new RabbitMQ password there.                    |
| `WARNING: …: the earlier password still works`                                | Change the password of this tool by hand.                                                |
| `AUTH_SESSION_SECRET is not the secret this database was written with`        | The variable was changed or deleted too early. Set the value you wrote down and restart. |

More messages are in [Set up a balena device](installation/balena-setup.md#troubleshooting).
