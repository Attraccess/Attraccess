# Globale Flows

<!-- llms-description: Globale Flows laufen unabhängig von einer Ressource und reagieren auf jede Ressource, jedes Gerät oder Variablen; mit Knoten und Triggern. -->

Ein globaler Flow ist ein benannter Flow, der nicht an eine einzelne Ressource gebunden ist. Er reagiert auf Ereignisse **jeder** Ressource sowie auf [Geräte](devices/overview.md), Variablen und Plugins. Verwenden Sie ihn für Regeln, die überall gelten sollen, statt denselben Flow an jeder Ressource neu aufzubauen -- zum Beispiel eine Benachrichtigung senden, sobald eine beliebige Maschine startet, eine Tür entriegelt wird, eine Ressource nicht mehr gesund ist oder eine Wartungsanfrage eingeht.

Globale Flows nutzen denselben [Flow-Editor](flows/flow-editor.md), dieselben [Payloads](flows/payloads-variables-templates.md) und dieselbe Ausführungs-Engine wie [Ressourcen-Flows](flows/overview.md#flows-einer-ressource). Die Liste unter **Geräte** → **Flows** zeigt nur globale Flows; die Flows einer Ressource stehen in deren Einstellungen.

## Wo finde ich globale Flows?

Öffnen Sie in der Seitenleiste **Geräte** → **Flows** (`/devices/flows`). Sie benötigen die Berechtigung `resources.update`, die Administratoren standardmäßig haben.

Die Liste zeigt jeden globalen Flow mit Name, Ein/Aus-Schalter, Anzahl der Knoten sowie Schaltflächen zum Öffnen im Editor, zum Ändern von Name und Beschreibung und zum Löschen (Löschen verlangt eine Bestätigung). **Neuer Flow** öffnet einen Dialog für Name und optionale Beschreibung. Beides lässt sich später über die Schaltfläche für die Details in der Liste oder in der Kopfzeile des Editors ändern.

Jeder Flow öffnet sich in einem eigenen Editor unter `/devices/flows/:flowId`. Der Editor zeigt über der Arbeitsfläche Name und Ein/Aus-Schalter des Flows sowie den Hinweis: _Läuft für jede Ressource; ein fehlerhafter oder langsamer globaler Flow wirkt sich auf Starts, Stopps und Projektwechsel an allen Maschinen aus._

## Eigenschaften eines globalen Flows

| Eigenschaft      | Beschreibung                                                       |
| ---------------- | ------------------------------------------------------------------ |
| **Name**         | Erforderlicher Name in Liste und Editor                            |
| **Beschreibung** | Optionaler Freitext                                                |
| **Aktiv**        | Standardmäßig an. Ein ausgeschalteter Flow läuft nie               |
| Arbeitsfläche    | Eigene Knoten und Verbindungen, bearbeitet wie ein Ressourcen-Flow |

Sie können beliebig viele globale Flows anlegen.

Ein ausgeschalteter Flow läuft nie: Keiner seiner Trigger passt und seine Keine-Aktivität-Knoten werden übersprungen. Attraccess hört für ihn auf keine Geräte. Schalten Sie ihn wieder ein, beginnen seine Geräte-Auslöser bei den aktuellen Werten: Was sich inzwischen geändert hat, startet nichts. Schalten Sie einen Flow aus, während ein Durchlauf läuft, darf dieser Durchlauf noch zu Ende laufen.

## Verfügbare Knoten

Jeder Knoten legt fest, ob er in Ressourcen-Flows, in globalen Flows oder in beiden verwendet werden kann.

- Diese Kernknoten funktionieren **nur in Ressourcen-Flows**: Taste, Messung starten, Messwert abfragen, Messung bereit und Zähler melden.
- Alle anderen Kernknoten funktionieren in beiden.
- Die Knotenpalette zeigt nur Knoten, die den aktuellen Flow-Typ unterstützen.
- Das Speichern oder Importieren eines globalen Flows mit einem nicht unterstützten Knoten schlägt mit einem Validierungsfehler fehl, der den Knoten nennt.
- Plugin-Knoten sind zunächst nur für Ressourcen-Flows verfügbar, bis das Plugin sie freigibt. Siehe [Plugins entwickeln](plugins/developing-plugins.md#flow-knoten).

Die vollständige Liste finden Sie unter [Knotentypen](flows/node-types.md).

## Trigger in globalen Flows

Ein Trigger in einem globalen Flow löst **einmal pro passendem Ereignis** aus, für jede Ressource des passenden Typs:

| Trigger                                                               | Löst aus für                                                                                                      |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Nutzung gestartet, beendet, übernommen; Projektwechsel                | Jede Maschine                                                                                                     |
| Tür verriegelt, entriegelt, Falle geöffnet                            | Jede Tür                                                                                                          |
| Keine Aktivität                                                       | Jede Maschine mit aktiver Sitzung, einmal pro Minute geprüft mit der **Mindestinaktivität (Minuten)** des Knotens |
| Gesundheitsstatus geändert                                            | Jede Ressource, bei einer echten Statusänderung                                                                   |
| Wartung erstellt, beendet, Wartungsanfrage erstellt                   | Jede Ressource                                                                                                    |
| Gerätezustand geändert, Geräteereignis, Geräteerreichbarkeit geändert | Das im Knoten gewählte Gerät                                                                                      |
| Variable geändert                                                     | Siehe unten                                                                                                       |
| Trigger-Knoten von Plugins                                            | Was das Plugin meldet                                                                                             |

Wissenswert:

- **Keine Aktivität:** Jeder Keine-Aktivität-Knoten hat pro Maschine seinen eigenen Zeitplan. Ein Knoten mit 5 Minuten löst nach 5, 10, 15 … Minuten Inaktivität aus, einer mit 10 Minuten nach 10, 20 … Minuten. Globale Knoten und Knoten in den Flows der Ressource beeinflussen sich nicht gegenseitig. Siehe [Keine Aktivität](flows/node-types.md#keine-aktivität).
- **Wartungsanfrage erstellt:** Jeder angemeldete Benutzer kann für eine Ressource eine Wartungsanfrage stellen und damit diesen Trigger auslösen. Verbinden Sie ihn nur mit Aktionen, die jeder Benutzer auslösen dürfte.
- **Variable geändert:** Mit dem Bereich `flow` löst der Flow aus, wenn sich eine Variable dieses Flows ändert. Mit dem Bereich `global` löst der Flow aus, wenn sich diese globale Variable ändert. Mit dem Bereich `resource` löst er aus, wenn sich dieser Schlüssel an **irgendeiner** Ressource ändert; diese Ressource wird zur auslösenden Ressource.

## Variablen und Verknüpfungen in globalen Flows

Auch globale Flows haben den Variablenbereich **Flow**: Eine Flow-Variable gehört zum globalen Flow, und `{{variables.flow.*}}` funktioniert in Vorlagen. Der Dialog **Variablen** eines globalen Flows bietet **Flow** und **Global**. Ressourcen-Variablen stehen Knoten nur über die auslösende Ressource zur Verfügung.

Ein globaler Flow kann mit [An Flow senden](flows/node-types.md#an-flow-senden) Durchläufe in Ressourcen-Flows und andere globale Flows schicken. Unter **Ziele** sendet **Gewählte Empfänger** an die ausgewählten Empfänger; **Nach Name** sendet an jeden Empfänger mit diesem Namen in den Flows der Ressource, für die dieser Durchlauf läuft, und endet mit einer Warnung, wenn es keinen gibt. Sendet ein Ressourcen-Flow in einen globalen Flow, wird die sendende Ressource zur auslösenden Ressource des globalen Durchlaufs. Die Flow-Logs aller globalen Flows werden gemeinsam aufgezeichnet und unter **Flow-Logs** in jedem globalen Flow angezeigt.

## Die auslösende Ressource

Startet ein Ressourcen-Ereignis einen globalen Flow, enthält die Payload die Ressource, die es verursacht hat:

```json
{
  "resource": { "id": 12, "name": "Laserschneider", "type": "machine", "metadata": {} }
}
```

So erkennen Sie, welche Ressource ausgelöst hat. Um nur auf bestimmte Ressourcen zu reagieren, setzen Sie nach dem Trigger einen **Wenn**-Knoten und vergleichen den Pfad `resource.id` oder `resource.type` mit einem Wert.

Trigger, die keine Ressourcen-Ereignisse sind, haben **keine auslösende Ressource**; die Payload enthält dann gar keinen `resource`-Schlüssel. Das gilt für die drei Geräte-Auslöser, Änderungen globaler Variablen und Plugin-Trigger. Soll die Meldung eines Geräts auf eine bestimmte Ressource wirken, bauen Sie den Flow in dieser Ressource.

Knoten, die auf eine Ressource wirken -- Aktive Sitzung beenden, Abrechnungs Position hinzufügen, Aktivität aufzeichnen, Betriebsbeginn/Betriebsende aufzeichnen, Gesundheits-Lebenszeichen senden und Gesundheitszustand setzen sowie Variablen lesen und setzen im Bereich `resource` -- schlagen als normaler Knotenfehler fehl, wenn der Durchlauf keine auslösende Ressource hat oder diese den falschen Typ hat (z. B. Aktive Sitzung beenden für eine Tür). Es gilt das übliche Fehlerverhalten des Knotens. **Aktive Sitzung beenden** mit dem Ziel **Die auslösende Sitzung** beendet die auslösende Sitzung.

**Gesundheits-Lebenszeichen senden** in einem globalen Flow überwacht nur Ressourcen, die seit dem Serverstart mindestens ein Lebenszeichen über diesen Knoten gesendet haben. Sendet eine Ressource nach einem Neustart nie wieder eines, wird sie nicht als ungesund markiert. Lebenszeichen-Knoten in globalen Flows und in Ressourcen-Flows werden getrennt verfolgt; ein Lebenszeichen des einen setzt den Timeout des anderen nicht zurück.

## Ausführung und Blockierung

> [!WARNING]
> Globale Flows laufen **innerhalb** von Starts, Stopps, Übernahmen und Projektwechseln. Ein fehlerhafter oder langsamer globaler Flow beeinträchtigt jede Maschine.

Bei Nutzung gestartet, beendet und übernommen, bei **Projekt gewechselt (Aufteilung)** und **Projekt geändert (ganze Sitzung)** sowie bei Tür-Ereignissen laufen die passenden Trigger-Knoten aller eingeschalteten globalen Flows im **selben Durchlauf** wie die eigenen eingeschalteten Flows der Ressource:

- gleiche Transaktion und derselbe Sitzungswechsel, auf den weitere Sitzungswechsel an dieser Maschine warten
- gleichzeitig mit den eigenen Flows der Ressource, und es wird gemeinsam darauf gewartet

Das hat dieselben Folgen wie ein Knoten in einem eigenen Flow der Maschine:

- Ein globaler Knoten, bei dem **Bei Fehler** auf **Flow abbrechen** steht (Standard der Geräteknoten), oder ein Fehler ohne Fehlerausgang bricht den Start, das Ende, die Übernahme oder den Projektwechsel ab und macht den Vorgang rückgängig.
- Ein langsamer globaler Flow (Warten, Auf Gerät warten, ein Gerät, das langsam antwortet) verzögert Start, Ende oder Projektwechsel an jeder Maschine.

Wählen Sie **Bei Fehler** in globalen Flows bewusst, z. B. **Protokollieren und weiter** für Benachrichtigungen. Siehe [Fehlerverhalten](flows/node-types.md#fehlerverhalten).

Alle anderen Trigger (Gesundheit, Wartung, Geräte, Variablen, Plugins, Keine Aktivität) laufen wie in Ressourcen-Flows.

### Rückkopplungsschleifen

- Ein globaler Flow, der durch **Gesundheitsstatus geändert** ausgelöst wird und die Gesundheit wieder setzt, löst nur bei einer echten Statusänderung aus und läuft daher nicht in eine Schleife.
- Ein **Variable geändert**-Flow, der dieselbe Variable setzt, die er beobachtet, kann wie in Ressourcen-Flows eine Schleife erzeugen. Siehe [persistente Variablen](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen) zur Schleifenvermeidung.

### Warnungen für gemeinsam genutzte Maschinen

Die Warnung auf der Ressourceneinstellungs-Seite für Maschinen mit mehreren gleichzeitigen Sitzungen prüft alle eingeschalteten Flows der Ressource und alle eingeschalteten globalen Flows. Sie meldet Flows, deren Start-, Ende-, Übernahme- oder Projektwechsel-Trigger einen Wirkungsknoten ohne `activeSessions`-Prüfung erreichen. Jeder Eintrag nennt seinen Flow und verlinkt auf dessen Editor: `/resources/:id/flows/:flowId` für einen Flow der Ressource, `/devices/flows/:flowId` für einen globalen Flow.

## Beispiel: Benachrichtigung bei jedem Sitzungsstart

Einen Webdienst aufrufen, etwa den Ihres Chats, sobald jemand eine beliebige Maschine nutzt.

1. Legen Sie ein [eigenes Gerät](devices/self-defined-devices.md#ein-gerät-mit-web-schnittstelle) mit der Adresse des Webdienstes und einer Aktion „Nachricht senden“ mit Texteingabe an.
2. Öffnen Sie **Geräte** → **Flows** und klicken Sie auf **Neuer Flow**.
3. Geben Sie den Namen `Notify on starts` ein, ergänzen Sie optional eine Beschreibung und bestätigen Sie. Der Editor öffnet sich.
4. Fügen Sie aus der Palette den Trigger **Nutzung gestartet** hinzu.
5. Fügen Sie einen Knoten **Gerät steuern** mit diesem Gerät und seiner Aktion hinzu. Wählen Sie für den Text **Wert aus dem Flow nutzen** und geben Sie zum Beispiel `{{user.displayName}} nutzt {{resource.name}}` ein. Stellen Sie **Bei Fehler** auf **Protokollieren und weiter**, damit ein nicht erreichbarer Webdienst keine Starts blockiert.
6. Verbinden Sie **Ausgabe** des Triggers mit **Gerät steuern**.
7. Optional: Setzen Sie einen **Wenn**-Knoten mit dem Pfad `resource.id` dazwischen, um nur für eine Maschine zu benachrichtigen.
8. Klicken Sie auf **Speichern**. Der Flow ist standardmäßig aktiv und läuft beim nächsten Start.

## Siehe auch

- [Flows & Automatisierung](flows/overview.md) -- Einführung in Flows
- [Flow-Editor](flows/flow-editor.md) -- Den visuellen Editor verwenden
- [Knotentypen](flows/node-types.md) -- Alle verfügbaren Knotentypen
- [Geräteknoten](flows/device-nodes.md) -- Auf Geräte reagieren, sie lesen und steuern
- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md) -- Knotendaten verwenden
