# Nutzungsverfolgung

<!-- llms-description: Wie Nutzungssitzungen gestartet, beendet, gemeinsam genutzt, mit Projekten verknüpft und in der Nutzungshistorie eingesehen werden. -->

Attraccess erfasst, wer welche Ressource wann nutzt. Jede Nutzungssitzung wird in der Nutzungshistorie der Ressource aufgezeichnet.

Wer sehen darf, ob eine Ressource in Benutzung ist und von wem, hängt von der Einstellung [Sichtbarkeit der Ressourcennutzung](settings/overview.md#sichtbarkeit-der-ressourcennutzung) ab. Die eigenen Sitzungen sehen Sie immer.

## Was ist eine Nutzungssitzung?

Eine Nutzungssitzung stellt einen einzelnen Nutzungszeitraum einer Ressource dar. Sie wird erstellt, wenn ein Benutzer die Nutzung startet, und abgeschlossen, wenn er sie beendet.

Jede Sitzung enthält:

| Feld          | Beschreibung                          |
| ------------- | ------------------------------------- |
| **Benutzer**  | Wer die Ressource genutzt hat         |
| **Startzeit** | Wann die Sitzung begonnen hat         |
| **Endzeit**   | Wann die Sitzung beendet wurde        |
| **Dauer**     | Wie lange die Ressource genutzt wurde |
| **Notizen**   | Optionale Notizen zur Sitzung         |
| **Projekt**   | Optionales zugehöriges Projekt        |

## Sitzung starten

1. Öffnen Sie die [Detailseite](resources/resource-details.md) der Ressource
2. Klicken Sie auf **Ressource verwenden**
3. Je nach Konfiguration der Ressource müssen Sie möglicherweise ein [Formular](forms/overview.md) ausfüllen

> [!NOTE]
> Sie müssen für die Ressource (oder eine Gruppe, die sie enthält) [eingewiesen](resources/introductions.md) sein, bevor Sie eine Sitzung starten können.

<!-- TODO: Screenshot des Sitzungsstarts einfügen -->

### Wenn keine Sitzung starten kann

Würde die Einrichtung einer Ressource jede Sitzung ablehnen, zum Beispiel weil kein Flow einen abgerechneten [Zähler](flows/energy-metering.md) misst, sagt die Detailseite das vor dem ersten Versuch: Der Status zeigt **Start nicht möglich** und die Startschaltfläche ist deaktiviert. Wer die Ressource verwaltet, sieht den Grund und eine Schaltfläche, die zur Behebung führt. Die Prüfung verwendet dieselben Regeln wie der Start selbst und aktualisiert sich von allein.

## Sitzung beenden

1. Öffnen Sie die Detailseite der Ressource
2. Klicken Sie auf **Sitzung beenden**
3. Je nach Konfiguration der Ressource müssen Sie möglicherweise ein Formular ausfüllen

## Automatisches Stoppen und Sitzung verlängern

Hat die Ressource eine [maximale Sitzungsdauer oder verlangt eine Dauerschätzung](resources/creating-resources.md#maximale-sitzungsdauer-und-dauerschätzung), hat die Sitzung ein automatisches Ende.

- **Schätzungsdialog:** Verlangt die Ressource eine Schätzung, öffnet sich beim Start (auch bei Übernahme, QR-Link und beaufsichtigtem Start) zuerst ein Dialog. Geben Sie ein, wie lange Sie die Maschine höchstens nutzen, in Stunden und Minuten oder per Schnellauswahl. Der Dialog zeigt die maximale Sitzungsdauer an, falls es eine gibt, und lässt keine längere Zeit zu. Spätestens nach dieser Zeit stoppt die Maschine automatisch.
- **Countdown und Verlängern:** Während die Sitzung läuft, zeigt die Ressourcenseite **Endet automatisch um HH:MM Uhr** mit einem Live-Countdown. Mit **+1 h**, **+2 h**, **+4 h**, **+6 h**, **+12 h**, **+24 h** oder **Auf Maximum verlängern** verlängern Sie. Schaltflächen, die über die maximale Sitzungsdauer hinausgehen würden, sind deaktiviert; ist nichts mehr übrig, weist die Seite darauf hin, dass das Maximum erreicht ist. Die Steuerung sehen der Sitzungsbesitzer und alle, die diese Sitzung beenden dürfen. Bei Sitzungen anderer Personen wird die Stoppzeit nur angezeigt.
- **Warnungen:** Der Sitzungsbesitzer erhält 15 und 5 Minuten vor dem Ende eine Benachrichtigung vom Typ **Ressourcennutzung endet bald** (in der App, als Push und per E-Mail, gemäß seinen Benachrichtigungseinstellungen). Ein Touch-Leser an der Maschine [warnt ebenfalls](attractap/using-the-reader.md#warnungen-vor-dem-automatischen-stopp). Eine Warnung, deren Zeitpunkt beim Start schon vorbei war, entfällt; eine Verlängerung setzt die Warnungen für das neue Ende neu.
- **Automatisches Stoppen:** Zum Endzeitpunkt beendet der Server die Sitzung als System mit der Notiz „Automatically ended: maximum session time reached“ oder „Automatically ended: estimated duration elapsed“. Endformulare werden übersprungen, [Flows](flows/overview.md) führen ihren Stopp-Zweig aus (der Strom wird also abgeschaltet, auch mitten in einem Auftrag wie einem 3D-Druck; siehe die Warnung unter [Ressourcen erstellen](resources/creating-resources.md#maximale-sitzungsdauer-und-dauerschätzung)), und die Abrechnung läuft wie bei jedem anderen Ende. Der Inhaber wird benachrichtigt. Das kann bis zu etwa eine Minute nach dem Ende dauern.
- **Parallele Sitzungen und Übernahme:** Jede Sitzung hat ihr eigenes Ende; ein automatisches Ende beendet die anderen nicht. Eine Übernahme gibt der neuen Person ein neues Ende, und sie muss eine Schätzung angeben, wenn eine verlangt wird.
- **Audit-Log:** Das Audit-Log enthält **Nutzung verlängert** und den Grund automatischer Enden.

Änderungen an den Ressourceneinstellungen ändern das Ende laufender Sitzungen nicht. Zu den Lesern siehe [Attractap-Leser](attractap/using-the-reader.md#sitzungsdauer-und-verlängern).

## Gemeinsam genutzte Maschinen (parallele Sitzungen)

Eine Maschine kann über **Maximale parallele Sitzungen** von mehreren Personen gleichzeitig genutzt werden (siehe [Ressourcen erstellen](resources/creating-resources.md#maximale-parallele-sitzungen)). Jede Person hat ihre eigene Sitzung; pro Maschine ist nur eine aktive Sitzung je Person möglich. Ein Start wird mit **Sitzung bereits aktiv** abgelehnt, wenn Sie bereits eine Sitzung haben, oder mit **Maschine ist voll**, wenn alle Plätze belegt sind. Eine beaufsichtigte Sitzung zählt als eine Sitzung (die der beaufsichtigten Person); die [Aufsicht](resources/introductions.md#beaufsichtigungsmodus) zählt nicht zum Limit.

Jede Person beendet ihre eigene Sitzung. Ressourcenverwalter, Einweiser, Wartende und die Aufsicht einer Sitzung können die gewählte Sitzung einer anderen Person beenden, indem sie diese auf der [Detailseite](resources/resource-details.md) aus der Liste der aktiven Sitzungen auswählen und auf **Sitzung beenden** klicken.

> [!WARNING]
> **Flows bei gemeinsam genutzten Maschinen (Limit über 1).** [Flows](flows/overview.md) laufen bei jedem Sitzungsstart und -ende. Ein Flow, der beim Sitzungsende den Strom abschaltet, schaltet ihn daher für alle Nutzenden der Maschine ab, sofern er nicht `activeSessions` prüft (siehe [Aktive Sitzungen auf gemeinsam genutzten Maschinen](flows/payloads-variables-templates.md#aktive-sitzungen-auf-gemeinsam-genutzten-maschinen)). Die Ressourceneinstellungen listen im Abschnitt **Ressourcentyp und Verhalten** die Flows auf, die das nicht prüfen. Bei einem Limit von 1 gilt das nicht.

### Abrechnung bei gemeinsam genutzten Maschinen

Jede Person wird für ihre eigene Sitzung abgerechnet. Die Gebühren jeder Person stehen auf ihrer eigenen Abrechnungstransaktion und zählen für ihr eigenes [Projekt](#sitzungen-mit-projekten-verknüpfen).

- **Nutzungsgebühr und Sitzungszeit** bleiben pro Person und werden nie aufgeteilt. Die Sitzungszeit ist die eigene Sitzungsdauer der Person, aufgerundet auf volle Minuten.
- **Zähler (zum Beispiel Energie) und Laufzeit** werden fair aufgeteilt. Jeder Start und jedes Ende einer Sitzung auf der Maschine schließt das aktuelle Zeitsegment und eröffnet ein neues. Jedes Segment speichert seinen Zeitraum, den zwischen den beiden Grenzmessungen gemessenen Verbrauch, die Betriebszeit der Maschine darin und welche Sitzungen aktiv waren. Verbrauch und Betriebszeit eines Segments werden zu gleichen Teilen auf die in diesem Segment aktiven Sitzungen verteilt. Insgesamt wird also nie mehr berechnet, als die Maschine tatsächlich verbraucht hat oder gelaufen ist.
- Eine Sitzung, die nie ein Segment mit einer anderen Sitzung geteilt hat, wird genau wie bei einer Einzelnutzung abgerechnet (Laufzeit auf volle Minuten aufgerundet). Sobald eine Sitzung ein Segment geteilt hat, wird ihre Laufzeit nach exakten Anteilen berechnet, da ein Aufrunden pro Person Guthaben aus dem Nichts erzeugen würde.
- Jeder Zähler hat die Einstellung **Zuordnung**, mit der er stattdessen auf **Pro Sitzung gemessen** umgestellt werden kann. Details, Rundung, fehlgeschlagene Messungen und nicht teilbare Zähler siehe [Zähler bei gemeinsam genutzten Maschinen](flows/energy-metering.md#zähler-bei-gemeinsam-genutzten-maschinen).

Beispiel: Eine Maschine verbraucht 8 kWh zu 30 Credits pro kWh. Person A ist allein für 2 kWh aktiv, A und B zusammen für 2 kWh und B allein für 4 kWh. A zahlt 2 + 1 = 3 kWh = 90 Credits, B zahlt 1 + 4 = 5 kWh = 150 Credits.

Auf Belegen und im Abrechnungsverlauf zeigt eine geteilte Sitzung den Anteil der Person am Gesamtwert (zum Beispiel „0,8 — dein Anteil an 2,4“) mit der Markierung **Geteilt** sowie eine Aufschlüsselung aller Segmente, an denen die Person beteiligt war. Siehe [Abrechnungstransaktionen](billing/transactions.md#geteilte-sitzungen). Während die Sitzung läuft, zeigt die laufende Abrechnungsansicht den bisherigen Zähleranteil (zum Beispiel „0,8 — dein Anteil an 1,2 bisher“), gekennzeichnet als „vorläufig bis zur nächsten Messung“, und dieselbe Aufschlüsselung, in der das offene Segment als vorläufig gekennzeichnet ist; eine Markierung **Geteilt** zeigt sie nicht.

Bei einem Limit von 1 ändert sich nichts. Wird ein Limit gesenkt, während Sitzungen laufen, werden überlappende Sitzungen weiterhin fair aufgeteilt. Wird es während einer Einzelsitzung erhöht, nimmt diese Sitzung ab dem Moment an den Segmenten teil, in dem andere starten.

### Maschinenstunden und Personenstunden

Berichte zeigen diese Werte getrennt, damit Personen, die eine gemeinsam genutzte Maschine gleichzeitig nutzen, nicht als zusätzliche Maschinenzeit zählen:

- **Personenstunden**: die Dauer jeder Sitzung addiert. Nutzt A die Maschine von 10:00 bis 12:00 und B von 11:00 bis 13:00, sind das 4 Stunden.
- **Maschinenstunden mit Sitzung**: die Zeit, in der mindestens eine Sitzung auf der Maschine lief. Überlappende Sitzungen zählen einmal, das Beispiel ergibt also 3 Stunden.
- **Maschinenlaufzeit**: die Zeit, in der die Maschine als laufend aufgezeichnet wurde (siehe [Flows](flows/node-types.md)), sofern Betriebsdaten vorliegen. Sie enthält auch Zeiten ohne Sitzung.

Bei einer Maschine mit **Maximale parallele Sitzungen** von 1 sind Personenstunden und Maschinenstunden mit Sitzung gleich. Die Projektstatistiken nennen die Maschinenstunden mit Sitzung kurz **Maschinenstunden**.

Die Werte finden Sie in der Kachel **Nutzung** auf der [Detailseite](resources/resource-details.md) der Ressource (für alle, die die Ressource oder ihre Wartung verwalten), in den Statistiken eines [Projekts](projects/overview.md#nutzungsstatistiken) und im Export [Ressourcen-Stundenübersicht](resources/csv-export.md#ressourcen-stundenübersicht). Das ändert nur, was berichtet wird: Wie die Laufzeit einzelnen Sitzungen zugerechnet wird und die Abrechnung bleiben wie oben beschrieben.

## Sitzungen mit Projekten verknüpfen

Wenn Sie aktive [Projekte](projects/overview.md) haben, können Sie eine Nutzungssitzung mit einem Projekt verknüpfen. So lässt sich nachverfolgen, welche Ressourcen für welche Projekte verwendet werden.

Die Projektzuordnung wird beim Starten der Sitzung festgelegt. Nach dem Ende einer Sitzung kann die Person, der sie gehört, sie in der Nutzungshistorie einem anderen eigenen Projekt zuordnen.

### Das Projekt einer laufenden Sitzung wechseln

Während Ihre Maschinensitzung läuft, können Sie ihr Projekt ändern, ohne die Maschine anzuhalten:

1. Öffnen Sie die Detailseite der Ressource
2. Klicken Sie in der laufenden Sitzung auf **Projekt wechseln**
3. Wählen Sie ein anderes Ihrer Projekte oder **Kein Projekt**
4. Wählen Sie, worauf sich der Wechsel bezieht (**Ganze Sitzung** ist vorausgewählt), und bestätigen Sie
5. Füllen Sie die für Ihre Wahl erforderlichen [Formulare](forms/overview.md) aus

Es gibt zwei Möglichkeiten:

|                              | **Ganze Sitzung** (Standard)                                                                    | **Ab jetzt aufteilen**                                                                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wofür                        | Sie haben das falsche Projekt gewählt                                                           | Sie beginnen mit etwas anderem                                                                                                                                                                           |
| Dem neuen Projekt zugeordnet | alles, was die laufende Sitzung bisher genutzt hat, und alles ab jetzt                          | nur die Nutzung ab jetzt                                                                                                                                                                                 |
| Nutzungshistorie             | weiterhin eine Zeile, unter dem neuen Projekt                                                   | zwei aufeinanderfolgende Zeilen; die spätere ist als **Fortsetzung nach Aufteilung** markiert                                                                                                            |
| Abrechnung                   | unverändert: jetzt wird nichts abgerechnet, es gibt keine neue Gebühr und keine Guthabenprüfung | der bisherige Abschnitt wird jetzt abgerechnet, wie in [Abrechnung beim Aufteilen einer Sitzung auf Projekte](billing/configuration.md#abrechnung-beim-aufteilen-einer-sitzung-auf-projekte) eingestellt |
| Zähler                       | werden nicht abgelesen; ihr Verbrauch bleibt bei der Sitzung                                    | werden bei der Aufteilung abgelesen                                                                                                                                                                      |
| Flow-Auslöser                | **Projekt geändert (ganze Sitzung)**                                                            | **Projekt gewechselt (Aufteilung)**                                                                                                                                                                      |
| Formularaktion               | **Projektänderung (ganze Sitzung)**                                                             | **Projektwechsel (Aufteilung)**                                                                                                                                                                          |

Bei beiden Möglichkeiten läuft die Maschine weiter, die angezeigte Dauer Ihrer Sitzung zählt weiterhin ab dem ursprünglichen Start, und die [Flows](flows/node-types.md#projekt-gewechselt-aufteilung) **Nutzung gestartet**, **Nutzung beendet** und **Nutzung übernommen** werden nicht ausgeführt. Es werden keine Start-, End- oder Übernahmeformulare und keine Endnotiz verlangt und keine Start-, Stopp- oder Übernahme-Benachrichtigungen gesendet. Nur die Flows und Formulare Ihrer Wahl wirken mit. Schlägt einer davon fehl oder fehlt ein erforderliches Formular, bleibt das Projekt unverändert.

#### Ganze Sitzung

Nur das Projekt des laufenden Nutzungseintrags ändert sich. Endet er, zählen alle seine Minuten, die Betriebszeit der Maschine, der [Zählerverbrauch](flows/energy-metering.md) und die Credits in den [Statistiken](projects/overview.md#nutzungsstatistiken), der Historie und den Exporten des neuen Projekts; das alte Projekt erhält davon nichts. Ein nicht lesbarer Zähler oder zu wenig Guthaben verhindern diese Wahl nicht. Messwerte, die andere [Flows melden](flows/node-types.md#zähler-melden), während der Wechsel läuft, zählen wie üblich für die Sitzung.

Wurde die Sitzung zuvor aufgeteilt, umfasst **Ganze Sitzung** nur den laufenden Eintrag, also alles seit der letzten Aufteilung. Der Dialog nennt den Zeitpunkt. Frühere Abschnitte behalten ihre Projekte und Abrechnungen; Sie können jeden davon wie jede beendete Sitzung in der Nutzungshistorie einem anderen Projekt zuordnen.

#### Ab jetzt aufteilen

Alles bis zur Aufteilung bleibt beim alten Projekt, alles danach gehört zum neuen: Minuten, Betriebszeit der Maschine, Zählerverbrauch, Credits und die Projektstatistiken.

- **Ein Eintrag pro Abschnitt.** Eine Aufteilung beendet den aktuellen Nutzungseintrag und beginnt im selben Augenblick eine **Fortsetzung**. Jede Zeile hat ihre eigene Dauer und Abrechnung. Der [CSV-Export](resources/csv-export.md) enthält die ID des vorherigen Abschnitts im Feld **Fortsetzung von Sitzungs-ID (Aufteilung)** (`previousUsageId`).
- **Zähler** werden bei der Aufteilung abgelesen. Lässt sich ein kostenpflichtiger Zähler nicht lesen, wird die Aufteilung abgelehnt: Die Sitzung läuft unter dem alten Projekt weiter. Ein Zähler mit dem Preis 0 hält die Aufteilung nicht auf: Der frühere Abschnitt behält, was bis dahin gemessen wurde, der Rest zählt für die Fortsetzung, und es bleibt nichts erneut abzufragen oder zu erlassen. Während die Aufteilung auf einer Maschine mit dem Limit 1 läuft, werden Messwerte, die andere Flows für einen nicht pro Sitzung gemessenen Zähler melden, abgewiesen (`METER_LIFECYCLE_BUSY`), wie bei einer Übernahme.
- **Übernommen werden:** die beim Start gespeicherten Preise und der Abrechnungsfaktor, die Aufsichtsperson, der [automatische Stopp](#automatisches-stoppen-und-sitzung-verlängern) samt Verlängerungen und auf einer gemeinsam genutzten Maschine Ihr Platz (eine volle Maschine verhindert keine Aufteilung).
- Eine Sitzung zählt einmal für Wartungspläne nach **Anzahl der Nutzungen**, für die Freischaltung nach beaufsichtigten Nutzungen und bei den Sitzungszahlen im Bericht zu Ressourcenstunden. Die Projektstatistiken zählen jeden Abschnitt für sein Projekt.

#### Regeln für beide Möglichkeiten

- **Beenden und Verlängern während eines Wechsels:** Ein Knoten **Nutzungssitzung beenden** aus einem anderen Flow-Lauf (etwa ein Not-Aus oder eine Abschaltung bei Inaktivität) geht nicht verloren. Er wartet den Wechsel ab und beendet dann die Sitzung: unter dem neuen Projekt oder, falls der Wechsel abgelehnt wird, unter dem alten. Sie können die Sitzung währenddessen verlängern; die neue Stoppzeit bleibt nach dem Wechsel erhalten.
- **Inzwischen anderswo geändert:** Wird Ihre Sitzung aufgeteilt oder auf ein anderes Projekt gewechselt, während der Dialog der Web-App offen ist, auch während Sie Formulare ausfüllen, zeigt der Dialog **Diese Sitzung hat sich geändert** und ändert nichts. Schließen Sie ihn und prüfen Sie Ihre Sitzung. Endet Ihre Sitzung inzwischen, schließt sich der Dialog, und die Web-App meldet **Sitzung läuft nicht mehr**. Die Web-App teilt dem Server außerdem mit, welches Projekt sie angezeigt hat. Ein im selben Augenblick vorgenommener Wechsel wird deshalb nicht überschrieben, sondern Ihr Wechsel mit einer Fehlermeldung abgelehnt.
- **Wer wechseln darf:** nur die Person, der die Sitzung gehört. Administratoren und Ressourcenverwaltende können fremde laufende Sitzungen nicht wechseln; beendete Sitzungen können wie bisher geändert werden. Türen haben keine Sitzungen zum Wechseln.
- Wenn Ihre Installation [Aktionen auf das lokale Netzwerk beschränkt](settings/security.md), gilt für den Wechsel im Web und über die API die Regel für den Sitzungsstart.

Sie können das Projekt auch an einem [Touch-Leser](attractap/using-the-reader.md#das-projekt-einer-laufenden-sitzung-wechseln) wechseln oder über die [REST-API](developer/api-reference.md#projektwechsel) mit `POST /api/resources/{resourceId}/usage/sessions/active/project` und dem Inhalt `{ "mode": "whole-session", "projectId": 12 }`.

## Nutzungshistorie

Die Nutzungshistorie wird auf der [Detailseite](resources/resource-details.md) der Ressource in chronologischer Reihenfolge angezeigt. Sie zeigt alle vergangenen und aktuellen Sitzungen.

<!-- TODO: Screenshot der Nutzungshistorie einfügen -->

Personen mit **Ressourcen bearbeiten** (`resources.update`) oder **Ressourcen-Zugriff verwalten** (`resources.access.manage`) sowie in die Ressource eingewiesene Personen (direkt oder über eine Gruppe, einschließlich Einweisern und Wartenden) sehen die Sitzungen aller Benutzer. Alle anderen sehen nur ihre eigenen Sitzungen sowie projektbezogene Sitzungen eines [Projekts](projects/overview.md), in dem sie Mitglied sind.

Personen mit **Ressourcen bearbeiten** wählen mit dem Auswahlfeld **Sitzungen** über der Liste, wessen Sitzungen sie sieht: **Nur meine** (Standard) oder **Alle Benutzer**. Die Auswahl bleibt in der Adresse der Seite erhalten.

Ist **Nur in die Ressource eingewiesene Personen** gewählt, sehen Personen, die nicht eingewiesen sind, aber eine Ressource mit beaufsichtigter Nutzung verwenden könnten, dort nur **Verfügbar** oder **In Benutzung**: Der ungefilterte Verlauf zeigt die übrigen Sitzungen geschwärzt, nur mit Zeiten und ohne Namen oder Details. Den Verlauf nach einer anderen Person zu filtern ist für sie nicht möglich.

## Siehe auch

- [Detailseite](resources/resource-details.md)
- [Einweisungen](resources/introductions.md)
- [CSV-Export](resources/csv-export.md)
- [Projekte](projects/overview.md)
- [Formulare](forms/overview.md)
