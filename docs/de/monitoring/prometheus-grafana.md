# Prometheus & Grafana einrichten

<!-- llms-description: Wie Sie Prometheus und Grafana mit den mitgelieferten Dashboards auf Coolify, balena oder Docker Compose starten, verbinden und Alarme erhalten. -->

Prometheus sammelt die Zahlen von Attraccess, Grafana zeigt sie als Diagramme und verschickt Alarme. Alles, was die beiden brauchen, auch Dashboards und Alarmregeln, steckt schon im Attraccess-Image.

```mermaid
flowchart TD
  accTitle: Die Teile der Überwachung
  init[monitoring-init kopiert die mitgelieferten Einstellungen und endet] --> prom[Prometheus]
  init --> graf[Grafana]
  app[Attraccess] -->|Metriken, mit Schlüssel| prom
  host[node-exporter und cAdvisor] -->|Speicher von Server und Containern| prom
  prom --> graf
  graf -->|freiwillig| push[Pushover auf Ihrem Handy]
```

| Ihre Installation | Was zu tun ist                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| Coolify           | Alles steht schon in `coolify.docker-compose.yml`. [Setzen Sie den Schlüssel](#bearer-token-setzen).                 |
| balena            | Alles läuft schon. [Setzen Sie den Schlüssel](#bearer-token-setzen) und [öffnen Sie Grafana](#zugriff-auf-grafana).  |
| Docker Compose    | [Fügen Sie die Dienste hinzu](#manuelles-docker-compose-setup) und [setzen Sie den Schlüssel](#bearer-token-setzen). |

## Manuelles Docker-Compose-Setup

1. Fügen Sie diese Dienste und Volumes zu Ihrer `docker-compose.yml` hinzu:

   ```yaml
   services:
     # ... your attraccess and postgres services ...

     monitoring-init:
       image: ghcr.io/attraccess/attraccess:latest
       restart: 'no'
       entrypoint: ['/bin/sh', '-c']
       environment:
         - PROMETHEUS_METRICS_API_KEY=${PROMETHEUS_METRICS_API_KEY:-}
         - PUSHOVER_API_TOKEN=${PUSHOVER_API_TOKEN:-}
         - PUSHOVER_USER_KEY=${PUSHOVER_USER_KEY:-}
       command:
         - >
           set -e &&
           cp -rT /app/share/monitoring/prometheus /prometheus-config &&
           if [ -n "$$PROMETHEUS_METRICS_API_KEY" ]; then
             sed -i "s|# bearer_token: '<your-metrics-api-key>'|bearer_token: '$$PROMETHEUS_METRICS_API_KEY'|" /prometheus-config/prometheus.yml;
           fi &&
           sh /app/share/monitoring/grafana/sync-managed-files.sh /app/share/monitoring/grafana/provisioning /grafana-provisioning /app/share/monitoring/grafana/dashboards /grafana-dashboards &&
           sh /app/share/monitoring/grafana/prepare-provisioning.sh /grafana-provisioning
       volumes:
         - prometheus-config:/prometheus-config
         - grafana-provisioning:/grafana-provisioning
         - grafana-dashboards:/grafana-dashboards

     prometheus:
       image: prom/prometheus:v3.17.0
       restart: unless-stopped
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

     node-exporter:
       image: prom/node-exporter:v1.13.1
       restart: unless-stopped
       command:
         - '--path.rootfs=/host'
       volumes:
         - /:/host:ro,rslave

     cadvisor:
       image: ghcr.io/google/cadvisor:v0.61.1
       restart: unless-stopped
       privileged: true
       command:
         - '--docker_only=true'
         - '--store_container_labels=true'
       volumes:
         - /:/rootfs:ro
         - /var/run:/var/run:ro
         - /sys:/sys:ro
         - /var/lib/docker:/var/lib/docker:ro

     grafana:
       image: grafana/grafana:13.4.0
       restart: unless-stopped
       ports:
         - '127.0.0.1:3001:3000'
       environment:
         - GF_SERVER_ROOT_URL=${GRAFANA_URL:-http://localhost:3001}
         - GF_SECURITY_ADMIN_USER=${GRAFANA_ADMIN_USER:-admin}
         - GF_SECURITY_ADMIN_PASSWORD=${GRAFANA_ADMIN_PASSWORD:?Set GRAFANA_ADMIN_PASSWORD in .env}
         - PUSHOVER_API_TOKEN=${PUSHOVER_API_TOKEN:-}
         - PUSHOVER_USER_KEY=${PUSHOVER_USER_KEY:-}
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

2. Tragen Sie ein Grafana-Passwort in Ihre `.env`-Datei ein:

   ```bash
   GRAFANA_ADMIN_PASSWORD=<ein-langes-Passwort>
   ```

3. Starten Sie alles:

   ```bash
   docker compose up -d
   ```

Prometheus erwartet Attraccess unter dem Dienstnamen `attraccess` auf Port 3000, wie in unserer [Docker-Compose-Anleitung](installation/docker-compose.md).

## Bearer-Token setzen

Prometheus braucht den Schlüssel für die Metriken. Attraccess muss zuerst laufen, denn es erzeugt den Schlüssel.

1. Öffnen Sie in Attraccess **Einstellungen → Überwachung** und klicken Sie auf **API-Schlüssel generieren**. Kopieren Sie den Schlüssel; er wird nur einmal angezeigt.
2. Setzen Sie die Umgebungsvariable `PROMETHEUS_METRICS_API_KEY` auf den Schlüssel:
   - **Coolify:** in den Umgebungsvariablen des Dienstes. Stellen Sie danach neu bereit.
   - **balena:** als Gerätevariable.
   - **Docker Compose:** in der `.env`-Datei. Führen Sie danach `docker compose up -d --force-recreate monitoring-init prometheus` aus.
3. Nach einer Minute zeigen die Dashboards Zahlen.

Bis dahin meldet Prometheus das Ziel `attraccess` als nicht erreichbar (down). Das ist zu erwarten. Wenn Sie später einen neuen Schlüssel erzeugen, wiederholen Sie Schritt 2.

## Zugriff auf Grafana

1. Öffnen Sie Grafana im Browser:

   | Installation   | Adresse                                         | Erste Anmeldung                                                                                     |
   | -------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
   | Coolify        | die Adresse, die Coolify dem Grafana-Dienst gab | `admin` / `admin`                                                                                   |
   | balena         | `https://grafana.<Ihre Domain>`                 | `admin` / das Passwort aus der [Liste des Geräts](installation/balena-setup.md#passwörter-anzeigen) |
   | Docker Compose | `http://localhost:3001` auf dem Server          | `admin` / das von Ihnen gewählte Passwort                                                           |

2. Öffnen Sie **Dashboards** und den Ordner **Attraccess**.
3. Öffnen Sie **Attraccess — System Health**.

> [!WARNING]
> Ändern Sie das Standardpasswort, bevor andere Grafana erreichen können.

Die Variablen für Benutzername und Passwort gelten nur beim allerersten Start. Ändern Sie das Passwort später in Grafana selbst; auf balena setzen Sie stattdessen `GF_SECURITY_ADMIN_PASSWORD`. Wenn Sie einen Reverse Proxy nutzen, setzen Sie `GF_SERVER_ROOT_URL` auf die vollständige Adresse, zum Beispiel `https://grafana.example.com`.

## Vorgefertigte Dashboards

| Dashboard                      | Zeigt                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **System Health**              | Dienst, Fehler, Antwortzeit, Reader online, fehlgeschlagene Aufgaben, MQTT, überfällige Wartungen, Speicher, Laufzeit |
| **API & HTTP**                 | Anfragen, Antwortzeiten, Fehlerraten, langsamste und meistgenutzte Routen                                             |
| **Devices (Attractap)**        | Reader online, gelesene Karten, Neustarts, Firmware-Updates, Verbindung                                               |
| **Data & Integrations**        | Aufrufe anderer Dienste, MQTT, E-Mail, Datenbank                                                                      |
| **Background Jobs & Flows**    | Geplante Aufgaben und Flow-Ausführungen                                                                               |
| **Realtime (WebSocket & SSE)** | Live-Verbindungen und Nachrichten                                                                                     |
| **Usage & Business**           | Benutzer, Ressourcen, Sitzungen, Einweisungen, Wartung, Abrechnung, Anmeldungen                                       |
| **Node.js Runtime**            | Prozessor, Speicher, Event Loop und offene Dateien des Attraccess-Prozesses                                           |

## Alarme

Die Alarmregeln stehen in Grafana unter **Alerting** im Ordner **Attraccess Alerts**.

### Alarme auf das Handy bekommen

Grafana kann Alarme mit [Pushover](https://pushover.net) verschicken:

1. Legen Sie in Pushover eine Anwendung an. Sie erhalten ein API-Token; Ihr User Key steht auf der Startseite.
2. Setzen Sie beide Variablen, `PUSHOVER_API_TOKEN` und `PUSHOVER_USER_KEY`. Fehlt eine, wird nichts verschickt.
3. Stellen Sie neu bereit oder führen Sie `docker compose up -d --force-recreate monitoring-init grafana` aus.

Ein Alarm, der offen bleibt, wird alle 4 Stunden erneut geschickt.

### Alle Alarme

| Alarm                                | Stufe    | Wird ausgelöst, wenn                                                               |
| ------------------------------------ | -------- | ---------------------------------------------------------------------------------- |
| `AttractapServiceDown`               | critical | Attraccess seit 2 Minuten nicht antwortet                                          |
| `ScrapeFailures`                     | warning  | Prometheus die Metriken seit 5 Minuten nicht lesen kann                            |
| `HighHttpErrorRate`                  | warning  | 5 Minuten lang mehr als 5 % der Anfragen fehlschlagen                              |
| `HighRequestLatency`                 | warning  | die langsamsten 5 % der Anfragen 10 Minuten lang mehr als 2 Sekunden dauern        |
| `HighFailedLoginRate`                | warning  | es in kurzer Zeit mehr als 10 fehlgeschlagene Anmeldungen gibt                     |
| `HighSsoLoginFailureRate`            | warning  | es in kurzer Zeit mehr als 10 fehlgeschlagene SSO-Anmeldungen gibt                 |
| `OverdueMaintenance`                 | warning  | eine Wartung seit einer Stunde überfällig ist                                      |
| `AttractapAllReadersOffline`         | critical | alle Reader seit 5 Minuten offline sind                                            |
| `AttractapReaderCrashes`             | warning  | es in der letzten Stunde [4 oder mehr Abstürze](#attractap-reset-warnungen) gab    |
| `AttractapReaderPowerOnResets`       | warning  | es in der letzten Stunde [4 oder mehr Kaltstarts](#attractap-reset-warnungen) gab  |
| `ReaderUiAlertsOpen`                 | warning  | eine Plugin-Anzeige auf einem Reader seit 5 Minuten ein offenes Problem hat        |
| `CronJobFailing`                     | warning  | eine geplante Aufgabe fehlschlägt                                                  |
| `CronJobStale`                       | warning  | eine geplante Aufgabe seit 25 Stunden nicht erfolgreich lief                       |
| `FlowExecutionFailures`              | warning  | 10 Minuten lang mehr als 10 % der Flow-Ausführungen fehlschlagen                   |
| `ExternalCallErrors`                 | warning  | 10 Minuten lang mehr als 20 % der Aufrufe eines anderen Dienstes fehlschlagen      |
| `MqttServersUnhealthy`               | warning  | ein MQTT-Server seit 10 Minuten nicht erreichbar ist                               |
| `EmailDeliveryFailures`              | warning  | 15 Minuten lang mehr als 10 % der E-Mails fehlschlagen                             |
| `AuditRecordsDropped`                | critical | [ein Audit-Eintrag nicht gespeichert werden konnte](#audit-alarm)                  |
| `HighEventLoopLag`                   | warning  | Attraccess seit 5 Minuten überlastet ist                                           |
| `HighHostMemoryUsage`                | warning  | seit 10 Minuten mehr als 90 % des Arbeitsspeichers des Servers belegt sind         |
| `HighHostDiskUsage`                  | warning  | seit 15 Minuten mehr als 85 % der Festplatte belegt sind                           |
| `HighAttraccessContainerMemoryUsage` | warning  | der Attraccess-Container seit 10 Minuten mehr als 90 % seines Speicherlimits nutzt |
| Vier Backup-Alarme                   |          | siehe [Backup-Alarme](#backup-alarme), nur balena                                  |

### Attractap-Reset-Warnungen

Zwei Warnungen achten darauf, wie oft Reader neu starten. Jede wird ausgelöst, wenn es in der letzten Stunde von allen Readern zusammen **4 oder mehr** Meldungen gab und das mindestens 5 Minuten so bleibt. Die Nachricht nennt die Reader und die Gründe.

| Alarm                          | Zählt                                 | Was zu tun ist                                                                                                  |
| ------------------------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `AttractapReaderCrashes`       | `PANIC`, `INT_WDT`, `TASK_WDT`, `WDT` | Die Software des Readers ist abgestürzt. Aktualisieren Sie die Firmware und melden Sie es uns, falls es bleibt. |
| `AttractapReaderPowerOnResets` | `POWERON`                             | Der Strom war weg. Suchen Sie nach einem lockeren Kabel, einem schwachen Netzteil oder einem Stromausfall.      |

Ein Kaltstart allein heißt nicht, dass der Reader defekt ist. Andere Gründe erscheinen nur in den Dashboards. Eine Meldung, die ein Reader zweimal senden musste, zählt doppelt.

### Audit-Alarm

`AuditRecordsDropped` wird sofort ausgelöst, wenn ein Eintrag nicht ins [Audit-Protokoll](settings/audit-log.md) geschrieben werden konnte. Die Änderung selbst fand trotzdem statt, nur der Eintrag fehlt. Das Label `reason` nennt den Grund, und im Protokoll von Attraccess steht eine Zeile `Audit record dropped`:

| Grund                  | Was er bedeutet                                                             |
| ---------------------- | --------------------------------------------------------------------------- |
| `storage_error`        | Die Datenbank hat den Eintrag abgelehnt oder war zu langsam.                |
| `queue_full`           | Mehr als 1.000 Einträge haben gewartet.                                     |
| `storage_unavailable`  | Das Audit-Protokoll konnte nicht starten.                                   |
| `shutting_down`        | Attraccess wurde gerade beendet. Bei einem Neustart zu erwarten.            |
| `settings_unavailable` | Die Audit-Einstellungen konnten nicht gelesen werden.                       |
| `invalid_event`        | Der Eintrag war ungültig. Das ist ein Programmfehler, bitte melden Sie ihn. |

### Backup-Alarme

Diese Alarme gehören zum [Backup-Dienst auf balena](installation/backup-restore.md#balena-restic-sidecar). Bei anderen Installationen bleiben sie still. Prüfen Sie Ihre Backups dort selbst.

| Alarm                 | Stufe    | Was er bedeutet                                                                                                                                             |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BackupNotConfigured` | critical | Eine Backup-Einstellung fehlt oder ist falsch. Attraccess startet dann ebenfalls nicht.                                                                     |
| `BackupFailed`        | critical | Das letzte Backup ist fehlgeschlagen, zum Beispiel wegen eines falschen Passworts oder eines nicht erreichbaren Ziels. Endet mit dem nächsten guten Backup. |
| `BackupTooOld`        | critical | Seit mehr als `BACKUP_MAX_AGE_HOURS` (am Anfang 30 Stunden) gab es kein gutes Backup.                                                                       |
| `BackupsDisabled`     | warning  | Backups sind mit `BACKUP_DISABLED=true` ausgeschaltet.                                                                                                      |

Das Protokoll des Dienstes `backup` nennt die Ursache (suchen Sie nach `BACKUP FAILED`).

## Anpassen der gebündelten Konfigurationen

Die mitgelieferten Dashboards und Regeln werden bei jedem Start neu kopiert. Änderungen daran gehen verloren. Stattdessen:

- **Dashboards:** Legen Sie eigene in Grafana an, außerhalb des Ordners **Attraccess**. Sie bleiben erhalten.
- **Prometheus-Einstellungen:** Legen Sie eine eigene Datei über `/etc/prometheus/prometheus.yml`, zum Beispiel in einer `docker-compose.override.yml`.

**Nutzt Attraccess [Ihr eigenes Zertifikat](installation/ssl-setup.md#option-3-ihr-eigenes-zertifikat) ohne Proxy**, muss Prometheus über `https` abfragen. Ergänzen Sie in Ihrer eigenen Datei zwei Einstellungen beim Job `attraccess`:

```yaml
scheme: https
tls_config:
  server_name: attraccess.ihre-domain.de # der Name in Ihrem Zertifikat
```

Stammt Ihr Zertifikat von einer privaten Stelle, binden Sie auch deren CA-Datei in den Prometheus-Container ein und ergänzen Sie `ca_file: <Pfad>` unter `tls_config`. Für ein selbst-signiertes Zertifikat von Attraccess verwenden Sie dort stattdessen `insecure_skip_verify: true`, nur für Tests.

## Prometheus extern verfügbar machen (optional)

Normalerweise müssen Sie Prometheus nicht öffnen; Grafana erreicht es im Docker-Netzwerk. Um es vom Server selbst aus anzusehen, ergänzen Sie den Dienst `prometheus`:

```yaml
ports:
  - '127.0.0.1:9090:9090'
```

> [!WARNING]
> Prometheus hat keine Anmeldung. Machen Sie es nie aus dem Internet erreichbar.

## Fehlerbehebung

| Problem                                                                | Was hilft                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prometheus meldet das Ziel `attraccess` als down, mit `401` oder `403` | Der Schlüssel fehlt oder ist falsch. [Setzen Sie ihn neu](#bearer-token-setzen).                                                                                                                    |
| Das Ziel ist ohne einen solchen Code down                              | Prometheus erreicht Attraccess nicht. Beide müssen im selben Docker-Netzwerk sein, und der Dienst muss `attraccess` heißen.                                                                         |
| Keine Dashboards in Grafana                                            | Sehen Sie mit `docker compose logs monitoring-init` nach. Der Dienst muss ohne Fehler enden.                                                                                                        |
| Die Dashboards sind leer                                               | Prüfen Sie in Prometheus unter `/targets`, ob `attraccess` erreichbar (up) ist.                                                                                                                     |
| Grafana schickt Sie immer wieder zur Anmeldung                         | `GF_SERVER_ROOT_URL` muss die vollständige Adresse mit `https://` sein.                                                                                                                             |
| Grafana nimmt das Passwort nicht an                                    | Die Variable gilt nur beim ersten Start. Setzen Sie ein neues Passwort: `docker compose exec grafana grafana cli admin reset-admin-password <neues-Passwort>`                                       |
| Nach einem Update kommt jede Pushover-Nachricht doppelt                | Auf Coolify und balena entfernt `grafana-contactpoints-cleanup` alte Doppelungen. Der Dienst braucht das aktuelle Grafana-Passwort in den Variablen. Korrigieren Sie es und starten Sie ihn erneut. |
| Zähler beginnen nach einem Neustart bei null                           | Das ist normal. Die Diagramme berücksichtigen es.                                                                                                                                                   |

## Siehe auch

- [Monitoring einrichten](monitoring/setup.md)
- [Alle Metriken](monitoring/metrics-reference.md)
- [Umgebungsvariablen](installation/environment-variables.md)
