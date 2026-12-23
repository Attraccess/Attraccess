# Umgebungsvariablen

<!-- llms-description: Referenz aller Umgebungsvariablen zur Konfiguration von Attraccess: Pflichteinstellungen, Anwendung, Logs, Datenbank, Backup, Speicher, TLS sowie Lizenzserver und Telemetrie. -->

Alle Konfigurationsoptionen für Attraccess, die über Umgebungsvariablen gesetzt werden können.

## Pflichteinstellungen

| Variable              | Beschreibung                                                                                                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SESSION_SECRET` | Geheimer Schlüssel für die Verschlüsselung von Sitzungsdaten. Er schützt auch die gespeicherten Schlüssel der Reader-Kopplung; sichern Sie ihn zusammen mit der Datenbank. Verwenden Sie einen zufälligen, langen Wert. |
| `ATTRACCESS_URL`      | Die URL, unter der Benutzer auf Attraccess zugreifen, z.B. `https://attraccess.meine-domain.de`                                                                                                                         |

## Anwendung

| Variable                         | Standard                 | Beschreibung                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ATTRACCESS_URL`                 | –                        | Haupt-URL der Anwendung. Sie ist eine [freigegebene Website](settings/security.md#freigegebene-websites).                                                                                                                                                                                                                                                                                 |
| `ATTRACCESS_PUBLIC_INTERNET_URL` | –                        | Öffentliche Adresse, falls sie sich von `ATTRACCESS_URL` unterscheidet. Sie ist eine [freigegebene Website](settings/security.md#freigegebene-websites). Zahlungs-Callbacks (SumUp) nutzen stattdessen **Öffentliche Internet-URL** unter Einstellungen → Anwendungseinstellungen.                                                                                                        |
| `ATTRACCESS_FRONTEND_URL`        | –                        | Adresse eines separat ausgelieferten Frontends. Sie ist eine [freigegebene Website](settings/security.md#freigegebene-websites) und wird für Rücksprünge nach dem SSO-Logout verwendet.                                                                                                                                                                                                   |
| `ATTRACCESS_TRUSTED_ORIGINS`     | –                        | Kommagetrennte Liste zusätzlicher [freigegebener Websites](settings/security.md#freigegebene-websites) als exakte Origins, z.B. `https://portal.example.com`. Keine Wildcards, keine Pfade. Ungültige Einträge werden protokolliert und übersprungen.                                                                                                                                     |
| `LOG_LEVELS`                     | `error,warn,log`         | Kommagetrennte Protokollebenen: `error`, `warn`, `log`, `debug`, `verbose`                                                                                                                                                                                                                                                                                                                |
| `LOG_DESTINATIONS`               | `console`                | Kommagetrennte registrierte Treiber für API-Logs: zunächst `console`, `file`. Namen werden getrimmt, kleingeschrieben und dedupliziert.                                                                                                                                                                                                                                                   |
| `LOG_FILE_PATH`                  | `<STORAGE_ROOT>/api.log` | Optionale Pfadüberschreibung für `file`; standardmäßig `api.log` direkt im Speicherverzeichnis (`./storage`, wenn `STORAGE_ROOT` nicht gesetzt ist). Explizite Pfade dürfen nicht leer sein; andernfalls ignoriert. Relative Pfade beziehen sich auf das Arbeitsverzeichnis des API-Prozesses; absolute Pfade sind erlaubt.                                                               |
| `TZ`                             | –                        | Die eine Zeitzone der Instanz, z.B. `Europe/Berlin`: gilt für alle E-Mails, Reservierungen (buchbare Zeiten, Raster, Kalender-Feeds, Texte), Reader-Uhren und das Zeitfenster für automatische Plugin-Updates. Ohne Angabe die Systemzeitzone des Servers; im Docker-Image UTC. E-Mails schreiben Datum und Uhrzeit nach dem Datums-/Zeit-Sprachcode des Nutzers oder der E-Mail-Sprache. |
| `TRUST_PROXY`                    | –                        | Anzahl vertrauenswürdiger Reverse-Proxy-Hops, damit das Auth-Rate-Limiting die echte Client-IP verwendet. `1` = einzelner Proxy (nginx/Traefik/Caddy), `2` = CDN + Proxy, oder eine kommagetrennte Liste vertrauenswürdiger Proxy-IPs/CIDRs (bzw. `loopback`, `linklocal`, `uniquelocal`). Nicht gesetzt = keinem Proxy vertrauen.                                                        |

> [!NOTE]
> `TRUST_PROXY` ist **standardmäßig deaktiviert**. Hinter einem Reverse Proxy scheint sonst jede Anfrage von der Proxy-IP zu kommen, sodass das Auth-Rate-Limiting alle Benutzer gemeinsam drosselt statt des eigentlichen Angreifers. Setzen Sie den Wert passend zu Ihrer Proxy-Kette (meist `1`). Mehr Hops zu vertrauen als tatsächlich existieren, erlaubt Clients das Fälschen ihrer IP — siehe [Sicherheit](settings/security.md#reverse-proxies-und-die-echte-client-ip). Wird nach einem Neustart wirksam.
>
> Auch für die [Reader-Kopplung](attractap/pairing.md) ist die Einstellung wichtig: Die Begrenzungen für Kopplungsanfragen pro Adresse nutzen dieselbe Client-IP. Ohne `TRUST_PROXY` teilen sich alle Reader hinter dem Proxy ein Limit.
>
> Auch die Begrenzungen für Verbindungen und Registrierungen von [Companion-PCs](devices/companion.md) nutzen diese Client-IP. Ohne `TRUST_PROXY` teilen sich alle PCs hinter dem Proxy eine Adresse und deren Limits.

## API-Anwendungslogs

```dotenv
LOG_LEVELS=error,warn,log
LOG_DESTINATIONS=console,file
# Optionaler anderer Pfad: LOG_FILE_PATH=./custom/api.log
```

Ohne Zielkonfiguration schreiben bestehende Installationen weiterhin nur auf die Konsole. Neue lokale Setups übernehmen diese aktiven Einträge aus `.env.example`: `pnpm serve` ergänzt API-Logs in `api.log` direkt im Speicherverzeichnis des eigenen Worktrees und zeigt sie auf der Konsole. Bestehende `.env`-Dateien werden nicht verändert. `LOG_DESTINATIONS=file` wählt nur die Datei, `console` nur die Konsole. Eine leere Auswahl, unbekannte Namen oder ungültige Optionen ausgewählter Treiber brechen den Start mit einem Konfigurationsfehler ab.

Alle Ziele verwenden den bisherigen Nest-11-Filter für `LOG_LEVELS`. Explizit aufgeführte Ebenen sowie Ebenen mit mindestens der Schwere der schwersten aufgeführten Ebene sind aktiv. `log` aktiviert beispielsweise `log,warn,error,fatal`, während `debug,error` nur `debug,error,fatal` aktiviert. Ein leeres `LOG_LEVELS` deaktiviert Anwendungseinträge. `fatal`-Aufrufe folgen dem Nest-Filter, sind aber kein erlaubter Konfigurationsname. Der Dateitreiber erstellt fehlende Verzeichnisse und hängt lesbare UTF-8-Logs ohne ANSI-Codes an. Frühere Einträge bleiben bei Neustarts erhalten. Die Konsole behält Nest-Format und Routing: Fehler gehen an stderr, andere Ebenen an stdout. Authentifizierungszeilen bleiben fail2ban-kompatibel.

Änderungen werden nach einem API-Neustart wirksam. Gepufferte Startmeldungen verwenden dasselbe Routing. Beim regulären Herunterfahren (SIGINT/SIGTERM) werden ausstehende Schreibvorgänge abgeschlossen und Ziele geschlossen; erzwungenes Beenden garantiert dies nicht. Ein Ziel, das bei Initialisierung oder Betrieb ausfällt, wird für den restlichen Prozess deaktiviert und einmal über den direkten stderr-Pfad gemeldet. Funktionierende Ziele laufen weiter. Fallen alle Ziele aus, läuft die API ohne Zustellung von Anwendungslogs weiter. Nach Beheben der Ursache startet ein Neustart das Ziel erneut. Startfehler vor der Routing-Konfiguration bleiben auf der Konsole sichtbar.

In Containern benötigt die API Schreibrechte für den Pfad. Mounten Sie das Verzeichnis, wenn Logs einen Containerwechsel überleben sollen. Rotation, Aufbewahrungsregeln, Remote-Treiber, Ebenen pro Ziel und Live-Konfiguration sind nicht enthalten. Das Routing betrifft nur API-Anwendungs- und Framework-Logs. Persistierte Audit-Einträge, Flow-Log-Aufzeichnungen sowie Frontend-, Firmware-, Companion- und Dev-Launcher-Ausgaben behalten ihr eigenes Verhalten. Generierte Dateien unter `storage/` und `log/` sind gitignored. Entwickler können [weitere Transports registrieren](developer/logging.md).

## Datenbank

Attraccess speichert alle Daten in PostgreSQL. Eine andere Laufzeitdatenbank gibt es nicht: SQLite wird nur einmalig gelesen, wenn eine bestehende 1.x-Installation übernommen wird, siehe [Aktualisierung](installation/updating.md#umzug-von-sqlite-auf-postgresql).

| Variable            | Standard   | Beschreibung                                                                                                                                                                                                                                              |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`      | –          | **Pflicht.** Verbindungs-URL der PostgreSQL-Datenbank, z. B. `postgres://benutzer:passwort@postgres:5432/attraccess`. Sonderzeichen im Passwort müssen prozentkodiert sein.                                                                               |
| `DATABASE_SSL`      | `off`      | TLS zu PostgreSQL: `off`, `require`, `verify-ca` oder `verify-full`. `true` und `1` bedeuten `require`; `false` und `0` bedeuten `off`.                                                                                                                   |
| `DATABASE_POOL_MAX` | `10`       | Maximale Verbindungen im Pool eines API-Prozesses, eine ganze Zahl von 1 bis 500. Halten Sie sie unter `max_connections` des Servers geteilt durch die Zahl der API-Instanzen.                                                                            |
| `DATABASE_SCHEMA`   | `public`   | PostgreSQL-Schema, das die Tabellen und die Migrationstabelle enthält. Ein einfacher SQL-Bezeichner. Ein anderes Schema als `public` wird beim Start angelegt, falls es fehlt (der Datenbankbenutzer braucht dafür das Recht `CREATE` auf der Datenbank). |
| `DATABASE_TYPE`     | `postgres` | Datenbank-Engine. Nur `postgres` wird unterstützt. `sqlite` bricht den Start mit einer Meldung ab, die auf die [Upgrade-Anleitung](installation/updating.md) verweist; jeder andere Wert bricht ihn ebenfalls ab.                                         |

Fehlt eine Einstellung oder ist sie ungültig, bricht der Start mit einer klaren Meldung ab, die nie das Passwort enthält. Das Image enthält kein PostgreSQL: Betreiben Sie es als eigenen Dienst (alle mitgelieferten Compose-Dateien enthalten bereits einen, festgelegt auf `postgres:18.7-alpine`). Zur Sicherung siehe [Backup & Wiederherstellung](installation/backup-restore.md).

TLS wird ausschließlich mit `DATABASE_SSL` eingestellt. TLS-Parameter in `DATABASE_URL` (`ssl`, `sslmode`, `sslrootcert`, `sslcert`, `sslkey`, `sslpassword`, `sslcompat`) werden beim Start abgelehnt, weil sie `DATABASE_SSL` stillschweigend überschreiben würden. Ist das Serverzertifikat von einer privaten CA signiert, verwenden Sie `verify-ca` oder `verify-full` und lassen `NODE_EXTRA_CA_CERTS` auf die CA-Datei (PEM) zeigen, z. B. `NODE_EXTRA_CA_CERTS=/certs/db-ca.pem` mit der in den Container eingebundenen Datei. Auch die Sitzungsparameter `options` und `application_name` werden abgelehnt: Die API setzt Zeitzone, Lock-Timeout, Suchpfad (siehe `DATABASE_SCHEMA`) und Anwendungsnamen selbst.

### PostgreSQL auf balena

Der balena-Stack (`docker-compose.balena.yml`) startet einen Dienst `postgres` mit dem Benutzer und der Datenbank `attraccess`. balena kann Werte nicht aus anderen Variablen zusammensetzen, daher liest der Stack die Datenbankeinstellungen aus `.env.docker-compose`, die mit dem Platzhalter-Passwort `change-me` ausgeliefert wird. **Ersetzen Sie es vor dem ersten Start** (bzw. vor dem Upgrade, das PostgreSQL hinzufügt): Das `postgres`-Image legt das Passwort fest, wenn es das Volume `postgres-data` anlegt, und eine spätere Änderung der Variable wirkt auf ein bestehendes Volume nicht mehr.

Setzen Sie **beide** als balena-Gerätevariablen, mit demselben Passwort (sie überschreiben `.env.docker-compose`):

| Variable            | Wert                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_PASSWORD` | Ein zufälliges Passwort, nur Buchstaben und Ziffern (z. B. `openssl rand -hex 24`).                          |
| `DATABASE_URL`      | `postgres://attraccess:<dasselbe Passwort>@postgres:5432/attraccess`, genutzt von Attraccess und vom Backup. |

So ändern Sie das Passwort später:

1. Öffnen Sie eine Shell im Container `postgres` (Terminal im balenaCloud-Dashboard oder `balena ssh <geräte-uuid> postgres`) und setzen Sie das neue Passwort:

   ```bash
   psql -U attraccess -d attraccess -c "ALTER USER attraccess WITH PASSWORD '<neues Passwort>'"
   ```

2. Setzen Sie `POSTGRES_PASSWORD` und `DATABASE_URL` auf das neue Passwort. balena startet die Dienste mit den neuen Werten neu.

Zur Engine-Naht siehe [Datenbank-Backend hinzufügen](developer/adding-a-database-backend.md).

### Backup-Sidecar (balena)

Der balena-Stack enthält einen Dienst `backup`, der Datenbank und Volumes mit restic sichert. Er wird mit den folgenden Variablen konfiguriert, siehe [Backup & Wiederherstellung](installation/backup-restore.md#balena-restic-sidecar).

| Variable                                                         | Standard            | Beschreibung                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_REPOSITORY`                                              | –                   | restic-Repository, z. B. `s3:s3.amazonaws.com/bucket/attraccess`. Auf balena Pflicht: Ohne diese Angabe startet Attraccess nicht, außer `BACKUP_DISABLED=true` ist gesetzt. Als Gerätevariable setzen, nicht als Flottenvariable.                                                                                                                                     |
| `BACKUP_PASSWORD`                                                | –                   | Verschlüsselt das Repository. Pflicht; ohne es sind die Backups nicht lesbar. Auf balena startet Attraccess ohne diese Angabe nicht, außer `BACKUP_DISABLED=true` ist gesetzt.                                                                                                                                                                                        |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `B2_*`, …          | –                   | Zugangsdaten des Backup-Ziels, unverändert an restic weitergereicht.                                                                                                                                                                                                                                                                                                  |
| `BACKUP_SCHEDULE`                                                | `0 3 * * *`         | Cron-Ausdruck (5 Felder); standardmäßig jede Nacht um 03:00 Uhr. Der Start prüft ihn: Ein ungültiger Ausdruck (falsche Anzahl Felder, Werte außerhalb des Bereichs) verhindert den Start von Attraccess.                                                                                                                                                              |
| `BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY` | `7`, `4`, `6`       | Wie viele tägliche, wöchentliche und monatliche Snapshots behalten werden.                                                                                                                                                                                                                                                                                            |
| `BACKUP_HOST`                                                    | `attraccess`        | Name dieser Installation im Repository. Nutzen Sie ein Repository pro Installation; nur wenn sich Geräte eines teilen, geben Sie jedem ein eigenes `BACKUP_HOST`.                                                                                                                                                                                                     |
| `BACKUP_DISABLED`                                                | –                   | `true` schaltet Backups bewusst ab: Attraccess startet ohne sie und protokolliert eine Warnung.                                                                                                                                                                                                                                                                       |
| `BACKUP_MAX_AGE_HOURS`                                           | `30`                | Der Alarm `BackupTooOld` löst aus, wenn das letzte erfolgreiche Backup älter ist (vor dem ersten Erfolg: gezählt ab dem Start des Sidecars). Der Start prüft den Wert: Falls gesetzt, muss er eine ganze Zahl von Stunden größer als 0 sein, sonst startet Attraccess nicht.                                                                                          |
| `BACKUP_CONNECT_TIMEOUT_SECONDS`                                 | `120`               | Wie lange ein Lauf auf das Backup-Ziel wartet, bevor er fehlschlägt (restic allein versucht es etwa 15 Minuten lang). Der Start prüft den Wert: Falls gesetzt, muss er eine ganze Zahl größer als 0 sein, sonst startet Attraccess nicht.                                                                                                                             |
| `BACKUP_DATABASE_URL`                                            | `DATABASE_URL`      | Zu sichernde und wiederherzustellende Datenbank, wenn sie von `DATABASE_URL` abweicht (andere Zugangsdaten oder libpq-TLS-Parameter wie `?sslmode=require`, die `DATABASE_URL` nicht enthalten darf). Der Start prüft das Schema der verwendeten URL (dieser, sonst `DATABASE_URL`): Es muss `postgres://` oder `postgresql://` sein, sonst startet Attraccess nicht. |
| `BACKUP_PG_WAIT_SECONDS`                                         | `120`               | Wie lange ein Lauf auf PostgreSQL wartet, bevor er fehlschlägt.                                                                                                                                                                                                                                                                                                       |
| `BACKUP_FORCE`                                                   | –                   | `true` lässt jede Wiederherstellung eine nicht leere Datenbank ersetzen, wie `restore --force`.                                                                                                                                                                                                                                                                       |
| `BACKUP_STATE_DIR`                                               | `/var/lib/backup`   | Arbeitsverzeichnis des Sidecars (Volume `backup-state`): der Dump während eines Laufs, der restic-Cache, die Sperre und die Werte hinter den Backup-Metriken.                                                                                                                                                                                                         |
| `BACKUP_DATA_DIR`                                                | `/external-storage` | Verzeichnis, unter dem die zu sichernden Volumes eingebunden sind.                                                                                                                                                                                                                                                                                                    |

## Speicher

| Variable              | Standard       | Beschreibung                                      |
| --------------------- | -------------- | ------------------------------------------------- |
| `STORAGE_ROOT`        | `/app/storage` | Basisverzeichnis für alle persistenten Daten      |
| `MAX_FILE_SIZE_BYTES` | `10485760`     | Maximale Dateigröße für Uploads (Standard: 10 MB) |
| `CACHE_MAX_AGE_DAYS`  | `7`            | Wie lange Bilder im Cache bleiben (Tage)          |

## Lizenzserver und Telemetrie

| Variable                 | Standard                         | Beschreibung                                                                                                                                                                                       |
| ------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false` schaltet Registrierung, Lizenzsynchronisierung und Telemetrie ab: Es wird keine Anfrage an den Lizenzserver gestellt. Siehe [Lizenzserver und Telemetrie](installation/license-server.md). |
| `TELEMETRY_ENABLED`      | `true`                           | `false` sendet keinen täglichen Telemetriebericht; die Lizenzsynchronisierung läuft weiter.                                                                                                        |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.com` | Adresse des Lizenzservers.                                                                                                                                                                         |

## Lizenzschlüssel und E-Mail

Lizenzschlüssel und E-Mail-Server (SMTP) sind keine Umgebungsvariablen. Tragen Sie sie im [Einrichtungsassistenten](setup/first-time-setup.md) oder unter **Einstellungen** ein; siehe [E-Mail / SMTP-Konfiguration](setup/smtp-email.md).

## SSL / TLS

| Variable                                | Standard | Beschreibung                                      |
| --------------------------------------- | -------- | ------------------------------------------------- |
| `SSL_GENERATE_SELF_SIGNED_CERTIFICATES` | `false`  | Selbst-signierte Zertifikate automatisch erzeugen |
| `SSL_KEY_FILE`                          | –        | Pfad zur SSL-Schlüsseldatei                       |
| `SSL_CERT_FILE`                         | –        | Pfad zur SSL-Zertifikatsdatei                     |

> [!TIP]
> Für die meisten Setups empfehlen wir einen [Reverse Proxy](installation/ssl-setup.md) für SSL anstelle der eingebauten SSL-Unterstützung.

## Sitzung

| Variable                   | Standard            | Beschreibung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_SESSION_SECRET`      | –                   | **Pflicht.** Geheimer Schlüssel für Sitzungsverschlüsselung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `SESSION_COOKIE_MAX_AGE`   | `604800000`         | Maximale Sitzungsdauer in Millisekunden (Standard: 7 Tage)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `VALKEY_URL`               | –                   | Verbindungs-URL für einen Valkey/Redis-kompatiblen Sitzungsspeicher (z. B. `redis://valkey:6379`). Wenn gesetzt, werden Sitzungen in Valkey mit nativem TTL gespeichert statt in PostgreSQL. **Erforderlich, sobald mehr als eine API-Instanz läuft**: Valkey koordiniert dann auch die Instanzen (Sammeleinweisungen, Aufsichtsanfragen, Leser-Routing). Ohne Konfiguration werden PostgreSQL und eine einzelne Instanz verwendet. Unterstützt jede `ioredis`-kompatible URL zu einem eigenständigen Server oder einem hinter Sentinel, inkl. `rediss://` (TLS) und ElastiCache; ein geshardeter Redis/Valkey Cluster wird nicht unterstützt. |
| `ATTRACCESS_INSTANCE_NAME` | `<hostname>:<PORT>` | Name dieser API-Instanz in den Valkey-Sperren und Heartbeats von Starts und Enden an Maschinen (mit `VALKEY_URL`) und Servername für [MQTT-Client-IDs](mqtt/server-setup.md#client-id). Muss unter gleichzeitig laufenden Instanzen eindeutig sein und bei Neustarts derselben Instanz gleich bleiben; darf kein `\|` enthalten. Siehe [Aktive Sitzungen auf gemeinsam genutzten Maschinen](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen).                                                                                                                                                         |

> [!NOTE]
> Die mitgelieferten Docker-Compose-Varianten (Balena, Coolify) enthalten einen `valkey/valkey:9-alpine`-Sidecar und setzen `VALKEY_URL` automatisch. Für externe Deployments muss `VALKEY_URL` auf die eigene Valkey/Redis-Instanz zeigen.

> [!NOTE]
> Ist `VALKEY_URL` gesetzt, startet die API auch dann, wenn Valkey nicht erreichbar ist (etwa während der Valkey-Container noch startet). Bis Valkey erreichbar ist, protokolliert sie eine Warnung und bei jedem Verbindungsversuch eine Zeile `Valkey connection error`. Sitzungen werden nicht nach PostgreSQL verlagert: Bis Valkey wieder erreichbar ist, werden Anmeldungen, Anfragen angemeldeter Benutzer und Anfragen mit API-Tokens mit `503 Service Unavailable` beantwortet; öffentliche Seiten funktionieren weiter. Sobald Valkey wieder erreichbar ist, funktioniert die Anmeldung wieder, und die Invalidierung des Berechtigungs-Caches sowie die Sperren für Starts und Enden von Maschinen über API-Instanzen hinweg laufen von selbst wieder an, ohne Neustart der API.

> [!NOTE]
> Mehrere API-Instanzen hinter einem Load Balancer brauchen `VALKEY_URL`, alle mit derselben Valkey-Instanz. Jede Instanz meldet sich dann mit einem Herzschlag (15 s nach dem letzten gilt sie als weg) und teilt über Valkey: welche Instanz die Websocket-Verbindung welches Attractap-Lesers hält, welcher Ablauf den Bildschirm eines Lesers belegt, laufende Sammeleinweisungen aus dem Web oder vom Leser (Teilnehmende, Beitritts-Sperren, Grenzen für falsche Codes), offene Aufsichtsanfragen und die Live-Updates beider. Leser-Befehle (Sammeleinweisung, Aufsicht, Karten-Einlernen oder -Zurücksetzen scharf schalten, Ressourcenliste, UI, Zeitzone und Sprache, Trennen, Plugin-BLE, Kopplung) erreichen die Instanz, die den Leser hält. Solange Valkey nicht erreichbar ist, beantworten Aktionen, die diesen geteilten Zustand brauchen (Starten, Beitreten, Genehmigen oder Abbrechen, Leser scharf schalten, Koppeln), `503 Service Unavailable`; es gibt keinen Rückfall auf Zustand im Prozess. Ein Valkey, das nicht mehr antwortet, gilt nach 5 s als nicht erreichbar; Anfragen antworten dann mit `503`, statt zu hängen. Ein Antippen am Leser, das keinen geteilten Zustand braucht, funktioniert weiter, und alles läuft wieder an, sobald Valkey zurück ist. Beim Update von einer früheren Version alle Instanzen zusammen neu starten: Ältere Instanzen halten diesen Zustand im eigenen Prozess und teilen ihn nicht. Die Koordination nutzt Lua-Skripte über mehrere Schlüssel und braucht deshalb eine eigenständige Valkey-Instanz (oder eine hinter Sentinel), keinen geshardeten Cluster. Die Cluster-Nachrichten tragen Leser-Befehle und Kopplungs-Freigaben: Valkey gehört in ein privates Netz und braucht ein Passwort (und TLS, wo das Netz geteilt ist).

## Plugins

| Variable                    | Standard               | Beschreibung                                                                                             |
| --------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `PLUGIN_DIR`                | `/app/storage/plugins` | Verzeichnis für Plugins                                                                                  |
| `DISABLE_PLUGINS`           | `false`                | Plugin-System deaktivieren                                                                               |
| `RESTART_BY_EXIT`           | `false`                | Nach einer Plugin- oder Lizenzänderung beenden und Attraccess von Docker oder systemd neu starten lassen |
| `ATTRACCESS_PLUGIN_CHANNEL` | `latest`               | Plugin-Release-Kanal: `latest` oder `next`                                                               |

`DISABLE_PLUGINS` und `RESTART_BY_EXIT` nehmen `true` oder `1` für an und `false` oder `0` für aus. Leer oder nicht gesetzt bedeutet aus; jeder andere Text stoppt die API beim Start mit einer Meldung, die die Einstellung nennt.

`ATTRACCESS_PLUGIN_CHANNEL` ist das npm-Dist-Tag, das der Marktplatz und Plugin-Installationen standardmäßig verwenden: `latest` (veröffentlichte Plugin-Versionen) oder `next` (Nightly-Builds). Offizielle Release-Images verwenden `latest`; die Nightly-Images (`nightly-<sha>`, `nightly-latest`) setzen `next`, damit ein Nightly-Host die Nightly-Builds der Plugins installiert und neuere anbietet. Der Kanal schaltet die [automatischen Updates](plugins/installing-plugins.md#automatische-updates) nicht ein. Mit der Variable überschreiben Sie den Standard des Images; jeder andere Wert stoppt die API beim Start mit einem Konfigurationsfehler. Siehe [Plugins installieren](plugins/installing-plugins.md#release-kanäle).

## Matter-Sidecar

Nur für das [Matter-Plugin](plugins/matter/overview.md). Sind `MATTER_SIDECAR_URL` und ein Token gesetzt, verbindet sich das Plugin damit, und seine Seite Infrastruktur zeigt die Verbindung nur lesend. Starten Sie Attraccess nach einer Änderung neu.

| Variable                         | Standard                                   | Beschreibung                                                                                         |
| -------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `MATTER_SIDECAR_URL`             | –                                          | Sidecar-URL, zum Beispiel `https://host.docker.internal:8581`                                        |
| `MATTER_SIDECAR_AUTH_TOKEN`      | –                                          | Mit dem Sidecar geteiltes Service-Token (`openssl rand -base64 48`)                                  |
| `MATTER_SIDECAR_AUTH_TOKEN_FILE` | –                                          | Datei mit dem Token, statt `MATTER_SIDECAR_AUTH_TOKEN`                                               |
| `MATTER_SIDECAR_CA_FILE`         | –                                          | PEM-CA der eigenen Zertifikatsdateien des Sidecars; ohne sie wird die CA aus dem Token abgeleitet    |
| `MATTER_SIDECAR_PORT`            | `8581`                                     | Port des Sidecars; die Compose- und Coolify-Manifeste bilden daraus auch `MATTER_SIDECAR_URL`        |
| `MATTER_SIDECAR_IMAGE`           | `ghcr.io/attraccess/matter-sidecar:latest` | Sidecar-Image in den Compose- und Coolify-Manifesten; `:next` mit einem Nightly-Image von Attraccess |

- **Docker Compose:** Setzen Sie `MATTER_SIDECAR_AUTH_TOKEN` in `.env`; die [Compose-Beispiele](installation/docker-compose.md#matter-sidecar) übergeben es an beide Dienste.
- **Coolify:** `coolify.docker-compose.yml` erzeugt das Token (`SERVICE_PASSWORD_64_MATTERSIDECAR`) und übergibt es an beide Dienste. Nichts zu setzen.
- **balena:** Legen Sie `MATTER_SIDECAR_AUTH_TOKEN` als Geräte- oder Flottenvariable an. `docker-compose.balena.yml` baut den Sidecar aus dem Quellcode und setzt die URL bereits; für einen anderen Port setzen Sie `MATTER_SIDECAR_PORT` und `MATTER_SIDECAR_URL` als Gerätevariablen.

Der Sidecar läuft im Host-Netzwerk (nur Linux). Erlauben Sie TCP 8581 aus den Docker-Bridge-Netzen, weil Attraccess ihn über das Host-Gateway erreicht (zum Beispiel `ufw allow in from 172.16.0.0/12 to any port 8581 proto tcp`), und sperren Sie ihn für das Internet und andere nicht vertrauenswürdige Netze; eine Firewall, die standardmäßig alles ablehnt, zeigt ohne diese Regel **Eingeschränkt** – **Nicht erreichbar**. Siehe die [Matter-Betriebsanleitung](plugins/matter/operator.md#von-der-installation-vorgegeben).

## Statische Dateien

| Variable                    | Standard                  | Beschreibung            |
| --------------------------- | ------------------------- | ----------------------- |
| `STATIC_FRONTEND_FILE_PATH` | `/app/dist/apps/frontend` | Pfad zum Frontend-Build |
| `STATIC_DOCS_FILE_PATH`     | `/app/docs`               | Pfad zur Dokumentation  |

> [!NOTE]
> Diese Variablen müssen im Normalfall nicht geändert werden. Sie sind nur relevant, wenn Sie Attraccess ohne Docker betreiben.

## Siehe auch

- [Docker Compose Installation](installation/docker-compose.md)
- [SSL einrichten](installation/ssl-setup.md)
- [Sicherheit](settings/security.md)
