# Installation mit Portainer

<!-- llms-description: Attraccess als Stack in Portainer installieren: Stack einfügen, Variablen eintragen, bereitstellen, einrichten und später aktualisieren. -->

Mit Portainer verwalten Sie Docker per Mausklick statt mit Befehlen. Wenn Sie es schon haben, installieren Sie Attraccess in wenigen Minuten.

```mermaid
flowchart LR
  accTitle: Die Schritte in Portainer
  A[Stack anlegen] --> B[Datei einfügen]
  B --> C[Variablen eintragen]
  C --> D[Bereitstellen und öffnen]
```

## 1. Stack erstellen

1. Öffnen Sie in Portainer Ihre Umgebung und gehen Sie zu **Stacks** → **Add stack**.
2. Geben Sie einen Namen ein, zum Beispiel `attraccess`.
3. Fügen Sie dies in den **Web editor** ein:

   ```yaml
   services:
     attraccess:
       image: ghcr.io/attraccess/attraccess:latest
       ports:
         - '3000:3000'
       volumes:
         - attraccess-storage:/app/storage
       environment:
         - AUTH_SESSION_SECRET=${AUTH_SESSION_SECRET}
         - DATABASE_URL=postgres://attraccess:${POSTGRES_PASSWORD}@postgres:5432/attraccess
         - ATTRACCESS_URL=${ATTRACCESS_URL}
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

## 2. Umgebungsvariablen eintragen

Legen Sie unter dem Editor im Bereich **Environment variables** diese Werte an:

| Name                  | Wert                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| `AUTH_SESSION_SECRET` | Ein langer zufälliger Schlüssel, zum Beispiel aus `openssl rand -base64 32`                              |
| `POSTGRES_PASSWORD`   | Ein neues Passwort für die Datenbank, nur Buchstaben und Ziffern                                         |
| `ATTRACCESS_URL`      | Die Adresse, die später in den Browser eingegeben wird, zum Beispiel `https://attraccess.ihre-domain.de` |
| `TZ`                  | Ihre Zeitzone, zum Beispiel `Europe/Berlin`                                                              |

> [!WARNING]
> Bewahren Sie eine Kopie dieser Werte sicher auf und ändern Sie `AUTH_SESSION_SECRET` später nicht. Gespeicherte Passwörter und Kartenschlüssel lassen sich nur damit lesen.

Um eine der [anderen Variablen](installation/environment-variables.md) zu nutzen, ergänzen Sie dafür auch eine Zeile unter `environment:` des Dienstes `attraccess`.

## 3. Stack deployen

Klicken Sie auf **Deploy the stack**. Portainer lädt und startet alles.

## 4. Ersteinrichtung

Öffnen Sie `http://ihr-server:3000` im Browser und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md). [Richten Sie danach HTTPS ein](installation/ssl-setup.md).

## Stack aktualisieren

Lesen Sie zuerst [Aktualisierung](installation/updating.md) und erstellen Sie ein [Backup](installation/backup-restore.md).

1. Gehen Sie zu **Stacks** → `attraccess` → **Editor**.
2. Klicken Sie auf **Update the stack**.
3. Schalten Sie **Re-pull image and redeploy** ein und bestätigen Sie.

## Siehe auch

- [Installation mit Docker Compose](installation/docker-compose.md), auch für den Matter-Sidecar und fail2ban
- [Umgebungsvariablen](installation/environment-variables.md)
