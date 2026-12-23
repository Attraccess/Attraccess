# Monitoring & Metrics

<!-- llms-description: What monitoring with Prometheus and Grafana shows, how the parts work together, the bundled dashboards and alerts, and how to start. -->

Monitoring shows how your Attraccess server is doing: is it fast, are readers online, do backups and background jobs run? You see it in charts and are warned when something goes wrong. It is optional and meant for whoever runs the server.

```mermaid
flowchart LR
  accTitle: How monitoring works
  app[Attraccess gives out numbers] --> prom[Prometheus collects them]
  prom --> graf[Grafana draws charts]
  graf --> alert[Alert on your phone]
```

> [!TIP]
> You don't need this to hear about failing emails or unreachable MQTT servers. Attraccess shows those itself as [system alerts](settings/system-alerts.md).

## What You Get

| Dashboard                      | Answers                                                     |
| ------------------------------ | ----------------------------------------------------------- |
| **System Health**              | Is everything all right? Start here.                        |
| **API & HTTP**                 | How fast does Attraccess answer, and where are errors?      |
| **Devices (Attractap)**        | Which readers are online, and which restart often?          |
| **Usage & Business**           | How many people, sessions, sign-ins and payments are there? |
| **Data & Integrations**        | Do email, SumUp, MQTT and the database work?                |
| **Background Jobs & Flows**    | Do scheduled jobs and flows run without failures?           |
| **Realtime (WebSocket & SSE)** | Do live updates and reader connections work?                |
| **Node.js Runtime**            | How much processor and memory does Attraccess need?         |

The dashboards and more than 20 alerts come with Attraccess. You don't have to build anything.

## Getting Started

1. [Create the key for the metrics](monitoring/setup.md) in Attraccess.
2. [Start Prometheus and Grafana](monitoring/prometheus-grafana.md).
3. Building your own dashboards? See [all metrics](monitoring/metrics-reference.md).

> [!NOTE]
> Without a key, Attraccess gives out no numbers at all. With a key, only programs that know it can read them.
