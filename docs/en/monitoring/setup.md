# Monitoring Setup

<!-- llms-description: How to create, test, replace and remove the API key that lets Prometheus read the metrics of Attraccess. -->

Metrics are numbers about your server, for example how many readers are online. [Prometheus and Grafana](monitoring/prometheus-grafana.md) turn them into charts and alerts. Attraccess gives them out only to programs that know a key, so that strangers can't read them. This page shows how to create it. You need the permission **Manage System Settings**.

## Enabling Metrics

1. Open **Settings → Monitoring**.
2. Click **Generate API Key**.
3. Copy the key and keep it in a safe place. It is shown only once.

![The Monitoring section with the metrics endpoint, the key and the switches](../../_media/app/en/settings-monitoring.webp)

Next: [start Prometheus and Grafana](monitoring/prometheus-grafana.md) and give them the key.

## Test it

The metrics are at `/api/metrics`. The program sends the key as a bearer token:

```bash
curl -H "Authorization: Bearer <your-api-key>" https://attraccess.example.com/api/metrics
```

You should see many lines like these:

```
# HELP attraccess_http_requests_total Total number of HTTP requests
# TYPE attraccess_http_requests_total counter
attraccess_http_requests_total{method="GET",route="/api/resources",status_code="200",auth_method="session"} 42
```

| Answer                                    | What it means                               |
| ----------------------------------------- | ------------------------------------------- |
| `401`                                     | The key is wrong or missing in the request. |
| `403` with "Metrics endpoint is disabled" | No key was created in Attraccess yet.       |

## Managing the API Key

| Button                 | What happens                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------- |
| **Regenerate API Key** | You get a new key. The old one stops working at once, so give Prometheus the new one. |
| **Remove API Key**     | Nobody can read the metrics any more, until you create a new key.                     |

## Choose what is measured

Under **Per-subsystem timing metrics** you can switch single groups off. All are on, except **Database query timing**: it creates many numbers and is marked **High cost**. Switch it on only while you look for slow queries. **Slow query threshold** says from which duration a query counts as slow (0.5 seconds at the start).
