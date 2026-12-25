# MQTT-Server einrichten

<!-- llms-description: So verbinden Sie Attraccess mit einem MQTT-Server und testen die Verbindung, was der Status bedeutet und wie Sie Mosquitto betreiben oder RabbitMQ nutzen. -->

Verbinden Sie Attraccess einmal mit Ihrem MQTT-Server, danach fügen Sie beliebig viele [MQTT-Geräte](devices/mqtt-devices.md) hinzu. MQTT ist neu für Sie? Lesen Sie zuerst, [was MQTT ist](mqtt/overview.md). Noch kein MQTT-Server? [Starten Sie Mosquitto](#mosquitto-mit-docker).

Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`).

## MQTT-Server hinzufügen

![Der erste Schritt des Assistenten mit Name, Host und Port des MQTT-Servers](../../_media/app/de/mqtt-server-new.webp)

1. Öffnen Sie **Geräte** → **MQTT-Server** und klicken Sie auf **Neuen Server hinzufügen**.
2. **Adresse**: Tragen Sie Name, Host und Port ein. Der Port ist meist `1883`, oder `8883` mit **TLS/SSL verwenden**, der verschlüsselten Verbindung.
3. **Anmeldung**: Tragen Sie Benutzername und Passwort ein, falls der Server sie verlangt.
4. **Testen & speichern**: Attraccess testet die Verbindung sofort. Klicken Sie auf **Speichern**. Ist der Test fehlgeschlagen, geht auch **Trotzdem speichern**, zum Beispiel wenn der Server noch nicht läuft.

Der Server allein tut noch nichts. [Fügen Sie als Nächstes ein MQTT-Gerät hinzu](devices/mqtt-devices.md).

Lässt Ihr MQTT-Server nur bestimmte Client-IDs zu? Dann [wählen Sie die Client-ID](#client-id) selbst.

## Verbindung testen

**Verbindung testen** prüft, was im Formular steht, gespeichert oder nicht. Der Test ändert nichts und stört die laufende Verbindung nicht.

```mermaid
flowchart LR
  accTitle: Was der Verbindungstest nacheinander prüft
  dns[DNS<br/>Ist der Name bekannt?] --> tcp[TCP<br/>Antwortet der Port?]
  tcp --> tls[TLS<br/>Ist das Zertifikat gültig?]
  tls --> login[Anmeldung<br/>Stimmt das Passwort?]
```

Der fehlgeschlagene Schritt sagt Ihnen, wo Sie suchen müssen:

| Schritt       | Was Sie prüfen                                                                    |
| ------------- | --------------------------------------------------------------------------------- |
| **DNS**       | Ist der Hostname richtig geschrieben? Versuchen Sie die IP-Adresse                |
| **TCP**       | Läuft der MQTT-Server, stimmt der Port, und blockiert keine Firewall?             |
| **TLS**       | Das Zertifikat. Nutzt der Server kein TLS, schalten Sie **TLS/SSL verwenden** aus |
| **Anmeldung** | Benutzername und Passwort, und ob der Server nur bestimmte Client-IDs zulässt     |

Haben Sie die Adresse oder die TLS-Einstellungen geändert, geben Sie zum Testen das Passwort neu ein: Das gespeicherte wird nie an eine andere Adresse gesendet. Ein Server, der nur bestimmte Client-IDs zulässt, kann den Test ablehnen, obwohl die Verbindung funktioniert: Der Test verwendet die [Client-ID](#client-id) dieses Attraccess-Servers plus `-test-` und einen Zufallsteil.

## Verbindungsstatus

| Status                 | Bedeutung                                                                         |
| ---------------------- | --------------------------------------------------------------------------------- |
| **Verbunden**          | Alles in Ordnung                                                                  |
| **Verbindet …**        | Attraccess versucht, sich zu verbinden                                            |
| **Fehler**             | Der letzte Versuch ist fehlgeschlagen. Der Grund steht darunter                   |
| **Nicht in Benutzung** | Nichts nutzt diesen Server gerade, deshalb gibt es keine Verbindung. Kein Problem |
| **Unbekannt**          | Der Status konnte nicht geladen werden. Attraccess versucht es von selbst erneut  |

Bricht die Verbindung ab, verbindet sich Attraccess von selbst wieder. Das gilt auch, wenn der Server die Anmeldung ablehnt, zum Beispiel während er neu startet: Attraccess versucht es nach 5, 10, 20 und 40 Sekunden erneut, danach jede Minute, und der Status bleibt **Fehler** mit dem Grund, bis der Server annimmt. Zugangsdaten, die Sie hier korrigieren, gelten sofort. Sendet Attraccess nur an diesen Server und schlägt die erste Verbindung fehl, gibt es nach 10 Sekunden auf und verbindet sich für die nächste Nachricht erneut; der Status ist dann **Nicht in Benutzung**.

Bleibt ein Server 5 Minuten lang getrennt, erhalten alle mit **Ressourcen bearbeiten** eine [Systemwarnung](settings/system-alerts.md).

## Einen Server ändern oder löschen

Wählen Sie den Server in der Liste. Seine Seite hat dieselben Einstellungen und dazu den [SCADA-Feed](mqtt/sparkplug-b.md), den [Nachrichten-Explorer](mqtt/message-explorer.md) und, mit dem Plugin, [RabbitMQ](plugins/rabbitmq/overview.md).

- **Passwort**: Ein gespeichertes Passwort wird nie angezeigt. Lassen Sie das Feld leer, um es zu behalten, oder setzen Sie **Gespeichertes Passwort löschen**, um es zu entfernen.
- **Erweitert**: die [Client-ID](#client-id) und die Vorgaben für QoS (wie sorgfältig eine Nachricht zugestellt wird) und Retain. Lassen Sie QoS und Retain, wie sie sind, außer Ihr Gerät verlangt etwas anderes.
- **Löschen** wird abgelehnt, solange Geräte den Server verwenden. Attraccess nennt sie.

Mit TLS können Sie ein eigenes CA-Zertifikat und einen Zertifikats-Hostnamen angeben. Überspringen Sie die Zertifikatsprüfung nur in einem Netzwerk, dem Sie vertrauen: Die Verbindung kann dann jemand dazwischen mitlesen.

## Client-ID

Jede Verbindung hat eine Client-ID, eine Art Namen. Ein MQTT-Server lässt jede ID nur einmal zu und wirft die ältere Verbindung hinaus. Darum kümmert sich Attraccess: Zuerst verwendet es eine zufällige ID, Sie müssen also nichts tun.

Wählen Sie die ID nur selbst, wenn Ihr MQTT-Server nur bestimmte zulässt. Die Auswahl steht unter **Erweitert**, beim Hinzufügen im Schritt **Anmeldung**. „Server“ heißt hier ein laufendes Attraccess, auch API-Instanz genannt, wenn Sie mehrere nebeneinander betreiben:

| Option                         | Client-ID                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| **Automatisch**                | Eine zufällige, bei jedem Start eine neue, zum Beispiel `attraccess-3f9c1a7b2e04`                                                 |
| **Gleiche ID für alle Server** | Genau das, was Sie eingeben. Es kann immer nur ein Server verbunden sein                                                          |
| **Eigene ID für jeden Server** | Was Sie je Servername eintragen. Die gerade laufenden Server werden vorgeschlagen. Ein Server ohne Eintrag bekommt eine zufällige |
| **ID plus Servername**         | Was Sie eingeben, mit dem Servernamen davor oder dahinter, zum Beispiel `werkstatt-api-1`. Sie sehen eine Vorschau                |

Der Servername ist [`ATTRACCESS_INSTANCE_NAME`](installation/environment-variables.md#sitzungen-und-mehrere-instanzen), ohne diese Variable Hostname und Port. Setzen Sie ihn für die letzten beiden Optionen auf jedem Server: Die Namen müssen sich unterscheiden und nach einem Neustart gleich bleiben.

> [!WARNING]
> Tragen Sie dieselbe ID nie zweimal für einen MQTT-Server ein, zum Beispiel in einem zweiten Attraccess. Beide verbinden und trennen sich dann abwechselnd.

## Welcher MQTT-Server?

| Server        | Gut für                                                                                |
| ------------- | -------------------------------------------------------------------------------------- |
| **Mosquitto** | Die meisten Werkstätten: klein, kostenlos, und alles in Attraccess funktioniert damit  |
| **RabbitMQ**  | Alle, die es schon betreiben. [Manches funktioniert anders](#rabbitmq-mit-mqtt-plugin) |
| **HiveMQ**    | Große Unternehmen                                                                      |

### Mosquitto mit Docker

1. Legen Sie die Datei `mosquitto/mosquitto.conf` an:

   ```ini
   listener 1883
   password_file /mosquitto/config/passwords
   persistence true
   persistence_location /mosquitto/data/
   ```

2. Ergänzen Sie Mosquitto in Ihrer `docker-compose.yml`, zum Beispiel in der von Attraccess:

   ```yaml
   services:
     mosquitto:
       image: eclipse-mosquitto:2
       restart: unless-stopped
       ports:
         - '1883:1883'
       volumes:
         - ./mosquitto:/mosquitto/config
         - mosquitto-data:/mosquitto/data

   volumes:
     mosquitto-data:
   ```

3. Legen Sie einen Benutzer mit einem Passwort Ihrer Wahl an und starten Sie Mosquitto:

   ```bash
   docker compose run --rm mosquitto mosquitto_passwd -c -b /mosquitto/config/passwords attraccess <Passwort>
   docker compose up -d mosquitto
   ```

4. Tragen Sie in Attraccess die IP-Adresse des Rechners als Host ein, Port `1883` und diesen Benutzer. In derselben `docker-compose.yml` heißt der Host `mosquitto`.

### RabbitMQ mit MQTT-Plugin

Schalten Sie MQTT in RabbitMQ ein. Danach nimmt es Verbindungen auf Port `1883` an:

```bash
rabbitmq-plugins enable rabbitmq_mqtt
```

> [!WARNING]
> **RabbitMQ gibt aufbewahrte (retained) Nachrichten nur für ein genaues Topic heraus, nicht für eine Suche mit `+` oder `#`.** Deshalb findet [Geräte suchen](devices/mqtt-devices.md#geräte-suchen) meist nichts, und der Nachrichten-Explorer und die Vorschläge im Geräteformular zeigen nur Nachrichten, die ab jetzt ankommen. Fügen Sie Geräte stattdessen mit einer [Vorlage](devices/mqtt-devices.md#vorlagen) hinzu. Hinzugefügte Geräte funktionieren ganz normal.

Für den [SCADA-Feed](mqtt/sparkplug-b.md#rabbitmq-als-broker) setzen Sie zusätzlich `mqtt.sparkplug = true` in `rabbitmq.conf`. Auf einem RabbitMQ, das schon genutzt wird, lesen Sie vorher den Hinweis dort.
