# Single Sign-On (SSO)

<!-- llms-description: Overview of Single Sign-On with OIDC and SAML: prerequisites, providers, auto-discovery, permission mapping and account linking. -->

Attraccess supports Single Sign-On (SSO) via two protocols: **OpenID Connect (OIDC)** and **SAML**. This allows your users to log in with their existing organizational account.

## Prerequisites

- [HTTPS must be configured](installation/ssl-setup.md) (SSO providers require secure connections)
- SSO module must be included in your license
- **Manage System Configuration** permission

## Supported Protocols

| Protocol | Use Case                                | Example Providers                               |
| -------- | --------------------------------------- | ----------------------------------------------- |
| **OIDC** | Modern web applications                 | Authentik, Keycloak, Azure AD, Google Workspace |
| **SAML** | Enterprise and educational institutions | Authentik, Keycloak, Azure AD, Shibboleth       |

## Configuring Providers

1. Open **Settings** in the sidebar and select the **Single sign-on** section
2. Click **Add New Provider**
3. Select the type (OIDC or SAML)
4. Fill in the configuration

Detailed guides:

- [OIDC Setup](user-management/sso-oidc.md)
- [SAML Setup](user-management/sso-saml.md)

## Auto-Discovery

Attraccess offers auto-discovery for common OIDC providers:

- **Authentik** – Enter host and application name
- **Keycloak** – Enter host and realm
- **OpenID Configuration** – Enter the `.well-known/openid-configuration` URL

Discovery automatically fills in all URL fields (Issuer, Authorization, Token, UserInfo).

## Permission Mapping

SSO providers can automatically control user permissions. If your provider passes roles or groups, you can map them to the four Attraccess [system permissions](user-management/permissions.md).

Example: The OIDC role `attraccess_admin` is mapped to the **Manage Users** permission.

## Account Linking

If a user already has a local account and logs in via SSO for the first time, the existing account can be linked to the SSO provider. The user's email address and local password are requested for verification.

An existing account with the same email address is never linked automatically. This applies to every SSO login without a binding for that provider, for both OIDC and SAML, and whatever the existing account looks like. The user always has to confirm the link with the account's local password. The linking prompt allows 3 password attempts, and each linking request can be used only once; afterwards, or after 10 minutes, the user signs in with SSO again to get a new one. Repeated wrong passwords also count toward the normal account lockout. Each user can be linked to at most one SSO provider. OIDC email addresses that the identity provider marks as unverified (`email_verified=false`) are never used for linking; if such an address already belongs to an account, the login is rejected (see [OIDC](user-management/sso-oidc.md)).

## Confirming Account Changes

When an SSO user changes their email address or adds a passkey, Attraccess sends them to their provider for a fresh login and accepts only the identity their account is linked to. This uses the login and callback URLs you already registered; nothing has to be configured. It creates no session, account or link and does not change names or roles. See [Identity check for account changes](settings/security.md#identity-check-for-account-changes) for its limits.

## Multiple Providers

You can configure multiple SSO providers simultaneously. Users see buttons for each configured provider on the login page.

## See Also

- [OIDC Setup](user-management/sso-oidc.md)
- [SAML Setup](user-management/sso-saml.md)
- [Permissions](user-management/permissions.md)
- [SSL Setup](installation/ssl-setup.md)

## Local logout and central logout

**Logout** ends only the current Attraccess session. **Logout everywhere** also asks the SSO provider to end its session and propagate logout to other applications. The provider decides which applications participate. Cancelling a provider page or a failed exchange never restores the Attraccess session, and does not confirm sign-out from other applications.

Both actions are available in the account menu and on authenticated kiosk screens. Central logout is disabled with an explanation for local logins, sessions created before this feature, or providers without usable logout configuration. Sign in through SSO again after configuring central logout. Kiosk inactivity logout remains local.

Provider notifications end only matching SSO sessions. A session-specific notification preserves other devices, local sessions, API tokens, and other provider identities. A user-wide notification ends sessions for that provider identity only. Existing provisioning logout APIs retain their account-wide behavior.

The configured application URL determines public API callbacks. For a frontend on a separate host, enter its trusted public URL as the [separate frontend address](settings/overview.md#address-uploads-and-image-cache) under **Settings → General**; completed exchanges return to its root. Register the exact API URLs shown by the provider form. Client-supplied return destinations are not accepted.
