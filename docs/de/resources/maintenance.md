# Wartung

<!-- llms-description: Maschinen für die Wartung sperren, Probleme melden lassen und Zeitpläne anlegen, die nach Nutzungsstunden, Sitzungen oder Zeit eine Wartung starten. -->

Behalten Sie im Blick, was Pflege braucht: Sperren Sie eine Maschine sofort, planen Sie Arbeiten voraus, lassen Sie sich Probleme melden und von Attraccess an Fälliges erinnern.

![Der Tab Wartung: die wichtigsten Zahlen, eine offene Anfrage mit den Schaltflächen Wartung starten und Ablehnen und die anstehende Wartung](../../_media/app/de/resources-maintenance.webp)

> [!NOTE]
> Alles auf dieser Seite benötigt das Modul **Wartung** (`maintenance`) in Ihrer Lizenz. Solange das Modul fehlt oder [ausgeschaltet](settings/overview.md#module) ist, blockiert Wartung nichts und wird nirgends angezeigt. Die Einträge bleiben erhalten und gelten wieder, wenn das Modul zurückkommt.

Während einer Wartung kann niemand eine Sitzung starten, außer den Personen, die die Wartung verwalten dürfen. Sie können die Maschine weiter nutzen, um sie zu reparieren und zu testen. Eine bereits laufende Sitzung geht weiter.

## Berechtigungen

Sie können die Wartung einer Ressource verwalten, wenn Sie direkt oder über eine Gruppe ihr [Einweiser oder Wartender](resources/introductions.md#rollen) sind oder die Berechtigung **Ressourcen-Wartung verwalten** haben.

## Eine Maschine sofort sperren

1. Öffnen Sie die Ressource.
2. Klicken Sie auf **Sofort-Wartung**.
3. Geben Sie bei Bedarf einen Grund ein. Alle können ihn lesen, auch am Leser.
4. Klicken Sie auf **Jetzt starten**.

![Der Dialog Sofort-Wartung mit einem Grund](../../_media/app/de/resources-instant-maintenance.webp)

Wenn die Arbeit erledigt ist, öffnen Sie den Tab **Wartung** und klicken Sie auf **Als erledigt markieren**. Erst dann können andere die Maschine wieder nutzen. Beides geht auch [am Touch-Leser](attractap/using-the-reader.md#wartung-am-leser).

## Eine Wartung planen

1. Öffnen Sie den Tab **Wartung** der Ressource.
2. Klicken Sie auf **Neue Wartung**.
3. Wählen Sie die **Startzeit**. Wenn Sie wissen, wie lange es dauert, schalten Sie **Erwartetes Ende bekannt?** ein und tragen Sie das **Erwartete Ende** ein.
4. Geben Sie bei Bedarf einen Grund ein und klicken Sie auf **Speichern**.

Die Maschine ist ab der Startzeit gesperrt. Das erwartete Ende ist nur ein Hinweis für andere: Die Maschine bleibt gesperrt, bis jemand auf **Als erledigt markieren** klickt, und gilt bis dahin als **Überfällig**.

## Wartungsanfragen

Alle, denen ein Problem auffällt, können es melden. Sie entscheiden dann, was geschieht.

```mermaid
flowchart TD
  accTitle: Was mit einem gemeldeten Problem geschieht
  A[Jemand meldet ein Problem] --> B[Einweiser und Wartende werden benachrichtigt]
  B --> C{Sie entscheiden}
  C -->|Wartung starten| D[Maschine ist gesperrt]
  C -->|Ablehnen| E[Maschine bleibt in Betrieb]
  D -->|Als erledigt markieren| F[Maschine ist wieder frei]
```

- **Melden:** Klicken Sie auf der Seite der Ressource auf **Problem melden**, beschreiben Sie unter **Was ist das Problem?**, was los ist, und klicken Sie auf **Anfrage senden**. Das geht auch [am Touch-Leser](attractap/using-the-reader.md#ein-problem-melden).
- **Entscheiden:** Öffnen Sie den Tab **Wartung** und klicken Sie auf **Wartung starten** oder **Ablehnen**.

![Der Dialog Wartung anfragen mit einer kurzen Beschreibung des Problems](../../_media/app/de/resources-report-problem.webp)

> [!NOTE]
> Wenn Sie aus einer Anfrage eine Wartung starten, wird der Text der Anfrage zum Grund der Wartung. Alle können ihn lesen.

### „Ist die Maschine in Ordnung?“ beim Sitzungsende

Wenn jemand die eigene Sitzung beendet, fragt Attraccess: **Ist die Maschine in Ordnung?** Mit **Wartung nötig** beschreibt die Person das Problem. Sobald die Sitzung beendet ist, erhalten Sie die Meldung als Anfrage.

![Die Frage Ist die Maschine in Ordnung mit den Antworten Maschine ist in Ordnung und Wartung nötig](../../_media/app/de/resources-machine-ok.webp)

- Die Frage kommt in der Web-App und an Attractap-Touch-Lesern. Sie kommt nicht, wenn eine Sitzung von selbst, über **Alle beenden**, über einen QR-Code oder durch einen Flow endet.
- Wer die Wartung der Maschine verwaltet, wird nicht gefragt.
- So schalten Sie die Frage ab: Öffnen Sie **Einstellungen** → **Ressourcentyp und Verhalten** und schalten Sie **Beim Sitzungsende „Maschine in Ordnung?“ fragen** aus.

### Wenn sich eine Sitzung nicht beenden lässt

Ein Gerät, das die Maschine ausschalten soll, kann nicht erreichbar sein. Die Sitzung läuft dann weiter, und man kann es erneut versuchen. Klappt auch der zweite Versuch nicht, beendet Attraccess die Sitzung, damit niemand weiter dafür bezahlt. Die Maschine ist möglicherweise noch an, deshalb sollte jemand nachsehen. Sie wählen, was geschieht:

| Auswahl                          | Nach dem zweiten Fehlversuch                                             |
| -------------------------------- | ------------------------------------------------------------------------ |
| **Beenden und Wartung starten**  | Die Sitzung endet, und die Maschine ist sofort gesperrt                  |
| **Beenden und Wartung anfragen** | Die Sitzung endet, und Sie erhalten eine Anfrage. Das ist voreingestellt |
| **Sitzung laufen lassen**        | Nichts endet. Man kann es beliebig oft versuchen                         |

Sie finden das unter **Einstellungen** → **Ressourcentyp und Verhalten** → **Wenn ein Gerät das Beenden einer Sitzung verhindert**. Solange ein Flow am Ende einer Sitzung ein [iPad](devices/companion-ipad.md) sperrt, steht die Auswahl fest auf **Sitzung laufen lassen**. Mehr dazu: [Wenn sich eine Sitzung nicht beenden lässt](resources/usage-tracking.md#wenn-sich-eine-sitzung-nicht-beenden-lässt).

## Wartungspläne

Mit einem Zeitplan muss niemand mehr eine Liste führen, wann die nächste Wartung fällig ist. Er zählt Stunden, Sitzungen oder Tage und startet von selbst eine Wartung, wenn die Grenze erreicht ist.

```mermaid
flowchart LR
  accTitle: Wann eine geplante Wartung fällig wird
  A[Zeitplan zählt] -->|Grenze erreicht| B[Maschine ist gesperrt]
  B -->|Als erledigt markieren| C[Zählung beginnt bei null]
  C --> A
```

> [!WARNING]
> Wenn die Grenze erreicht ist, wird die Maschine sofort gesperrt. Eine laufende Sitzung geht weiter, aber niemand kann eine neue starten, bis Sie auf **Als erledigt markieren** klicken.

### Einen Zeitplan anlegen

1. Öffnen Sie den Tab **Wartung** der Ressource.
2. Klicken Sie auf **Neuer Zeitplan**.
3. Geben Sie einen **Namen** ein, zum Beispiel „Linse reinigen“.
4. Wählen Sie den **Auslöser-Typ** und die Grenze.
5. Klicken Sie auf **Speichern**.

![Das Formular für einen neuen Zeitplan mit Name, Auslöser-Typ und Grenze](../../_media/app/de/resources-maintenance-schedule.webp)

| Auslöser-Typ        | Zählt                                | Beispiel           |
| ------------------- | ------------------------------------ | ------------------ |
| **Nutzungsstunden** | Wie lange die Maschine genutzt wurde | Alle 50 Stunden    |
| **Nutzungsanzahl**  | Wie viele Sitzungen es gab           | Alle 200 Sitzungen |
| **Zeitintervall**   | Wie viel Zeit vergangen ist          | Alle 90 Tage       |

Bei **Nutzungsstunden** wählen Sie außerdem, was als Nutzung zählt:

- **Sitzungsdauer**: die Zeit aller Sitzungen.
- **Betriebsdauer**: die Zeit, in der die Maschine wirklich lief, auch ohne Sitzung. Ein [Flow](flows/overview.md) muss melden, wann die Maschine läuft.

Eine Maschine kann mehrere Zeitpläne haben, zum Beispiel alle 50 Stunden und alle 6 Monate. Attraccess prüft sie alle paar Minuten. Die erste Zählung beginnt mit dem Anlegen der Ressource.

Im Menü eines Zeitplans können Sie ihn **Bearbeiten**, **Pausieren**, **Fortsetzen** oder **Löschen**. Ein pausierter Zeitplan sperrt die Maschine nicht, zählt aber weiter.

## Was Ihre Aufmerksamkeit braucht

Wer die Wartung verwaltet, sieht den Fortschritt jedes Zeitplans auf der Seite der Ressource. Ab 85&nbsp;% ändert der Balken seine Farbe. **Handlungsbedarf** zeigt offene Anfragen, Wartungen in den nächsten 7 Tagen und fällige Zeitpläne.

## Siehe auch

- [Die Seite einer Ressource](resources/resource-details.md)
- [Zustandsbenachrichtigungen](resources/creating-resources.md#zustandsbenachrichtigungen): wenn ein Gerät ein Problem meldet
