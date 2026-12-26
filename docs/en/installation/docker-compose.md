# Installation with Docker Compose

<!-- llms-description: Step-by-step installation of Attraccess with Docker Compose, plus the parts you can add: reverse proxy with HTTPS, Matter sidecar and fail2ban. -->

This is the recommended way to install Attraccess. You create two files, run one command and open the page. Not sure whether it is right for you? See [Choose Your Installation](installation/overview.md).

```mermaid
flowchart LR
  accTitle: The steps of the installation
  A[Create a folder] --> B[Write .env]
  B --> C[Write docker-compose.yml]
  C --> D[Start and open]
```

## Prerequisites

- A server with at least 512 MB of memory and 1 GB of disk space
- Docker with Docker Compose v2 ([how to install it](https://docs.docker.com/get-docker/))
- Best with a domain that points to your server

## 1. Set Up Project Directory

```bash
mkdir attraccess && cd attraccess
```

## 2. Create Environment Variables

Create a file named `.env` in this folder:

```bash
POSTGRES_PASSWORD=your-database-password
TZ=Europe/Berlin
```

| Value               | What to enter                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | A new password for the database, only letters and digits. Create one with `openssl rand -hex 24`. |
| `TZ`                | Your time zone, for emails, reservations and the clocks of the readers                            |

Attraccess creates its [main secret](settings/security.md#main-secret) itself, and you enter the address and everything else in the browser. There are more variables, but you don't need them now: [all environment variables](installation/environment-variables.md).

## 3. Create Docker Compose File

Create a file named `docker-compose.yml` in the same folder. It starts Attraccess, its database and the [Matter sidecar](#matter-sidecar), which does nothing until you set it up.

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    ports:
      - '3000:3000'
    volumes:
      - attraccess-storage:/app/storage
    env_file:
      - .env
    environment:
      DATABASE_URL: postgres://attraccess:${POSTGRES_PASSWORD}@postgres:5432/attraccess
      # The Matter plugin's sidecar connection (see "Matter sidecar" below)
      MATTER_SIDECAR_URL: https://host.docker.internal:${MATTER_SIDECAR_PORT:-8581}
      MATTER_SIDECAR_AUTH_TOKEN: ${MATTER_SIDECAR_AUTH_TOKEN:-}
      SLICER_SIDECAR_URL: ${SLICER_SIDECAR_URL:-}
      SLICER_SIDECAR_AUTH_TOKEN: ${SLICER_SIDECAR_AUTH_TOKEN:-}
    extra_hosts:
      - 'host.docker.internal:host-gateway'
    networks: [default, slicer]
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  # Matter sidecar for the Matter plugin. Linux hosts only (host networking); idle until the token is set.
  matter-sidecar:
    image: ${MATTER_SIDECAR_IMAGE:-ghcr.io/attraccess/matter-sidecar:latest}
    network_mode: host
    environment:
      MATTER_SIDECAR_AUTH_TOKEN: ${MATTER_SIDECAR_AUTH_TOKEN:-}
      MATTER_SIDECAR_PORT: ${MATTER_SIDECAR_PORT:-8581}
      MATTER_SIDECAR_BIND_HOST: 0.0.0.0
      MATTER_SIDECAR_ALLOWED_HOSTS: host.docker.internal
    healthcheck:
      test: ['CMD', 'node', '/app/healthcheck.js']
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 20s
    stop_grace_period: 15s
    mem_limit: 512m # tunable
    restart: unless-stopped

  # Optional: slicing for the 3D Printers plugin (see "Slicer" below). Only started with the profile "slicer".
  slicer-sidecar:
    profiles: [slicer]
    image: ${SLICER_SIDECAR_IMAGE:-ghcr.io/attraccess/slicer-sidecar:latest}
    environment:
      SLICER_SIDECAR_AUTH_TOKEN: ${SLICER_SIDECAR_AUTH_TOKEN:-}
    networks: [slicer]
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 512
    read_only: true
    tmpfs:
      - /tmp:exec,size=2g
    stop_grace_period: 15s
    mem_limit: 4g # tunable
    restart: unless-stopped

  postgres:
    image: postgres:18.7-alpine
    environment:
      POSTGRES_USER: attraccess
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: attraccess
    volumes:
      - postgres-data:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U attraccess -d attraccess']
      interval: 10s
      timeout: 5s
      retries: 5
    restart: unless-stopped

networks:
  default:
  # Only Attraccess and the slicer: the slicer reaches neither the internet nor the database.
  slicer:
    internal: true

volumes:
  attraccess-storage:
  postgres-data:
```

## 4. Start

```bash
docker compose up -d
```

The first start takes a minute or two. Watch it with `docker compose logs -f attraccess`.

## 5. Complete First-Time Setup

Open `http://your-server:3000` in the browser and follow the [setup wizard](setup/first-time-setup.md).

Then set up a [backup](installation/backup-restore.md) of the database **and** the volume `attraccess-storage`. The volume holds the [main secret](settings/security.md#main-secret). Without it, stored passwords and card keys cannot be read.

## With Reverse Proxy (Recommended)

A reverse proxy gives Attraccess an address with HTTPS. Single sign-on, passkeys and the app on phones need it. This file also contains Nginx Proxy Manager, which you set up by clicking.

1. Replace the content of `docker-compose.yml` with the file below.
2. Run `docker compose up -d`.
3. Create the proxy host with a certificate as shown under [SSL Setup](installation/ssl-setup.md#nginx-proxy-manager).
4. Open Attraccess at this address and follow the [setup wizard](setup/first-time-setup.md).
5. Set the **Trusted proxies** to `1` under **Settings → Security**, so that Attraccess sees the [real addresses of visitors](settings/security.md#reverse-proxies-and-the-real-client-ip).

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    expose:
      - '3000'
    volumes:
      - attraccess-storage:/app/storage
    env_file:
      - .env
    environment:
      DATABASE_URL: postgres://attraccess:${POSTGRES_PASSWORD}@postgres:5432/attraccess
      # The Matter plugin's sidecar connection (see "Matter sidecar" below)
      MATTER_SIDECAR_URL: https://host.docker.internal:${MATTER_SIDECAR_PORT:-8581}
      MATTER_SIDECAR_AUTH_TOKEN: ${MATTER_SIDECAR_AUTH_TOKEN:-}
    extra_hosts:
      - 'host.docker.internal:host-gateway'
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  # Matter sidecar for the Matter plugin. Linux hosts only (host networking); idle until the token is set.
  matter-sidecar:
    image: ${MATTER_SIDECAR_IMAGE:-ghcr.io/attraccess/matter-sidecar:latest}
    network_mode: host
    environment:
      MATTER_SIDECAR_AUTH_TOKEN: ${MATTER_SIDECAR_AUTH_TOKEN:-}
      MATTER_SIDECAR_PORT: ${MATTER_SIDECAR_PORT:-8581}
      MATTER_SIDECAR_BIND_HOST: 0.0.0.0
      MATTER_SIDECAR_ALLOWED_HOSTS: host.docker.internal
    healthcheck:
      test: ['CMD', 'node', '/app/healthcheck.js']
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 20s
    stop_grace_period: 15s
    mem_limit: 512m # tunable
    restart: unless-stopped

  postgres:
    image: postgres:18.7-alpine
    environment:
      POSTGRES_USER: attraccess
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: attraccess
    volumes:
      - postgres-data:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U attraccess -d attraccess']
      interval: 10s
      timeout: 5s
      retries: 5
    restart: unless-stopped

  proxy:
    image: jc21/nginx-proxy-manager:latest
    ports:
      - '80:80'
      - '443:443'
      - '81:81'
    volumes:
      - proxy-data:/data
      - proxy-letsencrypt:/etc/letsencrypt
    restart: unless-stopped

volumes:
  attraccess-storage:
  postgres-data:
  proxy-data:
  proxy-letsencrypt:
```

## Matter sidecar

Only needed for the [Matter plugin](plugins/matter/overview.md), for example for door locks and lights with Matter. The sidecar is already in the files above. It needs a **Linux** server; Docker Desktop on macOS and Windows does not work.

1. Create a token with `openssl rand -base64 48` and add it to `.env` as `MATTER_SIDECAR_AUTH_TOKEN=<token>`.
2. Run `docker compose up -d` again.
3. Install the Matter plugin under **Settings → Plugins**.
4. Under **Settings → Matter → Infrastructure**, the connection shows **Connected** and **Provided by the deployment**. You don't have to enter anything.

> [!WARNING]
> The sidecar listens on port 8581 of the server. Block this port for the internet, but allow it for the Docker networks, for example with `ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp`. If your firewall blocks it completely, the Matter page shows **Degraded** – **Unavailable**.

With a nightly image of Attraccess, also set `MATTER_SIDECAR_IMAGE=ghcr.io/attraccess/matter-sidecar:next`. More: [Matter operator guide](plugins/matter/operator.md).

## Slicer

Only needed to slice models in Attraccess with the [3D Printers plugin](plugins/printers/overview.md). It is not started unless you switch it on. The image is about 500 MB to download and 2 GB on disk; plan 2 GB of free memory.

1. Create a token with `openssl rand -base64 48` and add these lines to `.env`:

   ```bash
   COMPOSE_PROFILES=slicer
   SLICER_SIDECAR_URL=https://slicer-sidecar:8582
   SLICER_SIDECAR_AUTH_TOKEN=<token>
   ```

2. Run `docker compose up -d` again.
3. Under **Settings → 3D Printers**, the slicer shows **Connected**.

With a nightly image of Attraccess, also set `SLICER_SIDECAR_IMAGE=ghcr.io/attraccess/slicer-sidecar:next`. More: [Set up the slicer](plugins/printers/slicer.md).

## Brute-Force IP Banning with fail2ban

Attraccess already [slows down password guessing](settings/security.md) by itself. If your server is open to the internet, fail2ban can also block such addresses completely in the firewall.

```mermaid
flowchart LR
  accTitle: How fail2ban blocks an address
  A[Failed sign-ins] --> B[Log of Attraccess]
  B --> C[fail2ban counts them]
  C --> D[Firewall blocks the address]
```

> [!WARNING]
> fail2ban works only on **Linux** servers. Behind a reverse proxy, set the [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip) first. Otherwise fail2ban blocks the proxy and with it everyone.

1. Load the rules into the folder of your `docker-compose.yml`:

   ```bash
   mkdir -p fail2ban/jail.d fail2ban/filter.d
   BASE=https://raw.githubusercontent.com/Attraccess/Attraccess/main/fail2ban
   curl -fsSL $BASE/entrypoint.sh -o fail2ban/entrypoint.sh
   curl -fsSL $BASE/jail.d/attraccess.conf -o fail2ban/jail.d/attraccess.conf
   curl -fsSL $BASE/filter.d/attraccess-auth.conf -o fail2ban/filter.d/attraccess-auth.conf
   chmod +x fail2ban/entrypoint.sh
   ```

2. Add this service and this volume to your `docker-compose.yml`:

   ```yaml
   services:
     fail2ban:
       image: crazymax/fail2ban:1.1.0
       restart: unless-stopped
       network_mode: host
       cap_add:
         - NET_ADMIN
         - NET_RAW
       entrypoint: ['/usr/local/bin/attraccess-fail2ban-entrypoint.sh']
       environment:
         TZ: ${TZ:-UTC}
         F2B_LOG_LEVEL: ${F2B_LOG_LEVEL:-INFO}
         F2B_DB_PURGE_AGE: ${F2B_DB_PURGE_AGE:-1d}
         F2B_IPTABLES_CHAIN: ${F2B_IPTABLES_CHAIN:-DOCKER-USER}
         F2B_ATTRACCESS_MAXRETRY: ${F2B_ATTRACCESS_MAXRETRY:-5}
         F2B_ATTRACCESS_FINDTIME: ${F2B_ATTRACCESS_FINDTIME:-900}
         F2B_ATTRACCESS_BANTIME: ${F2B_ATTRACCESS_BANTIME:-900}
       volumes:
         - ./fail2ban/jail.d:/etc/attraccess/jail.d:ro
         - ./fail2ban/filter.d:/etc/attraccess/filter.d:ro
         - ./fail2ban/entrypoint.sh:/usr/local/bin/attraccess-fail2ban-entrypoint.sh:ro
         - fail2ban-data:/data
         - /var/lib/docker/containers:/var/lib/docker/containers:ro
       depends_on:
         - attraccess

   volumes:
     fail2ban-data:
   ```

3. Run `docker compose up -d`.

To see blocked addresses or unblock one, see [fail2ban administration](settings/security.md#fail2ban-administration).

### Change the limits

Set these variables in `.env`, then run `docker compose up -d --force-recreate fail2ban`.

| Variable                  | Default       | What it does                                                         |
| ------------------------- | ------------- | -------------------------------------------------------------------- |
| `F2B_ATTRACCESS_MAXRETRY` | `5`           | Block after this many failures …                                     |
| `F2B_ATTRACCESS_FINDTIME` | `900`         | … within this many seconds                                           |
| `F2B_ATTRACCESS_BANTIME`  | `900`         | How long the address stays blocked, in seconds. `-1` means for good. |
| `F2B_IPTABLES_CHAIN`      | `DOCKER-USER` | The firewall list the blocks go into                                 |
| `F2B_LOG_LEVEL`           | `INFO`        | How much fail2ban writes into its log                                |
| `F2B_DB_PURGE_AGE`        | `1d`          | How long fail2ban remembers old events                               |

Blocks survive a restart; they are kept in the volume `fail2ban-data`.

## Next Steps

- [First-time setup](setup/first-time-setup.md)
- [SSL Setup](installation/ssl-setup.md)
- [Backup & Restore](installation/backup-restore.md)
- [Updating](installation/updating.md)
