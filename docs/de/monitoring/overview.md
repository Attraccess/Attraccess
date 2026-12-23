# Monitoring & Metriken

<!-- llms-description: Was die Überwachung mit Prometheus und Grafana zeigt, wie die Teile zusammenspielen, die mitgelieferten Dashboards und Alarme und wie Sie anfangen. -->

Die Überwachung zeigt, wie es Ihrem Attraccess-Server geht: Ist er schnell, sind die Reader online, laufen Backups und Hintergrundaufgaben? Sie sehen das in Diagrammen und werden gewarnt, wenn etwas schiefgeht. Sie ist freiwillig und für die Person gedacht, die den Server betreibt.

```mermaid
flowchart LR
  accTitle: Wie die Überwachung funktioniert
  app[Attraccess gibt Zahlen aus] --> prom[Prometheus sammelt sie]
  prom --> graf[Grafana zeichnet Diagramme]
  graf --> alert[Alarm auf Ihrem Handy]
```

> [!TIP]
> Um von fehlgeschlagenen E-Mails oder nicht erreichbaren MQTT-Servern zu erfahren, brauchen Sie das nicht. Das zeigt Attraccess selbst als [Systemwarnung](settings/system-alerts.md).

## Was Sie erhalten

| Dashboard                      | Beantwortet                                                          |
| ------------------------------ | -------------------------------------------------------------------- |
| **System Health**              | Ist alles in Ordnung? Fangen Sie hier an.                            |
| **API & HTTP**                 | Wie schnell antwortet Attraccess, und wo gibt es Fehler?             |
| **Devices (Attractap)**        | Welche Reader sind online, und welche starten oft neu?               |
| **Usage & Business**           | Wie viele Personen, Sitzungen, Anmeldungen und Zahlungen gibt es?    |
| **Data & Integrations**        | Funktionieren E-Mail, SumUp, MQTT und die Datenbank?                 |
| **Background Jobs & Flows**    | Laufen geplante Aufgaben und Flows ohne Fehler?                      |
| **Realtime (WebSocket & SSE)** | Funktionieren Live-Aktualisierungen und die Verbindungen der Reader? |
| **Node.js Runtime**            | Wie viel Prozessor und Speicher braucht Attraccess?                  |

Die Dashboards und mehr als 20 Alarme kommen mit Attraccess, auf Englisch. Sie müssen nichts selbst bauen.

## Erste Schritte

1. [Erzeugen Sie den Schlüssel für die Metriken](monitoring/setup.md) in Attraccess.
2. [Starten Sie Prometheus und Grafana](monitoring/prometheus-grafana.md).
3. Sie bauen eigene Dashboards? Hier stehen [alle Metriken](monitoring/metrics-reference.md).

> [!NOTE]
> Ohne Schlüssel gibt Attraccess überhaupt keine Zahlen aus. Mit Schlüssel können sie nur Programme lesen, die ihn kennen.
