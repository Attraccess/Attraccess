# Abrechnungskonfiguration

<!-- llms-description: Wie Sie festlegen, was eine Maschine kostet: Gebühr pro Nutzung, Preis pro Minute, Betriebsminute und Zähler, gemeinsam genutzte Maschinen und aufgeteilte Sitzungen. -->

Jede Maschine kann eigene Preise haben. Sie entscheiden, was zählt: jede Nutzung, die Zeit, die Zeit, in der die Maschine wirklich läuft, oder was ein Zähler misst.

## Abrechnung für eine Ressource einrichten

1. Öffnen Sie die Seite der Maschine.
2. Öffnen Sie im Bereich **Betrieb dieser Maschine** die Kachel **Preise** und klicken Sie auf **Abrechnung bearbeiten**.
3. Geben Sie die Preise ein. 0 bedeutet: Das kostet nichts.
4. Klicken Sie auf **Speichern**.

![Das Fenster für die Preise einer Maschine](../../_media/app/de/billing-prices.webp)

Neue Preise gelten für Sitzungen, die ab jetzt starten. Laufende Sitzungen behalten ihre alten Preise.

## Woraus sich der Preis zusammensetzt

```mermaid
flowchart TD
  accTitle: Woraus sich der Preis einer Sitzung zusammensetzt
  usage[Gebühr pro Nutzung] --> sum[Summe]
  minutes[Minuten × Preis] --> sum
  operating[Betriebsminuten × Preis] --> sum
  meter[Gemessene Menge × Preis] --> sum
  sum --> factor[× Zahlungsfaktor der Person]
  factor --> total[Preis der Sitzung]
```

Die Namen der Felder beginnen mit Ihrer Währung, zum Beispiel **EUR pro Nutzung**.

| Preis                  | Was zählt                                                                                                      | Gut für                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| **pro Nutzung**        | Einmal je Sitzung                                                                                              | Eine feste Gebühr, Verschleiß |
| **pro Minute**         | Jede angefangene Minute der Sitzung                                                                            | 3D-Drucker, Arbeitsplätze     |
| **pro Betriebsminute** | Jede angefangene Minute, in der die Maschine wirklich lief. Ein [Flow](flows/node-types.md) muss das erkennen. | Lasercutter, Fräsen           |
| **pro Messwert**       | Was ein [Zähler](flows/energy-metering.md) während der Sitzung gemessen hat, zum Beispiel Strom                | Strom, Material, Gas          |

Sie können alle kombinieren. **Beispiel:** 0,50 € pro Nutzung, 0,10 € pro Minute und 0,20 € pro Betriebsminute. Die Sitzung dauert 30 Minuten, und die Maschine läuft davon 10:

| Position                        |      Preis |
| ------------------------------- | ---------: |
| 1 Nutzung                       |     0,50 € |
| 30 Minuten × 0,10 €             |     3,00 € |
| 10 Betriebsminuten × 0,20 €     |     2,00 € |
| **Summe**                       | **5,50 €** |
| Mit einem Zahlungsfaktor von 50 | **2,75 €** |

Die Kachel **Preise** enthält eine Beispielrechnung. So sehen alle vorher, was eine Sitzung einer bestimmten Länge kostet.

Flows können eigene Positionen zur Rechnung hinzufügen. Übernimmt jemand eine laufende Sitzung, gehört eine solche Position in den Flow für die [Übernahme](flows/node-types.md#nutzung-übernommen), weil der Flow für das Ende der Sitzung dann nicht läuft.

## Gemeinsam genutzte Maschinen

Erlaubt eine Maschine mehrere Sitzungen gleichzeitig, hat jeder Zähler die Einstellung **Zuordnung**:

| Option                     | Was passiert                                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Geteilt und aufgeteilt** | Die Personen, die gleichzeitig aktiv sind, teilen sich die gemessene Menge zu gleichen Teilen. Das ist der Standard. |
| **Pro Sitzung gemessen**   | Jede Sitzung hat einen eigenen Messpunkt. Es wird nichts aufgeteilt.                                                 |

- Betriebsminuten werden immer gleichmäßig auf die Personen aufgeteilt, die gleichzeitig aktiv sind.
- Die Gebühr pro Nutzung und die Minuten der Sitzung werden nie aufgeteilt.
- Ein Zähler, der nur Zuwächse meldet, kann nur von einer Sitzung zur Zeit genutzt werden, außer Sie wählen **Pro Sitzung gemessen**.

Beispiele und Details: [Zähler bei gemeinsam genutzten Maschinen](flows/energy-metering.md#zähler-bei-gemeinsam-genutzten-maschinen).

## Abrechnung beim Aufteilen einer Sitzung auf Projekte

Man kann [das Projekt wechseln](resources/usage-tracking.md#das-projekt-einer-laufenden-sitzung-wechseln), während eine Sitzung läuft. Wird die ganze Sitzung verschoben, bleibt der Preis gleich. Wählt man **Ab jetzt aufteilen**, wird jeder Abschnitt eine eigene Transaktion. Wie abgerechnet wird, legt die Einstellung **Abrechnung beim Aufteilen einer Sitzung auf Projekte** fest:

| Option                              | Gebühr pro Nutzung | Minuten                                                            | Guthaben wird geprüft    |
| ----------------------------------- | ------------------ | ------------------------------------------------------------------ | ------------------------ |
| **Sitzung fortsetzen** (Standard)   | Einmal             | Alle Abschnitte zusammen kosten so viel wie ohne Aufteilung        | Nein                     |
| **Fortsetzen, je Abschnitt runden** | Einmal             | Jeder Abschnitt rundet auf: bis zu eine Minute mehr pro Aufteilung | Nein                     |
| **Als neue Sitzung abrechnen**      | Je Abschnitt       | Jeder Abschnitt rundet auf                                         | Ja, bei jeder Aufteilung |

**Beispiel:** 1,00 € pro Nutzung, 0,20 € pro Minute, 4 Minuten, nach 2½ Minuten aufgeteilt. Bei **Sitzung fortsetzen** kostet der erste Abschnitt 1,00 € + 3 × 0,20 €, der zweite 1 × 0,20 €. Zusammen sind das 1,80 €, genau wie ohne Aufteilung.

Zähler und Positionen aus Flows zählen zu dem Abschnitt, in dem sie anfallen. Bei gemeinsam genutzten Maschinen kann eine Aufteilung die Anteile um einen Rundungsschritt ändern.

### Was die Benutzer sehen

- **Bei der Aufteilung** öffnet sich nichts; die Sitzung läuft weiter. Der erste Abschnitt steht im Zahlungsverlauf und in einem Beleg per E-Mail.
- **Während die Sitzung läuft**, zeigt die Seite Zeit und voraussichtliche Kosten seit der letzten Aufteilung.
- **Am Ende** zeigt **Abrechnung Ihrer Sitzung**, was alle Abschnitte zusammen gekostet haben.

> [!NOTE]
> Haben Sie die E-Mail-Vorlage des Belegs bearbeitet, steht darin auch beim ersten Abschnitt, dass die Sitzung beendet ist. Setzen Sie die Vorlage unter [E-Mail-Vorlagen](setup/email-templates.md) auf den Standard zurück, um den neuen Text zu erhalten.

## Erforderliche Berechtigung

Sie brauchen **Abrechnung verwalten**. Siehe [Berechtigungen](user-management/permissions.md).

## Siehe auch

- [Abrechnung im Überblick](billing/overview.md)
- [Transaktionen](billing/transactions.md)
- [Zähler](flows/energy-metering.md)
- [Ressourcendetails](resources/resource-details.md)
