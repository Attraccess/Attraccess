# System alerts and notification centre

<!-- llms-description: How Attraccess tells the people who can fix it about lasting SSO, email and MQTT failures, and how the notification centre keeps every notification. -->

If something keeps failing in the background, such as sending email, Attraccess tells the people who can fix it. A **system alert** links to the page where the problem is fixed, and closes by itself once it is gone.

![A red banner at the top of the page: Emails cannot be sent, with the button Fix it](../../_media/app/en/settings-system-alert-banner.webp)

```mermaid
flowchart LR
  accTitle: Life of a system alert
  fail[Something keeps failing] --> open[Alert: banner, email, push]
  open --> fix[You click Fix it]
  fix --> resolved[It works again: Resolved]
```

## What to do

1. Click **Fix it** in the banner. You land on the right settings page.
2. Correct the setting, or repair the server the alert names.
3. The banner disappears by itself as soon as it works again.

Yellow is a warning, red is critical. With several alerts, it shows the most important one; **Show all** opens the notification centre.

### Hide the banner

You cannot fix it right now? Click the **X** at the right of the banner. A small warning icon next to the bell takes its place. It is red as soon as one open alert is critical; with several alerts it shows how many are open. Click the icon to bring the banner back.

The banner also returns by itself when you reload the page, sign in again, or a new problem occurs. Hiding it changes nothing for other people, and you still get emails and push notifications.

## Who is told, and when

A single failure raises no alert. The problem has to last:

| Problem                                              | An alert opens after                        | Goes to everyone with      | It closes when                                   |
| ---------------------------------------------------- | ------------------------------------------- | -------------------------- | ------------------------------------------------ |
| Emails cannot be sent                                | 2 failed attempts                           | **Manage System Settings** | an email is sent, or you save the email settings |
| An MQTT broker cannot be reached                     | 5 minutes without a connection              | **Update Resources**       | Attraccess is connected again                    |
| Roles from an SSO provider can't be refreshed (OIDC) | 3 failed attempts within 10 minutes or more | **Manage SSO**             | a refresh works, or you delete the provider      |

If nobody has the permission, all administrators are told. Deleting or disconnecting an MQTT server on purpose raises no alert, and neither does a single recipient the mail server refuses.

## How you are told

You get an email, a push notification and a message in the app. Switch each of them on or off under **My account → Notifications**, in the category **System alerts**. If email itself is broken, there is of course no email.

While the problem lasts, you are reminded once every 24 hours at most.

## Notification centre

The bell in the sidebar (on a phone: at the top) opens the notification centre. It keeps everything Attraccess told you for 90 days, even if you switched off email and push.

![The notification centre with an open system alert at the top](../../_media/app/en/settings-system-alert-centre.webp)

- Open system alerts are at the top and show since when and how often the problem occurred.
- Click an entry to mark it as read and open its page. **Mark all as read** clears the number on the bell.

## For monitoring

Prometheus can watch the alerts too: `attraccess_operational_alerts_open` is the number of open alerts, `attraccess_operational_alerts_total` counts opened, notified and resolved ones. See the [Metrics Reference](monitoring/metrics-reference.md).

## See Also

- [My Account](end-user/account.md)
- [Email / SMTP](setup/smtp-email.md)
- [MQTT Server Setup](devices/mqtt/server-setup.md)
- [OIDC Setup](user-management/sso-oidc.md)
