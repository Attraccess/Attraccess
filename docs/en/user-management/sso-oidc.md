# OIDC Setup

<!-- llms-description: Step by step connection of Authentik, Keycloak or another OpenID Connect service, with claims, role re-sync, central logout and help when sign-in fails. -->

This page connects Attraccess to a sign-in service that supports OpenID Connect (OIDC), for example Authentik, Keycloak or Microsoft Entra ID. What single sign-on does is explained in the [overview](user-management/sso-overview.md).

## Before You Start

- [HTTPS](installation/ssl-setup.md) is set up.
- You have the permission **Manage SSO** and your license includes the **SSO** module.
- You can create an application (a "client") at your sign-in service.

## Connect Your Service

```mermaid
flowchart LR
  accTitle: Order of the setup
  A["1. Create the client at your service"] --> B["2. Enter it in Attraccess"] --> C["3. Copy the callback URL back"] --> D["4. Test"]
```

### 1. Create the Client

Create an application or client for Attraccess at your service. Note the **client ID** and the **client secret**. If the service asks for a redirect URL now, enter a placeholder: you get the right one in step 3.

### 2. Enter It in Attraccess

1. Open **Settings** > **Single sign-on** and click **Add provider**.
2. Enter a **Name**. People see it on the button of the sign-in page.
3. Leave the type on **OIDC**. It cannot be changed later.
4. Fill in the addresses. With Authentik or Keycloak, click **Auto-Discovery**, choose the service, enter its host and the application name or realm, and click **Discover**. For other services, copy the addresses from their documentation (see [Addresses](#addresses)).
5. Enter **Client ID** and **Client Secret**.
6. Click **Save**.

![New provider with the menu Auto-Discovery open](../../_media/app/en/sso-discovery.webp)

### 3. Copy the Callback URL Back

1. Open the saved provider again.
2. Under **Setup instructions**, copy the **OIDC redirect URI (callback URL)**.
3. Enter it at your service as the redirect URL, exactly as shown.

For Authentik you can copy the **Authentik redirect URI regex** instead and turn on regex matching there.

### 4. Test

1. Sign out, or open a private browser window.
2. Click **Sign in with ...** on the sign-in page.
3. Sign in at your service. You come back to Attraccess signed in.

If the service confirms the address of a linked account with `email_verified=true`, Attraccess marks it as verified at the next sign-in; signing in with a passkey needs this.

Next, [give roles through groups](user-management/sso-overview.md#permission-mapping).

## If Something Does Not Work

| What you see                                 | What to do                                                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auto-discovery failed, "status 404"          | Host, application name or realm is wrong                                                                                                                                              |
| Auto-discovery failed, "status 5xx"          | Your sign-in service has a problem                                                                                                                                                    |
| Auto-discovery failed, TLS certificate       | The certificate of the service is expired or from a private authority. For a private one, make it known to the server with the environment variable `NODE_EXTRA_CA_CERTS` and restart |
| Auto-discovery failed without a clear reason | The server log shows the cause. A reverse proxy may hide it from the message                                                                                                          |
| The service complains about the redirect URL | It must match the callback URL exactly, without additions                                                                                                                             |
| Sign-in refused, email address not verified  | The service reports the address as unconfirmed (`email_verified=false`) and an account with it exists. Confirm the address at the service                                             |

## All Settings

### Addresses

| Field                             | What it is                                                                |
| --------------------------------- | ------------------------------------------------------------------------- |
| **Issuer**                        | The identity of the service, usually its base address                     |
| **Authorization URL**             | Where people sign in                                                      |
| **Token URL**                     | Where Attraccess exchanges the sign-in for a token                        |
| **User Info URL**                 | Where Attraccess reads name and email                                     |
| **End-session URL**, **JWKS URL** | Optional. If empty, Attraccess finds them through the issuer              |
| **Allowed signing algorithms**    | `RS256` unless your service uses another one                              |
| **Scopes**                        | Empty means `openid`, `email` and `profile`. Your own list replaces these |

### Names

A "claim" is one piece of information the service sends, for example `email`. Attraccess knows the usual names. Change them only if your service uses others. The first one that is present counts.

| Field                     | Used when empty                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| **Username claim paths**  | `preferred_username`, `email`, `sub`                                                       |
| **Email claim paths**     | `email`, `emails[0].value`, `upn`                                                          |
| **First name claim path** | `given_name`, `name.givenName`                                                             |
| **Last name claim path**  | `family_name`, `name.familyName`                                                           |
| **Role claim paths**      | `permissions`, `roles`, `groups`, `realm_access.roles`, `resource_access.<clientId>.roles` |

If the service sends no name, Attraccess keeps the stored one or shows the username.

> [!WARNING]
> Your own **Role claim paths** replace the defaults. Roles that came from a default path only are taken away at the next sign-in. Changing this field also needs the permission **Manage User Roles**.

### Groups with Keycloak

- Add a **Group Membership** mapper that writes `groups` into the ID token. The access token alone is not enough.
- Put everyone into one basic group. Keycloak sends no group list for people without groups, and Attraccess then keeps their old roles.

## Update Roles While People Are Signed In

Normally roles change only at the next sign-in. Somebody who loses their rights at your service today keeps them in Attraccess until then. To check more often:

1. Edit the provider and go to **Permission re-sync during sessions**.
2. Read the requirements shown there. Your service must issue refresh tokens; some need the scope `offline_access` for that.
3. Turn on **Re-sync permissions during sessions**.
4. Set the **Permission re-sync interval (minutes)**. The default is 60.
5. Click **Save**.

If the service refuses, for example because the person was disabled there, the Attraccess session ends. If the service cannot be reached, the session goes on and Attraccess tries again. After repeated failures, everyone with **Manage SSO** gets a [system alert](settings/system-alerts.md).

> [!NOTE]
> With Keycloak, set the session idle and maximum times longer than the interval. Otherwise active people are signed out.

## OIDC Central Logout

For [Logout everywhere](user-management/sso-overview.md#sign-out-everywhere), register these addresses at your service. Copy them from **Setup instructions**:

| Address                      | What it does                                                               |
| ---------------------------- | -------------------------------------------------------------------------- |
| **Post-logout redirect URI** | Where people land after signing out at the service                         |
| **Back-channel logout URI**  | The service tells Attraccess directly that someone signed out. Recommended |
| **Front-channel logout URI** | The same through the browser. Less reliable, because browsers may block it |

Such a message ends only the sessions of that person at this service. API tokens and other sessions stay.

If the Attraccess web page and its API run on different addresses, also enter the [separate frontend address](settings/overview.md#address-uploads-and-image-cache) under **Settings → General**.

## See Also

- [SSO overview](user-management/sso-overview.md)
- [SAML setup](user-management/sso-saml.md)
- [Roles and Permissions](user-management/permissions.md)
