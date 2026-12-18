# MQTT-Geräte

<!-- llms-description: So fügen Sie ein MQTT-Gerät hinzu: auf Ihren MQTT-Servern finden oder mit Zuständen, Ereignissen und Aktionen anlegen, mit Beispielen für Tasmota, Zigbee2MQTT und ESPHome. -->

Ein **MQTT-Gerät** ist jedes Gerät, das über einen Ihrer [MQTT-Server](mqtt/server-setup.md) spricht und in Attraccess ein [Gerät](devices/overview.md) wird: Sie sagen einmal, welche Topics es nutzt, was sich daraus lesen lässt und was es tun kann. Danach kann jeder Flow es verwenden, ohne Topics oder Passwörter im Flow. Für Geräte mit Web-Schnittstelle siehe [HTTP-Geräte](devices/http-devices.md).

Sie brauchen die Berechtigung **Ressourcen verwalten** (`resources.update`). [Verbinden Sie zuerst den MQTT-Server](mqtt/server-setup.md).

## Anfangen

Öffnen Sie **Geräte** → **Alle Geräte** und klicken Sie auf **Gerät hinzufügen**. Wählen Sie **MQTT-Gerät**; seine Seite (`/devices/new/mqtt`) öffnet sich.

1. **Auf Ihren MQTT-Servern gefunden** kommt zuerst. Attraccess durchsucht alle Ihre MQTT-Server auf einmal, und jedes gefundene Gerät nennt den Server, auf dem es gefunden wurde. Wählen Sie die gewünschten aus: siehe [Geräte suchen](#geräte-suchen).
2. Klicken Sie auf **Mein Gerät ist nicht dabei**, wenn Ihres nicht darunter ist. Wählen Sie dann **[Mit einer Vorlage anfangen](#vorlagen)** oder **Leer anfangen**. Nach dem MQTT-Server fragt Attraccess nur hier, und nicht, wenn Sie nur einen haben.

Ist das Gerät angelegt, öffnet sich seine [Seite](devices/overview.md#die-seite-eines-geräts).

## Das Formular

Das Formular hat sechs Karten: **Allgemein**, **MQTT-Server**, **Erreichbarkeit**, **Zustände**, **Ereignisse** und **Aktionen**. Ein neues Gerät tragen Sie darin auf der Seite zum Hinzufügen ein und speichern es mit **Gerät anlegen**. Ein bestehendes Gerät ändern Sie auf seiner Seite unter **Einstellungen**: Dort stehen dieselben Karten, zuerst **Allgemein** (Name, Art, Hersteller und Modell), mit einem gemeinsamen **Speichern**. Nicht gespeicherte Änderungen gehen beim Verlassen verloren, und Attraccess fragt vorher nach.

### Allgemein

| Feld                      | Bedeutung                                                         |
| ------------------------- | ----------------------------------------------------------------- |
| **Name**                  | Erscheint überall. Sie können ihn jederzeit ändern                |
| **Art**                   | Bestimmt das Symbol und welche Geräte zuerst vorgeschlagen werden |
| **Hersteller und Modell** | Freiwillig, nur für Sie                                           |

### MQTT-Server

Ein MQTT-Gerät nutzt genau einen Ihrer [MQTT-Server](mqtt/server-setup.md). Dessen Zugangsdaten sind beim Server gespeichert, das Gerät enthält also kein Passwort. Ein Gerät, das zwei Server nutzen müsste, sind zwei Geräte.

> [!WARNING]
> **Topics und Nachrichtentexte bleiben sichtbar** für alle, die Geräte oder Flows bearbeiten dürfen, und können in Flow-Logs stehen. Schreiben Sie keine Schlüssel oder Passwörter hinein, wo das Gerät einen anderen Weg zulässt.

#### Vorschläge aus Live-Nachrichten

Solange das Formular offen ist, empfängt es die Nachrichten des MQTT-Servers des Geräts und schlägt vor, was es dort sieht. Die Karte **MQTT-Server** zeigt **Nachrichten von … werden empfangen** und wie viele Topics gesehen wurden. **Pausieren** beendet den Empfang und behält die bisherigen Vorschläge. Auch solange der Browser-Tab im Hintergrund ist, pausiert das Formular.

- **Topic**-Felder listen die Topics, die auf dem Server gesehen wurden. Tippen Sie einen Teil des Topics, um die Liste einzugrenzen.
- **Wo der Wert steht** listet die Stellen in den JSON-Nachrichten des Topics, jeweils mit dem letzten Wert, zum Beispiel `ENERGY.Power — 12.4`.
- Felder für einen Text des Geräts (**Text, der „ein“ bedeutet** / **„aus“ bedeutet**, **Text des Geräts** einer Auswahl, **Wert** eines Ereignisses, **Text, wenn online** und **Text, wenn offline**) listen die Werte, die an dieser Stelle gesehen wurden.
- **Nachricht** einer Aktion zeigt die letzten Nachrichten auf ihrem Topic. Ein Klick übernimmt eine davon.

Sie können immer etwas anderes eingeben. Vorschläge kommen nur aus Nachrichten, die ankommen, während das Formular offen ist: Nachrichten, die der Server aufbewahrt (retained), erscheinen sofort, andere, wenn das Gerät das nächste Mal sendet. Aufbewahrte Nachrichten kommen nur mit einem neuen Abonnement: Empfängt ein anderes Formular oder der Nachrichten-Explorer denselben Server gerade oder bis vor etwa einer Minute (etwa vor einem Neuladen), kommen sie nicht noch einmal. Warten Sie dann eine Minute und öffnen Sie das Formular erneut. Der Empfang abonniert `#` wie der [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md), braucht dieselbe Berechtigung (`resources.update`) und wird im Audit-Log als Nachrichten-Abonnement vermerkt. Nichts davon wird gespeichert. Lehnt der Server ab oder empfangen zu viele gleichzeitig, zeigt die Karte **Vorschläge aus Live-Nachrichten sind gerade nicht verfügbar**; das Formular funktioniert wie bisher.

### Erreichbarkeit

| Feld                                          | Bedeutung                                                                                                                                                                                                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Das Gerät meldet selbst, ob es online ist** | Viele MQTT-Geräte senden „online“ und „offline“ auf einem eigenen Topic (Last Will). Tragen Sie das Topic und beide Texte ein. Das Gerät gilt dann als nicht erreichbar, wenn es das sagt, **und hat keine Werte, bis es gesagt hat, dass es online ist** |

### Zustände

Ein Zustand ist ein Wert, den Sie lesen können, zum Beispiel „Eingeschaltet“ oder „Leistung“.

| Feld                                                     | Bedeutung                                                                                                                                                                         |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**                                                | Das Topic, auf dem das Gerät den Wert meldet, ohne `+` oder `#`                                                                                                                   |
| **Wo der Wert steht**                                    | Bei JSON: die Stelle des Werts, zum Beispiel `ENERGY.Power` oder `sensors[0].value`. Ein Name mit Punkten steht in Klammern: `["power.total"]`. Leer: Der ganze Text ist der Wert |
| **Art des Werts**                                        | **Ein oder aus**, **Zahl**, **Einer von mehreren Auswahlwerten**, **Text**, **Datum und Uhrzeit**                                                                                 |
| **Text, der „ein“ / „aus“ bedeutet**                     | Nur, wenn das Gerät ungewöhnliche Wörter nutzt. `on`, `true` und `1` heißen ein, `off`, `false` und `0` heißen aus                                                                |
| **Einheit**, **Multiplizieren mit**                      | Die angezeigte Einheit und ein Faktor, zum Beispiel `0.001`, um aus W kW zu machen                                                                                                |
| **Zähler, der nur steigt, zum Beispiel ein Stromzähler** | Bei Zählern ankreuzen. Wird der Zähler zurückgesetzt, startet das dann keinen Flow                                                                                                |
| **Veraltet nach**                                        | Minuten ohne Nachricht, nach denen der Wert nicht mehr zählt. Leer: Der letzte Wert gilt, egal wie lange das Gerät schweigt. Setzen Sie es bei Messwerten                         |

**Jetzt auslesen** zeigt, was das Gerät gesendet hat, und den Wert, den Attraccess daraus nimmt. **Topic**, **Wo der Wert steht** und die Texte schlagen vor, was der MQTT-Server gesendet hat (siehe [Vorschläge aus Live-Nachrichten](#vorschläge-aus-live-nachrichten)).

### Ereignisse

Ein Ereignis ist etwas, das einmal passiert, zum Beispiel ein Tastendruck oder ein gescannter Code.

- **Topic**: Jede Nachricht darauf ist das Ereignis. `+` steht für genau eine Ebene, `#` für alles darunter. Überschneiden sich zwei Topics nur teilweise, etwa `plug/+/state` und `plug/a/+`, stellen manche Broker eine Nachricht doppelt zu, und das Ereignis tritt zweimal ein. Verwenden Sie ein weiter gefasstes Topic oder getrennte Topics.
- **Nur Nachrichten mit einem bestimmten Wert zählen**: zum Beispiel nur die, bei denen `action` den Wert `single` hat.
- **Nachrichten, die der MQTT-Server aufbewahrt hat, zählen auch**: standardmäßig aus. Ein Server kann die letzte Nachricht eines Topics aufbewahren (retain) und sie bei jeder Verbindung von Attraccess noch einmal senden. Eingeschaltet kann das Ereignis direkt nach einem Start von Attraccess passieren.

Ein Flow bekommt `data.topic` und `data.payload` der Nachricht. Text, der gültiges JSON ist, wird als JSON gelesen.

**30 Sekunden lauschen** zeigt die erste Nachricht, die zählt, und die, die nicht zählen. Die Felder schlagen Topics, Stellen und Werte vor, die auf dem Server gesehen wurden; bei einem Topic mit `+` oder `#` aus allen Topics, auf die es passt.

### Aktionen

Eine Aktion ist etwas, das das Gerät tun kann, zum Beispiel einschalten: eine MQTT-Nachricht, die Attraccess veröffentlicht.

| Feld                                                      | Bedeutung                                                                                                                                                                                                               |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**, **Nachricht**                                  | Was wohin gesendet wird                                                                                                                                                                                                 |
| **Der MQTT-Server bewahrt die Nachricht auf**             | Ob die Nachricht als „retained“ gesendet wird. Bei Befehlen meist **Nein**: Ein aufbewahrtes „ON“ würde das Gerät beim nächsten Verbinden wieder einschalten                                                            |
| **Das Gerät antwortet auf einem Topic**                   | Das Topic der Antwort und wie lange gewartet wird (Standard 10 Sekunden). Die Aktion gilt dann erst als erledigt, wenn eine Antwort kommt. Attraccess lauscht schon vor dem Senden und übergeht aufbewahrte Nachrichten |
| **Warten, bis das Gerät oder der Server geantwortet hat** | Standardmäßig an. Aus: Der Flow läuft sofort weiter, und ein Fehler steht nur im Log                                                                                                                                    |
| **Aufgeben nach (Sekunden)**                              | Bei neuen Aktionen 30. Leer: keine Grenze. Alles, was den Flow gestartet hat, wartet ebenso lange                                                                                                                       |

**Ausprobieren** fragt **… wirklich ausführen?** und **tut es dann wirklich**. Stellen Sie sicher, dass niemand gefährdet wird. Ein gespeichertes Gerät lässt sich auch in der **Übersicht** seiner Seite ausprobieren: siehe [Aktionen testen](devices/overview.md#die-seite-eines-geräts).

#### Wann eine Aktion als erledigt gilt

| Was passiert                                                | Im Flow                                                                                                   |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Ohne Antwort-Topic: Der Server hat die Nachricht angenommen | **Erledigt**. Das heißt nur, dass die Nachricht gesendet wurde, **nicht, dass das Gerät etwas getan hat** |
| Mit Antwort-Topic: Die Antwort kam                          | **Erledigt**. `data` enthält `topic` und `payload` der Antwort                                            |
| Mit Antwort-Topic: keine Antwort in der Zeit                | **Fehlgeschlagen**. Das Gerät kann gehandelt haben oder nicht                                             |
| Der Server ist nicht verbunden                              | **Fehlgeschlagen**. Es wurde nichts gesendet                                                              |

Eine Aktion wird nie von selbst wiederholt.

#### Eingaben

Mit **Eingaben** gibt ein Flow einer Aktion Werte mit, zum Beispiel eine Helligkeit oder einen Text. Fügen Sie eine Eingabe mit **Eingabe einfügen** ein; sie steht dann als `{{args.helligkeit}}` im Topic, im Pfad, in der Nachricht oder im Inhalt.

- Arten: Text, Zahl (mit Grenzen und Schritt), Ja oder nein, Einer von mehreren Auswahlwerten, Farbe (`#rrggbb`), Dauer in Sekunden.
- Eine Eingabe, die ausgefüllt werden muss, braucht im Flow einen Wert oder eine **Vorgabe**.
- Der Wert wird **so eingesetzt, wie er ist**. Setzen Sie in einer JSON-Nachricht die Anführungszeichen um einen Text selbst: `{"name": "{{args.name}}"}`.

### Schlüssel

Jeder Zustand, jedes Ereignis, jede Aktion und jede Eingabe hat unter **Weitere Einstellungen** einen **Schlüssel**. Flows finden sie über diesen Schlüssel, deshalb lässt er sich nach dem Speichern nicht mehr ändern. Den Namen können Sie jederzeit ändern.

## Vorlagen

Jede Vorlage fragt nach wenigen Dingen und öffnet dann das ausgefüllte Formular.

| Vorlage                      | Was Sie bekommen                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tasmota-Steckdose (MQTT)** | Online-Status, ein/aus, Leistung, Energiezähler, Spannung, Strom; einschalten, ausschalten, umschalten, Schaltzustand abfragen. Das Schalten wartet auf die Antwort der Steckdose |
| **Zigbee2MQTT-Steckdose**    | Ein/aus, Leistung, Energiezähler, Spannung, Strom; einschalten, ausschalten, umschalten                                                                                           |
| **Zigbee2MQTT-Sensor**       | Temperatur und Luftfeuchtigkeit, ein Kontakt, Bewegung oder erkanntes Wasser, jeweils mit Batterie                                                                                |
| **Schalter (MQTT)**          | Ein- und ausschalten mit zwei Texten auf einem Topic, dazu der Zustand, falls das Gerät ihn nennt                                                                                 |
| **ESPHome über MQTT**        | Online-Status, ein Schalter, ein Leistungs- und ein Energiesensor                                                                                                                 |

## Geräte suchen

Viele Geräte kündigen sich für Home Assistant an („MQTT Discovery“), und Attraccess versteht das auch.

1. Schalten Sie die Ankündigung im Gerät ein. In Zigbee2MQTT ist das die Home-Assistant-Integration. In ESPHome ist sie mit `mqtt:` standardmäßig an. In Tasmota ist es der Befehl `SetOption19 1`, falls Ihre Version ihn noch hat; sonst nehmen Sie die [Tasmota-Vorlage](#tasmota-steckdose).
2. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **MQTT-Gerät**. Attraccess durchsucht alle Ihre MQTT-Server auf einmal und zeigt **Auf Ihren MQTT-Servern gefunden** („Suche läuft… Das dauert ein paar Sekunden.“). Jedes Gerät nennt seinen Server (**auf** …). Server, die nicht durchsucht werden konnten, stehen mit dem Grund dabei.
3. Unter **Erweitert** können Sie das **Topic-Präfix** ändern. Lassen Sie `homeassistant`, wenn Sie es in den Geräten nicht geändert haben. **Erneut suchen** wiederholt die Suche.
4. Klicken Sie beim gewünschten Gerät auf **Hinzufügen**, prüfen Sie den Namen und bestätigen Sie mit **Gerät hinzufügen**. Schon hinzugefügte Geräte sind mit **Schon hinzugefügt als** markiert.

Das Ergebnis ist ein gewöhnliches MQTT-Gerät, das Sie ändern können. Späteren Änderungen der Ankündigung folgt Attraccess nicht: Fügen Sie das Gerät neu hinzu, wenn sich viel geändert hat.

**Unterstützt:** Schalter, Lichter (ein/aus und Helligkeit), Sensoren, Ein/Aus-Sensoren, Rollläden (öffnen, schließen, anhalten, Position), Schlösser, Zahlen, Auswahlen und Taster.

**Nicht unterstützt:** andere Arten von Entitäten, Werte, die Home Assistant mit einem längeren Template berechnet, Lichtfarben, Weißtöne und Effekte, die Neigung von Lamellen, Schlösser, die einen Code verlangen, Ein/Aus-Sensoren, die nach einer Zeit selbst zurückschalten, und Nachrichten, die kein Text sind. Meldet ein Gerät seinen Online-Status auf mehreren Topics, wird nur ein Teil übernommen. Die Liste zeigt, was fehlt und warum.

## Beispiele

### Tasmota-Steckdose

1. Öffnen Sie in Tasmota **Configuration** → **MQTT**. Tragen Sie Ihren MQTT-Server ein und notieren Sie das **Topic**, zum Beispiel `tasmota_1A2B3C`.
2. Wählen Sie in Attraccess **Gerät hinzufügen** → **MQTT-Gerät** → **Mein Gerät ist nicht dabei** → **Tasmota-Steckdose (MQTT)** und den MQTT-Server und tragen Sie das Topic ein. Klicken Sie auf **Weiter**, prüfen Sie den Namen und klicken Sie auf **Gerät anlegen**.
3. Auf der Seite des Geräts steht **Erreichbar** mit den Werten der Steckdose.

Die Vorlage nutzt die üblichen Topics von Tasmota:

| Topic                        | Wofür                                                              |
| ---------------------------- | ------------------------------------------------------------------ |
| `tele/tasmota_1A2B3C/LWT`    | Online-Status (`Online`, `Offline`)                                |
| `stat/tasmota_1A2B3C/POWER`  | Ein oder aus, und die Antwort auf einen Schaltbefehl               |
| `tele/tasmota_1A2B3C/SENSOR` | `ENERGY.Power`, `ENERGY.Total`, `ENERGY.Voltage`, `ENERGY.Current` |
| `cmnd/tasmota_1A2B3C/POWER`  | `ON`, `OFF`, `TOGGLE`                                              |

Haben Sie in Tasmota das **Full Topic** geändert, ändern Sie die Topics im Formular.

Tasmota sendet seine Messwerte nur alle fünf Minuten. Für Grenzen wie „Leistung über 100 W“ setzen Sie in Tasmota `PowerDelta`, damit es auch jede größere Änderung meldet. **Zum Abrechnen** lassen Sie Attraccess die Steckdose besser fragen, damit es den Zählerstand dieses Moments bekommt: Legen Sie für dieselbe Steckdose ein [HTTP-Gerät](devices/http-devices.md#beispiele) an, das `StatusSNS.ENERGY.Total` von `/cm?cmnd=Status%2010` liest.

### Zigbee2MQTT-Sensor

1. Wählen Sie **Gerät hinzufügen** → **MQTT-Gerät** → **Mein Gerät ist nicht dabei** → **Zigbee2MQTT-Sensor** und den MQTT-Server und tragen Sie den **„Friendly name“** ein, wie er in Zigbee2MQTT steht, zum Beispiel `tuer_werkstatt`.
2. Wählen Sie, was er misst, zum Beispiel **Tür- oder Fensterkontakt**.
3. Setzen Sie **„Availability“ ist in Zigbee2MQTT eingeschaltet** nur, wenn das stimmt. Dort ist sie standardmäßig aus, und dann würde das Gerät hier nie als online gelten.

Das Gerät liest `zigbee2mqtt/tuer_werkstatt`. Für einen Zigbee-Taster fügen Sie stattdessen ein Ereignis hinzu: Topic `zigbee2mqtt/taster_laser`, **Nur Nachrichten mit einem bestimmten Wert zählen**, Stelle `action`, Wert `single`.

### ESPHome

1. Geben Sie der Platine in ihrer ESPHome-Konfiguration einen Abschnitt `mqtt:` mit Ihrem MQTT-Server und einem `topic_prefix`, zum Beispiel `laser`.
2. Wählen Sie **Gerät hinzufügen** → **MQTT-Gerät** → **Mein Gerät ist nicht dabei** → **ESPHome über MQTT** und tragen Sie das Präfix und die Namen des Schalters und der Sensoren ein, wie sie im Topic stehen: `relay` bei `laser/switch/relay/state`.

Weitere Sensoren der Platine stehen unter `laser/sensor/<Name>/state`: Fügen Sie sie als weitere Zustände hinzu.

## Wann ein Gerät als nicht erreichbar gilt

| Situation                                                                      | Ergebnis                                                            |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Das Gerät sagt, dass es offline ist                                            | **Nicht erreichbar**. Keiner seiner MQTT-Werte zählt                |
| Das Gerät hat noch nicht gesagt, dass es online ist, oder noch nichts gesendet | **Unbekannt**. Es hat noch keine MQTT-Werte                         |
| Alle Werte sind älter als **Veraltet nach**                                    | **Veraltet**                                                        |
| Das Gerät hat nur Aktionen und keine Zustände                                  | **Unbekannt**: Attraccess hat nichts, woran es urteilen könnte      |
| Der MQTT-Server ist getrennt                                                   | Jeder Wert über diesen Server ist **Nicht verfügbar**               |
| Eine Antwort passt nicht, zum Beispiel ein Text statt einer Zahl               | Nur dieser Wert ist **Nicht verfügbar**. Er gilt nie als 0 oder aus |

Ist die Verbindung wieder da, sind die ersten Werte der neue Ausgangspunkt. Sie starten keinen Flow, außer ein Knoten soll [den aktuellen Wert nach einer Unterbrechung prüfen](flows/device-nodes.md#nach-einer-unterbrechung).

## Ändern und löschen

- Öffnen Sie das Gerät (⋮-Menü der Liste → **Bearbeiten**, oder seine Seite → **Einstellungen**), ändern Sie die Karten und klicken Sie auf **Speichern**.
- Änderungen gelten sofort für jeden Flow, der das Gerät verwendet. Es muss nichts neu gestartet werden, auch nicht nach einer Änderung am MQTT-Server.
- **Löschen** steht in der Kopfzeile der Geräteseite und im ⋮-Menü der Liste. Attraccess nennt vorher die Flows, die es verwenden.
- Ein MQTT-Server lässt sich nicht löschen, solange Geräte ihn verwenden. Attraccess nennt sie.
- Anlegen, Ändern, Umbenennen, Löschen und Ausprobieren eines Geräts stehen im [Audit-Protokoll](settings/audit-log.md), ohne Geheimnisse.

## Nach dem Update

Bisher waren HTTP- und MQTT-Geräte eine einzige Art von Gerät. Das Update ordnet jedes Gerät seiner Art zu: Ein Gerät, das nur MQTT nutzte, ist jetzt ein MQTT-Gerät. Ein Gerät, das mehrere MQTT-Server nutzte, wird je Server aufgeteilt, und eines, das HTTP und MQTT nutzte, in zwei Geräte mit den Namen `<Name> (HTTP)` und `<Name> (MQTT)` (bei mehreren Servern `<Name> (MQTT <Server>)`). Die Hälfte mit mehr Zuständen und Aktionen behält die ursprüngliche ID, bei Gleichstand die HTTP-Hälfte. Flows zeigen auf die Hälfte, die den Zustand, das Ereignis oder die Aktion hat, die sie verwenden. Ein Flow-Knoten, der nichts davon nennt, etwa ein Knoten für die Erreichbarkeit, bleibt bei dem Gerät, das die ID behalten hat. Die Liste **Geräte** zeigt einen Hinweis, der die aufgeteilten Geräte nennt und wie viele Flow-Knoten sich keiner Hälfte zuordnen ließen. Prüfen Sie diese Flows und klicken Sie dann auf **Verstanden**. Das Update lässt sich nicht rückgängig machen: Zum Zurückgehen stellen Sie Ihre Sicherung wieder her.

## Grenzen

| Was                                                     | Grenze                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Zustände, Ereignisse und Aktionen eines Geräts          | Je 500                                                                     |
| Eingaben einer Aktion                                   | 50                                                                         |
| Antworten auf MQTT-Aktionen mit demselben Antwort-Topic | Eine nach der anderen: Eine zweite Aktion wartet, bis die erste vorbei ist |

## Siehe auch

- [Geräte](devices/overview.md) -- Was ein Gerät ist, die Geräteseite
- [HTTP-Geräte](devices/http-devices.md) -- Geräte mit Web-Schnittstelle
- [Geräteknoten](flows/device-nodes.md) -- Das Gerät in Flows verwenden
- [MQTT-Server einrichten](mqtt/server-setup.md) -- Einen MQTT-Server verbinden
- [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md) -- Herausfinden, was ein Gerät sendet
