# Statistik

<!-- llms-description: Nutzung auswerten: die eigenen Zahlen mit anonymem Vergleich, und mit Berechtigung die aller oder ausgewählter Mitglieder, gefiltert nach Ressource und Zeitraum, und als Ansichten gespeichert. -->

Wer war am aktivsten, wie lange lief der längste Druck, und wann ist in der Werkstatt am meisten los? Die Seite **Statistik** beantwortet das für einen Zeitraum Ihrer Wahl, zum Beispiel für den letzten Monat oder das letzte Jahr.

Jedes Mitglied sieht die eigenen Zahlen. Mit der Berechtigung [**Ressourcen-Berichte exportieren**](user-management/permissions.md) sehen Sie auch die aller oder ausgewählter Mitglieder.

## Filtern

Die Filter sind eine Zeile von Schaltflächen unter der Überschrift. Jede Schaltfläche zeigt, was eingestellt ist, und ein gesetzter Filter ist hervorgehoben. **Zurücksetzen** führt zum Standard: die letzten 12 Monate, alle Personen, alle Ressourcen, alle Gruppen und alle Sitzungen. **Ressourcengruppe**, **Sitzungsdauer** und **Namen ausblenden** finden Sie unter **Mehr**. Auf dem Smartphone oder in einem schmalen Fenster hat der Zeitraum eine eigene Schaltfläche, die übrigen Filter stehen unter **Filter**.

| Filter               | Wirkung                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------- |
| **Zeitraum**         | Die Sitzungen, die darin beginnen                                                           |
| **Personen**         | Alle Personen oder die ausgewählten. **Nur ich** wählt Sie selbst aus. Nur mit Berechtigung |
| **Ressourcen**       | Alle oder die ausgewählten. Die Liste enthält die Ressourcen, die Sie sehen können          |
| **Ressourcengruppe** | Die Ressourcen einer Gruppe. Zusammen mit **Ressourcen** muss eine Sitzung zu beidem passen |
| **Sitzungsdauer**    | Blendet sehr lange Sitzungen aus, zum Beispiel solche, die niemand beendet hat              |

Wählen Sie in einer Tabelle eine Ressource, um nur deren Zahlen zu sehen, und mit Berechtigung ein Mitglied, um nur dessen Zahlen zu sehen. Die Zurück-Taste des Browsers führt zur vorherigen Auswahl.

Mit Berechtigung finden Sie **Statistik** auch im Menü einer Ressourcenseite und auf der Seite eines Benutzers, schon passend gefiltert.

Für die längsten 3D-Drucke wählen Sie unter **Ressourcengruppe** die Gruppe Ihrer Drucker.

## Gespeicherte Ansichten

Filter, die Sie häufig nutzen, speichern Sie unter **Gespeicherte Ansichten** mit **Als neue Ansicht speichern…**. Eine Ansicht behält Zeitraum, Personen, Ressourcen, Ressourcengruppe und Sitzungsdauer, aber nicht **Namen ausblenden**. Ein Zeitraum wie **Letzter Monat** wandert mit: Er meint immer den Monat vor dem Tag, an dem Sie die Ansicht öffnen. Ein benutzerdefinierter Zeitraum bleibt genau so, wie Sie ihn gewählt haben. Sie können bis zu 50 Ansichten speichern, und nur Sie sehen sie.

Die Schaltfläche zeigt den Namen der geöffneten Ansicht; ist dafür kein Platz, ist nur ihr Symbol hervorgehoben. Ändern Sie einen Filter, gilt die Ansicht als geändert, und **Änderungen speichern** übernimmt die neuen Filter. Im Menü **⋮** einer Ansicht benennen Sie sie um oder löschen sie.

- **Startansicht:** Mit **Als Startansicht verwenden** öffnet sich **Statistik** mit dieser Ansicht, zum Beispiel aus der Seitenleiste. Ein Link, der schon Filter enthält, zeigt diese Filter, und **Zurücksetzen** zeigt den Standard.
- **Dashboard:** Solange eine Ansicht geöffnet ist, heftet der **Stern** oben die Ansicht an Ihr [Dashboard](end-user/dashboard.md) an, nicht die ganze Seite.
- **Gelöschte Einträge:** Wird eine Person, Ressource oder Gruppe einer Ansicht gelöscht oder für Sie ausgeblendet, bleibt sie in der Ansicht und schränkt die Zahlen weiterhin ein. Die Seite weist darauf hin.
- **Ohne Berechtigung:** Verlieren Sie **Ressourcen-Berichte exportieren**, zeigt eine Ansicht mit Personen nur Ihre eigenen Zahlen. Sie können sie umbenennen oder löschen, aber keine anderen Filter darin speichern.

## Eine Auswahl weitergeben

Sobald Sie einen Filter geändert haben, enthält die Adresse der Seite alle Filter. Senden Sie sie weiter, und die andere Person sieht dieselbe Auswahl, soweit ihre Berechtigungen das zulassen.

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

Solange Namen ausgeblendet sind, zeigt der Personenfilter nur, wie viele ausgewählt sind, und **Gespeicherte Ansichten** zeigt den Namen der geöffneten Ansicht nicht auf der Schaltfläche. Die Namen, die Sie Ihren Ansichten gegeben haben, sehen Sie, wenn Sie das Menü öffnen.

## Exportieren

**CSV-Export** oben auf der Seite öffnet den [CSV-Export](resources/csv-export.md) mit demselben Zeitraum. Sie brauchen die Berechtigung **Ressourcen-Berichte exportieren**.

## Auf dem Dashboard

Zwei Widgets zeigen die Stunden von heute und diesem Jahr, ab der mittleren Größe auch die Sitzungen. In der großen Größe nennen sie auch die meistgenutzten Ressourcen. Sie fügen sie auf dem Dashboard unter **Ressourcen** hinzu.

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
