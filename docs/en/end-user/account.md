# My Account

<!-- llms-description: How to manage your own account: profile, date and time format, security, RFID cards and account deletion. -->

Manage your personal account settings in Attraccess. You can access your account settings by clicking on your profile icon in the top right corner.
Use the search box to find a setting, then open its row to make changes. Settings are grouped by identity, sign-in and access, preferences, and advanced actions.

<!-- TODO: Screenshot of account settings page -->

## Profile Settings

### Change Your Name

1. Navigate to **My Account**
2. Open **Personal details** and find the **First name** and **Last name** fields
3. Enter your first and last name (both optional, at most 100 characters each)
4. Save the changes

Attraccess then shows your name instead of your username (for example in lists, emails and on the reader); the username stays your login and appears as secondary text. Clear both fields to be shown by username again.

> [!NOTE]
> If you log in via SSO, your name comes from the identity provider on every login and is read-only here.

### Change Email

1. Navigate to **My Account**
2. Open **Personal details** and find the **Email** field
3. Enter your new email address
4. [Confirm that it is you](#confirm-that-it-is-you)
5. Save the changes
6. You may need to verify the new email address

### Change Password

1. Navigate to **My Account**
2. Open **Password** under **Sign-in and access**
3. Enter your current password. If you use two-factor authentication, also enter the current code from your authenticator app
4. Enter your new password
5. Confirm the new password
6. Click **Change password**

Your other devices are signed out; the device you are using stays signed in. API tokens and connected AI apps (MCP) keep working. Revoke them on this page if you no longer trust them.

If you do not know your current password, or your account has none yet, sign out and use **Forgot password?** on the login page, or ask an administrator to set one.

> [!NOTE]
> If you log in via SSO, you cannot change your password in Attraccess. Change it at your SSO provider instead.

### Confirm that it is you

Before you change your email address or add a passkey, Attraccess asks you to confirm who you are, even though you are signed in. You see only the ways your account can use:

- **Current password**, plus the code from your authenticator app if you use two-factor authentication. Recovery codes are not accepted here.
- **Passkey**, if you already have one.
- **Company sign-in**, if you log in via SSO: you sign in at your provider again, come back to your account page and make the change within 10 minutes. What you entered before you left is not kept. Sign in with the same company account; a different one is refused and changes nothing.

Each confirmation works for one change. Wrong passwords and codes count toward the [account lockout](settings/security.md#auth-rate-limiting-and-account-lockout). If your account has neither a password, a passkey nor SSO, set a password first with **Forgot password?** on the login page, or ask an administrator to set one.

### Date and Time

Under **Date and time** you choose how dates and times are written for you, independently of the app language: either follow the app language or enter a formatting locale code such as `en-GB`, `en-US` or `de-DE`. The preview shows the result.

Attraccess also uses this format in the emails it sends you, for example the usage receipt, the "session ended" and "session ending soon" emails and the notices about your two-factor sign-in. Without a formatting locale, emails use the format of your email language. The web pages show times in your browser's time zone; emails, readers and reservations use the time zone of the Attraccess instance, which is named after the time in emails (for example `CET`).

## Security

### Enable Two-Factor Authentication (2FA)

Two-factor authentication adds an extra layer of security to your account.

1. Navigate to **My Account**
2. Open **Two-Factor Authentication** under **Sign-in and access**
3. Click **Enable 2FA**
4. Scan the displayed **QR code** with your authenticator app (e.g., Google Authenticator, Microsoft Authenticator, Authy)
5. Enter the **six-digit code** from the app to confirm
6. 2FA is now active on your account

### Recovery Codes

When you enable 2FA, Attraccess shows 10 single-use recovery codes **once**. Use **Copy codes** or **Download .txt**, then confirm **I saved these codes**. Afterwards it suggests adding a passkey as a second credential.

- **Two-Factor Authentication** shows how many recovery codes are left
- Click **Generate new recovery codes** and enter a current authenticator code to replace all old codes with 10 new ones
- If you enabled 2FA before recovery codes existed, you have none yet. A hint on this page asks you to generate them

Use a code at sign-in with **Use a recovery code instead**, see [Logging In](end-user/login.md#sign-in-with-a-recovery-code).

### Disable Two-Factor Authentication

1. Navigate to **My Account**
2. Open **Two-Factor Authentication** under **Sign-in and access**
3. Enter your current TOTP code
4. Click **Disable 2FA**

> [!WARNING]
> If you lose access to your authenticator app, sign in with a recovery code. If you have no codes left, contact your administrator, who can recover your two-factor sign-in. Disabling 2FA also deletes your recovery codes.

## RFID Cards

If your organization uses Attractap RFID readers, you can view the RFID cards linked to your account.

1. Navigate to **My Account**
2. Find the **RFID Cards** section
3. View your registered cards

<!-- TODO: Screenshot of RFID cards section -->

> [!NOTE]
> RFID cards are typically registered by an administrator or via an Attractap reader. Contact your administrator if you need to register a new card.

## Delete Account

If you want to permanently delete your account:

1. Navigate to **My Account**
2. Open **Delete account** under **Advanced**
3. Click **Delete account**
4. Confirm the request. Attraccess sends a confirmation link to your email address
5. Open the link and click **Delete account**. Opening the link alone does not delete anything; click **Cancel** to keep your account

> [!WARNING]
> Deleting your account is permanent and cannot be undone. Your personal data is anonymized, you are signed out and you can no longer sign in.

## Notifications

The bell in the sidebar (or in the top bar on phones) opens your notification centre. It keeps every notification Attraccess sent you for 90 days, whichever channels you turned on, and the badge shows how many are unread. Choose which notifications reach you by email, push or in the app under **My account → Notifications**. If you can fix SSO, email or MQTT problems, you also receive [system alerts](settings/system-alerts.md).

## See Also

- [Logging In](end-user/login.md) – How to sign in
- [Using Resources](end-user/using-resources.md) – How to use machines and tools
- [Two-Factor Authentication](user-management/two-factor-auth.md) – More about 2FA
- [System alerts and notification centre](settings/system-alerts.md) – How alerts and the notification centre work
