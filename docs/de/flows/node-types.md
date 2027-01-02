# Knotentypen

<!-- llms-description: Alle eingebauten Flow-Knoten nach Gruppen: Sitzungen, Aktivität, Wartung, Abrechnung, Zähler, Türen, Zustand, Geräte und Ablaufsteuerung. -->

Alle Knoten des Flow-Editors, in den Gruppen des **Knotenkatalogs**. Der Katalog zeigt nur Knoten, die passen: Sitzungsknoten bei Maschinen, Türknoten bei Türen. [Plugins](plugins/overview.md) können eigene Gruppen ergänzen.

Es gibt drei Arten:

```mermaid
flowchart LR
  accTitle: Auslöser starten einen Flow, Verarbeitungsknoten prüfen oder ändern Daten, Aktionen tun etwas
  A["<b>Auslöser</b><br/>startet den Flow"] --> B["<b>Verarbeitung</b><br/>prüft, wartet, ändert Daten"] --> C["<b>Aktion</b><br/>tut etwas"]
```

Unter **Daten** steht, was ein Auslöser weitergibt. Wie Sie das nutzen, steht unter [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md). Jeder Knoten gibt auch die Daten weiter, die bei ihm ankamen, wenn nichts anderes dabeisteht. Einstellungen mit **{ }** können Werte aus dem Flow enthalten.

## Nutzungssitzungen

Nur für Maschinen.

### Nutzung gestartet

Startet, wenn eine Sitzung beginnt. Die Person wartet, bis der Flow fertig ist. Schlägt er fehl, beginnt die Sitzung nicht.

**Daten:** die neue Sitzung: `id`, `startTime`, `startNotes`, `user`, `formSubmissions`, [`activeSessions`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen).

### Nutzung beendet

Startet, wenn eine Sitzung endet, zum Beispiel um den Strom auszuschalten oder einen Abrechnungsposten zu ergänzen. Schlägt der Flow fehl, endet die Sitzung nicht; liegt es an einem Gerät, gibt es [einen Ausweg](resources/usage-tracking.md#wenn-sich-eine-sitzung-nicht-beenden-lässt). Er startet **nicht**, wenn jemand [die Sitzung übernimmt](#nutzung-übernommen).

**Daten:** die Sitzung mit `endTime` und `endNotes`, `formSubmissions`, `activeSessions`. Nach einer [Aufteilung auf Projekte](#projekt-gewechselt-aufteilung) ist `startTime` der Beginn des letzten Teils und `sessionStartTime` der Beginn der ganzen Sitzung.

### Nutzung übernommen

Startet, wenn jemand eine laufende Sitzung übernimmt. **Nutzung gestartet** und **Nutzung beendet** laufen dann nicht.

- Lassen Sie den Strom an: Die Maschine wird weiter genutzt.
- Buchen Sie am Ende einer Sitzung Abrechnungsposten? Dann fügen Sie denselben Knoten auch hier hinzu. Die Posten zahlt die Person, die übergibt.

**Daten:** die Sitzung, die endet, dazu `newUser`, `oldUser`, `takeOverTime`, `activeSessions`. Es gibt kein `endTime`. `formSubmissions` enthält die Antworten der neuen Person.

### Projekt gewechselt (Aufteilung)

Startet, wenn jemand [eine laufende Sitzung auf zwei Projekte aufteilt](resources/usage-tracking.md). Die Maschine läuft weiter, schalten Sie also nichts aus. Schlägt der Flow fehl, bleibt die Sitzung beim alten Projekt. Abrechnungsposten gehören zum Teil, der endet.

**Daten:** der Teil, der endet, dazu `previousUsageId`, `newUsageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `switchTime`, `formSubmissions`, `activeSessions`.

### Projekt geändert (ganze Sitzung)

Startet, wenn jemand die ganze laufende Sitzung einem anderen Projekt zuordnet. Schlägt der Flow fehl, bleibt das Projekt, wie es war.

**Daten:** die laufende Sitzung, dazu `usageId`, `previousProjectId`, `newProjectId`, `previousProject`, `newProject`, `changeTime`, `formSubmissions`, `activeSessions`.

### Aktive Sitzung beenden :id=nutzungssitzung-beenden

Aktion. Beendet eine Sitzung, zum Beispiel nach langer Zeit ohne Aktivität.

| Einstellung         | Bedeutung                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------- |
| **Welche Sitzung**  | Siehe unten                                                                                   |
| **Benutzer-ID** { } | Nur bei **Die Sitzung eines Benutzers**, zum Beispiel `{{user.id}}`                           |
| **Notizen** { }     | Werden als Notizen zum Ende der Sitzung gespeichert                                           |
| **Bei Fehler**      | Standard **Protokollieren und weiter**. Siehe [Wenn ein Knoten fehlschlägt](#fehlerverhalten) |

| **Welche Sitzung**              | Beendet                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| **Die auslösende Sitzung**      | Die Sitzung, um die es in diesem Durchlauf geht. Ohne eine schlägt der Knoten fehl |
| **Die Sitzung eines Benutzers** | Die Sitzung der Person in **Benutzer-ID**. Ohne eine schlägt der Knoten fehl       |
| **Alle Sitzungen**              | Jede Sitzung der Maschine                                                          |

Das Formular am Ende der Nutzung entfällt. Jede beendete Sitzung startet **Nutzung beendet**. In einem Flow zu Beginn oder Ende wirken die letzten beiden erst direkt danach und beenden nie die Sitzung, die gerade beginnt. Im Flow eines Projektwechsels wird **Die auslösende Sitzung** abgelehnt.

## Betrieb & Aktivität

### Inaktivitäts-Timeout erreicht

Startet, wenn an einer genutzten Maschine so lange nichts passiert ist, wie bei **Mindestinaktivität (Minuten)** steht. Geprüft wird einmal pro Minute. Läuft die Sitzung weiter und passiert weiter nichts, startet er nach derselben Zeit wieder. **Aktivität aufzeichnen** und eine neue Sitzung lassen die Zeit von vorn beginnen, ein Neustart von Attraccess ebenso.

**Daten:** nur die Ressource.

### Aktivität aufzeichnen

Aktion. Sagt Attraccess, dass an der Maschine gearbeitet wird, und lässt die Zeit von **Inaktivitäts-Timeout erreicht** von vorn beginnen. Verbinden Sie sie mit etwas, das Arbeit anzeigt, etwa einer Änderung der Leistung. Danach kann nichts folgen.

### Betriebsbeginn aufzeichnen

Aktion. Hält fest, dass die Maschine ab jetzt wirklich läuft. Die Zeit zählt als [Betriebszeit](resources/usage-tracking.md) und lässt sich abrechnen. Verbinden Sie sie mit einem gemessenen Signal, nicht mit dem Beginn einer Sitzung. Siehe das [Rezept](flows/recipes.md#festhalten-wann-die-maschine-wirklich-läuft).

### Betriebsende aufzeichnen

Aktion. Hält fest, dass die Maschine steht. Bis dahin läuft die Betriebszeit weiter, auch über das Ende einer Sitzung hinaus.

### Wartung erstellt

Startet, wenn jemand eine Wartung plant oder ein Wartungsplan eine anlegt. Für Maschinen und Türen.

**Daten:** `maintenance.id`, `maintenance.reason`, `maintenance.startTime`, `maintenance.endTime` (das erwartete Ende, kann leer sein), `event.timestamp`.

### Wartung beendet

Startet, wenn jemand eine Wartung als erledigt markiert. Dass das erwartete Ende verstreicht, startet nichts.

**Daten:** wie oben. `maintenance.endTime` ist der Zeitpunkt, zu dem sie erledigt wurde.

### Wartungsanfrage erstellt

Startet, wenn jemand ein Problem mit einer Ressource meldet.

> [!WARNING]
> Alle, die sich anmelden können, können eine Anfrage stellen. Verbinden Sie nur, was alle auslösen dürfen.

**Daten:** `maintenanceRequest.id`, `.reason`, `.status`, `.createdAt`, `.createdByUser` und `event.timestamp`.

## Abrechnung

### Abrechnungsposten hinzufügen

Aktion für Maschinen; in der App heißt sie „Abrechnungsposition hinzufügen“. Setzt einen Posten auf die Rechnung der Sitzung, zum Beispiel Verbrauchsmaterial. Danach kann nichts folgen. Welche Sitzung das ist, hängt vom Flow ab:

- **Nutzung beendet**, **Nutzung übernommen**, **Projekt gewechselt (Aufteilung)**: die Sitzung oder der Teil, der endet.
- Ein anderer Flow, dessen Daten eine Sitzung nennen (`usageId` oder `id`), zum Beispiel nach einem Tastendruck während der Sitzung: diese Sitzung, solange sie noch läuft und noch nicht abgerechnet ist. Wurde sie inzwischen auf Projekte aufgeteilt, kommt der Posten auf die Rechnung des Teils, der jetzt läuft. Er kommt nie auf eine Sitzung, die jemand anderes danach begonnen hat.
- Ein Flow, dessen Daten keine nennen, zum Beispiel durch ein Gerät, eine Variable oder einen Zähler gestartet: die neueste laufende Sitzung.

| Einstellung          | Bedeutung                                                                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Name**             | Steht auf der Rechnung                                                                                                                                                                   |
| **Einheitspreis**    | Preis für ein Stück                                                                                                                                                                      |
| **Menge**            | Eine ganze Zahl. Ein Wert `quantity` in den Daten ersetzt sie                                                                                                                            |
| **Beschreibung**     | Freiwillig                                                                                                                                                                               |
| **Externe Referenz** | Freiwillig, zum Beispiel eine Artikelnummer. Ist das Feld leer, wird der Wert `externalReference` aus den Daten genommen. Gibt es beides, kann das Feld Werte aus dem Flow enthalten { } |

So rechnen Sie ab, was jemand in ein Formular eingetragen hat: **Nutzung beendet** → **Payload setzen** (`quantity` = die Antwort) → Abrechnungsposten hinzufügen. Kommt derselbe Posten zweimal, werden die Mengen addiert.

### Messung starten

Startet, wenn ein [Zähler](flows/energy-metering.md) zu Beginn einer Sitzung seinen Wert braucht. Führen Sie ihn zu **Messung bereit**. Lässt sich ein Zähler mit Preis nicht lesen, beginnt die Sitzung nicht. Nur im Flow einer Maschine.

| Einstellung            | Standard | Bereich                |
| ---------------------- | -------- | ---------------------- |
| **Zähler**             |          | Auswählen oder anlegen |
| **Timeout (Sekunden)** | 30       | 1–600                  |

**Daten:** `metering.meterId`, `.usageId`, `.userId`, `.kind` (`start`), `.sessionId`, `.operationId`, `.resourceId`, `.requestedAt`.

### Messwert abfragen

Startet, wenn Attraccess den Wert eines Zählers wissen will: regelmäßig und am Ende einer Sitzung. Führen Sie ihn zu **Zähler melden**. Nur im Flow einer Maschine.

| Einstellung                                     | Standard | Bereich                 |
| ----------------------------------------------- | -------- | ----------------------- |
| **Zähler**                                      |          | Auswählen oder anlegen  |
| **Timeout (Sekunden)**                          | 30       | 1–600                   |
| **Zwischenintervall (Minuten)**                 | 1        | 0–1440, 0 = nur am Ende |
| **Versuche für den Endwert**                    | 3        | 1–10                    |
| **Pause zwischen Endwert-Versuchen (Sekunden)** | 5        | 0–120                   |

**Daten:** wie oben, mit `metering.kind` = `interim`, `final` oder `boundary` (jemand beginnt oder endet an einer gemeinsam genutzten Maschine). Außerhalb einer Sitzung ist `usageId` leer.

### Messung bereit

Aktion. Antwortet auf **Messung starten** mit dem Stand des Zählers zu Beginn. Danach kann nichts folgen.

| Einstellung       | Bedeutung                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| **Zähler**        | Derselbe wie in **Messung starten**                                                                       |
| **Basiswert** { } | Der Wert jetzt, zum Beispiel `{{device.value}}`. Nur leer lassen, wenn Sie den Zähler vorher auf 0 setzen |
| **Quelle** { }    | Freiwillig: welches Messgerät es war                                                                      |

### Zähler melden

Aktion. Gibt einem Zähler einen Wert, als Antwort auf **Messwert abfragen** oder wann immer Sie möchten. Nur im Flow einer Ressource. Danach kann nichts folgen.

| Einstellung         | Bedeutung                                                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zähler**          | Welcher Zähler                                                                                                                                  |
| **Meldemodus**      | **Kumulativer Zählerstand**: was der Zähler anzeigt. **Zuwachs**: wie viel dazugekommen ist                                                     |
| **Wert** { }        | Eine Zahl ab 0                                                                                                                                  |
| **Gemessen am** { } | Freiwillig: wann gemessen wurde. Leer heißt jetzt                                                                                               |
| **Quelle** { }      | Freiwillig: welches Messgerät es war                                                                                                            |
| **Nutzungs-ID** { } | Nur für Zähler, die [pro Sitzung gemessen](flows/energy-metering.md#zähler-bei-gemeinsam-genutzten-maschinen) werden, außerhalb eines Messlaufs |

## Zugang & Türen

Nur für Türen. Die Person an der Tür wartet, bis der Flow fertig ist, und sieht einen Fehler, wenn er fehlschlägt. Die Aktion bleibt im Verlauf stehen. Eine Tür, die nur den Zugang prüft, hat nur **Tür entriegelt**.

**Daten aller drei:** `user` (auch mit `user.externalIdentifier`), `event.timestamp`, `usage.start`, `usage.end`.

### Tür entriegelt

Startet, wenn jemand die Tür entriegelt. Verbinden Sie **Gerät steuern**, um das Schloss zu entriegeln.

### Tür verriegelt

Startet, wenn jemand die Tür verriegelt.

### Tür-Falle geöffnet

Startet, wenn jemand die Falle kurz öffnet, zum Beispiel für einen elektrischen Türöffner.

## Zustandsüberwachung

### Gesundheitsstatus geändert

Startet, wenn eine Maschine oder Tür ungesund oder wieder gesund wird, und zwar sofort, ohne die [Karenzzeit](resources/creating-resources.md).

**Daten:** `health.status` (`healthy` oder `unhealthy`), `health.previousStatus`, `health.reason`, `health.identifier` (welche Prüfung), `event.timestamp`.

Für ein einzelnes Gerät nehmen Sie [Geräteerreichbarkeit geändert](flows/device-nodes.md#geräteerreichbarkeit-geändert).

### Gesundheitszustand setzen

Aktion. Markiert die Ressource als gesund oder ungesund. An einer ungesunden Maschine kann niemand eine Sitzung beginnen.

| Einstellung                   | Bedeutung                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Status**                    | **Gesund** oder **Ungesund**                                                                                             |
| **Begründung (optional)** { } | Steht an der Ressource                                                                                                   |
| **Name dieser Prüfung** { }   | Unter **Erweitert**. Geben Sie bei mehreren Prüfungen jeder einen Namen: Gesund ist die Ressource nur, wenn alle es sind |

Werte `health.status`, `health.reason` und `health.identifier` in den Daten ersetzen die Einstellungen. Namen, die mit `plugin:` beginnen, gehören Plugins und werden ignoriert.

### Gesundheits-Lebenszeichen senden

Aktion. Sagt „Ich bin noch da“. Kommt das Lebenszeichen innerhalb von **Timeout (Sekunden)** nicht wieder, wird die Ressource ungesund, mit der **Begründung bei Timeout (optional)**. Geprüft wird einmal pro Minute. Verbinden Sie es mit einer Nachricht, die eine Steuerung regelmäßig sendet.

## Geräte :id=device-nodes

Sechs Knoten arbeiten mit jedem [Gerät](devices/overview.md). Sie haben [eine eigene Seite](flows/device-nodes.md).

| Knoten                                                                               | Was er tut                                                        |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| [Gerätezustand geändert](flows/device-nodes.md#gerätezustand-geändert)               | Startet, wenn sich ein Wert ändert oder eine Grenze überschreitet |
| [Geräteereignis](flows/device-nodes.md#geräteereignis)                               | Startet, wenn etwas passiert, etwa ein Tastendruck                |
| [Geräteerreichbarkeit geändert](flows/device-nodes.md#geräteerreichbarkeit-geändert) | Startet, wenn ein Gerät ausfällt oder wiederkommt                 |
| [Gerätezustand lesen](flows/device-nodes.md#gerätezustand-lesen)                     | Liest einen Wert, etwa einen Energiezähler                        |
| [Auf Gerät warten](flows/device-nodes.md#auf-gerät-warten)                           | Wartet auf einen Wert oder ein Ereignis                           |
| [Gerät steuern](flows/device-nodes.md#gerät-steuern)                                 | Tut etwas: einschalten, entriegeln, eine Nachricht senden         |

## Ablaufsteuerung

### Taste

Auslöser für Maschinen. Zeigt eine Taste mit Ihrer **Beschriftung** auf der Seite der Maschine und auf ihrem Lesegerät. Drücken kann sie nur, wer gerade eine Sitzung hat. Nur im Flow einer Ressource.

**Daten:** die Ressource und `usageId`, die Sitzung der Person, die gedrückt hat.

### Variable geändert

Startet, wenn sich ein [gespeicherter Wert](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen) ändert oder neu angelegt wird. Derselbe Wert noch einmal oder das Löschen startet nichts.

| Einstellung              | Bedeutung                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Überwachte Variablen** | Eine oder mehrere Variablen mit ihrem Geltungsbereich                                                                                               |
| **Auslöse-Quelle**       | Unter **Erweitert**. **Jede Änderung (auch dieses Flows und dieser Ressource)** oder **Änderungen dieses Flows oder dieser Ressource überspringen** |

**Daten:** `change.key`, `change.scope`, `change.previousValue`, `change.newValue`, `change.changedAt`, `change.sourceResourceId` und die überwachten Werte unter `variables`.

> [!WARNING]
> Ein Flow, der die Variable ändert, die er überwacht, kann sich immer wieder selbst starten. Wählen Sie dann **Änderungen dieses Flows oder dieser Ressource überspringen**.

### Warten

Wartet eine Zahl von Sekunden, Minuten oder Stunden und macht dann mit denselben Daten weiter. Ein Neustart von Attraccess beendet das Warten.

> [!WARNING]
> Nach **Nutzung gestartet**, **Nutzung beendet** oder einem Tür-Auslöser wartet auch die Person. Um etwas später zu tun, nehmen Sie das [Rezept mit einer Variablen](flows/recipes.md#die-absaugung-zwei-minuten-nachlaufen-lassen).

### Wenn

Vergleicht zwei Werte und geht bei **Wahr** oder **Falsch** weiter.

| Einstellung                            | Bedeutung                                                     |
| -------------------------------------- | ------------------------------------------------------------- |
| **Wert aus den Daten**                 | Der Pfad des Werts, zum Beispiel `device.value`, ohne `{{ }}` |
| **Operator**                           | Gleich, ungleich, größer, kleiner und so weiter               |
| **Vergleichswert**                     | Ein fester Wert, zum Beispiel `40`                            |
| **Vergleichswert aus den Daten lesen** | Dann ist auch der Vergleichswert ein Pfad                     |

Gleich und ungleich vergleichen Texte, die anderen Zahlen. Ein eingeschalteter Schalter hat den Wert `true`. Um eine gespeicherte Variable zu vergleichen, setzen Sie **Variablen lesen** davor.

### Payload setzen

Ergänzt Werte in den Daten für die folgenden Knoten. Jeder Eintrag hat einen **Schlüssel (Pfad)**, zum Beispiel `reading.temperature`, und einen **Wert** { }. Die Werte sind immer Text. Die Einträge eines Knotens sehen einander nicht; nehmen Sie einen zweiten Knoten, wenn einer auf dem anderen aufbaut.

### Variablen setzen

Speichert Werte, die nach dem Ende des Flows bleiben. Jeder hat einen **Schlüssel** { }, einen **Wert** { } und einen **Geltungsbereich**: **Flow**, **Ressource** oder **Global**. Siehe [Variablen](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen).

### Variablen lesen

Kopiert gespeicherte Werte in die Daten, unter dem **Namen in den Daten**, den Sie wählen. Eine Variable, die es nicht gibt, ergibt einen leeren Wert, keinen Fehler.

### Von Flow empfangen

Hier kommt ein Durchlauf aus einem anderen Flow an. Der Knoten hat einen **Namen** mit bis zu 100 Zeichen.

### An Flow senden

Macht in einem anderen Flow weiter, bei einem oder mehreren Knoten **Von Flow empfangen**. Hier kann danach nichts folgen.

| Einstellung             | Bedeutung                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ziele**               | Nur in globalen Flows: **Gewählte Empfänger** oder **Nach Name**, also jeder Empfänger mit diesem Namen in den Flows der Maschine, um die es geht |
| **Empfänger**           | Die Empfänger, höchstens 64                                                                                                                       |
| **Name des Empfängers** | Für **Nach Name**                                                                                                                                 |

- Der Flow einer Maschine kann an seine eigenen Flows und an globale Flows senden, nicht an andere Maschinen. Sie sehen nur Flows, die Sie bearbeiten dürfen.
- Ein Ziel, das ausgeschaltet, gestoppt oder gelöscht ist, **lässt den Durchlauf fehlschlagen**. Der Editor warnt davor. Ein Ziel, das gerade jemand bearbeitet, wird übersprungen, mit einer Warnung in den Logs.
- **Nach Name** ohne Treffer ergibt nur eine Warnung. So kann ein globaler Flow auch Maschinen bedienen, die den Empfänger nicht haben.
- Ein Durchlauf kann 16 Verknüpfungen nacheinander nehmen und insgesamt 256 Empfänger starten. Mehr schlägt fehl.

Beispiel: Ein globaler Flow sendet nach jeder Sitzung **Nach Name** an `Strom aus`. Jede Maschine mit einem Empfänger `Strom aus` schaltet sich auf ihre eigene Weise ab.

### Fehler

Bricht den Flow mit Ihrer **Fehlermeldung** { } ab. Nach **Nutzung gestartet** beginnt die Sitzung nicht, und die Person sieht die Meldung. Beispiel: `Die Absaugung läuft nicht` nach **Wenn** → **Falsch**.

## Wenn ein Knoten fehlschlägt :id=fehlerverhalten

Die Geräteknoten, **Aktive Sitzung beenden** und manche Knoten von Plugins haben die Einstellung **Bei Fehler**, meist unter **Erweitert**:

| Auswahl                       | Was geschieht                                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Flow abbrechen**            | Der Flow endet. Beginn, Ende oder Türaktion **schlagen auch fehl**. Standard der Geräteknoten                  |
| **Fehlerausgang nutzen**      | Weiter am Fehlerausgang. Verbinden Sie ihn, sonst endet der Flow dort. `{{flowError.message}}` nennt den Grund |
| **Protokollieren und weiter** | Weiter, als wäre nichts passiert. Gut für Nachrichten. Standard von **Aktive Sitzung beenden**                 |

Alle anderen Knoten brechen den Flow ab, wenn sie fehlschlagen. Geräteknoten geben mehr Einzelheiten weiter; siehe [Wenn ein Knoten fehlschlägt](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt).

## Siehe auch

- [Rezepte](flows/recipes.md): Flows zum Nachbauen
- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md): die Daten verwenden
- [Plugins entwickeln](plugins/developing-plugins.md): eigene Knoten ergänzen
