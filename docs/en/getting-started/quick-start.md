# Quick Start

<!-- llms-description: Step-by-step guide to get Attraccess running in minutes with Docker Compose and complete the first-time setup. -->

Get Attraccess running on your computer or server in a few minutes. You need to be able to type commands into a terminal.

```mermaid
flowchart LR
  accTitle: From nothing to a running Attraccess
  A["Create one file"] --> B["Start it"] --> C["Setup wizard"] --> D["Sign in"]
```

**Before you start:** install [Docker](https://docs.docker.com/get-docker/), which includes Docker Compose. Port 3000 must be free.

## 1. Create a Folder

```bash
mkdir attraccess && cd attraccess
```

## 2. Create the File

Save this as `docker-compose.yml` in the folder:

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    ports:
      - '3000:3000'
    volumes:
      - attraccess-storage:/app/storage
    environment:
      - AUTH_SESSION_SECRET=please-change-this-value
      - ATTRACCESS_URL=http://localhost:3000
      - DATABASE_URL=postgres://attraccess:please-change-this-password@postgres:5432/attraccess
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  postgres:
    image: postgres:18.7-alpine
    environment:
      - POSTGRES_USER=attraccess
      - POSTGRES_PASSWORD=please-change-this-password
      - POSTGRES_DB=attraccess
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

> [!WARNING]
> Replace the two placeholders before the first start:
>
> - `please-change-this-value`: a long random text. It protects sign-ins and stored secrets. Keep it safe and do not change it later.
> - `please-change-this-password`: a database password, the **same in both places**. Use letters and digits only. It cannot be changed here after the first start.
>
> `openssl rand -hex 32` creates a good value for each.

## 3. Start

```bash
docker compose up -d
```

## 4. Set It Up

Open `http://localhost:3000` in your browser. The [setup wizard](setup/first-time-setup.md) appears.

![First step of the setup wizard](../../_media/app/en/setup-wizard-start.webp)

It asks for your address, your mail server, your license and your administrator account.

## Next Steps

- [Installation for everyday use](installation/docker-compose.md)
- [Set up HTTPS](installation/ssl-setup.md), needed for phones, single sign-on and passkeys
- [Create your first machine](resources/creating-resources.md)
