# Metrics Reference

<!-- llms-description: Reference of all metrics at the /api/metrics endpoint: HTTP, authentication, user, resource and Attractap device metrics. -->

This page is for people who build their own dashboards or alerts. It lists all metrics of the `/api/metrics` endpoint, in the [Prometheus format](https://prometheus.io/docs/instrumenting/exposition_formats/). You don't need it for the [bundled dashboards](monitoring/prometheus-grafana.md#pre-built-dashboards).

| Looking for                            | Section                                                                                              |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Is Attraccess fast and free of errors? | [HTTP](#http-metrics), [Database](#database), [External Calls](#external-calls)                      |
| Who signs in, and does it fail?        | [Authentication](#authentication-metrics)                                                            |
| How are machines used?                 | [Resources](#resource-metrics), [Machine operation](#machine-operation), [Billing](#billing-metrics) |
| Are the readers fine?                  | [Attractap](#attractap-device-metrics), [Bluetooth](#plugin-bluetooth-ble)                           |
| Do background jobs and flows run?      | [Cron Jobs](#cron-jobs), [Resource Flows](#resource-flows)                                           |
| Has the server enough memory?          | [Node.js](#nodejs-runtime-metrics), [Host and containers](#host-and-container-metrics)               |

Under **Settings → Monitoring** you can switch single groups of timing metrics off: HTTP, WebSocket, cron jobs, database, external calls, Server-Sent Events and flows.

## Metric Types

| Type          | Description                                                                              |
| ------------- | ---------------------------------------------------------------------------------------- |
| **Counter**   | A value that only goes up (e.g. total requests). Resets to zero on restart               |
| **Gauge**     | A value that can go up or down (e.g. active sessions). Restored from database on restart |
| **Histogram** | Samples observations into configurable buckets (e.g. request duration)                   |

## HTTP Metrics

| Metric                                     | Type      | Labels                                          | Description                          |
| ------------------------------------------ | --------- | ----------------------------------------------- | ------------------------------------ |
| `attraccess_http_request_duration_seconds` | Histogram | `method`, `route`, `status_code`, `auth_method` | Duration of HTTP requests in seconds |
| `attraccess_http_requests_total`           | Counter   | `method`, `route`, `status_code`, `auth_method` | Total number of HTTP requests        |

**Histogram buckets:** 5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s

`auth_method` says how the caller signed in: `session` (browser), `api-token`, `mcp-oauth` (AI assistant) or `anonymous`.

### Example PromQL Queries

```promql
# Request rate per second (last 5 minutes)
rate(attraccess_http_requests_total[5m])

# 95th percentile latency
histogram_quantile(0.95, rate(attraccess_http_request_duration_seconds_bucket[5m]))

# Error rate (5xx responses)
rate(attraccess_http_requests_total{status_code=~"5.."}[5m])
```

## Authentication Metrics

| Metric                                            | Type    | Labels                     | Description                                                                                                                                                                                            |
| ------------------------------------------------- | ------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `attraccess_auth_login_total`                     | Counter | `method`, `status`         | Login attempts (includes unknown-username attempts). `method`: `local` or `sso`. `status`: `success` or `fail`                                                                                         |
| `attraccess_auth_active_sessions`                 | Gauge   | --                         | Number of active authenticated sessions                                                                                                                                                                |
| `attraccess_auth_sso_login_total`                 | Counter | `provider_type`            | Successful SSO login attempts. `provider_type`: `oidc` or `saml`                                                                                                                                       |
| `attraccess_auth_sso_login_failures_total`        | Counter | `provider_type`, `reason`  | Failed SSO login attempts. `provider_type`: `oidc` or `saml`; `reason`: `guard_rejected`, `invalid_assertion`, `linking_failed`, `provider_error`, or `user_disabled` (disabled account)               |
| `attraccess_auth_sso_permission_resync_total`     | Counter | `provider_type`, `outcome` | Session-time SSO permission re-sync attempts. `provider_type`: `oidc`; `outcome`: `unchanged`, `updated`, `failed`, `revoked`, or `claim_lost` (not an attempt: a concurrent request claimed it first) |
| `attraccess_auth_sso_refresh_token_missing_total` | Counter | `provider_type`            | Successful SSO logins with permission re-sync enabled where the IdP issued no refresh token, so the session can never be re-synced                                                                     |
| `attraccess_auth_2fa_usage_total`                 | Counter | `action`                   | Two-factor authentication actions: `setup`, `enable`, `disable`, `recovery_code` or `admin_recovery_code`                                                                                              |

### Example PromQL Queries

```promql
# Failed logins in the last 5 minutes
sum(increase(attraccess_auth_login_total{status="fail"}[5m]))

# SSO vs local login comparison
sum by (method) (rate(attraccess_auth_login_total{status="success"}[1h]))

# Failed SSO logins in the last 5 minutes by provider type and reason
sum by (provider_type, reason) (increase(attraccess_auth_sso_login_failures_total[5m]))
```

## User Metrics

| Metric                                | Type    | Labels   | Description                                |
| ------------------------------------- | ------- | -------- | ------------------------------------------ |
| `attraccess_users_total`              | Gauge   | --       | Total number of registered users           |
| `attraccess_users_registered_total`   | Counter | --       | Cumulative number of user registrations    |
| `attraccess_users_per_locale`         | Gauge   | `locale` | Number of users per language               |
| `attraccess_users_locale_syncs_total` | Counter | `locale` | How often browsers reported their language |

## Resource Metrics

| Metric                                           | Type      | Labels   | Description                                                                                                      |
| ------------------------------------------------ | --------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `attraccess_resources_total`                     | Gauge     | --       | Total number of resources                                                                                        |
| `attraccess_resource_usage_sessions_active`      | Gauge     | --       | Currently active usage sessions                                                                                  |
| `attraccess_resource_usage_sessions_total`       | Counter   | `action` | Usage sessions started or ended. `action`: `start` or `end`                                                      |
| `attraccess_resource_usage_duration_seconds`     | Histogram | --       | Duration of completed usage sessions                                                                             |
| `attraccess_resource_groups_total`               | Gauge     | --       | Total number of resource groups                                                                                  |
| `attraccess_resource_introductions_total`        | Counter   | --       | Completed resource introductions (safety briefings)                                                              |
| `attraccess_resource_maintenance_total`          | Counter   | `type`   | Maintenance events. `type`: `manual` or `scheduled`                                                              |
| `attraccess_resource_maintenance_overdue`        | Gauge     | --       | Number of resources with overdue maintenance                                                                     |
| `attraccess_maintenance_usage_query_window_days` | Histogram | --       | How many days of usage are read to check a maintenance schedule. Buckets: 1, 7, 30, 90, 180, 365, 730, 1825 days |

**Usage duration histogram buckets:** 1min, 5min, 10min, 30min, 1h, 2h, 4h, 8h

### Example PromQL Queries

```promql
# Active usage sessions right now
attraccess_resource_usage_sessions_active

# Median session duration
histogram_quantile(0.5, rate(attraccess_resource_usage_duration_seconds_bucket[24h]))

# Resources with overdue maintenance
attraccess_resource_maintenance_overdue > 0
```

## Attractap Device Metrics

| Metric                                                | Type    | Labels                      | Description                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------- | ------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_attractap_devices_connected`              | Gauge   | --                          | Number of connected Attractap RFID readers                                                                                                                                                                                                                                                                                                                                                                                  |
| `attraccess_attractap_module_available`               | Gauge   | --                          | Whether the Attractap module is in the license and switched on: 1 = yes, 0 = no. Without it no reader is connected, and the reader alerts stay quiet                                                                                                                                                                                                                                                                        |
| `attraccess_attractap_reader_connected`               | Gauge   | `reader_id`, `reader_name`  | Connection of each reader: 1 = connected, 0 = not                                                                                                                                                                                                                                                                                                                                                                           |
| `attraccess_attractap_nfc_taps_total`                 | Counter | `reader_id`                 | Total RFID tap events                                                                                                                                                                                                                                                                                                                                                                                                       |
| `attraccess_attractap_firmware_updates_total`         | Counter | `reader_id`                 | Total firmware update events                                                                                                                                                                                                                                                                                                                                                                                                |
| `attraccess_attractap_crash_reports_total`            | Counter | `reader_id`, `reset_reason` | Reset reports received from readers, for every reset reason (including `POWERON` and `SW`), so it is not a count of crashes. `reset_reason` is a normalized reset cause (e.g. `PANIC`, `INT_WDT`, `BROWNOUT`, `UNKNOWN`). A recovered coredump (a dump the reader found in flash without its boot record) is reported with `UNKNOWN`.                                                                                       |
| `attraccess_attractap_reset_reports_last_hour`        | Gauge   | `category`                  | Exact number of stored reset reports received in the last hour. `category` is `crash_watchdog` (`PANIC`, `INT_WDT`, `TASK_WDT`, `WDT`) or `power_on` (`POWERON`). Other reasons (`SW`, `BROWNOUT`, `UNKNOWN`, ...) are not counted                                                                                                                                                                                          |
| `attraccess_attractap_reset_report_readers_last_hour` | Gauge   | `category`, `readers`       | Same count, with the contributing readers and reset reasons as text in the `readers` label (e.g. `Door (#1): PANIC x2; Laser (#2): WDT x2`). Used only for the alert text. Reader names are shortened to 40 characters with `<` and `>` removed, and the list is capped at about 200 characters (`; +N more`)                                                                                                               |
| `attraccess_attractap_sessions_active`                | Gauge   | --                          | Open encrypted reader sessions (TLS 1.3 inside the WebSocket)                                                                                                                                                                                                                                                                                                                                                               |
| `attraccess_attractap_handshake_queue_depth`          | Gauge   | --                          | Reader TLS handshakes waiting for a free slot (32 run at once, up to 256 wait). A queue that stays high means many readers reconnect at the same time                                                                                                                                                                                                                                                                       |
| `attraccess_attractap_handshake_failures_total`       | Counter | `reason`                    | Reader session handshakes that did not end in a session. `reason` is `handshake-refused` (queue full), `handshake-timeout`, `handshake-failed` (TLS error), `closed` (reader went away), or why the server turned the reader away: `unknown-credential`, `inactive-credential` (pairing removed or replaced), `invalid-certificate` (expired or not yet valid, e.g. a wrong clock), `no-reader-id`, `no-client-certificate` |
| `attraccess_reader_ui_open_alerts`                    | Gauge   | `kind`                      | Open problems with plugin content on readers. `kind`: `breaker-open`, `load-failure` or `crash-loop`                                                                                                                                                                                                                                                                                                                        |

### Hourly reset report counts

The two `..._last_hour` gauges are counted from the database every time `/api/metrics` is scraped, over the last 3600 whole seconds, measured by when the server stored each report. A report exactly one hour old is excluded; a report stored at scrape time is included. Notes:

- They count **stored reports**. A reader that uploads a report again after a lost acknowledgement is counted twice, unless the report announces a coredump that is still awaited: the server then acknowledges the existing report again.
- The count has a 5-second timeout. If the query fails or times out, `/api/metrics` returns an error instead of zero, so Prometheus marks the target down (`AttractapServiceDown` and `ScrapeFailures` can fire). The timeout does not cancel the underlying database query.
- The alert rules use `max` across scrape targets, so several targets of **one** installation (one shared database) are not double counted. Combining independent installations in one Prometheus/Grafana instance gives incorrect totals and is unsupported.
-

### Example PromQL Queries

```promql
# Reader reset reports in the last hour, broken down by reset cause (all reasons)
sum by (reset_reason) (increase(attraccess_attractap_crash_reports_total[1h]))

# Exact crash/watchdog reports in the last hour (what the crash warning uses)
max(attraccess_attractap_reset_reports_last_hour{category="crash_watchdog"})

# Alert signal: all readers offline (but some were connected recently)
sum(
  (attraccess_attractap_devices_connected == bool 0)
  *
  (max_over_time(attraccess_attractap_devices_connected[1h]) > bool 0)
) unless on() (max(attraccess_attractap_module_available) == 0) or vector(0)
```

## Machine operation

| Metric                                             | Type    | Labels            | Description                                                                                                       |
| -------------------------------------------------- | ------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| `attraccess_operating_resource_state`              | Gauge   | `resource_id`     | Whether a machine is running right now: 1 = operating, 0 = idle                                                   |
| `attraccess_operating_transitions_total`           | Counter | `state`, `result` | Signals that a machine started or stopped running. `result`: `applied`, or `noop` if it was already in that state |
| `attraccess_operating_data_quality_failures_total` | Counter | `kind`            | Gaps or contradictions found in the recorded operating times                                                      |

## Billing Metrics

| Metric                                  | Type      | Labels   | Description                    |
| --------------------------------------- | --------- | -------- | ------------------------------ |
| `attraccess_billing_transactions_total` | Counter   | `status` | Billing transactions by status |
| `attraccess_billing_transaction_amount` | Histogram | --       | Transaction amounts            |

**Transaction amount histogram buckets:** 1, 5, 10, 25, 50, 100, 250, 500, 1000

## Infrastructure Metrics

| Metric                                          | Type    | Labels                       | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------- | ------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_projects_total`                     | Gauge   | --                           | Total number of projects                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `attraccess_mqtt_servers_total`                 | Gauge   | --                           | Total configured MQTT servers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `attraccess_mqtt_servers_healthy`               | Gauge   | --                           | Number of healthy MQTT servers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `attraccess_plugins_loaded`                     | Gauge   | --                           | Number of loaded plugins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `attraccess_email_sent_total`                   | Counter | `status`                     | Emails. `status`: `success` or `fail`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `attraccess_operational_alerts_total`           | Counter | `type`, `event`              | [System alert](settings/system-alerts.md) transitions. `type` is the alert type (`sso.oidc.resync_failed`, `email.smtp.delivery_failed`, `mqtt.server.unreachable`); `event` is `opened`, `notified` (first notification and every reminder) or `resolved`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `attraccess_operational_alerts_open`            | Gauge   | `type`                       | Open system alerts per type, for the whole cluster (every instance reports the same value)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `attraccess_audit_records_dropped_total`        | Counter | `domain`, `reason`           | Audit records that were not stored. `domain` is the audit domain, core or plugin-registered (`unknown` only when a plugin event could not be turned into an audit record). `reason` is `storage_error` (insert failed, e.g. lock timeout or constraint), `queue_full` (more than 1,000 writes waiting), `storage_unavailable` (audit storage not available: startup failed), `shutting_down` (record arrived during shutdown), `settings_unavailable` (audit settings could not be read) or `invalid_event` (event rejected; points to a bug). Series start at 0 for every core and registered plugin domain. Disabled audit or a disabled domain is not a drop. Alert: [`AuditRecordsDropped`](monitoring/prometheus-grafana.md#audit-alert) |
| `attraccess_authorization_cache_requests_total` | Counter | `result`                     | Lookups whether somebody may use a machine. `result`: `hit` (answered from memory) or `miss`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `attraccess_authorization_cache_size`           | Gauge   | --                           | Entries in that memory                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `attraccess_companion_downloads_total`          | Counter | `platform`, `arch`, `status` | Downloads of the Companion app. `status`: `success`, `not_found` or `error`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## WebSocket Timing

| Metric                                      | Type      | Labels                       | Description                            |
| ------------------------------------------- | --------- | ---------------------------- | -------------------------------------- |
| `attraccess_ws_message_duration_seconds`    | Histogram | `gateway`, `event`, `status` | Duration of WebSocket message handlers |
| `attraccess_ws_messages_total`              | Counter   | `gateway`, `event`, `status` | Total WebSocket messages handled       |
| `attraccess_ws_connection_duration_seconds` | Histogram | `gateway`                    | Duration of WebSocket connections      |

**Message duration buckets:** 1ms, 5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s
**Connection duration buckets:** 10s, 1min, 5min, 15min, 1h, 6h, 24h

### Example PromQL Queries

```promql
# p95 message latency by event
histogram_quantile(0.95, sum by (event, le) (rate(attraccess_ws_message_duration_seconds_bucket[5m])))

# Message error rate by event
sum by (event) (rate(attraccess_ws_messages_total{status="error"}[5m]))
```

## Plugin Bluetooth (BLE)

Plugins with the `BLE_TRANSPORT` permission talk to Bluetooth devices through Attractap readers. Labels stay low-cardinality: reader, endpoint and session ids appear only in the API logs, in `ble op=<operation> ... outcome=<ok or code> detail=<safe detail> <duration>ms` lines. Successful operations log at debug level, failed ones at info (`log`) level, so enable debug logging to see every operation. The lines never contain payload bytes.

| Metric                                              | Type      | Labels                 | Description                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------- | --------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attraccess_plugin_ble_operations_total`            | Counter   | `operation`, `outcome` | Plugin BLE operations (`scan`, `connect`, `read`, `write`, `subscribe`, `unsubscribe`, ...); `outcome` is `ok` or the error code                                                                                                                                                                                                                                                                                                    |
| `attraccess_plugin_ble_operation_duration_seconds`  | Histogram | `operation`            | Duration of successful operations only, including the reader round trip; failed operations count only in `attraccess_plugin_ble_operations_total`                                                                                                                                                                                                                                                                                   |
| `attraccess_plugin_ble_sessions_active`             | Gauge     | --                     | Open plugin BLE sessions                                                                                                                                                                                                                                                                                                                                                                                                            |
| `attraccess_plugin_ble_session_closes_total`        | Counter   | `reason`               | Closed sessions by reason (`closed`, `lease-expired`, `disconnected`, `cancelled`, ...)                                                                                                                                                                                                                                                                                                                                             |
| `attraccess_plugin_ble_rejections_total`            | Counter   | `code`                 | Calls refused by the profile, the reader allowlist or a payload bound (`OPERATION_NOT_ALLOWED`, `UNKNOWN_CHARACTERISTIC`, `PAYLOAD_TOO_LARGE`)                                                                                                                                                                                                                                                                                      |
| `attraccess_plugin_ble_notifications_total`         | Counter   | `outcome`              | Notifications by outcome: `delivered` (handed to the plugin's stream), `overflow` (the reader's buffer or the API's per-subscription queue overflowed; the stream fails with `NOTIFICATION_OVERFLOW`), `oversized` (above the profile's `maxNotificationBytes`; `PAYLOAD_TOO_LARGE`), `malformed` (bad encoding or a sequence gap or duplicate from the reader; `INTERNAL`). Every outcome other than `delivered` fails that stream |
| `attraccess_plugin_ble_watches_active`              | Gauge     | --                     | Open advertisement watches (`context.ble.watch`)                                                                                                                                                                                                                                                                                                                                                                                    |
| `attraccess_plugin_ble_watch_events_received_total` | Counter   | --                     | Advertisement watch events the API accepted from readers                                                                                                                                                                                                                                                                                                                                                                            |
| `attraccess_plugin_ble_watch_events_routed_total`   | Counter   | --                     | Watch events handed to plugin watches; one event can reach several watches                                                                                                                                                                                                                                                                                                                                                          |
| `attraccess_plugin_ble_watch_events_dropped_total`  | Counter   | `reason`               | Watch events that reached no plugin: `malformed`, `batch-too-large` (more than 8 per message), `rate-limit` (far above the rate the reader announced), `stale-connection` (from a connection the set was not sent to), `access-denied` (reader not open for plugins), `no-watch` (no watch for the named filter), `filter-mismatch` (the profile filter does not match), `queue-full` (the oldest queued event of a busy watch)     |

**Operation duration buckets:** 10ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s, 30s, 60s

### Example PromQL Queries

```promql
# Failed plugin BLE operations by code
sum by (operation, outcome) (rate(attraccess_plugin_ble_operations_total{outcome!="ok"}[5m]))

# Notification streams that failed instead of delivering
sum by (outcome) (increase(attraccess_plugin_ble_notifications_total{outcome!="delivered"}[1h]))
```

## Cron Jobs

| Metric                                               | Type      | Labels               | Description                                                |
| ---------------------------------------------------- | --------- | -------------------- | ---------------------------------------------------------- |
| `attraccess_cron_job_duration_seconds`               | Histogram | `job_name`           | Duration of scheduled job runs                             |
| `attraccess_cron_job_runs_total`                     | Counter   | `job_name`, `status` | Cron job runs by outcome. `status`: `success` or `failure` |
| `attraccess_cron_job_last_run_timestamp_seconds`     | Gauge     | `job_name`           | Unix timestamp of the most recent run                      |
| `attraccess_cron_job_last_success_timestamp_seconds` | Gauge     | `job_name`           | Unix timestamp of the most recent successful run           |

**Duration buckets:** 100ms, 500ms, 1s, 5s, 15s, 30s, 1min, 5min, 15min, 30min

**Job names:** `sumup_poll`, `session_cleanup`, `maintenance_evaluator`, `flow_daily_cleanup`, `flow_minute_tick`, `session_auto_end`, `session_auto_end_retry`, `maintenance_start_watch`.

### Example PromQL Queries

```promql
# Time since last successful run (alert if too old)
time() - attraccess_cron_job_last_success_timestamp_seconds

# Cron failure rate
sum by (job_name) (rate(attraccess_cron_job_runs_total{status="failure"}[15m]))
```

## Database

| Metric                                 | Type      | Labels                           | Description                                                                    |
| -------------------------------------- | --------- | -------------------------------- | ------------------------------------------------------------------------------ |
| `attraccess_db_query_duration_seconds` | Histogram | `entity`, `method`               | Duration of database queries (`select`, `insert`, `update`, `delete`, `other`) |
| `attraccess_db_query_errors_total`     | Counter   | `entity`, `method`, `error_type` | Database query errors                                                          |
| `attraccess_db_slow_queries_total`     | Counter   | `entity`, `method`               | Queries exceeding the slow-query threshold                                     |
| `attraccess_db_pool_size`              | Gauge     | --                               | Configured connection pool size                                                |

**Duration buckets:** 1ms, 5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 5s

All SQL passing through the TypeORM `QueryRunner` is timed -- reads (`find`, `findOne`, `getMany`) and writes alike. Housekeeping statements (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`, `RELEASE`, `PRAGMA`) are skipped. The `entity` label is parsed from the SQL `FROM` / `INTO` / `UPDATE` clause; statements that do not match a table fall back to `entity="unknown"`.

**Disabled by default** (high cardinality). Switch it on under **Settings → Monitoring** with **Database query timing**.

**Slow-query threshold:** queries longer than `0.5s` increment `attraccess_db_slow_queries_total`. Change it under **Settings → Monitoring** with **Slow query threshold**.

### Example PromQL Queries

```promql
# Top 10 slowest entities (p95)
topk(10, histogram_quantile(0.95, sum by (entity, method, le) (rate(attraccess_db_query_duration_seconds_bucket[5m]))))

# Slow query rate
sum by (entity, method) (rate(attraccess_db_slow_queries_total[5m]))
```

## External Calls

| Metric                                      | Type      | Labels                              | Description                                     |
| ------------------------------------------- | --------- | ----------------------------------- | ----------------------------------------------- |
| `attraccess_external_call_duration_seconds` | Histogram | `target`, `operation`, `status`     | Duration of outbound calls to external services |
| `attraccess_external_call_errors_total`     | Counter   | `target`, `operation`, `error_type` | External call errors                            |

**Duration buckets:** 10ms, 50ms, 100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s, 30s

**Targets:** `sumup`, `smtp`, `mqtt`, `github`. Operations are bounded enums per target (e.g. `merchant`, `checkout`, `transactions` for SumUp; `send` for SMTP; `publish`, `subscribe` for MQTT).

### Example PromQL Queries

```promql
# External call error rate by target
sum by (target) (rate(attraccess_external_call_errors_total[5m]))

# p95 external call latency
histogram_quantile(0.95, sum by (target, operation, le) (rate(attraccess_external_call_duration_seconds_bucket[5m])))
```

## Server-Sent Events

| Metric                                       | Type      | Labels   | Description                                                        |
| -------------------------------------------- | --------- | -------- | ------------------------------------------------------------------ |
| `attraccess_sse_active_connections`          | Gauge     | `stream` | Active SSE subscribers per stream                                  |
| `attraccess_sse_connection_duration_seconds` | Histogram | `stream` | Duration of SSE connections                                        |
| `attraccess_sse_messages_sent_total`         | Counter   | `stream` | Total SSE messages sent                                            |
| `attraccess_live_update_active_topics`       | Gauge     | `topic`  | Topics open pages are listening to over the shared live connection |

**Connection duration buckets:** 10s, 1min, 5min, 15min, 1h, 6h, 24h

**Streams:** `resource_usage`, `billing`, `resource_flows`, `messaging`, `supervision`, `notifications`, `live_updates`.

## Resource Flows

| Metric                                       | Type      | Labels                   | Description                 |
| -------------------------------------------- | --------- | ------------------------ | --------------------------- |
| `attraccess_flow_execution_duration_seconds` | Histogram | `trigger_type`, `status` | Duration of flow executions |
| `attraccess_flow_node_duration_seconds`      | Histogram | `node_type`, `status`    | Duration per flow node      |
| `attraccess_flow_executions_total`           | Counter   | `trigger_type`, `status` | Total flow executions       |

**Duration buckets:** 10ms, 50ms, 100ms, 250ms, 500ms, 1s, 5s, 15s, 30s, 1min

`trigger_type` and `node_type` are the types of the flow nodes, for example `input.button` or `output.device.control`.

### Example PromQL Queries

```promql
# Flow execution failure rate by trigger
sum by (trigger_type) (rate(attraccess_flow_executions_total{status="failure"}[5m]))

# p95 flow execution duration
histogram_quantile(0.95, sum by (trigger_type, le) (rate(attraccess_flow_execution_duration_seconds_bucket[5m])))
```

## Node.js Runtime Metrics

These are standard metrics collected automatically by the [@prometheus-io/client](https://github.com/prometheus/client_js) library:

| Metric                             | Type    | Description                     |
| ---------------------------------- | ------- | ------------------------------- |
| `process_cpu_user_seconds_total`   | Counter | CPU time spent in user mode     |
| `process_cpu_system_seconds_total` | Counter | CPU time spent in system mode   |
| `process_resident_memory_bytes`    | Gauge   | Resident set size (RSS)         |
| `nodejs_heap_size_total_bytes`     | Gauge   | Total V8 heap size              |
| `nodejs_heap_size_used_bytes`      | Gauge   | Used V8 heap size               |
| `nodejs_external_memory_bytes`     | Gauge   | V8 external memory              |
| `nodejs_eventloop_lag_seconds`     | Gauge   | Event loop lag in seconds       |
| `nodejs_active_handles_total`      | Gauge   | Number of active libuv handles  |
| `nodejs_active_requests_total`     | Gauge   | Number of active libuv requests |

### Example PromQL Queries

```promql
# CPU usage rate
rate(process_cpu_user_seconds_total[5m]) + rate(process_cpu_system_seconds_total[5m])

# Memory usage in MB
nodejs_heap_size_used_bytes / 1024 / 1024

# Event loop lag
nodejs_eventloop_lag_seconds
```

## Host and Container Metrics

Bundled Coolify and Balena compose deployments scrape standard exporter metrics in addition to the Attraccess API metrics:

| Source          | Example Metrics                                                                                                             | Description                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `node-exporter` | `node_memory_MemAvailable_bytes`, `node_memory_MemTotal_bytes`, `node_filesystem_avail_bytes`, `node_filesystem_size_bytes` | Host RAM and filesystem capacity                    |
| `cadvisor`      | `container_memory_working_set_bytes`, `container_spec_memory_limit_bytes`                                                   | Docker container memory usage and configured limits |

### Example PromQL Queries

```promql
# Host RAM usage ratio
1 - (node_memory_MemAvailable_bytes{job="node-exporter"} / node_memory_MemTotal_bytes{job="node-exporter"})

# Host filesystem usage ratio by mountpoint
1 - (node_filesystem_avail_bytes{job="node-exporter"} / node_filesystem_size_bytes{job="node-exporter"})

# Attraccess container memory usage ratio, when a container memory limit exists
max(
  (
    container_memory_working_set_bytes{job="cadvisor",container_label_com_docker_compose_service="attraccess"}
    /
    (container_spec_memory_limit_bytes{job="cadvisor",container_label_com_docker_compose_service="attraccess"} > 0)
  )
  or
  (
    container_memory_working_set_bytes{job="cadvisor",container_label_io_balena_service_name="attraccess"}
    /
    (container_spec_memory_limit_bytes{job="cadvisor",container_label_io_balena_service_name="attraccess"} > 0)
  )
)
```

## See Also

- [Overview](monitoring/overview.md)
- [Setup Guide](monitoring/setup.md)
- [Prometheus & Grafana](monitoring/prometheus-grafana.md)
