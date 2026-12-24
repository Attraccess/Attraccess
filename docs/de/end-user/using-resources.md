# Ressourcen nutzen

<!-- llms-description: Wie Sie eine Maschine finden, eingewiesen werden, eine Sitzung starten, verlängern und beenden, unter Aufsicht arbeiten, bezahlen, Türen öffnen und Probleme melden. -->

Eine **Ressource** ist eine Maschine, ein Werkzeug, ein Arbeitsplatz oder eine Tür. Sie starten eine Sitzung, wenn Sie mit der Arbeit beginnen, und beenden sie, wenn Sie fertig sind.

```mermaid
flowchart LR
  accTitle: Von der Suche nach der Maschine bis zum Ende der Sitzung
  find[Maschine finden] --> intro[Einmal einweisen lassen]
  intro --> start[Sitzung starten]
  start --> stop[Sitzung beenden]
```

Gibt es an der Maschine einen Kartenleser, können Sie auch Ihre Karte verwenden: siehe [Leser benutzen](attractap/using-the-reader.md).

## Eine Maschine finden

1. Öffnen Sie **Ressourcen**
2. Tippen Sie einen Namen in das Suchfeld oder wählen Sie eine Maschine aus der Liste

| Alle Ihre Maschinen                                                                                                       | Der Filter                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ![Ressourcenliste auf dem Smartphone mit Suchfeld und Status jeder Maschine](../../_media/app/de/end-user-resources.webp) | ![Filter mit den Schaltern für Maschinen, die Sie benutzen, und Maschinen, für die Sie eingewiesen sind](../../_media/app/de/end-user-resources-filter.webp) |

> [!TIP]
> **Fehlt eine Maschine oder ist die Liste leer?** Zuerst zeigt die Liste nur Maschinen, für die Sie schon eingewiesen sind. Ist sie leer, wählen Sie **Alle Maschinen anzeigen**. Sonst wählen Sie die Filter-Schaltfläche neben dem Suchfeld und schalten Sie **ich bin bereits Eingewiesen / Berechtigt** aus.

**Klebt ein QR-Code an der Maschine?** Scannen Sie ihn mit der Kamera Ihres Smartphones oder mit der QR-Schaltfläche neben dem Suchfeld. Er führt Sie direkt zur Maschine. Manche Codes starten oder beenden die Sitzung sofort.

Am Status sehen Sie, ob Sie starten können:

| Status                      | Bedeutung                                                      |
| --------------------------- | -------------------------------------------------------------- |
| **Verfügbar** oder **Frei** | Niemand benutzt sie                                            |
| **In Benutzung**            | Jemand benutzt sie                                             |
| **In Benutzung 2/3**        | Zwei von drei Plätzen sind belegt, Sie können noch starten     |
| **Voll**                    | Alle Plätze sind belegt                                        |
| **In Wartung**              | Sie wird repariert oder gewartet, Sie können nicht starten     |
| **Außer Betrieb**           | Ein angeschlossenes Gerät oder eine Prüfung meldet ein Problem |

## Einweisen lassen

An den meisten Maschinen muss Ihnen zuerst jemand zeigen, wie Sie sie sicher benutzen. Das heißt Einweisung, und die Person, die sie gibt, ist ein Einweiser.

1. Öffnen Sie die Maschine
2. Wählen Sie **Zuerst die Sicherheitsregeln lesen**, falls es die Schaltfläche gibt
3. Wählen Sie **… fragen** mit dem Namen des Einweisers, oder **Die Einweiser fragen**, wenn es mehrere gibt
4. Eine Nachricht ist schon vorbereitet. Ändern Sie sie, wenn Sie möchten, und wählen Sie **Senden** (den Pfeil)
5. Treffen Sie den Einweiser an der Maschine. Danach bestätigt er die Einweisung in Attraccess, und Sie können starten

| Sie brauchen eine Einweisung                                                                                                   | Die Nachricht an den Einweiser                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| ![Seite einer Maschine mit dem Hinweis, dass eine Einweisung nötig ist](../../_media/app/de/end-user-introduction-needed.webp) | ![Unterhaltung mit einer vorbereiteten Bitte um eine Einweisung](../../_media/app/de/end-user-introduction-ask.webp) |

**Bei einer Einweisung in der Gruppe** scannen Sie einen QR-Code mit Ihrem Smartphone, melden sich an und geben den sechsstelligen Code vom Bildschirm ein. Sie sind sofort eingewiesen.

Manche Maschinen brauchen keine Einweisung. Zeigt eine Maschine **Nachschulung fällig**, lassen Sie sie sich bald von einem Einweiser noch einmal zeigen, bevor sie für Sie gesperrt wird.

## Eine Sitzung starten

1. Öffnen Sie die Maschine
2. Wählen Sie ein **Projekt**, wenn die Arbeit zu einem gehört
3. Wählen Sie **Ressource verwenden**
4. Füllen Sie das Formular aus oder geben Sie an, wie lange Sie brauchen, falls die Maschine danach fragt

| Starten                                                                                                           | Wie lange dauert es?                                                                                           |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| ![Seite einer Maschine mit Projektauswahl und Startschaltfläche](../../_media/app/de/end-user-session-start.webp) | ![Dialog mit der Frage, wie lange Sie die Maschine nutzen](../../_media/app/de/end-user-session-duration.webp) |

Möchten Sie eine Notiz hinterlassen, öffnen Sie das Menü neben der Schaltfläche und wählen Sie **Mit Notizen starten**.

## Während Ihre Sitzung läuft

![Laufende Sitzung mit Dauer, automatischem Ende und der Schaltfläche zum Beenden](../../_media/app/de/end-user-session-running.webp)

**Mehr Zeit:** Manche Maschinen stoppen von selbst. Die Seite zeigt, wann, und Attraccess warnt Sie 15 und 5 Minuten vorher. Brauchen Sie länger, wählen Sie eine der **+**-Schaltflächen oder **Auf Maximum verlängern**.

**Anderes Projekt:** Wählen Sie **Projekt wechseln**. **Ganze Sitzung** korrigiert eine falsche Auswahl, **Ab jetzt aufteilen** bucht nur die Zeit ab jetzt auf das neue Projekt. Mehr dazu unter [Nutzungserfassung](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln).

## Ihre Sitzung beenden

1. Öffnen Sie die Maschine
2. Wählen Sie **Sitzung beenden**
3. Beantworten Sie die Frage, ob die Maschine in Ordnung ist, oder füllen Sie das Formular aus, falls die Maschine danach fragt

> [!WARNING]
> Beenden Sie Ihre Sitzung immer, wenn Sie fertig sind. Sonst blockiert sie die Maschine für andere und kostet Sie womöglich weiter Geld.

**„Sitzung nicht beendet“?** Ein Gerät an der Maschine hat nicht reagiert, deshalb läuft Ihre Sitzung noch.

1. Wählen Sie **Erneut versuchen**
2. Hilft das nicht, wählen Sie **Verantwortliche benachrichtigen**. Eine fertige Nachricht geht an die Personen, die sich um die Maschine kümmern
3. Meldet Attraccess, dass die Maschine **möglicherweise noch an** ist, stellen Sie sicher, dass sie ausgeschaltet ist

## Unter Aufsicht arbeiten

Manche Maschinen dürfen Sie auch benutzen, während ein Einweiser neben Ihnen steht, zum Beispiel beim Üben.

1. Wählen Sie **Ressource verwenden** und füllen Sie aus, wonach die Maschine fragt
2. Wählen Sie einen Einweiser aus der Liste. Er erhält eine Anfrage und hat 30 Sekunden Zeit, sie anzunehmen
3. Oder wählen Sie einen Leser und lassen Sie den Einweiser seine Karte daran halten
4. Die Sitzung startet von selbst, sobald der Einweiser zugestimmt hat

![Dialog zur Auswahl eines Einweisers als Aufsicht](../../_media/app/de/end-user-supervision.webp)

Die Aufsicht kann die Sitzung auch beenden. An manchen Maschinen werden Sie nach genügend beaufsichtigten Sitzungen automatisch eingewiesen.

## Gemeinsam genutzte Maschine verwenden

An manchen Maschinen können mehrere Personen gleichzeitig arbeiten. Alle haben ihre eigene Sitzung, eine pro Maschine.

- Sie können starten, solange der Status nicht **Voll** ist
- **Sitzung beenden** beendet Ihre eigene Sitzung, nie die einer anderen Person
- Unter Ihrer Sitzung sehen Sie, wer noch an der Maschine arbeitet

## Wenn jemand anderes die Maschine benutzt

Mit **Aktuellen Nutzer kontaktieren** schreiben Sie dieser Person. An manchen Maschinen können Sie auch **Ressource übernehmen** wählen: Das beendet die andere Sitzung und startet Ihre.

## Eine Tür öffnen

Öffnen Sie die Tür in der Ressourcenliste und wählen Sie **Öffnen**. Manche Türen zeigen stattdessen **Aufschließen**, **Abschließen** und **Falle öffnen**. Auch für die meisten Türen brauchen Sie eine Einweisung.

## Preise und Ihr Guthaben

Kostet eine Maschine etwas, steht der Preis oben auf ihrer Seite. Die Karte **Sie** zeigt Ihr Guthaben und ein Beispiel, was eine Sitzung kostet.

Unter **Zahlungen** finden Sie Ihr Guthaben und alle Buchungen. Hat Ihre Werkstatt ein Kartenterminal zum Bezahlen, laden Sie Ihr Guthaben dort auf. Sonst fragen Sie das Werkstattpersonal.

![Seite Zahlungen mit Guthaben und Buchungen](../../_media/app/de/billing-own.webp)

Reicht Ihr Guthaben nicht, startet die Maschine nicht und zeigt **Nicht genügend Guthaben**.

## Ein Problem melden

Ist etwas kaputt oder verschmutzt? Wählen Sie auf der Seite der Maschine **Problem melden**, beschreiben Sie es und wählen Sie **Anfrage senden**. Wer sich um die Maschine kümmert, erfährt davon.

![Dialog zum Melden eines Problems](../../_media/app/de/end-user-report-problem.webp)

## Ihre früheren Sitzungen

Öffnen Sie die Maschine und wählen Sie **Verlauf**. Dort sehen Sie Ihre eigenen Sitzungen. Haben Sie das falsche Projekt gewählt, können Sie es hier noch ändern.

## Siehe auch

- [Nachrichten und Benachrichtigungen](end-user/messages.md)
- [Projekte](projects/overview.md)
- [Häufige Probleme](faq/common-issues.md)
- [Eine Maschine reservieren](plugins/reservations/using-reservations.md), wenn Ihre Werkstatt Reservierungen anbietet
