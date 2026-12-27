# MQTT-Geräte

<!-- llms-description: So fügen Sie ein MQTT-Gerät hinzu: auf Ihren MQTT-Servern finden, mit einer Vorlage (Tasmota, ESPHome) anfangen oder Zustände, Ereignisse und Aktionen selbst festlegen. -->

Ein **MQTT-Gerät** sendet und empfängt Nachrichten über einen Ihrer [MQTT-Server](mqtt/server-setup.md): Tasmota-Steckdosen, Zigbee-Sensoren hinter Zigbee2MQTT, ESPHome-Platinen und vieles mehr. MQTT ist neu für Sie? Lesen Sie zuerst, [was MQTT ist](mqtt/overview.md).

![Die Seite zum Hinzufügen eines MQTT-Geräts mit drei Geräten, die auf dem MQTT-Server gefunden wurden](../../_media/app/de/devices-mqtt-found.webp)

```mermaid
flowchart TD
  accTitle: Drei Wege zum MQTT-Gerät
  start([Gerät hinzufügen → MQTT-Gerät]) --> found{{Steht es unter<br/>Auf den MQTT-Servern gefunden?}}
  found -->|ja| add[Auf Hinzufügen klicken]
  found -->|nein| template{{Gibt es eine Vorlage?}}
  template -->|ja| fill[Topic oder Namen eintragen]
  template -->|nein| empty[Leer anfangen und<br/>selbst festlegen]
```

Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`) und einen [verbundenen MQTT-Server](mqtt/server-setup.md).

## Geräte suchen

Viele Geräte kündigen sich für Home Assistant an („MQTT Discovery“). Attraccess versteht diese Ankündigungen auch.

1. Schalten Sie die Ankündigung im Gerät ein:
   - **Zigbee2MQTT:** Schalten Sie die Home-Assistant-Integration ein.
   - **ESPHome:** Sie ist mit `mqtt:` standardmäßig an.
   - **Tasmota:** Führen Sie den Befehl `SetOption19 1` aus. Kennt Ihre Version ihn nicht mehr, nehmen Sie die [Vorlage](#tasmota-steckdose).
2. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **MQTT-Gerät**. Attraccess durchsucht einige Sekunden lang alle Ihre MQTT-Server.
3. Klicken Sie bei Ihrem Gerät auf **Hinzufügen**, prüfen Sie den Namen und bestätigen Sie mit **Gerät hinzufügen**.

Fehlt ein Gerät, klicken Sie auf **Erneut suchen**. Unter **Erweitert** können Sie das **Topic-Präfix** ändern; lassen Sie `homeassistant`, wenn Sie es in den Geräten nicht geändert haben. Die Liste nennt Server, die nicht durchsucht werden konnten, und Teile eines Geräts, die sich nicht übernehmen lassen.

> [!NOTE]
> **Mit RabbitMQ findet die Suche meist nichts.** Sie liest Ankündigungen, die der MQTT-Server aufbewahrt hat, und RabbitMQ gibt diese bei einer Suche nicht heraus. Starten Sie das Gerät neu, während die Suche läuft, oder nehmen Sie eine Vorlage. Mosquitto hat diese Einschränkung nicht.

Späteren Änderungen der Ankündigung folgt Attraccess nicht: Fügen Sie das Gerät neu hinzu, wenn sich viel geändert hat.

Gefundene Geräte zeigen ein [Bild](devices/overview.md#bilder-der-geräte), wenn Attraccess sie erkennt: das Logo von Zigbee2MQTT, Tasmota oder ESPHome.

## Vorlagen

Klicken Sie auf **Mein Gerät ist nicht dabei**. Wählen Sie die Vorlage und den MQTT-Server (danach fragt Attraccess nur, wenn Sie mehrere haben) und tragen Sie ein, wonach die Vorlage fragt. Klicken Sie auf **Weiter**, prüfen Sie den Namen und klicken Sie auf **Gerät anlegen**.

| Vorlage                      | Was Sie bekommen                                                           |
| ---------------------------- | -------------------------------------------------------------------------- |
| **Tasmota-Steckdose (MQTT)** | Ein/aus, Leistung, Energiezähler, Spannung, Strom, Online-Status; Schalten |
| **ESPHome über MQTT**        | Online-Status, ein Schalter, ein Leistungs- und ein Energiesensor          |
| **Schalter (MQTT)**          | Alles, was mit zwei Texten auf einem Topic schaltet                        |

### Tasmota-Steckdose

1. Öffnen Sie in Tasmota **Configuration** → **MQTT**, tragen Sie Ihren MQTT-Server ein und notieren Sie das **Topic**, zum Beispiel `tasmota_1A2B3C`.
2. Wählen Sie in Attraccess die Vorlage **Tasmota-Steckdose (MQTT)** und tragen Sie dieses Topic ein.

Haben Sie in Tasmota das **Full Topic** geändert, ändern Sie auch die Topics im Formular.

Tasmota sendet Messwerte nur alle fünf Minuten. Für Grenzen wie „Leistung über 100 W“ setzen Sie in Tasmota `PowerDelta`, damit es größere Änderungen sofort meldet. **Zum Abrechnen** fügen Sie dieselbe Steckdose als [HTTP-Gerät](devices/http-devices.md#beispiele) hinzu: Dann fragt Attraccess den Zählerstand im richtigen Moment ab.

### Zigbee2MQTT

Nutzen Sie das [Zigbee2MQTT-Plugin](plugins/zigbee2mqtt/overview.md): Es bietet die Geräte von Zigbee2MQTT an, ohne dass Sie Topics eintragen. Geräte, die Sie früher als MQTT-Geräte angelegt haben, funktionieren weiter, und Sie können sie [durch ihr Zigbee-Gerät ersetzen](plugins/zigbee2mqtt/overview.md#mqtt-geräte-ersetzen): Ihre Flows nutzen dann das Zigbee-Gerät.

### ESPHome

1. Geben Sie der Platine einen Abschnitt `mqtt:` mit Ihrem MQTT-Server und einem `topic_prefix`, zum Beispiel `laser`.
2. Wählen Sie **ESPHome über MQTT** und tragen Sie das Präfix und die Namen ein, wie sie im Topic stehen: `relay` bei `laser/switch/relay/state`.

Weitere Sensoren fügen Sie als weitere Zustände hinzu: `laser/sensor/<Name>/state`.

## Ein Gerät selbst festlegen

**Leer anfangen** öffnet das Formular. Ein bestehendes Gerät hat dieselben Karten auf seiner Seite unter **Einstellungen**. Änderungen gelten sofort für jeden Flow, der das Gerät verwendet.

> [!TIP]
> Solange das Formular offen ist, hört es am MQTT-Server mit und **schlägt Topics, Stellen und Werte vor**, die es dort sieht. Drücken Sie eine Taste am Gerät, und was es sendet, erscheint in den Listen. Bleibt eine Liste leer, warten Sie auf die nächste Nachricht des Geräts.

> [!WARNING]
> **Topics und Nachrichten bleiben sichtbar** für alle, die Geräte oder Flows bearbeiten dürfen, und können in Flow-Logs stehen. Schreiben Sie keine Passwörter hinein. Die Zugangsdaten des MQTT-Servers sind beim Server gespeichert und bleiben verborgen.

### Erreichbarkeit

Viele Geräte senden „online“ und „offline“ auf einem eigenen Topic. Setzen Sie **Das Gerät meldet selbst, ob es online ist** und tragen Sie das Topic und beide Texte ein. Das Gerät hat dann keine Werte, bis es gesagt hat, dass es online ist.

### Zustände

Ein Zustand ist ein Wert, den Sie lesen können, zum Beispiel „Leistung“.

| Feld                                                     | Bedeutung                                                                                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**                                                | Wo das Gerät den Wert meldet, ohne `+` oder `#`                                                                                                               |
| **Wo der Wert steht**                                    | Bei JSON die Stelle des Werts, zum Beispiel `ENERGY.Power` oder `sensors[0].value`; ein Name mit Punkten in Klammern: `["power.total"]`. Leer: der ganze Text |
| **Art des Werts**                                        | Ein oder aus, Zahl, einer von mehreren Auswahlwerten, Text oder Datum und Uhrzeit                                                                             |
| **Text, der „ein“ / „aus“ bedeutet**                     | Nur bei ungewöhnlichen Wörtern. `on`, `true`, `1` und `off`, `false`, `0` versteht Attraccess                                                                 |
| **Einheit**, **Multiplizieren mit**                      | Die angezeigte Einheit und ein Faktor: `0.001` macht aus W kW                                                                                                 |
| **Zähler, der nur steigt, zum Beispiel ein Stromzähler** | Bei Zählern ankreuzen. Wird der Zähler zurückgesetzt, startet das dann keinen Flow                                                                            |
| **Veraltet nach**                                        | Minuten ohne Nachricht, nach denen der Wert nicht mehr zählt. Setzen Sie es bei Messwerten. Leer: Der letzte Wert gilt für immer                              |

**Jetzt auslesen** zeigt, was das Gerät gesendet hat und was Attraccess daraus nimmt.

### Ereignisse

Ein Ereignis ist etwas, das einmal passiert, zum Beispiel ein Tastendruck.

- **Topic**: Jede Nachricht darauf ist das Ereignis. `+` steht für eine Ebene, `#` für alles darunter. Vermeiden Sie Topics, die sich überschneiden, etwa `plug/+/state` und `plug/a/+`: Das Ereignis kann dann zweimal eintreten.
- **Nur Nachrichten mit einem bestimmten Wert zählen**, zum Beispiel nur `action` = `single`.
- **Nachrichten, die der MQTT-Server aufbewahrt hat, zählen auch** ist standardmäßig aus. Eingeschaltet kann eine alte Nachricht beim Start von Attraccess einen Flow starten.

**30 Sekunden lauschen** zeigt, welche Nachricht zählt und welche nicht. Im Flow enthalten `data.topic` und `data.payload` die Nachricht.

### Aktionen

Eine Aktion ist eine Nachricht, die Attraccess sendet, zum Beispiel zum Einschalten.

| Feld                                                      | Bedeutung                                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Topic**, **Nachricht**                                  | Was wohin gesendet wird                                                                                |
| **Der MQTT-Server bewahrt die Nachricht auf**             | Meist **Nein**: Ein aufbewahrtes „ON“ würde das Gerät beim nächsten Verbinden wieder einschalten       |
| **Das Gerät antwortet auf einem Topic**                   | Die Aktion gilt dann erst als erledigt, wenn die Antwort rechtzeitig kommt (standardmäßig 10 Sekunden) |
| **Warten, bis das Gerät oder der Server geantwortet hat** | Standardmäßig an. Aus: Der Flow läuft sofort weiter, und ein Fehler steht nur im Log                   |
| **Aufgeben nach (Sekunden)**                              | Bei neuen Aktionen 30. Alles, was den Flow gestartet hat, wartet ebenso lange. Leer: keine Grenze      |

> [!WARNING]
> Ohne Antwort-Topic heißt „erledigt“ nur, dass die Nachricht gesendet wurde, **nicht, dass das Gerät etwas getan hat**. Ein Flow wiederholt eine Aktion nie von selbst; nur [nach einer Unterbrechung](devices/overview.md#nach-einer-unterbrechung) stellt Attraccess wieder her, was die Aktion zuletzt eingestellt hat, wenn sie [einen Zustand setzt](#setzt-zustand).

**Ausprobieren** führt die Aktion wirklich aus. Stellen Sie sicher, dass niemand gefährdet ist.

#### Eingaben

Mit **Eingaben** gibt ein Flow einer Aktion einen Wert mit, zum Beispiel eine Helligkeit. **Eingabe einfügen** setzt sie als `{{args.helligkeit}}` in das Topic oder die Nachricht. Der Wert wird so eingesetzt, wie er ist: Schreiben Sie in JSON die Anführungszeichen um einen Text selbst, `{"name": "{{args.name}}"}`. Eine Eingabe, die ausgefüllt werden muss, braucht im Flow einen Wert oder eine **Vorgabe**.

#### Setzt Zustand

Unter **Setzt Zustand** legen Sie fest, in welchem dauerhaften Zustand eine Aktion das Gerät zurücklässt, zum Beispiel _ein_ oder die Helligkeit aus einer Eingabe. Attraccess kann ihn dann [nach einer Unterbrechung wiederherstellen](devices/overview.md#nach-einer-unterbrechung). Fügen Sie keinen Zustand hinzu, wenn etwas nie von selbst passieren darf: Öffnen, Entriegeln, Umschalten, ein Impuls oder ein Relais, das sich selbst wieder ausschaltet, zum Beispiel für einen Türöffner.

Vorlagen und die Gerätesuche füllen es für Schalter und Lampen aus. Zwei Aktionen mit genau den Schlüsseln `on` und `off` gelten von selbst als Ein und Aus: Attraccess stellt sie wieder her, auch wenn Sie hier nichts eintragen. Ändern können Sie das für jedes Gerät unter [**Nach einer Unterbrechung**](devices/overview.md#nach-einer-unterbrechung). Bei allen anderen Aktionen wird nichts wiederhergestellt, bis Sie einen Zustand hinzufügen.

### Schlüssel

Flows finden Zustände, Ereignisse, Aktionen und Eingaben über ihren **Schlüssel** (unter **Weitere Einstellungen**). Er lässt sich nach dem Speichern nicht mehr ändern, der Name schon.

## Wann ein Gerät als nicht erreichbar gilt

| Situation                                                | Anzeige                                        |
| -------------------------------------------------------- | ---------------------------------------------- |
| Das Gerät sagt, dass es offline ist                      | **Nicht erreichbar**                           |
| Es hat noch nichts gesendet                              | **Unbekannt**                                  |
| Alle Werte sind älter als **Veraltet nach**              | **Veraltet**                                   |
| Es hat nur Aktionen und keine Zustände                   | **Unbekannt**                                  |
| Der MQTT-Server ist getrennt                             | Seine Werte sind **Nicht verfügbar**           |
| Ein Wert passt nicht, zum Beispiel Text statt einer Zahl | Nur dieser Wert ist **Nicht verfügbar**, nie 0 |

Ist die Verbindung wieder da, starten die ersten Werte keinen Flow, außer ein Knoten soll [den aktuellen Wert nach einer Unterbrechung prüfen](flows/device-nodes.md#nach-einer-unterbrechung).

Ein Gerät ohne Topic für die **Erreichbarkeit** sagt nicht, dass es weg war. Was Flows eingestellt haben, wird dann nur wiederhergestellt, wenn der MQTT-Server oder Attraccess weg war oder seine Werte **Veraltet** waren.

## Grenzen

- Ein Gerät nutzt einen MQTT-Server. Ein Gerät an zwei Servern sind zwei Geräte.
- Je Gerät bis zu 500 Zustände, 500 Ereignisse und 500 Aktionen, je Aktion bis zu 50 Eingaben.
- Aktionen mit demselben Antwort-Topic laufen nacheinander.
- Die Suche übernimmt Schalter, Lichter (ein/aus und Helligkeit), Sensoren, Rollläden, Schlösser, Zahlen, Auswahlen und Taster. Nicht übernommen werden Lichtfarben, die Neigung von Lamellen, Schlösser, die einen Code verlangen, und Werte, die Home Assistant mit einem längeren Template berechnet.
