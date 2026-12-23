# Choose Your Installation

<!-- llms-description: Which way to install Attraccess fits you (Docker Compose, Portainer, Coolify or balena), what runs where, and the first steps for Coolify and balena. -->

Attraccess runs in Docker, on a server in your space or on the internet. There are four ways to install it. All of them give you the same Attraccess.

```mermaid
flowchart TD
  accTitle: Which installation fits you
  A{What do you already use?} -->|Nothing yet, or a plain server| B[Docker Compose]
  A -->|Portainer| C[Portainer]
  A -->|Coolify| D[Coolify]
  A -->|A small device on site, managed from afar| E[balena]
```

| Way                                              | Good for                                                                | What is included                                                                                                               |
| ------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [Docker Compose](installation/docker-compose.md) | Most people. One file, a few commands.                                  | Attraccess, database. You add the rest when you need it.                                                                       |
| [Portainer](installation/portainer.md)           | You prefer clicking and already have Portainer.                         | Attraccess, database                                                                                                           |
| [Coolify](#coolify)                              | You already run a Coolify server.                                       | Also HTTPS, an MQTT server, Zigbee2MQTT, monitoring                                                                            |
| [balena](#balena)                                | A Raspberry Pi or mini PC in the workshop, managed through balenaCloud. | Also a proxy, an MQTT server, Zigbee2MQTT, monitoring, [nightly backups](installation/backup-restore.md#balena-restic-sidecar) |

New here? Take Docker Compose.

## What Runs Where

```mermaid
flowchart LR
  accTitle: The parts of an installation
  B[Browser and readers] -->|HTTPS| P[Reverse proxy]
  P --> A[Attraccess]
  A --> D[(PostgreSQL)]
  A --> F[(Storage)]
```

| Part              | Job                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------- |
| **Reverse proxy** | Takes requests from outside and adds [HTTPS](installation/ssl-setup.md). Recommended. |
| **Attraccess**    | The app itself: web pages, rules, readers, flows.                                     |
| **PostgreSQL**    | The database: users, resources, sessions, bookings, settings.                         |
| **Storage**       | A folder for pictures, documents and installed plugins.                               |

The database and the storage are your data. Both belong in every [backup](installation/backup-restore.md).

## Coolify

1. In Coolify, create a new resource of the type **Docker Compose** and paste [`coolify.docker-compose.yml`](https://github.com/Attraccess/Attraccess/blob/main/coolify.docker-compose.yml).
2. Under `environment:` of the service `attraccess`, add the line `- TRUST_PROXY=1`. Without it, Attraccess takes all visitors for [one and the same address](settings/security.md#reverse-proxies-and-the-real-client-ip).
3. Set the domain of the service `attraccess`. Coolify creates all passwords and secrets by itself.
4. Deploy, open the domain and follow the [setup wizard](setup/first-time-setup.md).
5. Set up [backups](installation/backup-restore.md#coolify) and [monitoring](monitoring/prometheus-grafana.md).

What you can change is listed under [Environment Variables](installation/environment-variables.md#coolify).

> [!WARNING]
> The stack opens the MQTT server on the ports 1883, 5672 and 15675 of your server. Close them in the firewall for networks you don't trust.

## balena

With balena, small devices belong to a group, a **fleet**. Whoever runs the fleet builds the releases from `docker-compose.balena.yml`; you set up your device in balenaCloud.

1. Before the first start, set these variables for the **device**:

   | Variable                                  | Why                                                                                                                     |
   | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
   | `AUTH_SESSION_SECRET`                     | Protects sign-ins and stored passwords. The stack brings only a placeholder. Create one with `openssl rand -base64 32`. |
   | `POSTGRES_PASSWORD` and `DATABASE_URL`    | The [database password](installation/environment-variables.md#postgresql-on-balena), the same in both                   |
   | `BACKUP_REPOSITORY` and `BACKUP_PASSWORD` | Where [backups](installation/backup-restore.md#balena-restic-sidecar) go. **Without them Attraccess does not start.**   |
   | `TRUST_PROXY=1`                           | Lets Attraccess see the [real addresses of visitors](settings/security.md#reverse-proxies-and-the-real-client-ip)       |

2. Open port 81 of the device in the browser and add a proxy host for `attraccess`, port 3000, as in the [SSL guide](installation/ssl-setup.md#nginx-proxy-manager).
3. Open Attraccess and follow the [setup wizard](setup/first-time-setup.md).

More variables for balena devices are listed under [Environment Variables](installation/environment-variables.md#balena).

### Restart or shut down the device

With a balena API token in the variable `MY_BALENA_API_TOKEN`, the page **Balena** in the menu has the buttons **Reboot** and **Shutdown**. The page needs a license with the module `balena`.

> [!WARNING]
> After **Shutdown**, Attraccess stays off until someone switches the device on again on site.

## Next Steps

- [First-time setup](setup/first-time-setup.md)
- [Updating](installation/updating.md)
- [Backup & Restore](installation/backup-restore.md)
