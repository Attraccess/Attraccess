# MQTT-Nachrichten-Explorer

<!-- llms-description: Wie Sie MQTT-Nachrichten live ansehen und Testnachrichten für jeden eingerichteten MQTT-Server senden, auf der Serverseite und im Flow-Editor, mit den Grenzen. -->

Der Nachrichten-Explorer zeigt, was Ihre Geräte gerade über MQTT senden, und lässt Sie Testnachrichten senden. Damit finden Sie heraus, welche Topics ein Gerät nutzt oder warum ein Flow nicht startet.

![Der Nachrichten-Explorer mit dem Filter zigbee2mqtt/# und den Nachrichten von drei Steckdosen](../../_media/app/de/mqtt-explorer.webp)

Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`). Alle mit dieser Berechtigung können alle Nachrichten Ihrer MQTT-Server lesen. Senden Sie deshalb keine Passwörter über MQTT.

## Nachrichten beobachten

1. Öffnen Sie **Geräte** → **MQTT-Server**, wählen Sie den Server und öffnen Sie den Bereich **Nachrichten-Explorer**.
2. Tragen Sie einen **Topic-Filter** ein und klicken Sie auf **Abonnieren**. `#` zeigt alles. `zigbee2mqtt/#` zeigt nur, was unter `zigbee2mqtt` liegt. `+` steht für eine Ebene, wie in `devices/+/status`.
3. Drücken Sie eine Taste am Gerät oder schalten Sie es: Seine Nachricht erscheint ganz oben.

**Pausieren** hält die Anzeige an; in dieser Zeit gesendete Nachrichten werden nicht angezeigt. **Leeren** leert die Liste. Haben Sie den Filter geändert, klicken Sie auf **Filter anwenden**.

Nachrichten, die der MQTT-Server aufbewahrt hat (retained), erscheinen direkt nach dem Abonnieren. Sie fehlen, wenn schon jemand denselben Filter beobachtet, und immer [mit RabbitMQ](mqtt/server-setup.md#rabbitmq-mit-mqtt-plugin).

## Eine Testnachricht senden

1. Tragen Sie unter **Nachricht veröffentlichen** das **Topic** und die **Nutzlast** ein, zum Beispiel `ON`.
2. Klicken Sie auf **Veröffentlichen**.

> [!WARNING]
> Das ist eine echte Nachricht: Geräte, die auf das Topic hören, reagieren und schalten, und Flows können starten. Mit **Nachricht behalten (retain)** bewahrt der MQTT-Server die Nachricht auf und sendet sie jedem Gerät, das sich später verbindet, noch einmal. Lassen Sie das bei Befehlen aus.

## Im Flow-Editor

Klicken Sie in der Werkzeugleiste des Flow-Editors auf **MQTT-Explorer** (die Antenne). Der Explorer öffnet sich neben dem Flow und bietet die Topics der Geräte in diesem Flow als Schaltflächen an. Die Schaltfläche erscheint, sobald mindestens ein MQTT-Server existiert.

**Topic in diesem Flow nutzen** an einer Nachricht macht aus ihrem Topic einen Teil eines Geräts und fügt einen Knoten dafür hinzu:

1. Wählen Sie ein **Gerät** oder **Neues Gerät** und einen Namen.
2. **Nutzen als**: **Zustand** (die letzte Nachricht ist der aktuelle Wert) oder **Ereignis** (jede Nachricht zählt).
3. Wählen Sie bei einem Zustand den **Wert in der Nachricht**, seine **Art** und Einheit.
4. Wählen Sie den **Knoten** und klicken Sie auf **Topic nutzen**.

Das Gerät wird sofort gespeichert, der Flow erst, wenn Sie im Editor auf **Speichern** klicken.

## Grenzen

| Was                 | Grenze                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Liste               | Die letzten 500 Nachrichten. Lange Nachrichten werden auf 8 KiB gekürzt                        |
| Aktive Topics       | Höchstens 50 Nachrichten je Viertelsekunde. Der Explorer sagt, wie viele ausgelassen wurden    |
| Beobachtete Filter  | 8 je Person gleichzeitig, über alle Browser-Tabs                                               |
| Gesendete Nachricht | Bis zu 256 KiB                                                                                 |
| Topic-Filter        | Geteilte und exklusive Abonnements (`$share/…`, `$queue/…`, `$exclusive/…`) sind nicht erlaubt |

Lehnt der MQTT-Server die Verbindung ab, meldet der Explorer, dass der Live-Stream nicht verfügbar ist. Warten Sie 30 Sekunden, bevor Sie es erneut versuchen.

Zum Beobachten nutzt der Explorer eine eigene Verbindung (Client-ID `attraccess-x-…`). Er bremst Ihre Flows also nicht und startet sie auch nicht. Beobachten und Senden stehen im [Audit-Protokoll](settings/audit-log.md), ohne den Inhalt der Nachrichten.
