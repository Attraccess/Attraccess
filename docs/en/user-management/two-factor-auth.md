# Two-Factor Authentication

<!-- llms-description: Turn on two-factor sign-in, keep recovery codes, require it for your members, and help someone who lost their authenticator app. -->

With two-factor authentication (2FA) you sign in with your password **and** a six-digit code from an app on your phone. A stolen password alone is then useless.

You need an authenticator app, for example Google Authenticator, Microsoft Authenticator or the one in your password manager.

## Turn It On

![Setup of two-factor authentication with the code to scan](../../_media/app/en/two-factor-setup.webp)

1. Open your [account page](end-user/account.md) and choose **Two-factor authentication**.
2. Click **Enable 2FA**.
3. Scan the code on the screen with your app. If that does not work, type in the **Manual setup key**.
4. Enter the six digits from the app and click **Verify & enable**.
5. Save your [recovery codes](#recovery-codes). You see them only now.

From now on, Attraccess asks for a code when you sign in and when you change your password or email address.

To turn it off, enter a current code in the same place and click **Disable 2FA**. Your recovery codes are deleted too.

## Recovery Codes

You get **10 recovery codes** for the day you do not have your phone. Each one signs you in once.

- Click **Copy codes** or **Download .txt** and keep them away from your phone, for example in a password manager.
- To use one, click **Use a recovery code instead** when Attraccess asks for the six digits. You get an email each time a code is used.
- Your account page shows how many are left. **Generate new recovery codes** replaces all old ones and needs a code from the app.

> [!NOTE]
> A recovery code does not replace the app. If your phone is gone for good, ask an administrator to [recover your sign-in](#administrator-recovery). Before you change phones, turn 2FA off with the old one and set it up again with the new one.

## Who Must Use 2FA

You decide under **Settings** > **Security** > **Two-factor requirement**. You need the permission **Manage System Settings**.

| Choice                     | Who must use it                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------ |
| **Optional**               | Nobody. Everyone can turn it on.                                                                 |
| **Required for admins**    | Everyone with a [permission](user-management/permissions.md#all-permissions) outside "Resources" |
| **Required for all users** | Everyone                                                                                         |

People without 2FA are asked to set it up at their next sign-in.

## Someone Lost Their App

```mermaid
flowchart TD
  accTitle: What to do when the authenticator app is lost
  A["No app at hand"] --> B{"Is the phone gone for good?"}
  B -->|No| C["Sign in with a recovery code"]
  B -->|Yes| D["Administrator checks who it is"]
  D --> E{"Member or administrator?"}
  E -->|Member| G["One-time code, valid 30 minutes"]
  E -->|Administrator| F["Second administrator approves"]
  F --> G
  G --> H["Person signs in and sets up the new app"]
```

## Administrator Recovery

If the phone is gone for good or no recovery codes are left, an administrator hands out a one-time code. With it, the person can set up a new app. You need the permission **Recover Two-Factor Sign-In**, which **Administrator** has.

> [!WARNING]
> **Never act on an email or chat message alone.** Check who the person is face to face, or with their card at a reader.

![Dialog for recovering two-factor sign-in](../../_media/app/en/two-factor-recover.webp)

1. Open the person under **Users**.
2. Click **Open** next to **Two-factor sign-in** (on a narrow screen, the **Two-factor** tile), then **Recover two-factor sign-in**.
3. Choose how you checked the identity: **In person** or **Card tap at an Attractap**.
4. Enter a **Reason** (at least 10 characters).
5. Click **Issue recovery code** and give the code to the person face to face. It is shown once and is valid for 30 minutes.

The person is signed out everywhere and gets an email. The other administrators are told too.

### What the Person Does

1. Sign in with username and password.
2. Click **Use a recovery code instead** and enter the code.
3. Click **Set up new authenticator app**, scan the code and enter the six digits.
4. Click **Verify & replace** and save the 10 new recovery codes.
5. Sign in again with the new app.

Until this is done, nothing else works. If the old app turns up in the meantime, signing in with it (or with an old recovery code) cancels the recovery.

### Checking the Card

Instead of an ID, the person can tap their card on an [Attractap](attractap/overview.md) reader.

1. Choose **Card tap at an Attractap** and select a reader that is online.
2. Click **Start card check**.
3. The person taps their card within two minutes. You then have ten minutes to issue the code.

This needs an active encrypted card. Simple cards that only send their number are not accepted, because they can be copied.

### Approval by a Second Administrator

If the person counts as an administrator (see [above](#who-must-use-2fa)), a second one must agree:

1. You click **Request approval** instead of issuing the code.
2. Within 24 hours, another administrator opens the page of the person, clicks **Open** next to **Two-factor sign-in** (on a narrow screen, the **Two-factor** tile), then **Approve** or **Reject**, and writes a short note.
3. Within another 24 hours, you open the same place and click **Issue recovery code**.

### When It Is Refused

| Situation                                                   | What to do                                                                             |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| It is your own account                                      | Ask another administrator                                                              |
| The person uses single sign-on                              | Their sign-in service must help                                                        |
| The account is disabled                                     | Enable it first                                                                        |
| No second administrator is available                        | Use the [command on the server](#recovery-on-the-server)                               |
| The person reset their password by email in the last 7 days | Wait until the date shown, or use the [command on the server](#recovery-on-the-server) |
| An administrator set the password in the last 7 days        | Only **In person** is possible, not the card                                           |

After a recovery code was issued, the person cannot reset their password by email for 7 days. This way, a stolen mailbox is not enough to take over an account.

### Recovery on the Server

For the last administrator, someone with access to the server can create the code. With Docker Compose:

```bash
docker compose exec attraccess node /app/dist/apps/api/scripts/recover-two-factor.mjs --user <username> --reason "<reason>"
```

The code appears once and is valid for 30 minutes. This command skips the approval and the 7-day waits, but does not work for people who use single sign-on.

## See Also

- [Logging In](end-user/login.md)
- [My Account](end-user/account.md)
- [Audit log](settings/audit-log.md): every recovery is recorded there
