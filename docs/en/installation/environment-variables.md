# Environment Variables

<!-- llms-description: Reference of all environment variables of Attraccess: database, storage, logs, sessions, plugins, license server, backups, Coolify and balena, and where moved settings are now. -->

Environment variables are the settings Attraccess reads **when it starts**. You need them for the technical side of the server. Everything else, for example the email server, languages and licenses, you set in the app under [Settings](settings/overview.md).

```mermaid
flowchart LR
  accTitle: How a changed variable takes effect
  A[Change the value] --> B[Start again] --> C[Attraccess uses it]
```

| Installation   | Where to enter them                                                           | How to apply them         |
| -------------- | ----------------------------------------------------------------------------- | ------------------------- |
| Docker Compose | File `.env` next to `docker-compose.yml`                                      | `docker compose up -d`    |
| Portainer      | **Environment variables** of the stack and under `environment:` in the editor | **Update the stack**      |
| Coolify        | **Environment Variables** of the service                                      | Redeploy                  |
| balena         | Device variables in balenaCloud                                               | balena restarts by itself |

If a value is not valid, Attraccess does not start and says in its log which one.

## Required Settings

Attraccess needs only one variable. All others on this page are optional.

| Variable       | Description                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | The address of the [database](#database), e.g. `postgres://user:password@postgres:5432/attraccess` |

Attraccess creates its [main secret](settings/security.md#main-secret) itself. The address of the installation, proxy and sign-in options and upload limits are [settings in the browser](#moved-to-settings).

## Moved to Settings

These variables no longer exist. Attraccess does not start while one of them is set and names all of them in one message, see [Fewer environment variables](installation/updating.md#fewer-environment-variables). An existing installation copies the values to Settings on its first start with the new version.

| Earlier variable                            | Where it is now                                                                                             |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `AUTH_SESSION_SECRET`                       | Replaced by the [main secret](settings/security.md#main-secret), which Attraccess creates itself            |
| `ATTRACCESS_URL`                            | **Settings → General**, **Application URL**                                                                 |
| `ATTRACCESS_PUBLIC_INTERNET_URL`            | **Settings → General**, **Public Internet URL**                                                             |
| `ATTRACCESS_FRONTEND_URL`                   | **Settings → General**, [separate frontend address](settings/overview.md#address-uploads-and-image-cache)   |
| `MAX_FILE_SIZE_BYTES`, `CACHE_MAX_AGE_DAYS` | **Settings → General**, [upload size and image cache](settings/overview.md#address-uploads-and-image-cache) |
| `ATTRACCESS_TRUSTED_ORIGINS`                | **Settings → Security**, [approved websites](settings/security.md#approved-websites)                        |
| `TRUST_PROXY`                               | **Settings → Security**, [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip)     |
| `SESSION_COOKIE_MAX_AGE`                    | **Settings → Security**, [age of the sign-in cookie](settings/security.md#session-configuration)            |
| `MCP_OAUTH_CLIENTS`                         | **Settings → Security**, [MCP clients](developer/mcp.md#static-clients)                                     |

## Network and Time

| Variable | Default | Description                                                                                                                                   |
| -------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`   | `3000`  | The port Attraccess listens on inside the container                                                                                           |
| `TZ`     | –       | Your time zone, e.g. `Europe/Berlin`: for emails, reservations, the clocks of the readers and plugin updates. Without it, the image uses UTC. |

## Database

Attraccess stores its data in PostgreSQL. The [Docker Compose file](installation/docker-compose.md) already contains it.

| Variable            | Default    | Description                                                                                                                                         |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | –          | **Required.** Special characters in the password must be percent-encoded, so letters and digits are easiest.                                        |
| `DATABASE_SSL`      | `off`      | Encryption to the database: `off`, `require`, `verify-ca` or `verify-full`                                                                          |
| `DATABASE_POOL_MAX` | `10`       | Most connections at the same time, 1 to 500. Must stay below `max_connections` of the server, divided by the number of Attraccess instances.        |
| `DATABASE_SCHEMA`   | `public`   | The schema for the tables. Another one is created if it is missing; the database user then needs the right `CREATE`.                                |
| `DATABASE_TYPE`     | `postgres` | Only `postgres` is possible. Coming from SQLite? See [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql). |

**A database server of your own with encryption:** use only `DATABASE_SSL`. Attraccess refuses TLS options inside `DATABASE_URL` (such as `sslmode`), and also `options` and `application_name`. If the certificate comes from your own CA, mount its file into the container and set `NODE_EXTRA_CA_CERTS=/certs/db-ca.pem`.

### PostgreSQL on balena

The device creates the database password itself and passes it to every service that needs it, so there is nothing to set. The optional variables `POSTGRES_PASSWORD` and `DATABASE_URL` override it. See [Set up a balena device](installation/balena-setup.md).

## Storage

| Variable          | Default                  | Description                                                                                                                                                                                                                                           |
| ----------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_ROOT`    | `/app/storage`           | Folder for pictures, documents, plugins and the main secret. Without Docker: `./storage`.                                                                                                                                                             |
| `MAIN_SECRET_DIR` | `<STORAGE_ROOT>/secrets` | Folder of the [main secret](settings/security.md#main-secret). Only needed to keep it apart from the other files. It must be permanent, writable for Attraccess (user `10001` in the Docker image), part of your backup, and shared by all instances. |

## API application logs

| Variable           | Default                  | Description                                                                                                                 |
| ------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `LOG_LEVELS`       | `error,warn,log`         | What is written: `error`, `warn`, `log`, `debug`, `verbose`, separated by commas. Add `debug` while you look for a problem. |
| `LOG_DESTINATIONS` | `console`                | Where it is written: `console`, `file` or `console,file`                                                                    |
| `LOG_FILE_PATH`    | `<STORAGE_ROOT>/api.log` | The file, if `file` is chosen                                                                                               |

You read the console with `docker compose logs -f attraccess`. A log file grows without end; delete or rotate it yourself. If you choose another path, mount its folder, or the file is gone with the next update. How it works inside: [API log destinations](developer/logging.md).

## Sessions and Several Instances

| Variable                   | Default             | Description                                                                                                                                                                                             |
| -------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VALKEY_URL`               | –                   | Address of a Valkey or Redis server for sessions, e.g. `redis://valkey:6379` (`rediss://` with encryption). Without it, sessions are in the database. Coolify and balena set it for you.                |
| `ATTRACCESS_INSTANCE_NAME` | `<hostname>:<PORT>` | Name of this instance, used with `VALKEY_URL` and in [MQTT client IDs](devices/mqtt/server-setup.md#client-id). Every instance needs its own, and it must stay the same after a restart. No `\|` in it. |

Most installations run Attraccess once and need none of this. If you run **several instances** behind a load balancer:

- All of them need `VALKEY_URL` with the same server. Use a single Valkey server or one with Sentinel, not a cluster.
- All of them must share the storage folder, which holds the main secret.
- Keep Valkey in a private network and give it a password. It carries commands to the readers.
- Restart all instances together when you update.

> [!NOTE]
> With `VALKEY_URL` set, nobody can sign in while Valkey is down (error `503`). Public pages keep working. Everything continues by itself as soon as Valkey is back.

## Passwords

Attraccess can check new passwords against [known data leaks](settings/security.md). Only a part of the password's fingerprint leaves your server.

| Variable          | Default                                 | Description                                   |
| ----------------- | --------------------------------------- | --------------------------------------------- |
| `HIBP_BASE_URL`   | `https://api.pwnedpasswords.com/range/` | The service that is asked, or your own mirror |
| `HIBP_TIMEOUT_MS` | `2000`                                  | How long to wait for the answer               |

## Plugins

| Variable                      | Default                  | Description                                                                                                                                                  |
| ----------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PLUGIN_DIR`                  | `<STORAGE_ROOT>/plugins` | Folder for the installed plugins                                                                                                                             |
| `DISABLE_PLUGINS`             | `false`                  | `true` starts Attraccess without plugins, for example to find a broken one                                                                                   |
| `RESTART_BY_EXIT`             | `false`                  | `true`: after a plugin or license change, Attraccess stops, and Docker or systemd must start it again. Otherwise Attraccess restarts itself.                 |
| `ATTRACCESS_PLUGIN_CHANNEL`   | `latest`                 | `latest` for released plugins, `next` for nightly builds. Nightly images use `next`. See [release channels](plugins/installing-plugins.md#release-channels). |
| `READER_UI_HOOK_TIMEOUT_MS`   | `1500`                   | How long a reader waits for a plugin before it goes on, in milliseconds. At most 3,000.                                                                      |
| `READER_UI_BREAKER_THRESHOLD` | `5`                      | After this many failures in a row, a plugin is no longer asked for its reader screens for a while                                                            |

`DISABLE_PLUGINS` and `RESTART_BY_EXIT` take `true` or `false`. With any other word, Attraccess does not start and names the variable in its log.

## License Server and Telemetry

| Variable                 | Default                          | Description                                                                          |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------ |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false`: no contact with the [license server](installation/license-server.md) at all |
| `TELEMETRY_ENABLED`      | `true`                           | `false`: no daily report. Licenses still arrive.                                     |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.com` | Address of the license server                                                        |

## SSL / TLS

| Variable                                | Default | Description                                                                                                                             |
| --------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` | `false` | `true`: Attraccess uses a certificate it made itself. [Only for tests](installation/ssl-setup.md#option-2-self-signed-certificates).    |
| `SSL_KEY_FILE`                          | –       | Key of [your own certificate](installation/ssl-setup.md#option-3-your-own-certificate), without a password. Not behind a reverse proxy. |
| `SSL_CERT_FILE`                         | –       | Your own certificate, then the intermediate ones. Always set both files; the port then answers only `https`.                            |

## Matter sidecar

Only for the [Matter plugin](plugins/matter/overview.md). How to set it up: [Docker Compose](installation/docker-compose.md#matter-sidecar) and the [operator guide](plugins/matter/operator.md#provided-by-the-deployment). With Coolify and balena there is nothing to set.

| Variable                         | Default                                    | Description                                                                                                               |
| -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN`      | –                                          | The shared token, from `openssl rand -base64 48`. On balena, the device creates it; the variable is an optional override. |
| `MATTER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | A file with the token instead                                                                                             |
| `MATTER_SIDECAR_URL`             | –                                          | Address of the sidecar, e.g. `https://host.docker.internal:8581`. The shipped files set it.                               |
| `MATTER_SIDECAR_PORT`            | `8581`                                     | Port of the sidecar. On balena, change `MATTER_SIDECAR_URL` too.                                                          |
| `MATTER_SIDECAR_CA_FILE`         | –                                          | CA file (PEM), only if the sidecar has a certificate of your own                                                          |
| `MATTER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/matter-sidecar:latest` | Image of the sidecar; `:next` with a nightly Attraccess                                                                   |

## Slicer sidecar

Only for slicing with the [3D Printers plugin](plugins/printers/overview.md). How to set it up: [Set up the slicer](plugins/printers/slicer.md). Without these variables, the address and token are entered in the browser.

| Variable                         | Default                                    | Description                                                |
| -------------------------------- | ------------------------------------------ | ---------------------------------------------------------- |
| `SLICER_SIDECAR_URL`             | –                                          | Address of the sidecar, e.g. `https://slicer-sidecar:8582` |
| `SLICER_SIDECAR_AUTH_TOKEN`      | –                                          | The shared token, from `openssl rand -base64 48`           |
| `SLICER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | A file with the token instead                              |
| `SLICER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/slicer-sidecar:latest` | Image of the sidecar; `:next` with a nightly Attraccess    |

These are read by the sidecar itself, and the image already sets the first three: `SLICER_SIDECAR_BIND_HOST` (`0.0.0.0`), `SLICER_SIDECAR_PORT` (`8582`) and `SLICER_SIDECAR_ALLOWED_HOSTS` (`slicer-sidecar`; put the host name of the address here if it is another one). `SLICER_SIDECAR_MAX_CONCURRENT` is `4` unless you set it.

## Monitoring

For [Prometheus and Grafana](monitoring/prometheus-grafana.md).

| Variable                                       | Default          | Description                                                                                                                        |
| ---------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `PROMETHEUS_METRICS_API_KEY`                   | –                | The key from **Settings → Monitoring**                                                                                             |
| `PUSHOVER_API_TOKEN`, `PUSHOVER_USER_KEY`      | –                | Both set: Grafana sends alerts to your phone                                                                                       |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | `admin`, `admin` | First sign-in to Grafana (Coolify). On balena, the device [creates the password](installation/balena-setup.md#show-the-passwords). |
| `PROMETHEUS_RETENTION`                         | `30d`            | How long the numbers are kept (Coolify)                                                                                            |

## Backup sidecar (balena)

What they do and how to set them up: [Backup & Restore](installation/backup-restore.md#balena-restic-sidecar). **Without the first two, Attraccess does not start on balena**, unless `BACKUP_DISABLED=true` is set. An invalid schedule, number or database address also stops the start.

| Variable                                                         | Default                  | Description                                                                                                     |
| ---------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `BACKUP_REPOSITORY`                                              | –                        | Where the backups go, e.g. `s3:s3.amazonaws.com/bucket/attraccess`. Set it per device, not for the whole fleet. |
| `BACKUP_PASSWORD`                                                | –                        | Encrypts the backups. Without it nobody can read them.                                                          |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `B2_*`, …          | –                        | Sign-in to the backup target, passed on to restic                                                               |
| `BACKUP_SCHEDULE`                                                | `0 3 * * *`              | When backups run, as a cron expression with 5 fields: every night at 3:00                                       |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `6`            | How many daily, weekly and monthly backups are kept                                                             |
| `BACKUP_HOST`                                                    | `attraccess`             | Name of this device in the repository. Only needed if several devices share one.                                |
| `BACKUP_DISABLED`                                                | –                        | `true`: no backups, on purpose                                                                                  |
| `BACKUP_MAX_AGE_HOURS`                                           | `30`                     | The alert `BackupTooOld` comes when the last good backup is older                                               |
| `BACKUP_CONNECT_TIMEOUT_SECONDS`                                 | `120`                    | How long to wait for the backup target                                                                          |
| `BACKUP_PG_WAIT_SECONDS`                                         | `120`                    | How long to wait for the database                                                                               |
| `BACKUP_DATABASE_URL`                                            | `DATABASE_URL`           | Another address or user for the backup. TLS options such as `?sslmode=require` are allowed here.                |
| `BACKUP_FORCE`                                                   | –                        | `true`: every restore replaces a database that already has content, like `--force`                              |
| `BACKUP_STATE_DIR`                                               | `/var/lib/backup`        | Working folder                                                                                                  |
| `BACKUP_STATUS_DIR`                                              | `/var/lib/backup-status` | Folder for the result that the alerts read                                                                      |
| `BACKUP_DATA_DIR`                                                | `/external-storage`      | Folder with the volumes to back up                                                                              |

## Coolify

For [`coolify.docker-compose.yml`](installation/overview.md#coolify), besides the ones above.

| Variable                | Default                        | Description                                                                                          |
| ----------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_IMAGE`      | `attraccess/attraccess:latest` | The image, for example to [stay on one version](installation/updating.md#pinning-a-specific-version) |
| `RABBITMQ_MQTT_PORT`    | `1883`                         | Port of the MQTT server                                                                              |
| `RABBITMQ_MQTT_WS_PORT` | `15675`                        | Port for MQTT over WebSocket                                                                         |
| `RABBITMQ_AMQP_PORT`    | `5672`                         | Port for AMQP                                                                                        |

Only `TZ`, `LOG_LEVELS`, `LICENSE_SERVER_ENABLED` and `TELEMETRY_ENABLED` are passed on to Attraccess by themselves. For any other variable on this page, add a line under `environment:` of the service `attraccess`.

## balena

A new device needs only `ATTRACCESS_BASE_DOMAIN` and the [backup settings](#backup-sidecar-balena). All variables with their meaning, also for passwords of your own: [Set up a balena device](installation/balena-setup.md#variables).

| Variable                                  | Default               | Description                                                                                                                                           |
| ----------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_BASE_DOMAIN`                  | –                     | **Required for a new device.** The address of Attraccess, e.g. `makerspace.example.org`. The tools get addresses below it.                            |
| `MY_BALENA_API_TOKEN`                     | –                     | Lets you [restart or shut down the device](installation/overview.md#restart-or-shut-down-the-device) in Attraccess                                    |
| `CONFIG_UI_PASSWORD`                      | created by the device | A password of your own for the page with DNS and Prometheus settings on port 5380 of the device, at least 12 characters                               |
| `CONFIG_UI_USERNAME`                      | `admin`               | User name of that page                                                                                                                                |
| `CONFIG_UI_ALLOW_WEAK_PASSWORD`           | –                     | `true` allows a shorter password. Not recommended.                                                                                                    |
| `DNS_SERVER_ENABLED`                      | `false`               | `true`: the device answers DNS requests in your network                                                                                               |
| `DNS_UPSTREAM_1`, `DNS_UPSTREAM_2`        | `1.1.1.1`, `8.8.8.8`  | Where it asks for all other names                                                                                                                     |
| `DNS_LOCAL_DOMAIN`                        | the base domain       | Domain of your local network                                                                                                                          |
| `DNS_LISTEN_ADDRESS`                      | –                     | Address of the device on which it answers                                                                                                             |
| `DNS_LOG_QUERIES`                         | `false`               | `true` writes every request to the log                                                                                                                |
| `HETZNER_DNS_UPDATER_ENABLED`             | `false`               | `true`: keeps the DNS entries at Hetzner pointed at the local address of the device                                                                   |
| `HETZNER_API_TOKEN`                       | –                     | Token of the Hetzner Console, for the DNS entries and the [certificate](installation/balena-setup.md#with-hetzner). The device finds the zone itself. |
| `HETZNER_RECORD_NAME`                     | the base domain       | Another name for the DNS entries                                                                                                                      |
| `HETZNER_TTL`, `HETZNER_INTERVAL_SECONDS` | `60`, `900`           | How long others may remember the entries, and how often they are checked, in seconds                                                                  |
| `HETZNER_FORCE_IP`                        | –                     | A fixed address instead of the one found                                                                                                              |

## Static Files

Only needed if you run Attraccess without Docker.

| Variable                    | Default in the image      | Description                     |
| --------------------------- | ------------------------- | ------------------------------- |
| `STATIC_FRONTEND_FILE_PATH` | `/app/dist/apps/frontend` | Folder with the built web pages |
| `STATIC_DOCS_FILE_PATH`     | `/app/docs`               | Folder with this documentation  |

## See Also

- [Installation with Docker Compose](installation/docker-compose.md)
- [Settings in the app](settings/overview.md)
- [Security](settings/security.md)
