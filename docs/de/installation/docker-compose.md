# Installation mit Docker Compose

<!-- llms-description: Empfohlene Produktivinstallation von Attraccess mit Docker Compose, inklusive Projektverzeichnis, Umgebungsvariablen und erstem Start. -->

Diese Anleitung beschreibt die empfohlene Installation von Attraccess für den produktiven Betrieb.

## Voraussetzungen

- Docker und Docker Compose v2 ([Installationsanleitung](https://docs.docker.com/get-docker/))
- Ein Server mit mindestens 512 MB RAM und 1 GB Speicherplatz
- (Optional) Eine Domain mit DNS-Eintrag, der auf Ihren Server zeigt

## 1. Projektverzeichnis einrichten

```bash
mkdir attraccess && cd attraccess
```

## 2. Umgebungsvariablen erstellen

Erstellen Sie eine Datei `.env`:

```bash
# Pflicht
POSTGRES_PASSWORD=ihr-datenbankpasswort

# Optional
LOG_LEVELS=error,warn,log
TZ=Europe/Berlin
# Matter (optional): ein gemeinsames Token für den Matter-Sidecar und Attraccess (openssl rand -base64 48)
#MATTER_SIDECAR_AUTH_TOKEN=
```

> [!TIP]
> Verwenden Sie für `POSTGRES_PASSWORD` nur Buchstaben und Ziffern (z.B. `openssl rand -hex 24`): Es wird Teil der Datenbank-URL.

Attraccess speichert seine Daten in PostgreSQL. Das Image enthält keine Datenbank, deshalb startet die folgende Compose-Datei neben Attraccess einen `postgres`-Dienst und übergibt die Verbindung als `DATABASE_URL`. Mehr braucht Attraccess hier nicht: Sein [Hauptgeheimnis](settings/security.md#hauptgeheimnis) legt es selbst an, im Volume `attraccess-storage`, und die Adresse und alles Weitere tragen Sie im Browser ein.

Alle verfügbaren Variablen finden Sie unter [Umgebungsvariablen](installation/environment-variables.md).

## 3. Docker-Compose-Datei erstellen

Erstellen Sie eine Datei `docker-compose.yml`:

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
      # Verbindung des Matter-Plugins zum Sidecar (siehe „Matter-Sidecar“ unten)
      MATTER_SIDECAR_URL: https://host.docker.internal:${MATTER_SIDECAR_PORT:-8581}
      MATTER_SIDECAR_AUTH_TOKEN: ${MATTER_SIDECAR_AUTH_TOKEN:-}
    extra_hosts:
      - 'host.docker.internal:host-gateway'
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  # Matter-Sidecar für das Matter-Plugin. Nur Linux-Hosts (Host-Netzwerk); wartet, bis das Token gesetzt ist.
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
    mem_limit: 512m # anpassbar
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

## 4. Starten

```bash
docker compose up -d
```

Prüfen Sie den Status:

```bash
docker compose logs -f attraccess
```

Die Anwendung ist verfügbar unter `http://ihr-server:3000`.

## 5. Ersteinrichtung durchführen

Öffnen Sie die Anwendung im Browser und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md).

Richten Sie danach ein [Backup](installation/backup-restore.md) der Datenbank **und** des Volumes `attraccess-storage` ein. Das Volume enthält das Hauptgeheimnis, ohne das sich die gespeicherten Zugangsdaten nicht lesen lassen.

## Mit Reverse Proxy (empfohlen)

Für HTTPS empfehlen wir einen Reverse Proxy. Hier ein Beispiel mit Nginx Proxy Manager:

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
      # Verbindung des Matter-Plugins zum Sidecar (siehe „Matter-Sidecar“ unten)
      MATTER_SIDECAR_URL: https://host.docker.internal:${MATTER_SIDECAR_PORT:-8581}
      MATTER_SIDECAR_AUTH_TOKEN: ${MATTER_SIDECAR_AUTH_TOKEN:-}
    extra_hosts:
      - 'host.docker.internal:host-gateway'
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  # Matter-Sidecar für das Matter-Plugin. Nur Linux-Hosts (Host-Netzwerk); wartet, bis das Token gesetzt ist.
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
    mem_limit: 512m # anpassbar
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

Konfigurieren Sie im Nginx Proxy Manager (Port 81) einen Proxy-Host:

- **Domain:** `attraccess.ihre-domain.de`
- **Forward Hostname:** `attraccess`
- **Forward Port:** `3000`
- **SSL:** Let's Encrypt Zertifikat aktivieren

Öffnen Sie Attraccess für die Ersteinrichtung unter dieser Adresse. Stellen Sie danach unter **Einstellungen → Sicherheit** die **vertrauenswürdigen Proxys** auf `1` (siehe [Reverse Proxies und die echte Client-IP](settings/security.md#reverse-proxies-und-die-echte-client-ip)).

Details zur SSL-Konfiguration finden Sie unter [SSL einrichten](installation/ssl-setup.md).

## Matter-Sidecar

Die Compose-Dateien oben enthalten den Matter-Sidecar, den Matter-Controller, mit dem das [Matter-Plugin](plugins/matter/overview.md) spricht. Ohne das Plugin beeinflusst er Attraccess nicht, und Attraccess wartet nie auf ihn.

1. Tragen Sie `MATTER_SIDECAR_AUTH_TOKEN` in `.env` ein (`openssl rand -base64 48`). Attraccess und der Sidecar teilen es. Solange es fehlt, protokolliert der Sidecar `Matter sidecar idle: ...` und Attraccess läuft ohne Matter.
2. Führen Sie `docker compose up -d` erneut aus und installieren Sie das Matter-Plugin aus dem Plugin-Marktplatz.
3. Unter **Einstellungen → Matter → Infrastruktur** zeigt die Verbindung **Verbunden**, und die Einstellungen sind als **Von der Installation vorgegeben** markiert. Sie müssen keine URL, kein Token und kein Zertifikat eingeben.

Der Sidecar läuft im Host-Netzwerk, weil Matter mDNS und IPv6 im LAN braucht; Docker Desktop unter macOS und Windows hat kein echtes Host-Netzwerk, verwenden Sie also einen Linux-Host. Er lauscht auf Port 8581 (`MATTER_SIDECAR_PORT`) auf allen Schnittstellen des Hosts, mit HTTPS und dem Token. Erlauben Sie in einer Host-Firewall **TCP 8581 aus den Docker-Bridge-Netzen** (Attraccess erreicht den Sidecar aus seinem Docker-Netz über das Host-Gateway; zum Beispiel `ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp`) und **sperren Sie ihn für das Internet** und andere nicht vertrauenswürdige Netze. Eine Firewall, die standardmäßig alles ablehnt (ufw, firewalld), sperrt ohne diese Regel auch Attraccess aus, und die Matter-Seite zeigt **Eingeschränkt** – **Nicht erreichbar**. Sein Zertifikat wird aus dem Token abgeleitet, sonst ist nichts einzurichten. Mit einem Nightly-Image von Attraccess setzen Sie `MATTER_SIDECAR_IMAGE=ghcr.io/attraccess/matter-sidecar:next`. Details: [Matter-Betriebsanleitung](plugins/matter/operator.md).

## Brute-Force-IP-Sperre mit fail2ban

Attraccess liefert einen optionalen `fail2ban`-Dienst, der das Auth-Audit-Log beobachtet und IPs sperrt, die den konfigurierten Fehler-Schwellenwert ueberschreiten. Er ist hinter dem Compose-Profil `fail2ban` versteckt und startet daher **nicht** standardmaessig.

> [!IMPORTANT]
> fail2ban setzt iptables-Regeln im **Host-Kernel**. Dies ist daher Linux-only. Auf Docker Desktop fuer macOS oder Windows startet der Container zwar, die Sperren sind aber wirkungslos — nutzen Sie statt dessen das eingebaute Rate Limiting (siehe [Sicherheitseinstellungen](settings/security.md)).

### Im Produktivbetrieb aktivieren

```bash
docker compose --profile fail2ban up -d
```

### Per Umgebungsvariablen tunen

| Variable                  | Standard      | Beschreibung                                                       |
| ------------------------- | ------------- | ------------------------------------------------------------------ |
| `F2B_ATTRACCESS_MAXRETRY` | `5`           | Fehlversuche pro IP innerhalb von `findtime`, bevor gesperrt wird. |
| `F2B_ATTRACCESS_FINDTIME` | `900`         | Zeitfenster in Sekunden fuer das Zaehlen der Fehlversuche.         |
| `F2B_ATTRACCESS_BANTIME`  | `900`         | Sperrdauer in Sekunden. `-1` = permanent.                          |
| `F2B_IPTABLES_CHAIN`      | `DOCKER-USER` | iptables-Chain, in die die Sperr-Regeln geschrieben werden.        |
| `F2B_LOG_LEVEL`           | `INFO`        | Log-Level des fail2ban-Servers.                                    |
| `F2B_DB_PURGE_AGE`        | `1d`          | Aufbewahrungszeit historischer Events in der fail2ban-SQLite-DB.   |

Sperren werden im Volume `fail2ban-data` persistiert und ueberleben Container-Neustarts.

### Lokale Entwicklung

Derselbe Dienst ist in der Entwicklungsumgebung verfuegbar, bleibt aber inaktiv, solange Sie nicht explizit `--profile fail2ban` setzen. Ohne Flag ignoriert `docker compose up` den Dienst vollstaendig — Ihre IP wird beim Testen nicht gesperrt.

### Admin-Operationen

Siehe [Sicherheitseinstellungen → fail2ban-Administration](settings/security.md#fail2ban-administration) fuer das Auflisten aktiver Sperren, manuelles Entsperren und Live-Tuning.

## Nächste Schritte

- [Umgebungsvariablen](installation/environment-variables.md) – Alle Konfigurationsoptionen
- [SSL einrichten](installation/ssl-setup.md) – HTTPS aktivieren
- [Ersteinrichtung](setup/first-time-setup.md) – Grundkonfiguration vornehmen
- [Backup & Wiederherstellung](installation/backup-restore.md) – Daten sichern
