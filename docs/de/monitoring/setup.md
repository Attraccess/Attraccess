# Monitoring einrichten

<!-- llms-description: Wie Sie den API-Schlüssel erzeugen, testen, ersetzen und entfernen, mit dem Prometheus die Metriken von Attraccess liest. -->

Metriken sind Zahlen über Ihren Server, zum Beispiel wie viele Reader online sind. [Prometheus und Grafana](monitoring/prometheus-grafana.md) machen daraus Diagramme und Alarme. Attraccess gibt sie nur an Programme aus, die einen Schlüssel kennen, damit Fremde sie nicht lesen. Diese Seite zeigt, wie Sie ihn erzeugen. Sie brauchen die Berechtigung **Systemeinstellungen verwalten**.

## Metriken aktivieren

1. Öffnen Sie **Einstellungen → Überwachung**.
2. Klicken Sie auf **API-Schlüssel generieren**.
3. Kopieren Sie den Schlüssel und bewahren Sie ihn sicher auf. Er wird nur einmal angezeigt.

![Der Bereich Überwachung mit dem Metriken-Endpunkt, dem Schlüssel und den Schaltern](../../_media/app/de/settings-monitoring.webp)

Als Nächstes: [Starten Sie Prometheus und Grafana](monitoring/prometheus-grafana.md) und geben Sie ihnen den Schlüssel.

## Testen

Die Metriken stehen unter `/api/metrics`. Das Programm sendet den Schlüssel als Bearer-Token:

```bash
curl -H "Authorization: Bearer <Ihr-API-Schlüssel>" https://attraccess.example.com/api/metrics
```

Sie sollten viele Zeilen wie diese sehen:

```
# HELP attraccess_http_requests_total Total number of HTTP requests
# TYPE attraccess_http_requests_total counter
attraccess_http_requests_total{method="GET",route="/api/resources",status_code="200",auth_method="session"} 42
```

| Antwort                                  | Was sie bedeutet                                    |
| ---------------------------------------- | --------------------------------------------------- |
| `401`                                    | Der Schlüssel ist falsch oder fehlt in der Anfrage. |
| `403` mit „Metrics endpoint is disabled“ | In Attraccess wurde noch kein Schlüssel erzeugt.    |

## API-Schlüssel verwalten

| Schaltfläche                     | Was passiert                                                                                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **API-Schlüssel neu generieren** | Sie erhalten einen neuen Schlüssel. Der alte gilt sofort nicht mehr; geben Sie Prometheus also den neuen. |
| **API-Schlüssel entfernen**      | Niemand kann die Metriken mehr lesen, bis Sie einen neuen Schlüssel erzeugen.                             |

## Wählen, was gemessen wird

Unter **Timing-Metriken pro Subsystem** können Sie einzelne Gruppen abschalten. Alle sind an, außer **Datenbank-Query-Timing**: Es erzeugt sehr viele Zahlen und ist mit **Hohe Last** markiert. Schalten Sie es nur ein, während Sie langsame Abfragen suchen. **Schwellwert für langsame Queries** legt fest, ab welcher Dauer eine Abfrage als langsam zählt (am Anfang 0,5 Sekunden).
