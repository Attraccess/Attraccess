# CSV-Export

<!-- llms-description: Nutzung, Stunden und Zahlungen als CSV-Datei herunterladen: Zeitraum und Spalten wählen, Vorlagen speichern und die Zahlen verstehen. -->

Brauchen Sie die Zahlen außerhalb von Attraccess, zum Beispiel für eine Rechnung, einen Förderbericht oder die Jahresstatistik? Laden Sie Ihre Nutzungs- und Abrechnungsdaten als CSV-Datei herunter und öffnen Sie sie in Excel, LibreOffice oder Ihrer Buchhaltung. Sie bestimmen den Zeitraum und die Spalten.

![Die Seite CSV-Export mit der Wahl des Zeitraums und den Export-Arten](../../_media/app/de/resources-csv-export.webp)

## Daten exportieren

1. Öffnen Sie **Statistik** und klicken Sie oben auf der Seite auf **CSV-Export**.
2. Wählen Sie den Zeitraum, zum Beispiel **Letzter Monat** oder **Benutzerdefiniert**.
3. Klicken Sie beim gewünschten Export auf **Konfigurieren & Exportieren**.
4. Prüfen Sie die Vorschau. Bei Bedarf ändern Sie die [Spalten](#spalten-wählen) oder wählen eine [Vorlage](#vorlagen).
5. Klicken Sie auf **CSV herunterladen**.

| Export                          | Enthält                                                               | Berechtigung                                                                                          |
| ------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| **Ressourcennutzung**           | Eine Zeile pro Sitzung: wer, wann, wie lange, Notizen                 | **Ressourcen-Berichte exportieren**                                                                   |
| **Ressourcen-Stundenübersicht** | Eine Zeile pro Maschine: Sitzungen, Personenstunden, Maschinenstunden | **Ressourcen-Berichte exportieren**                                                                   |
| **Zahlungen**                   | Eine Zeile pro Zahlung, Belastung oder Erstattung                     | **Ressourcen-Berichte exportieren** und **Abrechnung lesen**, dazu das Abrechnungsmodul in der Lizenz |

Zeilen gelöschter Konten bleiben mit einem Platzhalternamen wie `deleted-user-12-…` in den Dateien zu Nutzung und Zahlungen, und gelöschte Maschinen behalten ihren Namen.

> [!WARNING]
> Die Dateien können Namen, E-Mail-Adressen und Notizen enthalten. Behandeln Sie sie als personenbezogene Daten.

## Spalten wählen

![Die Spalten eines Exports: Feld, Überschrift und Schaltflächen zum Verschieben und Entfernen](../../_media/app/de/resources-csv-columns.webp)

- **Feldspalte hinzufügen** ergänzt Daten, zum Beispiel die E-Mail-Adresse.
- **Konstantenspalte hinzufügen** schreibt in jede Zeile denselben Wert, zum Beispiel eine Kostenstelle.
- **Spaltenüberschrift** ist der Titel der Spalte in der Datei. Leer bedeutet: der übliche Titel.
- Die Pfeile verschieben eine Spalte, der Papierkorb entfernt sie.

### Nutzung nach Benutzer und Ressource gruppieren

Mit dieser Option enthält **Ressourcennutzung** eine Zeile pro Person und Maschine statt einer Zeile pro Sitzung. Die Zeiten sind zusammengezählt, und **Sitzungen** zeigt, wie viele es waren. Spalten, die zu einer einzelnen Sitzung gehören, zum Beispiel Notizen, bleiben leer.

## Vorlagen

Eine Vorlage speichert Ihre Spalten, damit der nächste Export nur wenige Klicks braucht.

- **Als neue Vorlage speichern** speichert die aktuellen Spalten unter einem Namen.
- **Aktive Vorlage** lädt eine Vorlage. **Änderungen speichern** überschreibt sie, **Vorlage löschen** entfernt sie.

> [!NOTE]
> Alle, die den Export nutzen dürfen, teilen sich die Vorlagen. Änderungen und Löschungen betreffen alle.

Eine Vorlage kann ein Feld enthalten, das im Moment in keiner Zeile vorkommt. Es ist als **In den aktuellen Daten nicht verfügbar** markiert und bleibt in der Datei leer.

## Was die Zahlen bedeuten

Den Unterschied zwischen [Maschinenstunden und Personenstunden](resources/usage-tracking.md#maschinenstunden-und-personenstunden) erklärt die Seite Nutzungsverfolgung.

> [!WARNING]
> Die Summen der beiden Ressourcen-Exporte stimmen nicht überein, weil sie den Zeitraum verschieden behandeln:
>
> - **Ressourcennutzung** enthält jede Sitzung, die im Zeitraum **beginnt**, mit ihrer vollen Länge.
> - **Ressourcen-Stundenübersicht** zählt nur die Zeit **innerhalb** des Zeitraums.
>
> Beispiel: Eine Sitzung vom 31. März, 23 Uhr, bis zum 1. April, 2 Uhr, zählt im Nutzungs-Export für März 3 Stunden, in der Übersicht nur 1 Stunde.

### Ressourcennutzung

Außer Namen, Zeiten und Notizen können Sie diese Felder ergänzen:

| Feld                                         | Bedeutung                                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Benutzer-E-Mail**, **Externe Benutzer-ID** | E-Mail-Adresse und die ID aus Ihrem Anmeldedienst                                                                   |
| **Aufsicht-Name**                            | Wer die Sitzung [beaufsichtigt](resources/introductions.md#beaufsichtigungsmodus) hat                               |
| **Betriebsdauer (ms, Sitzung)**              | Wie lange die Maschine wirklich lief, in Millisekunden                                                              |
| **Fortsetzung von Sitzungs-ID (Aufteilung)** | Der frühere Teil einer Sitzung, die [auf Projekte aufgeteilt](resources/usage-tracking.md#ab-jetzt-aufteilen) wurde |
| **Ressourcen-Metadaten: …**                  | Ihre eigenen [Metadaten](resources/creating-resources.md#einstellungen-ändern) der Maschine                         |

### Ressourcen-Stundenübersicht

Jede Maschine mit mindestens einer Sitzung oder erfassten Laufzeit im Zeitraum bekommt eine Zeile, auch wenn sie inzwischen gelöscht ist.

| Feld                                           | Bedeutung                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Sitzungen**                                  | Anzahl der Sitzungen. Eine aufgeteilte Sitzung zählt einmal                                 |
| **Personenstunden**                            | Alle Sitzungen zusammengezählt                                                              |
| **Maschinenstunden mit Sitzung**               | Zeit, in der mindestens eine Sitzung lief                                                   |
| **Maschinenlaufzeit (Stunden)**                | Zeit, in der die Maschine wirklich lief. Leer, wenn kein Flow das meldet                    |
| **Laufzeit außerhalb einer Sitzung (Stunden)** | Der Teil davon ohne Sitzung. Diese Spalte können Sie ergänzen                               |
| **Status der Betriebsdaten**                   | **Vorläufig**, wenn der Zeitraum noch nicht vorbei ist, **Nicht verfügbar** ohne Laufzeiten |

### Zahlungen

Die Datei enthält Betrag, Person, Auslöser, Status, die Maschine und die Positionen. **Erstattung von** und **Korrektur von** zeigen die ID der ursprünglichen Transaktion. Mehr dazu unter [Abrechnungstransaktionen](billing/transactions.md).

## Die Datei öffnen

Die Spalten sind durch Semikolons getrennt. Excel, LibreOffice Calc und Google Sheets öffnen die Datei direkt.

> [!WARNING]
> Notizen und Namen geben Nutzer selbst ein. Eine Tabellenkalkulation könnte solchen Text als Formel verstehen. Erlauben Sie beim Öffnen keine externen Inhalte und keine Makros.

## Siehe auch

- [Nutzungsverfolgung](resources/usage-tracking.md)
- [Abrechnung](billing/overview.md)
