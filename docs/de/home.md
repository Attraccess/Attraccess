# Attraccess Dokumentation

<!-- llms-description: Startseite der Attraccess-Dokumentation: was Attraccess macht, wie seine Teile zusammenspielen und wo Sie je nach Aufgabe beginnen. -->

Attraccess entscheidet, wer welche Maschine benutzen darf. Es schaltet Maschinen und Türen für die Personen frei, die damit umgehen können, und hält fest, wer was wann und für welches Projekt benutzt hat. Es ist für Industrie, Forschung und Hochschulen gemacht und läuft auf Ihrem eigenen Server.

```mermaid
flowchart TD
  accTitle: Wie Person, Karte, Leser, Web-App und Maschine zusammenspielen
  person[Person] -->|hält die Karte hin| reader[Kartenleser]
  person -->|wählt Starten| app[Web-App auf Smartphone oder Computer]
  reader --> check[Attraccess: eingewiesen? frei? genug Guthaben?]
  app --> check
  check -->|schaltet ein| machine[Maschine oder Tür]
  check -->|hält fest| records[Wer, wann, welches Projekt]
```

## Wo fange ich an?

| Ich …                                             | Beginnen Sie hier                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **benutze Maschinen**                             | [Endbenutzer-Anleitung](end-user/overview.md), [Leser benutzen](attractap/using-the-reader.md)                                                                                 |
| **zeige anderen, wie eine Maschine funktioniert** | [Einweisungen](resources/introductions.md)                                                                                                                                     |
| **kümmere mich um Maschinen**                     | [Ressourcen](resources/overview.md), [Wartung](resources/maintenance.md), [Formulare](forms/overview.md)                                                                       |
| **möchte Maschinen automatisch schalten**         | [Flows](flows/overview.md), [Geräte](devices/overview.md), [WAGO-Steuerungen](plugins/wago/overview.md)                                                                        |
| **möchte Rat, wie man es gut einrichtet**         | [Empfehlungen](best-practices/overview.md)                                                                                                                                     |
| **leite die Werkstatt**                           | [Benutzerverwaltung](user-management/overview.md), [Abrechnung](billing/overview.md), [CSV-Export](resources/csv-export.md), [Einstellungen](settings/overview.md)             |
| **installiere und betreibe Attraccess**           | [Schnellstart](getting-started/quick-start.md), [Docker Compose](installation/docker-compose.md), [SSO](user-management/sso-overview.md), [Monitoring](monitoring/overview.md) |
| **entwickle Software dafür**                      | [Entwickler-Dokumentation](developer/overview.md), [API-Referenz](developer/api-reference.md)                                                                                  |

Neu hier? Der [Überblick](getting-started/overview.md) zeigt alles, was Attraccess kann. Das [Glossar](faq/glossary.md) erklärt die Begriffe.

## Ausprobieren

1. Prüfen Sie die [Systemanforderungen](getting-started/requirements.md)
2. Starten Sie Attraccess mit dem [Schnellstart](getting-started/quick-start.md)
3. Folgen Sie dem [Einrichtungsassistenten](setup/first-time-setup.md)

## Lizenz

Attraccess ist **source-available** unter der [modifizierten Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). Kostenlos ist es nur für die private Hobbynutzung und für kleine gemeinnützige Organisationen (höchstens 5 Beschäftigte und 500.000 € Einnahmen im Jahr), die ihre Gemeinnützigkeit rechtlich nachweisen können und es für eigene, nicht-kommerzielle Zwecke nutzen. Alle anderen, auch größere gemeinnützige Organisationen, brauchen nach einer einmaligen 30-tägigen Testphase eine kostenpflichtige Lizenz. Wenden Sie sich dafür bitte an uns: [contact@attraccess.com](mailto:contact@attraccess.com). Siehe [Lizenzierung](getting-started/overview.md#lizenzierung).
