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
  - gemeinnützige Organisationen, die ihre Gemeinnützigkeit rechtlich nachweisen können und Attraccess nicht-kommerziell nutzen
- **Alle anderen** brauchen nach einer kostenlosen Testphase von bis zu **30 Tagen** eine kommerzielle Lizenz. Das gilt auch für die interne Nutzung in Unternehmen und für Bildung und Forschung durch Organisationen ohne diesen Nachweis.
- **Forks und weitergegebene Änderungen** unterliegen denselben Lizenzbedingungen. Separat lizenzierte Komponenten behalten ihre jeweilige Lizenz.
- **Fortführung** – stellt der Lizenzgeber seine Geschäftstätigkeit ein, bietet er keine kommerziellen Lizenzen mehr an oder veröffentlicht er 12 Monate lang weder eine neue Version noch eine Sicherheitskorrektur, dürfen Inhaber einer gültigen kommerziellen Lizenz sie ohne neue Lizenz weiter nutzen und für eigene interne Zwecke ändern und pflegen. Eine Hinterlegung des Quellcodes bei einer neutralen Hinterlegungsstelle (Source-Code-Escrow) kann im kommerziellen Lizenzvertrag vereinbart werden.
- **Plugins** stehen unter dieser Lizenz, sofern sie keine eigene mitbringen. Die Plugins **WAGO** und **Reservierungen** haben eine eigene kommerzielle Lizenz: Sie brauchen immer ein bezahltes Lizenzmodul (`wago`, `reservations`), der Schlüssel für gemeinnützige Nutzung schaltet sie nicht frei, und es gibt keine kostenlose Testphase. Das Fortführungsrecht gilt auch für sie. Siehe [Lizenz fehlt](plugins/installing-plugins.md#lizenz-fehlt).

Für kommerzielle Lizenzen und Unterstützung bei der Integration wenden Sie sich an [contact@attraccess.com](mailto:contact@attraccess.com). Die vollständigen Bedingungen finden Sie in der verlinkten Lizenz.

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
