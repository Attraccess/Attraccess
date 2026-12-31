# Statistik

<!-- llms-description: Nutzung auswerten: die eigenen Zahlen mit anonymem Vergleich, und mit Berechtigung die aller oder ausgewählter Mitglieder, gefiltert nach Ressource und Zeitraum. -->

Wer war am aktivsten, wie lange lief der längste Druck, und wann ist in der Werkstatt am meisten los? Die Seite **Statistik** beantwortet das für einen Zeitraum Ihrer Wahl, zum Beispiel für den letzten Monat oder das letzte Jahr.

Jedes Mitglied sieht die eigenen Zahlen. Mit der Berechtigung [**Ressourcen-Berichte exportieren**](user-management/permissions.md) sehen Sie auch die aller oder ausgewählter Mitglieder.

## Filtern

| Filter               | Wirkung                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------- |
| **Zeitraum**         | Die Sitzungen, die darin beginnen                                                           |
| **Personen**         | Alle oder die ausgewählten. **Nur ich** wählt Sie selbst aus. Nur mit Berechtigung          |
| **Ressourcen**       | Alle oder die ausgewählten. Die Liste enthält die Ressourcen, die Sie sehen können          |
| **Ressourcengruppe** | Die Ressourcen einer Gruppe. Zusammen mit **Ressourcen** muss eine Sitzung zu beidem passen |
| **Sitzungsdauer**    | Blendet sehr lange Sitzungen aus, zum Beispiel solche, die niemand beendet hat              |

Die Filter stehen in der Adresse der Seite. So können Sie eine Ansicht als Lesezeichen speichern oder weitergeben. Wählen Sie in einer Tabelle eine Ressource, um nur deren Zahlen zu sehen, und mit Berechtigung ein Mitglied, um nur dessen Zahlen zu sehen. Die Zurück-Taste des Browsers führt zur vorherigen Ansicht.

Mit Berechtigung finden Sie **Statistik** auch im Menü einer Ressourcenseite und auf der Seite eines Benutzers, schon passend gefiltert.

Für die längsten 3D-Drucke wählen Sie unter **Ressourcengruppe** die Gruppe Ihrer Drucker.

## Was Sie sehen

Die Seite passt sich daran an, wie viele Personen ausgewählt sind. Wenn Sie nur Ihre eigenen Zahlen sehen, sieht sie aus wie bei **Eine Person**.

| Bereich                                       | Alle                    | Eine Person          | Mehrere Personen           |
| --------------------------------------------- | ----------------------- | -------------------- | -------------------------- |
| Stunden und Sitzungen, mit dem Zeitraum davor | ✓                       | ✓                    | ✓                          |
| Aktive Mitglieder                             | ✓                       | –                    | ✓                          |
| Neue Aktive                                   | ✓                       | –                    | –                          |
| Aktive Tage und längste Sitzung               | –                       | ✓                    | –                          |
| **Im Vergleich**                              | –                       | ✓                    | –                          |
| Tabelle der Personen                          | **Aktivste Mitglieder** | –                    | **Ausgewählte Mitglieder** |
| Längste Sitzungen                             | ✓                       | ✓                    | ✓                          |
| Ressourcen                                    | ✓                       | ✓                    | ✓                          |
| Stunden pro Monat und Stoßzeiten              | ✓                       | ✓                    | ✓                          |
| **Engagement**                                | Tabelle und Summen      | Summen dieser Person | Tabelle und Summen         |

**Engagement** zeigt, wer Einweisungen gegeben, Sitzungen beaufsichtigt oder Wartungen erledigt hat. Ist genau eine Ressource ausgewählt, entfallen die Anzahl und die Tabelle der Ressourcen.

## Der Vergleich

**Im Vergleich** zeigt, wie die Nutzung einer Person zu der aller anderen steht. Der Vergleich ist anonym: Er nennt keine Namen, keine Rangliste und keine Summen von Stunden oder Sitzungen, und seine Werte sind gerundet. Er erscheint nur, wenn der Zeitraum mindestens 28 Tage lang ist, mindestens 5 andere Mitglieder aktiv waren und kein Filter für Ressourcen, Ressourcengruppe oder Sitzungsdauer gesetzt ist. Sonst wäre erkennbar, wer gemeint ist.

## Anderen zeigen

> [!WARNING]
> Die Ranglisten sind personenbezogene Daten. Schalten Sie **Namen ausblenden** ein, bevor Sie die Seite auf einer Versammlung zeigen, oder fragen Sie die genannten Mitglieder vorher.

Solange Namen ausgeblendet sind, zeigt der Personenfilter nur, wie viele ausgewählt sind.

## Exportieren

**CSV-Export** oben auf der Seite öffnet den [CSV-Export](resources/csv-export.md) mit demselben Zeitraum. Sie brauchen die Berechtigung **Ressourcen-Berichte exportieren**.

## Auf dem Dashboard

Zwei Widgets zeigen die Stunden und Sitzungen von heute und diesem Jahr. In der großen Größe nennen sie auch die meistgenutzten Ressourcen. Sie fügen sie auf dem Dashboard unter **Ressourcen** hinzu.

- **Meine Nutzung**: die eigenen Zahlen, für jedes Mitglied.
- **Gesamtnutzung**: die Zahlen aller Mitglieder ohne Namen, nur mit der Berechtigung **Ressourcen-Berichte exportieren**.

## Was die Zahlen bedeuten

- Gezählt werden beendete Sitzungen, die im Zeitraum **beginnen**, mit ihrer vollen Länge. Laufende Sitzungen fehlen.
- Eine Sitzung, die [auf Projekte aufgeteilt](resources/usage-tracking.md#ab-jetzt-aufteilen) wurde, zählt einmal.
- Türöffnungen zählen nicht.
- **Neue Aktive** zählt Mitglieder, deren allererste Sitzung im Zeitraum begann, unabhängig vom Filter für die Sitzungsdauer. Sind Ressourcen oder eine Gruppe gewählt, geht es um die erste Sitzung an diesen.
- Gelöschte Konten bleiben in den Summen, aber nicht in den Ranglisten.
- Eine Sitzung, die niemand beendet hat, kann sehr lang sein und die Rangliste anführen. Blenden Sie solche Sitzungen unter **Sitzungsdauer** aus, zum Beispiel mit **Nur bis 48 Stunden**.

## Siehe auch

- [CSV-Export](resources/csv-export.md)
- [Nutzungsverfolgung](resources/usage-tracking.md)
