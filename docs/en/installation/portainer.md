# Installation with Portainer

<!-- llms-description: Installs Attraccess as a stack in Portainer: paste the stack, enter the variables, deploy, set up and update later. -->

Portainer manages Docker by clicking instead of typing. If you already have it, you can install Attraccess in a few minutes.

```mermaid
flowchart LR
  accTitle: The steps in Portainer
  A[Add a stack] --> B[Paste the file]
  B --> C[Enter the variables]
  C --> D[Deploy and open]
```

## 1. Create a Stack

1. In Portainer, open your environment and go to **Stacks** → **Add stack**.
2. Enter a name, for example `attraccess`.
3. Paste this into the **Web editor**:

   ```yaml
   services:
     attraccess:
       image: ghcr.io/attraccess/attraccess:latest
       ports:
         - '3000:3000'
       volumes:
         - attraccess-storage:/app/storage
       environment:
         - DATABASE_URL=postgres://attraccess:${POSTGRES_PASSWORD}@postgres:5432/attraccess
         - TZ=${TZ:-UTC}
       depends_on:
         postgres:
           condition: service_healthy
       restart: unless-stopped

     postgres:
       image: postgres:18.7-alpine
       environment:
         - POSTGRES_USER=attraccess
         - POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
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

Below the editor, under **Environment variables**, add these:

| Name                | Value                                                    |
| ------------------- | -------------------------------------------------------- |
| `POSTGRES_PASSWORD` | A new password for the database, only letters and digits |
| `TZ`                | Your time zone, for example `Europe/Berlin`              |

You enter the address and all other settings in the browser.

To use one of the [other variables](installation/environment-variables.md), also add a line for it under `environment:` of the service `attraccess`.

## 3. Deploy the Stack

Click **Deploy the stack**. Portainer loads and starts everything.

## 4. First-Time Setup

Open `http://your-server:3000` in the browser and follow the [setup wizard](setup/first-time-setup.md). After that, [set up HTTPS](installation/ssl-setup.md) and a [backup](installation/backup-restore.md) of the database **and** the volume `attraccess-storage`: Attraccess keeps its [main secret](settings/security.md#main-secret) there.

## Updating the Stack

Read [Updating](installation/updating.md) and make a [backup](installation/backup-restore.md) first.

> [!WARNING]
> If your stack still sets variables such as `AUTH_SESSION_SECRET`, the update needs two starts. Read [Fewer environment variables](installation/updating.md#fewer-environment-variables) before you redeploy.

1. Go to **Stacks** → `attraccess` → **Editor**.
2. Click **Update the stack**.
3. Switch on **Re-pull image and redeploy** and confirm.

## See Also

- [Installation with Docker Compose](installation/docker-compose.md), also for the Matter sidecar and fail2ban
- [Environment variables](installation/environment-variables.md)
