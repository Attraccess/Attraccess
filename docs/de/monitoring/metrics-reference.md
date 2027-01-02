# Metriken-Referenz

<!-- llms-description: Referenz aller Metriken am Endpunkt /api/metrics: HTTP, Authentifizierung, Benutzer, Ressourcen und Attractap-Geräte. -->

Diese Seite ist für alle, die eigene Dashboards oder Alarme bauen. Sie nennt alle Metriken des Endpunkts `/api/metrics`, im [Prometheus-Format](https://prometheus.io/docs/instrumenting/exposition_formats/). Für die [mitgelieferten Dashboards](monitoring/prometheus-grafana.md#vorgefertigte-dashboards) brauchen Sie sie nicht.

| Sie fragen sich                        | Abschnitt                                                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Ist Attraccess schnell und fehlerfrei? | [HTTP](#http-metriken), [Datenbank](#datenbank), [Externe Aufrufe](#externe-aufrufe)                           |
| Wer meldet sich an, und klappt es?     | [Authentifizierung](#authentifizierungs-metriken)                                                              |
| Wie werden Maschinen genutzt?          | [Ressourcen](#ressourcen-metriken), [Maschinenbetrieb](#maschinenbetrieb), [Abrechnung](#abrechnungs-metriken) |
| Geht es den Readern gut?               | [Attractap](#attractap-geräte-metriken), [Bluetooth](#plugin-bluetooth-ble)                                    |
| Laufen Hintergrundaufgaben und Flows?  | [Cron-Jobs](#cron-jobs), [Resource Flows](#resource-flows)                                                     |
| Hat der Server genug Speicher?         | [Node.js](#nodejs-laufzeit-metriken), [Host und Container](#host-und-container-metriken)                       |

Unter **Einstellungen → Überwachung** können Sie einzelne Gruppen von Zeitmetriken abschalten: HTTP, WebSocket, Cron-Jobs, Datenbank, externe Aufrufe, Server-Sent Events und Flows.

## Metriktypen

| Typ           | Beschreibung                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Counter**   | Ein Wert, der nur steigt (z.B. Gesamtanfragen). Wird beim Neustart auf Null zurückgesetzt                          |
| **Gauge**     | Ein Wert, der steigen und fallen kann (z.B. aktive Sitzungen). Wird beim Start aus der Datenbank wiederhergestellt |
| **Histogram** | Stichproben von Beobachtungen in konfigurierbare Buckets (z.B. Anfragedauer)                                       |

## HTTP-Metriken

| Metrik                                     | Typ       | Labels                                          | Beschreibung                        |
| ------------------------------------------ | --------- | ----------------------------------------------- | ----------------------------------- |
| `attraccess_http_request_duration_seconds` | Histogram | `method`, `route`, `status_code`, `auth_method` | Dauer von HTTP-Anfragen in Sekunden |
| `attraccess_http_requests_total`           | Counter   | `method`, `route`, `status_code`, `auth_method` | Gesamtanzahl der HTTP-Anfragen      |

**Histogram-Buckets:** 5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s

`auth_method` sagt, wie der Aufrufer angemeldet war: `session` (Browser), `api-token`, `mcp-oauth` (KI-Assistent) oder `anonymous`.

### Beispiel-PromQL-Abfragen

```promql
# Anfragerate pro Sekunde (letzte 5 Minuten)
rate(attraccess_http_requests_total[5m])

# 95. Perzentil Latenz
histogram_quantile(0.95, rate(attraccess_http_request_duration_seconds_bucket[5m]))

# Fehlerrate (5xx-Antworten)
rate(attraccess_http_requests_total{status_code=~"5.."}[5m])
```

## Authentifizierungs-Metriken

| Metrik                                            | Typ     | Labels                     | Beschreibung                                                                                                                                                                                                                    |
| ------------------------------------------------- | ------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_auth_login_total`                     | Counter | `method`, `status`         | Anmeldeversuche (inkl. Versuche mit unbekanntem Benutzernamen). `method`: `local` oder `sso`. `status`: `success` oder `fail`                                                                                                   |
| `attraccess_auth_active_sessions`                 | Gauge   | --                         | Anzahl aktiver authentifizierter Sitzungen                                                                                                                                                                                      |
| `attraccess_auth_sso_login_total`                 | Counter | `provider_type`            | Erfolgreiche SSO-Anmeldeversuche. `provider_type`: `oidc` oder `saml`                                                                                                                                                           |
| `attraccess_auth_sso_login_failures_total`        | Counter | `provider_type`, `reason`  | Fehlgeschlagene SSO-Anmeldeversuche. `provider_type`: `oidc` oder `saml`; `reason`: `guard_rejected`, `invalid_assertion`, `linking_failed`, `provider_error` oder `user_disabled` (deaktiviertes Konto)                        |
| `attraccess_auth_sso_permission_resync_total`     | Counter | `provider_type`, `outcome` | Versuche des SSO-Berechtigungsabgleichs während der Sitzung. `provider_type`: `oidc`; `outcome`: `unchanged`, `updated`, `failed`, `revoked` oder `claim_lost` (kein Versuch: eine parallele Anfrage hat ihn zuerst übernommen) |
| `attraccess_auth_sso_refresh_token_missing_total` | Counter | `provider_type`            | Erfolgreiche SSO-Anmeldungen mit aktiviertem Berechtigungsabgleich, bei denen der Anbieter kein Refresh-Token ausgestellt hat; diese Sitzung kann nie abgeglichen werden                                                        |
| `attraccess_auth_2fa_usage_total`                 | Counter | `action`                   | Zwei-Faktor-Aktionen: `setup`, `enable`, `disable`, `recovery_code` oder `admin_recovery_code`                                                                                                                                  |

### Beispiel-PromQL-Abfragen

```promql
# Fehlgeschlagene Anmeldungen in den letzten 5 Minuten
sum(increase(attraccess_auth_login_total{status="fail"}[5m]))

# Vergleich SSO vs. lokale Anmeldung
sum by (method) (rate(attraccess_auth_login_total{status="success"}[1h]))

# Fehlgeschlagene SSO-Anmeldungen in den letzten 5 Minuten nach Anbieter-Typ und Grund
sum by (provider_type, reason) (increase(attraccess_auth_sso_login_failures_total[5m]))
```

## Benutzer-Metriken

| Metrik                                | Typ     | Labels   | Beschreibung                                  |
| ------------------------------------- | ------- | -------- | --------------------------------------------- |
| `attraccess_users_total`              | Gauge   | --       | Gesamtanzahl registrierter Benutzer           |
| `attraccess_users_registered_total`   | Counter | --       | Kumulative Anzahl von Benutzerregistrierungen |
| `attraccess_users_per_locale`         | Gauge   | `locale` | Anzahl der Benutzer je Sprache                |
| `attraccess_users_locale_syncs_total` | Counter | `locale` | Wie oft Browser ihre Sprache gemeldet haben   |

## Ressourcen-Metriken

| Metrik                                           | Typ       | Labels   | Beschreibung                                                                                                               |
| ------------------------------------------------ | --------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_resources_total`                     | Gauge     | --       | Gesamtanzahl der Ressourcen                                                                                                |
| `attraccess_resource_usage_sessions_active`      | Gauge     | --       | Aktuell aktive Nutzungssitzungen                                                                                           |
| `attraccess_resource_usage_sessions_total`       | Counter   | `action` | Gestartete oder beendete Nutzungssitzungen. `action`: `start` oder `end`                                                   |
| `attraccess_resource_usage_duration_seconds`     | Histogram | --       | Dauer abgeschlossener Nutzungssitzungen                                                                                    |
| `attraccess_resource_groups_total`               | Gauge     | --       | Gesamtanzahl der Ressourcengruppen                                                                                         |
| `attraccess_resource_introductions_total`        | Counter   | --       | Abgeschlossene Ressourceneinweisungen                                                                                      |
| `attraccess_resource_maintenance_total`          | Counter   | `type`   | Wartungsereignisse. `type`: `manual` oder `scheduled`                                                                      |
| `attraccess_resource_maintenance_overdue`        | Gauge     | --       | Anzahl der Ressourcen mit überfälliger Wartung                                                                             |
| `attraccess_maintenance_usage_query_window_days` | Histogram | --       | Wie viele Tage Nutzung für die Prüfung eines Wartungsplans gelesen werden. Buckets: 1, 7, 30, 90, 180, 365, 730, 1825 Tage |

**Nutzungsdauer-Histogram-Buckets:** 1min, 5min, 10min, 30min, 1h, 2h, 4h, 8h

### Beispiel-PromQL-Abfragen

```promql
# Aktive Nutzungssitzungen jetzt
attraccess_resource_usage_sessions_active

# Mediane Sitzungsdauer
histogram_quantile(0.5, rate(attraccess_resource_usage_duration_seconds_bucket[24h]))

# Ressourcen mit überfälliger Wartung
attraccess_resource_maintenance_overdue > 0
```

## Attractap-Geräte-Metriken

| Metrik                                                | Typ     | Labels                      | Beschreibung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | ------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_attractap_devices_connected`              | Gauge   | --                          | Anzahl verbundener Attractap-RFID-Leser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `attraccess_attractap_module_available`               | Gauge   | --                          | Ob das Attractap-Modul in der Lizenz enthalten und eingeschaltet ist: 1 = ja, 0 = nein. Ohne das Modul ist kein Lesegerät verbunden, und die Lesegeräte-Alarme bleiben aus                                                                                                                                                                                                                                                                                                                                                |
| `attraccess_attractap_reader_connected`               | Gauge   | `reader_id`, `reader_name`  | Verbindung jedes Readers: 1 = verbunden, 0 = nicht                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `attraccess_attractap_nfc_taps_total`                 | Counter | `reader_id`                 | Gesamtanzahl der RFID-Tap-Ereignisse                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `attraccess_attractap_firmware_updates_total`         | Counter | `reader_id`                 | Gesamtanzahl der Firmware-Update-Ereignisse                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `attraccess_attractap_crash_reports_total`            | Counter | `reader_id`, `reset_reason` | Von Lesegeräten empfangene Reset-Berichte für jede Reset-Ursache (auch `POWERON` und `SW`), also keine reine Crash-Zählung. `reset_reason` ist eine normalisierte Reset-Ursache (z. B. `PANIC`, `INT_WDT`, `BROWNOUT`, `UNKNOWN`). Ein wiederhergestellter Coredump (ein Coredump, den das Lesegerät ohne seinen Boot-Eintrag im Flash gefunden hat) wird mit `UNKNOWN` gemeldet.                                                                                                                                         |
| `attraccess_attractap_reset_reports_last_hour`        | Gauge   | `category`                  | Exakte Anzahl gespeicherter Reset-Berichte der letzten Stunde. `category` ist `crash_watchdog` (`PANIC`, `INT_WDT`, `TASK_WDT`, `WDT`) oder `power_on` (`POWERON`). Andere Ursachen (`SW`, `BROWNOUT`, `UNKNOWN`, ...) werden nicht gezählt                                                                                                                                                                                                                                                                               |
| `attraccess_attractap_reset_report_readers_last_hour` | Gauge   | `category`, `readers`       | Dieselbe Anzahl, mit den beteiligten Lesegeräten und Reset-Ursachen als Text im Label `readers` (z. B. `Door (#1): PANIC x2; Laser (#2): WDT x2`). Wird nur für den Text der Warnung verwendet. Namen von Lesegeräten werden auf 40 Zeichen gekürzt und `<` sowie `>` entfernt; die Liste ist auf etwa 200 Zeichen begrenzt (`; +N more`)                                                                                                                                                                                 |
| `attraccess_attractap_sessions_active`                | Gauge   | --                          | Offene verschlüsselte Sitzungen von Lesegeräten (TLS 1.3 im WebSocket)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `attraccess_attractap_handshake_queue_depth`          | Gauge   | --                          | TLS-Handshakes von Lesegeräten, die auf einen freien Platz warten (32 gleichzeitig, bis zu 256 wartend). Bleibt die Warteschlange hoch, verbinden sich viele Lesegeräte gleichzeitig neu                                                                                                                                                                                                                                                                                                                                  |
| `attraccess_attractap_handshake_failures_total`       | Counter | `reason`                    | Sitzungs-Handshakes von Lesegeräten, die nicht zu einer Sitzung geführt haben. `reason` ist `handshake-refused` (Warteschlange voll), `handshake-timeout`, `handshake-failed` (TLS-Fehler), `closed` (Lesegerät hat die Verbindung beendet) oder der Grund, aus dem der Server das Lesegerät abgewiesen hat: `unknown-credential`, `inactive-credential` (Kopplung entfernt oder ersetzt), `invalid-certificate` (abgelaufen oder noch nicht gültig, z. B. bei falscher Uhrzeit), `no-reader-id`, `no-client-certificate` |
| `attraccess_reader_ui_open_alerts`                    | Gauge   | `kind`                      | Offene Probleme mit Plugin-Inhalten auf Readern. `kind`: `breaker-open`, `load-failure` oder `crash-loop`                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Stündliche Reset-Bericht-Zähler

Die beiden `..._last_hour`-Gauges werden bei jedem Abruf von `/api/metrics` aus der Datenbank gezählt, über die letzten 3600 ganzen Sekunden, gemessen am Speicherzeitpunkt auf dem Server. Ein Bericht, der genau eine Stunde alt ist, zählt nicht mehr; ein Bericht, der zum Abrufzeitpunkt gespeichert wurde, zählt. Hinweise:

- Gezählt werden **gespeicherte Berichte**. Lädt ein Lesegerät einen Bericht nach einer verlorenen Bestätigung erneut hoch, wird er doppelt gezählt – außer der Bericht kündigt einen Coredump an, auf den der Server noch wartet: Dann bestätigt der Server den vorhandenen Bericht erneut.
- Die Zählung hat ein Zeitlimit von 5 Sekunden. Schlägt die Abfrage fehl oder überschreitet sie das Zeitlimit, antwortet `/api/metrics` mit einem Fehler statt mit null; Prometheus markiert das Ziel dann als nicht erreichbar (`AttractapServiceDown` und `ScrapeFailures` können auslösen). Das Zeitlimit bricht die zugrunde liegende Datenbankabfrage nicht ab.
- Die Alarmregeln verwenden `max` über alle Scrape-Ziele, daher werden mehrere Ziele **einer** Installation (eine gemeinsame Datenbank) nicht doppelt gezählt. Mehrere unabhängige Installationen in einer Prometheus-/Grafana-Instanz zu kombinieren ergibt falsche Summen und wird nicht unterstützt.

### Beispiel-PromQL-Abfragen

```promql
# Reset-Berichte der Lesegeräte in der letzten Stunde, nach Reset-Ursache (alle Ursachen)
sum by (reset_reason) (increase(attraccess_attractap_crash_reports_total[1h]))

# Exakte Crash-/Watchdog-Berichte der letzten Stunde (Grundlage der Crash-Warnung)
max(attraccess_attractap_reset_reports_last_hour{category="crash_watchdog"})

# Alarmsignal: alle Lesegeräte offline (waren aber kürzlich verbunden)
sum(
  (attraccess_attractap_devices_connected == bool 0)
  *
  (max_over_time(attraccess_attractap_devices_connected[1h]) > bool 0)
) unless on() (max(attraccess_attractap_module_available) == 0) or vector(0)
```

## Maschinenbetrieb

| Metrik                                             | Typ     | Labels            | Beschreibung                                                                                                                         |
| -------------------------------------------------- | ------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `attraccess_operating_resource_state`              | Gauge   | `resource_id`     | Ob eine Maschine gerade läuft: 1 = in Betrieb, 0 = im Leerlauf                                                                       |
| `attraccess_operating_transitions_total`           | Counter | `state`, `result` | Signale, dass eine Maschine angelaufen ist oder gestoppt hat. `result`: `applied`, oder `noop`, wenn sie schon in diesem Zustand war |
| `attraccess_operating_data_quality_failures_total` | Counter | `kind`            | Lücken oder Widersprüche in den aufgezeichneten Betriebszeiten                                                                       |

## Abrechnungs-Metriken

| Metrik                                  | Typ       | Labels   | Beschreibung                         |
| --------------------------------------- | --------- | -------- | ------------------------------------ |
| `attraccess_billing_transactions_total` | Counter   | `status` | Abrechnungstransaktionen nach Status |
| `attraccess_billing_transaction_amount` | Histogram | --       | Transaktionsbeträge                  |

**Transaktionsbetrag-Histogram-Buckets:** 1, 5, 10, 25, 50, 100, 250, 500, 1000

## Infrastruktur-Metriken

| Metrik                                          | Typ     | Labels                       | Beschreibung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------- | ------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_projects_total`                     | Gauge   | --                           | Gesamtanzahl der Projekte                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `attraccess_mqtt_servers_total`                 | Gauge   | --                           | Gesamtanzahl konfigurierter MQTT-Server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `attraccess_mqtt_servers_healthy`               | Gauge   | --                           | Anzahl gesunder MQTT-Server                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `attraccess_plugins_loaded`                     | Gauge   | --                           | Anzahl geladener Plugins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `attraccess_email_sent_total`                   | Counter | `status`                     | E-Mails. `status`: `success` oder `fail`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `attraccess_operational_alerts_total`           | Counter | `type`, `event`              | Übergänge von [Systemwarnungen](settings/system-alerts.md). `type` ist der Warnungstyp (`sso.oidc.resync_failed`, `email.smtp.delivery_failed`, `mqtt.server.unreachable`); `event` ist `opened`, `notified` (erste Benachrichtigung und jede Erinnerung) oder `resolved`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `attraccess_operational_alerts_open`            | Gauge   | `type`                       | Offene Systemwarnungen je Typ für den ganzen Cluster (jede Instanz meldet denselben Wert)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `attraccess_audit_records_dropped_total`        | Counter | `domain`, `reason`           | Audit-Einträge, die nicht gespeichert wurden. `domain` ist der Aktivitätsbereich (Audit-Domäne), aus dem Kern oder von einem Plugin registriert (`unknown` nur, wenn ein Plugin-Ereignis nicht in einen Audit-Eintrag umgewandelt werden konnte). `reason` ist `storage_error` (Einfügen fehlgeschlagen, z. B. Lock-Timeout oder Constraint), `queue_full` (mehr als 1.000 wartende Schreibvorgänge), `storage_unavailable` (Audit-Speicher nicht verfügbar: Start fehlgeschlagen), `shutting_down` (Eintrag kam während des Herunterfahrens an), `settings_unavailable` (Audit-Einstellungen nicht lesbar) oder `invalid_event` (Ereignis abgelehnt; deutet auf einen Programmfehler hin). Die Zeitreihen beginnen für jeden Bereich aus dem Kern und jeden registrierten Plugin-Bereich bei 0. Deaktiviertes Audit oder ein deaktivierter Bereich ist kein Verlust. Alarm: [`AuditRecordsDropped`](monitoring/prometheus-grafana.md#audit-alarm) |
| `attraccess_authorization_cache_requests_total` | Counter | `result`                     | Abfragen, ob jemand eine Maschine nutzen darf. `result`: `hit` (aus dem Speicher beantwortet) oder `miss`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `attraccess_authorization_cache_size`           | Gauge   | --                           | Einträge in diesem Speicher                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `attraccess_companion_downloads_total`          | Counter | `platform`, `arch`, `status` | Downloads der Companion-App. `status`: `success`, `not_found` oder `error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## WebSocket-Timing

| Metrik                                      | Typ       | Labels                       | Beschreibung                                         |
| ------------------------------------------- | --------- | ---------------------------- | ---------------------------------------------------- |
| `attraccess_ws_message_duration_seconds`    | Histogram | `gateway`, `event`, `status` | Dauer der WebSocket-Nachrichten-Handler              |
| `attraccess_ws_messages_total`              | Counter   | `gateway`, `event`, `status` | Gesamtanzahl der verarbeiteten WebSocket-Nachrichten |
| `attraccess_ws_connection_duration_seconds` | Histogram | `gateway`                    | Dauer der WebSocket-Verbindungen                     |

**Nachrichtendauer-Buckets:** 1ms, 5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s
**Verbindungsdauer-Buckets:** 10s, 1min, 5min, 15min, 1h, 6h, 24h

### Beispiel-PromQL-Abfragen

```promql
# p95 Nachrichtenlatenz pro Event
histogram_quantile(0.95, sum by (event, le) (rate(attraccess_ws_message_duration_seconds_bucket[5m])))

# Nachrichten-Fehlerrate pro Event
sum by (event) (rate(attraccess_ws_messages_total{status="error"}[5m]))
```

## Plugin-Bluetooth (BLE)

Plugins mit der Berechtigung `BLE_TRANSPORT` sprechen über Attractap-Reader mit Bluetooth-Geräten. Die Labels haben wenige Ausprägungen: Reader-, Endpunkt- und Sitzungs-IDs stehen nur in den API-Logs, in Zeilen der Form `ble op=<Operation> ... outcome=<ok oder Code> detail=<sicheres Detail> <Dauer>ms`. Erfolgreiche Operationen werden auf Debug-Ebene protokolliert, fehlgeschlagene auf Info-Ebene (`log`); um jede Operation zu sehen, aktivieren Sie das Debug-Logging. Die Zeilen enthalten nie Nutzdaten-Bytes.

| Metrik                                              | Typ       | Labels                 | Beschreibung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------- | --------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_plugin_ble_operations_total`            | Counter   | `operation`, `outcome` | Plugin-BLE-Operationen (`scan`, `connect`, `read`, `write`, `subscribe`, `unsubscribe`, ...); `outcome` ist `ok` oder der Fehlercode                                                                                                                                                                                                                                                                                                                                                                |
| `attraccess_plugin_ble_operation_duration_seconds`  | Histogram | `operation`            | Dauer nur erfolgreicher Operationen, einschließlich des Roundtrips zum Reader; fehlgeschlagene Operationen zählen nur in `attraccess_plugin_ble_operations_total`                                                                                                                                                                                                                                                                                                                                   |
| `attraccess_plugin_ble_sessions_active`             | Gauge     | --                     | Offene Plugin-BLE-Sitzungen                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `attraccess_plugin_ble_session_closes_total`        | Counter   | `reason`               | Geschlossene Sitzungen nach Grund (`closed`, `lease-expired`, `disconnected`, `cancelled`, ...)                                                                                                                                                                                                                                                                                                                                                                                                     |
| `attraccess_plugin_ble_rejections_total`            | Counter   | `code`                 | Aufrufe, die Profil, Reader-Allowlist oder ein Größenlimit abgelehnt haben (`OPERATION_NOT_ALLOWED`, `UNKNOWN_CHARACTERISTIC`, `PAYLOAD_TOO_LARGE`)                                                                                                                                                                                                                                                                                                                                                 |
| `attraccess_plugin_ble_notifications_total`         | Counter   | `outcome`              | Benachrichtigungen nach Ergebnis: `delivered` (an den Stream des Plugins übergeben), `overflow` (der Puffer des Readers oder die Warteschlange der API pro Abonnement ist übergelaufen; der Stream scheitert mit `NOTIFICATION_OVERFLOW`), `oversized` (über `maxNotificationBytes` des Profils; `PAYLOAD_TOO_LARGE`), `malformed` (fehlerhafte Kodierung oder eine Lücke oder ein Duplikat in der Sequenz des Readers; `INTERNAL`). Jedes Ergebnis außer `delivered` lässt diesen Stream scheitern |
| `attraccess_plugin_ble_watches_active`              | Gauge     | --                     | Offene Advertisement-Beobachtungen (`context.ble.watch`)                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `attraccess_plugin_ble_watch_events_received_total` | Counter   | --                     | Ereignisse der Advertisement-Beobachtung, die die API von Readern angenommen hat                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `attraccess_plugin_ble_watch_events_routed_total`   | Counter   | --                     | An Beobachtungen von Plugins übergebene Ereignisse; ein Ereignis kann mehrere Beobachtungen erreichen                                                                                                                                                                                                                                                                                                                                                                                               |
| `attraccess_plugin_ble_watch_events_dropped_total`  | Counter   | `reason`               | Ereignisse, die kein Plugin erreicht haben: `malformed`, `batch-too-large` (mehr als 8 pro Nachricht), `rate-limit` (weit über der Rate, die der Reader meldet), `stale-connection` (von einer Verbindung, an die der Filtersatz nicht ging), `access-denied` (Reader nicht für Plugins freigegeben), `no-watch` (keine Beobachtung für den genannten Filter), `filter-mismatch` (der Profilfilter passt nicht), `queue-full` (das älteste wartende Ereignis einer beschäftigten Beobachtung)       |

**Buckets der Operationsdauer:** 10ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s, 30s, 60s

### Beispiel-PromQL-Abfragen

```promql
# Fehlgeschlagene Plugin-BLE-Operationen nach Code
sum by (operation, outcome) (rate(attraccess_plugin_ble_operations_total{outcome!="ok"}[5m]))

# Benachrichtigungs-Streams, die gescheitert sind, statt zuzustellen
sum by (outcome) (increase(attraccess_plugin_ble_notifications_total{outcome!="delivered"}[1h]))
```

## Cron-Jobs

| Metrik                                               | Typ       | Labels               | Beschreibung                                                            |
| ---------------------------------------------------- | --------- | -------------------- | ----------------------------------------------------------------------- |
| `attraccess_cron_job_duration_seconds`               | Histogram | `job_name`           | Dauer geplanter Job-Ausführungen                                        |
| `attraccess_cron_job_runs_total`                     | Counter   | `job_name`, `status` | Cron-Job-Ausführungen nach Ergebnis. `status`: `success` oder `failure` |
| `attraccess_cron_job_last_run_timestamp_seconds`     | Gauge     | `job_name`           | Unix-Zeitstempel der letzten Ausführung                                 |
| `attraccess_cron_job_last_success_timestamp_seconds` | Gauge     | `job_name`           | Unix-Zeitstempel der letzten erfolgreichen Ausführung                   |

**Dauer-Buckets:** 100ms, 500ms, 1s, 5s, 15s, 30s, 1min, 5min, 15min, 30min

**Job-Namen:** `sumup_poll`, `session_cleanup`, `maintenance_evaluator`, `flow_daily_cleanup`, `flow_minute_tick`, `session_auto_end`, `session_auto_end_retry`, `maintenance_start_watch`.

### Beispiel-PromQL-Abfragen

```promql
# Zeit seit letzter erfolgreicher Ausführung (Alarm bei Überschreitung)
time() - attraccess_cron_job_last_success_timestamp_seconds

# Cron-Fehlerrate
sum by (job_name) (rate(attraccess_cron_job_runs_total{status="failure"}[15m]))
```

## Datenbank

| Metrik                                 | Typ       | Labels                           | Beschreibung                                                                   |
| -------------------------------------- | --------- | -------------------------------- | ------------------------------------------------------------------------------ |
| `attraccess_db_query_duration_seconds` | Histogram | `entity`, `method`               | Dauer von Datenbank-Abfragen (`select`, `insert`, `update`, `delete`, `other`) |
| `attraccess_db_query_errors_total`     | Counter   | `entity`, `method`, `error_type` | Datenbank-Abfragefehler                                                        |
| `attraccess_db_slow_queries_total`     | Counter   | `entity`, `method`               | Abfragen, die den Slow-Query-Schwellwert überschreiten                         |
| `attraccess_db_pool_size`              | Gauge     | --                               | Konfigurierte Größe des Verbindungspools                                       |

**Dauer-Buckets:** 1ms, 5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 5s

Sämtliches SQL, das durch den TypeORM-`QueryRunner` läuft, wird gemessen -- Lesevorgänge (`find`, `findOne`, `getMany`) ebenso wie Schreibvorgänge. Wartungs-Statements (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`, `PRAGMA`) werden übersprungen. Das `entity`-Label wird aus der SQL-`FROM` / `INTO` / `UPDATE`-Klausel geparst; Statements ohne erkennbare Tabelle landen unter `entity="unknown"`.

**Standardmäßig deaktiviert** (hohe Kardinalität). Schalten Sie sie unter **Einstellungen → Überwachung** mit **Datenbank-Query-Timing** ein.

**Slow-Query-Schwellwert:** Abfragen über `0.5s` erhöhen `attraccess_db_slow_queries_total`. Ändern Sie ihn unter **Einstellungen → Überwachung** mit **Schwellwert für langsame Queries**.

### Beispiel-PromQL-Abfragen

```promql
# Top 10 langsamste Entities (p95)
topk(10, histogram_quantile(0.95, sum by (entity, method, le) (rate(attraccess_db_query_duration_seconds_bucket[5m]))))

# Rate langsamer Abfragen
sum by (entity, method) (rate(attraccess_db_slow_queries_total[5m]))
```

## Externe Aufrufe

| Metrik                                      | Typ       | Labels                              | Beschreibung                                 |
| ------------------------------------------- | --------- | ----------------------------------- | -------------------------------------------- |
| `attraccess_external_call_duration_seconds` | Histogram | `target`, `operation`, `status`     | Dauer ausgehender Aufrufe an externe Dienste |
| `attraccess_external_call_errors_total`     | Counter   | `target`, `operation`, `error_type` | Fehler bei externen Aufrufen                 |

**Dauer-Buckets:** 10ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s, 30s

**Targets:** `sumup`, `smtp`, `mqtt`, `github`. Operationen sind pro Target als begrenzte Enums definiert (z.B. `merchant`, `checkout`, `transactions` für SumUp; `send` für SMTP; `publish`, `subscribe` für MQTT).

### Beispiel-PromQL-Abfragen

```promql
# Fehlerrate externer Aufrufe pro Target
sum by (target) (rate(attraccess_external_call_errors_total[5m]))

# p95 Latenz externer Aufrufe
histogram_quantile(0.95, sum by (target, operation, le) (rate(attraccess_external_call_duration_seconds_bucket[5m])))
```

## Server-Sent Events

| Metrik                                       | Typ       | Labels   | Beschreibung                                                                  |
| -------------------------------------------- | --------- | -------- | ----------------------------------------------------------------------------- |
| `attraccess_sse_active_connections`          | Gauge     | `stream` | Aktive SSE-Abonnenten pro Stream                                              |
| `attraccess_sse_connection_duration_seconds` | Histogram | `stream` | Dauer von SSE-Verbindungen                                                    |
| `attraccess_sse_messages_sent_total`         | Counter   | `stream` | Gesamtanzahl gesendeter SSE-Nachrichten                                       |
| `attraccess_live_update_active_topics`       | Gauge     | `topic`  | Themen, die offene Seiten über die gemeinsame Live-Verbindung abonniert haben |

**Verbindungsdauer-Buckets:** 10s, 1min, 5min, 15min, 1h, 6h, 24h

**Streams:** `resource_usage`, `billing`, `resource_flows`, `messaging`, `supervision`, `notifications`, `live_updates`.

## Resource Flows

| Metrik                                       | Typ       | Labels                   | Beschreibung                       |
| -------------------------------------------- | --------- | ------------------------ | ---------------------------------- |
| `attraccess_flow_execution_duration_seconds` | Histogram | `trigger_type`, `status` | Dauer von Flow-Ausführungen        |
| `attraccess_flow_node_duration_seconds`      | Histogram | `node_type`, `status`    | Dauer pro Flow-Knoten              |
| `attraccess_flow_executions_total`           | Counter   | `trigger_type`, `status` | Gesamtanzahl der Flow-Ausführungen |

**Dauer-Buckets:** 10ms, 50ms, 100ms, 250ms, 500ms, 1s, 5s, 15s, 30s, 1min

`trigger_type` und `node_type` sind die Typen der Flow-Knoten, zum Beispiel `input.button` oder `output.device.control`.

### Beispiel-PromQL-Abfragen

```promql
# Fehlerrate der Flow-Ausführungen pro Trigger
sum by (trigger_type) (rate(attraccess_flow_executions_total{status="failure"}[5m]))

# p95 Dauer der Flow-Ausführungen
histogram_quantile(0.95, sum by (trigger_type, le) (rate(attraccess_flow_execution_duration_seconds_bucket[5m])))
```

## Node.js-Laufzeit-Metriken

Dies sind Standardmetriken, die automatisch von der [@prometheus-io/client](https://github.com/prometheus/client_js)-Bibliothek erfasst werden:

| Metrik                             | Typ     | Beschreibung                       |
| ---------------------------------- | ------- | ---------------------------------- |
| `process_cpu_user_seconds_total`   | Counter | CPU-Zeit im Benutzermodus          |
| `process_cpu_system_seconds_total` | Counter | CPU-Zeit im Systemmodus            |
| `process_resident_memory_bytes`    | Gauge   | Resident Set Size (RSS)            |
| `nodejs_heap_size_total_bytes`     | Gauge   | Gesamte V8-Heap-Größe              |
| `nodejs_heap_size_used_bytes`      | Gauge   | Verwendete V8-Heap-Größe           |
| `nodejs_external_memory_bytes`     | Gauge   | Externer V8-Speicher               |
| `nodejs_eventloop_lag_seconds`     | Gauge   | Event-Loop-Verzögerung in Sekunden |
| `nodejs_active_handles_total`      | Gauge   | Anzahl aktiver libuv-Handles       |
| `nodejs_active_requests_total`     | Gauge   | Anzahl aktiver libuv-Anfragen      |

### Beispiel-PromQL-Abfragen

```promql
# CPU-Nutzungsrate
rate(process_cpu_user_seconds_total[5m]) + rate(process_cpu_system_seconds_total[5m])

# Speichernutzung in MB
nodejs_heap_size_used_bytes / 1024 / 1024

# Event-Loop-Verzögerung
nodejs_eventloop_lag_seconds
```

## Host- und Container-Metriken

Die mitgelieferten Stacks für Coolify und balena lesen zusätzlich Standardmetriken des Servers:

| Quelle          | Beispielmetriken                                                                                                            | Beschreibung                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `node-exporter` | `node_memory_MemAvailable_bytes`, `node_memory_MemTotal_bytes`, `node_filesystem_avail_bytes`, `node_filesystem_size_bytes` | Arbeitsspeicher und Dateisysteme des Hosts              |
| `cadvisor`      | `container_memory_working_set_bytes`, `container_spec_memory_limit_bytes`                                                   | Speichernutzung und Speicherlimits der Docker-Container |

### Beispiel-PromQL-Abfragen

```promql
# Anteil des belegten Host-Speichers
1 - (node_memory_MemAvailable_bytes{job="node-exporter"} / node_memory_MemTotal_bytes{job="node-exporter"})

# Belegung der Host-Dateisysteme je Einhängepunkt
1 - (node_filesystem_avail_bytes{job="node-exporter"} / node_filesystem_size_bytes{job="node-exporter"})

# Speichernutzung des Attraccess-Containers, wenn er ein Speicherlimit hat
max(
  (
    container_memory_working_set_bytes{job="cadvisor",container_label_com_docker_compose_service="attraccess"}
    /
    (container_spec_memory_limit_bytes{job="cadvisor",container_label_com_docker_compose_service="attraccess"} > 0)
  )
  or
  (
    container_memory_working_set_bytes{job="cadvisor",container_label_io_balena_service_name="attraccess"}
    /
    (container_spec_memory_limit_bytes{job="cadvisor",container_label_io_balena_service_name="attraccess"} > 0)
  )
)
```

## Siehe auch

- [Überblick](monitoring/overview.md)
- [Einrichtung](monitoring/setup.md)
- [Prometheus & Grafana](monitoring/prometheus-grafana.md)
