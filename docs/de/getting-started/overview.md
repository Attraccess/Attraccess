# Überblick

<!-- llms-description: Was Attraccess für Werkstatt, Labor oder Produktion leistet, aus welchen Teilen es besteht und wie Lizenzierung und Aktivierung funktionieren. -->

Attraccess ist eine Plattform mit öffentlich einsehbarem Quellcode (source-available) für den Zugang zu Maschinen. Es sorgt dafür, dass nur Personen eine Maschine einschalten können, denen sie gezeigt wurde, und hält jede Nutzung fest. Sie betreiben es auf Ihrem eigenen Server und benutzen es im Browser: am Computer, auf dem Tablet oder auf dem Smartphone.

![Ressourcenliste mit Maschinen und Türen und ihrem Status](../../_media/app/de/resources-overview.webp)

## Was kann es?

| Aufgabe                                                                           | Was Attraccess tut                                                                                                                             |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [Maschinen und Türen](resources/overview.md)                                      | Eine Seite pro Maschine, mit Bild, Anleitung, Status und Preis                                                                                 |
| [Einweisungen](resources/introductions.md)                                        | Hält fest, wem eine Maschine gezeigt wurde. Nur diese Personen können sie starten, andere unter Aufsicht                                       |
| [Kartenleser](attractap/overview.md)                                              | Eine Maschine starten oder eine Tür öffnen, indem man eine Karte davorhält                                                                     |
| [Wartung](resources/maintenance.md)                                               | Erinnert an Wartungen und sperrt die Maschine so lange                                                                                         |
| [Automatisierung](flows/overview.md)                                              | Schaltet Steckdosen, Schlösser und Steuerungen, wenn eine Sitzung beginnt oder endet                                                           |
| [Projekte](projects/overview.md)                                                  | Gemeinsam arbeiten und Maschinenzeit auf ein Projekt buchen                                                                                    |
| [Nutzungsnachweise](resources/usage-tracking.md)                                  | Wer welche Maschine wann und wie lange benutzt hat, auch als [CSV-Datei](resources/csv-export.md)                                              |
| [Abrechnung](billing/overview.md)                                                 | Preise pro Minute, pro Sitzung oder nach Verbrauch, bezahlt aus einem Guthaben                                                                 |
| [Firmenanmeldung](user-management/sso-overview.md)                                | Anmelden mit dem vorhandenen Firmen- oder Hochschulkonto                                                                                       |
| [Audit-Protokoll](settings/audit-log.md) und [Monitoring](monitoring/overview.md) | Zeigt, wer was geändert hat und ob alles läuft                                                                                                 |
| [Plugins](plugins/overview.md)                                                    | Ergänzen weitere Funktionen, zum Beispiel [WAGO-Steuerungen](plugins/wago/overview.md) oder [Reservierungen](plugins/reservations/overview.md) |

## Welche Teile gibt es?

```mermaid
flowchart TD
  accTitle: Die Teile einer Attraccess-Installation
  browser[Browser am Computer oder Smartphone] --> server[Attraccess-Server]
  reader[Kartenleser, optional] --> server
  server --> db[(Datenbank)]
  server --> devices[Steckdosen, Schlösser und Steuerungen]
```

Der Attraccess-Server und seine PostgreSQL-Datenbank laufen als Docker-Container auf einem Computer bei Ihnen. Kartenleser sind optional: Alles geht auch im Browser. Einzelheiten für Entwickler stehen in der [Architektur](developer/architecture.md).

## Lizenzierung

Attraccess ist **source-available** unter der [modifizierten Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md).

- **Kostenlos** ist die Nutzung nur für:
  - Privatpersonen zu ihren eigenen, rein privaten und nicht-kommerziellen Hobbyzwecken
  - kleine gemeinnützige Organisationen, die ihre Gemeinnützigkeit rechtlich nachweisen können, Attraccess für eigene, nicht-kommerzielle Zwecke nutzen und die [Größengrenze](#größengrenze-für-gemeinnützige-organisationen) einhalten
- **Alle anderen** brauchen nach einer einmaligen kostenlosen Testphase von bis zu **30 Tagen** eine kommerzielle Lizenz. Das gilt auch für die interne Nutzung in Unternehmen, für größere gemeinnützige Organisationen und für Bildung und Forschung durch Organisationen ohne diesen Nachweis. Die Testphase gibt es je Person oder Organisation nur einmal. Sie beginnt mit der ersten Nutzung oder, wenn Sie Attraccess vorher kostenlos genutzt haben, mit dem Ende dieser kostenlosen Nutzung.
- **Gebühren:** Eine gemeinnützige Organisation, die Attraccess kostenlos nutzen darf, darf Mitglieds- und Nutzungsgebühren verlangen, zum Beispiel pro Maschinenstunde, solange das Geld ihrem gemeinnützigen Zweck dient.
- **Nur eigene Zwecke:** Nicht kostenlos ist die Nutzung im Auftrag oder anstelle einer anderen Organisation, die Attraccess selbst nicht kostenlos nutzen dürfte, zum Beispiel weil sie zu groß ist.
- **Forks und weitergegebene Änderungen** unterliegen denselben Lizenzbedingungen. Separat lizenzierte Komponenten behalten ihre jeweilige Lizenz.
- **Fortführung** – stellt der Lizenzgeber seine Geschäftstätigkeit ein, bietet er keine kommerziellen Lizenzen mehr an oder veröffentlicht er 12 Monate lang weder eine neue Version noch eine Sicherheitskorrektur, dürfen Inhaber einer gültigen kommerziellen Lizenz sie ohne neue Lizenz weiter nutzen und für eigene interne Zwecke ändern und pflegen. Eine Hinterlegung des Quellcodes bei einer neutralen Hinterlegungsstelle (Source-Code-Escrow) kann im kommerziellen Lizenzvertrag vereinbart werden.
- **Plugins** stehen unter dieser Lizenz, sofern sie keine eigene mitbringen. Die Plugins **WAGO** und **Reservierungen** haben eine eigene kommerzielle Lizenz: Sie brauchen immer ein bezahltes Lizenzmodul (`wago`, `reservations`), der Schlüssel für gemeinnützige Nutzung schaltet sie nicht frei, und es gibt keine kostenlose Testphase. Das Fortführungsrecht gilt auch für sie. Siehe [Lizenz fehlt](plugins/installing-plugins.md#lizenz-fehlt).

Für kommerzielle Lizenzen und Unterstützung bei der Integration wenden Sie sich an [contact@attraccess.com](mailto:contact@attraccess.com). Die vollständigen Bedingungen finden Sie in der verlinkten Lizenz.

### Größengrenze für gemeinnützige Organisationen

Eine gemeinnützige Organisation darf Attraccess mit **höchstens 5 Beschäftigten und höchstens 500.000 € Einnahmen im Jahr** kostenlos nutzen.

- **Zwei Jahre zählen:** Sie braucht erst dann eine kostenpflichtige Lizenz, wenn sie in **jedem** ihrer beiden letzten abgeschlossenen Geschäftsjahre über mindestens einem der beiden Werte lag. Ein einzelnes Jahr darüber, zum Beispiel durch einen einmaligen Zuschuss, ist dann unschädlich.
- **Neue Organisationen:** Gibt es erst ein abgeschlossenes Geschäftsjahr, entscheidet dieses allein. Vorher entscheidet die aktuelle Größe: die derzeitigen Beschäftigten und die Einnahmen, die für das gesamte laufende Geschäftsjahr zu erwarten sind.
- **Beschäftigte** werden in Vollzeitäquivalenten gezählt, bei abgeschlossenen Geschäftsjahren im Jahresdurchschnitt. Ehrenamtliche und Mitglieder, die nicht angestellt sind, zählen nicht.
- **Einnahmen** sind alle Einnahmen des Geschäftsjahres, einschließlich Zuschüssen, Spenden, Mitglieds- und Nutzungsgebühren. Andere Währungen werden zum Kurs am letzten Tag des Geschäftsjahres in Euro umgerechnet.
- **Die gesamte rechtliche Einheit zählt**, zusammen mit Organisationen, die sie beherrscht, von denen sie beherrscht wird oder die mit ihr unter gemeinsamer Beherrschung stehen. Für das Labor einer Universität zählt die ganze Universität. Ein rechtlich selbstständiger Förderverein, der nicht so beherrscht wird, zählt für sich allein.
- **Frühere Jahre zählen mit:** Die Geschäftsjahre von Rechtsvorgängern und zusammengerechneten Organisationen werden einbezogen. Wer durch eine Verschmelzung entsteht oder eine bestehende Organisation in neuer Form fortführt, ist nicht neu.
- **Über die Grenze gewachsen:** Wer Attraccess bereits kostenlos nutzt, darf das bis zum Ende des Geschäftsjahres, das auf das ausschlaggebende Jahr folgt (bei zwei Jahren über der Grenze auf das zweite). Ohne abgeschlossenes Geschäftsjahr gilt das bis zum Ende des laufenden. Weitere Jahre darüber verlängern das nicht. Diesen Übergang gibt es je Organisation nur **einmal**. Wer Attraccess nicht schon vor dem Überschreiten der Grenze kostenlos genutzt hat, hat nur die 30-tägige Testphase. Eine kostenlose Nutzung nur nach der früheren Lizenz ohne Größengrenze genügt nicht.

Alle Beispiele können ihre Gemeinnützigkeit rechtlich nachweisen und nutzen Attraccess für nicht-kommerzielle Zwecke:

| Kostenlos? | Beispiel                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Ja         | Ehrenamtlicher Verein ohne Beschäftigte, 40.000 € Einnahmen                                             |
| Ja         | Verein mit 2 Beschäftigten, 150.000 € Einnahmen                                                         |
| Nein       | Verein mit 8 Beschäftigten, 600.000 € Einnahmen, zwei Jahre lang, der Attraccess neu einsetzt           |
| Ja         | Bestehender Verein, 3 Beschäftigte, durch einen Zuschuss in einem Jahr 900.000 €, sonst unter 500.000 € |
| Nein       | Labor mit 2 Beschäftigten an einer Universität mit 3.000 Beschäftigten                                  |
| Ja         | Selbstständiger Förderverein einer Schule ohne Beschäftigte, für seine eigene Werkstatt                 |
| Ja         | Kleiner Verein, der pro Maschinenstunde Gebühren nimmt und damit die Maschinen bezahlt                  |
| Nein       | Neuer Verein mit 900.000 € Gründungszuschuss im ersten Jahr                                             |
| Nein       | Neue Organisation, die mit 20 Beschäftigten startet                                                     |
| Nein       | Letzten Monat aus zwei Vereinen verschmolzene Organisation, die seit Jahren je 10 Beschäftigte hatten   |
| Nein       | Kleiner Verein, der Attraccess für eine große Organisation betreibt                                     |
| Nein       | Verein, der nach seinem verbrauchten Übergang erneut über die Grenze wächst                             |

### Aktivierung

Attraccess benötigt eine Lizenz, auch bei kostenlosen Installationen. Im Schritt **Lizenz** des [Einrichtungsassistenten](setup/first-time-setup.md#schritt-3-lizenz) aktivieren Sie die kostenlose Community-Lizenz, geben einen Lizenzschlüssel ein oder fordern eine Lizenz an, die dann [von selbst ankommt](installation/license-server.md#wie-lizenzen-ankommen). Später fügen Sie einen Schlüssel oder die Community-Lizenz unter **Einstellungen → Allgemein → Lizenzschlüssel** hinzu. Anfordern können Sie eine Lizenz dann über den Hinweis, den Administratoren sehen, solange keine da ist.

Mehrere Lizenzschlüssel lassen sich kombinieren: Die Installation erhält alle Module jedes gültigen Schlüssels und die großzügigsten Nutzungsgrenzen (siehe [Lizenzschlüssel](settings/overview.md#lizenzschlüssel)). Eine gemeinnützige Organisation behält zum Beispiel den speziellen Schlüssel unten und fügt daneben einen kommerziellen Schlüssel für das Plugin Reservierungen hinzu.

Wenn Sie Attraccess kostenlos nutzen dürfen, kopieren Sie nach Prüfung der Lizenzbedingungen den folgenden speziellen Schlüssel exakt:

```text
I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md
```

Für eine Testphase oder jede andere Nutzung fordern Sie eine Lizenz bei [contact@attraccess.com](mailto:contact@attraccess.com) an.

## Nächste Schritte

- [Empfehlungen](best-practices/overview.md) – was wir raten und was Sie weglassen können
- [Systemanforderungen](getting-started/requirements.md) prüfen
- [Schnellstart](getting-started/quick-start.md) – Attraccess installieren und starten
