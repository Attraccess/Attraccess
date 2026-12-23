# Environment Variables

<!-- llms-description: Reference of all environment variables of Attraccess: required values, addresses, database, storage, logs, sessions, plugins, license server, backups, Coolify and balena. -->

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

| Variable              | Description                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| `AUTH_SESSION_SECRET` | A long random key, e.g. from `openssl rand -base64 32`. It protects sign-ins, stored passwords and card keys. |
| `DATABASE_URL`        | The address of the [database](#database), e.g. `postgres://user:password@postgres:5432/attraccess`            |

> [!WARNING]
> Keep `AUTH_SESSION_SECRET` together with your [backups](installation/backup-restore.md) and don't change it. If you have to, [read this first](settings/security.md#change-the-secret).

## Addresses and Network

| Variable                         | Default | Description                                                                                                                                                                                                                            |
| -------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_URL`                 | –       | The address of Attraccess. It becomes an [approved website](settings/security.md#approved-websites). Links in emails use the **Application URL** from the settings instead.                                                            |
| `ATTRACCESS_PUBLIC_INTERNET_URL` | –       | The address from the internet, if it is a different one. Also an approved website. SumUp uses **Public Internet URL** from the settings instead.                                                                                       |
| `ATTRACCESS_FRONTEND_URL`        | –       | Only if the web pages run on their own server. Also an approved website, and the place people return to after signing out with single sign-on.                                                                                         |
| `ATTRACCESS_TRUSTED_ORIGINS`     | –       | More [approved websites](settings/security.md#approved-websites), separated by commas, e.g. `https://portal.example.com`. No wildcards, no paths.                                                                                      |
| `TRUST_PROXY`                    | –       | How many reverse proxies are in front of Attraccess: `1` for one (nginx, Traefik, Caddy), `2` for a CDN and a proxy. Or a list of their addresses. See [reverse proxies](settings/security.md#reverse-proxies-and-the-real-client-ip). |
| `PORT`                           | `3000`  | The port Attraccess listens on inside the container                                                                                                                                                                                    |
| `TZ`                             | –       | Your time zone, e.g. `Europe/Berlin`: for emails, reservations, the clocks of the readers and plugin updates. Without it, the image uses UTC.                                                                                          |
| `MCP_OAUTH_CLIENTS`              | –       | Fixed programs that may connect [AI assistants](developer/mcp.md), as a JSON list. Rarely needed; most programs register themselves.                                                                                                   |

> [!WARNING]
> Behind a reverse proxy, always set `TRUST_PROXY`. Without it, all people, readers and PCs seem to come from the same address and share the limits for sign-ins, [pairing](attractap/pairing.md) and [companions](devices/companion.md). Don't enter more proxies than there are, or visitors can fake their address.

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

The stack brings the placeholder password `change-me`. **Replace it before the first start**: later, changing the variable has no effect on an existing database.

Set both as device variables, with the same password:

| Variable            | Value                                                                |
| ------------------- | -------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | Only letters and digits, e.g. from `openssl rand -hex 24`            |
| `DATABASE_URL`      | `postgres://attraccess:<the same password>@postgres:5432/attraccess` |

To change the password later:

1. Open a terminal of the service `postgres` in balenaCloud (or `balena ssh <device-uuid> postgres`) and run:

   ```bash
   psql -U attraccess -d attraccess -c "ALTER USER attraccess WITH PASSWORD '<new password>'"
   ```

2. Set `POSTGRES_PASSWORD` and `DATABASE_URL` to the new password.

## Storage

| Variable              | Default        | Description                                                              |
| --------------------- | -------------- | ------------------------------------------------------------------------ |
| `STORAGE_ROOT`        | `/app/storage` | Folder for pictures, documents and plugins. Without Docker: `./storage`. |
| `MAX_FILE_SIZE_BYTES` | `10485760`     | Largest file people can upload, in bytes (10 MB)                         |
| `CACHE_MAX_AGE_DAYS`  | `7`            | How many days resized pictures are kept                                  |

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
| `SESSION_COOKIE_MAX_AGE`   | `604800000`         | How long people stay signed in, in milliseconds (7 days)                                                                                                                                                |
| `VALKEY_URL`               | –                   | Address of a Valkey or Redis server for sessions, e.g. `redis://valkey:6379` (`rediss://` with encryption). Without it, sessions are in the database. Coolify and balena set it for you.                |
| `ATTRACCESS_INSTANCE_NAME` | `<hostname>:<PORT>` | Name of this instance, used with `VALKEY_URL` and in [MQTT client IDs](devices/mqtt/server-setup.md#client-id). Every instance needs its own, and it must stay the same after a restart. No `\|` in it. |

Most installations run Attraccess once and need none of this. If you run **several instances** behind a load balancer:

- All of them need `VALKEY_URL` with the same server. Use a single Valkey server or one with Sentinel, not a cluster.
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

> [!WARNING]
> For `SSL_GENERATE_SELF_SIGNED_CERTIFICATES`, **every** value means "on", even `false`. To switch it off, remove the line.

## License Server and Telemetry

| Variable                 | Default                          | Description                                                                          |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------ |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false`: no contact with the [license server](installation/license-server.md) at all |
| `TELEMETRY_ENABLED`      | `true`                           | `false`: no daily report. Licenses still arrive.                                     |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.com` | Address of the license server                                                        |

## SSL / TLS

| Variable                                | Default | Description                                                                                                                             |
| --------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` | off     | Any value: Attraccess uses a certificate it made itself. [Only for tests](installation/ssl-setup.md#option-2-self-signed-certificates). |
| `SSL_KEY_FILE`, `SSL_CERT_FILE`         | –       | Have no effect. Use a [reverse proxy](installation/ssl-setup.md) for your own certificate.                                              |

## Matter sidecar

Only for the [Matter plugin](plugins/matter/overview.md). How to set it up: [Docker Compose](installation/docker-compose.md#matter-sidecar) and the [operator guide](plugins/matter/operator.md#provided-by-the-deployment). With Coolify there is nothing to set.

| Variable                         | Default                                    | Description                                                                                 |
| -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN`      | –                                          | The shared token, from `openssl rand -base64 48`. On balena, set it for all services.       |
| `MATTER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | A file with the token instead                                                               |
| `MATTER_SIDECAR_URL`             | –                                          | Address of the sidecar, e.g. `https://host.docker.internal:8581`. The shipped files set it. |
| `MATTER_SIDECAR_PORT`            | `8581`                                     | Port of the sidecar. On balena, change `MATTER_SIDECAR_URL` too.                            |
| `MATTER_SIDECAR_CA_FILE`         | –                                          | CA file (PEM), only if the sidecar has a certificate of your own                            |
| `MATTER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/matter-sidecar:latest` | Image of the sidecar; `:next` with a nightly Attraccess                                     |

## Monitoring

For [Prometheus and Grafana](monitoring/prometheus-grafana.md).

| Variable                                       | Default          | Description                                                                                            |
| ---------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------ |
| `PROMETHEUS_METRICS_API_KEY`                   | –                | The key from **Settings → Monitoring**                                                                 |
| `PUSHOVER_API_TOKEN`, `PUSHOVER_USER_KEY`      | –                | Both set: Grafana sends alerts to your phone                                                           |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | `admin`, `admin` | First sign-in to Grafana (Coolify). On balena: `GF_SECURITY_ADMIN_USER`, `GF_SECURITY_ADMIN_PASSWORD`. |
| `PROMETHEUS_RETENTION`                         | `30d`            | How long the numbers are kept (Coolify)                                                                |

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

Only `TZ`, `LOG_LEVELS`, `ATTRACCESS_PUBLIC_INTERNET_URL`, `LICENSE_SERVER_ENABLED` and `TELEMETRY_ENABLED` are passed on to Attraccess by themselves. For any other variable on this page, add a line under `environment:` of the service `attraccess`.

## balena

| Variable                                                      | Default              | Description                                                                                                                                    |
| ------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `MY_BALENA_API_TOKEN`                                         | –                    | Lets you [restart or shut down the device](installation/overview.md#restart-or-shut-down-the-device) in Attraccess                             |
| `CONFIG_UI_PASSWORD`                                          | –                    | Password of the page for DNS and Prometheus settings on port 5380 of the device, at least 12 characters. Without it, that page does not start. |
| `CONFIG_UI_USERNAME`                                          | `admin`              | User name of that page                                                                                                                         |
| `CONFIG_UI_ALLOW_WEAK_PASSWORD`                               | –                    | `true` allows a shorter password. Not recommended.                                                                                             |
| `DNS_SERVER_ENABLED`                                          | `false`              | `true`: the device answers DNS requests in your network                                                                                        |
| `DNS_UPSTREAM_1`, `DNS_UPSTREAM_2`                            | `1.1.1.1`, `8.8.8.8` | Where it asks for all other names                                                                                                              |
| `DNS_LOCAL_DOMAIN`                                            | –                    | Domain of your local network                                                                                                                   |
| `DNS_LISTEN_ADDRESS`                                          | –                    | Address of the device on which it answers                                                                                                      |
| `DNS_LOG_QUERIES`                                             | `false`              | `true` writes every request to the log                                                                                                         |
| `HETZNER_DNS_UPDATER_ENABLED`                                 | –                    | `true`: keeps a DNS entry at Hetzner pointed at the local address of the device                                                                |
| `HETZNER_API_TOKEN`, `HETZNER_ZONE_ID`, `HETZNER_RECORD_NAME` | –                    | Access, zone and name of that entry                                                                                                            |
| `HETZNER_TTL`                                                 | `60`                 | How long others may remember the entry, in seconds                                                                                             |
| `HETZNER_FORCE_IP`                                            | –                    | A fixed address instead of the one found                                                                                                       |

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
