# Schnellstart

<!-- llms-description: Schritt-für-Schritt-Anleitung, um Attraccess mit Docker Compose in wenigen Minuten zu starten und die Ersteinrichtung abzuschließen. -->

Bringen Sie Attraccess in wenigen Minuten auf Ihrem Computer oder Server zum Laufen. Sie müssen dafür Befehle in ein Terminal eingeben können.

```mermaid
flowchart LR
  accTitle: Von null zum laufenden Attraccess
  A["Eine Datei anlegen"] --> B["Starten"] --> C["Ersteinrichtung"] --> D["Anmelden"]
```

**Bevor Sie beginnen:** Installieren Sie [Docker](https://docs.docker.com/get-docker/), Docker Compose ist darin enthalten. Port 3000 muss frei sein.

## 1. Einen Ordner anlegen

```bash
mkdir attraccess && cd attraccess
```

## 2. Die Datei anlegen

Speichern Sie das als `docker-compose.yml` in dem Ordner:

```yaml
services:
  attraccess:
    image: ghcr.io/attraccess/attraccess:latest
    ports:
      - '3000:3000'
    volumes:
      - attraccess-storage:/app/storage
    environment:
      - AUTH_SESSION_SECRET=bitte-aendern-sie-diesen-wert
      - ATTRACCESS_URL=http://localhost:3000
      - DATABASE_URL=postgres://attraccess:bitte-aendern-sie-dieses-passwort@postgres:5432/attraccess
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  postgres:
    image: postgres:18.7-alpine
    environment:
      - POSTGRES_USER=attraccess
      - POSTGRES_PASSWORD=bitte-aendern-sie-dieses-passwort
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
> Ersetzen Sie vor dem ersten Start die beiden Platzhalter:
>
> - `bitte-aendern-sie-diesen-wert`: ein langer zufälliger Text. Er schützt Anmeldungen und gespeicherte Geheimnisse. Bewahren Sie ihn sicher auf und ändern Sie ihn später nicht.
> - `bitte-aendern-sie-dieses-passwort`: ein Passwort für die Datenbank, **an beiden Stellen dasselbe**. Verwenden Sie nur Buchstaben und Ziffern. Nach dem ersten Start lässt es sich hier nicht mehr ändern.
>
> `openssl rand -hex 32` erzeugt für beide einen guten Wert.

## 3. Starten

```bash
docker compose up -d
```

## 4. Einrichten

Öffnen Sie `http://localhost:3000` im Browser. Die [Ersteinrichtung](setup/first-time-setup.md) erscheint.

![Erster Schritt der Ersteinrichtung](../../_media/app/de/setup-wizard-start.webp)

Sie fragt nach Ihrer Adresse, Ihrem Mailserver, Ihrer Lizenz und Ihrem Administratorkonto.

## Nächste Schritte

- [Installation für den Alltag](installation/docker-compose.md)
- [HTTPS einrichten](installation/ssl-setup.md), nötig für Handys, Single Sign-on und Passkeys
- [Ihre erste Maschine anlegen](resources/creating-resources.md)
