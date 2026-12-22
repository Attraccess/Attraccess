# User Management

<!-- llms-description: Overview of user management: creating accounts, assigning permissions and configuring login methods as an administrator. -->

User management allows administrators to create user accounts, assign permissions and configure login methods.

## Access

Navigate to **Users** in the sidebar. You need the **Manage Users** permission.

<!-- TODO: Add screenshot of user list -->

## Features

### User List

The user list shows all registered users with:

- Name (first and last name, or the username when none is set) with the username below it, and email
- Login method (password or SSO provider)
- System permissions

The list can be searched and paginated.

### User Details

Click on a user to see and edit their details:

- Account information (username, optional first and last name, email). Administrators with the **Update Users** permission can change the name; it is shown instead of the username throughout Attraccess, and the username is the fallback when no name is set. Names of users who sign in via SSO are read-only, because the identity provider manages them.
- Login methods (local password, SSO links)
- System permissions
- Linked RFID cards

### Disabling Users

Anyone with the **Update Users** permission, such as a **User Manager**, can disable another user from that user's page, under **Account access**. This includes administrators, as long as another enabled administrator remains. A disabled user is marked **Disabled** on their page and in the user list.

While a user is disabled:

- They cannot sign in with a password, a passkey or SSO. The sign-in page shows "Account disabled", but only after correct credentials; a wrong password gets the usual error.
- Their sessions end: disabling signs them out everywhere, and an app or browser that is still open is sent back to the sign-in page on its next request.
- Their personal API tokens and MCP access are refused. The tokens are kept and work again once the user is enabled. An MCP client that tried to refresh its access while the user was disabled must be connected again.
- Their RFID cards are refused at Attractap readers, as an inactive card would be. The cards stay linked.

Disabling asks for a confirmation. Enable the user again with **Enable user** on the same page; they then sign in again. You cannot disable your own account, and you cannot disable the last enabled administrator. Disabled administrators do not count as administrators: the last enabled administrator can also not be deleted or lose the administrator role.

Each change is recorded in the audit log as **User disabled** or **User enabled**.

### Users With More Permissions Than You

You can set the password, change the email address or delete a user only if you hold every [permission](user-management/permissions.md) that user has. Equal permissions are enough. A **User Manager** can therefore help ordinary users, but not an administrator. This also counts:

- Permissions of [plugins that are not loaded](user-management/permissions.md#when-a-plugin-is-uninstalled-or-fails-to-load) at the moment, and all permissions of a disabled user.
- For an API token or MCP access, only the permissions in its own scope. A token with only `users.update` cannot reset a user who holds `resources.read`.
- The seeded **User Manager** role does not include `resources.read`. User Managers normally have it through the default **User** role; without it, they cannot change accounts that have it.

Your own password and email address are changed on your [account page](end-user/account.md), not on your user page.

> [!TIP]
> Keep at least two administrators, or make sure email delivery works. A sole administrator who forgets the password can only use **Forgot password**; a User Manager cannot reset it.

### Login Methods

Each user can have multiple login methods:

| Method             | Description                         |
| ------------------ | ----------------------------------- |
| **Local Password** | Username/email and password         |
| **SSO (OIDC)**     | Login via an OIDC provider          |
| **SSO (SAML)**     | Login via a SAML provider           |
| **TOTP**           | Two-factor authentication as add-on |

## Next Steps

- [Creating Users](user-management/creating-users.md)
- [Permissions](user-management/permissions.md)
- [SSO Setup](user-management/sso-overview.md)
- [Two-Factor Authentication](user-management/two-factor-auth.md)
