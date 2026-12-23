# Umgebungsvariablen

<!-- llms-description: Alle Umgebungsvariablen von Attraccess: Pflichtwerte, Adressen, Datenbank, Speicher, Protokolle, Sitzungen, Plugins, Lizenzserver, Backups, Coolify und balena. -->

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

| Variable              | Beschreibung                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `AUTH_SESSION_SECRET` | Ein langer zufälliger Schlüssel, z. B. aus `openssl rand -base64 32`. Er schützt Anmeldungen, gespeicherte Passwörter und Kartenschlüssel. |
| `DATABASE_URL`        | Die Adresse der [Datenbank](#datenbank), z. B. `postgres://benutzer:passwort@postgres:5432/attraccess`                                     |

> [!WARNING]
> Bewahren Sie `AUTH_SESSION_SECRET` zusammen mit Ihren [Backups](installation/backup-restore.md) auf und ändern Sie es nicht. Wenn es sein muss, [lesen Sie zuerst dies](settings/security.md#das-secret-ändern).

## Adressen und Netzwerk

| Variable                         | Standard | Beschreibung                                                                                                                                                                                                                                    |
| -------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_URL`                 | –        | Die Adresse von Attraccess. Sie wird zur [freigegebenen Website](settings/security.md#freigegebene-websites). Links in E-Mails nutzen dagegen die **Anwendungs-URL** aus den Einstellungen.                                                     |
| `ATTRACCESS_PUBLIC_INTERNET_URL` | –        | Die Adresse aus dem Internet, falls sie anders lautet. Ebenfalls eine freigegebene Website. SumUp nutzt dagegen die **Öffentliche Internet-URL** aus den Einstellungen.                                                                         |
| `ATTRACCESS_FRONTEND_URL`        | –        | Nur, wenn die Webseiten auf einem eigenen Server liegen. Ebenfalls eine freigegebene Website und das Ziel nach dem Abmelden mit SSO.                                                                                                            |
| `ATTRACCESS_TRUSTED_ORIGINS`     | –        | Weitere [freigegebene Websites](settings/security.md#freigegebene-websites), durch Kommas getrennt, z. B. `https://portal.example.com`. Keine Platzhalter, keine Pfade.                                                                         |
| `TRUST_PROXY`                    | –        | Wie viele Reverse Proxies vor Attraccess stehen: `1` für einen (nginx, Traefik, Caddy), `2` für ein CDN und einen Proxy. Oder eine Liste ihrer Adressen. Siehe [Reverse Proxies](settings/security.md#reverse-proxies-und-die-echte-client-ip). |
| `PORT`                           | `3000`   | Der Port, auf dem Attraccess im Container lauscht                                                                                                                                                                                               |
| `TZ`                             | –        | Ihre Zeitzone, z. B. `Europe/Berlin`: für E-Mails, Reservierungen, die Uhren der Reader und Plugin-Updates. Ohne sie nutzt das Image UTC.                                                                                                       |
| `MCP_OAUTH_CLIENTS`              | –        | Feste Programme, die [KI-Assistenten](developer/mcp.md) verbinden dürfen, als JSON-Liste. Selten nötig; die meisten Programme registrieren sich selbst.                                                                                         |

> [!WARNING]
> Setzen Sie hinter einem Reverse Proxy immer `TRUST_PROXY`. Ohne die Variable scheinen alle Personen, Reader und PCs von derselben Adresse zu kommen und teilen sich die Grenzen für Anmeldungen, [Kopplung](attractap/pairing.md) und [Companions](devices/companion.md). Geben Sie nicht mehr Proxys an, als es gibt, sonst können Besucher ihre Adresse fälschen.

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

Der Stack bringt das Platzhalter-Passwort `change-me` mit. **Ersetzen Sie es vor dem ersten Start**: Später wirkt eine Änderung der Variable auf eine bestehende Datenbank nicht mehr.

Setzen Sie beide als Gerätevariablen, mit demselben Passwort:

| Variable            | Wert                                                                 |
| ------------------- | -------------------------------------------------------------------- |
| `POSTGRES_PASSWORD` | Nur Buchstaben und Ziffern, z. B. aus `openssl rand -hex 24`         |
| `DATABASE_URL`      | `postgres://attraccess:<dasselbe Passwort>@postgres:5432/attraccess` |

So ändern Sie das Passwort später:

1. Öffnen Sie in balenaCloud ein Terminal des Dienstes `postgres` (oder `balena ssh <geräte-uuid> postgres`) und führen Sie aus:

   ```bash
   psql -U attraccess -d attraccess -c "ALTER USER attraccess WITH PASSWORD '<neues Passwort>'"
   ```

2. Setzen Sie `POSTGRES_PASSWORD` und `DATABASE_URL` auf das neue Passwort.

## Speicher

| Variable              | Standard       | Beschreibung                                                        |
| --------------------- | -------------- | ------------------------------------------------------------------- |
| `STORAGE_ROOT`        | `/app/storage` | Ordner für Bilder, Dokumente und Plugins. Ohne Docker: `./storage`. |
| `MAX_FILE_SIZE_BYTES` | `10485760`     | Größte Datei, die hochgeladen werden kann, in Bytes (10 MB)         |
| `CACHE_MAX_AGE_DAYS`  | `7`            | Wie viele Tage verkleinerte Bilder aufgehoben werden                |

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
| `SESSION_COOKIE_MAX_AGE`   | `604800000`         | Wie lange jemand angemeldet bleibt, in Millisekunden (7 Tage)                                                                                                                                             |
| `VALKEY_URL`               | –                   | Adresse eines Valkey- oder Redis-Servers für Sitzungen, z. B. `redis://valkey:6379` (`rediss://` mit Verschlüsselung). Ohne sie liegen Sitzungen in der Datenbank. Coolify und balena setzen sie für Sie. |
| `ATTRACCESS_INSTANCE_NAME` | `<hostname>:<PORT>` | Name dieser Instanz, verwendet mit `VALKEY_URL` und in [MQTT-Client-IDs](mqtt/server-setup.md#client-id). Jede Instanz braucht einen eigenen, der nach einem Neustart gleich bleibt. Kein `\|` darin.     |

Die meisten Installationen betreiben Attraccess einmal und brauchen nichts davon. Wenn Sie **mehrere Instanzen** hinter einem Load Balancer betreiben:

- Alle brauchen `VALKEY_URL` mit demselben Server. Verwenden Sie einen einzelnen Valkey-Server oder einen mit Sentinel, keinen Cluster.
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

> [!WARNING]
> Bei `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` bedeutet **jeder** Wert „an“, auch `false`. Zum Ausschalten entfernen Sie die Zeile.

## Lizenzserver und Telemetrie

| Variable                 | Standard                         | Beschreibung                                                                 |
| ------------------------ | -------------------------------- | ---------------------------------------------------------------------------- |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false`: gar kein Kontakt zum [Lizenzserver](installation/license-server.md) |
| `TELEMETRY_ENABLED`      | `true`                           | `false`: kein täglicher Bericht. Lizenzen kommen weiter an.                  |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.com` | Adresse des Lizenzservers                                                    |

## SSL / TLS

| Variable                                | Standard | Beschreibung                                                                                                                                     |
| --------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` | aus      | Jeder Wert: Attraccess nutzt ein selbst erstelltes Zertifikat. [Nur für Tests](installation/ssl-setup.md#option-2-selbst-signierte-zertifikate). |
| `SSL_KEY_FILE`, `SSL_CERT_FILE`         | –        | Haben keine Wirkung. Verwenden Sie für Ihr eigenes Zertifikat einen [Reverse Proxy](installation/ssl-setup.md).                                  |

## Matter-Sidecar

Nur für das [Matter-Plugin](plugins/matter/overview.md). So richten Sie ihn ein: [Docker Compose](installation/docker-compose.md#matter-sidecar) und die [Betriebsanleitung](plugins/matter/operator.md#von-der-installation-vorgegeben). Bei Coolify ist nichts zu setzen.

| Variable                         | Standard                                   | Beschreibung                                                                                            |
| -------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_AUTH_TOKEN`      | –                                          | Das gemeinsame Token, aus `openssl rand -base64 48`. Setzen Sie es auf balena für alle Dienste.         |
| `MATTER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | Stattdessen eine Datei mit dem Token                                                                    |
| `MATTER_SIDECAR_URL`             | –                                          | Adresse des Sidecars, z. B. `https://host.docker.internal:8581`. Die mitgelieferten Dateien setzen sie. |
| `MATTER_SIDECAR_PORT`            | `8581`                                     | Port des Sidecars. Ändern Sie auf balena auch `MATTER_SIDECAR_URL`.                                     |
| `MATTER_SIDECAR_CA_FILE`         | –                                          | CA-Datei (PEM), nur wenn der Sidecar ein eigenes Zertifikat von Ihnen hat                               |
| `MATTER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/matter-sidecar:latest` | Image des Sidecars; `:next` mit einem Nightly-Attraccess                                                |

## Monitoring

Für [Prometheus und Grafana](monitoring/prometheus-grafana.md).

| Variable                                       | Standard         | Beschreibung                                                                                               |
| ---------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `PROMETHEUS_METRICS_API_KEY`                   | –                | Der Schlüssel aus **Einstellungen → Überwachung**                                                          |
| `PUSHOVER_API_TOKEN`, `PUSHOVER_USER_KEY`      | –                | Beide gesetzt: Grafana schickt Alarme auf Ihr Handy                                                        |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | `admin`, `admin` | Erste Anmeldung bei Grafana (Coolify). Auf balena: `GF_SECURITY_ADMIN_USER`, `GF_SECURITY_ADMIN_PASSWORD`. |
| `PROMETHEUS_RETENTION`                         | `30d`            | Wie lange die Zahlen aufgehoben werden (Coolify)                                                           |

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

Nur `TZ`, `LOG_LEVELS`, `ATTRACCESS_PUBLIC_INTERNET_URL`, `LICENSE_SERVER_ENABLED` und `TELEMETRY_ENABLED` werden von selbst an Attraccess weitergegeben. Für jede andere Variable dieser Seite ergänzen Sie unter `environment:` des Dienstes `attraccess` eine Zeile.

## balena

| Variable                                                      | Standard             | Beschreibung                                                                                                                                       |
| ------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MY_BALENA_API_TOKEN`                                         | –                    | Damit können Sie [das Gerät in Attraccess neu starten oder herunterfahren](installation/overview.md#das-gerät-neu-starten-oder-herunterfahren)     |
| `CONFIG_UI_PASSWORD`                                          | –                    | Passwort der Seite für DNS- und Prometheus-Einstellungen auf Port 5380 des Geräts, mindestens 12 Zeichen. Ohne Passwort startet diese Seite nicht. |
| `CONFIG_UI_USERNAME`                                          | `admin`              | Benutzername dieser Seite                                                                                                                          |
| `CONFIG_UI_ALLOW_WEAK_PASSWORD`                               | –                    | `true` erlaubt ein kürzeres Passwort. Nicht empfohlen.                                                                                             |
| `DNS_SERVER_ENABLED`                                          | `false`              | `true`: Das Gerät beantwortet DNS-Anfragen in Ihrem Netzwerk                                                                                       |
| `DNS_UPSTREAM_1`, `DNS_UPSTREAM_2`                            | `1.1.1.1`, `8.8.8.8` | Wo es alle anderen Namen nachfragt                                                                                                                 |
| `DNS_LOCAL_DOMAIN`                                            | –                    | Domain Ihres lokalen Netzwerks                                                                                                                     |
| `DNS_LISTEN_ADDRESS`                                          | –                    | Adresse des Geräts, auf der es antwortet                                                                                                           |
| `DNS_LOG_QUERIES`                                             | `false`              | `true` schreibt jede Anfrage ins Protokoll                                                                                                         |
| `HETZNER_DNS_UPDATER_ENABLED`                                 | –                    | `true`: hält einen DNS-Eintrag bei Hetzner auf der lokalen Adresse des Geräts                                                                      |
| `HETZNER_API_TOKEN`, `HETZNER_ZONE_ID`, `HETZNER_RECORD_NAME` | –                    | Zugang, Zone und Name dieses Eintrags                                                                                                              |
| `HETZNER_TTL`                                                 | `60`                 | Wie lange andere sich den Eintrag merken dürfen, in Sekunden                                                                                       |
| `HETZNER_FORCE_IP`                                            | –                    | Eine feste Adresse statt der gefundenen                                                                                                            |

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
