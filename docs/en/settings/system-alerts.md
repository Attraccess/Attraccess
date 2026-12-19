# System alerts and notification centre

<!-- llms-description: How Attraccess tells the people who can fix it about persistent SSO, email and MQTT failures, and how the notification centre keeps every notification. -->

When something keeps failing in the background, such as the permission re-sync with an identity provider, sending email, or the connection to an MQTT broker, Attraccess raises a **system alert**. The alert goes to the people who can fix the problem, links to the page where they can fix it, and closes on its own once the problem is gone.

## Who is told

An alert reaches every active user (not disabled, not deleted) who holds the permission needed to fix it:

| Problem                                                             | Permission               | Link                                         |
| ------------------------------------------------------------------- | ------------------------ | -------------------------------------------- |
| OIDC permission re-sync fails                                       | `system.sso.manage`      | The provider's page under **Settings → SSO** |
| Email cannot be sent (SMTP server unreachable or refuses the login) | `system.settings.manage` | **Settings → Email**                         |
| An MQTT broker stays unreachable                                    | `resources.update`       | The broker's page under **Devices → MQTT**   |

If nobody holds the permission, all active administrators are told instead. The same rule decides who sees the alert banner.

## When an alert opens

A single failure does not raise an alert. An alert opens when the failure persists:

- **SSO re-sync**: at least 3 failed re-sync attempts of the provider over at least 10 minutes. A session ended because the provider revoked it is not a failure. A successful re-sync, or deleting the provider, closes the alert.
- **Email**: 2 failed attempts to reach or use the SMTP server. A recipient the server refuses does not count. A successful send, or saving the SMTP settings, closes the alert.
- **MQTT**: the broker stays disconnected for 5 minutes. The alert closes when Attraccess reconnects. Deleting the server or disconnecting it on purpose raises nothing. With several API instances, the alert stays open until every instance that saw the failure has reconnected; an instance that stopped running no longer counts.

## How you are told

When an alert opens, each recipient gets a notification of the **System alerts** category: an email, a push notification and an in-app message, each of which can be turned off under **My account → Notifications**. The email channel is skipped for an email alert, because it could not be delivered anyway.

While the alert stays open, a reminder goes out at most once every 24 hours. It updates the existing entry in the notification centre and marks it unread again instead of adding a new one. When the alert closes, its entries are marked **Resolved**; no further email or push notification is sent.

Alerts and their emails never contain passwords, tokens, URLs from error messages or raw server responses. The error detail is limited to a short code such as `HTTP 401` or `ECONNREFUSED`.

## Alert banner

As long as an alert is open, a banner on every page shows it to the people who can fix it: amber for a warning, red for a critical problem. The banner cannot be dismissed. **Fix it** opens the page where the problem is fixed. With several open alerts, the banner shows the most important one and **Show all** opens the notification centre.

## Notification centre

The bell in the sidebar (or in the top bar on phones) opens the notification centre. It keeps every notification Attraccess sent you, whichever channels you turned on, for 90 days. Open system alerts are pinned to the top and show how long and how often the failure occurred. Selecting an entry marks it read and opens its page, if it has one; **Mark all as read** clears the badge.

## Monitoring

Two metrics follow the alerts (see the [Metrics Reference](monitoring/metrics-reference.md)):

- `attraccess_operational_alerts_total{type,event}` counts alerts that were opened, notified (including reminders) and resolved.
- `attraccess_operational_alerts_open{type}` is the number of open alerts per type.

## See Also

- [My Account](end-user/account.md)
- [OIDC Setup](user-management/sso-oidc.md)
- [Email / SMTP Configuration](setup/smtp-email.md)
- [MQTT Server Setup](devices/mqtt/server-setup.md)
