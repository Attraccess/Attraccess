# Umgebungsvariablen

<!-- llms-description: Alle Umgebungsvariablen von Attraccess: Datenbank, Speicher, Protokolle, Sitzungen, Plugins, Lizenzserver, Backups, Coolify und balena, und wo umgezogene Einstellungen jetzt stehen. -->

Umgebungsvariablen sind die Einstellungen, die Attraccess **beim Start** liest. Sie brauchen sie für die technische Seite des Servers. Alles andere, zum Beispiel E-Mail-Server, Sprachen und Lizenzen, stellen Sie in der Anwendung unter [Einstellungen](settings/overview.md) ein.

```mermaid
flowchart LR
  accTitle: Wie eine geänderte Variable wirksam wird
  A[Wert ändern] --> B[Neu starten] --> C[Attraccess nutzt ihn]
```

| Installation   | Wo Sie sie eintragen                                                    | Wie Sie sie übernehmen    |
| -------------- | ----------------------------------------------------------------------- | ------------------------- |
| Docker Compose | Datei `.env` neben der `docker-compose.yml`                             | `docker compose up -d`    |
| Portainer      | **Environment variables** des Stacks und im Editor unter `environment:` | **Update the stack**      |
| Coolify        | **Environment Variables** des Dienstes                                  | Neu bereitstellen         |
| balena         | Gerätevariablen in balenaCloud                                          | balena startet selbst neu |

Ist ein Wert ungültig, startet Attraccess nicht und nennt ihn in seinem Protokoll.

## Pflichteinstellungen

Attraccess braucht nur eine Variable. Alle anderen auf dieser Seite sind optional.

| Variable       | Beschreibung                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL` | Die Adresse der [Datenbank](#datenbank), z. B. `postgres://benutzer:passwort@postgres:5432/attraccess` |

Sein [Hauptgeheimnis](settings/security.md#hauptgeheimnis) erzeugt Attraccess selbst. Die Adresse der Installation, Proxy- und Anmeldeoptionen und Upload-Grenzen sind [Einstellungen im Browser](#in-die-einstellungen-umgezogen).

## In die Einstellungen umgezogen

Diese Variablen gibt es nicht mehr. Solange eine davon gesetzt ist, startet Attraccess nicht und nennt alle in einer Meldung, siehe [Weniger Umgebungsvariablen](installation/updating.md#weniger-umgebungsvariablen). Eine bestehende Installation übernimmt die Werte beim ersten Start mit der neuen Version in die Einstellungen.

| Frühere Variable                            | Wo Sie sie jetzt finden                                                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `AUTH_SESSION_SECRET`                       | Ersetzt durch das [Hauptgeheimnis](settings/security.md#hauptgeheimnis), das Attraccess selbst anlegt                    |
| `ATTRACCESS_URL`                            | **Einstellungen → Allgemein**, **Anwendungs-URL**                                                                        |
| `ATTRACCESS_PUBLIC_INTERNET_URL`            | **Einstellungen → Allgemein**, **Öffentliche Internet-URL**                                                              |
| `ATTRACCESS_FRONTEND_URL`                   | **Einstellungen → Allgemein**, [separate Adresse der Weboberfläche](settings/overview.md#adresse-uploads-und-bild-cache) |
| `MAX_FILE_SIZE_BYTES`, `CACHE_MAX_AGE_DAYS` | **Einstellungen → Allgemein**, [Upload-Größe und Bild-Cache](settings/overview.md#adresse-uploads-und-bild-cache)        |
| `ATTRACCESS_TRUSTED_ORIGINS`                | **Einstellungen → Sicherheit**, [zugelassene Websites](settings/security.md#zugelassene-websites)                        |
| `TRUST_PROXY`                               | **Einstellungen → Sicherheit**, [vertrauenswürdige Proxys](settings/security.md#reverse-proxies-und-die-echte-client-ip) |
| `SESSION_COOKIE_MAX_AGE`                    | **Einstellungen → Sicherheit**, [Gültigkeit des Anmelde-Cookies](settings/security.md#sitzungskonfiguration)             |
| `MCP_OAUTH_CLIENTS`                         | **Einstellungen → Sicherheit**, [MCP-Clients](developer/mcp.md#statische-clients)                                        |

## Netzwerk und Zeit

| Variable | Standard | Beschreibung                                                                                                                              |
| -------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`   | `3000`   | Der Port, auf dem Attraccess im Container lauscht                                                                                         |
| `TZ`     | –        | Ihre Zeitzone, z. B. `Europe/Berlin`: für E-Mails, Reservierungen, die Uhren der Reader und Plugin-Updates. Ohne sie nutzt das Image UTC. |

## Datenbank

Attraccess speichert seine Daten in PostgreSQL. Die [Docker-Compose-Datei](installation/docker-compose.md) enthält es schon.

| Variable            | Standard   | Beschreibung                                                                                                                                          |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | –          | **Pflicht.** Sonderzeichen im Passwort müssen prozentkodiert sein; am einfachsten sind Buchstaben und Ziffern.                                        |
| `DATABASE_SSL`      | `off`      | Verschlüsselung zur Datenbank: `off`, `require`, `verify-ca` oder `verify-full`                                                                       |
| `DATABASE_POOL_MAX` | `10`       | Höchstzahl gleichzeitiger Verbindungen, 1 bis 500. Muss unter `max_connections` des Servers bleiben, geteilt durch die Zahl der Attraccess-Instanzen. |
| `DATABASE_SCHEMA`   | `public`   | Das Schema für die Tabellen. Ein anderes wird angelegt, falls es fehlt; der Datenbankbenutzer braucht dafür das Recht `CREATE`.                       |
| `DATABASE_TYPE`     | `postgres` | Nur `postgres` ist möglich. Sie kommen von SQLite? Siehe [Umzug von SQLite auf PostgreSQL](installation/updating.md#umzug-von-sqlite-auf-postgresql). |

**Ein eigener Datenbankserver mit Verschlüsselung:** Verwenden Sie nur `DATABASE_SSL`. Attraccess lehnt TLS-Optionen in `DATABASE_URL` (etwa `sslmode`) ab, ebenso `options` und `application_name`. Stammt das Zertifikat von einer eigenen CA, binden Sie deren Datei in den Container ein und setzen `NODE_EXTRA_CA_CERTS=/certs/db-ca.pem`.

### PostgreSQL auf balena

Das Datenbankpasswort erzeugt das Gerät selbst und gibt es an jeden Dienst weiter, der es braucht. Sie müssen nichts setzen. Die optionalen Variablen `POSTGRES_PASSWORD` und `DATABASE_URL` ersetzen es. Siehe [balena-Gerät einrichten](installation/balena-setup.md).

## Speicher

| Variable          | Standard                 | Beschreibung                                                                                                                                                                                                                                                                                                      |
| ----------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_ROOT`    | `/app/storage`           | Ordner für Bilder, Dokumente, Plugins und das Hauptgeheimnis. Ohne Docker: `./storage`.                                                                                                                                                                                                                           |
| `MAIN_SECRET_DIR` | `<STORAGE_ROOT>/secrets` | Ordner mit dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis). Nur nötig, um es getrennt von den anderen Dateien aufzubewahren. Er muss dauerhaft bestehen, für Attraccess beschreibbar sein (Benutzer `10001` im Docker-Image), zu Ihrem Backup gehören und von allen Instanzen gemeinsam genutzt werden. |

## API-Anwendungslogs

| Variable           | Standard                 | Beschreibung                                                                                                                                   |
| ------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `LOG_LEVELS`       | `error,warn,log`         | Was geschrieben wird: `error`, `warn`, `log`, `debug`, `verbose`, durch Kommas getrennt. Ergänzen Sie `debug`, solange Sie ein Problem suchen. |
| `LOG_DESTINATIONS` | `console`                | Wohin geschrieben wird: `console`, `file` oder `console,file`                                                                                  |
| `LOG_FILE_PATH`    | `<STORAGE_ROOT>/api.log` | Die Datei, wenn `file` gewählt ist                                                                                                             |

Die Konsole lesen Sie mit `docker compose logs -f attraccess`. Eine Protokolldatei wächst ohne Ende; löschen oder rotieren Sie sie selbst. Wählen Sie einen anderen Pfad, binden Sie dessen Ordner ein, sonst ist die Datei mit dem nächsten Update weg. Wie es innen funktioniert: [Ziele für API-Logs](developer/logging.md).

## Sitzungen und mehrere Instanzen

| Variable                   | Standard            | Beschreibung                                                                                                                                                                                              |
| -------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VALKEY_URL`               | –                   | Adresse eines Valkey- oder Redis-Servers für Sitzungen, z. B. `redis://valkey:6379` (`rediss://` mit Verschlüsselung). Ohne sie liegen Sitzungen in der Datenbank. Coolify und balena setzen sie für Sie. |
| `ATTRACCESS_INSTANCE_NAME` | `<hostname>:<PORT>` | Name dieser Instanz, verwendet mit `VALKEY_URL` und in [MQTT-Client-IDs](mqtt/server-setup.md#client-id). Jede Instanz braucht einen eigenen, der nach einem Neustart gleich bleibt. Kein `\|` darin.     |

Die meisten Installationen betreiben Attraccess einmal und brauchen nichts davon. Wenn Sie **mehrere Instanzen** hinter einem Load Balancer betreiben:

- Alle brauchen `VALKEY_URL` mit demselben Server. Verwenden Sie einen einzelnen Valkey-Server oder einen mit Sentinel, keinen Cluster.
- Alle müssen den Speicherordner gemeinsam nutzen, der das Hauptgeheimnis enthält.
- Halten Sie Valkey in einem privaten Netzwerk und geben Sie ihm ein Passwort. Darüber laufen Befehle an die Reader.
- Starten Sie beim Update alle Instanzen zusammen neu.

> [!NOTE]
> Ist `VALKEY_URL` gesetzt, kann sich niemand anmelden, solange Valkey ausgefallen ist (Fehler `503`). Öffentliche Seiten funktionieren weiter. Sobald Valkey wieder da ist, läuft alles von selbst weiter.

## Passwörter

Attraccess kann neue Passwörter mit [bekannten Datenlecks](settings/security.md) abgleichen. Dabei verlässt nur ein Teil des Fingerabdrucks des Passworts Ihren Server.

| Variable          | Standard                                | Beschreibung                                 |
| ----------------- | --------------------------------------- | -------------------------------------------- |
| `HIBP_BASE_URL`   | `https://api.pwnedpasswords.com/range/` | Der gefragte Dienst oder Ihr eigener Spiegel |
| `HIBP_TIMEOUT_MS` | `2000`                                  | Wie lange auf die Antwort gewartet wird      |

## Plugins

| Variable                      | Standard                 | Beschreibung                                                                                                                                                         |
| ----------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLUGIN_DIR`                  | `<STORAGE_ROOT>/plugins` | Ordner für die installierten Plugins                                                                                                                                 |
| `DISABLE_PLUGINS`             | `false`                  | `true` startet Attraccess ohne Plugins, zum Beispiel um ein defektes zu finden                                                                                       |
| `RESTART_BY_EXIT`             | `false`                  | `true`: Nach einer Plugin- oder Lizenzänderung beendet sich Attraccess, und Docker oder systemd muss es wieder starten. Sonst startet Attraccess sich selbst neu.    |
| `ATTRACCESS_PLUGIN_CHANNEL`   | `latest`                 | `latest` für veröffentlichte Plugins, `next` für Nightly-Builds. Nightly-Images nutzen `next`. Siehe [Release-Kanäle](plugins/installing-plugins.md#release-kanäle). |
| `READER_UI_HOOK_TIMEOUT_MS`   | `1500`                   | Wie lange ein Reader auf ein Plugin wartet, bevor er weitermacht, in Millisekunden. Höchstens 3.000.                                                                 |
| `READER_UI_BREAKER_THRESHOLD` | `5`                      | Nach so vielen Fehlern hintereinander wird ein Plugin eine Weile nicht mehr nach seinen Reader-Anzeigen gefragt                                                      |

`DISABLE_PLUGINS` und `RESTART_BY_EXIT` nehmen `true` oder `false` an. Bei jedem anderen Wort startet Attraccess nicht und nennt die Variable im Log.

## Lizenzserver und Telemetrie

| Variable                 | Standard                         | Beschreibung                                                                 |
| ------------------------ | -------------------------------- | ---------------------------------------------------------------------------- |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false`: gar kein Kontakt zum [Lizenzserver](installation/license-server.md) |
| `TELEMETRY_ENABLED`      | `true`                           | `false`: kein täglicher Bericht. Lizenzen kommen weiter an.                  |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.com` | Adresse des Lizenzservers                                                    |

## SSL / TLS

| Variable                                | Standard | Beschreibung                                                                                                                                       |
| --------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` | `false`  | `true`: Attraccess nutzt ein selbst erstelltes Zertifikat. [Nur für Tests](installation/ssl-setup.md#option-2-selbst-signierte-zertifikate).       |
| `SSL_KEY_FILE`                          | –        | Schlüssel [Ihres eigenen Zertifikats](installation/ssl-setup.md#option-3-ihr-eigenes-zertifikat), ohne Passwort. Nicht hinter einem Reverse Proxy. |
| `SSL_CERT_FILE`                         | –        | Ihr eigenes Zertifikat, danach die Zwischenzertifikate. Setzen Sie immer beide Dateien; der Port antwortet dann nur noch mit `https`.              |

## Matter-Sidecar

Nur für das [Matter-Plugin](plugins/matter/overview.md). So richten Sie ihn ein: [Docker Compose](installation/docker-compose.md#matter-sidecar) und die [Betriebsanleitung](plugins/matter/operator.md#von-der-installation-vorgegeben). Bei Coolify und balena ist nichts zu setzen.

| Variable                         | Standard                                   | Beschreibung                                                                                                              |
| -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN`      | –                                          | Das gemeinsame Token, aus `openssl rand -base64 48`. Auf balena erzeugt es das Gerät; die Variable ersetzt es bei Bedarf. |
| `MATTER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | Stattdessen eine Datei mit dem Token                                                                                      |
| `MATTER_SIDECAR_URL`             | –                                          | Adresse des Sidecars, z. B. `https://host.docker.internal:8581`. Die mitgelieferten Dateien setzen sie.                   |
| `MATTER_SIDECAR_PORT`            | `8581`                                     | Port des Sidecars. Ändern Sie auf balena auch `MATTER_SIDECAR_URL`.                                                       |
| `MATTER_SIDECAR_CA_FILE`         | –                                          | CA-Datei (PEM), nur wenn der Sidecar ein eigenes Zertifikat von Ihnen hat                                                 |
| `MATTER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/matter-sidecar:latest` | Image des Sidecars; `:next` mit einem Nightly-Attraccess                                                                  |

## Slicer-Sidecar

Nur für das Slicen mit dem [3D-Drucker-Plugin](plugins/printers/overview.md). Einrichtung: [Den Slicer einrichten](plugins/printers/slicer.md). Ohne diese Variablen tragen Sie Adresse und Token im Browser ein.

| Variable                         | Vorgabe                                    | Beschreibung                                              |
| -------------------------------- | ------------------------------------------ | --------------------------------------------------------- |
| `SLICER_SIDECAR_URL`             | –                                          | Adresse des Sidecars, z. B. `https://slicer-sidecar:8582` |
| `SLICER_SIDECAR_AUTH_TOKEN`      | –                                          | Das gemeinsame Token, aus `openssl rand -base64 48`       |
| `SLICER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | Stattdessen eine Datei mit dem Token                      |
| `SLICER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/slicer-sidecar:latest` | Image des Sidecars; `:next` bei einem Nightly-Attraccess  |

Diese liest der Sidecar selbst, und das Image setzt die ersten drei bereits: `SLICER_SIDECAR_BIND_HOST` (`0.0.0.0`), `SLICER_SIDECAR_PORT` (`8582`) und `SLICER_SIDECAR_ALLOWED_HOSTS` (`slicer-sidecar`; tragen Sie hier den Hostnamen der Adresse ein, falls er abweicht). `SLICER_SIDECAR_MAX_CONCURRENT` ist `4`, wenn Sie nichts anderes setzen.

## Monitoring

Für [Prometheus und Grafana](monitoring/prometheus-grafana.md).

| Variable                                       | Standard         | Beschreibung                                                                                                                          |
| ---------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `PROMETHEUS_METRICS_API_KEY`                   | –                | Der Schlüssel aus **Einstellungen → Überwachung**                                                                                     |
| `PUSHOVER_API_TOKEN`, `PUSHOVER_USER_KEY`      | –                | Beide gesetzt: Grafana schickt Alarme auf Ihr Handy                                                                                   |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | `admin`, `admin` | Erste Anmeldung bei Grafana (Coolify). Auf balena [erzeugt das Gerät das Passwort](installation/balena-setup.md#passwörter-anzeigen). |
| `PROMETHEUS_RETENTION`                         | `30d`            | Wie lange die Zahlen aufgehoben werden (Coolify)                                                                                      |

## Backup-Sidecar (balena)

Was sie bewirken und wie Sie sie einrichten: [Backup & Wiederherstellung](installation/backup-restore.md#balena-restic-sidecar). **Ohne die ersten beiden startet Attraccess auf balena nicht**, außer `BACKUP_DISABLED=true` ist gesetzt. Auch ein ungültiger Zeitplan, eine ungültige Zahl oder Datenbankadresse verhindert den Start.

| Variable                                                         | Standard                 | Beschreibung                                                                                                                 |
| ---------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_REPOSITORY`                                              | –                        | Wohin die Backups gehen, z. B. `s3:s3.amazonaws.com/bucket/attraccess`. Setzen Sie es pro Gerät, nicht für die ganze Flotte. |
| `BACKUP_PASSWORD`                                                | –                        | Verschlüsselt die Backups. Ohne das Passwort kann sie niemand lesen.                                                         |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `B2_*`, …          | –                        | Zugangsdaten des Backup-Ziels, werden an restic weitergegeben                                                                |
| `BACKUP_SCHEDULE`                                                | `0 3 * * *`              | Wann Backups laufen, als Cron-Ausdruck mit 5 Feldern: jede Nacht um 3:00 Uhr                                                 |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `6`            | Wie viele tägliche, wöchentliche und monatliche Backups bleiben                                                              |
| `BACKUP_HOST`                                                    | `attraccess`             | Name dieses Geräts im Repository. Nur nötig, wenn sich mehrere Geräte eines teilen.                                          |
| `BACKUP_DISABLED`                                                | –                        | `true`: bewusst keine Backups                                                                                                |
| `BACKUP_MAX_AGE_HOURS`                                           | `30`                     | Der Alarm `BackupTooOld` kommt, wenn das letzte gute Backup älter ist                                                        |
| `BACKUP_CONNECT_TIMEOUT_SECONDS`                                 | `120`                    | Wie lange auf das Backup-Ziel gewartet wird                                                                                  |
| `BACKUP_PG_WAIT_SECONDS`                                         | `120`                    | Wie lange auf die Datenbank gewartet wird                                                                                    |
| `BACKUP_DATABASE_URL`                                            | `DATABASE_URL`           | Andere Adresse oder anderer Benutzer für das Backup. TLS-Optionen wie `?sslmode=require` sind hier erlaubt.                  |
| `BACKUP_FORCE`                                                   | –                        | `true`: Jede Wiederherstellung ersetzt eine Datenbank, die schon Inhalt hat, wie `--force`                                   |
| `BACKUP_STATE_DIR`                                               | `/var/lib/backup`        | Arbeitsordner                                                                                                                |
| `BACKUP_STATUS_DIR`                                              | `/var/lib/backup-status` | Ordner für das Ergebnis, das die Alarme lesen                                                                                |
| `BACKUP_DATA_DIR`                                                | `/external-storage`      | Ordner mit den zu sichernden Volumes                                                                                         |

## Coolify

Für [`coolify.docker-compose.yml`](installation/overview.md#coolify), zusätzlich zu den obigen.

| Variable                | Standard                       | Beschreibung                                                                                                     |
| ----------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_IMAGE`      | `attraccess/attraccess:latest` | Das Image, zum Beispiel um [bei einer Version zu bleiben](installation/updating.md#eine-feste-version-festlegen) |
| `RABBITMQ_MQTT_PORT`    | `1883`                         | Port des MQTT-Servers                                                                                            |
| `RABBITMQ_MQTT_WS_PORT` | `15675`                        | Port für MQTT über WebSocket                                                                                     |
| `RABBITMQ_AMQP_PORT`    | `5672`                         | Port für AMQP                                                                                                    |

Nur `TZ`, `LOG_LEVELS`, `LICENSE_SERVER_ENABLED` und `TELEMETRY_ENABLED` werden von selbst an Attraccess weitergegeben. Für jede andere Variable dieser Seite ergänzen Sie unter `environment:` des Dienstes `attraccess` eine Zeile.

## balena

Ein neues Gerät braucht nur `ATTRACCESS_BASE_DOMAIN` und die [Backup-Einstellungen](#backup-sidecar-balena). Alle Variablen mit ihrer Bedeutung, auch für eigene Passwörter: [balena-Gerät einrichten](installation/balena-setup.md#variablen).

| Variable                                  | Standard             | Beschreibung                                                                                                                                      |
| ----------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_BASE_DOMAIN`                  | –                    | **Pflicht für ein neues Gerät.** Die Adresse von Attraccess, z. B. `makerspace.example.org`. Die Werkzeuge erhalten Adressen darunter.            |
| `MY_BALENA_API_TOKEN`                     | –                    | Damit können Sie [das Gerät in Attraccess neu starten oder herunterfahren](installation/overview.md#das-gerät-neu-starten-oder-herunterfahren)    |
| `CONFIG_UI_PASSWORD`                      | vom Gerät erzeugt    | Ein eigenes Passwort für die Seite mit DNS- und Prometheus-Einstellungen auf Port 5380 des Geräts, mindestens 12 Zeichen                          |
| `CONFIG_UI_USERNAME`                      | `admin`              | Benutzername dieser Seite                                                                                                                         |
| `CONFIG_UI_ALLOW_WEAK_PASSWORD`           | –                    | `true` erlaubt ein kürzeres Passwort. Nicht empfohlen.                                                                                            |
| `DNS_SERVER_ENABLED`                      | `false`              | `true`: Das Gerät beantwortet DNS-Anfragen in Ihrem Netzwerk                                                                                      |
| `DNS_UPSTREAM_1`, `DNS_UPSTREAM_2`        | `1.1.1.1`, `8.8.8.8` | Wo es alle anderen Namen nachfragt                                                                                                                |
| `DNS_LOCAL_DOMAIN`                        | die Basisdomain      | Domain Ihres lokalen Netzwerks                                                                                                                    |
| `DNS_LISTEN_ADDRESS`                      | –                    | Adresse des Geräts, auf der es antwortet                                                                                                          |
| `DNS_LOG_QUERIES`                         | `false`              | `true` schreibt jede Anfrage ins Protokoll                                                                                                        |
| `HETZNER_DNS_UPDATER_ENABLED`             | `false`              | `true`: hält die DNS-Einträge bei Hetzner auf der lokalen Adresse des Geräts                                                                      |
| `HETZNER_API_TOKEN`                       | –                    | Token der Hetzner Console, für die DNS-Einträge und das [Zertifikat](installation/balena-setup.md#mit-hetzner). Die Zone findet das Gerät selbst. |
| `HETZNER_RECORD_NAME`                     | die Basisdomain      | Ein anderer Name für die DNS-Einträge                                                                                                             |
| `HETZNER_TTL`, `HETZNER_INTERVAL_SECONDS` | `60`, `900`          | Wie lange andere sich die Einträge merken dürfen und wie oft sie geprüft werden, in Sekunden                                                      |
| `HETZNER_FORCE_IP`                        | –                    | Eine feste Adresse statt der gefundenen                                                                                                           |

## Statische Dateien

Nur nötig, wenn Sie Attraccess ohne Docker betreiben.

| Variable                    | Standard im Image         | Beschreibung                      |
| --------------------------- | ------------------------- | --------------------------------- |
| `STATIC_FRONTEND_FILE_PATH` | `/app/dist/apps/frontend` | Ordner mit den gebauten Webseiten |
| `STATIC_DOCS_FILE_PATH`     | `/app/docs`               | Ordner mit dieser Dokumentation   |

## Siehe auch

- [Installation mit Docker Compose](installation/docker-compose.md)
- [Einstellungen in der Anwendung](settings/overview.md)
- [Sicherheit](settings/security.md)
