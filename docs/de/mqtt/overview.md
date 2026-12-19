# MQTT & IoT

<!-- llms-description: Stellt MQTT und IoT vor: Nutzen mit Attraccess, Funktionsweise und wie aus Topics Geräte werden, die Flows verwenden. -->

MQTT ist ein leichtgewichtiges Nachrichtenprotokoll, das häufig in IoT-Anwendungen (Internet of Things) eingesetzt wird. Attraccess kann sich mit MQTT-Brokern verbinden, um Befehle und Statusmeldungen mit Maschinensteuerungen, Sensoren und anderen Geräten in Produktionsbetrieben und Laboren auszutauschen.

## Was ist MQTT?

MQTT (Message Queuing Telemetry Transport) ist ein Protokoll zum Senden und Empfangen kleiner Nachrichten zwischen Geräten. Es arbeitet nach dem Publish/Subscribe-Modell:

- **Publish** -- Ein Gerät sendet eine Nachricht an ein Topic (z. B. `werkstatt/laser/strom`)
- **Subscribe** -- Ein Gerät lauscht auf Nachrichten zu einem Topic
- **Broker** -- Ein Server, der Nachrichten zwischen Sendern und Empfängern vermittelt

## Warum MQTT mit Attraccess verwenden?

| Anwendungsfall         | Beschreibung                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------- |
| **Maschinensteuerung** | Maschinen ein-/ausschalten, wenn ein Benutzer eine Nutzungssitzung startet oder beendet |
| **Sensorüberwachung**  | Daten von Sensoren empfangen (Temperatur, Stromverbrauch etc.)                          |
| **Abrechnung**         | Die Energie abrechnen, die eine Steckdose zählt                                         |
| **Automatisierung**    | Aktionen nach Maschinenzuständen oder Benutzeraktivitäten auslösen                      |

> [!WARNING]
> MQTT und Flows sind keine Sicherheitsfunktion. Not-Halt, Türverriegelungen und anderer Schutz für Menschen gehören in die Maschine selbst.

## Wie es in Attraccess funktioniert

1. Sie verbinden Attraccess mit einem MQTT-Broker (siehe [Server einrichten](mqtt/server-setup.md)).
2. Sie legen ein [MQTT-Gerät](devices/mqtt-devices.md) an und sagen Attraccess, welche Topics es nutzt: **Zustände** (die letzte Nachricht ist der aktuelle Wert), **Ereignisse** (jede Nachricht zählt) und **Aktionen** (Attraccess sendet eine Nachricht). Bei vielen Geräten [findet Attraccess das selbst heraus](devices/mqtt-devices.md#geräte-suchen).
3. [Flows](flows/overview.md) verwenden das Gerät mit den sechs [Geräteknoten](flows/device-nodes.md): starten, wenn sich ein Wert ändert, einen Wert lesen, warten oder eine Aktion ausführen.

Topics und Nachrichten stehen so nur an einer Stelle, im Gerät. Flows wählen nur noch das Gerät und zum Beispiel „Einschalten“.

> [!NOTE]
> Attraccess enthält keinen integrierten MQTT-Broker. Sie müssen einen separaten Broker wie Mosquitto, RabbitMQ oder HiveMQ betreiben.

## Erste Schritte

1. Richten Sie einen MQTT-Broker ein (oder verwenden Sie einen vorhandenen)
2. [Verbinden Sie Attraccess mit dem Broker](mqtt/server-setup.md)
3. Verbinden Sie Ihre Maschinen und Sensoren mit demselben Broker
4. Legen Sie die Geräte unter **Geräte** → **Alle Geräte** an und testen Sie sie dort
5. Verwenden Sie sie in Flows, siehe die [Beispiele](mqtt/examples.md)

> [!TIP]
> Verbinden Sie für einen Pilotbetrieb eine Maschinensteuerung oder ein Relais mit Ihrem MQTT-Broker und erstellen Sie einen Flow, der die Maschine während einer autorisierten Nutzungssitzung freigibt.

## Siehe auch

- [Systemwarnungen](settings/system-alerts.md) -- Hinweis an die Verantwortlichen, wenn ein Broker 5 Minuten lang unerreichbar bleibt
- [Server einrichten](mqtt/server-setup.md) -- Attraccess mit einem MQTT-Broker verbinden
- [Beispiele](mqtt/examples.md) -- Praktische MQTT-Integrationsbeispiele
- [MQTT-Geräte](devices/mqtt-devices.md) -- Alle Einstellungen eines MQTT-Geräts
- [Flows & Automatisierung](flows/overview.md) -- Automatisierungs-Workflows erstellen
- [Geräteknoten](flows/device-nodes.md) -- Geräte in Flows verwenden
