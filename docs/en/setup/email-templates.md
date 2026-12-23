# Email Templates

<!-- llms-description: Change the texts, translations and look of the emails Attraccess sends, with the visual editor, variables and the global layout. -->

Attraccess comes with finished emails, and you don't have to touch them. If they should sound like your workshop or name your own rules and contacts, you can change the text and the look of every one. You need the permission **Manage System Settings**.

![List of email templates](../../_media/app/en/email-templates.webp)

## Change an Email

![Editor for the invitation email](../../_media/app/en/email-template-editor.webp)

1. Open **Settings** > **Email** > **Templates**.
2. Select the email.
3. Change the **Subject** and the text.
4. Click **Save**.

**Reset to Default** brings the original text and its translations back. Your own changes are lost.

## Insert Names and Links

A variable is a placeholder that Attraccess fills in when it sends the email. Click **Variables** to see which ones an email has, and click one to copy it.

| Variable                                  | Becomes                                                     |
| ----------------------------------------- | ----------------------------------------------------------- |
| `{{user.displayName}}`                    | The name of the recipient, or the username if there is none |
| `{{user.firstName}}`, `{{user.lastName}}` | First and last name, may be empty                           |
| `{{user.username}}`, `{{user.email}}`     | Username and email address                                  |

Dates and times arrive ready to read, in the format the recipient chose in their account.

> [!WARNING]
> Keep the button or link in emails such as **Email Verification**, **Password Reset** and **User Invitation**. Without it, nobody can confirm, reset or accept.

## Translate an Email

1. Open the email and click **Translations**.
2. Click **Add language** if yours is missing.
3. Fill in the texts and click **Save translations**.

Everyone gets the email in the language of their account. Where a translation is missing, the original text is used.

## Change the Look of All Emails

![Editor for the global layout](../../_media/app/en/email-layout.webp)

The frame with header, footer and colors is the same for all emails. Change it under **Settings** > **Email** > **Global layout**. **Reset to Default** replaces your layout, so keep a copy first.

## Emails from Plugins

Plugins such as [Reservations](plugins/reservations/overview.md) and [Matter](plugins/matter/overview.md) bring their own emails. They are marked **Plugin** in the list and work the same way. An update of the plugin does not change emails that are already in your list. Use **Reset to Default** to get its newest texts.

## See Also

- [Email](setup/smtp-email.md): connect your mail server
- [Branding](setup/branding.md)
