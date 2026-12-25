# Payloads, Variablen & Vorlagen

<!-- llms-description: Wie Daten durch einen Flow laufen: Werte des Auslösers, Vorlagen für Texte, rechnen, Variablen speichern und Fehler finden. -->

Ein Flow trägt Daten mit sich, wie ein Paket, das von Knoten zu Knoten weitergereicht wird. Der Auslöser packt es: wer, welche Maschine, was ist passiert. Jeder Knoten kann hineinsehen, und manche legen etwas dazu. Dieses Paket heißt **Payload**.

```mermaid
flowchart LR
  accTitle: Der Auslöser gibt Person und Maschine weiter, das Lesen eines Geräts ergänzt einen Wert, der letzte Knoten schreibt daraus eine Nachricht
  A["<b>Nutzung beendet</b><br/>user: Ben<br/>resource: Laser"] --> B["<b>Gerätezustand lesen</b><br/>ergänzt device: 1.8 kWh"] --> C["<b>Gerät steuern</b><br/>Ben: 1.8 kWh"]
```

Die Nachricht im letzten Knoten schreiben Sie so:

```handlebars
{{user.displayName}}: {{device.value}} {{device.unit}}
```

Jedes `{{ }}` ist eine Lücke, die der Flow mit einem Wert füllt. Ein Text mit solchen Lücken heißt **Vorlage**.

## Einen Wert in einen Text einsetzen

Sie müssen die Lücken nicht tippen:

1. Öffnen Sie den Knoten und klicken Sie am Feld auf **{ } Wert einfügen**.
2. Wählen Sie einen Wert der ankommenden Daten, der Ressource oder eine Variable. Oder ziehen Sie ihn aus der Spalte **Eingabe** in das Feld.

Die Liste kennt die echten Daten nach einem [Test](flows/flow-editor.md#einen-flow-testen) oder nach **Eingabedaten laden**.

![Ein Knotendialog: links die angekommenen Daten, in der Mitte ein Text mit Werten daraus, rechts das Ergebnis](../../_media/app/de/flows-node-data.webp)

Einstellungen, die kein Text sind, etwa eine Zahl, haben einen Umschalter zwischen einem festen Wert und **Wert aus dem Flow nutzen**.

## Beispiele zum Kopieren

| Sie möchten                        | Schreiben Sie                                                   |
| ---------------------------------- | --------------------------------------------------------------- |
| Wer und wo                         | `{{user.displayName}} nutzt {{resource.name}}`                  |
| Ein Wert mit Einheit               | `{{device.deviceName}}: {{device.value}} {{device.unit}}`       |
| Wh als kWh                         | `{{divide device.value 1000}}`                                  |
| °C als °F                          | `{{add (divide (multiply device.value 9) 5) 32}}`               |
| Verschiedener Text für ein und aus | `{{#if device.value}}läuft{{else}}steht{{/if}}`                 |
| Eine gespeicherte Grenze           | `{{variables.resource.power_limit}}`                            |
| Eine Antwort aus einem Formular    | `{{formSubmissions.[12].answers.[34].value}}`                   |
| Wer übernimmt                      | `{{newUser.displayName}} übernimmt von {{oldUser.displayName}}` |

## Was in den Daten steht

Fast jeder Auslöser fügt die Ressource hinzu: `resource.id`, `resource.name`, `resource.type` und `resource.metadata` (Ihre eigenen Angaben). In einem [globalen Flow](flows/global-flows.md#welche-ressource-ist-gemeint) kann sie fehlen.

| Auslöser                                                       | Werte, die Sie nutzen können                                                                                    |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Nutzung gestartet**, **Nutzung beendet**                     | `user`, `id`, `startTime`, `endTime`, `startNotes`, `endNotes`, `formSubmissions`, `activeSessions`             |
| **Nutzung übernommen**                                         | Dieselben ohne `endTime`, dazu `newUser`, `oldUser`, `takeOverTime`                                             |
| **Tür entriegelt**, **Tür verriegelt**, **Tür-Falle geöffnet** | `user`, `event.timestamp`, `usage.start`, `usage.end`                                                           |
| **Gerätezustand geändert** und die anderen Geräteknoten        | `device.deviceName`, `device.value`, `device.unit` und [mehr](flows/device-nodes.md#was-die-knoten-weitergeben) |
| **Variable geändert**                                          | `change.key`, `change.newValue`, `change.previousValue`                                                         |
| **Gesundheitsstatus geändert**                                 | `health.status`, `health.previousStatus`, `health.reason`                                                       |

Unter [Knotentypen](flows/node-types.md) stehen die Daten jedes Auslösers.

- **Eine Person** (`user`, `newUser`, `oldUser` …) hat `id`, `username`, `firstName`, `lastName` und `displayName`. Nehmen Sie in Nachrichten `displayName`.
- **E-Mail-Adressen und Abrechnungsdaten** sind nicht enthalten, weil Flows ihre Daten an andere Dienste weitergeben können.
- **Antworten aus Formularen** finden Sie über die Nummern von Formular und Feld. Sehen Sie sie in einem Test nach.
- **Nach einer [Aufteilung auf Projekte](resources/usage-tracking.md)** beschreibt **Nutzung beendet** nur den letzten Teil. `sessionStartTime` ist der Beginn der ganzen Sitzung; ohne Aufteilung ist es leer.

### Was Knoten damit machen

| Knoten                                  | Gibt weiter                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| Die meisten Knoten                      | Was ankam                                                                                |
| [Geräteknoten](flows/device-nodes.md)   | Was ankam, dazu ihr Ergebnis unter dem **Namen des Ergebnisses**, normalerweise `device` |
| **Payload setzen**, **Variablen lesen** | Was ankam, dazu die Werte, die Sie eingetragen haben                                     |

Gehen von einem Ausgang mehrere Linien ab, laufen die Zweige gleichzeitig. Sie kommen nicht wieder zusammen: Ein Knoten, zu dem zwei Zweige führen, läuft zweimal.

## Pfade und Vorlagen

Zwei Arten von Einstellungen sehen ähnlich aus, wollen aber Verschiedenes:

| Die Einstellung will                    | Schreiben Sie                     | Zum Beispiel in                                                                                 |
| --------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------- |
| einen **Pfad**: wo ein Wert steht       | `device.value`, **ohne** `{{ }}`  | **Wenn**, der Schlüssel in **Payload setzen**, der **Name in den Daten** in **Variablen lesen** |
| eine **Vorlage**: einen Text mit Werten | `Temperatur: {{device.value}} °C` | Texte und Werte in **Gerät steuern**, **Variablen setzen**, Notizen                             |

- Punkte führen in die Daten hinein: `resource.name` ist der Name der Ressource.
- Namen mit Punkt oder Leerzeichen brauchen Klammern: `{{device.data.payload.[outdoor temp]}}`.
- Ein Wert, den es nicht gibt, ergibt einen leeren Text.
- `{{device.value > 40}}` geht nicht. Vergleichen Sie mit dem Knoten **Wenn**.

Vorlagen nutzen [Handlebars](https://handlebarsjs.com/guide/expressions.html); auch dessen [eingebaute Hilfen](https://handlebarsjs.com/guide/builtin-helpers.html) wie `if` funktionieren.

## Aktive Sitzungen auf gemeinsam genutzten Maschinen

An einer Maschine, die mehrere gleichzeitig nutzen können (**Maximale parallele Sitzungen** über 1), läuft der Flow bei jedem Beginn und Ende. Die Daten sagen, wie viele Sitzungen es gibt:

| Pfad                    | Bedeutung                             |
| ----------------------- | ------------------------------------- |
| `activeSessions.before` | Sitzungen vor diesem Beginn oder Ende |
| `activeSessions.after`  | Sitzungen danach                      |
| `activeSessions.limit`  | Wie viele erlaubt sind                |

```mermaid
flowchart LR
  accTitle: Zwei Personen nutzen die Maschine, der Strom geht mit der ersten an und mit der letzten aus
  A["Anna beginnt<br/>before = 0<br/><b>Strom ein</b>"] --> B["Ben beginnt<br/>before = 1"] --> C["Anna hört auf<br/>after = 1"] --> D["Ben hört auf<br/>after = 0<br/><b>Strom aus</b>"]
```

Prüfen Sie also mit **Wenn**, ob `activeSessions.before` `0` ist, bevor Sie einschalten, und ob `activeSessions.after` `0` ist, bevor Sie ausschalten: [fertiger Flow](flows/recipes.md#für-eine-maschine-die-mehrere-gleichzeitig-nutzen). Die Einstellungen der Maschine listen Flows auf, die das nicht prüfen.

Eine Maschine bearbeitet immer nur einen Beginn oder ein Ende und wartet auf dessen Flows. Wer länger als 30 Sekunden warten muss, sieht **Maschine ist beschäftigt** und kann es noch einmal versuchen. Halten Sie diese Flows deshalb kurz, ohne **Warten**.

Startet der Server mitten in einem Beginn oder Ende neu, wird der Vorgang abgebrochen, und der Browser zeigt **Start oder Ende unterbrochen**. Der Flow kann schon etwas geschaltet haben. Sehen Sie deshalb an der Maschine nach, bevor Sie es noch einmal versuchen.

## Dauerhaft gespeicherte Flow-Variablen

Die Daten eines Durchlaufs sind weg, wenn der Flow zu Ende ist. Eine **Variable** bleibt: Nutzen Sie sie, um sich eine Grenze, einen Messwert oder einen Zustand zu merken.

![Das Fenster mit den Variablen eines Flows](../../_media/app/de/flows-variables.webp)

Klicken Sie in der Werkzeugleiste auf **Variablen**, um sie anzusehen, hinzuzufügen, zu ändern oder zu löschen. Im Flow nehmen Sie **Variablen setzen** und **Variablen lesen** oder lesen sie direkt in einer Vorlage.

| **Geltungsbereich** | Wer sie nutzen kann                         | In einer Vorlage                     |
| ------------------- | ------------------------------------------- | ------------------------------------ |
| **Flow**            | Nur dieser Flow. Wird mit dem Flow gelöscht | `{{variables.flow.message}}`         |
| **Ressource**       | Alle Flows dieser Ressource                 | `{{variables.resource.power_limit}}` |
| **Global**          | Alle Flows                                  | `{{variables.global.workshop_open}}` |

Derselbe Name in zwei Bereichen sind zwei verschiedene Variablen.

- **Variablen setzen** erkennt die Art eines Werts: `42` wird eine Zahl, `true` ein Ja/Nein-Wert, `{"limit":40}` ein Objekt, alles andere ein Text. Schreiben Sie `"42"`, um einen Text zu speichern, und `{{json device.value}}`, um die Art eines Werts zu behalten.
- **Wenn** kann keine Variablen lesen. Kopieren Sie sie vorher mit **Variablen lesen** in die Daten.
- Um auf die Änderung einer Variablen zu reagieren, nehmen Sie den Auslöser [**Variable geändert**](flows/node-types.md#variable-geändert).
- Zwei Durchläufe zur selben Zeit können einander überschreiben. Zählen Sie nicht mit Variablen, sondern mit einem [Zähler](flows/energy-metering.md).

## Beispiel: Messwert mit gespeichertem Grenzwert vergleichen

Eine Maschine darf nicht mehr als 1500 W ziehen. Die Grenze ist eine Variable, damit Sie sie ändern können, ohne den Flow anzufassen.

```mermaid
flowchart LR
  accTitle: Eine Änderung der Leistung startet den Flow, die Grenze wird geholt und verglichen, bei Überschreitung geht eine Nachricht hinaus
  A["Gerätezustand geändert<br/>Leistung"] --> B["Variablen lesen<br/>power_limit → limit"] --> C{"Wenn<br/>Leistung > limit"} -- Wahr --> D["Gerät steuern<br/>Nachricht senden"]
```

1. Klicken Sie auf **Variablen** und fügen Sie `power_limit` hinzu: Geltungsbereich **Ressource**, Typ **Zahl**, Wert `1500`.
2. **Gerätezustand geändert**: die Steckdose, ihre Leistung, **Jede Änderung** mit einer **Mindeständerung** von 20 W.
3. **Variablen lesen**: Schlüssel `power_limit`, Geltungsbereich **Ressource**, **Name in den Daten** `limit`.
4. **Wenn**: `device.value` ist größer als `limit`. Schalten Sie **Vergleichswert aus den Daten lesen** ein.
5. Verbinden Sie **Wahr** mit **Gerät steuern**, wählen Sie Ihren Chat und geben Sie den Text `{{resource.name}} zieht {{device.value}} W, erlaubt sind {{limit}} W` ein.

Ändert sich die Grenze nie, genügt ein Knoten: **Gerätezustand geändert** mit **Steigt über Grenze**.

## Fehler finden

1. [Testen Sie den Flow](flows/flow-editor.md#einen-flow-testen) und sehen Sie nach, welcher Knoten der letzte mit ✓ ist.
2. Öffnen Sie den nächsten Knoten und vergleichen Sie die Spalte **Eingabe** mit Ihren Einstellungen.

| Was Sie sehen                            | Häufige Ursache                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Es läuft nichts                          | Der Flow ist ausgeschaltet, oder jemand bearbeitet ihn. Oder dem Auslöser fehlt eine Einstellung |
| Eine Lücke im Text bleibt leer           | Der Pfad stimmt nicht. Setzen Sie ihn mit **{ } Wert einfügen** ein                              |
| **Wenn** geht immer zu **Falsch**        | `{{ }}` um den Pfad, oder ein Text, wo eine Zahl erwartet wird                                   |
| `&amp;` oder `&quot;` in einer Nachricht | Schreiben Sie drei Klammern: `{{{resource.name}}}`                                               |
| Fehler bei `add`, `divide` …             | Einer der Werte ist leer oder keine Zahl                                                         |

Die [Flow-Logs](flows/flow-editor.md#ausführungsprotokolle) zeigen jeden Schritt mit seinen Daten.

## Nachschlagen: Rechnen

| Schreiben Sie      | Ergebnis |
| ------------------ | -------- |
| `{{add 2 3}}`      | `5`      |
| `{{subtract 2 3}}` | `-1`     |
| `{{multiply 2 3}}` | `6`      |
| `{{divide 3 2}}`   | `1.5`    |

Jede Rechenart nimmt zwei Werte: Zahlen oder Pfade, mit Dezimalpunkt. Setzen Sie eine Rechnung in einer anderen in Klammern: `{{add (multiply device.value 2) 5}}`. Ein leerer Wert, ein Text oder das Teilen durch null ist ein Fehler, und der Flow bricht dort ab. Ergebnisse können winzige Rundungsfehler haben.

Drei weitere Hilfen:

- **Genau umrechnen:** `{{scaleDecimal device.value "1/1000" precision=2}}` multipliziert ohne Rundungsfehler und rundet auf 2 Stellen (0 bis 18, normalerweise 9). `min=0` lehnt negative Zahlen ab.
- **In einer Liste nachschlagen:** `{{mapValue device.value '{"box":"12","bag":"3"}'}}` macht aus `box` eine `12`. Mit `foldCase=true` wird auch die Kleinschreibung gefunden. Ein Wert, der nicht in der Liste steht, ist ein Fehler.
- **Vorlage in einer Vorlage:** `{{render "…"}}` füllt eine Vorlage, sodass eine andere Hilfe das Ergebnis verwenden kann.

## Nachschlagen: JSON und Sonderzeichen

Webdienste erwarten oft JSON. Die Hilfe `json` schreibt einen Wert mit den richtigen Anführungszeichen, **setzen Sie also keine eigenen** darum:

```handlebars
{ "machine": {{json resource.name}}, "value": {{json device.value}} }
```

- Ein Wert, den es nicht gibt, wird zu `null`; das JSON bleibt also gültig.
- Lassen Sie zwischen `}}` und einer schließenden `}` ein Leerzeichen, wie oben.
- `{{value}}` ersetzt Zeichen wie `&` und `"` für Webseiten. `{{{value}}}` schreibt sie unverändert.
- **Payload setzen** schreibt immer Texte: Aus `{{device.value}}` wird `"42"`. Brauchen Sie eine echte Zahl, nehmen Sie **Variablen setzen** und **Variablen lesen**.
- Der Inhalt einer MQTT-Nachricht steht in `device.data.payload`. JSON wird zerlegt, `{{device.data.payload.temperature}}` funktioniert also; alles andere ist ein Text.
