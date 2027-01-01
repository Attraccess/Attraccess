# Ressourcen

<!-- llms-description: Was Ressourcen sind (Maschinen, Werkzeuge, Türen), wie die Seite Ressourcen funktioniert, wer welche Maschine sieht und wie eine neue Maschine startklar wird. -->

Eine Ressource ist alles, dessen Zugang und Nutzung Sie verwalten: eine Maschine, ein Werkzeug, ein gemeinsamer Arbeitsplatz oder eine Tür. Sie legen fest, wer sie nutzen darf, und Attraccess hält fest, wer sie wann genutzt hat.

![Die Seite Ressourcen: ein Kasten pro Gruppe mit ihren Maschinen, jede mit Bild und Status](../../_media/app/de/resources-overview.webp)

## Von der neuen Maschine zur ersten Nutzung

```mermaid
flowchart LR
  accTitle: Von der neuen Maschine zur ersten Nutzung
  A[Anlegen] --> B[Einrichten] --> C[Personen einweisen] --> D[Personen nutzen sie]
```

1. [Legen Sie die Ressource an](resources/creating-resources.md) und stellen Sie ihr Verhalten ein.
2. Hinterlegen Sie eine [Dokumentation](resources/documentation.md), vor allem die Sicherheitshinweise.
3. Ernennen Sie [Einweiser](resources/introductions.md), die anderen die Bedienung zeigen.
4. Personen starten und beenden [Sitzungen](resources/usage-tracking.md). Sie kümmern sich um die [Wartung](resources/maintenance.md).

## Maschine oder Tür?

|                        | Maschine                                                         | Tür                                                                          |
| ---------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Geeignet für**       | Drucker, Sägen, Laborgeräte, Werkbänke                           | Eingänge, Räume, Tore                                                        |
| **Was Personen tun**   | Sitzung starten, arbeiten, Sitzung beenden                       | Auf **Aufschließen** oder **Abschließen** tippen, oder nur auf **Öffnen**    |
| **Was Sie sehen**      | Wer sie wie lange und für welches Projekt genutzt hat            | Wer sie wann geöffnet oder abgeschlossen hat                                 |
| **Weitere Funktionen** | Zeitgrenzen, mehrere Personen gleichzeitig, Übernahme, Formulare | [Falle öffnen und Nur Zutritt](resources/creating-resources.md#tür-optionen) |

## Die Seite „Ressourcen“

Öffnen Sie **Ressourcen** in der Seitenleiste. Ressourcen ohne Gruppe stehen unter **Nicht gruppiert**, alle anderen im Kasten ihrer [Gruppe](resources/resource-groups.md).

| Status            | Bedeutung                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------ |
| **Verfügbar**     | Frei                                                                                       |
| **In Benutzung**  | Jemand nutzt sie gerade. **In Benutzung 1/3** bedeutet: Es ist noch Platz für andere       |
| **Voll**          | So viele Personen wie erlaubt nutzen sie                                                   |
| **In Wartung**    | Gesperrt, bis die [Wartung](resources/maintenance.md) erledigt ist                         |
| **Außer Betrieb** | Ein verbundenes Gerät [meldet ein Problem](flows/node-types.md#gesundheitsstatus-geändert) |

- Die **Suche** findet eine Ressource über ihren Namen.
- Der **Filter** im Suchfeld grenzt die Liste ein. **Ich bin bereits Eingewiesen / Berechtigt** ist zu Beginn eingeschaltet. Wer noch keine Einweisung hat, sieht statt einer leeren Liste **Alle Maschinen anzeigen**. Schalten Sie diesen Filter aus, um auch Maschinen zu sehen, für die Sie noch eine Einweisung brauchen.
- Der **Scanner** liest den [QR-Code](resources/qr-codes.md) an einer Maschine und öffnet ihre Seite.
- Wenn Sie laufende Sitzungen haben, bietet ein Hinweis **Meine anzeigen** und **Alle beenden** an. **Alle beenden** überspringt Sitzungen, für die am Ende ein Formular nötig ist. Beenden Sie diese auf der Seite der Ressource.

## Wer welche Maschine sieht

In einer neuen Installation sehen Personen die Maschinen, für die sie eingewiesen sind, und Maschinen, die eine beaufsichtigte Nutzung erlauben. Wer **Ressourcen bearbeiten** oder **Ressourcen-Zugriff verwalten** darf, sieht alle. Das können Sie in den Einstellungen ändern:

- [Sichtbarkeit der Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste): welche Maschinen Personen sehen
- [Sichtbarkeit der Ressourcennutzung](settings/overview.md#sichtbarkeit-der-ressourcennutzung): wer sieht, dass eine Maschine gerade benutzt wird und von wem

Außerdem können Sie [eine ganze Gruppe ausblenden](resources/resource-groups.md#eine-gruppe-ausblenden) für alle, die nicht dazugehören.

## Berechtigungen

Eine [Rolle](user-management/permissions.md) wie **Ressourcen-Verwalter** gibt Personen diese Rechte:

| Berechtigung                        | Erlaubt                                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Ressourcen erstellen**            | Ressourcen anlegen                                                                                     |
| **Ressourcen bearbeiten**           | Einstellungen, Dokumentation, Gruppen und Formulare ändern; jede Ressource nutzen                      |
| **Ressourcen löschen**              | Ressourcen löschen                                                                                     |
| **Ressourcen-Zugriff verwalten**    | Einweisungen, Einweiser und Wartende verwalten                                                         |
| **Ressourcen-Wartung verwalten**    | Die Wartung aller Ressourcen verwalten                                                                 |
| **Ressourcen-Berichte exportieren** | Die [Statistik](resources/statistics.md) aller sehen, den [CSV-Export](resources/csv-export.md) nutzen |

## Siehe auch

- [Die Seite einer Ressource](resources/resource-details.md)
- [Reservierungen](plugins/reservations/overview.md): Maschinen im Voraus buchen (bezahltes Add-on)
