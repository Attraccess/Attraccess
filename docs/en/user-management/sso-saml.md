# SAML Setup

<!-- llms-description: Step by step connection of a SAML 2.0 sign-in service, with attributes, signatures, single logout and help when sign-in fails. -->

This page connects Attraccess to a sign-in service that supports SAML 2.0, for example Shibboleth or ADFS. If your service also offers OIDC, use [that](user-management/sso-oidc.md): it is easier.

## Before You Start

- [HTTPS](installation/ssl-setup.md) is set up, also for tests. Without it, sign-in with SAML fails.
- You have the permission **Manage SSO** and your license includes the **SSO** module.
- You can register an application (a "service provider") at your sign-in service.

## Connect Your Service

```mermaid
flowchart LR
  accTitle: Order of the setup
  A["1. Enter the service in Attraccess"] --> B["2. Register Attraccess at the service"] --> C["3. Test"]
```

### 1. Enter the Service in Attraccess

1. Open **Settings** > **Single sign-on** and click **Add provider**.
2. Enter a **Name**. People see it on the button of the sign-in page.
3. Choose the type **SAML**. It cannot be changed later.
4. Fill in these fields:

   | Field                           | What to enter                                                             |
   | ------------------------------- | ------------------------------------------------------------------------- |
   | **Entry Point**                 | The sign-in address of your service                                       |
   | **Issuer**                      | A name for Attraccess at your service, usually your Attraccess address    |
   | **Certificate**                 | The signing certificate of your service, without the BEGIN and END lines  |
   | **Identity Provider entity ID** | The name of your service. Needed for [Single Logout](#saml-single-logout) |

5. Click **Save**.

### 2. Register Attraccess at the Service

Open the saved provider again and copy the addresses under **Setup instructions**.

| Setting at your service | Value                                                                 |
| ----------------------- | --------------------------------------------------------------------- |
| ACS URL                 | `https://your-address/api/auth/sso/SAML/<number>/callback`, HTTP-POST |
| Entity ID / audience    | The same text as in the field **Issuer**                              |
| NameID                  | A persistent one, which stays the same for each person                |
| Attributes              | Email address, and if possible first name, last name and groups       |

### 3. Test

1. Sign out, or open a private browser window.
2. Click **Sign in with ...** on the sign-in page. Always start in Attraccess: starting from an app tile of your service is refused.
3. Sign in at your service. You come back to Attraccess signed in.

Next, [give roles through groups](user-management/sso-overview.md#permission-mapping).

## If Something Does Not Work

| What you see                                  | What to do                                                                                                                                                                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every sign-in fails right after coming back   | Look for `Rejected SAML response` in the server log. Common causes: wrong certificate, no HTTPS, or the service does not sign the whole answer. It must return `RelayState` unchanged and put `InResponseTo` into the signed part |
| Sign-in fails after a long break              | A started sign-in is valid for 10 minutes. Start again                                                                                                                                                                            |
| Sign-in fails with two open tabs              | Only the newest one counts                                                                                                                                                                                                        |
| Attraccess asks for a password                | An account with this email address exists already: see [Account linking](user-management/sso-overview.md#account-linking)                                                                                                         |
| People are not recognized at the next sign-in | The service sends a changing (transient) NameID. Switch it to persistent                                                                                                                                                          |

## All Settings

### Attributes

Attraccess knows the usual attribute names. Fill these fields in only if your service uses others.

| Field                                                     | Used when empty                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Email attribute keys**                                  | `email`, `mail` and the standard names. They are also checked after your own                               |
| **First name attribute key**, **Last name attribute key** | `givenName`, `surname` and the standard names                                                              |
| **Role attribute keys**                                   | `roles`, `role`, `groups`, `group`, `memberof` and the Microsoft names                                     |
| **Audience (optional)**                                   | The **Issuer**. Fill it in only if your service expects another audience; empty it to use the issuer again |

> [!WARNING]
> Your own **Role attribute keys** replace the defaults. Roles that came from a default attribute only are taken away at the next sign-in. Changing this field also needs the permission **Manage User Roles**.

### Signatures

| Switch                        | Default | Meaning                                                                                                                                                         |
| ----------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Require signed responses**  | On      | The service must sign its whole answer                                                                                                                          |
| **Require signed assertions** | Off     | The service must also sign the part with the personal data                                                                                                      |
| **Sign AuthnRequests**        | Off     | Attraccess signs its sign-in requests. Needs a **Service Provider certificate** and **private key**. Always on while an **Identity Provider logout URL** is set |
| **Force re-authentication**   | Off     | People must enter their password at the service every time                                                                                                      |

Turn **Sign AuthnRequests** on if your service only accepts signed requests. A stored certificate and key alone do not make Attraccess sign them.

### Provisioning Secret

With a **SAML provisioning secret**, your service can sign out or delete people and change their permissions through the [API](developer/api-reference.md). Leave it empty if you do not use that.

Roles are updated at sign-in only. Checking them during a session is possible with [OIDC](user-management/sso-oidc.md#update-roles-while-people-are-signed-in).

## SAML Single Logout

For [Logout everywhere](user-management/sso-overview.md#sign-out-everywhere):

1. Fill in **Identity Provider entity ID** and **Identity Provider logout URL**.
2. Enter a **Service Provider certificate** and **Service Provider private key**. All logout messages must be signed, so Attraccess then also signs its sign-in requests.
3. Save, and copy the **Single Logout Service URL** from **Setup instructions**.
4. Register this address at your service for HTTP-Redirect and HTTP-POST, and let the service trust your certificate.

People who are already signed in must sign in once more before **Logout everywhere** works. The methods SOAP and Artifact are not supported.

## See Also

- [SSO overview](user-management/sso-overview.md)
- [OIDC setup](user-management/sso-oidc.md)
- [Roles and Permissions](user-management/permissions.md)
