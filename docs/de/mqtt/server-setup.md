# MQTT-Server einrichten

<!-- llms-description: So verbinden Sie Attraccess mit einem MQTT-Broker und testen die Verbindung, inklusive gängiger Broker und mehrerer Server. -->

Diese Anleitung erklärt, wie Sie Attraccess mit einem MQTT-Broker verbinden, um MQTT-Geräte in Attraccess und in Ihren Flows zu nutzen.

## Voraussetzungen

Bevor Sie beginnen, benötigen Sie:

- Einen laufenden MQTT-Broker (siehe [Gängige Broker](#gängige-broker) weiter unten)
- Den Hostnamen, Port und die Zugangsdaten des Brokers
- Administratorberechtigungen in Attraccess

## MQTT-Server hinzufügen

1. Öffnen Sie die Gruppe **Geräte** in der Seitenleiste
2. Klicken Sie auf **MQTT-Server**
3. Klicken Sie auf **Neuen Server hinzufügen**. Ein Assistent mit drei Schritten öffnet sich:
   1. **Adresse**: Name, Host, Port und ob TLS verwendet wird. Mit TLS können Sie zusätzlich das CA-Zertifikat, einen Zertifikats-Hostnamen und, nur in einem vertrauenswürdigen Netzwerk, die Zertifikatsprüfung überspringen.
   2. **Anmeldung**: Benutzername und Passwort, falls der Broker sie verlangt. Unter **Erweitert** finden Sie die Client-ID sowie die Standard-QoS- und Retain-Einstellungen.
   3. **Testen & speichern**: Attraccess testet die Verbindung selbst, sobald Sie den Schritt öffnen. **Erneut testen** wiederholt den Test. **Speichern** ist die Hauptschaltfläche, wenn der Test bestanden wurde. Ist er fehlgeschlagen, bleibt **Trotzdem speichern** möglich, weil der Broker vielleicht erst später erreichbar ist.

| Feld              | Beschreibung                                 | Beispiel                            |
| ----------------- | -------------------------------------------- | ----------------------------------- |
| **Name**          | Ein beschreibender Name für diese Verbindung | `Produktions-Broker`                |
| **Host**          | Hostname oder IP-Adresse des MQTT-Brokers    | `mqtt.example.com`                  |
| **Port**          | Eine ganze Zahl von 1 bis 65535              | `1883` (Standard) oder `8883` (TLS) |
| **Benutzername**  | Anmelde-Benutzername (falls erforderlich)    | `attraccess`                        |
| **Passwort**      | Anmelde-Passwort (falls erforderlich)        |                                     |
| **TLS verwenden** | Verschlüsselte Verbindung aktivieren         | Für Produktionsumgebungen empfohlen |

Schritt 1 prüft Name, Host und Port, bevor Sie weitergehen können. Benutzername, Passwort und Client-ID dürfen keine Steuerzeichen wie Zeilenumbrüche enthalten. Nach dem Speichern öffnet Attraccess die Seite des neuen Servers.

<!-- TODO: Screenshot des Assistenten "MQTT-Server hinzufügen" -->

## Server bearbeiten

Wählen Sie einen Server in der Liste, um ihn zu bearbeiten. Die Seite gruppiert die Einstellungen in Karten: **Verbindung**, **Anmeldung** und, mit TLS, **TLS**. **Erweitert**, der **SCADA-Feed** und der **Nachrichten-Explorer** sind eingeklappte Bereiche darunter. Die Kopfzeile zeigt neben dem Namen den aktuellen [Verbindungsstatus](#verbindungsstatus) sowie **Verbindung testen** und **Speichern**. Nach dem Speichern kehren Sie zur Serverliste zurück.

Ein gespeichertes Passwort wird nie angezeigt. Lassen Sie das Feld leer, um es zu behalten, tippen Sie ein neues, um es zu ersetzen, oder setzen Sie den Haken bei **Gespeichertes Passwort löschen**, um es zu entfernen.

## Client-ID

Ein Broker hält je Client-ID nur eine Verbindung. Unter **Erweitert** wählen Sie, welche ID jeder laufende Attraccess-Server (API-Instanz) verwendet:

| Option                         | Client-ID                                                                                                                                             |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Automatisch** (Standard)     | Eine zufällige ID je Server, bei jedem Start eine neue, z. B. `attraccess-3f9c1a7b2e04`                                                               |
| **Gleiche ID für alle Server** | Genau die ID, die Sie eingeben. Es kann immer nur ein Server verbunden sein, also nur für eine einzelne API-Instanz geeignet                          |
| **Eigene ID für jeden Server** | Die ID, die Sie je Servername eintragen. Das Formular schlägt die gerade laufenden Server vor. Ein Server ohne Eintrag verwendet eine automatische ID |
| **ID plus Servername**         | Die ID, die Sie eingeben, mit dem Servernamen davor oder dahinter, z. B. `werkstatt-api-1`. Das Formular zeigt eine Vorschau                          |

Wählen Sie eine der letzten drei Optionen, wenn der Broker nur bestimmte Client-IDs zulässt. Der Servername ist [`ATTRACCESS_INSTANCE_NAME`](installation/environment-variables.md), ohne diese Variable Hostname und Port. Geben Sie für die letzten beiden Optionen jedem Server einen Namen, der sich von den anderen unterscheidet und nach einem Neustart gleich bleibt.

## Verbindung testen

**Verbindung testen** prüft die Einstellungen Schritt für Schritt, gespeichert oder nicht:

| Schritt       | Was geprüft wird                                 |
| ------------- | ------------------------------------------------ |
| **DNS**       | Der Hostname lässt sich in eine Adresse auflösen |
| **TCP**       | Der Port nimmt eine Verbindung an                |
| **TLS**       | Zertifikat und Handshake, nur mit TLS            |
| **Anmeldung** | Der Broker akzeptiert Benutzername und Passwort  |

Ein fehlgeschlagener Test nennt den Schritt, der scheiterte, und zeigt den Fehler, etwa `ECONNREFUSED` oder ein Zertifikatsproblem. Die folgenden Schritte erscheinen als nicht ausgeführt. Der Test verwendet die Werte aus dem Formular, nicht die gespeicherten. Auf der Bearbeiten-Seite nutzt ein Test ohne eingegebenes Passwort das gespeicherte, sendet es aber nur an den gespeicherten Host und Port mit den gespeicherten TLS-Einstellungen. Haben Sie diese geändert, geben Sie das Passwort zum Testen ein. Ändern Sie das Formular nach einem Test, gilt das Ergebnis als veraltet. Ein Test ändert nichts und stört die laufende Verbindung des Servers nicht.

> [!NOTE]
> Schlägt der Test fehl, prüfen Sie Hostname, Port und Zugangsdaten und ob Ihre Firewall den Datenverkehr auf dem MQTT-Port erlaubt.

> [!NOTE]
> Ein Broker, der nur bestimmte Client-IDs zulässt, kann den Test ablehnen, obwohl der Server funktioniert. Der Test verbindet sich mit der Client-ID dieses Servers plus Suffix `-test-` und einem Zufallsteil, damit er nie die echte Verbindung des Servers übernimmt. Erlauben Sie dieses Muster am Broker oder ignorieren Sie das Anmelde-Ergebnis.

> [!TIP]
> Der Server allein tut noch nichts. [Fügen Sie als Nächstes ein MQTT-Gerät hinzu](devices/mqtt-devices.md) für das, was mit ihm verbunden ist.

## Gängige Broker

Hier sind einige beliebte MQTT-Broker, die Sie mit Attraccess verwenden können:

| Broker        | Beschreibung                                                            | Standard-Port |
| ------------- | ----------------------------------------------------------------------- | ------------- |
| **Mosquitto** | Leichtgewichtiger, quelloffener Broker. Einfach mit Docker einzurichten | `1883`        |
| **RabbitMQ**  | Voll ausgestatteter Message-Broker mit MQTT-Plugin                      | `1883`        |
| **HiveMQ**    | Enterprise-MQTT-Broker mit kostenloser Community Edition                | `1883`        |

### Mosquitto mit Docker

Der einfachste Weg, einen MQTT-Broker zu betreiben, ist Mosquitto in Docker:

```yaml
services:
  mosquitto:
    image: eclipse-mosquitto:2
    ports:
      - '1883:1883'
    volumes:
      - mosquitto-data:/mosquitto/data
      - mosquitto-config:/mosquitto/config

volumes:
  mosquitto-data:
  mosquitto-config:
```

> [!TIP]
> Wenn Sie Attraccess bereits mit Docker Compose betreiben, können Sie den Mosquitto-Service in dieselbe `docker-compose.yml`-Datei aufnehmen.

### RabbitMQ mit MQTT-Plugin

Wenn Sie bereits RabbitMQ verwenden, aktivieren Sie das MQTT-Plugin:

```bash
rabbitmq-plugins enable rabbitmq_mqtt
```

RabbitMQ akzeptiert dann MQTT-Verbindungen standardmäßig auf Port `1883`.

Für den [SCADA-Feed](mqtt/sparkplug-b.md#rabbitmq-als-broker) schalten Sie zusätzlich den Sparkplug-Modus des Plugins in `rabbitmq.conf` ein und starten RabbitMQ neu; sonst kommen `spBv1.0/...`-Topics als `spBv1/0/...` an. Auf einem Broker, der schon genutzt wird, lesen Sie vorher den [Hinweis zu AMQP-Routing-Keys](mqtt/sparkplug-b.md#rabbitmq-als-broker):

```ini
mqtt.sparkplug = true
```

## Mehrere Server

Sie können Attraccess mit mehreren MQTT-Brokern verbinden. Dies ist nützlich, wenn:

- Verschiedene Maschinen unterschiedliche Broker verwenden
- Sie separate Broker für Produktion und Tests haben
- Produktionsbereiche oder Labore separate Netzwerke verwenden

## Verbindungsstatus

Die Serverliste hat eine Spalte **Status**, und die Serverseite zeigt denselben Status neben dem Namen. Er aktualisiert sich etwa alle 5 Sekunden, solange die Seite sichtbar ist, und Sie können die Liste danach sortieren (Fehler zuerst).

| Status                 | Beschreibung                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Verbunden**          | Attraccess ist mit dem Broker verbunden                                                                                 |
| **Verbindet …**        | Attraccess versucht, eine Verbindung herzustellen oder wiederherzustellen. Die Liste zeigt, seit wann der Versuch läuft |
| **Fehler**             | Der letzte Versuch ist fehlgeschlagen. Die Fehlermeldung steht unter dem Status                                         |
| **Nicht in Benutzung** | Nichts abonniert den Server gerade, deshalb hält Attraccess keine Verbindung zu ihm. Das ist kein Problem               |
| **Unbekannt**          | Der Status konnte nicht geladen werden. Die nächste Aktualisierung versucht es erneut                                   |

Bei mehreren Attraccess-Instanzen gilt der schlechteste Status aller Instanzen.

Bleibt ein Broker 5 Minuten lang getrennt, erhalten die Benutzer mit der Berechtigung `resources.update` eine [Systemwarnung](settings/system-alerts.md), die auf den Server verlinkt. Sie schließt sich, wenn Attraccess sich wieder verbindet. Das Löschen eines Servers oder eine absichtliche Trennung löst keine Warnung aus.

## RabbitMQ aus Attraccess verwalten

Mit dem installierten **RabbitMQ-Plugin** zeigt die Seite jedes MQTT-Servers eine Karte **RabbitMQ**: mit den Bereichen des Brokers, wenn Attraccess eine RabbitMQ-Management-API erkennt, sonst mit dem Grund, **Erneut erkennen** und dem Management-Port. Die Bereiche, die nötigen RabbitMQ-Benutzer-Tags und Attraccess-Berechtigungen stehen unter [RabbitMQ](plugins/rabbitmq/overview.md).

## Fehlerbehebung

| Problem                          | Lösung                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| Verbindung abgelehnt             | Überprüfen Sie, ob Host und Port korrekt sind. Stellen Sie sicher, dass der Broker läuft        |
| Authentifizierung fehlgeschlagen | Überprüfen Sie Benutzername und Passwort                                                        |
| Zeitüberschreitung               | Stellen Sie sicher, dass der Broker vom Attraccess-Server aus erreichbar ist (Firewalls prüfen) |
| TLS-Fehler                       | Überprüfen Sie Ihre TLS-Konfiguration und Zertifikate                                           |

## Siehe auch

- [Überblick](mqtt/overview.md) -- Was ist MQTT?
- [Nachrichten-Explorer](mqtt/message-explorer.md) -- MQTT-Nachrichten live beobachten und senden
- [Beispiele](mqtt/examples.md) -- Praktische MQTT-Integrationsbeispiele
- [MQTT-Geräte](devices/mqtt-devices.md) -- Aus Topics Geräte machen
- [Flows & Automatisierung](flows/overview.md) -- Automatisierungs-Workflows erstellen
- [Umgebungsvariablen](installation/environment-variables.md) -- Serverkonfiguration
