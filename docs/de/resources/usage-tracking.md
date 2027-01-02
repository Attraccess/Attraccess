# Nutzungsverfolgung

<!-- llms-description: Wie Sitzungen funktionieren: Start und Ende, automatisches Stoppen und Verlängern, Übernahme, gemeinsame Maschinen, Projekte und Nutzungshistorie. -->

Attraccess hält jede Nutzung einer Maschine als **Sitzung** fest: wer, von wann bis wann und für welches Projekt. Diese Seite erklärt, wie sich Sitzungen verhalten. Die Schritt-für-Schritt-Anleitung für Nutzer steht unter [Ressourcen nutzen](end-user/using-resources.md).

```mermaid
flowchart TD
  accTitle: Der Ablauf einer Sitzung
  A[Start] --> B[Sitzung läuft]
  B -->|verlängern| B
  B -->|die Person beendet sie| E[Sitzung steht in der Historie]
  B -->|die Zeit ist abgelaufen| E
  B -->|jemand übernimmt| E
  B -->|ein Verantwortlicher beendet sie| E
```

## Starten und Beenden

- **Ressource verwenden** startet eine Sitzung, **Sitzung beenden** beendet sie. Beides geht auf der Seite der Ressource, an [Attractap-Lesern](attractap/using-the-reader.md) und mit einem [QR-Code](resources/qr-codes.md).
- Der Pfeil neben der Schaltfläche bietet **Mit Notizen starten** und **Mit Notizen beenden** an.
- Je nach Ihren Einstellungen wählen Personen außerdem ein Projekt, schätzen die Dauer, füllen ein [Formular](forms/overview.md) aus oder brauchen eine [Aufsicht](resources/introductions.md#beaufsichtigungsmodus).

Ist die Schaltfläche gesperrt und der Status **Start nicht möglich**, ist die Einrichtung unvollständig. Zum Beispiel misst kein Flow einen [Zähler](flows/energy-metering.md), der abgerechnet wird. Wer die Ressource verwaltet, sieht den Grund und eine Schaltfläche zur Lösung.

### Die Sitzung einer anderen Person beenden

Einweiser, Wartende, Personen mit **Ressourcen bearbeiten** und die Aufsicht einer Sitzung können sie beenden: Klicken Sie auf der Seite der Ressource auf **Sitzung von … beenden…**. Die Sitzung endet sofort.

Verlangt die Maschine am Ende ein [Formular](forms/overview.md), können Sie auf **Formular überspringen** klicken, denn oft kennen Sie die Antworten nicht. Bei Ihrer eigenen Sitzung müssen Sie es immer ausfüllen.

Ist die [Übernahme](resources/creating-resources.md#Übernahme-erlauben) erlaubt, können alle, die die Maschine nutzen dürfen, auf **Ressource übernehmen** klicken. Das beendet die andere Sitzung und startet die eigene.

### Wenn sich eine Sitzung nicht beenden lässt

Oft schaltet ein [Flow](flows/device-nodes.md#wenn-ein-knoten-fehlschlägt) die Maschine aus, wenn eine Sitzung endet. Antwortet das Gerät nicht oder lehnt es ab, läuft die Sitzung weiter, und ein Dialog nennt den Grund.

```mermaid
flowchart TD
  accTitle: Was geschieht, wenn ein Gerät das Beenden einer Sitzung verhindert
  A[Erster Versuch schlägt fehl] --> B[Sitzung läuft weiter]
  B -->|Erneut versuchen| C{Reagiert das Gerät?}
  C -->|ja| D[Sitzung endet wie gewohnt]
  C -->|nein| E[Sitzung endet, die Maschine bekommt eine Wartung]
```

| Schaltfläche                        | Was sie bewirkt                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Erneut versuchen**                | Versucht es noch einmal. Notizen und Formularantworten bleiben erhalten                                          |
| **Verantwortliche benachrichtigen** | Schickt eine fertige Nachricht an alle, die die Maschine verwalten                                               |
| **Beenden erzwingen**               | Beendet die Sitzung sofort, ohne Wartung. Nur für Einweiser, Wartende und Personen mit **Ressourcen bearbeiten** |

- Was nach dem zweiten Fehlversuch geschieht, ist eine [Einstellung der Maschine](resources/maintenance.md#wenn-sich-eine-sitzung-nicht-beenden-lässt). Ohne das Modul **maintenance** in Ihrer Lizenz läuft die Sitzung weiter, bis ein Versuch klappt oder jemand das Beenden erzwingt.
- Sperrt ein Flow am Ende ein [iPad](devices/companion-ipad.md), läuft die Sitzung immer weiter, bis das iPad gesperrt ist. Öffnen Sie darauf die Attraccess-App und versuchen Sie es dann erneut.
- Es spielt keine Rolle, wer es versucht und wo. Ein Versuch am Leser zählt wie einer in der Web-App.
- Ist die Zeit abgelaufen, versucht Attraccess es jede Minute von selbst, nach denselben Regeln.
- Ein Flow, der das Beenden absichtlich mit dem Knoten [**Fehler**](flows/node-types.md#fehler) ablehnt, hat immer Vorrang. Dann hilft auch **Beenden erzwingen** nicht. Dasselbe gilt für einen Fehler im Flow selbst, etwa eine Vorlage, die nicht funktioniert.

> [!WARNING]
> Nachdem eine Sitzung so beendet wurde, **ist die Maschine möglicherweise noch an**. Gehen Sie hin und sehen Sie nach.

## Automatisches Stoppen und Sitzung verlängern

Eine Sitzung endet von selbst, wenn die Maschine eine [maximale Sitzungsdauer hat oder eine Dauerschätzung verlangt](resources/creating-resources.md#maximale-sitzungsdauer-und-dauerschätzung).

- Auf der Seite steht **Endet automatisch um …** mit einem Countdown.
- **+1 h** bis **+24 h** und **Auf Maximum verlängern** verlängern die Sitzung, höchstens bis zur maximalen Sitzungsdauer.
- Die Person bekommt 15 und 5 Minuten vor dem Ende eine Nachricht. Ein Touch-Leser an der Maschine [warnt ebenfalls](attractap/using-the-reader.md#warnungen-vor-dem-automatischen-stopp).
- Nach Ablauf der Zeit endet die Sitzung innerhalb von etwa einer Minute und wird wie gewohnt abgerechnet. Formulare für das Ende entfallen.
- Eine Ausnahme ist eine Maschine, deren Flow ein [iPad](devices/companion-ipad.md) sperrt: Solange die Attraccess-App auf dem iPad geschlossen ist, läuft die Sitzung weiter und kostet möglicherweise weiter Geld.

> [!WARNING]
> Ein Flow, der am Ende einer Sitzung den Strom abschaltet, tut das auch beim automatischen Stopp, selbst mitten in einem Druck.

Nach einer Übernahme beginnt die Zeit für die neue Person von vorn.

## Gemeinsam genutzte Maschinen (parallele Sitzungen)

Erlaubt eine Maschine [mehrere Sitzungen gleichzeitig](resources/creating-resources.md#maximale-parallele-sitzungen), startet und beendet jede Person ihre eigene. Die Seite zeigt **In Benutzung 2/4** und die Liste **Weitere aktive Sitzungen**. Wer andere Sitzungen beenden darf, findet neben jedem Eintrag **Sitzung beenden**.

### Wer was bezahlt

- **Sitzungszeit und Gebühr pro Nutzung** zahlt jede Person für ihre eigene Sitzung.
- **Energie, andere Zähler und Laufzeit** werden gleichmäßig auf alle verteilt, die in diesem Moment arbeiten.

Ein Beispiel: Eine Maschine verbraucht 8 kWh, und eine kWh kostet 30 Credits.

| Wer arbeitet    | Verbrauch | Person A       | Person B        |
| --------------- | --------- | -------------- | --------------- |
| Nur A           | 2 kWh     | 2 kWh          |                 |
| A und B         | 2 kWh     | 1 kWh          | 1 kWh           |
| Nur B           | 4 kWh     |                | 4 kWh           |
| **Zu bezahlen** | **8 kWh** | **90 Credits** | **150 Credits** |

Die Abrechnung zeigt den Anteil jeder Person, siehe [Abrechnungstransaktionen](billing/transactions.md#geteilte-sitzungen). Wie Sie jeder Person einen eigenen Zähler geben, steht unter [Zähler bei gemeinsam genutzten Maschinen](flows/energy-metering.md#zähler-bei-gemeinsam-genutzten-maschinen).

### Maschinenstunden und Personenstunden

Angenommen, A arbeitet von 10:00 bis 12:00 Uhr und B von 11:00 bis 13:00 Uhr an derselben Maschine:

| Angabe                           | Bedeutung                                                         | Beispiel  |
| -------------------------------- | ----------------------------------------------------------------- | --------- |
| **Personenstunden**              | Alle Sitzungen zusammengezählt                                    | 4 Stunden |
| **Maschinenstunden mit Sitzung** | Zeit, in der mindestens eine Sitzung lief                         | 3 Stunden |
| **Maschinenlaufzeit**            | Zeit, in der die Maschine wirklich lief, wenn ein Flow das meldet |           |

Sie finden diese Angaben in der Kachel **Nutzung** der Ressource, in der Statistik eines [Projekts](projects/overview.md#nutzungsstatistiken) und im [CSV-Export](resources/csv-export.md#ressourcen-stundenübersicht).

## Sitzungen mit Projekten verknüpfen

Beim Start können Personen eines ihrer [Projekte](projects/overview.md) wählen. Nach der Sitzung kann ihr Besitzer das Projekt in der Historie noch ändern.

### Das Projekt einer laufenden Sitzung wechseln

1. Öffnen Sie die Seite der Ressource.
2. Klicken Sie in Ihrer laufenden Sitzung auf **Projekt wechseln**.
3. Wählen Sie ein anderes Projekt oder **Kein Projekt**.
4. Wählen Sie, wofür der Wechsel gilt, und bestätigen Sie.

![Der Dialog Projekt wechseln mit der Wahl zwischen Ganze Sitzung und Ab jetzt aufteilen](../../_media/app/de/resources-change-project.webp)

|                             | **Ganze Sitzung**                     | **Ab jetzt aufteilen**                                 |
| --------------------------- | ------------------------------------- | ------------------------------------------------------ |
| **Geeignet, wenn**          | Sie das falsche Projekt gewählt haben | Sie mit einer anderen Arbeit beginnen                  |
| **Das neue Projekt erhält** | Alles bisher und alles ab jetzt       | Nur die Nutzung ab jetzt                               |
| **Die Historie zeigt**      | Einen Eintrag                         | Zwei Einträge, der zweite ist als Fortsetzung markiert |
| **Abrechnung**              | Ändert sich nicht                     | Der bisherige Teil wird jetzt abgerechnet              |

Die Maschine läuft in beiden Fällen weiter, und das automatische Ende bleibt gleich. Nur die Person, der die Sitzung gehört, kann ihr Projekt wechseln. Das geht auch [am Touch-Leser](attractap/using-the-reader.md#das-projekt-einer-laufenden-sitzung-wechseln).

#### Ab jetzt aufteilen

- Ob für den zweiten Teil erneut eine Gebühr pro Nutzung anfällt, legen die [Abrechnungseinstellungen](billing/configuration.md#abrechnung-beim-aufteilen-einer-sitzung-auf-projekte) fest.
- Kann ein Zähler, der abgerechnet wird, in diesem Moment nicht gelesen werden, wird die Aufteilung abgelehnt. Die Sitzung läuft unter dem alten Projekt weiter.
- Später ändert **Ganze Sitzung** nur den Teil seit der letzten Aufteilung. Frühere Teile können Sie in der Historie ändern.

## Nutzungshistorie

Der Tab **Verlauf** listet alle Sitzungen einer Ressource, die neuesten zuerst. Klicken Sie auf eine Zeile, um Details, Notizen und Formularantworten zu sehen.

![Der Tab Verlauf mit einer Liste von Sitzungen](../../_media/app/de/resources-history.webp)

| Wer                                                                                                                      | Sieht                                                                                |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Eingewiesene Personen, Einweiser und Wartende der Ressource, **Ressourcen bearbeiten**, **Ressourcen-Zugriff verwalten** | Alle Sitzungen                                                                       |
| Alle anderen                                                                                                             | Eigene Sitzungen und die von [Projekten](projects/overview.md), zu denen sie gehören |

Personen mit **Ressourcen bearbeiten** sehen zuerst nur ihre eigenen Sitzungen. Stellen Sie **Sitzungen** auf **Alle Benutzer**, um auch die anderen zu sehen.

Ob andere sehen, dass eine Maschine gerade benutzt wird und von wem, ist eine [eigene Einstellung](settings/overview.md#sichtbarkeit-der-ressourcennutzung).

## Siehe auch

- [CSV-Export](resources/csv-export.md): Sitzungen in einer Tabelle auswerten
- [Projekte](projects/overview.md)
- [Abrechnung](billing/overview.md)
