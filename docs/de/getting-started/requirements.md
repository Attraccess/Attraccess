# Systemanforderungen

<!-- llms-description: Listet die Anforderungen an Server, Netzwerk, Clients und optionale Komponenten für den Betrieb von Attraccess als Docker-Container auf. -->

Attraccess läuft auf einem kleinen Server bei Ihnen vor Ort oder im Internet. Mitglieder brauchen nur einen Browser.

```mermaid
flowchart LR
  accTitle: Woraus Attraccess besteht
  P["Handy oder Computer"] --> A["Attraccess auf Ihrem Server"]
  R["Kartenleser (optional)"] --> A
  A --> D["Datenbank, enthalten"]
  A --> M["Ihr Mailserver"]
```

## Server

| Was                 | Mindestens                           | Besser                     |
| ------------------- | ------------------------------------ | -------------------------- |
| **System**          | Linux, macOS oder Windows mit Docker | Linux (Debian oder Ubuntu) |
| **Prozessor**       | 1 Kern                               | 2 Kerne                    |
| **Arbeitsspeicher** | 512 MB                               | 1 GB                       |
| **Speicherplatz**   | 1 GB                                 | 5 GB                       |
| **Docker**          | 20.10                                | Neueste Version            |
| **Docker Compose**  | 2.0                                  | Neueste Version            |

Die Datenbank (PostgreSQL) ist Teil unserer [Docker-Compose-Dateien](installation/docker-compose.md). Sie können auch eine eigene verwenden. Ihr eigener PostgreSQL-Server braucht ICU-Unterstützung und eine Datenbank in UTF-8. Die offiziellen Images bringen beides mit.

## Netzwerk

| Was               | Wofür                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| **Port 3000**     | Attraccess öffnen. Sie können einen anderen Port wählen.                                                              |
| **HTTPS**         | Alltagsbetrieb, Single Sign-on, Passkeys und die App auf dem Handy: siehe [SSL einrichten](installation/ssl-setup.md) |
| **Eigene Domain** | Zugang von außerhalb Ihres Netzwerks                                                                                  |
| **Mailserver**    | Bestätigungen, Einladungen und das Zurücksetzen von Passwörtern: siehe [E-Mail](setup/smtp-email.md)                  |

## Browser

Eine aktuelle Version von Chrome, Edge, Firefox oder Safari auf Computer, Tablet oder Handy. Attraccess lässt sich auch [wie eine App installieren](end-user/mobile-pwa.md).

## Optional

| Was             | Wofür                                                             |
| --------------- | ----------------------------------------------------------------- |
| **Attractap**   | [Kartenleser](attractap/overview.md) an Maschinen und Türen       |
| **MQTT-Broker** | [Maschinen schalten](devices/overview.md) und Messwerte empfangen |

## Nächste Schritte

- [Schnellstart](getting-started/quick-start.md)
- [Installation mit Docker Compose](installation/docker-compose.md)
