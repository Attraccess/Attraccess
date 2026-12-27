# HTTP-Geräte

<!-- llms-description: So fügen Sie ein HTTP-Gerät oder einen Webdienst hinzu: Adresse und Anmeldung, über HTTP gelesene Werte, Aktionen als HTTP-Anfragen, mit Beispielen und Grenzen. -->

Ein **HTTP-Gerät** ist ein Gerät oder Webdienst, mit dem Attraccess wie ein Browser spricht: Es ruft eine Adresse auf und liest die Antwort. Verwenden Sie es für Relaiskästen, Maschinen und Dienste mit Web-Schnittstelle (HTTP-API), für die es keine eigene Art gibt.

```mermaid
sequenceDiagram
  accTitle: Attraccess fragt ein HTTP-Gerät nach einem Wert und lässt es schalten
  participant A as Attraccess
  participant D as Gerät
  A->>D: Wie ist der Stand? (GET /api/status)
  D-->>A: eingeschaltet, 12,5 W
  A->>D: Einschalten! (POST /api/relay)
  D-->>A: OK
```

Welche Adressen das Gerät kennt, steht in seiner Anleitung. Sie brauchen die Berechtigung **Ressourcen bearbeiten** (`resources.update`).

## Ein HTTP-Gerät hinzufügen

1. Öffnen Sie **Geräte** → **Alle Geräte** → **Gerät hinzufügen** → **HTTP-Gerät**.
2. Wählen Sie, wie Sie anfangen:
   - **Schalter (HTTP)**: eine Vorlage für alles, was mit zwei Pfaden ein- und ausschaltet. Tragen Sie die Adresse und die Pfade ein und klicken Sie auf **Weiter**.
   - **Leer anfangen**: Sie legen alles selbst fest, wie im [Beispiel unten](#ein-gerät-mit-web-schnittstelle).
3. Füllen Sie das Formular aus und klicken Sie auf **Gerät anlegen**.

![Das Formular eines HTTP-Geräts mit den Karten Allgemein, Verbindung, Zustände und Aktionen](../../_media/app/de/devices-http-form.webp)

Später finden Sie dasselbe Formular auf der Seite des Geräts unter **Einstellungen**. Änderungen gelten sofort für jeden Flow, der das Gerät verwendet.

## Beispiele

### Ein Gerät mit Web-Schnittstelle

Ein Relaiskasten antwortet auf `GET /api/status` mit `{"relay": {"on": true, "watts": 12.5}}` und schaltet mit `POST /api/relay`. Er verlangt einen Zugriffstoken.

1. **Leer anfangen** und einen Namen eintragen.
2. **Verbindung**: Adresse `http://192.168.1.30`, Anmeldung **Zugriffstoken** und den Token. Klicken Sie auf **Verbindung testen**.
3. **Zustand hinzufügen** „Eingeschaltet“: Pfad `/api/status`, **Wo der Wert steht** `relay.on`, Art **Ein oder aus**. Klicken Sie auf **Jetzt auslesen**.
4. **Zustand hinzufügen** „Leistung“: derselbe Pfad, `relay.watts`, Art **Zahl**, Einheit `W`.
5. **Aktion hinzufügen** „Einschalten“: Methode `POST`, Pfad `/api/relay`, **Inhalt, der gesendet wird** `{"on": true}`, und unter **Weitere Einstellungen** der Header `Content-Type` mit `application/json`. Ebenso „Ausschalten“ mit `false`.
6. **Gerät anlegen**.

Genauso senden Sie eine Nachricht an einen Chat: eine Aktion mit der [Eingabe](#eingaben) „Text“ und dem Inhalt `{"text": "{{args.text}}"}`.

### Zählerstand einer Tasmota-Steckdose

Tasmota meldet seinen Zähler über MQTT nur alle fünf Minuten. **Zum Abrechnen** lassen Sie Attraccess die Steckdose besser selbst fragen. Legen Sie ein HTTP-Gerät mit der Adresse `http://<Adresse der Steckdose>` und diesem Zustand an:

| Feld                  | Wert                                            |
| --------------------- | ----------------------------------------------- |
| **Pfad**              | `/cm?cmnd=Status%2010`                          |
| **Wo der Wert steht** | `StatusSNS.ENERGY.Total`                        |
| **Art des Werts**     | Zahl, Einheit `kWh`, **Zähler, der nur steigt** |

## Das Formular im Einzelnen

### Verbindung

- **Adresse**: zum Beispiel `http://192.168.1.20`. Zustände und Aktionen ergänzen ihren eigenen Pfad. Hat ein Gerät mehrere Adressen, fügen Sie sie mit **Weitere Adresse hinzufügen** hinzu.
- **Anmeldung**: **Keine**, **Benutzername und Passwort** oder **Zugriffstoken** (gesendet als `Authorization: Bearer …`).
- **Weitere Einstellungen**: Header. Setzen Sie **Geheim** bei einem Header, der einen Schlüssel enthält.

**Verbindung testen** sagt, ob das Gerät antwortet. Eine Antwort 401 oder 403 heißt, dass die Anmeldung falsch ist.

#### Was geheim bleibt

Passwörter, Zugriffstoken und geheime Header werden verschlüsselt gespeichert und nie wieder angezeigt. Zum Ändern klicken Sie auf **Ersetzen**. Ändern Sie den Server in einer Adresse, geben Sie die Anmeldung neu ein: Ein gespeichertes Passwort wird nie an einen anderen Server gesendet.

> [!WARNING]
> **Alles andere bleibt sichtbar** für alle, die Geräte oder Flows bearbeiten dürfen, und kann in Flow-Logs stehen: Pfade, Adressen mit `?apikey=…` und gesendeter Inhalt. Schreiben Sie Schlüssel in die Anmeldung oder einen geheimen Header, wo immer das Gerät es zulässt.

### Zustände

Ein Zustand ist ein Wert, nach dem Attraccess das Gerät fragt.

| Feld                                                     | Bedeutung                                                                                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Methode**, **Pfad**                                    | Die Anfrage, deren Antwort den Wert enthält                                                                                                                  |
| **Wo der Wert steht**                                    | Bei JSON die Stelle des Werts, zum Beispiel `relay.watts` oder `sensors[0].value`; ein Name mit Punkten in Klammern: `["power.total"]`. Leer: der ganze Text |
| **Art des Werts**                                        | Ein oder aus, Zahl, einer von mehreren Auswahlwerten, Text oder Datum und Uhrzeit                                                                            |
| **Text, der „ein“ / „aus“ bedeutet**                     | Nur bei ungewöhnlichen Wörtern. `on`, `true`, `1` und `off`, `false`, `0` versteht Attraccess                                                                |
| **Einheit**, **Multiplizieren mit**                      | Die angezeigte Einheit und ein Faktor: `0.001` macht aus W kW                                                                                                |
| **Zähler, der nur steigt, zum Beispiel ein Stromzähler** | Bei Zählern ankreuzen. Wird der Zähler zurückgesetzt, startet das dann keinen Flow                                                                           |
| **Abfragen alle (Sekunden)**                             | Standard 30, mindestens 5. Attraccess fragt nur, solange ein Flow den Wert beobachtet oder ihn jemand ansieht                                                |

**Jetzt auslesen** zeigt die Antwort des Geräts und was Attraccess daraus nimmt.

### Aktionen

Eine Aktion ist eine Anfrage, auf die hin das Gerät etwas tut.

| Feld                                                      | Bedeutung                                                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Methode**, **Pfad**, **Inhalt, der gesendet wird**      | Die Anfrage                                                                                       |
| **Warten, bis das Gerät oder der Server geantwortet hat** | Standardmäßig an. Aus: Der Flow läuft sofort weiter, und ein Fehler steht nur im Log              |
| **Aufgeben nach (Sekunden)**                              | Bei neuen Aktionen 30. Alles, was den Flow gestartet hat, wartet ebenso lange. Leer: keine Grenze |

Eine Aktion ist **erledigt**, wenn das Gerät mit einem Status von 200 bis 299 antwortet. Jeder andere Status oder keine Antwort in der Zeit ist ein **Fehler**; ohne Antwort kann das Gerät trotzdem gehandelt haben. Ein Flow wiederholt eine Aktion nie von selbst; nur [nach einer Unterbrechung](devices/overview.md#nach-einer-unterbrechung) stellt Attraccess wieder her, was die Aktion zuletzt eingestellt hat, wenn sie [einen Zustand setzt](#setzt-zustand).

> [!WARNING]
> **Ausprobieren** führt die Aktion wirklich aus. Stellen Sie sicher, dass niemand gefährdet ist.

#### Eingaben

Mit **Eingaben** gibt ein Flow einer Aktion einen Wert mit, zum Beispiel eine Helligkeit. **Eingabe einfügen** setzt sie als `{{args.helligkeit}}` in den Pfad oder den Inhalt. Der Wert wird so eingesetzt, wie er ist: Schreiben Sie in JSON die Anführungszeichen um einen Text selbst, `{"name": "{{args.name}}"}`; in einem Pfad werden Leerzeichen nicht umgewandelt. Eine Eingabe, die ausgefüllt werden muss, braucht im Flow einen Wert oder eine **Vorgabe**.

#### Setzt Zustand

Unter **Setzt Zustand** legen Sie fest, in welchem dauerhaften Zustand eine Aktion das Gerät zurücklässt, zum Beispiel _ein_ oder die Helligkeit aus einer Eingabe. Attraccess kann ihn dann [nach einer Unterbrechung wiederherstellen](devices/overview.md#nach-einer-unterbrechung). Fügen Sie keinen Zustand hinzu, wenn etwas nie von selbst passieren darf: Öffnen, Entriegeln, Umschalten, ein Impuls oder ein Relais, das sich selbst wieder ausschaltet, zum Beispiel für einen Türöffner.

Vorlagen füllen es für Schalter und Lampen aus. Zwei Aktionen mit genau den Schlüsseln `on` und `off` gelten von selbst als Ein und Aus: Attraccess stellt sie wieder her, auch wenn Sie hier nichts eintragen. Ändern können Sie das für jedes Gerät unter [**Nach einer Unterbrechung**](devices/overview.md#nach-einer-unterbrechung). Bei allen anderen Aktionen wird nichts wiederhergestellt, bis Sie einen Zustand hinzufügen.

### Schlüssel

Flows finden Zustände, Aktionen und Eingaben über ihren **Schlüssel** (unter **Weitere Einstellungen**). Er lässt sich nach dem Speichern nicht mehr ändern, der Name schon.

## Wann ein Gerät als nicht erreichbar gilt

| Situation                                                | Anzeige                                        |
| -------------------------------------------------------- | ---------------------------------------------- |
| Die Adresse antwortet nicht                              | **Nicht erreichbar**                           |
| Das Gerät antwortet nur mit Fehlern                      | **Störung**                                    |
| Es hat nur Aktionen und keine Zustände                   | **Unbekannt**: Attraccess fragt es nie etwas   |
| Ein Wert passt nicht, zum Beispiel Text statt einer Zahl | Nur dieser Wert ist **Nicht verfügbar**, nie 0 |

Ist die Verbindung wieder da, starten die ersten Werte keinen Flow, außer ein Knoten soll [den aktuellen Wert nach einer Unterbrechung prüfen](flows/device-nodes.md#nach-einer-unterbrechung).

Ein Gerät, dessen Zustand [nach einer Unterbrechung wiederhergestellt](devices/overview.md#nach-einer-unterbrechung) werden soll, fragt Attraccess weiter ab, auch wenn kein Flow auf seine Werte wartet. Dafür braucht es mindestens einen Zustand: Ein Gerät **ohne Zustand** wird nie gefragt, Attraccess bemerkt also nicht, dass es weg war. Was Flows daran eingestellt haben, wird dann nur nach einem Neustart von Attraccess wiederhergestellt. Fügen Sie einen Zustand hinzu, zum Beispiel ob es eingeschaltet ist.

## Grenzen

- Ein HTTP-Gerät hat keine Ereignisse: Es kann Attraccess nicht von selbst etwas melden.
- Antwort auf eine Zustandsabfrage: höchstens 10 Sekunden und 1 MiB. Antwort auf eine Aktion: höchstens 10 MiB.
- Eine Aktion, die nicht auf die Antwort wartet, endet spätestens nach 30 Sekunden.
- Je Gerät bis zu 500 Zustände und 500 Aktionen, je Aktion bis zu 50 Eingaben, je Anfrage bis zu 50 Header.
- Mit dem Gerät werden auch seine gespeicherten Zugangsdaten gelöscht.
