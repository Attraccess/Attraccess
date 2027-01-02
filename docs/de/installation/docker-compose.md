# Installation mit Docker Compose

<!-- llms-description: Schritt für Schritt Attraccess mit Docker Compose installieren, dazu die möglichen Ergänzungen: Reverse Proxy mit HTTPS, Matter-Sidecar und fail2ban. -->

Das ist der empfohlene Weg, Attraccess zu installieren. Sie legen zwei Dateien an, führen einen Befehl aus und öffnen die Seite. Nicht sicher, ob das zu Ihnen passt? Siehe [Welche Installation passt zu Ihnen?](installation/overview.md).

```mermaid
flowchart LR
  accTitle: Die Schritte der Installation
  A[Ordner anlegen] --> B[.env schreiben]
  B --> C[docker-compose.yml schreiben]
  C --> D[Starten und öffnen]
```

## Voraussetzungen

- Ein Server mit mindestens 512 MB Arbeitsspeicher und 1 GB Festplattenplatz
- Docker mit Docker Compose v2 ([so installieren Sie es](https://docs.docker.com/get-docker/))
- Am besten eine Domain, die auf Ihren Server zeigt

## 1. Projektverzeichnis einrichten

```bash
mkdir attraccess && cd attraccess
```

## 2. Umgebungsvariablen erstellen

Legen Sie in diesem Ordner eine Datei `.env` an:

```bash
POSTGRES_PASSWORD=ihr-Datenbankpasswort
TZ=Europe/Berlin
```

| Wert                | Was Sie eintragen                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | Ein neues Passwort für die Datenbank, nur Buchstaben und Ziffern. Erzeugen Sie es mit `openssl rand -hex 24`. |
| `TZ`                | Ihre Zeitzone, für E-Mails, Reservierungen und die Uhren der Reader                                           |

Sein [Hauptgeheimnis](settings/security.md#hauptgeheimnis) erzeugt Attraccess selbst, und die Adresse und alles andere geben Sie im Browser ein. Es gibt weitere Variablen, die Sie jetzt aber nicht brauchen: [alle Umgebungsvariablen](installation/environment-variables.md).

## 3. Docker-Compose-Datei erstellen

Legen Sie im selben Ordner eine Datei `docker-compose.yml` an. Sie startet Attraccess, die Datenbank und den [Matter-Sidecar](#matter-sidecar), der nichts tut, bis Sie ihn einrichten.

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
      SLICER_SIDECAR_URL: ${SLICER_SIDECAR_URL:-}
      SLICER_SIDECAR_AUTH_TOKEN: ${SLICER_SIDECAR_AUTH_TOKEN:-}
    extra_hosts:
      - 'host.docker.internal:host-gateway'
    networks: [default, slicer]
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

  # Optional: Slicen für das 3D-Drucker-Plugin (siehe „Slicer“ unten). Startet nur mit dem Profil „slicer“.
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
  # Nur Attraccess und der Slicer: Der Slicer erreicht weder das Internet noch die Datenbank.
  slicer:
    internal: true

volumes:
  attraccess-storage:
  postgres-data:
```

## 4. Starten

```bash
docker compose up -d
```

Der erste Start dauert ein bis zwei Minuten. Mit `docker compose logs -f attraccess` sehen Sie zu.

## 5. Ersteinrichtung durchführen

Öffnen Sie `http://ihr-server:3000` im Browser und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md).

Richten Sie danach ein [Backup](installation/backup-restore.md) der Datenbank **und** des Volumes `attraccess-storage` ein. Das Volume enthält das [Hauptgeheimnis](settings/security.md#hauptgeheimnis). Ohne es lassen sich gespeicherte Passwörter und Kartenschlüssel nicht lesen.

## Mit Reverse Proxy (empfohlen)

Ein Reverse Proxy gibt Attraccess eine Adresse mit HTTPS. SSO, Passkeys und die App auf dem Handy brauchen das. Diese Datei enthält zusätzlich den Nginx Proxy Manager, den Sie per Mausklick einrichten.

1. Ersetzen Sie den Inhalt der `docker-compose.yml` durch die Datei unten.
2. Führen Sie `docker compose up -d` aus.
3. Legen Sie den Proxy-Host mit Zertifikat an, wie unter [SSL einrichten](installation/ssl-setup.md#nginx-proxy-manager) gezeigt.
4. Öffnen Sie Attraccess unter dieser Adresse und folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md).
5. Stellen Sie unter **Einstellungen → Sicherheit** die **Vertrauenswürdigen Proxys** auf `1`, damit Attraccess die [echten Adressen der Besucher](settings/security.md#reverse-proxies-und-die-echte-client-ip) sieht.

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

## Matter-Sidecar

Nur für das [Matter-Plugin](plugins/matter/overview.md) nötig, zum Beispiel für Türschlösser und Lampen mit Matter. Der Sidecar steckt schon in den Dateien oben. Er braucht einen **Linux**-Server; mit Docker Desktop unter macOS und Windows funktioniert er nicht.

1. Erzeugen Sie mit `openssl rand -base64 48` ein Token und tragen Sie es als `MATTER_SIDECAR_AUTH_TOKEN=<Token>` in `.env` ein.
2. Führen Sie `docker compose up -d` erneut aus.
3. Installieren Sie das Matter-Plugin unter **Einstellungen → Plugins**.
4. Unter **Einstellungen → Matter → Infrastruktur** zeigt die Verbindung **Verbunden** und **Von der Installation vorgegeben**. Sie müssen nichts eingeben.

> [!WARNING]
> Der Sidecar lauscht auf Port 8581 des Servers. Sperren Sie diesen Port für das Internet, aber erlauben Sie ihn für die Docker-Netze, zum Beispiel mit `ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp`. Sperrt Ihre Firewall ihn ganz, zeigt die Matter-Seite **Eingeschränkt** – **Nicht erreichbar**.

Mit einem Nightly-Image von Attraccess setzen Sie zusätzlich `MATTER_SIDECAR_IMAGE=ghcr.io/attraccess/matter-sidecar:next`. Mehr dazu: [Matter-Betriebsanleitung](plugins/matter/operator.md).

## Slicer

Nur nötig, um mit dem [3D-Drucker-Plugin](plugins/printers/overview.md) Modelle in Attraccess zu slicen. Ohne dass Sie ihn einschalten, startet er nicht. Das Image umfasst etwa 500 MB Download und 2 GB auf der Festplatte; planen Sie 2 GB freien Arbeitsspeicher ein.

1. Erzeugen Sie ein Token mit `openssl rand -base64 48` und tragen Sie diese Zeilen in `.env` ein:

   ```bash
   COMPOSE_PROFILES=slicer
   SLICER_SIDECAR_URL=https://slicer-sidecar:8582
   SLICER_SIDECAR_AUTH_TOKEN=<token>
   ```

2. Führen Sie erneut `docker compose up -d` aus.
3. Unter **Einstellungen → 3D-Drucker** zeigt der Slicer **Verbunden**.

Bei einem Nightly-Image von Attraccess setzen Sie zusätzlich `SLICER_SIDECAR_IMAGE=ghcr.io/attraccess/slicer-sidecar:next`. Mehr: [Den Slicer einrichten](plugins/printers/slicer.md).

## Brute-Force-IP-Sperre mit fail2ban

Attraccess [bremst das Erraten von Passwörtern](settings/security.md) schon selbst. Ist Ihr Server aus dem Internet erreichbar, kann fail2ban solche Adressen zusätzlich ganz in der Firewall sperren.

```mermaid
flowchart LR
  accTitle: Wie fail2ban eine Adresse sperrt
  A[Fehlgeschlagene Anmeldungen] --> B[Protokoll von Attraccess]
  B --> C[fail2ban zählt sie]
  C --> D[Firewall sperrt die Adresse]
```

> [!WARNING]
> fail2ban funktioniert nur auf **Linux**-Servern. Hinter einem Reverse Proxy stellen Sie zuerst die [vertrauenswürdigen Proxys](settings/security.md#reverse-proxies-und-die-echte-client-ip) ein. Sonst sperrt fail2ban den Proxy und damit alle.

1. Laden Sie die Regeln in den Ordner Ihrer `docker-compose.yml`:

   ```bash
   mkdir -p fail2ban/jail.d fail2ban/filter.d
   BASE=https://raw.githubusercontent.com/Attraccess/Attraccess/main/fail2ban
   curl -fsSL $BASE/entrypoint.sh -o fail2ban/entrypoint.sh
   curl -fsSL $BASE/jail.d/attraccess.conf -o fail2ban/jail.d/attraccess.conf
   curl -fsSL $BASE/filter.d/attraccess-auth.conf -o fail2ban/filter.d/attraccess-auth.conf
   chmod +x fail2ban/entrypoint.sh
   ```

2. Ergänzen Sie in Ihrer `docker-compose.yml` diesen Dienst und dieses Volume:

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

3. Führen Sie `docker compose up -d` aus.

Wie Sie gesperrte Adressen ansehen und freigeben, steht unter [fail2ban-Administration](settings/security.md#fail2ban-administration).

### Die Grenzen ändern

Setzen Sie diese Variablen in `.env` und führen Sie danach `docker compose up -d --force-recreate fail2ban` aus.

| Variable                  | Standard      | Was sie bewirkt                                                              |
| ------------------------- | ------------- | ---------------------------------------------------------------------------- |
| `F2B_ATTRACCESS_MAXRETRY` | `5`           | Sperren nach so vielen Fehlversuchen …                                       |
| `F2B_ATTRACCESS_FINDTIME` | `900`         | … innerhalb so vieler Sekunden                                               |
| `F2B_ATTRACCESS_BANTIME`  | `900`         | Wie lange die Adresse gesperrt bleibt, in Sekunden. `-1` bedeutet für immer. |
| `F2B_IPTABLES_CHAIN`      | `DOCKER-USER` | Die Firewall-Liste, in die die Sperren kommen                                |
| `F2B_LOG_LEVEL`           | `INFO`        | Wie viel fail2ban in sein Protokoll schreibt                                 |
| `F2B_DB_PURGE_AGE`        | `1d`          | Wie lange fail2ban alte Ereignisse behält                                    |

Sperren überstehen einen Neustart; sie liegen im Volume `fail2ban-data`.

## Nächste Schritte

- [Ersteinrichtung](setup/first-time-setup.md)
- [SSL einrichten](installation/ssl-setup.md)
- [Backup & Wiederherstellung](installation/backup-restore.md)
- [Aktualisierung](installation/updating.md)
