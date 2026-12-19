# Monitoring & Metrics

<!-- llms-description: Overview of built-in Prometheus metrics and Grafana dashboards for monitoring Attraccess, with security notes. -->

Attraccess includes built-in monitoring support using **Prometheus** for metrics collection and **Grafana** for visualization. IT and operations teams can monitor resource usage, application health and operational performance alongside their existing infrastructure.

## What You Get

| Area                  | What's Monitored                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| **HTTP Traffic**      | Request rates, latency percentiles (p50/p95/p99), error rates                                   |
| **Authentication**    | Login attempts, SSO usage, active sessions                                                      |
| **Users**             | Total users, new registrations                                                                  |
| **Resources**         | Active usage sessions, session durations, introductions completed                               |
| **Maintenance**       | Maintenance events, overdue maintenance alerts                                                  |
| **Attractap Devices** | Connected RFID readers, tap events, firmware updates                                            |
| **Billing**           | Transaction counts and amounts                                                                  |
| **Infrastructure**    | MQTT server health, WebSocket connections, email delivery, plugin status, dropped audit records |
| **Node.js Runtime**   | CPU usage, memory (heap/RSS), event loop lag                                                    |

## How It Works

1. Attraccess exposes a `/api/metrics` endpoint in Prometheus format
2. Prometheus scrapes this endpoint at a configurable interval
3. Grafana queries Prometheus and displays the data in pre-built dashboards

```
Attraccess ──(/api/metrics)──> Prometheus ──(queries)──> Grafana
```

## Pre-Built Dashboards

Attraccess ships with eight Grafana dashboards, ready to use out of the box:

- **Attraccess Overview** -- Application metrics including request rates, authentication, resource usage, billing, devices, and more
- **Node Runtime** -- System-level metrics including CPU, memory, event loop lag, and active handles
- **Performance Overview** (`attraccess-perf-overview`) -- Cross-subsystem latency and throughput at a glance
- **HTTP** (`attraccess-http`) -- Top slow routes, status codes, requests/sec
- **WebSocket** (`attraccess-websocket`) -- Per-event latency, message rate, connection duration
- **Cron Jobs** (`attraccess-cron`) -- Per-job duration, success/failure rate, time-since-last-success alerting
- **Database** (`attraccess-database`) -- Per-entity query latency, slow queries, error rate
- **Resource Flows** (`attraccess-flow`) -- Per-trigger throughput, success/failure mix, execution latency, per-node-type duration

## Security

The metrics endpoint is protected by an API key. Prometheus authenticates using a Bearer token. No metrics data is exposed without a valid key.

## Getting Started

1. [Enable the metrics endpoint and generate an API key](monitoring/setup.md)
2. [Configure Prometheus and Grafana](monitoring/prometheus-grafana.md)
3. [Explore the available metrics](monitoring/metrics-reference.md)

## See Also

- [Setup Guide](monitoring/setup.md) -- Enable metrics and generate API keys
- [Prometheus & Grafana](monitoring/prometheus-grafana.md) -- Configuration and Docker Compose setup
- [Metrics Reference](monitoring/metrics-reference.md) -- Complete list of all metrics
