# Payloads, Variablen & Vorlagen

<!-- llms-description: Erklärt Flow-Payloads, Trigger-Daten, Vorlagen, Arithmetik, Einheitenumrechnung und dauerhaft gespeicherte Flow-Variablen. -->

Jeder Flow-Knoten erhält Daten vom vorherigen Knoten und gibt Daten an den nächsten weiter. Diese Daten heißen **Payload**. Vorlagen lesen die Payload, um Nachrichten oder andere Einstellungen zu erzeugen. **Flow-Variablen** speichern Werte, die einen Flow-Durchlauf überdauern sollen.

## Drei Arten von Daten

| Daten                   | Lebensdauer                                                       | Verwendung                                                                           |
| ----------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Knoteneinstellungen** | Mit dem Flow gespeichert                                          | Einen Knoten konfigurieren, etwa Gerät oder Wartezeit                                |
| **Payload**             | Wird im aktuellen Zweig weitergegeben                             | Einen Pfad wie `device.value` lesen; mit **Payload setzen** ändern                   |
| **Flow-Variablen**      | In der Datenbank über Durchläufe und Neustarts hinweg gespeichert | Mit **Variablen setzen** schreiben; in Vorlagen oder mit **Variablen lesen** abrufen |

Eine Payload ist meist ein JSON-Objekt. Ein Pfad nennt den Platz eines Werts darin: `resource.name` ist der Name der Ressource, `device.value` der Wert, den ein Geräteknoten gelesen hat.

## Welche Daten ein Trigger liefert

Die Anfangsdaten hängen vom Trigger ab. Bei Objekt-Payloads ergänzt Attraccess `resource.id`, `resource.name`, `resource.type` und `resource.metadata`. Die Metadaten enthalten die benutzerdefinierten Daten der Ressource und können `null` sein.

| Trigger                                                                     | Nützliche Payload-Pfade                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Button**, **Keine Aktivität**                                             | Nur Ressourcenkontext; keine Benutzer- oder Nachrichtendaten                                                                                                                                                                                   |
| **Nutzung gestartet / beendet**                                             | Nutzungsfelder an der Wurzel: `id`, `startTime`, `endTime`, `startNotes`, `endNotes`, `user.id`, `user.username`, `user.firstName`, `user.lastName`, `user.displayName`, `formSubmissions`, `activeSessions`                                   |
| **Projekt gewechselt (Aufteilung)**                                         | Felder des Abschnitts, der endet (`id`), sowie `previousUsageId`, `newUsageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `switchTime`, `formSubmissions`, `activeSessions`                                        |
| **Projekt geändert (ganze Sitzung)**                                        | Felder der laufenden Sitzung (`id`), sowie `usageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `changeTime`, `formSubmissions`, `activeSessions`                                                                  |
| **Nutzung übernommen**                                                      | Felder der bisherigen Sitzung (`id` ist die bisherige Sitzung) sowie `newUser`, `oldUser`, `takeOverTime`, `activeSessions`                                                                                                                    |
| **Tür entriegelt / verriegelt / Falle geöffnet**                            | `event.timestamp`, `usage.start`, `usage.end`, `user.id`, `user.username`, `user.firstName`, `user.lastName`, `user.displayName`, `user.externalIdentifier`                                                                                    |
| **Gerätezustand geändert / Geräteereignis / Geräteerreichbarkeit geändert** | Ein Objekt unter dem Namen des Ergebnisses, normalerweise `device`: `device.deviceName`, `device.value`, `device.unit`, `device.data`, `device.health` …; siehe [Was die Knoten weitergeben](flows/device-nodes.md#was-die-knoten-weitergeben) |
| **Variable geändert**                                                       | `change.scope`, `change.key`, `change.previousValue`, `change.newValue`, `change.changedAt`, `change.sourceResourceId`; überwachte Werte unter `variables.flow` / `variables.resource` / `variables.global`                                    |
| **Messung starten / Messwert abfragen**                                     | `metering.sessionId`, `metering.operationId`, `metering.resourceId`, `metering.usageId`, `metering.userId`, `metering.kind`, `metering.requestedAt`                                                                                            |

Überall, wo eine Payload oder ein Vorlagenkontext einen Benutzer enthält (`user`, `supervisorUser`, der `owner` eines Projekts, `newUser` und `oldUser` einer Übernahme sowie der `createdByUser` einer Wartungsanfrage), hat der Benutzer genau `id`, `username`, `firstName`, `lastName` (beide können leer sein) und `displayName`: „Vorname Nachname“, ersatzweise der Benutzername. Tür-Ereignisse ergänzen `externalIdentifier` für das Türsystem. Verwenden Sie `{{user.displayName}}` in Nachrichten für Menschen; `username` bleibt die stabile Kennung.

Flow-Payloads enthalten keine E-Mail-Adressen und keine Abrechnungsdaten: kein Guthaben, keinen Abrechnungsfaktor und keine Abrechnung der Sitzung. Flows geben ihre Daten an Webdienste, MQTT und Plugins weiter, deshalb bleiben diese Daten in Attraccess.

Nach einer [Aufteilung auf Projekte](resources/usage-tracking.md#ab-jetzt-aufteilen) beschreibt **Nutzung beendet** nur den letzten Abschnitt der Sitzung: `id` und `startTime`, und damit auch eine aus `startTime` und `endTime` berechnete Dauer, gehören zu diesem Abschnitt, und `previousUsageId` nennt den Abschnitt davor. `sessionStartTime` enthält den Start der ganzen Sitzung; bei einer nie aufgeteilten Sitzung ist es `null`. Für eine Nachricht über die ganze Sitzung nehmen Sie den Start aus `{{#if sessionStartTime}}{{sessionStartTime}}{{else}}{{startTime}}{{/if}}` und das Ende aus `endTime`.

Formularantworten einer Nutzung werden über Formular-ID und Feld-ID adressiert, etwa `formSubmissions.12.answers.34.value`. Nur eingereichte Formulare sind enthalten. Notizen, Endzeiten und optionale Benutzerfelder können leer sein oder fehlen. Nutzungs- und Tür-Trigger liefern unterschiedliche Strukturen; prüfen Sie den tatsächlichen Durchlauf, bevor Sie Pfade wählen.

Die Beispiele auf dieser Seite verwenden ein [MQTT-Gerät](devices/mqtt-devices.md) namens „Laser-Status“ mit dem Ereignis „Status“ für das MQTT-Topic `workshop/laser/status`. Kommt die Nachricht `{"temperature":42,"running":true}` an, gibt **Geräteereignis** weiter:

```json
{
  "device": {
    "provider": "mqtt",
    "deviceId": "7",
    "deviceName": "Laser-Status",
    "part": "main",
    "event": "status",
    "data": {
      "topic": "workshop/laser/status",
      "payload": {
        "temperature": 42,
        "running": true
      }
    },
    "observedAt": "2026-12-12T14:00:00.000Z"
  },
  "resource": {
    "id": 7,
    "name": "Lasercutter",
    "type": "machine",
    "metadata": {
      "location": "Halle 2"
    }
  }
}
```

(gekürzt). Der Inhalt einer MQTT-Nachricht wird nach Möglichkeit als JSON gelesen, auch Zahlen, boolesche Werte und Arrays. Andernfalls enthält `payload` den unveränderten Text, etwa `ON`.

Für einen einzelnen Wert wie eine Temperatur ist ein **Zustand** des Geräts einfacher als ein Ereignis: Dann ist der Wert einfach `device.value`.

### Aktive Sitzungen auf gemeinsam genutzten Maschinen

Nutzung gestartet, beendet und übernommen ergänzen die Payload um `activeSessions`. **Projekt gewechselt (Aufteilung)** und **Projekt geändert (ganze Sitzung)** ergänzen es ebenfalls, mit gleichem `before` und `after`, weil an der Maschine keine Sitzung beginnt oder endet. Gezählt werden die veröffentlichten Nutzungssitzungen der Maschine (Aufsichtspersonen zählen nicht):

| Pfad                    | Bedeutung                                                              |
| ----------------------- | ---------------------------------------------------------------------- |
| `activeSessions.before` | Sitzungen vor diesem Start, Ende oder dieser Übernahme                 |
| `activeSessions.after`  | Sitzungen danach. Ein Ende hat `before - 1`; eine Übernahme ist 1 zu 1 |
| `activeSessions.limit`  | **Maximale parallele Sitzungen** der Maschine                          |

Mit einem [Wenn](flows/node-types.md#wenn-if)-Knoten auf `activeSessions.before` = `0` erkennen Sie den ersten Start, mit `activeSessions.after` = `0` das letzte Ende. Beendet ein Start-Flow seine eigene neue Sitzung, meldet das folgende Ende bei `after` die Zahl der schon laufenden Sitzungen (0 bei der ersten).

Bei einem Limit über 1 laufen Starts, Beendigungen, Übernahmen und [Projektwechsel](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln) einer Maschine nacheinander, jeweils vom Beginn über ihre Flows bis zum Abschluss. Zwei gleichzeitige Enden liefern daher genau einmal `after` = 0. Ein Start oder Ende belegt die Maschine, bis sein gesamter Flow abgeschlossen ist. Wer länger als 30 Sekunden warten muss, erhält die Meldung **Maschine ist beschäftigt** und kann es erneut versuchen. Das gilt auch bei mehreren API-Instanzen: Ist `VALKEY_URL` gesetzt, ist der Zug pro Maschine eine Sperre in Valkey (wird erneuert, solange die Änderung läuft, bei Ende freigegeben und läuft etwa 15 Sekunden nach dem Absturz einer Instanz ab), sodass die 30 Sekunden über Instanzen hinweg gelten. Ohne Valkey darf nur eine API-Instanz laufen. Ist Valkey nicht erreichbar, reiht jede Instanz nur ihre eigenen Änderungen ein, und eine startende Instanz wartet bis zu 10 Sekunden auf Valkey und bricht dann unfertige Starts und Enden ab, als wäre sie die einzige Instanz. Gleichzeitig laufende Instanzen brauchen unterschiedliche Instanznamen. Der Instanzname ist `ATTRACCESS_INSTANCE_NAME` oder, wenn die Variable nicht gesetzt ist, Hostname und Port. Bekommen Container bei jedem Neuerstellen einen neuen Hostnamen, geben Sie jeder Instanz einen festen `ATTRACCESS_INSTANCE_NAME`, damit eine neu erstellte Instanz ihre eigenen unfertigen Starts und Enden sofort abbricht statt erst nach etwa 30 Sekunden. Geben Sie nie zwei laufenden Instanzen denselben Instanznamen. Ein Start oder Ende, das ein Neustart des Servers abschneidet, wird abgebrochen und nicht gespeichert: Ein wartender Browser erhält **Start oder Ende unterbrochen**, und seine Flows können schon gelaufen sein; prüfen Sie daher die Maschine, bevor Sie es erneut versuchen. Eine neu startende Instanz (gleicher Instanzname) bricht ihre eigenen unfertigen Starts und Enden sofort ab, sodass ein erneuter Versuch gleich funktioniert. Mit Valkey lässt eine startende Instanz unfertige Starts und Enden anderer laufender Instanzen in Ruhe; ohne Valkey bricht eine neu gestartete Instanz ab, was die alte noch bearbeitet hat. Stürzt eine von mehreren Instanzen ab und kommt nicht zurück, brechen die anderen ihren unfertigen Start oder ihr unfertiges Ende nach etwa 30 Sekunden ab; bis dahin meldet ein erneuter Start oder ein Beenden dieser Sitzung **Maschine ist beschäftigt**. Browser warten ohne kürzeres Timeout auf die Antwort; ein Leser wartet bis zu 60 Sekunden, bleibt angemeldet, während sein Start oder Ende wartet, und zeigt bei einer beschäftigten Maschine oder einem unterbrochenen Start oder Ende seinen allgemeinen Fehler an. Ein fehlgeschlagener Start oder ein fehlgeschlagenes Ende verfälscht den nächsten Wert nicht. Bei einem Limit von 1 ändert sich nichts: Ein zweiter Start wird sofort abgelehnt.

Halten Sie Start- und Ende-Flows kurz: Ein Knoten [Warten](flows/node-types.md#warten), ein Knoten [Auf Gerät warten](flows/device-nodes.md#auf-gerät-warten) oder ein Gerät, das langsam antwortet, lässt alle anderen an der Maschine warten, und nach 30 Sekunden erhalten sie die Meldung **Maschine ist beschäftigt**.

Ein Knoten [Nutzungssitzung beenden](flows/node-types.md#nutzungssitzung-beenden) mit **Die Sitzung eines Benutzers** oder **Alle Sitzungen** in einem Start- oder Ende-Flow wählt die Sitzungen aus, wenn er läuft, und beendet sie direkt nach Abschluss dieses Starts oder Endes, vor dem nächsten Start oder Ende an der Maschine. Die gerade startende Sitzung ist nie darunter. Schlägt der Start oder das Ende fehl, entfallen diese Beendigungen; beendet ein Start-Flow seine eigene neue Sitzung (mit **Die auslösende Sitzung**), laufen sie trotzdem. In einem [Flow zum Projektwechsel](flows/node-types.md#projekt-gewechselt-aufteilung) laufen sie ebenso nach dem Wechsel und entfallen, wenn er fehlschlägt.

#### Beispiel: beim ersten Start einschalten, beim letzten Ende ausschalten

1. **Nutzung gestartet** → **Wenn** `activeSessions.before` `=` `0` → (wahr) **Gerät steuern**: Steckdose einschalten.
2. **Nutzung beendet** → **Wenn** `activeSessions.after` `=` `0` → (wahr) **Gerät steuern**: Steckdose ausschalten.

Ohne die Wenn-Knoten würde die Maschine bei jedem Start erneut eingeschaltet und ausgeschaltet, während andere noch arbeiten. Wenn Admins das Limit über 1 erhöhen, listen die Ressourceneinstellungen im Abschnitt **Ressourcentyp und Verhalten** die Flows auf, die Starts, Beendigungen oder Übernahmen ohne eine solche Prüfung behandeln.

## Pfade und Vorlagen

Ein **Pfad** wählt einen Wert aus. Eine **Vorlage** erzeugt Text. Verwenden Sie die Form, die die jeweilige Einstellung erwartet:

| Einstellung                                 | Beispiel                                          | Bedeutung                                  |
| ------------------------------------------- | ------------------------------------------------- | ------------------------------------------ |
| **Wenn → Wert aus den Daten**               | `device.data.payload.temperature`                 | Temperatur direkt lesen                    |
| **Payload setzen → Schlüssel**              | `reading.temperature`                             | Verschachteltes Feld schreiben             |
| **Variablen lesen → Name in den Daten**     | `limits.temperature`                              | Gespeicherten Wert in dieses Feld kopieren |
| **Gerät steuern → eine Eingabe der Aktion** | `Temperatur: {{device.data.payload.temperature}}` | Text aus den aktuellen Daten erzeugen      |

Setzen Sie keine `{{ }}` um einen **Wenn**-Pfad. Der Vergleichswert ist entweder wörtlicher Text oder ein weiterer Payload-Pfad, je nach Schalter **Vergleichswert aus den Daten lesen**. Er ist keine Vorlage.

### Vorlagensyntax

Einstellungen mit Vorlagenunterstützung verwenden [Handlebars-Ausdrücke](https://handlebarsjs.com/guide/expressions.html).

| Vorlage                               | Ergebnis mit dem Beispiel oben      |
| ------------------------------------- | ----------------------------------- |
| `{{resource.name}}`                   | `Lasercutter`                       |
| `{{device.data.payload.temperature}}` | `42`                                |
| `{{resource.metadata.location}}`      | `Halle 2`                           |
| `{{device.data.payload.missing}}`     | Leerer Text                         |
| `{{json device.data.payload}}`        | `{"temperature":42,"running":true}` |

Verschachtelte Werte verwenden Punkte. Schlüssel, die Punkte oder Leerzeichen enthalten, werden mit Klammern angesprochen: Der Variablenschlüssel `machine.mode` wird mit `{{variables.resource.[machine.mode]}}` gelesen, ein Gerätefeld namens `outdoor temp` mit `{{device.data.payload.[outdoor temp]}}`. Ein numerischer Formularpfad lässt sich als `{{formSubmissions.[12].answers.[34].value}}` schreiben.

Handlebars bietet [eingebaute Hilfsfunktionen](https://handlebarsjs.com/guide/builtin-helpers.html), zum Beispiel:

```handlebars
{{#if device.data.payload.running}}RUNNING{{else}}STOPPED{{/if}}
```

Verwenden Sie **Wenn**-Knoten für Vergleiche und Verzweigungen. Vorlagen erzeugen Text; sie werten keine JavaScript-Ausdrücke wie `{{device.value > 40}}` aus.

### Werte einfügen

Sie müssen Vorlagen nicht tippen. Eine Einstellung, die Vorlagen annimmt, hat im Knotendialog **{ } Wert einfügen**. Es listet:

- die Daten, die beim Schritt ankommen, aus dem [letzten Test](flows/flow-editor.md#einen-flow-testen) oder aus **Eingabedaten laden**,
- die auslösende Ressource (`resource.*`),
- die Flow-, Ressourcen- und globalen Variablen.

Wählen Sie einen Wert, und der Editor setzt die passende Vorlage, etwa `{{resource.name}}`, an der Cursorposition ein. Schlüssel mit Leerzeichen oder Punkten erhalten Klammern. Sie können einen Wert auch aus der Spalte **Eingabe** des Dialogs in das Feld ziehen. Einstellungen, die kein Text sind, etwa Zahlen oder Ein/Aus-Schalter, haben einen Schalter zwischen festem Wert und Vorlage.

### Escaping und JSON

`{{value}}` maskiert Zeichen wie `&` und Anführungszeichen für HTML. `{{{value}}}` gibt unveränderten Text aus. Für JSON-Nachrichten und HTTP-Bodies verwenden Sie die Attraccess-Hilfsfunktion **`json`**. Sie serialisiert einen Wert und gibt ihn ohne HTML-Maskierung aus:

```handlebars
{ "resourceId":
{{json resource.id}}, "resourceName":
{{json resource.name}}, "reading":
{{json device.data.payload}}
}
```

Setzen Sie keine zusätzlichen Anführungszeichen um `{{json resource.name}}`: Die Hilfsfunktion liefert bereits die JSON-Anführungszeichen. Sie verarbeitet auch Objekte, Arrays, Zahlen, boolesche Werte und `null`. Prüfen Sie, dass referenzierte Werte existieren; fehlende Felder können ungültiges JSON erzeugen. Dreifache Klammern allein maskieren weder Text für JSON noch kodieren sie einen Wert für eine URL.

Setzen Sie ein Leerzeichen oder einen Zeilenumbruch zwischen das schließende `}}` einer Vorlage und das schließende `}` eines JSON-Objekts. Direkt nebeneinander als `}}}` können sie einen Handlebars-Parsefehler verursachen.

## Arithmetik und Einheitenumrechnung

Felder mit Vorlagenunterstützung bieten vier Rechenhilfen. Jede erwartet genau zwei Operanden in der Reihenfolge links nach rechts:

| Hilfsfunktion | Beispiel           | Ergebnis |
| ------------- | ------------------ | -------- |
| `add`         | `{{add 2 3}}`      | `5`      |
| `subtract`    | `{{subtract 2 3}}` | `-1`     |
| `multiply`    | `{{multiply 2 3}}` | `6`      |
| `divide`      | `{{divide 3 2}}`   | `1.5`    |

Operanden können feste Zahlen, Payload-Pfade oder Pfade gespeicherter Variablen sein, etwa `{{divide device.value variables.resource.scale}}`. Zahlen und numerische Zeichenketten wie `"1500"` sind erlaubt. Verwenden Sie einen Dezimalpunkt, kein Dezimalkomma. Die Hilfsfunktionen sind überall verfügbar, wo eine Knoteneinstellung Vorlagen unterstützt; **Wenn**-Pfade und feste Einstellungen werten weiterhin keine Vorlagen aus.

### Beispiel: Wh in kWh umrechnen

Angenommen, **Gerätezustand lesen** hat einen Zähler gelesen, der `1500` in Wattstunden angibt. Konfigurieren Sie in **Payload setzen**:

| Schlüssel            | Wertvorlage                    |
| -------------------- | ------------------------------ |
| `reading.energy_kwh` | `{{divide device.value 1000}}` |
| `reading.unit`       | `kWh`                          |

Das Ergebnis enthält `reading.energy_kwh: "1.5"` und `reading.unit: "kWh"`. **Payload setzen** schreibt weiterhin Text. Mit derselben Wertvorlage in **Variablen setzen** speichern Sie das Ergebnis als JSON-Zahl; **Variablen lesen** kopiert sie bei Bedarf in die Payload.

Um die Umrechnung direkt als JSON-Zahl in der Nachricht oder dem Body einer Aktion zu senden, verwenden Sie:

```handlebars
{ "energy_kwh": {{json (divide device.value 1000)}} }
```

Dies ergibt `{ "energy_kwh": 1.5 }`.

Für die Verbrauchsabrechnung in **Zähler melden** einen Zähler **Energy (kWh)** auswählen oder erstellen, **total** wählen und als **Wert** `{{divide device.value 1000}}` verwenden. Zähler speichern und konvertieren keine Einheiten: Namen und Preise müssen zu den gemeldeten Werten passen. Für unveränderte Werte `{{device.value}}` an einen Zähler **Energy (Wh)** melden und dessen Preis passend festlegen. [Zähler](flows/energy-metering.md) erklärt Gesamtstände, Inkremente und Sitzungserfassung.

### Rechenoperationen kombinieren

Verschachteln Sie Hilfsfunktionen mit runden Klammern. Celsius wird beispielsweise so in Fahrenheit umgerechnet:

```handlebars
{{add (divide (multiply device.value 9) 5) 32}}
```

Beim Wert `20` ergibt dies `68`. Die Klammern übergeben das innere numerische Ergebnis an die äußere Hilfsfunktion; sie werten kein beliebiges JavaScript aus. `{{device.value / 1000}}` ist keine gültige Rechensyntax; `{{device.value}} / 1000` erzeugt nur Text wie `1500 / 1000`.

### Ungültige Werte und Genauigkeit

Fehlende Werte, leerer Text, boolesche Werte, `null`, Objekte, Arrays und nicht numerische Zeichenketten führen zu einem Knotenfehler. Division durch null und nicht endliche Ergebnisse, etwa bei Überlauf, führen ebenfalls zum Fehler, statt einen irreführenden Wert auszugeben. Das normale Fehlerverhalten des Knotens gilt; **Payload setzen** stoppt dabei den Flow.

Die Arithmetik verwendet JavaScript-Gleitkommazahlen. Dezimalrechnungen können Rundungsartefakte zeigen, etwa `{{add 0.1 0.2}}` mit dem Ergebnis `0.30000000000000004`. Wenn möglich, den ursprünglichen Dezimalwert oder eine numerische Zeichenkette direkt an **Zähler melden** übergeben und den Preis für diese Werte konfigurieren. Messung und Abrechnung verwenden exakte Berechnungen mit neun Nachkommastellen.

### Exakte Skalierung und Wertzuordnungen

`{{scaleDecimal device.data.payload.count "1/1000"}}` skaliert Dezimalwerte ohne Gleitkomma-Zwischenschritte. Der Faktor kann eine Dezimalzahl oder ein Bruch wie `"5/18"` sein. Das Ergebnis ist Text mit neun Nachkommastellen; bei genau halben Werten wird von null weg gerundet. Mit `precision=2` werden zwei Nachkommastellen verwendet (erlaubter Bereich: 0–18); `min=0` lehnt negative Eingaben vor dem Runden ab.

`{{mapValue device.data.payload.kind '{"box":"12","bag":"3"}'}}` sucht einen Wert in einem JSON-Objekt. Leerzeichen an den Schlüsselrändern werden entfernt; `foldCase=true` prüft zuerst den exakten Schlüssel, dann seine Kleinschreibung. Fehlende Zuordnungen führen zu einem Knotenfehler. `{{scaleDecimal device.data.payload.count (mapValue device.data.payload.kind '{"box":"12","bag":"3"}')}}` rechnet beispielsweise Kisten oder Beutel in einzelne Stücke um.

`{{render "{{#if ready}}{{count}}{{else}}0{{/if}}"}}` wertet eine Vorlagenzeichenkette mit der aktuellen Payload aus. Damit kann eine vollständige Vorlage als Operand einer weiteren Hilfsfunktion dienen. Diese Hilfen funktionieren in allen Vorlagenfeldern und enthalten keine eingebauten Einheitendefinitionen.

## Die Payload ändern

**Payload setzen** erhält vorhandene Felder und schreibt die konfigurierten Einträge **Schlüssel → Wert**. Schlüssel sind feste Pfade; Werte sind Vorlagen. Mit dem Beispiel oben:

| Schlüssel             | Wert                                                      |
| --------------------- | --------------------------------------------------------- |
| `reading.temperature` | `{{device.data.payload.temperature}}`                     |
| `command`             | `{{#if device.data.payload.running}}ON{{else}}OFF{{/if}}` |

Dies ergänzt `reading.temperature` als **Zeichenkette** `"42"` und `command` als `"ON"`. Auch `true`, `42` oder `{{json device.data.payload}}` werden in **Payload setzen** zu Text, nicht zu einem booleschen Wert, einer Zahl oder einem Objekt.

Alle Einträge in einem **Payload setzen**-Knoten lesen dieselbe Eingangs-Payload. Ein Eintrag kann keinen Wert lesen, den ein früherer Eintrag desselben Knotens erzeugt hat. Verwenden Sie einen zweiten Knoten, wenn eine Vorlage vom Ergebnis des ersten abhängt.

### Was Knoten ergänzen und ersetzen

| Knoten                                | Payload für nachfolgende Knoten                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [Geräteknoten](flows/device-nodes.md) | Eingangs-Felder und dazu das Ergebnis unter dem **Namen des Ergebnisses**. Ein älteres Objekt mit diesem Namen wird ganz ersetzt |
| Ein Geräteknoten nach einem Fehler    | Ebenso, dazu `flowError`; siehe [Wenn ein Knoten fehlschlägt](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt)                 |
| **Abrechnungs Position hinzufügen**   | Nur der Posten: `name`, `description`, `externalReference`, `unitPrice`, `quantity`                                              |
| Alle anderen Knoten                   | Eingangs-Felder mit den Änderungen, für die der Knoten da ist                                                                    |

Zwei Geräteknoten mit demselben Namen des Ergebnisses überschreiben sich. Geben Sie ihnen verschiedene Namen, etwa `meter` und `door`, wenn ein späterer Knoten beide braucht.

Wenn ein Ausgang mehrere Knoten verbindet, laufen seine Zweige gleichzeitig. Werden diese Zweige mit demselben Knoten verbunden, läuft dieser einmal je eingehender Verbindung; er führt die Payloads nicht zusammen. Verlassen Sie sich nicht auf eine Reihenfolge zwischen Zweigen.

## Dauerhaft gespeicherte Flow-Variablen

Öffnen Sie **Variablen** im Flow-Editor, um gespeicherte Werte anzusehen, anzulegen, zu bearbeiten oder zu löschen. Der Dialog bietet Text, Zahl, Boolean, Objekt, Array und Null als Typen.

| Geltungsbereich | Sichtbarkeit                                         | Vorlage                                    |
| --------------- | ---------------------------------------------------- | ------------------------------------------ |
| **Flow**        | Nur die Knoten des Flows, zu dem die Variable gehört | `{{variables.flow.step}}`                  |
| **Ressource**   | Alle Flows derselben Ressource                       | `{{variables.resource.targetTemperature}}` |
| **Global**      | Flows aller Ressourcen                               | `{{variables.global.workshopOpen}}`        |

Die drei Geltungsbereiche sind unabhängig. Ein Schlüssel `mode` kann zugleich als Flow-, Ressourcen- und globale Variable existieren; jede wird nur mit ihrem eigenen Geltungsbereich gelesen, ein Zugriff weicht nie auf einen anderen Bereich aus. Schlüssel sind wörtliche Namen: `machine.mode` erzeugt kein verschachteltes Objekt.

Eine **Flow**-Variable gehört zu dem Flow des Knotens, der sie liest oder schreibt. Zwei Flows einer Ressource, die den Schlüssel `step` mit dem Bereich **Flow** schreiben, behalten jeweils ihren eigenen Wert; eine Flow-Variable wird mit ihrem Flow gelöscht. Mit dem Bereich **Ressource** teilen sich die Flows einer Ressource einen Wert, etwa wenn die Flows Seiten einer größeren Automatisierung sind. Nach einer [Verknüpfung](flows/node-types.md#an-flow-senden) in einen anderen Flow sehen die Knoten dieses Flows die Variablen ihres eigenen Flows.

Öffnen Sie **Variablen** in einem Ressourcen-Flow, sehen Sie die globalen Variablen, die der Ressource und die dieses Flows. In einem [globalen Flow](flows/global-flows.md) bietet der Dialog **Flow** und **Global**; ein globaler Flow hat keine eigenen **Ressourcen**-Variablen, seine Knoten können den Ressourcenbereich der auslösenden Ressource aber weiterhin lesen und schreiben.

Bei Objekt-Payloads können Vorlagen gespeicherte Variablen ohne **Variablen lesen** verwenden. Die Werte werden um jede Knotenausführung herum geladen. Sie sind zusätzlicher Vorlagenkontext und normalerweise keine Felder in der protokollierten Payload. **Wenn** liest nur die Payload; kopieren Sie daher eine Variable vor dem Vergleich mit **Variablen lesen** in die Payload.

### Werte mit ihrem Typ speichern

**Variablen setzen** rendert Schlüssel und Wert und versucht anschließend, den Wert als JSON zu lesen. Schlägt das fehl, wird der gerenderte Text gespeichert.

| Wertvorlage                    | Gespeicherter Wert                                     |
| ------------------------------ | ------------------------------------------------------ |
| `42`                           | Zahl `42`                                              |
| `true`                         | Boolescher Wert `true`                                 |
| `null`                         | Null                                                   |
| `{"limit":40}`                 | Objekt                                                 |
| `["ready","busy"]`             | Array                                                  |
| `ready`                        | Text `ready`                                           |
| `"42"`                         | Text `42`                                              |
| `{{json device.data.payload}}` | Die Nachricht aus dem Beispiel mit erhaltenem JSON-Typ |

Mit `{{json someTextField}}` erhalten Sie beliebigen Text als JSON-Zeichenkette. Werte innerhalb eines **Variablen setzen**-Knotens verwenden dessen Eingangskontext; verwenden Sie getrennte Knoten, wenn eine spätere Zuweisung eine aktualisierte Variable lesen soll. Schreibvorgänge ersetzen den gespeicherten Wert. Gleichzeitige Durchläufe können sich gegenseitig überschreiben; dies ist keine atomare Zähleroperation.

### Lesen und auf Änderungen reagieren

**Variablen lesen** kopiert den gespeicherten Wert mit erhaltenem Typ an einen konfigurierten Payload-Pfad. Ein fehlender Schlüssel ergibt einen undefinierten Wert und eine Warnung im Serverprotokoll; der Knoten schlägt deshalb nicht fehl. Prüfen oder initialisieren Sie benötigte Werte vor ihrer Verwendung.

**Variable geändert** startet einen neuen Durchlauf, wenn ein überwachter Wert angelegt oder geändert wird. Derselbe Wert löst keinen erneuten Durchlauf aus; Löschen löst ebenfalls keinen aus. **Auslöse-Quelle** legt fest, welche Schreibvorgänge zählen. **Jede Änderung (auch dieses Flows und dieser Ressource)** zählt auch Schreibvorgänge dieses Flows und seiner Ressource. **Änderungen dieses Flows oder dieser Ressource überspringen** (`exclude-self`) überspringt Änderungen aus der Ressource des Triggers, nicht nur aus demselben Knoten. Eine Überwachung einer **Flow**-Variable löst nur für Knoten dieses Flows aus; `exclude-self` überspringt dann Schreibvorgänge desselben Flows. Vermeiden Sie Zyklen, die den überwachten Wert immer wieder ändern.

## Beispiel: Messwert mit gespeichertem Grenzwert vergleichen

1. Legen Sie unter **Variablen** eine Ressourcenvariable `targetTemperature` vom Typ **Zahl** mit dem Wert `40` an.
2. Fügen Sie **Geräteereignis** mit dem Gerät „Laser-Status“ und seinem Ereignis „Status“ hinzu.
3. Verbinden Sie **Variablen lesen**: Geltungsbereich **Ressource**, Schlüssel `targetTemperature`, **Name in den Daten** `limits.temperature`.
4. Verbinden Sie **Wenn**: **Wert aus den Daten** `device.data.payload.temperature`, Operator `>`, aktivieren Sie **Vergleichswert aus den Daten lesen**, Vergleichswert `limits.temperature`.
5. Verbinden Sie **Wahr** mit **Gerät steuern** und einer Aktion mit Texteingabe, etwa einem [Webdienst](devices/http-devices.md#aktionen) oder einer [MQTT-Nachricht](devices/mqtt-devices.md#aktionen), die Sie angelegt haben. Wählen Sie für den Text **Wert aus dem Flow nutzen** und geben Sie `Laser bei {{device.data.payload.temperature}} °C, Grenze {{limits.temperature}} °C` ein.

Beim Beispielwert `42` sendet der Wahr-Zweig `Laser bei 42 °C, Grenze 40 °C`. **Wenn** wandelt Werte für `>`, `<`, `>=`, `<=` in Zahlen um; Gleichheit und Ungleichheit vergleichen Zeichenketten.

Bei einer festen Grenze brauchen Sie das alles nicht: Legen Sie die Temperatur als Zustand des Geräts an und lassen Sie [**Gerätezustand geändert**](flows/device-nodes.md#gerätezustand-geändert) den Flow mit **Steigt über Grenze** starten.

## Durchläufe prüfen und Fehler finden

Protokolle werden automatisch aufgezeichnet, solange der Flow-Editor geöffnet ist und benutzt wird. Lösen Sie den Flow also aus und öffnen Sie **Flow-Logs**. Prüfen Sie `input` und `output` der Knoteneinträge, um genaue Pfade und Änderungen der Felder zu sehen. Benutzen Sie den Editor 30 Minuten lang nicht, hält Ihre Seite das Logging nicht mehr aufrecht; bewegen Sie die Maus oder drücken Sie eine Taste, um fortzufahren. Details finden Sie unter [Ausführungsprotokolle](flows/flow-editor.md#ausführungsprotokolle). Protokolle bleiben bis zum Verlassen oder Neuladen der Seite sichtbar. Vorher können Sie sie über **Herunterladen** als NDJSON oder reinen Text speichern, etwa für einen Fehlerbericht. Die Datei kann personenbezogene Daten aus den Payloads enthalten.

| Symptom                                       | Prüfen                                                                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Eine Vorlage bleibt leer                      | Feld im Eingang dieses Knotens vorhanden; richtige Trigger-Struktur und richtiger Geltungsbereich                 |
| Eine JSON-Nachricht ist ungültig              | `json` verwenden, keine zusätzlichen Anführungszeichen darum setzen, referenzierte Werte prüfen                   |
| Ein Objekt wird zu `[object Object]`          | Mit `{{json device.data.payload}}` serialisieren                                                                  |
| **Wenn** nimmt den falschen Zweig             | Pfade ohne Klammern; Vergleichspfad-Schalter und Zahlenwerte prüfen                                               |
| Der Wert eines früheren Geräteknotens ist weg | Ein späterer Knoten hat denselben **Namen des Ergebnisses**. Geben Sie jedem einen eigenen                        |
| `{{device.value}}` ist leer                   | Der Wert ist nicht verfügbar: `device.available` und `device.reason` ansehen. `false` und `0` sind echte Werte    |
| Ein Feld enthält `"true"` statt `true`        | **Payload setzen** schreibt Text; **Variablen setzen** und **Variablen lesen** erhalten Typen                     |
| Ein Fehleranschluss wird nie verwendet        | **Bei Fehler** auf **Fehlerausgang nutzen** stellen; siehe [Fehlerverhalten](flows/node-types.md#fehlerverhalten) |

## Siehe auch

- [Geräteknoten](flows/device-nodes.md) — Die genauen Daten jedes Geräteknotens
- [Knotentypen](flows/node-types.md) — Einstellungen, Vorlagenunterstützung und Payload-Verhalten aller Core-Knoten
- [Flow-Editor](flows/flow-editor.md) — Knoten hinzufügen und verbinden
- [Zähler](flows/energy-metering.md) — Zählerwerte lesen und melden
