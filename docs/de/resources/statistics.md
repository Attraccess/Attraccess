# Statistik

<!-- llms-description: Nutzung auswerten: aktivste Mitglieder, längste Sitzungen und beliebteste Maschinen für die Mitgliederversammlung, und der eigene anonyme Vergleich. -->

Wer war am aktivsten, wie lange lief der längste Druck, und wann ist in der Werkstatt am meisten los? Die Seite **Statistik** beantwortet das für einen Zeitraum Ihrer Wahl, zum Beispiel für den letzten Monat oder das letzte Jahr.

## Die eigene Nutzung

Jedes Mitglied sieht unter **Statistik** die eigenen Stunden, Sitzungen, aktiven Tage und Maschinen. **Im Vergleich** zeigt, wie die eigene Nutzung zu der aller anderen steht.

Der Vergleich ist anonym: Er nennt keine Namen, keine Rangliste und keine Summen, und seine Werte sind gerundet. Er erscheint nur, wenn der Zeitraum mindestens 28 Tage lang ist und mindestens 5 andere Mitglieder aktiv waren. Sonst wäre erkennbar, wer gemeint ist.

## Alle Mitglieder

Den Reiter **Alle Mitglieder** sehen nur Personen mit der Berechtigung [**Ressourcen-Berichte exportieren**](user-management/permissions.md).

| Bereich                      | Zeigt                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| Kacheln                      | Stunden, Sitzungen und aktive Mitglieder, auch für den gleich langen Zeitraum davor   |
| **Aktivste Mitglieder**      | Stunden, Sitzungen, aktive Tage, verschiedene Ressourcen, längste Sitzung. Sortierbar |
| **Längste Sitzungen**        | Die zehn längsten Sitzungen                                                           |
| **Beliebteste Ressourcen**   | Stunden, Sitzungen und Mitglieder pro Maschine                                        |
| **Stunden pro Monat**        | Der Verlauf im Zeitraum                                                               |
| **Wann ist am meisten los?** | Beginn der Sitzungen nach Wochentag und Uhrzeit                                       |
| **Engagement**               | Wer Einweisungen gegeben, Sitzungen beaufsichtigt oder Wartungen erledigt hat         |

Für die längsten 3D-Drucke wählen Sie unter **Ressourcengruppe** die Gruppe Ihrer Drucker.

> [!WARNING]
> Die Ranglisten sind personenbezogene Daten. Schalten Sie **Namen ausblenden** ein, bevor Sie die Seite auf einer Versammlung zeigen, oder fragen Sie die genannten Mitglieder vorher.

## Auf dem Dashboard

Zwei Widgets zeigen die Stunden und Sitzungen von heute und diesem Jahr. In der großen Größe nennen sie auch die meistgenutzten Maschinen. Sie fügen sie auf dem Dashboard unter **Ressourcen** hinzu.

- **Meine Nutzung**: die eigenen Zahlen, für jedes Mitglied.
- **Gesamtnutzung**: die Zahlen aller Mitglieder ohne Namen, nur mit der Berechtigung **Ressourcen-Berichte exportieren**.

## Was die Zahlen bedeuten

- Gezählt werden beendete Sitzungen, die im Zeitraum **beginnen**, mit ihrer vollen Länge. Laufende Sitzungen fehlen.
- Eine Sitzung, die [auf Projekte aufgeteilt](resources/usage-tracking.md#ab-jetzt-aufteilen) wurde, zählt einmal.
- Türöffnungen zählen nicht.
- Gelöschte Konten bleiben in den Summen, aber nicht in den Ranglisten.
- Eine Sitzung, die niemand beendet hat, kann sehr lang sein und die Rangliste anführen. Blenden Sie solche Sitzungen unter **Sitzungsdauer** aus, zum Beispiel mit **Nur bis 48 Stunden**.

## Siehe auch

- [CSV-Export](resources/csv-export.md)
- [Nutzungsverfolgung](resources/usage-tracking.md)
