# SAML Setup

<!-- llms-description: How to create and configure a SAML SSO provider, including service provider metadata and testing the login. -->

SAML (Security Assertion Markup Language) is commonly used in enterprise and educational environments.

## Prerequisites

- [HTTPS configured](installation/ssl-setup.md)
- A SAML-capable identity provider
- **Manage System Configuration** permission

Attraccess must be served over HTTPS, including local installations. A SAML sign-in is
bound to the browser that started it with a `__Host-saml-login` cookie (`Secure`,
`HttpOnly`, `SameSite=None`, valid for 10 minutes). Browsers keep `Secure` cookies
only on HTTPS pages (and `localhost`), so over plain HTTP SAML sign-in fails.

## How Sign-in Works

- **Sign-in must start in Attraccess**, with the provider button on the login page.
  Attraccess accepts an assertion only as the answer to a sign-in request this browser
  started, and only once. Sign-in started at the identity provider (IdP-initiated SSO,
  for example app tiles or "My Apps" portals) is rejected.
- **A pending sign-in expires after 10 minutes.** Starting a second SAML sign-in in the
  same browser cancels the first one; finish the sign-in in the newest tab.
- **The identity provider must return `RelayState` unchanged and answer with
  `InResponseTo`.** Standard SAML 2.0 identity providers do this for sign-in started by
  the service provider. Attraccess sends a random value as `RelayState`, not an address.
- After signing in, you return to the page where you started the sign-in.

> [!NOTE]
> If every SAML sign-in fails right after returning from the identity provider (the API
> logs `Rejected SAML response: …`), check that the identity provider puts
> `InResponseTo` into the signed assertion (`SubjectConfirmationData`) or signs the whole
> response. An `InResponseTo` that is only on an unsigned response is not accepted.

## Creating a Provider

1. Open **Settings** in the sidebar and select the **Single sign-on** section
2. Click **Add New Provider**
3. Select **SAML** as the type
4. Enter a name for the provider

## Configuration

| Field           | Description                                                 |
| --------------- | ----------------------------------------------------------- |
| **Entry Point** | SSO URL of the identity provider                            |
| **Issuer**      | Service provider identifier (your Attraccess URL)           |
| **Certificate** | Identity provider's signing certificate (X.509, PEM format) |

### Signing Options

| Option                        | Default | Description                       |
| ----------------------------- | ------- | --------------------------------- |
| **Sign Request**              | Off     | Sign AuthnRequest to the IdP      |
| **Want Assertions Signed**    | On      | IdP must sign assertions          |
| **Want AuthnResponse Signed** | On      | IdP must sign the entire response |
| **Force Authentication**      | Off     | Re-authenticate on every login    |

> [!NOTE]
> If **Sign Request** is enabled, you must also provide an SP signing certificate and private key.

### Email Attribute

Specify the SAML attribute names that contain the email address. Multiple values are possible (one per line).

Common attribute names:

- `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress`
- `email`
- `mail`

### Provisioning Secret

Optionally set a provisioning secret. This allows your identity provider to manage users and permissions in Attraccess via the provisioning API.

### Name Attributes

Optionally set a **First Name Claim Path** and **Last Name Claim Path** with the SAML attribute names for first and last name. Without them Attraccess reads `givenName` / `surname` and the claim URIs `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname` and `http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname`. Names are set at account creation and synchronised on every login; a missing or empty attribute leaves the stored name unchanged. The names of SSO users are read-only in Attraccess.

### Role Attribute Keys

By default Attraccess reads roles from the attributes `roles`, `role`, `groups`, `group`, `memberof` and the Microsoft/ADFS claim URIs `http://schemas.microsoft.com/ws/2008/06/identity/claims/groups`, `http://schemas.microsoft.com/ws/2008/06/identity/claims/role` and `http://schemas.xmlsoap.org/claims/group`. To read other attributes, add them one by one in **Role Attribute Keys** (at most 20, up to 256 characters each, no commas; matched case-insensitively). Changing this setting requires the `users.roles.manage` permission.

> **Custom keys replace the defaults.** Once set, only the configured attributes are read. If one of them is present in the assertion, roles that came only from a default attribute (for example `groups`) are removed at the next login. If none is present, existing roles are kept; if one is present but empty, this provider's SSO roles are removed. Clear the field to return to the defaults.

### Permission Mapping

As with [OIDC](user-management/sso-oidc.md), you can map SAML roles to Attraccess permissions.

### Account Binding

SAML identities are bound per provider: a user is identified by the combination of SAML provider and NameID. The same NameID from a different SAML provider never signs in to that user's account. Configure your identity provider to send a persistent NameID: a transient NameID changes on every login, so the user would not be recognised again.

If the email address of a SAML login belongs to an existing account that is not bound to this provider, the user first has to confirm the [account linking](user-management/sso-overview.md#account-linking) with the account's local password. This also applies to accounts created by SAML in an earlier version that the upgrade could not bind. Linking removes the local password, so afterwards the user can sign in through SSO only.

- An account can be linked to only one SSO provider. If the account is already bound to another provider, the linking prompt is shown, but confirming it fails (`SSO_ALREADY_LINKED`).
- Accounts without a local password (for example accounts created by SAML in an earlier version) cannot confirm the linking. As long as the account is not bound to any SSO provider, the user can set a password with the "forgot password" function, or an administrator can set one.

> [!WARNING]
> **Upgrade note:** On upgrade, existing SAML users are bound to their provider automatically: by their previous SAML sessions or, if only one SAML provider exists, to that provider. Users that cannot be assigned unambiguously (for example several SAML providers and no session history) are not bound and get the account-linking prompt on their next SAML login, which needs a local password (see above). Accounts that an earlier version wrongly bound to an OIDC provider are converted only when that is provable; otherwise they get the linking prompt on their SAML login, but confirming it fails with `SSO_ALREADY_LINKED`. Their binding currently has to be corrected by an administrator directly in the database.

## Service Provider Metadata

Configure your SAML identity provider with these values:

| Field                  | Value                                                           |
| ---------------------- | --------------------------------------------------------------- |
| **ACS URL (Callback)** | `https://your-url.com/api/auth/sso/SAML/{provider-id}/callback` |
| **Entity ID / Issuer** | Your Attraccess URL                                             |
| **Binding**            | HTTP-POST                                                       |

## Testing

Start the test from Attraccess: signing in from the identity provider's portal is rejected.

1. Log out
2. Click the SAML provider button on the login page
3. Authenticate at the identity provider
4. You will be automatically redirected back to Attraccess

## See Also

- [SSO Overview](user-management/sso-overview.md)
- [OIDC Setup](user-management/sso-oidc.md)
- [Permissions](user-management/permissions.md)

## SAML Single Logout

Set the **Identity Provider entity ID** separately from the existing **Service Provider issuer**. Configure the IdP **logout URL**, IdP signing certificate, and Attraccess signing certificate/private key. The private key is stored encrypted. Every logout exchange requires a signature, even when login assertion/request signing options are disabled.

Register `API_ORIGIN/api/auth/sso/SAML/PROVIDER_ID/slo` as the SP SingleLogoutService URL for **HTTP-Redirect** and **HTTP-POST**. Use the exact API URL shown by the provider form. Trust the Attraccess signing certificate at the IdP. Attraccess sends signed Redirect requests/responses and accepts signed Redirect and POST messages. SOAP and Artifact bindings are not supported.

**Logout everywhere** sends the original NameID, its format and qualifiers, and all captured SessionIndex values. A new SSO login is required for older sessions. Without signing material or usable session correlation, central logout remains disabled and local logout still works.

Incoming requests must match the IdP issuer, destination and fresh timestamps. They revoke matching NameID identities, including qualifiers, limited by any supplied SessionIndex values. With no SessionIndex, all sessions for that provider identity are ended. Responses must match an outstanding, unexpired request and are consumed once. Replayed requests, unsigned messages, invalid signatures and mismatched destinations are rejected. Partial or failed provider logout is reported without restoring the local session or claiming that other applications were logged out.
