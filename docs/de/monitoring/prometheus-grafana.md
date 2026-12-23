# Prometheus & Grafana einrichten

<!-- llms-description: Prometheus und Grafana mit den gebündelten Attraccess-Dashboards per Coolify oder Docker Compose einrichten, inklusive Bearer-Token. -->

Diese Anleitung behandelt die Einrichtung von Prometheus und Grafana zur Erfassung und Visualisierung von Attraccess-Metriken. Attraccess bündelt vorkonfigurierte Dashboards, Datenquellen-Provisioning und eine Prometheus-Scrape-Konfiguration im `attraccess`-Image unter `/app/share/monitoring/` — ein Klon des Repositorys ist für das Deployment des Stacks nicht nötig.

## Funktionsweise des gebündelten Monitorings

Konfigurationen werden im `attraccess`-Image ausgeliefert:

```
/app/share/monitoring/
  prometheus/
    prometheus.yml      # Scrape-Konfiguration für den attraccess-Job
  grafana/
    provisioning/
      datasources/
        prometheus.yml  # Verbindet Grafana mit Prometheus
      alerting/         # Grafana-verwaltete Alarmregeln + Pushover-Routing
      dashboards/
        dashboards.yml  # Dashboard-Provider-Konfiguration
    dashboards/
      attraccess-overview.json
      node-runtime.json
```

Ein kurzlebiger Hilfsdienst `monitoring-init` startet dasselbe Image, kopiert die Dateien beim Stack-Start in benannte Volumes und beendet sich. Prometheus und Grafana mounten diese Volumes nur lesend und hängen von einem erfolgreichen Abschluss von `monitoring-init` ab (`service_completed_successfully`). Dadurch lässt sich die Compose-Datei eigenständig deployen — Operatoren müssen weder das Repository klonen noch ein lokales `./monitoring`-Verzeichnis pflegen.

Wenn Pushover aktiviert ist, starten die gebündelten Compose-Konfigurationen für Coolify, Balena und die Entwicklung nach Grafana außerdem `grafana-contactpoints-cleanup`. Der Dienst entfernt alte dateiprovisionierte `Pushover`-Integrationen ohne Titel-/Nachrichtenvorlagen erst, wenn der aktuelle Empfänger `pushover-attraccess` vorhanden ist. Damit werden doppelte Benachrichtigungen nach Upgrades von älteren Builds behoben; eigene Vorlagen und über UI/API verwaltete Kontaktpunkte bleiben erhalten. Aktualisieren Sie beim Upgrade auch die Compose-Konfiguration, damit dieser Dienst ausgeführt wird.

Die Bereinigung benötigt die **aktuellen** Grafana-Admin-Zugangsdaten. Wenn Sie das Passwort in Grafana geändert haben, setzen Sie `GRAFANA_ADMIN_PASSWORD` (bei Bedarf auch `GRAFANA_ADMIN_USER`) auf diese Zugangsdaten. Diese Variablen setzen ein bestehendes Grafana-Passwort nicht zurück. Auf balena erzeugt das Gerät das Passwort. Es setzt es in Grafana nur, wenn sich das Passwort oder seine Variable ändert; ein in Grafana geändertes Passwort bleibt also. `GF_SECURITY_ADMIN_PASSWORD` / `GF_SECURITY_ADMIN_USER` überschreiben es bei Bedarf, siehe [balena-Gerät einrichten](installation/balena-setup.md#passwörter-anzeigen). Authentifizierungsfehler erscheinen in den Logs des Bereinigungsdienstes; erstellen Sie den Dienst nach Korrektur der Zugangsdaten neu, um ihn erneut auszuführen.

## Coolify-Deployment

Verwenden Sie [`coolify.docker-compose.yml`](https://github.com/Attraccess/Attraccess/blob/main/coolify.docker-compose.yml) aus dem Repo-Root. Coolify generiert das FQDN-Routing und die Passwörter der Dienste automatisch über die Magic-Env-Konventionen `SERVICE_FQDN_*`, `SERVICE_URL_*` und `SERVICE_PASSWORD_*`. Nach dem Deployment:

1. Erstellen Sie einen Metriken-API-Schlüssel unter **Attraccess > Einstellungen > Überwachung** ([Einrichtung](monitoring/setup.md)) und kopieren Sie ihn (der Wert wird nur einmal angezeigt)
2. Setzen Sie in Coolify die Umgebungsvariable `PROMETHEUS_METRICS_API_KEY=<Ihr-Schlüssel>` für den Service und triggern Sie ein Redeploy — `monitoring-init` schreibt den Bearer-Token bei jedem Start in die Prometheus-Konfiguration (siehe [Bearer-Token setzen](#bearer-token-setzen))
3. Öffnen Sie Grafana unter der von Coolify zugewiesenen FQDN und melden Sie sich mit `admin` / `admin` an. Grafana erzwingt einen Passwortwechsel beim ersten Login. Um Zugangsdaten vorzubelegen, überschreiben Sie `GRAFANA_ADMIN_USER` und `GRAFANA_ADMIN_PASSWORD` im Coolify-Env-Tab vor dem ersten Deploy.

Datenquelle und Dashboards werden automatisch provisioniert — keine manuelle Grafana-Konfiguration nötig.

## Manuelles Docker-Compose-Setup

Außerhalb von Coolify fügen Sie folgende Dienste zu Ihrer `docker-compose.yml` hinzu:

```yaml
services:
  # ... Ihr bestehender attraccess-Dienst ...

  monitoring-init:
    image: ghcr.io/attraccess/attraccess:latest
    restart: 'no'
    entrypoint: ['/bin/sh', '-c']
    environment:
      - PROMETHEUS_METRICS_API_KEY=${PROMETHEUS_METRICS_API_KEY:-}
    command:
      - >
        set -e &&
        cp -rT /app/share/monitoring/prometheus /prometheus-config &&
        if [ -n "$$PROMETHEUS_METRICS_API_KEY" ]; then
          sed -i "s|# bearer_token: '<your-metrics-api-key>'|bearer_token: '$$PROMETHEUS_METRICS_API_KEY'|" /prometheus-config/prometheus.yml;
        fi &&
        cp -rT /app/share/monitoring/grafana/provisioning /grafana-provisioning &&
        cp -rT /app/share/monitoring/grafana/dashboards /grafana-dashboards
    volumes:
      - prometheus-config:/prometheus-config
      - grafana-provisioning:/grafana-provisioning
      - grafana-dashboards:/grafana-dashboards

  prometheus:
    image: prom/prometheus:v3.11.3
    restart: unless-stopped
    expose:
      - '9090'
    volumes:
      - prometheus-config:/etc/prometheus:ro
      - prometheus-data:/prometheus
    command:
      - '--config.file=/etc/prometheus/prometheus.yml'
      - '--storage.tsdb.retention.time=30d'
      - '--web.enable-lifecycle'
    depends_on:
      monitoring-init:
        condition: service_completed_successfully

  grafana:
    image: grafana/grafana:13.0.1
    restart: unless-stopped
    expose:
      - '3000'
    environment:
      - GF_SECURITY_ADMIN_USER=${GRAFANA_ADMIN_USER:-admin}
      - GF_SECURITY_ADMIN_PASSWORD=${GRAFANA_ADMIN_PASSWORD:-attraccess}
    volumes:
      - grafana-provisioning:/etc/grafana/provisioning:ro
      - grafana-dashboards:/var/lib/grafana/dashboards:ro
      - grafana-data:/var/lib/grafana
    depends_on:
      monitoring-init:
        condition: service_completed_successfully

volumes:
  prometheus-config:
  prometheus-data:
  grafana-data:
  grafana-provisioning:
  grafana-dashboards:
```

### Umgebungsvariablen

| Variable                     | Standard     | Beschreibung                                                                                                                                                                                                       |
| ---------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GRAFANA_ADMIN_USER`         | `admin`      | Grafana-Admin-Benutzername (nur bei erstem Init wirksam — siehe Fehlerbehebung)                                                                                                                                    |
| `GRAFANA_ADMIN_PASSWORD`     | `attraccess` | Grafana-Admin-Passwort (nur bei erstem Init wirksam — siehe Fehlerbehebung)                                                                                                                                        |
| `PROMETHEUS_METRICS_API_KEY` | _(leer)_     | Bearer-Token, mit dem Prometheus Attraccess scrapt. Wenn gesetzt, schreibt `monitoring-init` ihn in `prometheus.yml`. Beim ersten Deploy leer lassen, dann in Attraccess einen Schlüssel erzeugen und nachreichen. |

> [!WARNING]
> Ändern Sie das Standard-Grafana-Passwort vor der Produktivstellung.

## Bearer-Token setzen

Die gebündelte `prometheus.yml` liefert den Bearer-Token auskommentiert aus — Prometheus benötigt ihn zur Authentifizierung gegen Attraccess `/api/metrics`. Da Attraccess den Metriken-API-Schlüssel nur einmalig anzeigt, ist der Ablauf einseitig: Schlüssel in der Attraccess-UI erzeugen, dann als Umgebungsvariable in den Stack einspielen.

1. Stack ohne `PROMETHEUS_METRICS_API_KEY` deployen. Attraccess startet; Prometheus-Scrapes liefern bis zu Schritt 3 `401` — das ist erwartet.
2. Unter **Attraccess > Einstellungen > Überwachung** einen API-Schlüssel generieren und kopieren (Wert wird nur einmal angezeigt).
3. `PROMETHEUS_METRICS_API_KEY=<Ihr-Schlüssel>` als Umgebungsvariable im Stack setzen:
   - **Coolify**: im Service-Env-Tab eintragen und Redeploy auslösen.
   - **Manuelles Compose**: in die `.env` aufnehmen (oder in der Shell exportieren), dann `docker compose up -d --force-recreate monitoring-init prometheus`.
4. Beim Start führt `monitoring-init` aus:

   ```sh
   sed -i "s|# bearer_token: '<your-metrics-api-key>'|bearer_token: '$PROMETHEUS_METRICS_API_KEY'|" /prometheus-config/prometheus.yml
   ```

   Prometheus mountet die umgeschriebene Konfiguration anschließend nur lesend und authentifiziert sich erfolgreich.

> [!NOTE]
> `monitoring-init` läuft bei jedem Stack-Start und schreibt die Datei aus dem gebündelten Image neu — solange `PROMETHEUS_METRICS_API_KEY` gesetzt bleibt, wird der Bearer-Token automatisch erneut angewendet. Ein Schlüsselwechsel erfordert das Erzeugen eines neuen Schlüssels in Attraccess, das Aktualisieren der Umgebungsvariable und ein Redeploy.

### Gebündelte Scrape-Konfiguration

```yaml
global:
  scrape_interval: 15s
  evaluation_interval: 15s

scrape_configs:
  - job_name: 'attraccess'
    metrics_path: '/api/metrics'
    static_configs:
      - targets: ['attraccess:3000']
    scrape_interval: 10s
    # bearer_token: '<Ihr-Metriken-API-Schlüssel>'
```

> [!NOTE]
> Das Alerting wird vollständig von Grafana verwaltet (siehe `grafana/provisioning/alerting`), daher lädt Prometheus keine `rule_files`.

| Einstellung                | Standard | Beschreibung                                                |
| -------------------------- | -------- | ----------------------------------------------------------- |
| `scrape_interval` (Job)    | `10s`    | Scrape-Intervall pro Job für den Attraccess-Job             |
| `scrape_interval` (global) | `15s`    | Standard-Scrape-Intervall für alle anderen Jobs             |
| `evaluation_interval`      | `15s`    | Wie oft Prometheus Aufzeichnungs- und Alarmregeln auswertet |

> [!TIP]
> Ein 10-Sekunden-Scrape-Intervall bietet gute Granularität für die meisten Dashboards. Erhöhen Sie es auf 30s oder 60s, wenn Sie den Ressourcenverbrauch reduzieren möchten.

## Grafana-Provisioning

Das gebündelte Provisioning konfiguriert die Prometheus-Datenquelle und lädt beim ersten Start beide Dashboards. Die Datenquelle (`provisioning/datasources/prometheus.yml`):

```yaml
apiVersion: 1

datasources:
  - name: Prometheus
    type: prometheus
    uid: attraccess-prometheus
    access: proxy
    url: http://prometheus:9090
    isDefault: true
    editable: false
```

Der Grafana-Service nutzt `service_name: prometheus` für die netzinterne Auflösung — keine zusätzliche Konfiguration nötig.

## Zugriff auf Grafana

1. Öffnen Sie Grafana im Browser (Coolify: zugewiesene FQDN; manuelles Setup: hinter Ihrem Reverse-Proxy oder `localhost:3000`)
2. Melden Sie sich mit den konfigurierten Admin-Zugangsdaten an
3. Navigieren Sie zu **Dashboards** > Ordner **Attraccess**
4. Öffnen Sie das **Attraccess Overview**- oder **Node Runtime**-Dashboard

> [!NOTE]
> Hinter einem Reverse-Proxy muss `GF_SERVER_ROOT_URL` die vollständige externe URL sein (z. B. `https://grafana.example.com`) — ohne Schema oder mit Port-Suffix setzt Grafana Cookies auf der falschen Domain und der Login springt scheinbar erfolgreich zurück zur Login-Seite. Coolifys `SERVICE_URL_GRAFANA` löst sich auf den korrekten Wert auf.

## Vorgefertigte Dashboards

### Attraccess Overview

Das Haupt-Dashboard enthält Panels für:

| Panel                       | Beschreibung                                                  |
| --------------------------- | ------------------------------------------------------------- |
| **HTTP Request Rate**       | Anfragen pro Sekunde aufgeschlüsselt nach Route               |
| **HTTP Request Latency**    | p50-, p95- und p99-Antwortzeiten                              |
| **HTTP Error Rate**         | 4xx- und 5xx-Fehler über die Zeit                             |
| **Authentication**          | Erfolgreiche und fehlgeschlagene Anmeldeversuche, SSO-Nutzung |
| **Users**                   | Registrierte Gesamtbenutzer und neue Registrierungen          |
| **Resources**               | Gesamtressourcen und aktive Nutzungssitzungen                 |
| **Resource Usage Duration** | p50- und p95-Sitzungsdauern                                   |
| **Resource Usage Sessions** | Gestartete und beendete Sitzungen über die Zeit               |
| **Connected Devices**       | Anzahl verbundener Attractap-RFID-Leser                       |
| **RFID Tap Events**         | Tap-Ereignisse über die Zeit                                  |
| **Billing Transactions**    | Transaktionsanzahl nach Status                                |
| **Emails Sent**             | E-Mail-Zustellungsanzahl                                      |
| **System Overview**         | Projekte, Gruppen, MQTT-Server, überfällige Wartung           |
| **Maintenance Events**      | Wartungsaktivität nach Typ                                    |

### Node Runtime

Das Laufzeit-Dashboard enthält Panels für:

| Panel                         | Beschreibung                                          |
| ----------------------------- | ----------------------------------------------------- |
| **CPU Usage**                 | Benutzer- und System-CPU-Zeit                         |
| **Memory Usage**              | Verwendeter Heap, Gesamt-Heap, RSS, externer Speicher |
| **Event Loop Lag**            | Aktuelle Verzögerung und p99-Perzentil                |
| **Active Handles & Requests** | Offene Handles und ausstehende Anfragen               |

## Anpassen der gebündelten Konfigurationen

Da die Konfigurationen im `attraccess`-Image liegen und bei jedem Stack-Start in benannte Volumes kopiert werden, werden direkte Änderungen an den Volumes (außer am Bearer-Token) beim Redeploy überschrieben. Anpassungen:

- **Scrape-Konfiguration / Alarmregeln**: `monitoring/prometheus/*.yml` im Fork/PR ändern und Image neu bauen.
- **Dashboards / Datenquellen**: `monitoring/grafana/**` im Fork/PR ändern und Image neu bauen.
- **Per-Deploy-Overrides**: Compose mit einer `docker-compose.override.yml` erweitern, die eigene Dateien über den Mount-Punkt des benannten Volumes legt.

## Attractap-Reset-Warnungen

Zwei Grafana-Warnungen überwachen die Reset-Berichte der Lesegeräte. Beide zählen die exakte Anzahl gespeicherter Berichte aller Lesegeräte in der letzten Stunde (`attraccess_attractap_reset_reports_last_hour`, keine `increase()`-Schätzung), lösen bei **vier oder mehr** aus, wenn dies **5 Minuten ununterbrochen** anhält (Auswertung jede Minute), und nennen in der Benachrichtigung die beteiligten Lesegeräte und Reset-Ursachen:

| Warnung                        | Zählt                                 | Zusammenfassung in der Benachrichtigung          |
| ------------------------------ | ------------------------------------- | ------------------------------------------------ |
| `AttractapReaderCrashes`       | `PANIC`, `INT_WDT`, `TASK_WDT`, `WDT` | „Attractap readers crashing“                     |
| `AttractapReaderPowerOnResets` | `POWERON`                             | „Attractap readers restarting (power-on resets)“ |

Die Einschalt-Warnung bezeichnet die Resets nie als Crash. Ihre Nachricht sagt, dass ein Einschalt-Reset (Power-on) allein keinen Fehler des Lesegeräts belegt: Der Strom war weg und kam wieder, z. B. durch einen Stromausfall, ein lockeres Kabel oder weil jemand ein eingefrorenes Lesegerät aus- und wieder eingeschaltet hat.

Drei oder weniger Berichte lösen nie eine Warnung aus. Fällt die Anzahl unter vier, wird das Warten abgebrochen; kehrt sie auf vier zurück, beginnt eine neue 5-Minuten-Wartezeit. Ein Wechsel der beteiligten Lesegeräte startet die Wartezeit nicht neu. Alle anderen Reset-Ursachen (z. B. `SW`, `BROWNOUT`, `EXT`, `DEEPSLEEP`, `SDIO` und `UNKNOWN`) bleiben als Reset-Berichte in den Dashboards sichtbar, haben aber keine Warnung.

Hinweise:

- **Reihenfolge beim Deployment:** Aktualisieren Sie Attraccess (mit der Datenbank-Migration) vor oder zusammen mit den Grafana-Regeln. Regeln, die zuerst ausgerollt werden, sehen keine Daten und bleiben still (`noDataState: OK`), was ein echtes Problem verdecken kann. Der gebündelte Stack liefert beides in einem Image aus.
- **Wiederholungen:** Gezählt werden gespeicherte Berichte; ein wiederholter Upload zählt doppelt.
- **Datenbankfehler:** Die Anzahl wird bei jedem Abruf mit einem Zeitlimit von 5 Sekunden aus der Datenbank gelesen. Bei einem Fehler liefert `/api/metrics` einen Fehler statt null, und das Ziel erscheint als nicht erreichbar. Ein einzelner fehlgeschlagener Abruf setzt eine laufende Wartezeit nicht zurück: Die Regeln verwenden die letzte Anzahl aus den vergangenen zwei Minuten.
- **Eine Installation:** Replikate müssen sich eine Datenbank teilen. Mehrere unabhängige Installationen in einer Grafana-Instanz zu kombinieren wird nicht unterstützt.
- **Lange Lesegeräte-Listen** werden auf etwa 200 Zeichen begrenzt (`; +N more`), damit die Pushover-Nachricht unter der Pushover-Grenze von 1.024 Zeichen bleibt und ihre Links zum Stummschalten und Ansehen behält. Namen von Lesegeräten werden auf 40 Zeichen gekürzt und `<` sowie `>` entfernt, weil Pushover die Nachricht als HTML darstellt.
- **Upgrades:** Die frühere einzelne Regel `AttractapReaderCrashes` behält ihre UID und wird an Ort und Stelle ersetzt, der alte Wortlaut bleibt also nicht erhalten. Eine bestehende Grafana-Stummschaltung auf `AttractapReaderCrashes` unterdrückt daher auch die neue Crash-Warnung, bis sie abläuft.

## Audit-Alarm

`AuditRecordsDropped` ist ein kritischer Grafana-Alarm. Er löst aus, sobald `attraccess_audit_records_dropped_total` in den letzten 5 Minuten gestiegen ist, also mindestens ein Audit-Eintrag nicht gespeichert werden konnte, und wird etwa 5 Minuten nach dem letzten Verlust wieder aufgehoben. Die beschriebene Änderung selbst wurde trotzdem durchgeführt. Das API-Log enthält pro Verlust eine Zeile `Audit record dropped` mit Aktivitätsbereich (`domain`), Aktion, Grund und Datenbank-Fehlercode (nie Ereignisdetails). Das Label `reason` nennt den Grund:

- `storage_error`: Das Einfügen ist fehlgeschlagen; der PostgreSQL-Code nennt die Ursache (z. B. `55P03` oder `57014`, wenn das Einfügen länger als das Lock-Timeout von 10 Sekunden wartete).
- `queue_full`: Mehr als 1.000 Audit-Schreibvorgänge warteten.
- `storage_unavailable`: Audit-Speicher nicht verfügbar (Start fehlgeschlagen).
- `shutting_down`: Der Eintrag kam an, während die API herunterfuhr; bei einem Neustart zu erwarten.
- `settings_unavailable`: Die Audit-Einstellungen konnten nicht gelesen werden.
- `invalid_event`: Das Ereignis wurde als ungültig abgelehnt; das deutet auf einen Programmfehler hin.

Wenn viele Zugriffe gleichzeitig auf die Datenbank warten, kann ein Audit-Schreibvorgang ohne Transaktion des Aufrufers bis zu 5 Sekunden warten, statt den Eintrag zu verlieren. Anmeldungen, die Authentifizierung von Lesegeräten und das Verknüpfen von Karten können dadurch kurz langsamer werden.

## Backup-Alarme

Auf balena schreibt der Dienst `backup` seinen Zustand in die Datei `backup.prom` im Volume `backup-status`. node-exporter veröffentlicht die Datei über seinen Textfile-Collector (`--collector.textfile.directory=/backup-status`), und vier Grafana-Alarme werten sie aus. Stacks ohne den Backup-Dienst (Coolify, Docker Compose) haben diese Metriken nicht; dort bleiben die Alarme still.

| Alarm                 | Schwere  | Löst aus, wenn                                                                                                                                                                      |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BackupNotConfigured` | critical | `backup_configured` ist 0: Der Backup-Dienst startet nicht, weil eine Einstellung fehlt oder ungültig ist. Attraccess startet dann ebenfalls nicht.                                 |
| `BackupFailed`        | critical | `backup_last_run_success` ist 0: Der letzte Lauf ist fehlgeschlagen (Ziel nicht erreichbar, falsche Zugangsdaten oder falsches Passwort). Wird nach dem nächsten Erfolg aufgehoben. |
| `BackupTooOld`        | critical | Länger als `BACKUP_MAX_AGE_HOURS` (Standard 30) kein erfolgreiches Backup, gezählt ab dem letzten Erfolg oder, falls es noch keinen gab, ab dem Start des Dienstes.                 |
| `BackupsDisabled`     | warning  | `backup_disabled` ist 1: `BACKUP_DISABLED=true` ist bewusst gesetzt.                                                                                                                |

Das Log des Dienstes `backup` nennt die Ursache (`BACKUP FAILED` und die Zeilen davor). Ein Lauf, der das Ziel nicht erreicht, gibt nach `BACKUP_CONNECT_TIMEOUT_SECONDS` (Standard 120) auf, sodass `BackupFailed` binnen Minuten folgt. Metriken: `backup_configured`, `backup_disabled`, `backup_max_age_seconds`, `backup_scheduler_start_timestamp_seconds`, `backup_last_run_timestamp_seconds`, `backup_last_run_success`, `backup_last_success_timestamp_seconds`. Siehe [Backup & Wiederherstellung](installation/backup-restore.md#balena-restic-sidecar).

## Prometheus extern verfügbar machen (optional)

Standardmäßig ist Prometheus nur intern verfügbar (keine `ports`-Zuordnung). Wenn Sie direkten Zugriff zum Debuggen benötigen:

```yaml
prometheus:
  # ...
  ports:
    - '9090:9090'
```

> [!WARNING]
> Stellen Sie Prometheus nicht ohne Authentifizierung ins öffentliche Internet. Verwenden Sie einen Reverse-Proxy mit Zugriffskontrolle, wenn externer Zugriff erforderlich ist.

## Fehlerbehebung

| Problem                                           | Lösung                                                                                                                                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Prometheus zeigt Ziel als "DOWN" mit `401`        | Bearer-Token fehlt oder ist falsch — `PROMETHEUS_METRICS_API_KEY` auf den in Attraccess erzeugten Wert setzen und Stack neu deployen, sodass `monitoring-init` die Konfiguration neu schreibt                            |
| Prometheus zeigt Ziel als "DOWN" ohne Auth-Fehler | Prüfen, ob der `attraccess`-Dienst vom Prometheus-Container erreichbar ist (Netzwerk, Hostname `attraccess:3000`)                                                                                                        |
| Keine Daten in Grafana-Dashboards                 | Bestätigen Sie, dass Prometheus läuft und scrapt. Prüfen Sie die Zielseite unter `http://prometheus:9090/targets`                                                                                                        |
| Grafana-Login springt zurück zur Login-Seite      | `GF_SERVER_ROOT_URL` ist falsch — muss die vollständige externe URL mit Schema (`https://...`) sein, ohne Port-Suffix hinter einem Reverse-Proxy                                                                         |
| Grafana-Login fehlgeschlagen (falsches Passwort)  | `GF_SECURITY_ADMIN_PASSWORD` greift nur beim ersten Init. Nach Anlage des `grafana-data`-Volumes Passwort via `grafana-cli admin reset-admin-password` im Container ändern oder Volume löschen, um neu zu initialisieren |
| Dashboards erscheinen nicht                       | Prüfen, ob `monitoring-init` mit Code 0 beendet wurde (`docker compose ps -a monitoring-init`). Wenn nicht, Logs prüfen und Stack neu starten                                                                            |
| Veraltete Metriken nach Neustart                  | Gauge-Metriken (wie Gesamtbenutzer) werden beim Start aus der Datenbank neu befüllt. Counter-Metriken werden beim Neustart auf Null zurückgesetzt — dies ist normales Prometheus-Verhalten                               |

## Siehe auch

- [Einrichtung](monitoring/setup.md) -- Metriken-Endpunkt aktivieren
- [Metriken-Referenz](monitoring/metrics-reference.md) -- Vollständige Liste aller Metriken
- [Überblick](monitoring/overview.md) -- Monitoring-Feature-Überblick
- [Umgebungsvariablen](installation/environment-variables.md) -- Alle Konfigurationsoptionen
