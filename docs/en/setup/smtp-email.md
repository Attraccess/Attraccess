# Email

<!-- llms-description: Connect Attraccess to your mail server, with values for Gmail, Outlook 365, Mailgun and SendGrid, a local test server and help when sending fails. -->

Attraccess sends confirmations, invitations, password resets and notifications by email. For this it needs a mail account to send from.

![Email settings with mail server, port, username and sender](../../_media/app/en/email-settings.webp)

## Connect Your Mail Server

You need the permission **Manage System Settings**.

1. Open **Settings** > **Email**.
2. Under **Service**, choose **SMTP**, or **Outlook 365** if your email is at Microsoft.
3. Enter **Host** and **Port** from the table below or from your provider.
4. Turn on **Use TLS** only for port 465.
5. Enter **Username** and **Password** if your server needs them.
6. Enter the **From address**: people see it as the sender.
7. Save. Attraccess sends a test message to the From address and only saves if that works.

| Provider    | Host                                      | Port | Use TLS |
| ----------- | ----------------------------------------- | ---- | ------- |
| Gmail       | `smtp.gmail.com`                          | 587  | Off     |
| Outlook 365 | filled in when you choose **Outlook 365** |      |         |
| Mailgun     | `smtp.mailgun.org`                        | 587  | Off     |
| SendGrid    | `smtp.sendgrid.net`                       | 587  | Off     |

On port 587 the connection is encrypted as well: it starts unencrypted and switches over.

> [!TIP]
> Gmail needs an **app password** instead of your normal one if you use two-step verification there.

The password is never shown again. Leave the field empty to keep the stored one.

## When Sending Fails

If emails fail repeatedly, everyone with **Manage System Settings** gets a [system alert](settings/system-alerts.md) in the app. It goes away after the next successful email or when you save the settings again.

If saving under **Settings** > **Email** fails, the message says why. The [setup wizard](setup/first-time-setup.md) explains the same problems itself and can send a test email first.

| Message                         | What to check                                               |
| ------------------------------- | ----------------------------------------------------------- |
| Could not connect, or timed out | Host, port and the firewall of your server                  |
| DNS lookup failed               | The spelling of the host                                    |
| TLS/SSL error                   | **Use TLS**: on for port 465, off for port 587              |
| Authentication failed           | Username and password, or whether an app password is needed |

## Try It Out without Real Emails

[Mailpit](https://github.com/axllent/mailpit) catches all emails and shows them in the browser. Add it to your `docker-compose.yml`:

```yaml
services:
  mailpit:
    image: axllent/mailpit
    ports:
      - '8025:8025'
```

Enter host `mailpit` and port `1025`, with **Use TLS** off and no username or password. You find the emails at `http://your-server:8025`.

## See Also

- [Email Templates](setup/email-templates.md): change the texts
- [Setup Wizard](setup/first-time-setup.md)
