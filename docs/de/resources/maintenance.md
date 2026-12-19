# Wartung

<!-- llms-description: Wartung von Ressourcen mit manuellen Einträgen und automatisierten Wartungsplänen nachverfolgen, inklusive nötiger Berechtigungen. -->

Attraccess hilft Ihnen, die Wartung Ihrer Ressourcen im Blick zu behalten. Sie können manuelle Wartungseinträge erstellen und automatisierte Wartungspläne einrichten, die auf Nutzung oder Zeit basieren.

## Berechtigungen

Sie können die Wartung einer Ressource verwalten, wenn Sie die Berechtigung **Ressourcen-Wartung verwalten** (`resources.maintenance.manage`) haben oder [Einweiser oder Wartender](resources/introductions.md) der Ressource oder einer ihrer Gruppen sind.

## Manuelle Wartung

Manuelle Wartungseinträge dokumentieren einzelne Wartungsarbeiten an einer Ressource.

### Wartungseintrag erstellen

1. Öffnen Sie die [Detailseite](resources/resource-details.md) der Ressource
2. Öffnen Sie den Tab **Wartung**
3. Klicken Sie auf **Neue Wartung**
4. Füllen Sie die Details aus:

| Feld                | Erforderlich | Beschreibung                                                             |
| ------------------- | ------------ | ------------------------------------------------------------------------ |
| **Grund**           | Ja           | Welche Wartung durchgeführt wird                                         |
| **Startzeit**       | Ja           | Wann die Wartung beginnt                                                 |
| **Erwartetes Ende** | Nein         | Wann Sie voraussichtlich fertig sind. Wird nur zur Information angezeigt |

5. Klicken Sie auf **Speichern**

Eine Wartung sperrt die Ressource ab ihrem Start, bis jemand sie abschließt, unabhängig vom erwarteten Ende. Ist das erwartete Ende vorbei, bleibt die Wartung aktiv und wird als **Überfällig** markiert. Eine Wartung mit einer Startzeit in der Zukunft wird als anstehend geführt und sperrt die Ressource erst ab ihrem Start.

> [!NOTE]
> Das gilt auch für die API: Ein beim Anlegen gesendetes `endTime` ist nur das erwartete Ende. Um bereits erledigte Wartung zu erfassen, legen Sie sie an und schließen sie danach ab.

<!-- TODO: Screenshot eines Wartungseintrags einfügen -->

### Wartungseintrag abschließen

1. Öffnen Sie die Detailseite der Ressource
2. Finden Sie den offenen Wartungseintrag im Tab **Wartung**
3. Klicken Sie auf **Als erledigt markieren**
4. Abschlusszeit und abschließender Benutzer werden automatisch erfasst. Die Endzeit wird zur Abschlusszeit und ersetzt das erwartete Ende

An einem Attractap-Touch-Leser können Sie eine Wartung direkt an der Maschine [starten und beenden](attractap/using-the-reader.md#wartung-am-leser).

Eine aktive Wartung können Sie vor oder nach ihrem erwarteten Ende abschließen. Eine Wartung, die noch nicht begonnen hat, kann nicht abgeschlossen werden.

### Details eines Wartungseintrags

Jeder Wartungseintrag enthält:

| Feld                       | Beschreibung                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| **Startzeit**              | Wann die Wartung begonnen hat                                                                       |
| **Ende / erwartetes Ende** | Solange die Wartung offen ist, das erwartete Ende; nach dem Abschluss, wann sie abgeschlossen wurde |
| **Abgeschlossen am**       | Wann die Wartung als erledigt markiert wurde                                                        |
| **Grund**                  | Beschreibung der durchgeführten Wartungsarbeiten                                                    |
| **Erstellt von**           | Benutzer, der den Eintrag erstellt hat                                                              |
| **Abgeschlossen von**      | Benutzer, der den Eintrag als erledigt markiert hat                                                 |

## Wartungsanfragen

> [!NOTE]
> Wartungsanfragen benötigen das Lizenzmodul **maintenance**.

Wer ein Problem bemerkt, kann eine Wartung anfragen. Eine Anfrage benachrichtigt die Personen, die die Wartung der Ressource verwalten dürfen. Sie wandeln sie in eine Wartung um oder verwerfen sie. Wer die Wartung selbst verwalten darf, bekommt das Anfragen nicht angeboten.

- **In der Web-App:** Öffnen Sie die Detailseite der Ressource, klicken Sie auf **Problem melden**, beschreiben Sie das Problem (mindestens 3 Zeichen) und senden Sie die Anfrage. Während eine Wartung läuft, zeigt die Web-App diese Schaltfläche nicht.
- **An einem Attractap-Touch-Reader:** Melden Sie sich mit Ihrer Karte an, öffnen Sie die Ressource und tippen Sie auf [Problem melden](attractap/using-the-reader.md#ein-problem-melden).

Wer die Wartung verwalten darf, bearbeitet diese Anfragen in der Web-App oder [am Touch-Leser](attractap/using-the-reader.md#eine-maschine-verwalten). Den Grund einer Wartung kann jeder am Leser lesen, auch ohne Anmeldung; das gilt auch für den Text einer Anfrage, aus der Sie eine Wartung machen.

### „Ist die Maschine in Ordnung?“ beim Sitzungsende

Bevor Sie **Ihre eigene** Sitzung beenden, fragt Attraccess **Ist die Maschine in Ordnung?**:

- **Maschine ist in Ordnung** beendet die Sitzung wie gewohnt.
- **Wartung nötig** fragt **Was ist das Problem?** (mindestens 3 Zeichen). Nach **Weiter** endet die Sitzung und Ihre Wartungsanfrage wird erstellt.
- **Abbrechen** lässt die Sitzung weiterlaufen.

Die Frage kommt vor den Formularen zum Nutzungsende (und nach den Notizen, wenn Sie **Mit Notizen beenden** gewählt haben). Die Anfrage wird erst erstellt, wenn die Sitzung beendet ist: Brechen Sie ein Formular ab oder schlägt das Beenden fehl, wird nichts gesendet. Endet die Sitzung, aber die Anfrage kann nicht gesendet werden, erhalten Sie eine Warnung; nutzen Sie dann **Problem melden**.

Die Web-App fragt, wenn Sie Ihre Sitzung über die Sitzungssteuerung einer Ressource beenden (auf ihrer Detailseite, an einer angehefteten Ressource im Dashboard oder auf ihrer Kiosk-Seite). Attractap-Touch-Reader fragen, wenn Sie Ihre Sitzung stoppen. Nicht gefragt wird beim Beenden oder Übernehmen einer fremden Sitzung, beim Banner der aktiven Sitzungen, im Dashboard-Widget **Meine Sitzungen**, bei QR-Code-Links, die eine Sitzung beenden, beim Abmelden im Kiosk, bei automatischen Sitzungsenden und bei Flows. Die Abfrage ist nur Teil der Oberfläche: API-Clients und Reader mit älterer Firmware beenden Sitzungen ohne sie. Attractap-Lite-Reader haben keinen Bildschirm und fragen nie.

Die Frage ist für jede Ressource **standardmäßig eingeschaltet**. Um sie für eine Ressource abzuschalten, öffnen Sie ihre **Einstellungen** → **Ressourcentyp und Verhalten** (bei ausgewähltem Typ **Maschine**) und deaktivieren **Beim Sitzungsende „Maschine in Ordnung?“ fragen**. Der Schalter erscheint nur mit dem Lizenzmodul maintenance.

## Automatisierte Wartungspläne

Wartungspläne erstellen automatisch Wartungserinnerungen basierend auf Nutzung oder Zeit. So wird sichergestellt, dass Ressourcen regelmäßig gewartet werden.

### Wartungsplan erstellen

1. Öffnen Sie die Detailseite der Ressource
2. Öffnen Sie den Tab **Wartung** und dort die Wartungspläne
3. Klicken Sie auf **Neuer Plan**
4. Wählen Sie einen Auslösertyp und konfigurieren Sie ihn

<!-- TODO: Screenshot der Wartungsplanerstellung einfügen -->

### Auslösertypen

| Auslösertyp       | Beschreibung                                                           | Beispiel                         |
| ----------------- | ---------------------------------------------------------------------- | -------------------------------- |
| **USAGE_HOURS**   | Löst nach einer bestimmten Anzahl von Nutzungsstunden aus              | Wartung alle 100 Betriebsstunden |
| **USAGE_COUNT**   | Löst nach einer bestimmten Anzahl von Nutzungssitzungen aus            | Wartung alle 500 Sitzungen       |
| **TIME_INTERVAL** | Löst nach einer bestimmten Zeitspanne aus (Tage, Stunden oder Minuten) | Wartung alle 30 Tage             |

### Plan-Einstellungen

| Einstellung      | Beschreibung                                                                          |
| ---------------- | ------------------------------------------------------------------------------------- |
| **Auslösertyp**  | Einer von USAGE_HOURS, USAGE_COUNT oder TIME_INTERVAL                                 |
| **Auslöserwert** | Der Schwellenwert, der die Wartung auslöst (z.B. 100 Stunden, 500 Sitzungen, 30 Tage) |
| **Dauerbasis**   | Bei zeitbasierten Nutzungsplänen: Sitzungsdauer oder Maschinenbetriebsdauer           |
| **Aktiviert**    | Ob der Plan derzeit aktiv ist                                                         |

Die Sitzungsdauer zählt Nutzungssitzungen. Die Betriebsdauer zählt den aufgezeichneten Maschinenbetrieb, einschließlich Zeiten ohne aktive Nutzungssitzung. Bestehende Pläne behalten die Sitzungsdauer; aus alten Nutzungssitzungen werden keine Betriebszeiten erzeugt.

Beide Grundlagen berücksichtigen die laufende Dauer offener Intervalle. Für den nächsten Wartungszyklus zählt nur die Zeit nach dem letzten Wartungsabschluss: Überschreitet eine Sitzung oder ein Betriebsintervall diesen Zeitpunkt, wird die Dauer dort ohne Rundung aufgeteilt. Vor dem ersten Abschluss beginnt der Zyklus mit der Erstellung der Ressource. Die regelmäßige Auswertung läuft alle fünf Minuten; das Erkennen einer Schwellenüberschreitung kann daher entsprechend verzögert sein.

> [!NOTE]
> Das Deaktivieren eines Plans pausiert die Erinnerungen, nicht die Erfassung der Dauer. Beim erneuten Aktivieren zählt die Zeit seit dem unveränderten Beginn des Wartungszyklus.

### So funktionieren automatisierte Pläne

1. Der Plan überwacht den konfigurierten Auslöser (Nutzungsstunden, Sitzungsanzahl oder verstrichene Zeit)
2. Wenn der Schwellenwert erreicht ist, wird eine Wartungserinnerung erstellt
3. Ein Ressourcenverwalter führt die Wartung durch und markiert den Eintrag als erledigt
4. Der Zähler wird zurückgesetzt und der Plan beginnt, den nächsten Schwellenwert zu verfolgen

> [!TIP]
> Sie können mehrere Pläne für dieselbe Ressource kombinieren. Richten Sie beispielsweise einen Plan für alle 100 Betriebsstunden und einen weiteren für alle 6 Monate ein -- je nachdem, was zuerst eintritt.

## Fortschritt und Handlungsbedarf

Jeder aktive Wartungsplan zeigt als Fortschrittsbalken, wie weit er ist, zum Beispiel **Linsenreinigung · 17 von 20 h**: in der Kachel **Wartung** der [Detailseite](resources/resource-details.md) und im Tab **Wartung**. Ab 85 % wechselt der Balken in die Warnfarbe.

Wer Wartungen verwalten darf, sieht auf der Detailseite unter **Handlungsbedarf**:

- jede offene Wartungsanfrage mit einer Schaltfläche zur Bearbeitung
- eine Wartung, die in den nächsten 7 Tagen beginnt
- jeden Plan, der 100 % erreicht hat

## Siehe auch

- [Detailseite](resources/resource-details.md)
- [Nutzungsverfolgung](resources/usage-tracking.md)
- [Ressourcen](resources/overview.md)
