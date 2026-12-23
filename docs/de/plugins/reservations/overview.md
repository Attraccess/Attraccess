# Reservierungen

<!-- llms-description: Mit dem Plugin Reservierungen buchen Mitglieder eine Maschine für eine Zeit: wie eine Buchung abläuft, was Sie brauchen, wo es erscheint. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Reservierungen** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Mit diesem Plugin buchen Mitglieder eine Maschine für eine bestimmte Zeit, im Web oder am Reader. Solange eine Buchung läuft, kann niemand anderes die Maschine starten.

Das lohnt sich für Maschinen, die oft belegt sind: Niemand kommt umsonst. Lassen Sie es bei Maschinen weg, die meistens frei sind. Jede Buchung sperrt die Maschine auch für die anderen, selbst wenn die Person zu spät kommt.

![Der Kalender der Woche mit einer Zeile je Maschine und ihren Buchungen](../../../_media/app/de/reservations-calendar.webp)

## So läuft eine Buchung ab

```mermaid
flowchart TD
  accTitle: So läuft eine Buchung ab
  book[Sie wählen eine Zeit] --> approval{Genehmigung nötig?}
  approval -- Ja --> waiting[Wartet auf Genehmigung]
  waiting -- Wird genehmigt --> confirmed[Bestätigt]
  approval -- Nein --> confirmed
  confirmed --> coming[Zwei Tage vorher: Kommen Sie noch?]
  coming --> start[Sie starten die Maschine: eingecheckt]
  coming -- Niemand startet --> released[Für andere freigegeben]
  start --> done[Abgeschlossen]
```

Beantworten Sie die Frage zwei Tage vorher nicht, bleibt die Buchung einfach bestehen.

## Was es tut und was nicht

- Es **beendet oder übernimmt nie** eine laufende Sitzung. Es greift nur ein, wenn jemand starten möchte.
- Es ist für jede Maschine ausgeschaltet, bis eine verwaltende Person es [einschaltet](plugins/reservations/administration.md#reservierungen-für-eine-ressource-aktivieren).
- Eine Buchung erlaubt Ihnen nicht, eine Maschine zu benutzen. Die [Einweisung](resources/introductions.md) brauchen Sie trotzdem.

## Wo Sie es finden

| Wo                                     | Was                                                                   |
| -------------------------------------- | --------------------------------------------------------------------- |
| Seite einer Maschine                   | **Diese Woche**: buchen, Ihre Buchungen, wer als Nächstes dran ist    |
| **Reservierungen** in der Seitenleiste | Der Kalender; verwaltende Personen finden hier auch **Zu genehmigen** |
| Ihr Dashboard                          | Die Kachel **Anstehende Reservierungen**, die Sie selbst hinzufügen   |
| Attractap-Reader mit Display           | Wann die Maschine reserviert ist; am Touch können Sie auch buchen     |
| Ihre Kontoseite                        | **Kalender-Feeds (iCal)** für Ihre eigene Kalender-App                |

## Was Sie brauchen

- Eine bezahlte Lizenz mit dem Modul `reservations`. Die kostenlose Community-Lizenz enthält es nicht (siehe [Lizenz fehlt](plugins/installing-plugins.md#lizenz-fehlt)). Sie können den Schlüssel zusätzlich zu Ihrem Community-Schlüssel eintragen. Lizenzen: [contact@attraccess.com](mailto:contact@attraccess.com).
- Attraccess 2.1 oder neuer.
- Für E-Mails: ein eingerichteter [E-Mail-Server](setup/smtp-email.md). Ohne ihn kommen Nachrichten trotzdem in der App und auf dem Handy an.

## Weiterlesen

- **Mitglieder:** [Reservierungen nutzen](plugins/reservations/using-reservations.md)
- **Administratoren:** [Reservierungen administrieren](plugins/reservations/administration.md)
- **Entwickler:** [Reservierungs-API](plugins/reservations/api.md)
