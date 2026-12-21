# Knotentypen

<!-- llms-description: Referenz aller eingebauten Flow-Knoten, gegliedert in Eingabe-Trigger, Verarbeitungs-Knoten und Ausgabe-Aktionen. -->

Diese Referenz beschreibt alle eingebauten Flow-Knoten. Der Editor gruppiert sie nach Zweck, etwa Abrechnung, Geräte und Flow-Steuerung, und zeigt die vom Ressourcentyp unterstützten Knoten. Nutzungs-, Aktivitäts- und Abrechnungsknoten sind für **Maschinen**; Tür-Trigger für **Türen**. Plugins können weitere Knoten mit eigenen Einstellungen ergänzen. Um ein Gerät zu lesen oder zu steuern (Steckdose, Schloss, Sensor, PC, Ihr eigenes HTTP- oder MQTT-Gerät), verwenden Sie die sechs [Geräteknoten](#geräteknoten).

Knoten können in **Ressourcen-Flows**, in [globalen Flows](flows/global-flows.md) oder in beiden verwendet werden. Knoten mit dem Hinweis **Nur Ressourcen-Flows** sind in globalen Flows ausgeblendet, und ein globaler Flow, der einen solchen Knoten enthält, lässt sich weder speichern noch importieren. Alle anderen Knoten funktionieren in beiden. Knoten, die auf eine Ressource wirken (z. B. **Aktive Sitzung beenden** oder **Aktivität aufzeichnen**), benötigen in einem globalen Flow eine auslösende Ressource; siehe [Die auslösende Ressource](flows/global-flows.md#die-auslösende-ressource).

Lesen Sie zuerst [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md) für Pfade, Datentypen und Beispiele. **Vorlage** bezeichnet hier eine Handlebars-Vorlage, die den aktuellen Eingang verwendet. Andere Einstellungen sind wörtliche Werte, sofern nicht anders beschrieben. Objekt-Payloads erhalten Ressourcenkontext; Vorlagen können gespeicherte Variablen lesen.

Felder mit Vorlagenunterstützung bieten auch `add`, `subtract`, `multiply` und `divide`. Syntax und Beispiele finden Sie unter [Arithmetik und Einheitenumrechnung](flows/payloads-variables-templates.md#arithmetik-und-einheitenumrechnung).

Im [Knotendialog](flows/flow-editor.md#knoten-konfigurieren) stehen selten benötigte Einstellungen, etwa **Bei Fehler**, Kennungen und Zeitlimits, im eingeklappten Bereich **Erweitert**; er öffnet sich von selbst, wenn eine davon von ihrem Standardwert abweicht. Einstellungen, die ein Wert der eingehenden Daten ersetzen kann (unten: „`<Pfad>` kann sie überschreiben“), nennt der Kasten **Werte aus den eingehenden Daten**.

## Eingabe-Knoten (Trigger)

Trigger starten einen Durchlauf und geben ihre Ereignisdaten über **Ausgang** weiter. Sie haben keine Eingabe: Ihr Dialog zeigt nur die Einstellungen und die Ausgabe, und es gibt kein **Eingabedaten laden**.

### Button

Typ: `input.button` · Maschinen · Editor: **Taste** · Nur Ressourcen-Flows

Ergänzt einen manuellen Button auf der Ressourcen-Detailseite. **Beschriftung** ist erforderlicher, wörtlicher Text. Die Payload beginnt mit Ressourcenkontext; sie enthält nicht den Benutzer, der den Button gedrückt hat. Der Button kann nur vom Besitzer einer aktiven Nutzungssitzung gedrückt werden.

Beispiel: Button `Relais testen` mit [**Gerät steuern**](flows/device-nodes.md#gerät-steuern) verbinden.

### Nutzung gestartet

Typ: `input.resource.usage.started` · Maschinen

Läuft während eines Nutzungsstarts. Keine Einstellungen. Die Payload enthält Felder der neuen Sitzung an der Wurzel (`id`, `startTime`, `user`, `formSubmissions` usw.) und [`activeSessions`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen). `{{user.username}}` liest den Sitzungsbesitzer. Ein Flow-Fehler kann den Start verhindern; wählen Sie **Bei Fehler** der Geräteknoten entsprechend.

### Nutzung beendet

Typ: `input.resource.usage.stopped` · Maschinen

Läuft während eines Nutzungsendes. Keine Einstellungen. Die Payload enthält die bisherige Sitzung, eingereichte Formulare und Endfelder wie `endTime`, `endNotes` sowie [`activeSessions`](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen). Beispiel: Relais ausschalten oder vor der Abrechnung einen Posten ergänzen. Läuft nicht für eine Sitzung, die durch eine Übernahme endet; siehe [Nutzung übernommen](flows/node-types.md#nutzung-übernommen). Nach einer [Aufteilung auf Projekte](flows/node-types.md#projekt-gewechselt-aufteilung) läuft er einmal und nur für den letzten Abschnitt: `startTime` ist dessen Start, `sessionStartTime` der Start der ganzen Sitzung (`null` ohne Aufteilung). Siehe [Welche Daten ein Trigger liefert](flows/payloads-variables-templates.md#welche-daten-ein-trigger-liefert).

### Nutzung übernommen

Typ: `input.resource.usage.takeover` · Maschinen

Läuft bei Übernahme einer aktiven Sitzung. Keine Einstellungen. Die Payload enthält die bisherige Sitzung sowie `newUser`, `oldUser`, `takeOverTime` und `activeSessions` (immer 1 zu 1). `{{newUser.username}}` liest den neuen Besitzer. Eine Übernahme verwendet diesen Trigger anstelle von **Nutzung gestartet**. Die bisherige Sitzung endet hier, und **Nutzung beendet** läuft für sie nicht. Posten für die bisherige Sitzung (z. B. Verbrauchsmaterial, das Sie sonst beim Beenden ergänzen) erfassen Sie in diesem Flow mit dem Knoten [**Abrechnungs Position hinzufügen**](flows/node-types.md#abrechnungsposten-setzen); sie werden mit der bisherigen Sitzung abgerechnet. Sollen Posten vom Beenden auch bei Übernahmen anfallen, fügen Sie denselben Abrechnungszweig an beiden Triggern hinzu. Die Payload der Übernahme enthält kein `endTime` und kein `endNotes` (verwenden Sie `takeOverTime`), und ihre `formSubmissions` sind die Antworten des neuen Benutzers auf das Übernahmeformular, nicht auf das Beendigungsformular; ein kopierter Zweig muss seine Werte von dort lesen. Physische Effekte wie das Ausschalten eines Relais gehören nicht an diesen Trigger, denn die Maschine bleibt beim neuen Benutzer in Nutzung.

### Projekt gewechselt (Aufteilung)

Typ: `input.resource.usage.project-switched` · Maschinen

Im Editor heißt der Trigger **Projekt gewechselt (Aufteilung)**. Läuft, wenn jemand die eigene laufende Sitzung mit **Ab jetzt aufteilen** [auf Projekte aufteilt](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln). Keine Einstellungen. Die Maschine läuft weiter: **Nutzung gestartet**, **Nutzung beendet** und **Nutzung übernommen** laufen dabei nicht. Ein Flow, der auf jeden Projektwechsel reagieren soll, braucht daher diesen Trigger und **Projekt geändert (ganze Sitzung)**. Schalten Sie hier nicht den Strom ab.

Die Payload enthält den Abschnitt, der endet (`id` ist seine ID), sowie `previousUsageId` (dieselbe), `newUsageId` (die Fortsetzung), `previousProjectId` und `newProjectId` (`null` ohne Projekt), `previousProject`, `newProject`, `switchTime`, `activeSessions` (vorher und nachher gleich) und `formSubmissions` mit den Antworten der [Formulare zum Projektwechsel](forms/overview.md). [**Abrechnungs Position hinzufügen**](flows/node-types.md#abrechnungsposten-setzen) ergänzt den Abschnitt, der endet.

Schlägt dieser Flow fehl, wird der gesamte Wechsel abgelehnt und die Sitzung läuft unter dem alten Projekt weiter. [**Nutzungssitzung beenden**](flows/node-types.md#nutzungssitzung-beenden) mit **Die auslösende Sitzung** wird aus demselben Grund abgelehnt (es würde eine weiterlaufende Maschine stoppen); **Die Sitzung eines Benutzers** und **Alle Sitzungen** beenden die gewählten Sitzungen nach dem Wechsel, die gewechselte als ihre Fortsetzung.

### Projekt geändert (ganze Sitzung)

Typ: `input.resource.usage.project-reassigned` · Maschinen

Läuft, wenn jemand [die ganze eigene laufende Sitzung](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln) einem anderen Projekt zuordnet. Keine Einstellungen. Der Nutzungseintrag läuft weiter; nichts wird gestartet, beendet oder abgerechnet. **Projekt gewechselt (Aufteilung)** läuft dabei nicht. Schalten Sie hier nicht den Strom ab.

Die Payload enthält die laufende Sitzung (Stand vor der Änderung) sowie `usageId`, `previousProjectId` und `newProjectId` (`null` ohne Projekt), `previousProject`, `newProject`, `changeTime`, `activeSessions` (vorher und nachher gleich) und `formSubmissions` mit den Antworten der [Formulare zur Projektänderung (ganze Sitzung)](forms/overview.md). [**Abrechnungs Position hinzufügen**](flows/node-types.md#abrechnungsposten-setzen) ergänzt die laufende Sitzung.

Schlägt dieser Flow fehl, wird die Änderung abgelehnt und die Sitzung behält ihr Projekt. [**Nutzungssitzung beenden**](flows/node-types.md#nutzungssitzung-beenden) mit **Die auslösende Sitzung** wird aus demselben Grund abgelehnt; **Die Sitzung eines Benutzers** und **Alle Sitzungen** beenden die gewählten Sitzungen nach der Änderung.

### Tür entriegelt

Typ: `input.resource.door.unlocked` · Türen

Läuft bei einer Entriegelungsaktion. Keine Einstellungen. Die Payload enthält `event.timestamp`, `usage.start`, `usage.end`, `user.id`, `user.username`, `user.externalIdentifier`. Beispiel: das Schloss mit [**Gerät steuern**](flows/device-nodes.md#gerät-steuern) entriegeln.

Eine Türaktion wartet auf ihre Flows. Schlägt ein Knoten mit **Flow abbrechen** fehl oder läuft ein **Fehler**-Knoten, sieht die Person an der Tür den Fehler in der Web-App, am Attractap oder am Leser des Plugins. Die Aktion bleibt im Nutzungsverlauf. Das gilt ebenso für **Tür verriegelt** und **Tür-Falle geöffnet**.

### Tür verriegelt

Typ: `input.resource.door.locked` · Türen

Läuft bei einer Verriegelungsaktion. Keine Einstellungen. Verwendet dieselbe Payload-Struktur wie **Tür entriegelt**. Beispiel: das Schloss mit **Gerät steuern** verriegeln.

### Tür-Falle geöffnet

Typ: `input.resource.door.unlatched` · Türen

Läuft beim kurzen Öffnen der Türfalle. Keine Einstellungen. Verwendet dieselbe Payload-Struktur wie **Tür entriegelt**. Beispiel: mit **Gerät steuern** einen Impuls an einen elektrischen Türöffner senden.

### Gesundheitsstatus geändert

Typ: `input.resource.health.changed` · Alle Ressourcen · Ressourcen- und globale Flows

Läuft, wenn sich der Gesundheitsstatus einer Ressource tatsächlich ändert; eine Meldung mit unverändertem Status löst nicht aus. Die [Karenzzeit der Zustandsbenachrichtigungen](resources/creating-resources.md#zustandsbenachrichtigungen) der Ressource verzögert ihn nicht. Keine Einstellungen. Die Payload enthält den Ressourcenkontext und `health: { identifier, status, previousStatus, reason }`. Beispiel: In einem globalen Flow einen [Webdienst benachrichtigen, den Sie angelegt haben](devices/http-devices.md#ein-gerät-mit-web-schnittstelle), sobald eine beliebige Ressource nicht mehr gesund ist. Für den Zustand eines Geräts gibt es [Geräteerreichbarkeit geändert](flows/device-nodes.md#geräteerreichbarkeit-geändert).

| Feld                    | Beschreibung                                       |
| ----------------------- | -------------------------------------------------- |
| `health.identifier`     | Kennung der Gesundheitsquelle                      |
| `health.status`         | Neuer Status                                       |
| `health.previousStatus` | Status vor der Änderung                            |
| `health.reason`         | Mit der Änderung gemeldeter Grund, falls vorhanden |

### Wartung erstellt

Typ: `input.resource.maintenance.created` · Alle Ressourcen · Ressourcen- und globale Flows

Läuft, wenn eine Wartung erstellt wird, manuell oder durch einen Wartungsplan. Keine Einstellungen. Die Payload enthält den Ressourcenkontext und `maintenance: { id, reason, startTime, endTime }`, wobei `endTime` das erwartete Ende ist (oder `null`).

### Wartung beendet

Typ: `input.resource.maintenance.finished` · Alle Ressourcen · Ressourcen- und globale Flows

Läuft, wenn eine Wartung abgeschlossen (als erledigt markiert) wird. Eine Wartung endet nie durch Zeitablauf: Weder ihr Start noch ihr erwartetes Ende lösen einen Trigger aus. Keine Einstellungen. Verwendet dieselbe Payload-Form wie **Wartung erstellt**, mit `endTime` gleich der Abschlusszeit.

### Wartungsanfrage erstellt

Typ: `input.resource.maintenance-request.created` · Alle Ressourcen · Ressourcen- und globale Flows

Läuft, wenn eine Wartungsanfrage für eine Ressource gestellt wird. Keine Einstellungen. Die Payload enthält den Ressourcenkontext und `maintenanceRequest: { id, reason, status, createdAt, createdByUser }`; `createdByUser` ist `{ id, username }` oder `null`. Es sind nur für Benutzer sichtbare Felder enthalten.

> [!WARNING]
> Jeder angemeldete Benutzer kann für eine Ressource eine Wartungsanfrage stellen. Dieser Trigger kann also von jedem angemeldeten Benutzer ausgelöst werden. Verbinden Sie ihn nicht mit Aktionen, die nicht jeder Benutzer auslösen dürfte.

### Keine Aktivität

Typ: `input.resource.activity.no-activity` · Maschinen · Editor: **Inaktivitäts-Timeout erreicht**

**Minimale Inaktivität (Minuten)** (`minInactivityMinutes`) ist eine positive ganze Zahl. Läuft nur bei einer aktiven, finalisierten Nutzungssitzung. Die Prüfung erfolgt einmal pro Minute und ist kein präziser Timer. Die Payload beginnt nur mit Ressourcenkontext.

**Aktivität verfolgen** setzt den Timer aller Keine-Aktivität-Knoten der Maschine zurück. Jeder Keine-Aktivität-Knoten hat pro Maschine seinen eigenen Zeitplan und löst erneut aus, solange die Sitzung inaktiv bleibt: Bei einem Knoten mit 5 und einem mit 10 Minuten löst der erste nach 5, 10, 15 … Minuten aus, der zweite nach 10, 20 … Minuten. Das Auslösen eines Knotens setzt die anderen nicht zurück, und Knoten in [globalen Flows](flows/global-flows.md) und im Flow der Ressource beeinflussen sich nicht gegenseitig. Frühere Versionen setzten den Timer der Maschine für alle Keine-Aktivität-Knoten zurück, sobald einer davon auslöste; im Beispiel löste der 10-Minuten-Knoten deshalb nie aus. Aktivitätszeiten liegen im Arbeitsspeicher und werden nach Serverneustart neu initialisiert. Beispiel: mit **Nutzungssitzung beenden** für automatische Abschaltung verbinden.

### Variable geändert

Typ: `input.variable.changed`

| Einstellung                          | Beschreibung                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Überwachte Variablen** (`watches`) | Mindestens ein festes Paar aus Schlüssel und Geltungsbereich (`flow`, `resource` oder `global`)                                 |
| **Trigger-Quelle** (`source`)        | `any` (Standard) oder `exclude-self`, das Änderungen aus dieser Ressource überspringt (bei einer Flow-Variable aus diesem Flow) |

Die Payload enthält `change: { scope, key, previousValue, newValue, changedAt, sourceResourceId }` und die Variablen, die der Knoten sehen kann, unter `variables.flow` / `variables.resource` / `variables.global`. Anlegen zählt als Änderung; identische Schreibvorgänge und Löschen lösen nicht aus. Flow-Variablen gelten nur für diesen Flow, Ressourcenvariablen für diese Ressource; globale können ressourcenübergreifend auslösen.

Beispiel: globale Variable `workshopOpen` überwachen, mit **Variablen lesen** kopieren und mit **Wenn** verzweigen. Siehe [dauerhaft gespeicherte Variablen](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen) für Vorlagenzugriff und das Vermeiden von Schleifen.

### Messung starten

Typ: `input.resource.metering.start` · Maschinen · Nur Ressourcen-Flows

Einen vordefinierten **Zähler** auswählen oder einen mit einem Namen erstellen. Bereitet diesen Zähler vor, bevor eine erfasste Sitzung startet oder übernommen wird. **Zeitlimit (Sekunden)**: 1–600, Standard **30**. Der Zweig muss **Messung bereit** erreichen. Kann ein kostenpflichtiger Zähler nicht initialisiert werden, startet die Sitzung nicht.

Die Payload enthält `metering: { sessionId, meterId, operationId, resourceId, usageId, userId, kind, requestedAt }` mit `kind: "start"`. `userId` ist die Person der Sitzung. Beispiel: einen Gesamtzähler mit [**Gerätezustand lesen**](flows/device-nodes.md#gerätezustand-lesen) lesen und als Basiswert melden. Siehe [Zähler](flows/energy-metering.md).

### Messwert abfragen

Typ: `input.resource.metering.collect` · Maschinen · Nur Ressourcen-Flows

| Einstellung                                     | Bereich / Standard                                   |
| ----------------------------------------------- | ---------------------------------------------------- |
| **Zähler**                                      | Vordefinierten Zähler auswählen oder einen erstellen |
| **Zeitlimit (Sekunden)**                        | 1–600 / **30**                                       |
| **Zwischenintervall (Minuten)**                 | 0–1440 / **1**; `0` deaktiviert regelmäßige Abfragen |
| **Versuche für den Endwert**                    | 1–10 / **3**                                         |
| **Pause zwischen Endwert-Versuchen (Sekunden)** | 0–120 / **5**                                        |

Läuft regelmäßig, auch außerhalb von Sitzungen, und für Endwerte beim Sitzungsende. Die Payload enthält dieselben Messfelder wie **Messung starten**, mit `kind: "interim"`, `"final"` oder `"boundary"` (eine Messung eines geteilten Zählers beim Start oder Ende einer Sitzung auf einer gemeinsam genutzten Maschine). Ohne Sitzung sind `sessionId` und `usageId` null. Mit **Zähler melden** für denselben Zähler verbinden. Regelmäßige Messungen aktualisieren Gesamtverbrauch und laufende Sitzung; nur Sitzungsverbrauch wird abgerechnet. Siehe [Zähler](flows/energy-metering.md) für Aktualität und ausstehende Gebühren.

## Verarbeitungs-Knoten

### Warten

Typ: `processing.wait`

**Dauer** ist eine positive ganze Zahl; **Einheit** ist `seconds`, `minutes` oder `hours`. Pausiert diesen Zweig und gibt die unveränderte Payload über **Ausgang** weiter. Die Einstellungen sind feste Werte, keine Vorlagen.

### Wenn (If)

Typ: `processing.if`

| Einstellung                             | Beschreibung                                                   |
| --------------------------------------- | -------------------------------------------------------------- |
| **Payload-Pfad** (`path`)               | Fester Pfad im Eingang, etwa `device.value`                    |
| **Operator** (`comparisonOperator`)     | `=`, `!=`, `>`, `<`, `>=`, `<=`                                |
| **Vergleichswert**                      | Wörtlicher Text oder ein zweiter Pfad bei aktiviertem Schalter |
| **Vergleichswert ist ein Payload-Pfad** | Standard **aus**                                               |

Gibt die unveränderte Payload über **Wahr** (`output-true`) oder **Falsch** (`output-false`) weiter. Gleichheit vergleicht Zeichenketten; geordnete Vergleiche wandeln beide Werte in Zahlen um. Fehlende Pfade ergeben leeren Text; ungültige Zahleneingaben werden `NaN`, geordnete Vergleiche damit falsch. Diese Felder rendern keine Vorlagen.

Beispiel: Pfad `device.value`, Operator `>`, fester Vergleichswert `40`. Ein eingeschalteter Schalter hat den Wert `true`: Vergleichen Sie mit `=` und `true`. Gespeicherte Variablen vor dem Vergleich mit **Variablen lesen** in die Payload kopieren.

### Payload setzen

Typ: `processing.set-payload`

Konfigurieren Sie **Einträge**, jeweils mit festem **Schlüssel (Pfad)** und **Wertvorlage**. Erhält vorhandene Felder und schreibt gerenderte **Zeichenketten** an die Pfade, dann Weitergabe über **Ausgang**.

Beispiel: Schlüssel `reading.temperature`, Wert `{{device.value}}`. Alle Einträge lesen die Eingangs-Payload; abhängige Zuweisungen benötigen getrennte Knoten. Dieser Knoten speichert keine dauerhaften Variablen und liest Werte nicht als JSON. Siehe [Die Payload ändern](flows/payloads-variables-templates.md#die-payload-ändern).

### Variablen setzen

Typ: `processing.variables.set`

Konfigurieren Sie mindestens eine **Variable** mit **Schlüsselvorlage**, **Wertvorlage** und festem **Geltungsbereich** (`flow`, `resource` oder `global`). Liest gültige gerenderte Werte als JSON, sonst speichert er Text. Die weitergegebene Payload bleibt unverändert; gespeicherte Werte sind für Vorlagen nachfolgender Knoten verfügbar.

Beispiel: Ressourcenschlüssel `lastReading`, Wert `{{json device.value}}` speichert einen Wert eines Geräts mit erhaltenem Typ. Änderungen können **Variable geändert** auslösen. Abhängige Schreibvorgänge auf mehrere Knoten verteilen. Siehe [Werte mit ihrem Typ speichern](flows/payloads-variables-templates.md#werte-mit-ihrem-typ-speichern).

### Variablen lesen

Typ: `processing.variables.get`

Konfigurieren Sie mindestens eine **Variable** mit **Schlüsselvorlage**, festem **Geltungsbereich** und festem **Name in den Daten**. Kopiert den gespeicherten Wert mit seinem ursprünglichen Typ an den Pfad. Erhält andere Felder und gibt über **Ausgang** weiter.

Beispiel: Ressourcenschlüssel `targetTemperature` → `limits.temperature`. Eine fehlende Variable ergibt ein undefiniertes Feld und eine Serverwarnung; sie stoppt den Flow nicht.

### Von Flow empfangen

Typ: `link.in`

Einstiegspunkt für Durchläufe, die aus einem anderen Flow gesendet werden. Er hat keinen Eingang und startet nie von allein einen Durchlauf. **Name** (erforderlich, höchstens 100 Zeichen) ist das, wonach **An Flow senden** sucht. Namen müssen nicht eindeutig sein: Ein Sendeknoten „nach Name“ erreicht jeden Empfänger mit diesem Namen. **Ausgang** gibt die Payload aus, die der sendende Knoten erhalten hat.

### An Flow senden

Typ: `link.out`

Setzt den Durchlauf an einem oder mehreren **Von Flow empfangen**-Knoten fort. Er hat einen Eingang und keinen Ausgang; Linien auf einer Arbeitsfläche bleiben innerhalb eines Flows, Verknüpfungen verbinden Flows.

| Einstellung             | Beschreibung                                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ziele**               | **Gewählte Empfänger** (Standard): Empfänger selbst wählen. **Nach Name** (nur globale Flows): alle Empfänger mit einem Namen in den Flows der Ressource des Durchlaufs |
| **Empfänger**           | Gewählte Empfänger: die Empfänger, mindestens einer. Bei mehreren läuft der Durchlauf an jedem weiter, wie bei einem Knoten mit mehreren ausgehenden Linien             |
| **Name des Empfängers** | Nach Name: der gesuchte Name, erforderlich                                                                                                                              |

Ein Ressourcen-Flow kann an Empfänger in den Flows **seiner eigenen Ressource** (auch seinem eigenen Flow) und in **globalen Flows** senden, nie an Flows einer anderen Ressource. Ein globaler Flow kann an Empfänger in anderen globalen Flows und in Ressourcen-Flows senden. Das Speichern eines Ziels im Flow einer anderen Ressource wird abgelehnt, ebenso ein Ziel, das die angemeldete Person nicht verwalten darf.

Jeder Empfänger erhält eine eigene Kopie der Payload und läuft im selben Durchlauf und derselben Transaktion wie der Sender; seine Logeinträge nennen den Flow, in dem sie liefen. Ein Empfänger in einem Ressourcen-Flow wirkt auf die Ressource dieses Flows, ein Empfänger in einem globalen Flow auf die Ressource, für die dieser Durchlauf läuft. Empfänger laufen nebeneinander.

- **Ausgeschalteter Ziel-Flow:** Der Durchlauf schlägt am Sendeknoten fehl, wie bei jedem fehlschlagenden Knoten, und keines der Ziele läuft.
- **Gelöschter Empfänger oder Flow:** Das Löschen verhindert das Speichern nicht, ein Sendeknoten kann also auf Gelöschtes zeigen. Der Durchlauf schlägt fehl, sobald er dieses Ziel erreicht. Der Editor warnt vor Zielen, die es nicht mehr gibt, und vor Zielen in ausgeschalteten Flows.
- **Nach Name ohne Treffer:** Der Durchlauf endet mit einer Warnung im Log und schlägt nicht fehl, damit ein globaler Flow auch Ressourcen bedienen kann, die den Empfänger nicht haben. Liegt ein passender Empfänger in einem ausgeschalteten Flow, schlägt der Durchlauf fehl. Ein Durchlauf ohne Ressource schlägt ebenfalls fehl.
- **Schleifen:** Ein Durchlaufpfad darf höchstens 16 Verknüpfungen passieren. Eine weitere lässt den Durchlauf fehlschlagen.

Beispiel: Ein globaler Flow sendet nach Name `Ausschalten`, wenn die Sitzung irgendeiner Maschine endet; jede Maschine mit einem **Von Flow empfangen** namens `Ausschalten` schaltet sich in ihrem eigenen Flow ab.

### Fehler

Typ: `processing.error`

**Fehlermeldungsvorlage** ist erforderlich. Rendert die Nachricht und löst einen Flow-Fehler aus. Kein Ausgang. Beispiel: `Zähler für {{resource.name}} nicht verfügbar` an einem **Wenn → Falsch**-Zweig.

## Geräteknoten

Sechs Knoten arbeiten mit jedem [Gerät](devices/overview.md). Sie haben [eine eigene Seite](flows/device-nodes.md) mit allen Einstellungen, Ausgängen und den Daten, die sie weitergeben.

| Knoten                                                                               | Typ                            | Was er tut                                                                               |
| ------------------------------------------------------------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------- |
| [Gerätezustand geändert](flows/device-nodes.md#gerätezustand-geändert)               | `input.device.state-changed`   | Startet einen Flow, wenn sich ein Wert ändert oder eine Grenze überschreitet             |
| [Geräteereignis](flows/device-nodes.md#geräteereignis)                               | `input.device.event`           | Startet einen Flow, wenn etwas passiert, etwa ein Tastendruck oder eine MQTT-Nachricht   |
| [Geräteerreichbarkeit geändert](flows/device-nodes.md#geräteerreichbarkeit-geändert) | `input.device.health-changed`  | Startet einen Flow, wenn ein Gerät nicht mehr oder wieder erreichbar ist                 |
| [Gerätezustand lesen](flows/device-nodes.md#gerätezustand-lesen)                     | `processing.device.read-state` | Liest einen Wert, etwa einen Energiezähler                                               |
| [Auf Gerät warten](flows/device-nodes.md#auf-gerät-warten)                           | `processing.device.wait`       | Wartet auf einen Wert oder ein Ereignis                                                  |
| [Gerät steuern](flows/device-nodes.md#gerät-steuern)                                 | `output.device.control`        | Führt eine Aktion aus, etwa „Einschalten“ oder eine HTTP-Anfrage, die Sie angelegt haben |

Die früheren Knoten für MQTT-Nachrichten, HTTP-Anfragen und PCs gibt es nicht mehr: Das Update auf Attraccess 2.1 hat sie umgewandelt. Die Knoten der Plugins Matter, Shelly und WAGO wurden entfernt und müssen mit Geräteknoten neu aufgebaut werden. Siehe [Aktualisierung](installation/updating.md#flows-arbeiten-jetzt-mit-geräten).

## Ausgabe-Knoten (Aktionen)

Aktionen mit **Ausgang** können nachfolgende Knoten ausführen. Abrechnungsposten, Aktivitätsaufzeichnung und Messabschluss haben im Core-Katalog keinen ausgehenden Anschluss.

### Fehlerverhalten

**Gerätezustand lesen**, **Auf Gerät warten**, **Gerät steuern** und **Aktive Sitzung beenden** haben die Einstellung **Bei Fehler** (`failureBehavior`). Knoten von Plugins können sie ebenfalls anbieten:

| Auswahl                                            | Ergebnis                                                                                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Flow abbrechen** (`fail-flow`)                   | Beendet den Flow mit einem Fehler; kann den Start oder das Ende einer Sitzung abbrechen oder die Türaktion fehlschlagen lassen. Standard der Geräteknoten |
| **Fehlerausgang nutzen** (`failure-output`)        | Macht am Fehlerausgang weiter, mit `flowError: { kind, message }`                                                                                         |
| **Protokollieren und weiter** (`log-and-continue`) | Protokolliert den Fehler und macht am normalen Ausgang weiter. Standard von **Aktive Sitzung beenden**                                                    |

`flowError.kind` ist `transport-dispatch`, `acknowledgement-timeout`, `controller-rejection` oder `node-failure`. `{{flowError.message}}` liest die Meldung nach dem Fehlerausgang. Den Fehlerausgang zu verbinden genügt nicht; wählen Sie ihn unter **Bei Fehler**. Ist er gewählt, aber nicht verbunden, endet der Zweig dort. Ist der Fehlerausgang verbunden, nutzt **Bei Fehler** ihn aber nicht, warnt der Editor unter dem Knoten; die Schaltfläche **Fehlerausgang nutzen** stellt die Einstellung mit einem Klick um.

Ein Geräteknoten setzt außerdem sein Ergebnis mit dem, was über den Fehler bekannt ist. So geht nie ein früherer Wert als neuer durch; siehe [Wenn ein Knoten fehlschlägt](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt).

### Abrechnungsposten setzen

Typ: `output.resource.billing.calculation.set-additional-items` · Maschinen · Editor: **Abrechnungs Position hinzufügen**

Jeder Knoten ergänzt **einen Posten**, keine Liste.

| Einstellung                   | Beschreibung                                                     |
| ----------------------------- | ---------------------------------------------------------------- |
| **Name**                      | Erforderlicher wörtlicher Text                                   |
| **Einzelpreis** (`unitPrice`) | Ganzzahliger Abrechnungsbetrag; der Editor zeigt ihn als Währung |
| **Menge**                     | Positive ganze Zahl; das Wurzelfeld `quantity` überschreibt sie  |
| **Beschreibung**              | Optionaler wörtlicher Text                                       |
| **Externe Referenz**          | Optional; Sonderregel unten beachten                             |

Verwendet die Nutzungs-ID im Wurzelfeld `id`, falls vorhanden, sonst die aktive Sitzung dieser Ressource. Benötigt eine ausstehende Abrechnung oder eine Nutzungs-Lebenszyklusaktion; ohne passende Sitzung/Transaktion schlägt er fehl. Bei passenden vorhandenen Posten werden Mengen addiert. Die Ausgabedaten sind das Postenobjekt und ersetzen die ursprüngliche Payload; der Katalog bietet keinen ausgehenden Anschluss.

Die externe Referenz verwendet ein Wurzelfeld `externalReference` vom Typ Text als Override, falls vorhanden. Ist dieses Feld vorhanden **und** eine nicht leere Referenz am Knoten konfiguriert, wird stattdessen die konfigurierte Referenz als Vorlage gerendert. Ohne das Payload-Feld bleibt die konfigurierte Referenz wörtlich. Name, Beschreibung und Einzelpreis rendern keine Vorlagen.

Beispiel: Formularantwort mit **Payload setzen** nach `quantity` übertragen, dann bei **Nutzung beendet** einen Verbrauchsmaterialposten ergänzen. Eine Übernahme führt **Nutzung beendet** nicht aus; ergänzen Sie denselben Knoten im Flow [**Nutzung übernommen**](flows/node-types.md#nutzung-übernommen), wenn auch übernommene Sitzungen abgerechnet werden sollen. Seine Posten werden mit der bisherigen Sitzung abgerechnet.

### Nutzungssitzung beenden

Typ: `output.resource.usage.end-session` · Maschinen · Editor: **Aktive Sitzung beenden**

**Notizen** ist eine optionale Vorlage. **Bei Fehler** folgt dem gemeinsamen Verhalten. **Welche Sitzung** legt fest, was beendet wird:

- **Die auslösende Sitzung** (Standard, so verhalten sich auch ältere Knoten): die Sitzung, die diesen Lauf ausgelöst hat; eine fehlende aktive Sitzung führt zum Fehler.
- **Die Sitzung eines Benutzers**: die Sitzung des Benutzers, dessen ID bei **Benutzer-ID** steht (Vorlage, z. B. `{{user.id}}`). Ein Benutzer ohne Sitzung führt zum Fehler.
- **Alle Sitzungen**: jede laufende Sitzung der Maschine. Ohne Sitzungen passiert nichts.

Sitzungen, die bereits beendet werden, werden übersprungen. Jede beendete Sitzung führt ihren eigenen Flow [Nutzung beendet](flows/node-types.md#nutzung-beendet) aus, daher meldet nur die letzte `activeSessions.after` = 0. In einem Start- oder Ende-Flow wählen **Die Sitzung eines Benutzers** und **Alle Sitzungen** die Sitzungen aus, wenn der Knoten läuft, und beenden sie direkt nach Abschluss dieses Starts oder Endes, vor dem nächsten Start oder Ende an der Maschine; die gerade startende Sitzung ist nie darunter. Schlägt der Start oder das Ende fehl, entfallen diese Beendigungen; beendet der Start-Flow seine eigene neue Sitzung mit **Die auslösende Sitzung**, laufen sie trotzdem (siehe [Aktive Sitzungen auf gemeinsam genutzten Maschinen](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen)). Die Sitzung wird mit ihrem Besitzer beendet. Der Audit-Eintrag jeder beendeten Sitzung hält fest, wer den Flow-Lauf verursacht hat (**Auslösende Benutzer-ID**: wer eine Sitzung gestartet, beendet oder übernommen oder den Button gedrückt hat; bei Sitzungen, die eine Kette von Flow-Beendigungen beendet, wer die Kette ausgelöst hat). Flows, die ohne Benutzer starten (z. B. durch ein Gerät oder durch Inaktivität), halten keinen fest. Gibt bei Erfolg die unveränderte Payload weiter. Während eines ausstehenden Starts/einer Übernahme kann er die Kandidatensitzung dieser Lebenszyklusaktion beenden.

Beispielnotiz: `Wegen Inaktivität an {{resource.name}} automatisch beendet`. Die Aktion überspringt erforderliche Endformulare und Notizbenachrichtigungen.

### Aktivität verfolgen

Typ: `output.resource.activity.track-activity` · Maschinen · Editor: **Aktivität aufzeichnen**

Keine Einstellungen. Zeichnet Aktivität zum Serverzeitpunkt auf und setzt den **Keine Aktivität**-Timer zurück. Die Payload bleibt unverändert; der Katalog bietet keinen ausgehenden Anschluss. Beispiel: [**Gerätezustand geändert**](flows/device-nodes.md#gerätezustand-geändert) hier verbinden, das bei einer Änderung der Leistung der Maschine startet. Dies weist keinen Maschinenbetriebszustand zu.

### Maschinenbetriebszustand

Verwenden Sie ein beobachtetes Signal, das Ihr Flow auswertet. Ein gesendeter Befehl oder der Start einer Nutzungssitzung beweist allein keinen physischen Maschinenbetrieb.

Wiederholte Zuweisungen desselben Zustands ändern nichts. Ein Betriebsintervall bleibt über Sitzungsgrenzen und Neustarts hinweg offen, bis ein Flow den Ruhezustand zuweist. Änderungen speichern Serverzeit sowie Flow-Knoten/-Durchlauf. Eine Serverzeit vor der letzten akzeptierten Änderung führt zum Fehler.

Akzeptierte Beobachtungen bleiben gespeichert, auch wenn ein späterer Knoten fehlschlägt. Ein fehlgeschlagener Nutzungsstart/eine Übernahme bricht Sitzungs- und Abrechnungsänderungen weiterhin ab. Bei Serverstopp ausstehende Nutzungsänderungen werden beim Neustart verworfen; physische Befehle werden nicht erneut ausgeführt.

### Betriebsbeginn aufzeichnen

Typ: `output.resource.activity.operating` · Maschinen

Keine Einstellungen. Weist **Betrieb** zu und startet bei zuvor ruhender Maschine ein Intervall zum Serverzeitpunkt. Gibt die unveränderte Payload über **Ausgang** weiter. Beispiel: **Gerätezustand geändert** auf der Leistung der Steckdose mit **Steigt über Grenze** verbinden ([Beispiel](flows/device-nodes.md#läuft-die-maschine)).

### Betriebsende aufzeichnen

Typ: `output.resource.activity.idle` · Maschinen

Keine Einstellungen. Weist **Ruhezustand** zu und schließt ein offenes Betriebsintervall zum Serverzeitpunkt. Gibt die unveränderte Payload über **Ausgang** weiter. Beispiel: ein zweites **Gerätezustand geändert** mit **Fällt unter Grenze** für dieselbe Leistung verbinden.

### Gesundheits-Lebenszeichen senden

Typ: `output.resource.health.heartbeat`

| Einstellung                               | Beschreibung                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| **Kennung**                               | Optionale feste Teilsystembezeichnung; leer verwendet den Ressourcenstandard |
| **Timeout (Sekunden)**                    | Positive ganze Zahl                                                          |
| **Grund bei Timeout** (`unhealthyReason`) | Optionaler wörtlicher Text; Standard `Heartbeat timed out`                   |

Markiert das Teilsystem als gesund und speichert den letzten Empfangszeitpunkt. Eine Prüfung pro Minute markiert es nach dem Timeout als ungesund. Timerdaten liegen im Arbeitsspeicher und werden nach Neustart neu initialisiert. Gibt die unveränderte Payload über **Ausgang** weiter. Keine Einstellung rendert Vorlagen. Beispiel: [**Geräteereignis**](flows/device-nodes.md#geräteereignis) für eine Statusnachricht verbinden, die eine Steuerung regelmäßig über MQTT sendet.

### Gesundheitszustand setzen

Typ: `output.resource.health.set`

| Einstellung | Beschreibung                                                            |
| ----------- | ----------------------------------------------------------------------- |
| **Kennung** | Optionale Vorlage; Pfad `health.identifier` kann sie überschreiben      |
| **Status**  | Fest `healthy` oder `unhealthy`; `health.status` kann ihn überschreiben |
| **Grund**   | Optionale Vorlage; `health.reason` kann ihn überschreiben               |

Overrides müssen nicht leere Zeichenketten sein; ungültiger Status führt zum Fehler. Kennungen, die mit `plugin:` beginnen, gehören Plugins: eine Meldung dafür wird ignoriert und protokolliert. Eine Kennung `device:<provider>:<device>`, wie sie der [einfache Modus](flows/simple-mode.md) für den Zustand eines Geräts setzt, zeigt der Editor mit dem Namen des Geräts an. Bei gesunden Meldungen wird der Grund gelöscht. Gibt die unveränderte Payload über **Ausgang** weiter. Beispiel: **Payload setzen** mit Schlüssel `health.status`, Wert `unhealthy`, und Schlüssel `health.reason`, Wert `{{device.deviceName}} ist {{device.health}}`, dann hier verbinden.

### Messung bereit

Typ: `output.resource.metering.ready` · Maschinen · Nur Ressourcen-Flows

| Einstellung   | Beschreibung                                                              |
| ------------- | ------------------------------------------------------------------------- |
| **Zähler**    | Den Zähler der Start-Anfrage auswählen                                    |
| **Basiswert** | Optionale Vorlage für den aktuellen Gesamtstand eines kumulierten Zählers |
| **Quelle**    | Optionale Vorlage mit dem Namen des physischen Zählers                    |

Schließt eine **Messung starten**-Operation ab. Schlägt außerhalb eines Startzweigs fehl. Nach einem Reset auf null den Basiswert leer lassen; ein konfigurierter Basiswert, der leer gerendert wird, führt zum Fehler. Der Katalog bietet keinen ausgehenden Anschluss.

Beispiel nach [**Gerätezustand lesen**](flows/device-nodes.md#gerätezustand-lesen) eines Energiezählers: Basiswert `{{device.value}}`. Eine Einheit ist nicht erforderlich. Siehe [Zähler](flows/energy-metering.md).

### Zähler melden

Typ: `output.resource.metering.report` · Nur Ressourcen-Flows

| Einstellung     | Beschreibung                                                           |
| --------------- | ---------------------------------------------------------------------- |
| **Zähler**      | Vordefinierten Zähler auswählen oder einen mit einem Namen erstellen   |
| **Modus**       | **total** für kumulierten Zählerstand; **increment** für einen Zuwachs |
| **Wert**        | Erforderlicher nichtnegativer Zahlenwert oder Vorlage                  |
| **Messzeit**    | Optionale ISO-Zeitstempel-Vorlage; Standard ist der Meldezeitpunkt     |
| **Quelle**      | Optionale Vorlage mit dem Namen des Zählers                            |
| **Nutzungs-ID** | Optionale Vorlage mit der Nutzungs-ID, zu der die Messung gehört       |

Meldet Werte in Abfragezweigen und gewöhnlichen Flows, auch ohne Sitzung. Eine Antwort im Abfragezweig muss zum angefragten Zähler passen. Eine Einheit ist nicht erforderlich. Der erste unaufgeforderte Gesamtstand legt einen Basiswert fest; spätere Zuwächse erhöhen den Gesamtverbrauch. Inkremente erhöhen den Verbrauch direkt. Während einer laufenden Sitzung aktualisieren akzeptierte Zuwächse auch deren Verbrauch. Eine konfigurierte Messzeit-Vorlage, die leer gerendert wird, führt zum Fehler; Endwerte müssen aktuell sein. Der Katalog bietet keinen ausgehenden Anschluss.

Eine außerhalb eines Messlaufs gesendete Messung an einen Zähler mit **Pro Sitzung gemessen** muss die Nutzung benennen, zu der sie gehört: In einem Flow des Sitzungsablaufs (Start, Ende, Übernahme, Projektwechsel) wird die Nutzung des Ablaufs verwendet (in einem Flow **Projekt gewechselt (Aufteilung)** die Fortsetzung), andernfalls setzen Sie **Nutzungs-ID** auf eine Vorlage, die eine Nutzungs-ID ergibt, etwa `{{ id }}` in einem Flow, den **Nutzung gestartet** oder **Nutzung beendet** auslöst, oder `{{ metering.usageId }}` in einem Mess-Flow. Eine **Nutzungs-ID**, die eine andere Nutzung als die des laufenden Sitzungsablaufs benennt, wird abgelehnt. Bei mehr als einer laufenden Sitzung wird eine Messung ohne Nutzung mit einem Flow-Fehler abgelehnt und nie geraten. Messungen eines Zählers mit **Geteilt und aufgeteilt** gehören zum Zähler und benötigen keine Nutzungs-ID. Siehe [Zähler bei gemeinsam genutzten Maschinen](flows/energy-metering.md#zähler-bei-gemeinsam-genutzten-maschinen).

Beispiel nach **Gerätezustand lesen** eines Zählers: Modus **total**, Wert `{{device.value}}`. Siehe [Zähler](flows/energy-metering.md) für Basiswerte und Wiederholungsversuche.

## Siehe auch

- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md) — Datenpfade und vollständige Beispiele
- [Flow-Editor](flows/flow-editor.md) — Knoten hinzufügen und verbinden
- [Geräteknoten](flows/device-nodes.md) — Geräte lesen und steuern
- [Geräte](devices/overview.md) — Steckdosen, Schlösser, Sensoren, PCs und eigene HTTP- und MQTT-Geräte
- [Zähler](flows/energy-metering.md) — Beliebigen Verbrauch erfassen und abrechnen
- [Abrechnung](billing/overview.md) — Details zum Abrechnungssystem
