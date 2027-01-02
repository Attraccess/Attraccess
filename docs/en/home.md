# Attraccess Documentation

<!-- llms-description: Landing page of the Attraccess documentation: what Attraccess does, how its parts play together, and where each kind of reader starts. -->

Attraccess decides who may use which machine. It switches machines and doors on for people who know how to use them, and records who used what, when and for which project. It is made for industry, R&D and universities, and runs on your own server.

```mermaid
flowchart TD
  accTitle: How person, card, reader, web app and machine play together
  person[Person] -->|holds up the card| reader[Card reader]
  person -->|selects Start| app[Web app on phone or computer]
  reader --> check[Attraccess: introduced? free? enough balance?]
  app --> check
  check -->|switches on| machine[Machine or door]
  check -->|writes down| records[Who, when, which project]
```

## Where do I start?

| I …                                   | Start here                                                                                                                                                                    |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **use machines**                      | [End User Guide](end-user/overview.md), [Using the Reader](attractap/using-the-reader.md)                                                                                     |
| **show others how to use a machine**  | [Introductions](resources/introductions.md)                                                                                                                                   |
| **look after machines**               | [Resources](resources/overview.md), [Maintenance](resources/maintenance.md), [Forms](forms/overview.md)                                                                       |
| **switch machines automatically**     | [Flows](flows/overview.md), [Devices](devices/overview.md), [WAGO controllers](plugins/wago/overview.md)                                                                      |
| **want advice on setting it up well** | [Best Practices](best-practices/overview.md)                                                                                                                                  |
| **run the workshop**                  | [User Management](user-management/overview.md), [Billing](billing/overview.md), [CSV Export](resources/csv-export.md), [Settings](settings/overview.md)                       |
| **install and operate Attraccess**    | [Quick Start](getting-started/quick-start.md), [Docker Compose](installation/docker-compose.md), [SSO](user-management/sso-overview.md), [Monitoring](monitoring/overview.md) |
| **write software for it**             | [Developer Guide](developer/overview.md), [API Reference](developer/api-reference.md)                                                                                         |

New here? The [overview](getting-started/overview.md) shows everything Attraccess can do. The [glossary](faq/glossary.md) explains the words.

## Try it out

1. Check the [System Requirements](getting-started/requirements.md)
2. Start Attraccess with the [Quick Start](getting-started/quick-start.md)
3. Follow the [Setup Wizard](setup/first-time-setup.md)

## License

Attraccess is **source-available** under the [modified Prosperity Public License 3.0](https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md). It is free only for private hobby use and for small non-profit organizations (at most 5 employees and €500,000 yearly income) that can legally prove their status and use it for their own non-commercial purposes. Everyone else, also larger non-profits, needs a paid license after a one-time 30-day evaluation. For that, please contact us: [contact@attraccess.com](mailto:contact@attraccess.com). See [Licensing](getting-started/overview.md#licensing).
