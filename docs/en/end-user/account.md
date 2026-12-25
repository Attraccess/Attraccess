# My Account

<!-- llms-description: How to change your name, email, password and date format, set up two-factor authentication and passkeys, manage your RFID cards and delete your account. -->

Here you change everything that belongs to you: name, email address, password, sign-in and notifications.

**On a computer:** select the gear next to your name at the bottom of the sidebar, then **Account**. **On a phone:** tap **More**, then your name.

![Account page with the groups Identity, Sign-in and access, Preferences and Advanced](../../_media/app/en/end-user-account.webp)

Select a row to open it. The search field finds a setting by its name. If your workshop offers reservations, you also find your [calendar feeds](plugins/reservations/using-reservations.md) here.

## Name, username and email

Open **Personal details**.

- **Name:** other people see your name instead of your username, for example in lists and at the reader. If you sign in with a company account, your name comes from there.
- **Username:** you can change it once a day. You sign in with the new one from then on.
- **Email address:** enter the new address, [confirm that it is you](#confirm-that-it-is-you) and select **Save**. Attraccess sends a link to the new address.

> [!WARNING]
> After changing your email address you can only sign in again once you have opened the link in the new mailbox. Check the address for typing errors.

## Password

1. Open **Password**
2. Enter your current password and the new one twice
3. Select **Change password**

Your other devices are signed out. If you use two-factor authentication, you also need the code from your app.

If you don't know your password, sign out and use [Forgot password?](end-user/login.md#forgot-your-password). If you sign in with a company account, change your password there.

## Two-factor authentication

With two-factor authentication a stolen password is not enough to sign in: you also need a code from your phone.

1. Install an authenticator app on your phone, for example Google Authenticator, Microsoft Authenticator or Authy
2. Open **Two-factor authentication** and select **Enable 2FA**
3. Scan the QR code with the app
4. Enter the six digits from the app and select **Verify & enable**
5. Save the 10 recovery codes with **Copy codes** or **Download .txt**
6. Select **I saved these codes**

> [!WARNING]
> The recovery codes are shown only once. With them you get into your account if you lose your phone. Don't keep them only on that phone.

Later you can replace the codes with **Generate new recovery codes** or switch it off with **Disable 2FA**. Both ask for a current code from your app, and the old recovery codes stop working.

## Passkeys

A passkey lets you sign in with your fingerprint, your face or your password manager, without a password.

![Passkey section with a name field, the identity check and the button to add a passkey](../../_media/app/en/end-user-passkey.webp)

1. Open **Passkeys**
2. Give it a name, for example "My phone"
3. [Confirm that it is you](#confirm-that-it-is-you)
4. Select **Add a passkey** and follow your device

Lost a device? Delete its passkey here.

## Confirm that it is you

Before you change your email address or add a passkey, Attraccess asks once more whether it is really you. Choose one of the ways you see:

- **Current password**, plus the code from your authenticator app if you use one. Recovery codes don't work here.
- **Passkey**, if you already have one
- **Company sign-in**: you sign in at your organization again and come back. Then you have 10 minutes for the change, and you fill in the fields again.

After several wrong attempts your account is [locked for a while](settings/security.md#auth-rate-limiting-and-account-lockout). An administrator can unlock it sooner.

## Notifications

Choose what reaches you by email, push or in the app: see [Messages and Notifications](end-user/messages.md#choose-what-reaches-you).

## Date and time

Open **Date and time** to choose how dates and times are written. **Use app language** follows the language of the app; with **Custom locale** you enter a code such as `en-GB` or `de-DE`. The preview shows the result. It also applies to emails you get.

## Your RFID cards

You find your cards under **RFID Cards** in the sidebar, on a phone under **More**. The entry is only there if your workshop uses card readers.

- **New card:** select **Enroll RFID Card**, choose a reader and hold the card to it
- **Lost card:** select **Deactivate** right away. Nobody can use it any more
- **Found again:** select **Activate**. Your other cards are switched off, because only one card works at a time

More in [RFID Cards](attractap/rfid-cards.md).

## API tokens and AI clients

These rows are for people who connect programs with Attraccess, and not everybody sees them. See [API Reference](developer/api-reference.md) and [AI clients (MCP)](developer/mcp.md).

## Delete your account

1. If you have an RFID card, [delete it at a reader](attractap/rfid-cards.md#delete-a-card) first, so that somebody else can use it
2. Open **Delete account** and select **Delete account**
3. Select **Send confirmation email**
4. Open the link in the email and select **Delete account**

> [!WARNING]
> This cannot be undone. Your name, email address, RFID cards, passkeys, API tokens, roles, project memberships and notifications are removed, you are signed out and can never sign in with this account again. Past sessions, billing records, form answers with their photos, introductions, messages and your own projects stay in the records of the workshop without your name. Only the audit log can still contain your username.

Deleting is not possible while one of your sessions is running, or if you are the only administrator.

## See also

- [Logging In](end-user/login.md)
- [Messages and Notifications](end-user/messages.md)
