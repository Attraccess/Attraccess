# Set up a balena device

<!-- llms-description: How to set up Attraccess on a balena device with only a domain and a backup target, find the passwords, choose DNS and certificate, replace a device, change the main secret and solve startup messages. -->

A balena device runs the complete stack (`docker-compose.balena.yml`): Attraccess with its database, Nginx Proxy Manager, Grafana, RabbitMQ, Zigbee2MQTT, Mailpit, backups and the settings page config-ui. You give it a domain and a place for its backups. The device creates everything else itself: its [main secret](settings/security.md#main-secret), the passwords of all tools and the addresses under which you open them.

Does the device already run Attraccess? Then see [Update a balena device](installation/balena-update.md).

## Variables

Set them in the balena dashboard under **Device Variables**, for **all services**. A variable that you set for a single service only can keep that service waiting. A variable without a value counts as not set.

**Required for a new device:**

| Variable                               | Meaning                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_BASE_DOMAIN`               | The address of Attraccess, for example `makerspace.example.org`: only the name, without `https://`, port or path                        |
| `BACKUP_REPOSITORY`                    | Where the backups go, for example `s3:s3.amazonaws.com/bucket/attraccess`                                                               |
| `BACKUP_PASSWORD`                      | Encrypts the backups. Choose a long random one and keep it in a password manager: without it no backup can be read                      |
| Credentials of the backup target       | For example `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, see [restic sidecar](installation/backup-restore.md#balena-restic-sidecar) |
| or instead of these: `BACKUP_DISABLED` | `true`: the device runs without backups on purpose                                                                                      |

> [!WARNING]
> Use the domain for **this one device only**, and choose it with care. Passkeys belong to the address: if you change it later, they stop working and have to be registered again. Set `ATTRACCESS_BASE_DOMAIN` and `BACKUP_REPOSITORY` as device variables, not as fleet variables.

**Optional:**

| Variable                                      | Default                     | Meaning                                                                                                     |
| --------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `TZ`                                          | `Europe/Berlin`             | Time zone                                                                                                   |
| `HETZNER_API_TOKEN`                           | –                           | Token of the Hetzner Console, for the certificate and the DNS records (see [DNS and HTTPS](#dns-and-https)) |
| `HETZNER_DNS_UPDATER_ENABLED`                 | `false`                     | `true` keeps the DNS records at Hetzner up to date                                                          |
| `HETZNER_RECORD_NAME`                         | the base domain             | Another name for the DNS records                                                                            |
| `HETZNER_FORCE_IP`                            | address in the LAN          | Fixed IPv4 address for the DNS records                                                                      |
| `HETZNER_TTL`, `HETZNER_INTERVAL_SECONDS`     | `60`, `900`                 | How long the records may be cached, and how often they are checked (seconds)                                |
| `DNS_SERVER_ENABLED`                          | `false`                     | `true` starts the DNS server of config-ui                                                                   |
| `DNS_LOCAL_DOMAIN`                            | the base domain             | Domain the DNS server of config-ui is responsible for                                                       |
| `GF_SERVER_ROOT_URL`                          | `https://grafana.<domain>/` | Address of Grafana                                                                                          |
| `INITIAL_ADMIN_EMAIL`                         | `admin@attraccess.org`      | User of Nginx Proxy Manager                                                                                 |
| `BACKUP_SCHEDULE`, `BACKUP_KEEP_*` and others | daily at 03:00              | See [restic sidecar](installation/backup-restore.md#balena-restic-sidecar)                                  |

**Passwords of your own.** You do not need these. Each one replaces a password the device would create:

| Variable                     | For                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `GF_SECURITY_ADMIN_PASSWORD` | Grafana                                                                                    |
| `INITIAL_ADMIN_PASSWORD`     | Nginx Proxy Manager, at least 8 characters                                                 |
| `RABBITMQ_DEFAULT_PASS`      | RabbitMQ, user `attraccess`                                                                |
| `CONFIG_UI_PASSWORD`         | config-ui, at least 12 characters                                                          |
| `MATTER_SIDECAR_AUTH_TOKEN`  | Connection to the Matter sidecar, 32 to 512 characters without spaces                      |
| `POSTGRES_PASSWORD`          | Database. Only before the first start: afterwards it has to be the password already in use |
| `DATABASE_URL`               | Only for a database on another server                                                      |

Values that appear as examples in the repository, such as `password`, are refused.

## Step by step

1. **Choose the domain**, for example `makerspace.example.org`. The tools get names below it.
2. **Prepare the backup target**, for example an S3 bucket with its own access key.
3. **Add the device to your fleet** and set the required variables, best before it starts for the first time.
4. **Point the domain to the device**, see [DNS and HTTPS](#dns-and-https).
5. **Wait for the first start.** The log of the service `setup` ends with `setup: every service has its values`, and later with `setup: done`. If a variable is missing, the log names it.
6. **Write down the passwords**, see [Show the passwords](#show-the-passwords).
7. Open `https://<domain>` and go through the [setup wizard](setup/first-time-setup.md). The address and the **trusted proxies** (`1`, because Nginx Proxy Manager is in front of Attraccess) are already set (see [Reverse proxies and the real client IP](settings/security.md#reverse-proxies-and-the-real-client-ip)).
8. **Run a first backup** and check that it is listed:

   ```bash
   balena-engine exec -it <backup container> attraccess-backup backup
   balena-engine exec -it <backup container> attraccess-backup snapshots
   ```

## Addresses

The device creates these addresses in Nginx Proxy Manager. For `makerspace.example.org`:

| Address                           | Opens                                     |
| --------------------------------- | ----------------------------------------- |
| `makerspace.example.org`          | Attraccess                                |
| `grafana.makerspace.example.org`  | Grafana                                   |
| `config.makerspace.example.org`   | config-ui: DNS, Prometheus and the status |
| `rabbitmq.makerspace.example.org` | RabbitMQ                                  |
| `proxy.makerspace.example.org`    | Nginx Proxy Manager                       |
| `zigbee.makerspace.example.org`   | Zigbee2MQTT                               |
| `mail.makerspace.example.org`     | Mailpit                                   |

Each address is created once. You can change or delete it in Nginx Proxy Manager, and the device leaves it alone afterwards. An address that already exists there is not touched. If the data of Nginx Proxy Manager is lost, delete the file `/data/proxy.json` in the service `config-ui` and restart it: it then creates the addresses again. Zigbee2MQTT and Mailpit have no login of their own, so Nginx Proxy Manager asks for one.

The tab **Domain** in config-ui shows the state of the addresses, the certificate and the DNS records. As long as the domain does not work yet, open config-ui at `http://<IP address of the device>:5380` and Nginx Proxy Manager at `http://<IP address of the device>:81`.

## Show the passwords

Open a terminal of the service `config-ui` in the balena dashboard, or connect from your computer:

```bash
balena ssh <uuid> config-ui
```

Then run:

```bash
attraccess-passwords
```

It prints the address, user and password of every tool, the main secret and the last used backup password. It only works in an interactive terminal, and the passwords do not appear in any log.

> [!IMPORTANT]
> Keep the **main secret** and the **backup password** in a password manager, not only on the device. You need the backup password to restore a backup on a new device.

To use a password of your own, set its variable instead of changing the password in the tool: the device needs these logins itself. RabbitMQ gets its password again at every start. If you changed the password of Grafana or Nginx Proxy Manager in the tool, the log of `setup` says that the login of this device does not work: set the variable to the password you want, and the device uses it from then on. Users you added there yourself stay as they are.

**MQTT:** use the server `rabbitmq`, port `1883`, the user `attraccess` and the RabbitMQ password from the list for the [MQTT server](devices/mqtt/server-setup.md) in Attraccess. Better give every other MQTT device a login of its own in RabbitMQ.

**Zigbee2MQTT** starts with a setup page on a new device. Enter `mqtt://rabbitmq:1883` as the MQTT server there, with the user `attraccess` and the RabbitMQ password. If that password changes later, the device enters the new one itself.

To use the Zigbee devices in Attraccess, install the [Zigbee2MQTT plugin](plugins/zigbee2mqtt/overview.md) and connect it to this MQTT server.

## DNS and HTTPS

The domain and all names below it have to lead to the device, and the browser needs a valid certificate for them.

### With Hetzner

If the DNS zone of your domain is at Hetzner, the device does both itself:

1. In the [Hetzner Console](https://console.hetzner.com), open the project that holds the DNS zone and create an API token with read and write access under **Security → API tokens**. Tokens of the old DNS Console do not work.
2. Set `HETZNER_API_TOKEN`, and `HETZNER_DNS_UPDATER_ENABLED=true`.

The device points the domain and `*.<domain>` to its address in the local network and requests one certificate for both from Let's Encrypt. This works without opening a port to the internet. Leave out `HETZNER_DNS_UPDATER_ENABLED` if you want to manage the DNS records yourself; the certificate only needs the token. The device finds the zone by its name, `HETZNER_ZONE_ID` is no longer needed.

If a certificate request failed, a new `HETZNER_API_TOKEN` makes the device try again at once. If you replace the token later, enter the new one in Nginx Proxy Manager too, at the certificate: it keeps the token it was created with for the renewals.

### With another provider

1. Create two A records at your provider, `<domain>` and `*.<domain>`, both with the IP address of the device. Give the device a fixed address in your router. Instead you can switch on the DNS server of config-ui with `DNS_SERVER_ENABLED=true`, enter the names there and use the device as DNS server in your network.
2. Open Nginx Proxy Manager at `http://<IP address of the device>:81` and add a certificate for `<domain>` and `*.<domain>`: from Let's Encrypt with a **DNS challenge** if your provider is in the list, or a certificate you already have.
3. Select the certificate for every proxy host and switch on **Force SSL**.

## Replace a device

The backup contains the database, the files and the main secret. A new device needs only the variables of the old one:

1. Switch the old device off. Two devices must not use the same domain or the same backup repository at the same time.
2. Add the new device and set **the same variables**: `ATTRACCESS_BASE_DOMAIN`, all `BACKUP_*` variables with the credentials of the target, and every optional variable the old device had.
3. Wait until `setup` has logged `done`. Stop all services except `postgres` and `backup`.
4. Open a terminal of the service `backup`, look up the last snapshot of the old device and restore it:

   ```bash
   attraccess-backup snapshots
   attraccess-backup restore --force <snapshot id>
   ```

   Do this before the first nightly backup of the new device.

5. **Restart all services**, or the whole device. The device takes over the restored main secret, and with it the passwords of the old device.

[Restoring with the sidecar](installation/backup-restore.md#restoring-with-the-sidecar) explains the details.

## Changing the main secret

You only need this when somebody may have seen the main secret. It also changes every password the device created. What everyone has to do again afterwards is in [Changing the main secret](settings/security.md#changing-the-main-secret).

1. Run a backup: `attraccess-backup backup` in a terminal of the service `backup`.
2. Open a terminal of the service `attraccess` in the balena dashboard and check first that everything can be read. This changes nothing:

   ```bash
   node /app/dist/apps/api/scripts/main-secret.mjs change --dry-run
   ```

3. Run the command again without `--dry-run`. Attraccess may keep running.
4. Restart the whole device right afterwards. The service `setup` sets the new passwords, and Attraccess encrypts its data with the new main secret.
5. Show the [passwords](#show-the-passwords), store the new ones and run a new backup. MQTT devices that sign in as `attraccess` need the new RabbitMQ password.

## Troubleshooting

Look at the log of the service `setup` first. After `STOPPED` it tries again by itself; nothing was changed when the message says so.

| Message in the log                                                                                                                                     | What to do                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `This new device is missing …`                                                                                                                         | Set the variables it names as device variables.                                                                                                                                                                                        |
| `ATTRACCESS_BASE_DOMAIN must be a host name only`                                                                                                      | Enter only the name, for example `makerspace.example.org`, without `https://`, port, path or `*.`.                                                                                                                                     |
| `… still has the value of an example`                                                                                                                  | Delete the variable, or set a password of your own.                                                                                                                                                                                    |
| `… must be a single line`                                                                                                                              | The password contains a line break. Enter it again.                                                                                                                                                                                    |
| `CONFIG_UI_PASSWORD needs at least 12 characters`, `INITIAL_ADMIN_PASSWORD needs at least 8 characters`, `MATTER_SIDECAR_AUTH_TOKEN needs 32 to 512 …` | Choose a longer value, or delete the variable.                                                                                                                                                                                         |
| `POSTGRES_PASSWORD (or the password in DATABASE_URL) is not the password of the database on this device`                                               | Delete the variable. The device then uses its own password.                                                                                                                                                                            |
| `POSTGRES_PASSWORD and the password in DATABASE_URL differ`                                                                                            | Delete `DATABASE_URL`.                                                                                                                                                                                                                 |
| `DATABASE_URL is not a valid connection URL`                                                                                                           | Correct it, for example `postgres://user:password@host:5432/database`. Special characters in the password have to be percent-encoded.                                                                                                  |
| `None of the known passwords opens the database on this device`                                                                                        | Set `POSTGRES_PASSWORD` to the password the database has now.                                                                                                                                                                          |
| `The database cannot be reached`                                                                                                                       | The log of the service `postgres` shows the cause, often a full or damaged SD card.                                                                                                                                                    |
| `The main secret of this device is missing`                                                                                                            | Restore a backup, it contains the main secret. The device does not create a new one, because its data could not be read with it.                                                                                                       |
| `The main secret file in … is damaged`, `The main secret in … cannot be read`                                                                          | Restore a backup, it contains the main secret. Do not delete the file.                                                                                                                                                                 |
| `This device still keeps its data in SQLite`                                                                                                           | See [Update a balena device](installation/balena-update.md#before-you-start).                                                                                                                                                          |
| `STOPPED by an unexpected error`                                                                                                                       | The device tries again by itself. If the message stays, report it with the complete line on [GitHub](https://github.com/Attraccess/Attraccess/issues).                                                                                 |
| `WARNING: Grafana has no administrator …`, `WARNING: Nginx Proxy Manager has no user …`                                                                | You renamed or deleted this user. Use your own login, or set `GF_SECURITY_ADMIN_USER` to its name. For Nginx Proxy Manager, set `INITIAL_ADMIN_EMAIL` and `INITIAL_ADMIN_PASSWORD` to it, so that the device can create the addresses. |
| `WARNING: … the login of this device does not work`                                                                                                    | The password was changed or the user was renamed in the tool. Set the variable the message names to the password you want or to the new name.                                                                                          |
| `WARNING: … no answer within 10 minutes`                                                                                                               | The service is slow or does not start. Its log shows the cause. The password may be right: restart the device once the service runs.                                                                                                   |
| `attraccess: waiting for the setup service`                                                                                                            | The log of `setup` names the cause. If it says `done`, a variable is set for a single service only: set it for all services.                                                                                                           |
| `attraccess: waiting for the backup service`                                                                                                           | The log of `backup` names the missing or invalid setting.                                                                                                                                                                              |

Messages of the service `config-ui`:

| Message in the log                                                | What to do                                                                                                                                                 |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `waiting for the Nginx Proxy Manager login`                       | Normal for a few minutes after a start. If it stays, compare the user and password in Nginx Proxy Manager with `attraccess-passwords`.                     |
| `the Nginx Proxy Manager account uses two-factor login`           | The device cannot create addresses with this account. Create them yourself, or switch two-factor login off for it.                                         |
| `… is already set up in Nginx Proxy Manager; leaving it as it is` | Nothing to do. The device keeps your own proxy host and does not change it.                                                                                |
| `the proxy hosts for … are set up without HTTPS`                  | Add a certificate, see [DNS and HTTPS](#dns-and-https).                                                                                                    |
| `the proxy hosts are set up, but without a certificate`           | The message `could not get a certificate` above it names the cause, and this one the time of the next attempt.                                             |
| `HETZNER_API_TOKEN is not set`                                    | Set the token, or delete `HETZNER_DNS_UPDATER_ENABLED`.                                                                                                    |
| `Hetzner rejected HETZNER_API_TOKEN`                              | Create a new token with read and write access and set it, see [DNS and HTTPS](#dns-and-https).                                                             |
| `no DNS zone for … in the Hetzner project of HETZNER_API_TOKEN`   | Create the token in the project that holds the DNS zone.                                                                                                   |
| `could not get a certificate for …`                               | The rest of the message names the cause. The device tries again after 1, 2, 4 and then 8 hours, or at once with a new token, but at most five times a day. |
| `could not find the LAN address of this device`                   | Check the network, or set `HETZNER_FORCE_IP`.                                                                                                              |

## See also

- [Update a balena device](installation/balena-update.md)
- [Backup & Restore](installation/backup-restore.md#balena-restic-sidecar)
- [Prometheus and Grafana](monitoring/prometheus-grafana.md)
- [Matter: operator guide](plugins/matter/operator.md)
