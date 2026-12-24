# Reservierungen administrieren

<!-- llms-description: Reservierungen für eine Maschine einschalten sowie Regeln, buchbare Zeiten, Zeitzone und E-Mail-Texte festlegen. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Reservierungen** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Reservierungen werden für jede Maschine einzeln eingeschaltet, und jede Maschine hat ihre eigenen Regeln. Beginnen Sie mit der einen Maschine, an der man Schlange steht.

## Plugin installieren

1. Besorgen Sie eine Lizenz mit dem Modul `reservations` und fügen Sie sie unter **Einstellungen → Allgemein → Lizenzschlüssel** hinzu (siehe [Lizenz fehlt](plugins/installing-plugins.md#lizenz-fehlt)).
2. Installieren Sie das Plugin **Reservierungen** aus dem [Marktplatz](plugins/installing-plugins.md#aus-dem-marktplatz-installieren).
3. Prüfen Sie die [Zeitzone](#zeitzone) des Servers.
4. Richten Sie für E-Mails den [E-Mail-Server](setup/smtp-email.md) ein.

Fehlt die Lizenz, werden Buchungen nicht durchgesetzt: Alle können die Maschinen starten, als gäbe es keine.

Zum Buchen am Attractap Touch ist Firmware 2.23.0 oder neuer nötig.

## Reservierungen für eine Ressource aktivieren

1. Öffnen Sie die Einstellungen der Ressource und gehen Sie zur Gruppe **Reservierungen**.
2. Schalten Sie unter **Buchung** **Reservierungen für diese Ressource aktivieren** ein.
3. Legen Sie unter **Wer darf buchen** fest, wer das darf.
4. Wählen Sie **Speichern**. Jeder Eintrag der Gruppe wird für sich gespeichert.

![Die Gruppe Reservierungen in den Einstellungen einer Ressource mit ihren fünf Einträgen](../../../_media/app/de/reservations-settings.webp)

Sie brauchen die Berechtigung **Ressourcen bearbeiten**. Die Voreinstellungen passen für die meisten Maschinen. Diese Einstellungen können Sie ändern:

| Eintrag               | Einstellung                                                         | Voreinstellung                         | Gut zu wissen                                                 |
| --------------------- | ------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------- |
| **Buchung**           | **Wer darf buchen**                                                 | Alle, die die Ressource starten dürfen | Oder nur verwaltende Personen, oder jeder angemeldete Nutzer  |
|                       | **Buchungen müssen von einer verwaltenden Person genehmigt werden** | Aus                                    | Gilt auch für Buchungen der verwaltenden Personen selbst      |
|                       | **Check-in verlangen**                                              | Ein                                    | Aus: Eine ungenutzte Buchung bleibt bis zu ihrem Ende         |
| **Buchungsregeln**    | **Zeitraster**                                                      | 15 Min.                                | Beginn und Dauer richten sich danach                          |
|                       | **Mindestdauer** / **Höchstdauer**                                  | 15 Min. / 4 Std.                       |                                                               |
|                       | **Höchstens so viele Tage im Voraus buchen**                        | 30                                     | Bis zu 730                                                    |
|                       | **Späteste Buchung vor Beginn**                                     | 0                                      | 0: bis zur letzten Minute                                     |
| **Limits und Puffer** | **Puffer vor** / **nach einer Buchung**                             | 0                                      | Zeit zum Putzen oder Abkühlen                                 |
|                       | **Aktive Buchungen pro Nutzer**                                     | 3                                      | 0: unbegrenzt                                                 |
| **Check-in**          | **Karenzzeit für den Check-in**                                     | 15 Min.                                | Danach wird eine ungenutzte Buchung freigegeben               |
|                       | **Frühes Einchecken**                                               | 15 Min.                                | So früh darf man starten                                      |
|                       | **Bestätigung zum Starten so lange vor einer Reservierung**         | 60 Min.                                | Andere werden vor dem Start gefragt. 0: nie                   |
|                       | **Übergabe-Erinnerung vor einer Reservierung**                      | 15 Min.                                | Erinnert die Person an der Maschine, fertig zu werden. 0: aus |
| **Buchbare Zeiten**   | Zeiten je Wochentag                                                 | Keine                                  | Siehe [unten](#buchbare-zeiten)                               |

Änderungen gelten für neue Buchungen. Die Einstellungen unter **Check-in** gelten auch für bestehende.

### Buchbare Zeiten

- Ganz ohne Zeiten lässt sich die Maschine rund um die Uhr buchen.
- Sobald ein Wochentag Zeiten hat, sind Wochentage ohne Zeiten für Buchungen geschlossen.
- Eine Buchung muss samt Puffer in **einen** Zeitraum passen. Mit 08:00–12:00 und 12:00–16:00 kann niemand von 11:00 bis 13:00 buchen. Tragen Sie stattdessen 08:00–16:00 ein.
- Für Buchungen über Mitternacht lassen Sie einen Tag um 24:00 enden und den nächsten um 00:00 beginnen.
- Pro Tag sind bis zu 8 Zeiträume möglich.

Diese Zeiten begrenzen nur Buchungen. Ohne Buchung lässt sich die Maschine weiterhin jederzeit starten.

### Wer Buchungen verwaltet

Alle mit der Berechtigung **Ressourcen bearbeiten** sowie die Personen, die die Maschine betreuen oder einweisen. Sie sehen alle Buchungen, [genehmigen](plugins/reservations/using-reservations.md#genehmigung) sie und können sie ändern, stornieren oder beenden.

### Reservierungen deaktivieren

> [!WARNING]
> Schalten Sie Reservierungen aus, werden alle künftigen Buchungen der Maschine storniert und die Personen benachrichtigt. Attraccess zeigt, wie viele es sind, und fragt vorher nach.

Eine laufende Buchung bleibt, hält aber niemanden mehr vom Starten ab.

Verringern Sie, wie viele Personen eine Maschine gleichzeitig nutzen können, werden ebenfalls die neuesten Buchungen storniert, die nicht mehr passen.

## Wartung und Störungen

Eine Wartung storniert keine Buchungen. Wer betroffen ist, erhält eine Nachricht mit allen betroffenen Buchungen; ob Sie sie stornieren, entscheiden Sie. Ebenso ist es, wenn eine Maschine ein Problem meldet und jemand sie für die nächsten 24 Stunden gebucht hat.

## Zeitzone

Buchungen richten sich nach der Uhr des Servers. Setzen Sie `TZ` in der `.env` des Servers, zum Beispiel `TZ=Europe/Berlin`, und starten Sie neu. Ohne diese Angabe verwendet das Docker-Image UTC, und in Mitteleuropa sind alle Zeiten um ein oder zwei Stunden verschoben.

## Benachrichtigungskategorien

Alle können Nachrichten in ihren Benachrichtigungseinstellungen ein- und ausschalten, getrennt für App, Handy und E-Mail: meine Buchungen, Genehmigungen, Erinnerungen, Verfügbarkeit, Übergabe und Starts trotz Reservierung.

## E-Mail-Vorlagen

1. Öffnen Sie **Einstellungen → E-Mail → Vorlagen**. Die E-Mails des Plugins sind mit „Plugin: reservations“ gekennzeichnet.
2. Öffnen Sie eine und ändern Sie Betreff und Text. **Variablen** zeigt, was Sie einfügen können, unter **Übersetzungen** stehen die deutschen und englischen Texte.

Ein Update des Plugins überschreibt Ihre Vorlagen nie. Möchten Sie seine neueren Texte, verwenden Sie **Auf Standard zurücksetzen**.

## Wenn das Plugin nicht antwortet

Kann das Plugin eine Buchung nicht prüfen, zum Beispiel wegen eines Fehlers, startet die Maschine **nicht**: Die Meldung lautet „Vorübergehend nicht startbar“.

Soll man dann trotzdem starten können, öffnen Sie die Einstellungen der Ressource, gehen zu **Attractap-Anzeige** und stellen **Wenn die Prüfung des Plugins fehlschlägt** auf **Start erlauben**. Dann sind auch Starts möglich, wenn jemand anderes gebucht hat.

## Audit-Log

Buchungen, Entscheidungen, Nichterscheinen, geänderte Einstellungen und Starts trotz Buchung stehen im [Audit-Log](settings/audit-log.md).

## Betrieb mit einer Instanz

> [!WARNING]
> Betreiben Sie mit diesem Plugin nur **einen** Attraccess-Server. Mit zweien laufen Erinnerungen und Check-ins durcheinander.

Ist der Server aus, wenn eine Buchung beginnt, kann die Nachricht fehlen, dass noch jemand die Maschine benutzt. Buchungen gehen durch einen Neustart nicht verloren.
