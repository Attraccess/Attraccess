# System Requirements

<!-- llms-description: Lists the server, network, client and optional component requirements for running Attraccess as a Docker container. -->

Attraccess runs on a small server in your space or on the internet. Members only need a web browser.

```mermaid
flowchart LR
  accTitle: What Attraccess consists of
  P["Phone or computer"] --> A["Attraccess on your server"]
  R["Card reader (optional)"] --> A
  A --> D["Database, included"]
  A --> M["Your mail server"]
```

## Server

| What               | Minimum                             | Better                   |
| ------------------ | ----------------------------------- | ------------------------ |
| **System**         | Linux, macOS or Windows with Docker | Linux (Debian or Ubuntu) |
| **Processor**      | 1 core                              | 2 cores                  |
| **Memory**         | 512 MB                              | 1 GB                     |
| **Disk**           | 1 GB                                | 5 GB                     |
| **Docker**         | 20.10                               | Newest version           |
| **Docker Compose** | 2.0                                 | Newest version           |

The database (PostgreSQL) is part of our [Docker Compose files](installation/docker-compose.md). You can also use your own. Your own PostgreSQL server needs ICU support, which the official images have, and a UTF-8 database.

## Network

| What            | Needed for                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| **Port 3000**   | Opening Attraccess. You can choose another port.                                                         |
| **HTTPS**       | Everyday use, single sign-on, passkeys and the app on phones: see [SSL Setup](installation/ssl-setup.md) |
| **Own domain**  | Access from outside your network                                                                         |
| **Mail server** | Confirmations, invitations and password resets: see [Email](setup/smtp-email.md)                         |

## Browser

A current version of Chrome, Edge, Firefox or Safari, on a computer, tablet or phone. Attraccess can also be [installed like an app](end-user/mobile-pwa.md).

## Optional

| What            | For                                                                  |
| --------------- | -------------------------------------------------------------------- |
| **Attractap**   | [Card readers](attractap/overview.md) at machines and doors          |
| **MQTT broker** | [Switching machines](devices/overview.md) and receiving measurements |

## Next Steps

- [Quick Start](getting-started/quick-start.md)
- [Installation with Docker Compose](installation/docker-compose.md)
