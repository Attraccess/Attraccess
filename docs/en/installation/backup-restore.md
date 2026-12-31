# Backup & Restore

<!-- llms-description: What a backup of Attraccess must contain, how to make and restore one with Docker Compose, Coolify and on balena, and what to keep besides it. -->

A backup saves you when a disk breaks, an update goes wrong or somebody deletes too much. It consists of **three parts**, and you need all of them.

```mermaid
flowchart LR
  accTitle: What a backup must contain
  D[(1 Database)] --> B[A complete backup]
  S[(2 Storage)] --> B
  E[3 The .env file] --> B
  B --> O[Kept in another place]
```

| Part            | What is in it                                                                                                                                                                             | How to save it                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **1. Database** | Nearly everything: users, resources, sessions, billing, settings, audit log and the data of all plugins                                                                                   | Every day, with `pg_dump`       |
| **2. Storage**  | The [main secret](settings/security.md#main-secret), uploaded pictures and documents, [photos of the audit log](settings/audit-log.md#use-of-the-pin-on-pcs-and-ipads), installed plugins | Every day, together with part 1 |
| **3. `.env`**   | Your variables with the database password                                                                                                                                                 | Once, and after every change    |

> [!WARNING]
> **A database backup alone is not enough.** License keys, sign-in data, card and reader keys are encrypted in the database. The [main secret](settings/security.md#main-secret) that opens them is the file `secrets/main-secret` in the storage. If you restore the database without it, Attraccess does not start. This also applies to backup functions that cover only the database, such as the one built into Coolify.

> [!WARNING]
> Don't copy the files of a running PostgreSQL. Such a copy is often broken. Always use `pg_dump`, as shown here.

| Your installation           | Go to                                                           |
| --------------------------- | --------------------------------------------------------------- |
| Docker Compose or Portainer | [Docker Compose](#docker-compose-and-other-plain-setups)        |
| Coolify                     | [Coolify](#coolify)                                             |
| balena                      | [balena](#balena-restic-sidecar). Backups are already built in. |

## Docker Compose and other plain setups

Run all commands in the folder with your `docker-compose.yml`.

### Manual backup

```bash
mkdir -p backups

# 1. Database (Attraccess keeps running)
docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" attraccess' \
  > backups/attraccess-db-$(date +%Y%m%d).dump

# 2. Storage
docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess)" \
  -v "$(pwd)/backups:/backup" \
  alpine tar czf /backup/attraccess-storage-$(date +%Y%m%d).tar.gz -C /app/storage .

# 3. Settings
cp .env backups/attraccess-env-$(date +%Y%m%d)
```

Check that both big files are there and not empty with `ls -lh backups`. The storage file must contain the main secret; this command has to print `./secrets/main-secret`:

```bash
tar tzf backups/attraccess-storage-$(date +%Y%m%d).tar.gz | grep main-secret
```

Whoever has both files can read the stored passwords. Keep them encrypted or in a protected place. If iPads take photos after a wrong PIN, the storage file also contains photos of people, and a backup keeps them longer than the audit log does. So delete old backups in time.
Then copy them to **another device**, for example a network drive or cloud storage.

> [!NOTE]
> Don't install plugins and don't update Attraccess while a backup is running. The database is locked against such changes, and they can fail. If it happens, try again after the backup.

With **Portainer** you don't have the file on the server. For a stack named `attraccess`, use `docker exec -i attraccess-postgres-1` instead of `docker compose exec -T postgres`, and `attraccess-attraccess-1` instead of `"$(docker compose ps -aq attraccess)"`.

### Automated backup

1. Create the file `/etc/cron.daily/attraccess-backup`, and change the two paths:

   ```bash
   #!/bin/bash
   set -euo pipefail
   BACKUP_DIR=/path/to/backups
   DAYS_TO_KEEP=30
   cd /path/to/attraccess   # the folder with your docker-compose.yml

   docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" attraccess' \
     > "$BACKUP_DIR/attraccess-db-$(date +%Y%m%d).dump"

   docker run --rm \
     --volumes-from "$(docker compose ps -aq attraccess)" \
     -v "$BACKUP_DIR:/backup" \
     alpine tar czf /backup/attraccess-storage-$(date +%Y%m%d).tar.gz -C /app/storage .

   # Delete old backups
   find "$BACKUP_DIR" -name "attraccess-*" -mtime +$DAYS_TO_KEEP -delete
   ```

2. Make it executable: `chmod +x /etc/cron.daily/attraccess-backup`.
3. Run it once by hand and look at the result.

The script does not copy the backups to another device and does not tell you when it fails. Look at the folder now and then.

### Restoring

> [!WARNING]
> Restoring replaces **all** current data. Make a backup of the current state first.

```mermaid
flowchart LR
  accTitle: The order when restoring
  A[Stop Attraccess] --> B[Restore the database]
  B --> C[Restore the storage]
  C --> D[Start Attraccess]
```

Before you start:

- Use the Attraccess version the backup was made with, or a newer one. An older version cannot open the database.
- Restore the database and the storage **of the same backup**. The main secret in the storage belongs to that database. Attraccess checks this on every start and changes nothing when they do not match.
- **A database from before the change to the main secret** is converted again on the next start. Attraccess keeps the old secret for that in `secrets/previous-secrets.json`. If that folder is gone, for example because you also restored the old storage, set `AUTH_SESSION_SECRET` to its old value once more for one start. See [Fewer environment variables](installation/updating.md#fewer-environment-variables).
- **On a new server:** copy `docker-compose.yml` and `.env` there, then run `docker compose up --no-start` and `docker compose start postgres`.

Replace `DATE` with the date in the file names:

```bash
# 1. Stop Attraccess (the database keeps running)
docker compose stop attraccess

# 2. Replace the database
docker compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists attraccess && createdb -U "$POSTGRES_USER" attraccess'
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d attraccess --no-owner' \
  < backups/attraccess-db-DATE.dump

# 3. Replace the storage
docker run --rm \
  --volumes-from "$(docker compose ps -aq attraccess)" \
  -v "$(pwd)/backups:/backup" \
  alpine sh -c "rm -rf /app/storage/* && tar xzf /backup/attraccess-storage-DATE.tar.gz -C /app/storage"

# 4. Start Attraccess
docker compose start attraccess
```

If `dropdb` fails because the database is in use, another service is still connected. Stop it first.

**A backup from 1.x** (`attraccess.sqlite`) is restored differently: put the file under exactly this name into the storage folder and start Attraccess with an empty PostgreSQL database. It then [copies the data](installation/updating.md#moving-from-sqlite-to-postgresql), without the data of plugins.

## Coolify

1. **Database:** open the PostgreSQL service in Coolify and go to **Backups**. Set a schedule and an S3 target. You restore on the same page, or with the `pg_restore` command above.
2. **Storage:** Coolify's database backup does not contain it, and without the main secret in it that backup is **not enough**. Save it with the storage command above on the Coolify server, using the name of the Attraccess container from `docker ps`.
3. **Settings:** copy the environment variables of the service to a safe place.

Instead, you can add the [backup service of balena](#balena-restic-sidecar) to your stack. There is no finished image: build it from `docker/backup` in our repository, set the same variables and `DATABASE_URL`, and mount the volumes to save under `/external-storage`.

## balena: restic sidecar

On balena, the service `backup` saves everything each night, encrypted, to a storage place you choose. It uses [restic](https://restic.net).

```mermaid
flowchart LR
  accTitle: What the backup service does every night
  A[Save the database] --> B[Add the storage and the other volumes]
  B --> C[Encrypt and upload]
  C --> D[Delete old backups]
```

The backup contains the database, the storage of Attraccess, the proxy with its certificates, RabbitMQ, zigbee2mqtt, Prometheus, Grafana, webhook-site, the settings page and the main secret of the device.

It does **not** contain the device variables. Copy them to a safe place yourself, above all `BACKUP_PASSWORD`. The whole setup of a device: [Set up a balena device](installation/balena-setup.md).

> [!WARNING]
> **Attraccess does not start without backup settings.** That way nobody runs a device without backups by accident. If you really want none, set `BACKUP_DISABLED=true`.

Coming from an older release with Duplicati? Follow [this guide](installation/updating.md#balena-from-duplicati-to-the-restic-sidecar) **before** you update.

### Set it up

1. Set these as **device variables** in balenaCloud:

   | Variable                                                | Meaning                                                                                                    |
   | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
   | `BACKUP_REPOSITORY`                                     | **Required.** The target, e.g. `s3:s3.amazonaws.com/bucket/attraccess` or `sftp:…`                         |
   | `BACKUP_PASSWORD`                                       | **Required.** Encrypts the backups. Keep it somewhere else too: **without it, the backups are worthless.** |
   | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `B2_*`, … | Sign-in to the target, as restic expects it                                                                |

2. Make a first backup right away. Attraccess checks only that the settings are valid, not that the target works:

   ```bash
   balena-engine exec -it <backup container> attraccess-backup backup
   balena-engine exec -it <backup container> attraccess-backup snapshots
   ```

   The first command ends with `backup SUCCEEDED in …s`. The second lists all backups with ID and time.

3. Set up the [alerts](monitoring/prometheus-grafana.md#get-alerts-on-your-phone), so that you notice when a backup fails.

> [!WARNING]
> Use a **separate target for each device**. A fleet variable would give all devices the same one. They would then delete each other's backups, and a restore could bring back the data of another device. If devices must share a target, give each its own `BACKUP_HOST`.

### Change time and retention

| Variable                                                         | Default       | Meaning                                                           |
| ---------------------------------------------------------------- | ------------- | ----------------------------------------------------------------- |
| `BACKUP_SCHEDULE`                                                | `0 3 * * *`   | When it runs, as a cron expression with 5 fields: daily at 3:00   |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `6` | How many daily, weekly and monthly backups are kept               |
| `BACKUP_MAX_AGE_HOURS`                                           | `30`          | The alert `BackupTooOld` comes when the last good backup is older |
| `BACKUP_CONNECT_TIMEOUT_SECONDS`                                 | `120`         | How long to wait for the target                                   |

There are a few more under [Environment Variables](installation/environment-variables.md#backup-sidecar-balena).

### When something is wrong

| What you see                                       | What it means                                                                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess` logs `waiting for the backup service` | A setting is missing or invalid. The log of `backup` names it. Correct it; Attraccess then starts by itself.                                                                                |
| `BACKUP FAILED`                                    | The lines before it name the cause: target not reachable, wrong address, sign-in or password. The [alert](monitoring/prometheus-grafana.md#backup-alerts) stays on until a backup succeeds. |
| A warning about files that could not be read       | They are missing in the backup, although it counts as successful. Usually these are short-lived files. If the same file comes up every time, check it: the disk may be failing.             |

Attraccess also starts while the internet is down.

### Restoring with the sidecar

> [!WARNING]
> Restoring replaces the current data. Without an ID, the newest backup is used, and that is not always the right one.

1. Stop all services except `postgres` and `backup`.
2. Find the ID of the backup with `attraccess-backup snapshots`, then restore it:

   ```bash
   balena-engine exec -it <backup container> attraccess-backup restore --force <snapshot-id>
   ```

   `--force` replaces a database that already has content. Without it, the command refuses to do that.

3. Start the other services again.

The database comes first. If it cannot be restored, the other data stays untouched.

**On a new device:** start the stack with the same `BACKUP_*` variables (also `BACKUP_HOST`, if you had set it) and the same `ATTRACCESS_BASE_DOMAIN`. Then do the steps above **before the first nightly backup**, so before 3:00. Otherwise the empty new installation becomes the newest backup; in that case pick the right one by its time. The backup contains the main secret of the old device: after the restore, restart **all** services, so that they take over the passwords that belong to it. See [Replace a device](installation/balena-setup.md#replace-a-device).

## Matter

The data of the [Matter plugin](plugins/matter/overview.md) is in the database, encrypted with a key from the [main secret](settings/security.md#main-secret) in the storage. A backup of both contains everything. See [Matter: Backup and Restore](plugins/matter/backup-restore.md).

## Several API instances

All instances of one installation need the same main secret. Let them share the storage folder, or at least the folder named by `MAIN_SECRET_DIR`, and back it up once. An instance that finds no main secret for an existing database stops with a message instead of creating a new one.

## Tips

- Keep backups in another place than the server.
- Try a restore on a spare computer once in a while. Only then do you know that it works.
- Make an extra backup before every [update](installation/updating.md).

## See Also

- [Updating](installation/updating.md)
- [Environment variables](installation/environment-variables.md)
