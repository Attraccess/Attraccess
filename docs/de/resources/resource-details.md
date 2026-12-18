# Detailseite

<!-- llms-description: Beschreibt die Detailseite einer Ressource: die Aktionskarte, die Übersichtskarten mit ihren Detailansichten und den Bereich für alle, die die Maschine betreuen. -->

Die Detailseite stellt an den Anfang, wofür Sie gekommen sind: eine Sitzung starten oder beenden. Alles Weitere ist eine Karte, die den wichtigsten Wert zeigt und die Details öffnet.

<!-- TODO: Screenshot der Detailseite einfügen -->

## Kopfbereich

- **Name** der Ressource mit einem Status: **Frei**, **In Benutzung**, **Von Ihnen benutzt**, **In Wartung** oder **Start nicht möglich**
- **Beschreibung** der Ressource
- Eine Zeile mit Fakten: Preis (wenn die [Abrechnung](billing/overview.md) greift), nächste Buchung (mit dem Reservierungs-Plugin), nächste Wartung (für Personen, die Wartungen sehen dürfen) und die [Ressourcengruppen](resources/resource-groups.md)
- Das **⋮-Menü**: Ressource ans Dashboard anheften, QR-Code anzeigen, Ressource löschen (jeweils nur, wenn Sie das dürfen)

Die Tabs heißen **Übersicht**, **Verlauf**, **Personen**, **Wartung** und **Einstellungen**. Sie sehen nur die Tabs, die Sie nutzen dürfen; **Einstellungen** braucht das Recht, Ressourcen zu verwalten.

## Die Aktionskarte

Die erste Karte der Übersicht enthält alles zur Nutzung der Ressource.

- **Ressource verwenden**, **Sitzung beenden** und **Ressource übernehmen** (wenn die Ressource Übernahme erlaubt)
- **Sitzung von Alex beenden…** (mit dem Namen der Person, die die Ressource nutzt) für Ressourcenverwalter, Einweiser, Wartende und die Aufsicht der Sitzung; die Schaltfläche fragt nach, bevor sie die Sitzung dieser Person beendet
- Die Kosten Ihrer laufenden Sitzung und ihre Zählerwerte
- Die Schaltflächen der [Flows](flows/overview.md) der Ressource
- **Problem melden** oder **Sofort-Wartung** für Personen, die das dürfen
- Während einer Wartung steht die Wartung anstelle der Startschaltfläche

Je nach Konfiguration müssen Sie beim Starten, Übernehmen oder Beenden ein [Formular](forms/overview.md) ausfüllen.

### Ohne Einweisung

Die Karte sagt **Sie brauchen zuerst eine Einweisung** und nennt die Einweiser. **… fragen** öffnet eine Unterhaltung mit ihnen, die erste Nachricht ist schon vorbereitet, siehe [Um eine Einweisung bitten](resources/introductions.md#um-eine-einweisung-bitten). Hat die Ressource eine Dokumentation, öffnet **Zuerst die Sicherheitsregeln lesen** diese.

### Start nicht möglich

Würde die Einrichtung der Ressource jede Sitzung ablehnen (zum Beispiel ein abgerechneter Zähler, den kein Flow misst), zeigt der Status **Start nicht möglich**, die Startschaltfläche ist deaktiviert und die Karte sagt **Sitzungen können gerade nicht starten**. Wer die Ressource verwaltet, sieht den Grund und bekommt unter **Handlungsbedarf** eine Schaltfläche zur Behebung. Alle anderen lesen, dass die Maschine noch nicht fertig eingerichtet ist.

### Maschinen mit parallelen Sitzungen

Erlaubt die Maschine mehr als eine [parallele Sitzung](resources/creating-resources.md#maximale-parallele-sitzungen) oder wurde ihr Limit gesenkt, während noch mehrere Sitzungen laufen, zeigt die Aktionskarte:

- **Ihre eigene Sitzung** mit einer Schaltfläche **Sitzung beenden**
- **Weitere aktive Sitzungen** als Liste mit Benutzer, Startzeit und gegebenenfalls Aufsicht. Ressourcenverwalter, Einweiser, Wartende und die Aufsicht einer Sitzung sehen bei jedem Eintrag eine Schaltfläche **Sitzung beenden**, um die Sitzung dieser Person zu beenden
- **In Benutzung k/N**, solange andere Personen die Maschine nutzen, mit der Schaltfläche **Ressource verwenden**, solange Plätze frei sind und Sie noch keine Sitzung haben
- **Voll (N/N)**, wenn alle Plätze belegt sind

Jede Person startet und beendet ihre eigene Sitzung. Beenden ohne Auswahl eines Eintrags aus der Liste beendet Ihre eigene Sitzung und nie die einer anderen Person. Wartung und Zustand blockieren nur neue Starts; laufende Sitzungen laufen weiter und können normal beendet werden. Die Ansicht aktualisiert sich live, ohne neu zu laden.

> [!WARNING]
> Bei Maschinen mit parallelen Sitzungen laufen Flows bei jedem Sitzungsstart und -ende, und Zähler sowie Laufzeit werden nur einer einzigen Sitzung berechnet. Siehe [Gemeinsam genutzte Maschinen](resources/usage-tracking.md#gemeinsam-genutzte-maschinen-parallele-sitzungen).

### Automatisches Stoppen

Hat die Maschine eine maximale Sitzungsdauer oder verlangt eine Dauerschätzung, zeigt die Aktionskarte **Endet automatisch um HH:MM Uhr** mit Live-Countdown und die Verlängern-Schaltflächen (**+1 h** bis **+24 h**, **Auf Maximum verlängern**). Siehe [Automatisches Stoppen und Sitzung verlängern](resources/usage-tracking.md#automatisches-stoppen-und-sitzung-verlängern).

## Karten für alle

| Karte             | Inhalt                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| **Diese Woche**   | Buchungen, mit dem [Reservierungs-Plugin](plugins/reservations/using-reservations.md)                 |
| **Vor dem Start** | Die Dokumentation der Ressource mit der Zahl der Sicherheitsschritte                                  |
| **Sie**           | Ihr Guthaben, die Preise, eine Kostenschätzung und Ihre letzten Sitzungen, mit einem Link zum Verlauf |

Plugins können eigene Karten ergänzen. Eine Karte ohne Inhalt wird nicht angezeigt.

## Betrieb dieser Maschine

Wer die Maschine betreut, bekommt einen zweiten Bereich. Er beginnt mit **Handlungsbedarf**: alles, was nicht stimmt oder fällig ist, das Dringendste zuerst, jeweils mit einer Schaltfläche zur Behebung. Neben den Tabs steht außerdem, wie viele **offene Punkte** es gibt; die Schaltfläche öffnet die ganze Liste.

Dort steht zum Beispiel:

- Sitzungen können nicht starten oder ein abgerechneter Zähler ist nicht eingerichtet
- die Betriebszeiterfassung ist eingerichtet, wartet aber noch auf ihr erstes Signal
- ein Zustandseintrag der Maschine ist **Ungesund**, mit **Als gesund markieren**
- offene [Wartungsanfragen](resources/maintenance.md#wartungsanfragen), Wartungen in den nächsten 7 Tagen und fällige Wartungspläne
- [Geräte](devices/overview.md#geräte-auf-der-ressourcenseite) der Flows, die nicht erreichbar sind, eine Störung melden, Aufmerksamkeit brauchen oder nicht mehr existieren
- Flows, die [gestoppt](flows/flow-editor.md#ein-gestoppter-flow) sind, bis jemand sie repariert
- von Plugins gemeldete Probleme

Zähler und Betriebszeiterfassung sind optional. Fehlen sie, erscheint hier kein Eintrag.

Darunter liegen die Kacheln. Welche Sie sehen, hängt von Ihren Rechten ab:

| Kachel            | Wer sie sieht                                  | Inhalt                                                                                                               |
| ----------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Zähler**        | Ressourcen verwalten                           | Die [Zähler](flows/energy-metering.md) und ihre Stände                                                               |
| **Geräte**        | Ressourcen verwalten                           | Die [Geräte](devices/overview.md#geräte-auf-der-ressourcenseite) in den Flows der Ressource: Status, Werte, Probleme |
| **Wartung**       | Wer Wartungen verwalten darf                   | Offene Anfragen, nächste geplante Wartung, Fortschritt der Wartungspläne                                             |
| **Preise**        | Ressourcen oder Abrechnung verwalten           | Der Preis einer Sitzung                                                                                              |
| **Personen**      | Einweiser, Zugriffs- oder Ressourcenverwaltung | Eingewiesene Personen und Einweiser                                                                                  |
| **Nutzung**       | Ressourcen oder Wartung verwalten              | Sitzungen und Betriebszeit in diesem Monat                                                                           |
| **Einstellungen** | Ressourcen verwalten                           | Alle Einstellungsseiten der Ressource, auch Dokumentation, Flows, Formulare und Gruppen                              |

Die Geräte aller Plugins (Shelly, Matter, WAGO und andere), Ihre HTTP- und MQTT-Geräte und Companion-PCs teilen sich die eine Kachel **Geräte**. Sie erscheint, sobald ein Flow der Ressource ein Gerät verwendet.

Ein Einweiser ohne weitere Rechte sieht nur **Personen**. Ohne das Lizenzmodul für **Wartung** oder **Abrechnung** fehlen die Teile, die es brauchen.

## Computer und Smartphone

Auf einem breiten Bildschirm stehen Aktionskarte, **Diese Woche** und **Vor dem Start** links, der Betriebsbereich und **Sie** rechts.

Auf dem Smartphone steht der Name in der App-Leiste, darunter Status und Fakten, dann die Aktionskarte in voller Größe. Alles Weitere erscheint als kleine Karten in zwei Spalten, die ein Blatt von unten öffnen. Der Betriebsbereich kommt zuletzt; seine Karte **Handlungsbedarf** zitiert das dringendste Problem.

## Siehe auch

- [Ressourcen anlegen](resources/creating-resources.md)
- [Einweisungen](resources/introductions.md)
- [Flows](flows/overview.md)
- [Formulare](forms/overview.md)
