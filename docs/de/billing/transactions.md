# Abrechnungstransaktionen

<!-- llms-description: Wie Sie Ihre Zahlungen lesen, woraus eine Transaktion besteht, wie Erstattungen funktionieren und wie Sie alle Zahlungen als Liste exportieren. -->

Jede Zahlung ist eine Transaktion: eine Sitzung, eine Aufladung, eine Erstattung oder eine Korrektur. Diese Seite zeigt, wo Sie sie finden und was darin steht.

## Ihre Zahlungen

1. Klicken Sie in der Seitenleiste auf **Zahlungen**. Ihre Transaktionen stehen in der **Übersicht**, die neueste zuerst.
2. Klicken Sie auf eine, um zu sehen, woraus sie besteht.

![Details einer Transaktion mit ihren Positionen](../../_media/app/de/billing-transaction.webp)

Nach jeder bezahlten Sitzung erhalten Sie außerdem einen Beleg per E-Mail.

| Art                      | Was es ist                                                        |
| ------------------------ | ----------------------------------------------------------------- |
| **Ressourcen-Nutzung**   | Der Preis einer Sitzung                                           |
| **SumUp-Aufladung**      | Geld, das Sie an einem Lesegerät eingezahlt haben                 |
| **Manuelle Transaktion** | Ein Administrator hat Geld gutgeschrieben oder abgezogen          |
| **Erstattung**           | Macht eine frühere Transaktion ganz oder teilweise rückgängig     |
| **Zählerkorrektur**      | Ein Zähler ließ sich am Ende nicht lesen; sein Preis kommt später |

## Leben einer Transaktion

```mermaid
flowchart LR
  accTitle: Zustände einer Transaktion
  start[Sitzung startet, Aufladung beginnt] --> pending[Ausstehend]
  pending -- Sitzung beendet, bezahlt --> completed[Erfolgreich]
  pending -- Zahlung fehlgeschlagen oder nicht abgeschlossen --> failed[Fehlgeschlagen]
  completed -- Erstattet --> refund[Erstattung als neue Transaktion]
```

- Die Preise stehen beim Start der Sitzung fest. Ändern sie sich später, bleiben vorhandene Transaktionen, wie sie sind.
- Eine Sitzung, die nichts kostet, hinterlässt keine Transaktion. Wird der Preis erst durch einen Rabatt zu 0, gibt es eine, aber keine E-Mail.

## Geteilte Sitzungen

Nutzen mehrere Personen eine Maschine gleichzeitig, teilen sie sich, was ihre Zähler und die laufende Maschine kosten. Eine solche Position zeigt Ihren Anteil an der Gesamtmenge. Darunter sehen Sie für jeden Zeitabschnitt, wie viele Personen dabei waren und was Ihr Teil war.

Ließ sich ein Zähler beim Stoppen nicht lesen, steht bei der Position **Ausstehend**. Ihr Anteil wird später als **Zählerkorrektur** abgerechnet, ohne weitere E-Mail. Mehr dazu: [Zähler bei gemeinsam genutzten Maschinen](flows/energy-metering.md#zähler-bei-gemeinsam-genutzten-maschinen).

## Transaktionen einer anderen Person

1. Gehen Sie zu **Zahlungen → Verwaltung**.
2. Wählen Sie die Person. Ihr Guthaben und ihre Transaktionen erscheinen darunter.

### Eine Transaktion erstatten

Sie können nur Transaktionen mit dem Status **Erfolgreich** erstatten. Ist alles erstattet, wird die Aktion nicht mehr angezeigt.

1. Öffnen Sie das Aktionsmenü der Transaktion und wählen Sie **Transaktion erstatten**.
2. Prüfen Sie den Betrag. Vorgeschlagen wird, was noch zu erstatten ist. Sie können auch nur einen Teil erstatten, aber nie mehr als das.
3. Klicken Sie auf **Erstattung**. Das Guthaben ändert sich sofort.

Eine Erstattung wirkt umgekehrt wie die ursprüngliche Transaktion. Was eine Sitzung gekostet hat, wird wieder gutgeschrieben. Was eine Aufladung gebracht hat, wird wieder abgezogen. Hat die Person die Aufladung schon ausgegeben, kann das Guthaben unter null fallen.

Eine Erstattung ändert das Guthaben in Attraccess. Sie schickt kein Geld auf eine Bankkarte zurück. Auch eine Rückzahlung bei SumUp ändert das Guthaben nicht: Wenn Sie eine Kartenzahlung dort zurückzahlen, erstatten Sie die Aufladung auch hier, mit demselben Betrag. Bis dahin behält die Person das Guthaben.

## Alle Zahlungen als Liste

1. Öffnen Sie **Statistik** und klicken Sie oben auf der Seite auf **CSV-Export**.
2. Wählen Sie den Zeitraum, zum Beispiel **Letzter Monat**.
3. Klicken Sie bei **Zahlungen** auf **Konfigurieren & Exportieren**.

Die Datei enthält die Zahlungen, Erstattungen und Zustände aller Personen.

## Erforderliche Berechtigung

| Sie möchten                               | Berechtigung                                                 |
| ----------------------------------------- | ------------------------------------------------------------ |
| Eigene Transaktionen sehen                | keine                                                        |
| Transaktionen anderer sehen und erstatten | **Abrechnung verwalten**                                     |
| Alle Zahlungen exportieren                | **Ressourcen-Berichte exportieren** und **Abrechnung lesen** |

> [!TIP]
> Neue Preise eingerichtet? Machen Sie eine kurze Testsitzung und sehen Sie sich ihre Transaktion an.

## Siehe auch

- [Abrechnung im Überblick](billing/overview.md)
- [Preise einer Maschine](billing/configuration.md)
- [Nutzungsverfolgung](resources/usage-tracking.md)
