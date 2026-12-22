# Installation with Portainer

<!-- llms-description: Installs Attraccess as a stack in Portainer, including environment variables, deployment, first-time setup and stack updates. -->

Portainer is a graphical management interface for Docker. If you already use Portainer, you can conveniently install Attraccess through it.

## Prerequisites

- Portainer is installed and accessible
- Docker is running on your server

## 1. Create a Stack

1. Open Portainer in your browser
2. Navigate to **Stacks** → **Add stack**
3. Give the stack a name, e.g. `attraccess`
4. Paste the following configuration in the **Web editor**:

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    ports:
      - '3000:3000'
    volumes:
      - attraccess-storage:/app/storage
    environment:
      - DATABASE_URL=postgres://attraccess:your-database-password@postgres:5432/attraccess
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  postgres:
    image: postgres:18.7-alpine
    environment:
      - POSTGRES_USER=attraccess
      - POSTGRES_PASSWORD=your-database-password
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

## 2. Set Environment Variables

As an alternative to inline variables, you can enter values individually in the **Environment variables** section. Attraccess requires one variable:

| Variable       | Value                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | `postgres://attraccess:<password>@postgres:5432/attraccess` (same password as the `postgres` service) |

You enter the address and all other settings in the browser. More variables can be found at [Environment Variables](installation/environment-variables.md).

## 3. Deploy the Stack

Click **Deploy the stack**. Portainer will pull the Docker image and start the container.

## 4. First-Time Setup

Open `http://your-server:3000` in your browser and follow the [Setup Wizard](setup/first-time-setup.md). Back up the `attraccess-storage` volume together with the database: Attraccess keeps its [main secret](settings/security.md#main-secret) there.

## Updating the Stack

> [!IMPORTANT]
> An installation whose stack still sets variables such as `AUTH_SESSION_SECRET` needs two starts for the update: see [Fewer environment variables](installation/updating.md#fewer-environment-variables) before you redeploy.

To update Attraccess:

1. Navigate to **Stacks** → `attraccess`
2. Click **Pull and redeploy**
3. Confirm the action

Details on updating can be found at [Updating](installation/updating.md).

## See Also

- [Docker Compose Installation](installation/docker-compose.md)
- [Environment Variables](installation/environment-variables.md)
- [First-Time Setup](setup/first-time-setup.md)
