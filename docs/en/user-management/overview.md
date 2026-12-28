# User Management

<!-- llms-description: Find, edit, disable and delete user accounts, set passwords, and what you may change on accounts with more permissions than yours. -->

Here you help people who can't get in, give them more rights, or lock out somebody who has left. Under **Users** in the sidebar you find everyone with an account. You need the permission **Read Users** to open it.

![User list with names, roles and sign-in type](../../_media/app/en/users-list.webp)

Search by name, or use **Filter** to show only people with a certain role, with an unconfirmed email address or from a certain single sign-on provider. Click a row to open the person.

## The Page of a User

![Page of a user with profile, security, roles and account access](../../_media/app/en/users-details.webp)

| Section                     | What you do there                                                                                                                                                         | Permission                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Profile**                 | Change name, username and email address. A new address must be confirmed before the person can sign in again.                                                             | **Update Users**                                                  |
| **Security**                | Set a new password. The person is signed out everywhere. [Unlock](settings/security.md#auth-rate-limiting-and-account-lockout) an account after too many wrong passwords. | **Update Users**                                                  |
| **Roles & Permissions**     | [Give or take away roles](user-management/permissions.md#give-a-user-a-role)                                                                                              | **Manage User Roles**                                             |
| **Introductions**           | See which resources and groups the person is introduced to, [grant and revoke introductions](resources/introductions.md#introductions-of-one-person)                      | **Update Resources** to see, **Manage Resource Access** to change |
| **Effective Permissions**   | See what the person may do, all roles together                                                                                                                            | **Manage User Roles**                                             |
| **Two-factor sign-in**      | [Help someone who lost their authenticator app](user-management/two-factor-auth.md#administrator-recovery)                                                                | **Recover Two-Factor Sign-In**                                    |
| **SSO**                     | [Disconnect the person from single sign-on](user-management/sso-overview.md#disconnect-a-person)                                                                          | **Update Users**                                                  |
| **Account access**          | [Disable or enable the account](#disabling-users)                                                                                                                         | **Update Users**                                                  |
| **Delete user**             | [Delete the account](#deleting-users)                                                                                                                                     | **Delete Users**                                                  |
| **Manage RFID Cards** (top) | See, add, disable and remove the person's [cards](attractap/rfid-cards.md)                                                                                                | **Manage User RFID Cards**                                        |

Names of people who use single sign-on cannot be changed here: they come from the sign-in service. Your own email address and password are changed on your [account page](end-user/account.md).

## Disabling Users

Disable an account when someone should not get in for a while. Nothing is lost.

![Confirmation before a user is disabled](../../_media/app/en/users-disable.webp)

1. Open the user.
2. Under **Account access**, click **Disable user** and confirm.

From then on:

- The person is signed out everywhere and cannot sign in again, not even with a passkey or single sign-on.
- Their cards are refused at the readers.
- Their API tokens and connected AI assistants stop working.

**Enable user** on the same page brings everything back. An AI assistant may have to be connected again.

## Deleting Users

> [!WARNING]
> Deleting removes the personal data for good and cannot be undone.

1. If the person has an RFID card, [delete the card at a reader](attractap/rfid-cards.md#delete-a-card) first.
2. Open the user.
3. Click **Delete user** and confirm.

This is not possible while the person has a running session.

| Removed                                                                   | Kept, without the person's name                             |
| ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Name, email address, password, passkeys and two-factor authentication     | Past sessions, billing records and form answers with photos |
| RFID cards, API tokens and connected programs                             | Introductions and their history                             |
| Roles, the right to introduce others, project memberships and invitations | Messages, maintenance and own projects                      |
| Notifications and their settings                                          |                                                             |

The [audit log](settings/audit-log.md) keeps its entries, but shows the person only as a number, for example **#13**. Only entries that recorded a name keep it.

> [!TIP]
> A card you did not delete at a reader first can still be enrolled for somebody else. But the old key stays on it and takes up one of its few places for Attraccess. Cards registered by their number only (UID-only cards) hold no key.

## Users with More Permissions than You

You can set the password, change the email address, unlock, delete or [disconnect someone from SSO](user-management/sso-overview.md#disconnect-a-person) only if you have every permission that person has. A **User Manager** can therefore help members, but not an administrator.

You cannot disable or delete your own account here, nor the last active administrator.

> [!TIP]
> Keep at least two administrators. Someone who is the only one and forgets the password can only use **Forgot password?**, and that needs working [email](setup/smtp-email.md). How to add one: [The Administrator role](user-management/permissions.md#the-administrator-role).

## Special Cases When Permissions Are Compared

- Permissions of [plugins that are not loaded](user-management/permissions.md#when-a-plugin-is-uninstalled-or-fails-to-load) and all permissions of a disabled user count too.
- With an API token or a connected AI assistant, only the permissions given to that token count.
- The role **User Manager** does not contain **Read Resources**. It normally comes with the role **User**. Without it, a User Manager cannot change members.

## See Also

- [Creating Users](user-management/creating-users.md)
- [Roles and Permissions](user-management/permissions.md)
- [Single Sign-On](user-management/sso-overview.md)
- [Two-Factor Authentication](user-management/two-factor-auth.md)
- [Audit log](settings/audit-log.md): who changed which account
