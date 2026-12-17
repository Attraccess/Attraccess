# Eigene Geräte (HTTP und MQTT)

<!-- llms-description: So legen Sie ein eigenes HTTP- oder MQTT-Gerät mit Zuständen, Ereignissen und Aktionen an, testen es und finden Geräte, mit Beispielen für Tasmota, Zigbee2MQTT, ESPHome und HTTP. -->

Jedes Gerät mit HTTP- oder MQTT-Schnittstelle kann ein [Gerät](devices/overview.md) in Attraccess werden: Sie sagen einmal, wie es erreicht wird, was sich daraus lesen lässt und was es tun kann. Danach kann jeder Flow es verwenden, ohne Topics, Adressen oder Passwörter im Flow.

Sie brauchen die Berechtigung **Ressourcen verwalten** (`resources.update`).

## Anfangen

Öffnen Sie **Geräte** → **Alle Geräte** und klicken Sie auf **Neues Gerät**. Es gibt drei Wege:

| Weg                                         | Wann                                                                                                                   |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **[Mit einer Vorlage anfangen](#vorlagen)** | Sie haben ein verbreitetes Gerät, zum Beispiel eine Tasmota-Steckdose. Die Vorlage trägt alles ein; ändern Sie es frei |
| **[Geräte suchen](#geräte-suchen)**         | Das Gerät kündigt sich auf einem MQTT-Server für Home Assistant an, wie es Zigbee2MQTT und ESPHome können              |
| **Leer anfangen**                           | Alles andere                                                                                                           |

Für MQTT [verbinden Sie zuerst den MQTT-Server](mqtt/server-setup.md).

## Das Formular

### Gerät

| Feld                                          | Bedeutung                                                                                                                                                                                                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**                                      | Erscheint überall. Sie können ihn jederzeit ändern                                                                                                                                                                                                        |
| **Art**                                       | Bestimmt das Symbol und welche Geräte zuerst vorgeschlagen werden                                                                                                                                                                                         |
| **Hersteller und Modell**                     | Freiwillig, nur für Sie                                                                                                                                                                                                                                   |
| **Das Gerät meldet selbst, ob es online ist** | Viele MQTT-Geräte senden „online“ und „offline“ auf einem eigenen Topic (Last Will). Tragen Sie das Topic und beide Texte ein. Das Gerät gilt dann als nicht erreichbar, wenn es das sagt, **und hat keine Werte, bis es gesagt hat, dass es online ist** |

### Verbindungen

Eine Verbindung sagt, wie das Gerät erreicht wird. Die meisten Geräte brauchen eine. Ein Gerät kann auch mehrere haben, zum Beispiel MQTT für seine Werte und HTTP für eine Aktion.

- **MQTT-Server hinzufügen**: Wählen Sie einen Ihrer [MQTT-Server](mqtt/server-setup.md). Dessen Zugangsdaten sind beim Server gespeichert.
- **HTTP-Adresse hinzufügen**: die **Adresse** des Geräts, zum Beispiel `http://192.168.1.20`. Zustände und Aktionen ergänzen ihren eigenen Pfad. **Anmeldung** ist **Keine**, **Benutzername und Passwort** oder **Zugriffstoken** (gesendet als `Authorization: Bearer …`). Unter **Weitere Einstellungen** können Sie **Header** hinzufügen; setzen Sie **Geheim** bei einem Header, der einen Schlüssel enthält.

**Verbindung testen** prüft eine Adresse. Jede Antwort heißt, dass die Verbindung funktioniert, außer HTTP 401 und 403 (die Anmeldung ist falsch).

#### Vorschläge aus Live-Nachrichten

Solange das Formular offen ist, empfängt es die Nachrichten jedes MQTT-Servers seiner Verbindungen und schlägt vor, was es dort sieht. Jede MQTT-Verbindung zeigt **Nachrichten von … werden empfangen** und wie viele Topics gesehen wurden. **Pausieren** beendet den Empfang und behält die bisherigen Vorschläge. Auch solange der Browser-Tab im Hintergrund ist, pausiert das Formular.

- **Topic**-Felder listen die Topics, die auf dem Server ihrer Verbindung gesehen wurden. Tippen Sie einen Teil des Topics, um die Liste einzugrenzen.
- **Wo der Wert steht** listet die Stellen in den JSON-Nachrichten des Topics, jeweils mit dem letzten Wert, zum Beispiel `ENERGY.Power — 12.4`.
- Felder für einen Text des Geräts (**Text, der „ein“ bedeutet** / **„aus“ bedeutet**, **Text des Geräts** einer Auswahl, **Wert** eines Ereignisses, **Text, wenn online** und **Text, wenn offline**) listen die Werte, die an dieser Stelle gesehen wurden.
- **Nachricht** einer Aktion zeigt die letzten Nachrichten auf ihrem Topic. Ein Klick übernimmt eine davon.

Sie können immer etwas anderes eingeben. Vorschläge kommen nur aus Nachrichten, die ankommen, während das Formular offen ist: Nachrichten, die der Server aufbewahrt (retained), erscheinen sofort, andere, wenn das Gerät das nächste Mal sendet. Aufbewahrte Nachrichten kommen nur mit einem neuen Abonnement: Empfängt ein anderes Formular oder der Nachrichten-Explorer denselben Server gerade oder bis vor etwa einer Minute (etwa vor einem Neuladen), kommen sie nicht noch einmal. Warten Sie dann eine Minute und öffnen Sie das Formular erneut. Der Empfang abonniert `#` wie der [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md), braucht dieselbe Berechtigung (`resources.update`) und wird im Audit-Log als Nachrichten-Abonnement vermerkt. Nichts davon wird gespeichert. Lehnt der Server ab oder empfangen zu viele gleichzeitig, zeigt die Verbindung **Vorschläge aus Live-Nachrichten sind gerade nicht verfügbar**; das Formular funktioniert wie bisher.

#### Was geheim bleibt

Passwörter, Zugriffstoken und als geheim markierte Header werden verschlüsselt gespeichert. Attraccess zeigt, exportiert und protokolliert sie nie wieder: Das Formular sagt nur **Gespeichert. Der Wert wird nie angezeigt.** Zum Ändern klicken Sie auf **Ersetzen**.

- Ändern Sie den Server in einer Adresse, geben Sie die Anmeldung neu ein. So wird ein gespeichertes Passwort nie an einen anderen Server gesendet.
- Eine Anmeldung gehört zu ihrer Verbindung. Sie wird nicht an andere Adressen gesendet und auch nicht an einen anderen Server, auf den ein Gerät weiterleitet.
- Eine Adresse wie `http://benutzer:passwort@geraet` wird abgelehnt. Verwenden Sie stattdessen **Anmeldung**.

> [!WARNING]
> Nur die Anmeldung und geheime Header sind geheim. **Alles andere bleibt sichtbar** für alle, die Geräte oder Flows bearbeiten dürfen: Pfade, **Anfrageparameter** wie `?apikey=…`, Topics und Nachrichtentexte. Sie können auch in Flow-Logs stehen. Verwenden Sie für Schlüssel eine Anmeldung oder einen geheimen Header, wo immer das Gerät es zulässt.

### Zustände

Ein Zustand ist ein Wert, den Sie lesen können, zum Beispiel „Eingeschaltet“ oder „Leistung“.

| Feld                                                     | Bedeutung                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Verbindung**                                           | MQTT-Server: Das Gerät sendet den Wert von selbst. HTTP-Adresse: Attraccess fragt danach                                                                                                                                                                              |
| **Topic** (MQTT)                                         | Das Topic, auf dem das Gerät den Wert meldet, ohne `+` oder `#`                                                                                                                                                                                                       |
| **Methode**, **Pfad** (HTTP)                             | Die Anfrage, deren Antwort den Wert enthält                                                                                                                                                                                                                           |
| **Wo der Wert steht**                                    | Bei JSON: die Stelle des Werts, zum Beispiel `ENERGY.Power` oder `sensors[0].value`. Ein Name mit Punkten steht in Klammern: `["power.total"]`. Leer: Der ganze Text ist der Wert                                                                                     |
| **Art des Werts**                                        | **Ein oder aus**, **Zahl**, **Einer von mehreren Auswahlwerten**, **Text**, **Datum und Uhrzeit**                                                                                                                                                                     |
| **Text, der „ein“ / „aus“ bedeutet**                     | Nur, wenn das Gerät ungewöhnliche Wörter nutzt. `on`, `true` und `1` heißen ein, `off`, `false` und `0` heißen aus                                                                                                                                                    |
| **Einheit**, **Multiplizieren mit**                      | Die angezeigte Einheit und ein Faktor, zum Beispiel `0.001`, um aus W kW zu machen                                                                                                                                                                                    |
| **Zähler, der nur steigt, zum Beispiel ein Stromzähler** | Bei Zählern ankreuzen. Wird der Zähler zurückgesetzt, startet das dann keinen Flow                                                                                                                                                                                    |
| **Abfragen alle (Sekunden)** (HTTP)                      | Standard 30, mindestens 5. Attraccess fragt nur, solange ein Flow den Zustand beobachtet oder ihn jemand ansieht. Ein Flow mit **Geräteerreichbarkeit geändert** lässt einen Zustand je Verbindung abfragen. Zustände mit derselben Anfrage werden zusammen abgefragt |
| **Veraltet nach** (MQTT)                                 | Minuten ohne Nachricht, nach denen der Wert nicht mehr zählt. Leer: Der letzte Wert gilt, egal wie lange das Gerät schweigt. Setzen Sie es bei Messwerten                                                                                                             |

**Jetzt auslesen** zeigt die Antwort des Geräts und den Wert, den Attraccess daraus nimmt. **Topic**, **Wo der Wert steht** und die Texte schlagen vor, was der MQTT-Server gesendet hat (siehe [Vorschläge aus Live-Nachrichten](#vorschläge-aus-live-nachrichten)).

### Ereignisse

Ein Ereignis ist etwas, das einmal passiert, zum Beispiel ein Tastendruck oder ein gescannter Code. Ereignisse brauchen einen MQTT-Server.

- **Topic**: Jede Nachricht darauf ist das Ereignis. `+` steht für genau eine Ebene, `#` für alles darunter. Überschneiden sich zwei Topics nur teilweise, etwa `plug/+/state` und `plug/a/+`, stellen manche Broker eine Nachricht doppelt zu, und das Ereignis tritt zweimal ein. Verwenden Sie ein weiter gefasstes Topic oder getrennte Topics.
- **Nur Nachrichten mit einem bestimmten Wert zählen**: zum Beispiel nur die, bei denen `action` den Wert `single` hat.
- **Nachrichten, die der MQTT-Server aufbewahrt hat, zählen auch**: standardmäßig aus. Ein Server kann die letzte Nachricht eines Topics aufbewahren (retain) und sie bei jeder Verbindung von Attraccess noch einmal senden. Eingeschaltet kann das Ereignis direkt nach einem Start von Attraccess passieren.

Ein Flow bekommt `data.topic` und `data.payload` der Nachricht. Text, der gültiges JSON ist, wird als JSON gelesen.

**30 Sekunden lauschen** zeigt die erste Nachricht, die zählt, und die, die nicht zählen. Die Felder schlagen Topics, Stellen und Werte vor, die auf dem Server gesehen wurden; bei einem Topic mit `+` oder `#` aus allen Topics, auf die es passt.

### Aktionen

Eine Aktion ist etwas, das das Gerät tun kann, zum Beispiel einschalten: eine MQTT-Nachricht oder eine HTTP-Anfrage.

| Feld                                                        | Bedeutung                                                                                                                                                                                                               |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**, **Nachricht** (MQTT)                             | Was wohin gesendet wird                                                                                                                                                                                                 |
| **Der MQTT-Server bewahrt die Nachricht auf**               | Ob die Nachricht als „retained“ gesendet wird. Bei Befehlen meist **Nein**: Ein aufbewahrtes „ON“ würde das Gerät beim nächsten Verbinden wieder einschalten                                                            |
| **Das Gerät antwortet auf einem Topic**                     | Das Topic der Antwort und wie lange gewartet wird (Standard 10 Sekunden). Die Aktion gilt dann erst als erledigt, wenn eine Antwort kommt. Attraccess lauscht schon vor dem Senden und übergeht aufbewahrte Nachrichten |
| **Methode**, **Pfad**, **Inhalt, der gesendet wird** (HTTP) | Die Anfrage. `Content-Type: application/json` ist ein Header, den Sie selbst hinzufügen, wenn das Gerät ihn braucht                                                                                                     |
| **Warten, bis das Gerät oder der Server geantwortet hat**   | Standardmäßig an. Aus: Der Flow läuft sofort weiter, und ein Fehler steht nur im Log                                                                                                                                    |
| **Aufgeben nach (Sekunden)**                                | Bei neuen Aktionen 30. Leer: keine Grenze. Alles, was den Flow gestartet hat, wartet ebenso lange                                                                                                                       |

**Ausprobieren** fragt **… wirklich ausführen?** und **tut es dann wirklich**. Stellen Sie sicher, dass niemand gefährdet wird.

#### Wann eine Aktion als erledigt gilt

| Was passiert                                                     | Im Flow                                                                                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| HTTP: eine Antwort mit einem Status von 200 bis 299              | **Erledigt**. `data` ist die Antwort                                                                      |
| HTTP: jeder andere Status, zum Beispiel 404 oder 500             | **Fehlgeschlagen**, mit dem Status als Grund. `data` ist `null`                                           |
| HTTP: keine Antwort in der Zeit, oder die Verbindung brach ab    | **Fehlgeschlagen**. Das Gerät kann gehandelt haben oder nicht                                             |
| HTTP: Das Gerät ist nicht erreichbar                             | **Fehlgeschlagen**. Es wurde nichts gesendet                                                              |
| MQTT ohne Antwort-Topic: Der Server hat die Nachricht angenommen | **Erledigt**. Das heißt nur, dass die Nachricht gesendet wurde, **nicht, dass das Gerät etwas getan hat** |
| MQTT mit Antwort-Topic: Die Antwort kam                          | **Erledigt**. `data` enthält `topic` und `payload` der Antwort                                            |
| MQTT mit Antwort-Topic: keine Antwort in der Zeit                | **Fehlgeschlagen**. Das Gerät kann gehandelt haben oder nicht                                             |
| MQTT: Der Server ist nicht verbunden                             | **Fehlgeschlagen**. Es wurde nichts gesendet                                                              |

Eine Aktion wird nie von selbst wiederholt.

#### Eingaben

Mit **Eingaben** gibt ein Flow einer Aktion Werte mit, zum Beispiel eine Helligkeit oder einen Text. Fügen Sie eine Eingabe mit **Eingabe einfügen** ein; sie steht dann als `{{args.helligkeit}}` im Topic, im Pfad, in der Nachricht oder im Inhalt.

- Arten: Text, Zahl (mit Grenzen und Schritt), Ja oder nein, Einer von mehreren Auswahlwerten, Farbe (`#rrggbb`), Dauer in Sekunden.
- Eine Eingabe, die ausgefüllt werden muss, braucht im Flow einen Wert oder eine **Vorgabe**.
- Der Wert wird **so eingesetzt, wie er ist**. Setzen Sie in einer JSON-Nachricht die Anführungszeichen um einen Text selbst: `{"name": "{{args.name}}"}`. In einer Adresse werden Zeichen wie Leerzeichen nicht umgewandelt.

### Schlüssel

Jeder Zustand, jedes Ereignis, jede Aktion und jede Eingabe hat unter **Weitere Einstellungen** einen **Schlüssel**. Flows finden sie über diesen Schlüssel, deshalb lässt er sich nach dem Speichern nicht mehr ändern. Den Namen können Sie jederzeit ändern.

## Vorlagen

Jede Vorlage fragt nach wenigen Dingen und öffnet dann das ausgefüllte Formular.

| Vorlage                      | Was Sie bekommen                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tasmota-Steckdose (MQTT)** | Online-Status, ein/aus, Leistung, Energiezähler, Spannung, Strom; einschalten, ausschalten, umschalten, Schaltzustand abfragen. Das Schalten wartet auf die Antwort der Steckdose |
| **Zigbee2MQTT-Steckdose**    | Ein/aus, Leistung, Energiezähler, Spannung, Strom; einschalten, ausschalten, umschalten                                                                                           |
| **Zigbee2MQTT-Sensor**       | Temperatur und Luftfeuchtigkeit, ein Kontakt, Bewegung oder erkanntes Wasser, jeweils mit Batterie                                                                                |
| **Schalter (HTTP)**          | Ein- und ausschalten mit zwei Pfaden, dazu der Zustand, falls das Gerät ihn nennt                                                                                                 |
| **Schalter (MQTT)**          | Ein- und ausschalten mit zwei Texten auf einem Topic, dazu der Zustand, falls das Gerät ihn nennt                                                                                 |
| **ESPHome über MQTT**        | Online-Status, ein Schalter, ein Leistungs- und ein Energiesensor                                                                                                                 |

## Geräte suchen

Viele Geräte kündigen sich für Home Assistant an („MQTT Discovery“), und Attraccess versteht das auch.

1. Schalten Sie die Ankündigung im Gerät ein. In Zigbee2MQTT ist das die Home-Assistant-Integration. In ESPHome ist sie mit `mqtt:` standardmäßig an. In Tasmota ist es der Befehl `SetOption19 1`, falls Ihre Version ihn noch hat; sonst nehmen Sie die [Tasmota-Vorlage](#tasmota-steckdose).
2. Öffnen Sie **Geräte** → **Alle Geräte** → **Geräte suchen** und wählen Sie den MQTT-Server. Lassen Sie das **Topic-Präfix** `homeassistant`, wenn Sie es in den Geräten nicht geändert haben.
3. Klicken Sie auf **Suchen**. Das dauert ein paar Sekunden.
4. Wählen Sie die gewünschten Geräte aus und fügen Sie sie hinzu. Schon hinzugefügte Geräte sind markiert.

Das Ergebnis ist ein gewöhnliches eigenes Gerät, das Sie ändern können. Späteren Änderungen der Ankündigung folgt Attraccess nicht: Fügen Sie das Gerät neu hinzu, wenn sich viel geändert hat.

**Unterstützt:** Schalter, Lichter (ein/aus und Helligkeit), Sensoren, Ein/Aus-Sensoren, Rollläden (öffnen, schließen, anhalten, Position), Schlösser, Zahlen, Auswahlen und Taster.

**Nicht unterstützt:** andere Arten von Entitäten, Werte, die Home Assistant mit einem längeren Template berechnet, Lichtfarben, Weißtöne und Effekte, die Neigung von Lamellen, Schlösser, die einen Code verlangen, Ein/Aus-Sensoren, die nach einer Zeit selbst zurückschalten, und Nachrichten, die kein Text sind. Meldet ein Gerät seinen Online-Status auf mehreren Topics, wird nur ein Teil übernommen. Die Liste zeigt, was fehlt und warum.

## Beispiele

### Tasmota-Steckdose

1. Öffnen Sie in Tasmota **Configuration** → **MQTT**. Tragen Sie Ihren MQTT-Server ein und notieren Sie das **Topic**, zum Beispiel `tasmota_1A2B3C`.
2. Wählen Sie in Attraccess **Neues Gerät** → **Tasmota-Steckdose (MQTT)** und den MQTT-Server und tragen Sie das Topic ein. Klicken Sie auf **Weiter**, prüfen Sie den Namen und klicken Sie auf **Gerät anlegen**.
3. Auf der Seite des Geräts steht **Erreichbar** mit den Werten der Steckdose.

Die Vorlage nutzt die üblichen Topics von Tasmota:

| Topic                        | Wofür                                                              |
| ---------------------------- | ------------------------------------------------------------------ |
| `tele/tasmota_1A2B3C/LWT`    | Online-Status (`Online`, `Offline`)                                |
| `stat/tasmota_1A2B3C/POWER`  | Ein oder aus, und die Antwort auf einen Schaltbefehl               |
| `tele/tasmota_1A2B3C/SENSOR` | `ENERGY.Power`, `ENERGY.Total`, `ENERGY.Voltage`, `ENERGY.Current` |
| `cmnd/tasmota_1A2B3C/POWER`  | `ON`, `OFF`, `TOGGLE`                                              |

Haben Sie in Tasmota das **Full Topic** geändert, ändern Sie die Topics im Formular.

Tasmota sendet seine Messwerte nur alle fünf Minuten. Für Grenzen wie „Leistung über 100 W“ setzen Sie in Tasmota `PowerDelta`, damit es auch jede größere Änderung meldet. **Zum Abrechnen** lassen Sie Attraccess die Steckdose besser fragen, damit es den Zählerstand dieses Moments bekommt: Fügen Sie dem Gerät eine HTTP-Adresse `http://<Adresse der Steckdose>` hinzu und einen Zustand mit

| Feld                  | Wert                                            |
| --------------------- | ----------------------------------------------- |
| **Pfad**              | `/cm?cmnd=Status%2010`                          |
| **Wo der Wert steht** | `StatusSNS.ENERGY.Total`                        |
| **Art des Werts**     | Zahl, Einheit `kWh`, **Zähler, der nur steigt** |

### Zigbee2MQTT-Sensor

1. Wählen Sie **Neues Gerät** → **Zigbee2MQTT-Sensor** und den MQTT-Server und tragen Sie den **„Friendly name“** ein, wie er in Zigbee2MQTT steht, zum Beispiel `tuer_werkstatt`.
2. Wählen Sie, was er misst, zum Beispiel **Tür- oder Fensterkontakt**.
3. Setzen Sie **„Availability“ ist in Zigbee2MQTT eingeschaltet** nur, wenn das stimmt. Dort ist sie standardmäßig aus, und dann würde das Gerät hier nie als online gelten.

Das Gerät liest `zigbee2mqtt/tuer_werkstatt`. Für einen Zigbee-Taster fügen Sie stattdessen ein Ereignis hinzu: Topic `zigbee2mqtt/taster_laser`, **Nur Nachrichten mit einem bestimmten Wert zählen**, Stelle `action`, Wert `single`.

### Ein Gerät mit Web-Schnittstelle

Ein Relaiskasten antwortet auf `GET /api/status` mit `{"relay": {"on": true, "watts": 12.5}}` und schaltet mit `POST /api/relay`. Er verlangt einen Zugriffstoken.

1. **Neues Gerät** → **Leer anfangen**, Namen vergeben, Art **Steckdose oder Schalter**.
2. **HTTP-Adresse hinzufügen**: `http://192.168.1.30`, Anmeldung **Zugriffstoken** und der Token. Klicken Sie auf **Verbindung testen**.
3. **Zustand hinzufügen** „Eingeschaltet“: Pfad `/api/status`, **Wo der Wert steht** `relay.on`, Art **Ein oder aus**. Klicken Sie auf **Jetzt auslesen**.
4. **Zustand hinzufügen** „Leistung“: derselbe Pfad, `relay.watts`, Art **Zahl**, Einheit `W`. Beide Zustände nutzen eine gemeinsame Anfrage.
5. **Aktion hinzufügen** „Einschalten“: Methode `POST`, Pfad `/api/relay`, **Inhalt, der gesendet wird** `{"on": true}`, und unter **Weitere Einstellungen** der Header `Content-Type` mit `application/json`. Ebenso „Ausschalten“ mit `false`.
6. **Gerät anlegen**.

Genauso senden Sie eine Nachricht an einen Chat oder einen anderen Webdienst: eine Aktion mit einer Eingabe „Text“ und dem Inhalt `{"text": "{{args.text}}"}`.

### ESPHome

1. Geben Sie der Platine in ihrer ESPHome-Konfiguration einen Abschnitt `mqtt:` mit Ihrem MQTT-Server und einem `topic_prefix`, zum Beispiel `laser`.
2. Wählen Sie **Neues Gerät** → **ESPHome über MQTT** und tragen Sie das Präfix und die Namen des Schalters und der Sensoren ein, wie sie im Topic stehen: `relay` bei `laser/switch/relay/state`.

Weitere Sensoren der Platine stehen unter `laser/sensor/<Name>/state`: Fügen Sie sie als weitere Zustände hinzu.

## Wann ein Gerät als nicht erreichbar gilt

| Situation                                                                                  | Ergebnis                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Keine der Verbindungen, die das Gerät nutzt, funktioniert                                  | **Nicht erreichbar**                                                |
| Das Gerät sagt, dass es offline ist                                                        | **Nicht erreichbar**. Keiner seiner MQTT-Werte zählt                |
| Das Gerät hat noch nicht gesagt, dass es online ist, oder noch nichts gesendet             | **Unbekannt**. Es hat noch keine MQTT-Werte                         |
| Eine HTTP-Anfrage wird mit einem Fehlerstatus beantwortet, und nichts anderes funktioniert | **Störung**                                                         |
| Alle Werte sind älter als **Veraltet nach**                                                | **Veraltet**                                                        |
| Das Gerät hat nur HTTP-Aktionen und keine Zustände                                         | **Unbekannt**: Attraccess fragt es nie etwas                        |
| Der MQTT-Server ist getrennt                                                               | Jeder Wert über diesen Server ist **Nicht verfügbar**               |
| Eine Antwort passt nicht, zum Beispiel ein Text statt einer Zahl                           | Nur dieser Wert ist **Nicht verfügbar**. Er gilt nie als 0 oder aus |

Ist die Verbindung wieder da, sind die ersten Werte der neue Ausgangspunkt. Sie starten keinen Flow, außer ein Knoten soll [den aktuellen Wert nach einer Unterbrechung prüfen](flows/device-nodes.md#nach-einer-unterbrechung).

## Ändern und löschen

- Änderungen gelten sofort für jeden Flow, der das Gerät verwendet. Es muss nichts neu gestartet werden, auch nicht nach einer Änderung am MQTT-Server.
- Mit einem Gerät werden auch seine gespeicherten Zugangsdaten gelöscht. Attraccess nennt vorher die Flows, die es verwenden.
- Ein MQTT-Server lässt sich nicht löschen, solange Geräte ihn verwenden. Attraccess nennt sie.
- Anlegen, Ändern, Löschen und Ausprobieren eines Geräts stehen im [Audit-Protokoll](settings/audit-log.md), ohne Geheimnisse.

## Grenzen

| Was                                                     | Grenze                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------- |
| Abfragen eines Zustands über HTTP                       | Höchstens alle 5 Sekunden, standardmäßig alle 30 Sekunden                  |
| Antwort auf eine Zustandsabfrage                        | 10 Sekunden, 1 MiB                                                         |
| Antwort auf eine Aktion                                 | 10 MiB                                                                     |
| HTTP-Aktion, die nicht auf die Antwort wartet           | Endet spätestens nach 30 Sekunden                                          |
| Verbindungen eines Geräts                               | 100                                                                        |
| Zustände, Ereignisse und Aktionen eines Geräts          | Je 500                                                                     |
| Eingaben einer Aktion, Header einer Anfrage             | Je 50                                                                      |
| Antworten auf MQTT-Aktionen mit demselben Antwort-Topic | Eine nach der anderen: Eine zweite Aktion wartet, bis die erste vorbei ist |

## Siehe auch

- [Geräte](devices/overview.md) -- Was ein Gerät ist, die Geräteseite
- [Geräteknoten](flows/device-nodes.md) -- Das Gerät in Flows verwenden
- [MQTT-Server einrichten](mqtt/server-setup.md) -- Einen MQTT-Server verbinden
- [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md) -- Herausfinden, was ein Gerät sendet
