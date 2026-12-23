# Single Sign-On (SSO)

<!-- llms-description: How people sign in with their organization account through OIDC or SAML, how to map groups to roles, link existing accounts and sign out everywhere. -->

With single sign-on, people use the account they already have at your organization, for example at your university or company. They need no extra password for Attraccess, and you don't have to create accounts by hand.

It is worth it if your organization already has such a sign-in service. For a club or a small makerspace, [invitations](user-management/creating-users.md) are much less work.

![Sign-in page with a button for the organization account](../../_media/app/en/sso-login.webp)

## How It Works

```mermaid
sequenceDiagram
  accTitle: Signing in with single sign-on
  participant P as Person
  participant A as Attraccess
  participant S as Sign-in service
  P->>A: Clicks "Login with ..."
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
> If you [delete a service](user-management/sso-overview.md#delete-a-service), people can no longer sign in with it.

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
- Roles you gave by hand stay untouched.
- Upper and lower case and special characters make no difference: `Laser-Team` and `laserteam` are the same.

## Account Linking

Someone already has an Attraccess account and signs in with SSO for the first time using the same email address. Attraccess then asks for the **old Attraccess password** once, so that nobody can take over a foreign account.

1. Enter the password in the window **Account linking required**.
2. Click **Link account**.

Afterwards the person signs in with SSO only; the old password is removed.

- **No password yet?** Set one first with **Forgot password?** on the sign-in page.
- **Three wrong passwords or ten minutes over?** Sign in with SSO again to get a new window.
- An account can be linked to one service only.

## Delete a Service

1. Open **Settings** > **Single sign-on**.
2. Open the menu of the service and choose **Delete**.
3. If people got roles from it, choose what happens to them, then click **Delete**.

| Choice                   | What happens                                                              |
| ------------------------ | ------------------------------------------------------------------------- |
| **Keep as manual roles** | Nobody loses access. You can take the roles away by hand later.           |
| **Delete roles**         | People lose these roles at once. Roles they also have another way remain. |

- For **Delete roles** you also need the permission **Manage User Roles** and all permissions of these roles.
- The last administrator keeps the **Administrator** role, as a manual role.
- If two services gave someone the same role and you delete the first with its roles, the second gives it back at the next synchronisation.

## Sign Out Everywhere

**Logout** ends the session in Attraccess only. **Logout everywhere** also signs the person out at the sign-in service, which can then sign them out of other applications. This matters on shared computers: otherwise the next person can still use the service with somebody else's account.

**Logout everywhere** is greyed out if the person signed in with a password or the service is not set up for it: see [OIDC](user-management/sso-oidc.md#oidc-central-logout) and [SAML](user-management/sso-saml.md#saml-single-logout). After setting it up, people must sign in once more.

## Confirming Account Changes

When someone who uses SSO changes their email address or adds a passkey, they sign in at the service again to prove who they are. There is nothing to set up for this.

## See Also

- [Roles and Permissions](user-management/permissions.md)
- [Cookie settings that affect SSO](settings/security.md)
