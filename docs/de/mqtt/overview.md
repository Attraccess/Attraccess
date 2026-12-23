# MQTT & IoT

<!-- llms-description: Erklärt MQTT in einfachen Worten am Bild eines Postamts und zeigt den Weg vom MQTT-Server zu Geräten, die Flows verwenden. -->

Über MQTT schicken sich Geräte kurze Nachrichten. Smarte Steckdosen, Sensoren und Maschinensteuerungen nutzen es, und Attraccess kann so mit ihnen sprechen.

## Was ist MQTT?

Stellen Sie sich ein **Postamt mit beschrifteten Fächern** vor:

- Eine Steckdose legt einen Zettel in das Fach `werkstatt/laser/leistung`: „38 W“.
- Alle, die nach diesem Fach gefragt haben, bekommen sofort eine Kopie, auch Attraccess.
- Zum Schalten legt Attraccess den Zettel „ON“ in das Fach, auf das die Steckdose achtet.

Niemand muss die anderen kennen. Alle brauchen nur die Adresse des Postamts und die Beschriftung des Fachs.

```mermaid
flowchart LR
  accTitle: Der MQTT-Server gibt Nachrichten zwischen Geräten und Attraccess weiter, wie ein Postamt
  plug[Smarte Steckdose] -->|"38 W"| server{{MQTT-Server<br/>das Postamt}}
  sensor[Türsensor] -->|"offen"| server
  server <-->|"bekommt die Zettel,<br/>sendet ON"| attraccess[Attraccess]
```

| MQTT-Wort                     | Im Bild                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------- |
| **MQTT-Server, Broker**       | Das Postamt. Es gibt die Nachrichten weiter                                             |
| **Topic**                     | Die Beschriftung eines Fachs, zum Beispiel `werkstatt/laser/leistung`                   |
| **Nutzlast (Payload)**        | Was auf dem Zettel steht, zum Beispiel `ON` oder `{"power": 38}`                        |
| **Veröffentlichen (Publish)** | Einen Zettel in ein Fach legen                                                          |
| **Abonnieren (Subscribe)**    | Um eine Kopie von allem bitten, was in ein Fach kommt. `#` heißt „alle Fächer darunter“ |
| **Aufbewahrt (Retained)**     | Der letzte Zettel bleibt am Fach hängen, damit ihn auch sieht, wer später fragt         |

## Was brauche ich?

- **Einen MQTT-Server.** Attraccess enthält keinen. [Mosquitto](mqtt/server-setup.md#mosquitto-mit-docker) ist kostenlos und läuft neben Attraccess.
- **Geräte, die MQTT sprechen**, zum Beispiel Tasmota-Steckdosen, Zigbee2MQTT oder ESPHome-Platinen.

Ein [Shelly](plugins/shelly/overview.md) oder ein [Matter-Gerät](plugins/matter/overview.md) braucht kein MQTT.

## Der Weg zum ersten Gerät

```mermaid
flowchart LR
  accTitle: Vom MQTT-Server zum ersten Flow
  server[MQTT-Server<br/>verbinden] --> join[Steckdose damit<br/>verbinden] --> device[Gerät<br/>hinzufügen] --> flow[Flow<br/>bauen]
```

1. [Verbinden Sie den MQTT-Server](mqtt/server-setup.md).
2. Tragen Sie denselben Server in den Einstellungen der Steckdose oder des Sensors ein.
3. [Fügen Sie das MQTT-Gerät hinzu](devices/mqtt-devices.md). Viele Geräte findet Attraccess von selbst.
4. [Verwenden Sie es in einem Flow](mqtt/examples.md), zum Beispiel um eine Maschine mit einer Sitzung einzuschalten.

Topics schreiben Sie nur einmal auf, im Gerät. Flows sagen nur noch „Laser-Steckdose einschalten“.

> [!WARNING]
> MQTT und Flows sind keine Sicherheitsfunktion. Not-Halt, Türverriegelungen und anderer Schutz für Menschen gehören in die Maschine selbst.

Ist der MQTT-Server 5 Minuten lang nicht erreichbar, erhalten die Verantwortlichen eine [Systemwarnung](settings/system-alerts.md).
