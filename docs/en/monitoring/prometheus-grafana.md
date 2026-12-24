# Prometheus & Grafana Setup

<!-- llms-description: How to start Prometheus and Grafana with the bundled dashboards on Coolify, balena or Docker Compose, connect them and get alerts. -->

Prometheus collects the numbers from Attraccess, Grafana shows them as charts and sends alerts. Everything they need, including dashboards and alert rules, is already inside the Attraccess image.

```mermaid
flowchart TD
  accTitle: The parts of the monitoring stack
  init[monitoring-init copies the bundled settings, then ends] --> prom[Prometheus]
  init --> graf[Grafana]
  app[Attraccess] -->|metrics, needs the key| prom
  host[node-exporter and cAdvisor] -->|server and container memory| prom
  prom --> graf
  graf -->|optional| push[Pushover on your phone]
```

| Your installation | What to do                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| Coolify           | The stack is already part of `coolify.docker-compose.yml`. [Set the key](#setting-the-bearer-token).              |
| balena            | Everything is already running. [Set the key](#setting-the-bearer-token), then [open Grafana](#accessing-grafana). |
| Docker Compose    | [Add the services](#manual-docker-compose-setup), then [set the key](#setting-the-bearer-token).                  |

## Manual Docker Compose Setup

1. Add these services and volumes to your `docker-compose.yml`:

   ```yaml
   services:
     # ... your attraccess and postgres services ...

     monitoring-init:
       image: ghcr.io/attraccess/attraccess:latest
       restart: 'no'
       entrypoint: ['/bin/sh', '-c']
       environment:
         - PROMETHEUS_METRICS_API_KEY=${PROMETHEUS_METRICS_API_KEY:-}
         - PUSHOVER_API_TOKEN=${PUSHOVER_API_TOKEN:-}
         - PUSHOVER_USER_KEY=${PUSHOVER_USER_KEY:-}
       command:
         - >
           set -e &&
           cp -rT /app/share/monitoring/prometheus /prometheus-config &&
           if [ -n "$$PROMETHEUS_METRICS_API_KEY" ]; then
             sed -i "s|# bearer_token: '<your-metrics-api-key>'|bearer_token: '$$PROMETHEUS_METRICS_API_KEY'|" /prometheus-config/prometheus.yml;
           fi &&
           sh /app/share/monitoring/grafana/sync-managed-files.sh /app/share/monitoring/grafana/provisioning /grafana-provisioning /app/share/monitoring/grafana/dashboards /grafana-dashboards &&
           sh /app/share/monitoring/grafana/prepare-provisioning.sh /grafana-provisioning
       volumes:
         - prometheus-config:/prometheus-config
         - grafana-provisioning:/grafana-provisioning
         - grafana-dashboards:/grafana-dashboards

     prometheus:
       image: prom/prometheus:v3.17.0
       restart: unless-stopped
       volumes:
         - prometheus-config:/etc/prometheus:ro
         - prometheus-data:/prometheus
       command:
         - '--config.file=/etc/prometheus/prometheus.yml'
         - '--storage.tsdb.retention.time=30d'
         - '--web.enable-lifecycle'
       depends_on:
         monitoring-init:
           condition: service_completed_successfully

     node-exporter:
       image: prom/node-exporter:v1.13.1
       restart: unless-stopped
       command:
         - '--path.rootfs=/host'
       volumes:
         - /:/host:ro,rslave

     cadvisor:
       image: ghcr.io/google/cadvisor:v0.61.1
       restart: unless-stopped
       privileged: true
       command:
         - '--docker_only=true'
         - '--store_container_labels=true'
       volumes:
         - /:/rootfs:ro
         - /var/run:/var/run:ro
         - /sys:/sys:ro
         - /var/lib/docker:/var/lib/docker:ro

     grafana:
       image: grafana/grafana:13.4.0
       restart: unless-stopped
       ports:
         - '127.0.0.1:3001:3000'
       environment:
         - GF_SERVER_ROOT_URL=${GRAFANA_URL:-http://localhost:3001}
         - GF_SECURITY_ADMIN_USER=${GRAFANA_ADMIN_USER:-admin}
         - GF_SECURITY_ADMIN_PASSWORD=${GRAFANA_ADMIN_PASSWORD:?Set GRAFANA_ADMIN_PASSWORD in .env}
         - PUSHOVER_API_TOKEN=${PUSHOVER_API_TOKEN:-}
         - PUSHOVER_USER_KEY=${PUSHOVER_USER_KEY:-}
       volumes:
         - grafana-provisioning:/etc/grafana/provisioning:ro
         - grafana-dashboards:/var/lib/grafana/dashboards:ro
         - grafana-data:/var/lib/grafana
       depends_on:
         monitoring-init:
           condition: service_completed_successfully

   volumes:
     prometheus-config:
     prometheus-data:
     grafana-data:
     grafana-provisioning:
     grafana-dashboards:
   ```

2. Add a Grafana password to your `.env` file:

   ```bash
   GRAFANA_ADMIN_PASSWORD=<a-long-password>
   ```

3. Start everything:

   ```bash
   docker compose up -d
   ```

Prometheus expects Attraccess under the service name `attraccess` on port 3000, as in our [Docker Compose guide](installation/docker-compose.md).

## Setting the Bearer Token

Prometheus needs the metrics key. Attraccess must run first, because it creates the key.

1. In Attraccess, open **Settings → Monitoring** and click **Generate API Key**. Copy the key; it is shown only once.
2. Set the environment variable `PROMETHEUS_METRICS_API_KEY` to the key:
   - **Coolify:** in the environment variables of the service. Then redeploy.
   - **balena:** as a device variable.
   - **Docker Compose:** in the `.env` file. Then run `docker compose up -d --force-recreate monitoring-init prometheus`.
3. After a minute, the dashboards show numbers.

Until then, Prometheus reports the target `attraccess` as down. That is expected. If you create a new key later, repeat step 2.

## Accessing Grafana

1. Open Grafana in the browser:

   | Installation   | Address                                      | First sign-in                                                                                         |
   | -------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
   | Coolify        | the address Coolify gave the Grafana service | `admin` / `admin`                                                                                     |
   | balena         | `https://grafana.<your domain>`              | `admin` / the password from the [list of the device](installation/balena-setup.md#show-the-passwords) |
   | Docker Compose | `http://localhost:3001` on the server        | `admin` / the password you chose                                                                      |

2. Open **Dashboards** and the folder **Attraccess**.
3. Open **Attraccess — System Health**.

> [!WARNING]
> Change the default password before others can reach Grafana.

The user name and password variables count only for the very first start. Change the password later in Grafana itself; on balena, set `GF_SECURITY_ADMIN_PASSWORD` instead. If you use a reverse proxy, set `GF_SERVER_ROOT_URL` to the full address, for example `https://grafana.example.com`.

## Pre-Built Dashboards

| Dashboard                      | Shows                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| **System Health**              | Service, errors, answer time, readers online, failed jobs, MQTT, overdue maintenance, memory, uptime |
| **API & HTTP**                 | Requests, answer times, error rates, slowest and most used routes                                    |
| **Devices (Attractap)**        | Readers online, card taps, restarts, firmware updates, connection                                    |
| **Data & Integrations**        | Calls to other services, MQTT, email, database                                                       |
| **Background Jobs & Flows**    | Scheduled jobs and flow runs                                                                         |
| **Realtime (WebSocket & SSE)** | Live connections and messages                                                                        |
| **Usage & Business**           | Users, resources, sessions, introductions, maintenance, billing, sign-ins                            |
| **Node.js Runtime**            | Processor, memory, event loop, open files of the Attraccess process                                  |

## Alerts

The alert rules are in Grafana under **Alerting**, in the folder **Attraccess Alerts**.

### Get alerts on your phone

Grafana can send alerts with [Pushover](https://pushover.net):

1. Create an application in Pushover. You get an API token; your user key is on the start page.
2. Set both variables, `PUSHOVER_API_TOKEN` and `PUSHOVER_USER_KEY`. If one is missing, nothing is sent.
3. Redeploy, or run `docker compose up -d --force-recreate monitoring-init grafana`.

An alert that stays open is sent again every 4 hours.

### All alerts

| Alert                                | Severity | Fires when                                                                     |
| ------------------------------------ | -------- | ------------------------------------------------------------------------------ |
| `AttractapServiceDown`               | critical | Attraccess has not answered for 2 minutes                                      |
| `ScrapeFailures`                     | warning  | Prometheus could not read the metrics for 5 minutes                            |
| `HighHttpErrorRate`                  | warning  | More than 5% of the requests fail for 5 minutes                                |
| `HighRequestLatency`                 | warning  | The slowest 5% of requests take longer than 2 seconds for 10 minutes           |
| `HighFailedLoginRate`                | warning  | More than 10 failed sign-ins in a short time                                   |
| `HighSsoLoginFailureRate`            | warning  | More than 10 failed single sign-ons in a short time                            |
| `OverdueMaintenance`                 | warning  | A maintenance has been overdue for an hour                                     |
| `AttractapAllReadersOffline`         | critical | All readers have been offline for 5 minutes                                    |
| `AttractapReaderCrashes`             | warning  | [4 or more reader crashes](#attractap-reset-warnings) in the last hour         |
| `AttractapReaderPowerOnResets`       | warning  | [4 or more power-on restarts](#attractap-reset-warnings) in the last hour      |
| `ReaderUiAlertsOpen`                 | warning  | A plugin screen on a reader has had an open problem for 5 minutes              |
| `CronJobFailing`                     | warning  | A scheduled job fails                                                          |
| `CronJobStale`                       | warning  | A scheduled job has not run successfully for 25 hours                          |
| `FlowExecutionFailures`              | warning  | More than 10% of the flow runs fail for 10 minutes                             |
| `ExternalCallErrors`                 | warning  | More than 20% of the calls to another service fail for 10 minutes              |
| `MqttServersUnhealthy`               | warning  | An MQTT server has not been reachable for 10 minutes                           |
| `EmailDeliveryFailures`              | warning  | More than 10% of the emails fail for 15 minutes                                |
| `AuditRecordsDropped`                | critical | [An audit record could not be stored](#audit-alert)                            |
| `HighEventLoopLag`                   | warning  | Attraccess has been overloaded for 5 minutes                                   |
| `HighHostMemoryUsage`                | warning  | More than 90% of the server's memory is in use for 10 minutes                  |
| `HighHostDiskUsage`                  | warning  | More than 85% of the disk is in use for 15 minutes                             |
| `HighAttraccessContainerMemoryUsage` | warning  | The Attraccess container uses more than 90% of its memory limit for 10 minutes |
| Four backup alerts                   |          | [Backup alerts](#backup-alerts), balena only                                   |

### Attractap reset warnings

Two warnings watch how often readers restart. Each fires when there were **4 or more** reports from all readers together in the last hour, for at least 5 minutes. The message names the readers and the reasons.

| Alert                          | Counts                                | What to do                                                                    |
| ------------------------------ | ------------------------------------- | ----------------------------------------------------------------------------- |
| `AttractapReaderCrashes`       | `PANIC`, `INT_WDT`, `TASK_WDT`, `WDT` | The reader software crashed. Update the firmware and tell us if it continues. |
| `AttractapReaderPowerOnResets` | `POWERON`                             | The power was gone. Look for a loose cable, a weak power supply or an outage. |

A power-on restart alone does not mean the reader is broken. Other reasons only show up in the dashboards. A report that a reader had to send twice counts twice.

### Audit alert

`AuditRecordsDropped` fires at once when an entry could not be written to the [audit log](settings/audit-log.md). The change itself still happened; only the entry is missing. The label `reason` says why, and the log of Attraccess has a line `Audit record dropped`:

| Reason                 | What it means                                                 |
| ---------------------- | ------------------------------------------------------------- |
| `storage_error`        | The database refused the entry or was too slow.               |
| `queue_full`           | More than 1,000 entries were waiting.                         |
| `storage_unavailable`  | The audit log could not start.                                |
| `shutting_down`        | Attraccess was just being stopped. Expected during a restart. |
| `settings_unavailable` | The audit settings could not be read.                         |
| `invalid_event`        | The entry was not valid. This is a bug, please report it.     |

### Backup alerts

These alerts belong to the [backup service on balena](installation/backup-restore.md#balena-restic-sidecar). On other installations they stay quiet, so check your backups yourself there.

| Alert                 | Severity | What it means                                                                                                                |
| --------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `BackupNotConfigured` | critical | A backup setting is missing or wrong. Attraccess does not start either.                                                      |
| `BackupFailed`        | critical | The last backup failed, for example because of a wrong password or an unreachable target. It ends with the next good backup. |
| `BackupTooOld`        | critical | There was no good backup for longer than `BACKUP_MAX_AGE_HOURS` (30 hours at the start).                                     |
| `BackupsDisabled`     | warning  | Backups are switched off with `BACKUP_DISABLED=true`.                                                                        |

The log of the `backup` service names the cause (look for `BACKUP FAILED`).

## Customising the Bundled Configs

The bundled dashboards and rules are copied again at every start, so changes to them are lost. Instead:

- **Dashboards:** create your own in Grafana, outside the folder **Attraccess**. They are kept.
- **Prometheus settings:** mount your own file over `/etc/prometheus/prometheus.yml`, for example in a `docker-compose.override.yml`.

**If Attraccess uses [your own certificate](installation/ssl-setup.md#option-3-your-own-certificate) without a proxy**, Prometheus must ask over `https`. Add two settings to the job `attraccess` in your own file:

```yaml
scheme: https
tls_config:
  server_name: attraccess.your-domain.com # the name in your certificate
```

If your certificate is from a private authority, also mount its CA file into the Prometheus container and add `ca_file: <path>` under `tls_config`. For a self-signed certificate of Attraccess, use `insecure_skip_verify: true` there instead, only for tests.

## Exposing Prometheus Externally (Optional)

You normally don't need to open Prometheus; Grafana reaches it inside the Docker network. To look at it from the server itself, add this to the `prometheus` service:

```yaml
ports:
  - '127.0.0.1:9090:9090'
```

> [!WARNING]
> Prometheus has no sign-in. Never make it reachable from the internet.

## Troubleshooting

| Problem                                                          | What helps                                                                                                                                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prometheus shows the target `attraccess` as down, `401` or `403` | The key is missing or wrong. [Set it again](#setting-the-bearer-token).                                                                                                         |
| The target is down without such a code                           | Prometheus cannot reach Attraccess. Both must be in the same Docker network, and the service must be called `attraccess`.                                                       |
| No dashboards in Grafana                                         | Look at `docker compose logs monitoring-init`. It must end without an error.                                                                                                    |
| Dashboards are empty                                             | Check in Prometheus under `/targets` whether `attraccess` is up.                                                                                                                |
| Grafana sends you back to the sign-in page                       | `GF_SERVER_ROOT_URL` must be the full address with `https://`.                                                                                                                  |
| Grafana does not accept the password                             | The variable counts only at the first start. Set a new password: `docker compose exec grafana grafana cli admin reset-admin-password <new-password>`                            |
| You get every Pushover message twice after an update             | On Coolify and balena, `grafana-contactpoints-cleanup` removes old duplicates. It needs the current Grafana password in the variables. Correct it and start that service again. |
| Counters start at zero after a restart                           | That is normal. The charts take it into account.                                                                                                                                |

## See Also

- [Monitoring setup](monitoring/setup.md)
- [All metrics](monitoring/metrics-reference.md)
- [Environment variables](installation/environment-variables.md)
