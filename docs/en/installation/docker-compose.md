# Installation with Docker Compose

<!-- llms-description: Recommended production installation of Attraccess with Docker Compose, including project directory, environment variables and first start. -->

This guide describes the recommended installation of Attraccess for production use.

## Prerequisites

- Docker and Docker Compose v2 ([installation guide](https://docs.docker.com/get-docker/))
- A server with at least 512 MB RAM and 1 GB disk space
- (Optional) A domain with a DNS record pointing to your server

## 1. Set Up Project Directory

```bash
mkdir attraccess && cd attraccess
```

## 2. Create Environment Variables

Create a file called `.env`:

```bash
# Required
POSTGRES_PASSWORD=your-database-password

# Optional
LOG_LEVELS=error,warn,log
TZ=Europe/Berlin
# Matter (optional): one shared token for the Matter sidecar and Attraccess (openssl rand -base64 48)
#MATTER_SIDECAR_AUTH_TOKEN=
```

> [!TIP]
> Use letters and digits for `POSTGRES_PASSWORD` (e.g. `openssl rand -hex 24`): it becomes part of the database URL.

Attraccess stores its data in PostgreSQL. The image does not include a database, so the compose file below starts a `postgres` service next to it and passes the connection to Attraccess as `DATABASE_URL`. This is the only setting Attraccess needs here: it creates its [main secret](settings/security.md#main-secret) itself, in the `attraccess-storage` volume, and you enter the address and everything else in the browser.

All available variables are documented at [Environment Variables](installation/environment-variables.md).

## 3. Create Docker Compose File

Create a file called `docker-compose.yml`:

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

volumes:
  attraccess-storage:
  postgres-data:
```

## 4. Start

```bash
docker compose up -d
```

Check the status:

```bash
docker compose logs -f attraccess
```

The application is available at `http://your-server:3000`.

## 5. Complete First-Time Setup

Open the application in your browser and follow the [Setup Wizard](setup/first-time-setup.md).

Then set up a [backup](installation/backup-restore.md) of the database **and** the `attraccess-storage` volume. The volume holds the main secret, without which the stored credentials cannot be read.

## With Reverse Proxy (Recommended)

For HTTPS, we recommend using a reverse proxy. Here is an example with Nginx Proxy Manager:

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

Configure a proxy host in Nginx Proxy Manager (port 81):

- **Domain:** `attraccess.your-domain.com`
- **Forward Hostname:** `attraccess`
- **Forward Port:** `3000`
- **SSL:** Enable Let's Encrypt certificate

Open Attraccess at this address for the first-time setup. Afterwards, set the **trusted proxies** to `1` under **Settings → Security** (see [Reverse proxies and the real client IP](settings/security.md#reverse-proxies-and-the-real-client-ip)).

Details on SSL configuration can be found at [SSL Setup](installation/ssl-setup.md).

## Matter sidecar

The compose files above include the Matter sidecar, the Matter controller the [Matter plugin](plugins/matter/overview.md) talks to. Without the plugin it does nothing that affects Attraccess, and Attraccess never waits for it.

1. Add `MATTER_SIDECAR_AUTH_TOKEN` to `.env` (`openssl rand -base64 48`). Attraccess and the sidecar share it. Until it is set, the sidecar logs `Matter sidecar idle: ...` and Attraccess runs without Matter.
2. Run `docker compose up -d` again, then install the Matter plugin from the plugin marketplace.
3. Under **Settings → Matter → Infrastructure** the connection shows **Connected** and the settings are marked **Provided by the deployment**. There is no URL, token or certificate to enter.

The sidecar runs on the host network, because Matter needs mDNS and IPv6 on the LAN; Docker Desktop on macOS and Windows has no real host networking, so use a Linux host. It listens on port 8581 (`MATTER_SIDECAR_PORT`) on all host interfaces with HTTPS and the token. In a host firewall, **allow TCP 8581 from the Docker bridge networks** (Attraccess reaches the sidecar from its Docker network through the host gateway; for example `ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp`) and **block it from the internet** and other untrusted networks. A default-deny firewall (ufw, firewalld) without that rule blocks Attraccess too, and the Matter page shows **Degraded** – **Unavailable**. Its certificate is derived from the token, so nothing else needs configuring. With a nightly Attraccess image, set `MATTER_SIDECAR_IMAGE=ghcr.io/attraccess/matter-sidecar:next`. Details: [Matter operator guide](plugins/matter/operator.md).

## Brute-Force IP Banning with fail2ban

Attraccess ships an optional `fail2ban` service that watches the auth audit log and bans IPs that exceed the configured failure threshold. It is gated behind the `fail2ban` Compose profile so it does **not** start by default.

> [!IMPORTANT]
> fail2ban inserts iptables rules on the **host** kernel. It is therefore Linux-only. On Docker Desktop for macOS or Windows the container still starts but the bans are no-ops — use rate limiting (built-in, see [Security Settings](settings/security.md)) instead.

### Enable in production

```bash
docker compose --profile fail2ban up -d
```

### Tune via environment variables

| Variable                  | Default       | Description                                                 |
| ------------------------- | ------------- | ----------------------------------------------------------- |
| `F2B_ATTRACCESS_MAXRETRY` | `5`           | Failures from one IP inside `findtime` before banning.      |
| `F2B_ATTRACCESS_FINDTIME` | `900`         | Sliding window in seconds for counting failures.            |
| `F2B_ATTRACCESS_BANTIME`  | `900`         | Ban duration in seconds. `-1` = permanent.                  |
| `F2B_IPTABLES_CHAIN`      | `DOCKER-USER` | iptables chain the ban rules are written to.                |
| `F2B_LOG_LEVEL`           | `INFO`        | fail2ban server log level.                                  |
| `F2B_DB_PURGE_AGE`        | `1d`          | How long fail2ban keeps historical events in its SQLite DB. |

Bans are persisted to the `fail2ban-data` volume so they survive container restarts.

### Local dev

The same service is available in development but stays off unless you explicitly opt in with `--profile fail2ban`. Without the flag `docker compose up` ignores it entirely — your IP will not get banned while testing.

### Admin operations

See [Security Settings → fail2ban administration](settings/security.md#fail2ban-administration) for how to list current bans, unban an IP, and re-tune live.

## Next Steps

- [Environment Variables](installation/environment-variables.md) – All configuration options
- [SSL Setup](installation/ssl-setup.md) – Enable HTTPS
- [First-Time Setup](setup/first-time-setup.md) – Complete initial configuration
- [Backup & Restore](installation/backup-restore.md) – Back up your data
