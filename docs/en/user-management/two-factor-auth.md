# Two-Factor Authentication

<!-- llms-description: How TOTP two-factor authentication works in Attraccess, including recovery codes and administrator recovery of a locked-out user. -->

Attraccess supports two-factor authentication (2FA) via TOTP (Time-based One-Time Password). This requires an additional security code when logging in.

## How Does TOTP Work?

TOTP generates a new six-digit code every 30 seconds. You need an authenticator app on your smartphone:

- **Google Authenticator** (Android, iOS)
- **Microsoft Authenticator** (Android, iOS)
- **Authy** (Android, iOS, Desktop)
- Other TOTP-compatible apps

## Enabling 2FA

1. Log in to Attraccess
2. Navigate to **My Account**
3. In the **Security** section, find the **Two-Factor Authentication** option
4. Scan the displayed QR code with your authenticator app
5. Enter the current code from the app for confirmation
6. 2FA is now active
7. Save your [recovery codes](#recovery-codes), which are shown once

After setup, Attraccess also suggests adding a passkey as a second credential. This is only a hint.

With 2FA enabled, Attraccess also asks for a code when you change your password, and when you [confirm with your password](end-user/account.md#confirm-that-it-is-you) that it is you. Only codes from the app work there, not recovery codes.

## Who Must Use 2FA

Whether 2FA is optional, required for privileged users or required for everyone is set by the two-factor policy. Reading and changing it needs the permission `system.settings.manage`. Each change is recorded in the [audit log](settings/audit-log.md#account-and-two-factor-policy-changes).

## Logging In with 2FA

After entering your username and password, you will be asked for the TOTP code. Enter the current six-digit code from your authenticator app. If you cannot use the app, choose **Use a recovery code instead**.

## Disabling 2FA

1. Navigate to **My Account**
2. In the **Security** section, disable **Two-Factor Authentication**
3. Confirm with your current TOTP code

Turning two-factor authentication off also deletes your recovery codes.

## Recovery Codes

When you turn on TOTP, the server creates **10 single-use recovery codes**. Each code looks like `XXXXX-XXXXX` and uses an unambiguous alphabet, so look-alike characters do not occur. When you enter a code, case, spaces and hyphens are ignored. Attraccess stores only hashes of the codes, so the codes are shown **once**.

- The dialog offers **Copy codes** and **Download .txt**. You must confirm **I saved these codes** before you can close it.
- **My Account → Two-Factor Authentication** shows how many codes are left.
- **Generate new recovery codes** needs a current authenticator code and replaces all old codes.
- If you enabled TOTP before recovery codes existed, you have none until you generate them. The account page shows a hint.
- To sign in with a code, choose **Use a recovery code instead** on the two-factor step. A used code is gone.
- Every use sends you a security email ("A recovery code was used to sign in. N codes left"), regardless of your notification preferences.

> [!WARNING]
> Keep your recovery codes somewhere safe and separate from your phone, for example in a password manager. If you lose both the authenticator app and the codes, an administrator has to recover your sign-in (see below).

## Administrator Recovery

If a user lost their authenticator app and has no recovery codes left, an administrator can issue a one-time **admin recovery code**. This needs the permission `users.two-factor.reset` (**Recover Two-Factor Sign-In**), which the built-in **Administrator** role has. See [Permissions](user-management/permissions.md).

> [!WARNING]
> **Never act on an email or chat request alone. Check the person's identity in person or with a card tap.** An email or chat message is never proof of identity (see [Card Tap Verification](#card-tap-verification)). Attraccess itself never sends anything about recovery by email: the code is handed over in person.

### Issue a Recovery Code

1. Open the user in **Users**. The **Two-factor sign-in** section shows whether TOTP is on, how many recovery codes are left, and a pending request or active code with its expiry.
2. Click **Recover two-factor sign-in**.
3. Choose the **verification method**:
   - **In person** (default): "I checked the person's ID, or I know them personally"
   - **Card tap at an Attractap**: see [Card Tap Verification](#card-tap-verification)
4. Enter a **reason** (required, 10-500 characters; line breaks and repeated spaces count as one space) and click **Issue recovery code**.
5. The dialog shows the single-use code **once**, with its expiry. It is valid for **30 minutes**. Hand this code over in person. It is not sent anywhere.

A new recovery replaces an open request and an earlier unused code; the dialog warns about it and names the expiry of what it replaces. When a code is issued, Attraccess:

- ends all sessions of the user,
- clears an outstanding password-reset link,
- notifies the user (email regardless of preferences, plus push), naming the administrator and never containing the code,
- notifies the other holders of the permission (notification category **Account security**, on by default for email, push and toast; configurable in the notification settings),
- writes the audit event `two_factor_admin_reset` with method, reason and approver.

API tokens and MCP grants are **not** revoked.

### What the User Does

1. Sign in with username and password.
2. On the two-factor step, choose **Use a recovery code instead** and enter the admin code. It is consumed at sign-in. A wrong or expired code fails like a wrong authenticator code and counts toward the login brute-force limits.
3. This starts a **recovery session**, and the app shows the setup gate: "Set up a new authenticator app. Your old one stops working when you finish." In this session only the two-factor status, setup and verification, the session endpoints and reading the own profile work (plus updating the language and date-time preferences). Everything else, such as API tokens, changing the email address or name, or deleting the account, answers `403 TwoFactorSetupRequired`.
4. The user clicks **Set up new authenticator app**, scans the QR code with the new app, enters a code from it and clicks **Verify & replace**.

When the user confirms a code from the new app:

- the old TOTP is replaced and the old recovery codes are deleted,
- **10 new recovery codes** are shown once,
- **all** sessions of the user end, including the current one, so they sign in again with the new app,
- the audit event `two_factor_recovery_completed` is written and a security email is sent.

Only the session opened with the administrator's code (or a session the user opens with a passkey) can set up the new app. If it ends before setup is finished, an administrator has to issue a new code, or the user signs in with the old app if they find it again. Only a new authenticator app completes recovery; a passkey alone does not. Afterwards the app suggests adding a passkey too.

While the recovery is pending, signing in with the **old** authenticator app or with a self-service recovery code **cancels** it: every session of the user ends, including the recovery session, and the old app stays. The user found their old means of sign-in, so nothing needs to be replaced.

### When Recovery Is Refused

Each refusal leaves the account unchanged, the dialog shows a translated reason, and the audit log records the attempt as failed, with the reason.

| Case                                                                              | Result                                                                                                                                         |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Your own account                                                                  | Refused (`TwoFactorRecoverySelfNotAllowed`). Ask another administrator.                                                                        |
| SSO user                                                                          | Refused. Their identity provider handles their two-factor sign-in.                                                                             |
| Two-factor not enabled                                                            | Refused. There is nothing to recover.                                                                                                          |
| Disabled account                                                                  | Refused. Enable the account first.                                                                                                             |
| Privileged user and no eligible second administrator                              | Refused (`TwoFactorRecoveryNoApprover`). Use the [server command line](#server-command-line).                                                  |
| Password reset by email within the last 7 days                                    | Always refused, even with a second administrator. The message names the date the block ends. Only the server command line can recover earlier. |
| Password set by an administrator within the last 7 days, method not **In person** | Refused. Only **In person** is allowed in this window.                                                                                         |
| Missing permission                                                                | `403`                                                                                                                                          |

### Second Administrator Approval

If the target user is **privileged**, a second administrator must approve. A user is privileged if they hold any effective permission outside `resources.*`, which includes every administrator.

1. The dialog says that a second administrator must approve. Confirming creates a **pending request** (valid 24 hours). No code is made and nothing changes on the account. The other holders of the permission get an "approval needed" notice.
2. The user details page shows the request with **Approve** and **Reject**. Each needs a short note. Eligible administrators hold the permission, are enabled, and are neither the requester nor the target user.
3. After approval (valid 24 hours), the requesting administrator clicks **Issue recovery code** and confirms. The confirmation lists what happens: all sessions of the user end, password reset by email pauses for 7 days, and the user and the other administrators are notified. Everything above applies, and all checks run again.

If no second eligible administrator exists, the dialog says so and points to the [server command line](#server-command-line).

The audit log records `two_factor_admin_reset_requested`, `two_factor_admin_reset_approved` and `two_factor_admin_reset_rejected`, each decision with its note. The event `two_factor_admin_reset` carries the approver. A refused approval or rejection (for example by the requester, or for a request that is no longer open) and a request without an eligible second administrator are recorded as failed.

### Card Tap Verification

As an alternative to checking in person, the user proves their identity by tapping their card on an [Attractap](attractap/overview.md) reader.

1. Choose **Card tap at an Attractap** and pick a paired, online reader. The method is only offered if the user has at least one **active AES card**. UID-only cards are not accepted because a UID can be cloned.
2. Click **Start card check**. The reader is armed for **120 seconds**. A reader that is busy with enrolment, reset or another check answers `READER_BUSY`.
3. The user taps their card as for a normal sign-in. No firmware change is needed. Only an authenticated tap of **that user's** card passes.
4. A passed check is single-use and valid for **10 minutes**; the dialog shows until when. If the check was already used or has expired when you confirm, the dialog clears it so you can start a new one. The audit event records the method `card_tap` with the reader and card ids.

### Password Reset and Recovery

The two procedures are linked so that one cannot be used to bypass the other:

- For **7 days after an admin recovery code is issued**, password reset by email is blocked. `POST /users/reset-password` still answers the same, but no link is sent. The user gets an email that reset is unavailable until a given date and to contact an administrator, and reset tokens are refused. Administrators can still set a password, and users can still change it while signed in.
- After a password reset by email, two-factor recovery is blocked for **7 days**.
- If an administrator set the password in the last 7 days, only the **In person** method works.

### Server Command Line

For the last administrator, or inside a 7-day window, someone with shell access to the server can issue a code. Inside the Docker image:

```bash
node /app/dist/apps/api/scripts/recover-two-factor.mjs --user <username|id> --reason "<text>"
```

From a source checkout:

```bash
pnpm nx run api:recover-two-factor -- --user <username|id> --reason "<text>"
```

The command needs the same `DATABASE_URL` as the API (or `--db`) and the same storage directory, which holds the [main secret](settings/security.md#main-secret). Inside the container of Attraccess both are there. It:

- refuses SSO users and users without enabled two-factor,
- ignores the privileged, own-account and 7-day rules, because only someone with shell access to the server can run it,
- prints the code **once** (valid 30 minutes) and ends the user's sessions,
- writes the audit event `two_factor_admin_reset` with method `server_cli` (no actor) and sets the same 7-day block on password reset by email,
- notifies the user when the code is redeemed.

## See Also

- [Logging In](end-user/login.md)
- [My Account](end-user/account.md)
- [Permissions](user-management/permissions.md)
