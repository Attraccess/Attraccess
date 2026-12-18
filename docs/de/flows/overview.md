# Flows & Automatisierung

<!-- llms-description: Stellt Flows als visuelle Automatisierungen vor, mit Anwendungsfällen, Ressourcen- und globalen Flows und dem ersten Flow. -->

Flows sind visuelle Automatisierungs-Workflows, die Sie an eine Ressource anheften oder als [globalen Flow](flows/global-flows.md) für alle Ressourcen ausführen können. Sie ermöglichen es, Aktionen auszulösen, wenn etwas passiert -- zum Beispiel eine Steckdose einschalten, wenn jemand eine Maschine startet, oder die Abrechnung starten, wenn eine Sitzung endet.

## Was ist ein Flow?

Ein Flow ist eine benannte Kette verbundener Knoten auf einer eigenen visuellen Arbeitsfläche. Jeder Flow gehört zu einer bestimmten Ressource (oder ist ein [globaler Flow](flows/global-flows.md)) und besteht aus drei Knotentypen:

| Knotenkategorie       | Zweck                                              | Beispiele                                      |
| --------------------- | -------------------------------------------------- | ---------------------------------------------- |
| **Eingabe (Trigger)** | Startet den Flow, wenn ein Ereignis eintritt       | Tastendruck, Nutzung gestartet, Geräteereignis |
| **Verarbeitung**      | Liest Geräte, ändert Daten oder steuert den Ablauf | Gerätezustand lesen, Wenn, Warten              |
| **Ausgabe (Aktion)**  | Führt eine Aktion aus                              | Gerät steuern, Abrechnungs Position hinzufügen |

> [!NOTE]
> Ein Flow beginnt immer mit mindestens einem **Eingabe**-Knoten und endet typischerweise mit einem oder mehreren **Ausgabe**-Knoten.

## Wie Flows funktionieren

1. Ein **Ereignis** tritt ein (z.B. ein Benutzer beginnt eine Ressource zu nutzen)
2. Der passende **Eingabe-Knoten** löst aus
3. Daten durchlaufen eventuelle **Verarbeitungs-Knoten** (Verzögerungen, Bedingungen, Variablenzuweisungen)
4. Ein oder mehrere **Ausgabe-Knoten** führen die abschließende Aktion aus (z. B. eine Steckdose schalten)

<!-- TODO: Screenshot eines einfachen Beispiel-Flows -->

## Anwendungsfälle

Hier sind einige häufige Beispiele:

- **Maschinensteuerung** -- Die Steckdose einer Maschine einschalten, wenn die Nutzung beginnt, und ausschalten, wenn sie endet
- **Abrechnung** -- Die Energie einer Sitzung abrechnen oder Posten aus Formulardaten ergänzen
- **Benachrichtigungen** -- In einen Chat-Kanal schreiben, wenn eine Tür entriegelt wird oder ein Gerät offline ist
- **Ordnung** -- Eine Nutzungssitzung automatisch nach einer Inaktivitätsperiode beenden

Flows arbeiten mit [Geräten](devices/overview.md): Steckdosen, Schlössern, Sensoren, PCs und allem, was Sie über HTTP oder MQTT anbinden. Sechs [Geräteknoten](flows/device-nodes.md) genügen für alle.

> [!WARNING]
> Flows sind keine Sicherheitsfunktion. Verlassen Sie sich nie darauf, dass ein Flow Menschen oder Maschinen schützt. Ein Flow entriegelt auch Türen und schaltet Maschinen, ohne noch einmal zu fragen.

## Flows einer Ressource

Eine Ressource kann beliebig viele Flows haben, zum Beispiel einen für die Stromversorgung und einen für Benachrichtigungen. Der Bereich **Flows** in den Ressourceneinstellungen listet sie mit Name, Ein/Aus-Schalter und Anzahl der Knoten. Über das Menü am Zeilenende öffnen Sie den Flow im Editor, ändern Name und Beschreibung oder löschen ihn mit allen Knoten und seinen Flow-Variablen (nach einer Bestätigung).

- Jedes Ereignis, auf das ein Ressourcen-Flow reagiert, erreicht **alle eingeschalteten Flows dieser Ressource**: Nutzungs- und Türereignisse, Zustand, Wartung, Geräte, Variablen, Zähler, Plugin-Trigger, Inaktivität, Heartbeats und Buttons.
- Bei Start, Stopp, Übernahme oder Türaktion laufen alle eingeschalteten Flows der Ressource (und alle eingeschalteten globalen Flows) gleichzeitig im selben Durchlauf. Ein Knoten, bei dem **Bei Fehler** auf **Flow abbrechen** steht, in einem von ihnen bricht den Start oder Stopp ab.
- Ein **ausgeschalteter Flow läuft nie**. Seine Buttons werden weder Benutzern noch auf Lesegeräten angezeigt, seine Heartbeat- und Inaktivitätsknoten werden übersprungen, und Geräte starten ihn nicht. Ein Durchlauf, der beim Ausschalten läuft, wird zu Ende geführt.
- Stellen Sie sich die Flows einer Ressource als **Seiten einer großen Arbeitsfläche** vor: Die Aufteilung in Flows ordnet die Logik, sie isoliert sie nicht. Linien bleiben innerhalb eines Flows; **An Flow senden** und **Von Flow empfangen** [verknüpfen](flows/node-types.md#an-flow-senden) einen Durchlauf mit einem anderen Flow. Werte teilen sich die Flows über [Variablen](flows/payloads-variables-templates.md#dauerhaft-gespeicherte-flow-variablen): **Flow**-Variablen gehören zu einem Flow, **Ressourcen**-Variablen teilen alle Flows der Ressource, **globale** Variablen alle Ressourcen.
- Die [Flow-Logs](flows/flow-editor.md#ausführungsprotokolle) einer Ressource zeigen standardmäßig den geöffneten Flow und können alle ihre Flows gemeinsam zeigen.
- [Zähler](flows/energy-metering.md) werden aus allen Flows der Ressource gelesen, das Ausschalten eines Flows archiviert oder ändert sie also nicht. Seine Zählerknoten laufen aber nicht: Liegt der einzige Start- oder Erfassungszweig eines Zählers in einem ausgeschalteten Flow, wird ein angeforderter Messwert nie gemeldet. Der Zähler zeigt dann einen Hinweis, dass einige seiner Knoten in einem ausgeschalteten Flow liegen.

Flows, die schon bestanden, bevor eine Ressource mehrere haben konnte, liegen in einem eingeschalteten Flow namens **Main flow**.

## Ressourcen-Flows und globale Flows

Ein **Ressourcen-Flow** gehört zu einer Ressource und reagiert auf deren Ereignisse. Ein [**globaler Flow**](flows/global-flows.md) ist an keine Ressource gebunden: Administratoren erstellen ihn unter **Geräte** → **Flows**, und er reagiert auf Ereignisse jeder Ressource, zum Beispiel um einen Kanal zu benachrichtigen, sobald eine beliebige Maschine startet. Globale Flows nutzen denselben Editor und dieselben Knoten, laufen aber innerhalb jedes Starts, Stopps und Projektwechsels; ein fehlerhafter oder langsamer globaler Flow beeinträchtigt daher alle Maschinen.

## Ihren ersten Flow erstellen

1. Öffnen Sie die [Detailseite](resources/resource-details.md) einer Ressource und deren **Einstellungen**
2. Öffnen Sie **Flows**
3. Klicken Sie auf **Flow erstellen**, geben Sie einen Namen und optional eine Beschreibung ein und bestätigen Sie
4. Verwenden Sie den [Flow-Editor](flows/flow-editor.md), um Knoten hinzuzufügen und zu verbinden. Der Flow einer Maschine öffnet sich im [einfachen Modus](flows/simple-mode.md), einem kurzen Formular, um Geräte bei Nutzungsbeginn und -ende zu schalten; der Schalter **Erweitert** öffnet die Arbeitsfläche

> [!TIP]
> Fangen Sie einfach an -- versuchen Sie einen **Button**-Trigger verbunden mit einem Knoten **Gerät steuern**, um Ihr Setup zu testen, bevor Sie komplexe Automatisierungen erstellen.

## Siehe auch

- [Flow-Editor](flows/flow-editor.md) -- Den visuellen Editor verwenden
- [Einfacher Modus](flows/simple-mode.md) -- Den Flow einer Maschine mit einem kurzen Formular einrichten
- [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md) -- Knotendaten und gespeicherte Werte verwenden
- [Globale Flows](flows/global-flows.md) -- Flows, die auf jede Ressource reagieren
- [Geräteknoten](flows/device-nodes.md) -- Auf Geräte reagieren, sie lesen und steuern
- [Knotentypen](flows/node-types.md) -- Alle verfügbaren Knotentypen
- [Geräte](devices/overview.md) -- Hardware verbinden
- [Abrechnung](billing/overview.md) -- Kostenerfassung automatisieren
