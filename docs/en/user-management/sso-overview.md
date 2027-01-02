# Single Sign-On (SSO)

<!-- llms-description: How people sign in with their organization account through OIDC or SAML, how to map groups to roles, link existing accounts and sign out everywhere. -->

With single sign-on, people use the account they already have at your organization, for example at your university or company. They need no extra password for Attraccess, and you don't have to create accounts by hand.

> [!NOTE]
> Single sign-on needs the **SSO** module (`sso`) in your license. While it is missing or [switched off](settings/overview.md#modules), nobody can sign in with it, and linked people use **Forgot password?** and their password.

It is worth it if your organization already has such a sign-in service. For a club or a small makerspace, [invitations](user-management/creating-users.md) are much less work.

![Sign-in page with a button for the organization account](../../_media/app/en/sso-login.webp)

## How It Works

```mermaid
sequenceDiagram
  accTitle: Signing in with single sign-on
  participant P as Person
  participant A as Attraccess
  participant S as Sign-in service
  P->>A: Clicks "Sign in with ..."
  A->>S: Sends the person there
  P->>S: Signs in as usual
  S->>A: Confirms name, email and groups
  A->>P: Signed in, roles updated
```

At the first sign-in, Attraccess creates the account. At every sign-in it updates the name and the roles.

## Set It Up

You need:

- a license that includes the **SSO** module
- the permission **Manage SSO**
- [HTTPS](installation/ssl-setup.md) for your Attraccess address
- access to the settings of your sign-in service

Attraccess speaks two languages for this. If your service offers both, take **OIDC**: it is easier to set up.

| Your service                                       | Guide                                     |
| -------------------------------------------------- | ----------------------------------------- |
| Authentik, Keycloak, Microsoft Entra ID, Google    | [OIDC setup](user-management/sso-oidc.md) |
| Shibboleth, ADFS and other services with SAML only | [SAML setup](user-management/sso-saml.md) |

You can add several services. Each gets its own button on the sign-in page.

![List of sign-in services in the settings](../../_media/app/en/sso-providers.webp)

> [!WARNING]
> If you [delete a service](user-management/sso-overview.md#delete-a-service), you choose what happens to the people who sign in with it.

## Permission Mapping

Groups or roles from your sign-in service can give [roles](user-management/permissions.md) in Attraccess.

```mermaid
flowchart LR
  accTitle: From a group to a role
  G["Group laser-team in your sign-in service"] --> M["Role mapping"] --> R["Role Resource Manager in Attraccess"]
```

![Adding a role mapping](../../_media/app/en/sso-role-mapping.webp)

1. Open **Settings** > **Single sign-on** and edit the service.
2. Under **Role mappings**, click **Add mapping**.
3. Choose the **Attraccess role** and enter the group or role exactly as your service sends it under **IdP group / role**.
4. Click **Add mapping** and save the service.

Good to know:

- People get the role at their next sign-in, and lose it again when they are no longer in the group.
- If your service sends an empty group list, the person loses all roles they got through this service. If it sends no group list at all, nothing changes.
- Roles you gave by hand stay untouched.
- Upper and lower case and special characters make no difference: `Laser-Team` and `laserteam` are the same.

## Account Linking

Someone already has an Attraccess account and signs in with SSO for the first time using the same email address. Attraccess then asks for the **old Attraccess password** once, so that nobody can take over a foreign account.

1. Enter the password in the window **Account linking required**.
2. Click **Link account**.

Afterwards the person signs in with SSO only; the old password is removed.

- **No password yet?** Set one first with **Forgot password?** on the sign-in page.
- **Three wrong passwords or ten minutes over?** Sign in with SSO again to get a new window.
- An account can be linked to one service only. If it already is, an administrator has to [disconnect it](user-management/sso-overview.md#disconnect-a-person) first.
- By default, Attraccess never links an account to a new service by email address alone. For OIDC services you can [allow it](user-management/sso-overview.md#link-by-verified-email).

### Link by Verified Email

For an OIDC provider, you can turn on **Link existing accounts by verified email** (edit the provider, section **Linking existing accounts**). An account is then linked at the first SSO login without a password if the provider sends `email_verified=true` for the account's email address. This also covers people you invited or imported who never accepted the invitation, so you can prepare their access before their first login. From then on, the account is recognized by the provider's user ID; a later change of the email address does not matter.

- Turn it on only if the provider sends `email_verified=true` just for addresses the person has proven to own. Whoever controls the address at the provider gets the account.
- Not linked this way are disabled accounts, accounts with two-factor authentication, accounts that hold a permission to manage users or the system, and accounts whose email address was never confirmed but that have a password, a passkey or an API token. They still need the password.
- The local password is removed, pending invitation and reset links stop working, and open sessions end.
- The audit log records each link.

**Changing the identity provider:** also turn on **Also move accounts linked to another SSO identity**. Accounts of the previous provider then move at their first login with the new one. They lose the roles the previous provider granted, so set up the role mappings of the new provider first. Its issuer must be reachable from the server over HTTPS; otherwise sign-in works, but groups in the ID token are ignored. Keep an administrator account with a password: administrators are not moved. To move one, let another administrator take away the administrative roles, sign in with the new provider, and give the roles back. Turn the option off again when everyone has moved; otherwise a person who gets a former member's email address could take over that account.

## Delete a Service

1. Open **Settings** > **Single sign-on**.
2. Open the menu of the service and choose **Delete**.
3. If people sign in with it, choose what happens to them.
4. If people you keep got roles from it, choose what happens to these roles.
5. Click **Delete**.

For the people:

- **Keep the users**: The accounts are disconnected from the service. Everyone gets an email with a link to set a password. The link works for 24 hours; after that, **Forgot password?** on the sign-in page sends a new one. Disabled accounts get no email.
- **Delete the users**: The accounts are deleted like [any other account](user-management/overview.md#deleting-users). This cannot be undone. You also need the permission **Delete Users**.
  - Some accounts are kept and disconnected instead: your own, the last administrator, people with permissions you don't have, and people with a running machine session. The window says how many before you delete, and a message afterwards says how many were kept and why.

If [email](setup/smtp-email.md) is not set up, no emails are sent and an administrator has to set the passwords. In that case you also cannot delete a service that your own account signs in with: set up email first, or use another administrator account.

For the roles:

- **Keep as manual roles**: People keep these roles. You can take them away by hand later, except **User** and **Administrator**.
- **Delete roles**: People lose these roles at once. Roles they also got by hand remain.
  - You also need the permission **Manage User Roles** and all permissions of these roles.
  - The last administrator keeps the **Administrator** role, as a manual role.
  - If two services gave someone the same role and you delete the first with its roles, the second gives it back the next time the person signs in with it.

## Disconnect a Person

To move one person from single sign-on to a password, open them under **Users** and click **Disconnect** next to **SSO** (on a narrow screen, open the **SSO** tile and click **Disconnect SSO**). This works for services that still exist and for services that were deleted. While the SSO module is missing or switched off, the link is not shown: the person signs in with a password anyway, and the link applies again when the module returns.

- You need the permission **Update Users** and every permission the person has.
- If the service gave them roles, you choose whether to keep or remove them. Removing has the same conditions as when you delete a service.
- They get an email with a link to set a password; a disabled account gets none. Without email set up, set the password for them.
- While the service exists, they are signed out. After that, a sign-in with the service works again only if they link the account again.
- You can disconnect your own account only if email is set up.

## Sign Out Everywhere

**Logout** ends the session in Attraccess only. **Logout everywhere** also signs the person out at the sign-in service, which can then sign them out of other applications. This matters on shared computers: otherwise the next person can still use the service with somebody else's account.

**Logout everywhere** is greyed out if the person signed in with a password or the service is not set up for it: see [OIDC](user-management/sso-oidc.md#oidc-central-logout) and [SAML](user-management/sso-saml.md#saml-single-logout). After setting it up, people must sign in once more.

## Confirming Account Changes

When someone who uses SSO changes their email address or adds a passkey, they sign in at the service again to prove who they are. There is nothing to set up for this.

## See Also

- [Roles and Permissions](user-management/permissions.md)
- [Cookie settings that affect SSO](settings/security.md)
