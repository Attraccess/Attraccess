# HTTP-Geräte

<!-- llms-description: So fügen Sie ein HTTP-Gerät hinzu und richten es ein: Adresse und Anmeldung, über HTTP gelesene Zustände, Aktionen als HTTP-Anfragen, mit Beispiel, Grenzen und dem, was nach dem Update passiert. -->

Ein **HTTP-Gerät** ist jedes Gerät oder jeder Webdienst mit HTTP-Schnittstelle, der in Attraccess ein [Gerät](devices/overview.md) wird: Sie sagen einmal, wie es erreicht wird, was sich daraus lesen lässt und was es tun kann. Danach kann jeder Flow es verwenden, ohne Adressen oder Passwörter im Flow. Für Geräte, die über einen MQTT-Server sprechen, siehe [MQTT-Geräte](devices/mqtt-devices.md).

Sie brauchen die Berechtigung **Ressourcen verwalten** (`resources.update`).

## Anfangen

Öffnen Sie **Geräte** → **Alle Geräte** und klicken Sie auf **Gerät hinzufügen**. Wählen Sie **HTTP-Gerät**; seine Seite (`/devices/new/http`) öffnet sich. Es gibt nichts zu suchen, deshalb stehen die Wege sofort da:

- **Mit einer Vorlage anfangen**: **Schalter (HTTP)** schaltet mit zwei Pfaden ein und aus und liest den Zustand, falls das Gerät ihn nennt. Die Vorlage fragt nach wenigen Dingen und öffnet dann das ausgefüllte Formular.
- **Etwas anderes** → **Leer anfangen**: Sie legen das Gerät selbst an.

Ist das Gerät angelegt, öffnet sich seine [Seite](devices/overview.md#die-seite-eines-geräts).

## Das Formular

Das Formular hat vier Karten: **Gerät**, **Verbindung**, **Zustände** und **Aktionen**. Ein HTTP-Gerät hat keine Ereignisse und kann nicht selbst melden, ob es online ist. Ein neues Gerät tragen Sie darin auf der Seite zum Hinzufügen ein und speichern es mit **Gerät anlegen**. Ein bestehendes Gerät ändern Sie auf seiner Seite unter **Einstellungen**: Dort folgen auf **Allgemein** (den Namen) dieselben Karten mit einem gemeinsamen **Speichern**. Nicht gespeicherte Änderungen gehen beim Verlassen verloren, und Attraccess fragt vorher nach.

### Gerät

| Feld                      | Bedeutung                                                         |
| ------------------------- | ----------------------------------------------------------------- |
| **Name**                  | Erscheint überall. Sie können ihn jederzeit ändern                |
| **Art**                   | Bestimmt das Symbol und welche Geräte zuerst vorgeschlagen werden |
| **Hersteller und Modell** | Freiwillig, nur für Sie                                           |

### Verbindung

Die Verbindung sagt, wie das Gerät erreicht wird. Klicken Sie auf **Adresse einrichten**:

- **Adresse** des Geräts, zum Beispiel `http://192.168.1.20`. Zustände und Aktionen ergänzen ihren eigenen Pfad.
- **Anmeldung** ist **Keine**, **Benutzername und Passwort** oder **Zugriffstoken** (gesendet als `Authorization: Bearer …`).
- Unter **Weitere Einstellungen** können Sie **Header** hinzufügen; setzen Sie **Geheim** bei einem Header, der einen Schlüssel enthält.

**Verbindung testen** prüft die Adresse. Jede Antwort heißt, dass die Verbindung funktioniert, außer HTTP 401 und 403 (die Anmeldung ist falsch).

#### Was geheim bleibt

Passwörter, Zugriffstoken und als geheim markierte Header werden verschlüsselt gespeichert. Attraccess zeigt, exportiert und protokolliert sie nie wieder: Das Formular sagt nur **Gespeichert. Der Wert wird nie angezeigt.** Zum Ändern klicken Sie auf **Ersetzen**.

- Ändern Sie den Server in einer Adresse, geben Sie die Anmeldung neu ein. So wird ein gespeichertes Passwort nie an einen anderen Server gesendet.
- Eine Anmeldung gehört zu ihrer Verbindung. Sie wird nicht an andere Adressen gesendet und auch nicht an einen anderen Server, auf den ein Gerät weiterleitet.
- Eine Adresse wie `http://benutzer:passwort@geraet` wird abgelehnt. Verwenden Sie stattdessen **Anmeldung**.

> [!WARNING]
> Nur die Anmeldung und geheime Header sind geheim. **Alles andere bleibt sichtbar** für alle, die Geräte oder Flows bearbeiten dürfen: Pfade, **Anfrageparameter** wie `?apikey=…` und gesendeter Inhalt. Sie können auch in Flow-Logs stehen. Verwenden Sie für Schlüssel eine Anmeldung oder einen geheimen Header, wo immer das Gerät es zulässt.

### Zustände

Ein Zustand ist ein Wert, den Sie lesen können, zum Beispiel „Eingeschaltet“ oder „Leistung“. Attraccess fragt das Gerät per HTTP danach.

| Feld                                                     | Bedeutung                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Methode**, **Pfad**                                    | Die Anfrage, deren Antwort den Wert enthält                                                                                                                                                                                                                           |
| **Wo der Wert steht**                                    | Bei JSON: die Stelle des Werts, zum Beispiel `StatusSNS.ENERGY.Total` oder `sensors[0].value`. Ein Name mit Punkten steht in Klammern: `["power.total"]`. Leer: Der ganze Text ist der Wert                                                                           |
| **Art des Werts**                                        | **Ein oder aus**, **Zahl**, **Einer von mehreren Auswahlwerten**, **Text**, **Datum und Uhrzeit**                                                                                                                                                                     |
| **Text, der „ein“ / „aus“ bedeutet**                     | Nur, wenn das Gerät ungewöhnliche Wörter nutzt. `on`, `true` und `1` heißen ein, `off`, `false` und `0` heißen aus                                                                                                                                                    |
| **Einheit**, **Multiplizieren mit**                      | Die angezeigte Einheit und ein Faktor, zum Beispiel `0.001`, um aus W kW zu machen                                                                                                                                                                                    |
| **Zähler, der nur steigt, zum Beispiel ein Stromzähler** | Bei Zählern ankreuzen. Wird der Zähler zurückgesetzt, startet das dann keinen Flow                                                                                                                                                                                    |
| **Abfragen alle (Sekunden)**                             | Standard 30, mindestens 5. Attraccess fragt nur, solange ein Flow den Zustand beobachtet oder ihn jemand ansieht. Ein Flow mit **Geräteerreichbarkeit geändert** lässt einen Zustand je Verbindung abfragen. Zustände mit derselben Anfrage werden zusammen abgefragt |

**Jetzt auslesen** zeigt die Antwort des Geräts und den Wert, den Attraccess daraus nimmt.

### Aktionen

Eine Aktion ist etwas, das das Gerät tun kann, zum Beispiel einschalten: eine HTTP-Anfrage.

| Feld                                                      | Bedeutung                                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Methode**, **Pfad**, **Inhalt, der gesendet wird**      | Die Anfrage. `Content-Type: application/json` ist ein Header, den Sie selbst hinzufügen, wenn das Gerät ihn braucht |
| **Warten, bis das Gerät oder der Server geantwortet hat** | Standardmäßig an. Aus: Der Flow läuft sofort weiter, und ein Fehler steht nur im Log                                |
| **Aufgeben nach (Sekunden)**                              | Bei neuen Aktionen 30. Leer: keine Grenze. Alles, was den Flow gestartet hat, wartet ebenso lange                   |

**Ausprobieren** fragt **… wirklich ausführen?** und **tut es dann wirklich**. Stellen Sie sicher, dass niemand gefährdet wird. Ein gespeichertes Gerät lässt sich auch in der **Übersicht** seiner Seite ausprobieren: siehe [Aktionen testen](devices/overview.md#die-seite-eines-geräts).

#### Wann eine Aktion als erledigt gilt

| Was passiert                                            | Im Flow                                                         |
| ------------------------------------------------------- | --------------------------------------------------------------- |
| Eine Antwort mit einem Status von 200 bis 299           | **Erledigt**. `data` ist die Antwort                            |
| Jeder andere Status, zum Beispiel 404 oder 500          | **Fehlgeschlagen**, mit dem Status als Grund. `data` ist `null` |
| Keine Antwort in der Zeit, oder die Verbindung brach ab | **Fehlgeschlagen**. Das Gerät kann gehandelt haben oder nicht   |
| Das Gerät ist nicht erreichbar                          | **Fehlgeschlagen**. Es wurde nichts gesendet                    |

Eine Aktion wird nie von selbst wiederholt.

#### Eingaben

Mit **Eingaben** gibt ein Flow einer Aktion Werte mit, zum Beispiel eine Helligkeit oder einen Text. Fügen Sie eine Eingabe mit **Eingabe einfügen** ein; sie steht dann als `{{args.helligkeit}}` im Pfad oder im Inhalt.

- Arten: Text, Zahl (mit Grenzen und Schritt), Ja oder nein, Einer von mehreren Auswahlwerten, Farbe (`#rrggbb`), Dauer in Sekunden.
- Eine Eingabe, die ausgefüllt werden muss, braucht im Flow einen Wert oder eine **Vorgabe**.
- Der Wert wird **so eingesetzt, wie er ist**. Setzen Sie in einem JSON-Inhalt die Anführungszeichen um einen Text selbst: `{"name": "{{args.name}}"}`. In einer Adresse werden Zeichen wie Leerzeichen nicht umgewandelt.

### Schlüssel

Jeder Zustand, jede Aktion und jede Eingabe hat unter **Weitere Einstellungen** einen **Schlüssel**. Flows finden sie über diesen Schlüssel, deshalb lässt er sich nach dem Speichern nicht mehr ändern. Den Namen können Sie jederzeit ändern.

## Beispiele

### Ein Gerät mit Web-Schnittstelle

Ein Relaiskasten antwortet auf `GET /api/status` mit `{"relay": {"on": true, "watts": 12.5}}` und schaltet mit `POST /api/relay`. Er verlangt einen Zugriffstoken.

1. **Gerät hinzufügen** → **HTTP-Gerät** → **Etwas anderes** → **Leer anfangen**, Namen vergeben, Art **Steckdose oder Schalter**.
2. **Adresse einrichten**: `http://192.168.1.30`, Anmeldung **Zugriffstoken** und der Token. Klicken Sie auf **Verbindung testen**.
3. **Zustand hinzufügen** „Eingeschaltet“: Pfad `/api/status`, **Wo der Wert steht** `relay.on`, Art **Ein oder aus**. Klicken Sie auf **Jetzt auslesen**.
4. **Zustand hinzufügen** „Leistung“: derselbe Pfad, `relay.watts`, Art **Zahl**, Einheit `W`. Beide Zustände nutzen eine gemeinsame Anfrage.
5. **Aktion hinzufügen** „Einschalten“: Methode `POST`, Pfad `/api/relay`, **Inhalt, der gesendet wird** `{"on": true}`, und unter **Weitere Einstellungen** der Header `Content-Type` mit `application/json`. Ebenso „Ausschalten“ mit `false`.
6. **Gerät anlegen**.

Genauso senden Sie eine Nachricht an einen Chat oder einen anderen Webdienst: eine Aktion mit einer Eingabe „Text“ und dem Inhalt `{"text": "{{args.text}}"}`.

### Zählerstand einer Tasmota-Steckdose

Tasmota meldet seinen Zähler über MQTT nur alle fünf Minuten. **Zum Abrechnen** lassen Sie Attraccess die Steckdose besser fragen, damit es den Zählerstand dieses Moments bekommt. Legen Sie ein HTTP-Gerät mit der Adresse `http://<Adresse der Steckdose>` an und einen Zustand mit

| Feld                  | Wert                                            |
| --------------------- | ----------------------------------------------- |
| **Pfad**              | `/cm?cmnd=Status%2010`                          |
| **Wo der Wert steht** | `StatusSNS.ENERGY.Total`                        |
| **Art des Werts**     | Zahl, Einheit `kWh`, **Zähler, der nur steigt** |

## Wann ein Gerät als nicht erreichbar gilt

| Situation                                                                          | Ergebnis                                                            |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Die Adresse antwortet nicht                                                        | **Nicht erreichbar**                                                |
| Eine HTTP-Anfrage wird mit einem Fehlerstatus beantwortet, und nichts anderes geht | **Störung**                                                         |
| Das Gerät hat nur Aktionen und keine Zustände                                      | **Unbekannt**: Attraccess fragt es nie etwas                        |
| Eine Antwort passt nicht, zum Beispiel ein Text statt einer Zahl                   | Nur dieser Wert ist **Nicht verfügbar**. Er gilt nie als 0 oder aus |

Ist die Verbindung wieder da, sind die ersten Werte der neue Ausgangspunkt. Sie starten keinen Flow, außer ein Knoten soll [den aktuellen Wert nach einer Unterbrechung prüfen](flows/device-nodes.md#nach-einer-unterbrechung).

## Ändern und löschen

- Öffnen Sie das Gerät (⋮-Menü der Liste → **Bearbeiten**, oder seine Seite → **Einstellungen**), ändern Sie die Karten und klicken Sie auf **Speichern**. Den Namen können Sie auch einzeln unter **Allgemein** ändern.
- Änderungen gelten sofort für jeden Flow, der das Gerät verwendet. Es muss nichts neu gestartet werden.
- **Löschen** steht in der Kopfzeile der Geräteseite und im ⋮-Menü der Liste. Mit dem Gerät werden auch seine gespeicherten Zugangsdaten gelöscht. Attraccess nennt vorher die Flows, die es verwenden.
- Anlegen, Ändern, Umbenennen, Löschen und Ausprobieren eines Geräts stehen im [Audit-Protokoll](settings/audit-log.md), ohne Geheimnisse.

## Nach dem Update

Bisher waren HTTP- und MQTT-Geräte eine einzige Art von Gerät. Das Update ordnet jedes Gerät seiner Art zu: Ein Gerät, das nur HTTP nutzte, ist jetzt ein HTTP-Gerät. Ein Gerät, das HTTP und MQTT nutzte, wird in `<Name> (HTTP)` und `<Name> (MQTT)` aufgeteilt. Die Hälfte mit mehr Zuständen und Aktionen behält die ursprüngliche ID, bei Gleichstand die HTTP-Hälfte. Flows zeigen auf die Hälfte, die den Zustand oder die Aktion hat, die sie verwenden. Die Liste **Geräte** zeigt einen Hinweis, der die aufgeteilten Geräte nennt und wie viele Flow-Knoten sich keiner Hälfte zuordnen ließen und bei dem Gerät blieben, das die ID behalten hat. Prüfen Sie diese Flows und klicken Sie dann auf **Verstanden**. Das Update lässt sich nicht rückgängig machen: Zum Zurückgehen stellen Sie Ihre Sicherung wieder her. Siehe auch [MQTT-Geräte](devices/mqtt-devices.md#nach-dem-update).

## Grenzen

| Was                                         | Grenze                                                    |
| ------------------------------------------- | --------------------------------------------------------- |
| Abfragen eines Zustands                     | Höchstens alle 5 Sekunden, standardmäßig alle 30 Sekunden |
| Antwort auf eine Zustandsabfrage            | 10 Sekunden, 1 MiB                                        |
| Antwort auf eine Aktion                     | 10 MiB                                                    |
| Aktion, die nicht auf die Antwort wartet    | Endet spätestens nach 30 Sekunden                         |
| Zustände und Aktionen eines Geräts          | Je 500                                                    |
| Eingaben einer Aktion, Header einer Anfrage | Je 50                                                     |

## Siehe auch

- [Geräte](devices/overview.md) -- Was ein Gerät ist, die Geräteseite
- [MQTT-Geräte](devices/mqtt-devices.md) -- Geräte, die über einen MQTT-Server sprechen
- [Geräteknoten](flows/device-nodes.md) -- Das Gerät in Flows verwenden
