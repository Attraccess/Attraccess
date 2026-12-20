# OIDC Setup

<!-- llms-description: How to create and configure an OpenID Connect SSO provider, including the callback URL and testing the login. -->

OpenID Connect (OIDC) is the recommended SSO protocol for most use cases.

## Prerequisites

- [HTTPS configured](installation/ssl-setup.md)
- An OIDC-capable identity provider (e.g. Authentik, Keycloak, Azure AD)
- **Manage System Configuration** permission

## Creating a Provider

1. Open **Settings** in the sidebar and select the **Single sign-on** section
2. Click **Add New Provider**
3. Select **OIDC** as the type
4. Enter a name for the provider

## Configuration

### Auto-Discovery

For Authentik, Keycloak or other OpenID-compatible providers, you can use auto-discovery:

- **Authentik**: Enter host and application name
- **Keycloak**: Enter host and realm
- **OpenID Configuration**: Enter the `.well-known/openid-configuration` URL

All URL fields are filled in automatically.

**If discovery fails**, Attraccess shows the reason in an "Auto-discovery failed" message:

- A message with a status shows what the provider answered. `answered with status 404` usually means the host, realm or application name is wrong. A 5xx status points to a problem on the provider.
- `TLS certificate of the discovery URL could not be verified` means the Attraccess API server could not verify the provider's certificate. The code in brackets names the reason, for example `CERT_HAS_EXPIRED` or `ERR_TLS_CERT_ALTNAME_INVALID`. If the provider uses a certificate from a private CA, add that CA to the server's trust store, for example with Node.js's `NODE_EXTRA_CA_CERTS` environment variable, and restart the API server.

Behind a reverse proxy (nginx, Traefik, Cloudflare, …) the proxy may replace the API's error response with its own "Bad Gateway" page, and the message then shows a general hint instead of the reason. Whenever discovery fails at the identity provider (it cannot be reached, answers with an error status, or sends an unreadable answer), the API log records the exact cause, for example a DNS failure, a refused connection, a timeout, a TLS error or the status code, as a warning. To see the reason in the message, let the proxy pass the API's error responses through: for nginx, leave `proxy_intercept_errors` off (the default) for the API location, so that an `error_page` does not replace them.

### Manual Configuration

| Field                 | Description            | Example                                              |
| --------------------- | ---------------------- | ---------------------------------------------------- |
| **Issuer**            | Provider's issuer URL  | `https://auth.example.com/application/o/attraccess/` |
| **Authorization URL** | Authorization endpoint | `https://auth.example.com/application/o/authorize/`  |
| **Token URL**         | Token endpoint         | `https://auth.example.com/application/o/token/`      |
| **UserInfo URL**      | User info endpoint     | `https://auth.example.com/application/o/userinfo/`   |
| **Client ID**         | Client identifier      | `attraccess`                                         |
| **Client Secret**     | Client secret          | (stored encrypted)                                   |

### Email Verification

If the identity provider sends `email_verified=false` (boolean or string), the email address is not used to match or link an existing account. A new account is created with an unverified email address. If that email address already belongs to another account, the login is rejected with `SSO_EMAIL_NOT_VERIFIED`. If the claim is absent, the email is trusted as before.

### Scopes

Optionally specify the OIDC scopes to request, one entry at a time. When the list is empty, `openid`, `email` and `profile` are requested. Configured scopes replace these defaults, so include `email` and `profile` if you still need them (e.g. `openid`, `email`, `profile`, `offline_access`); `openid` is always sent.

### Claim Paths

Attraccess needs to know which fields in the OIDC token contain the username and email address.

| Field                                | Default                          | Description                               |
| ------------------------------------ | -------------------------------- | ----------------------------------------- |
| **Username Claim Paths**             | `preferred_username, email, sub` | Ordered list of token fields for username |
| **Email Claim Paths**                | `email, emails[0].value, upn`    | Ordered list of token fields for email    |
| **First Name Claim Path** (optional) | `given_name`                     | Token field for the first name            |
| **Last Name Claim Path** (optional)  | `family_name`                    | Token field for the last name             |

Attraccess checks the paths in the specified order and uses the first match.

### Names

<a id="names"></a>

Attraccess reads the first and last name from `given_name` and `family_name` (profile, UserInfo and ID token claims) unless you set a **First Name Claim Path** or **Last Name Claim Path**. Names are set when the account is created and synchronised on every login: a changed claim updates the stored name, a missing or empty claim leaves it unchanged, and nothing is written when the names did not change. Because the identity provider manages them, the name fields of SSO users are read-only in Attraccess (the user and administrators cannot change them). If your provider releases no name claims, these users have no names and are shown by username; release `given_name`/`family_name` or configure the claim paths.

### Role Claim Paths

By default Attraccess reads roles from `permissions`, `roles`, `groups`, `realm_access.roles` and `resource_access.<clientId>.roles`. If your provider puts roles elsewhere, add the claim paths one by one (at most 20, up to 256 characters each, no commas) in **Role Claim Paths**. Changing this setting requires the `users.roles.manage` permission. Paths are looked up in the ID token claims at login; a claim that only the UserInfo response carries is not seen at login, only by the permission re-sync during sessions (see below).

> **Custom paths replace the defaults.** Once set, only the configured paths are read. If one of them is present in the token, roles that came only from a default location (for example `groups`) are removed at the next login. If none of the configured paths is present, existing roles are kept; if one is present but empty, this provider's SSO roles are removed. Clear the field to return to the defaults.

### Permission Mapping

Map OIDC roles to Attraccess permissions. For each permission, enter a comma-separated list of role names.

| Permission                      | Example Roles                    |
| ------------------------------- | -------------------------------- |
| **Manage Resources**            | `attraccess_resources, admin`    |
| **Manage System Configuration** | `attraccess_admin`               |
| **Manage Users**                | `attraccess_admin, user_manager` |
| **Manage Billing**              | `attraccess_billing`             |

> [!NOTE]
> Role names are normalized for comparison (lowercase, alphanumeric only). `CanManageUsers` and `canmanageusers` are identical.

### Keycloak Group Mappings

When using Keycloak groups for role mappings, configure a Group Membership mapper that includes the `groups` claim in the ID token or UserInfo response. Attraccess does not read role claims from the access token, so enabling the mapper only for the access token is insufficient.

Keycloak omits the `groups` claim for users with no group memberships. Attraccess preserves existing SSO-granted roles when no role or group claim is present, so removing a user's last mapped group does not revoke that role on their next login. Assign every SSO user a baseline group, such as `attraccess_users`, so the claim remains present and removal of a mapped group can be synchronized.

### Permission Re-Sync During Sessions

By default, SSO roles are only updated when a user signs in (or through the provisioning API). Re-sync is off for every provider until you turn it on. To keep long-lived sessions in line with the identity provider:

1. Edit the OIDC provider and go to the **Permission re-sync during sessions** section.
2. Read the identity provider requirements shown there (also listed below) and check your provider against them.
3. Turn on **Re-sync permissions during sessions** and set the **Permission re-sync interval (minutes)**: how many minutes pass between two role checks of a signed-in user. It starts at `60`; the maximum is `525600` (365 days).
4. Save the provider. The change applies within about 30 seconds, without a restart.

Once the re-sync interval has passed since a session's last role check, its next request uses the session's refresh token to fetch fresh claims from the token and UserInfo endpoints. The roles are then mapped exactly as at login. Turning the switch off stops re-sync for this provider.

Refreshing the session (`POST /api/auth/session/refresh`) also re-syncs, at most once per minute, even if the re-sync interval has not passed yet.

Re-sync follows the same rules as login. Roles are only changed when the role/group claims changed, and a wholly missing claim never removes roles. Each attempt is logged and counted in the `attraccess_auth_sso_permission_resync_total` metric. Role changes are recorded in the audit log as **SSO permissions synchronized**.

If the provider rejects the refresh token (`invalid_grant`, for example because the user was disabled or their provider session ended) or returns a different subject, the Attraccess session is ended and recorded as **SSO sessions revoked**. Network errors and provider outages keep the session and its current roles, and the next attempt (periodic or on session refresh) waits one minute. When re-sync of a provider keeps failing (3 failures over at least 10 minutes), the users who hold `system.sso.manage` receive a [system alert](settings/system-alerts.md) until a re-sync succeeds again.

> [!WARNING]
> Re-sync needs a refresh token. Sessions only get one when the provider issued it at login, the ID token could be verified (JWKS configured or discoverable), and the user signed in after upgrading to a version with this feature. Refresh tokens are stored encrypted for every such login, even while re-sync is off, so turning it on later needs no new sign-in. If re-sync is on but the provider issued no refresh token at login, Attraccess logs a warning and counts the login in `attraccess_auth_sso_refresh_token_missing_total`. With Keycloak, refresh tokens expire with the SSO session idle/max timeouts. Set those at least as long as the re-sync interval, or request the `offline_access` scope, so active users are not signed out. SAML providers are not re-synced during sessions. Use the provisioning API instead.

## Callback URL

Enter the following callback URL in your OIDC provider:

```
https://your-attraccess-url.com/api/auth/sso/OIDC/{provider-id}/callback
```

The provider ID is shown after creating the provider.

> [!IMPORTANT]
> The callback URL must match exactly — do not append query parameters. Attraccess uses the OIDC `state` parameter to track where users should be redirected after login. Make sure your identity provider passes the `state` parameter back unchanged during the callback.

## Testing

1. Log out
2. On the login page, a button for your SSO provider should appear
3. Click it and log in at your identity provider
4. You will be automatically redirected back to Attraccess

## See Also

- [SSO Overview](user-management/sso-overview.md)
- [SAML Setup](user-management/sso-saml.md)
- [Permissions](user-management/permissions.md)
- [System alerts](settings/system-alerts.md)

## OIDC central logout

Configure optional **End-session URL** and **JWKS URL**, or leave them empty to use discovery from the configured issuer. Discovered issuer identity must match exactly. Configure the allowed asymmetric signing algorithms; the default is `RS256`. Endpoints require HTTPS in production; HTTP loopback URLs are allowed in local development. Provider metadata requests have bounded time, size, redirects, and cache lifetime. Key URLs in incoming tokens are never trusted.

Register these URLs with the provider, replacing `API_ORIGIN` and `PROVIDER_ID` with the public API address and provider ID. The form shows the exact URLs from application settings:

| Provider setting         | URL                                                            |
| ------------------------ | -------------------------------------------------------------- |
| Post-logout redirect URI | `API_ORIGIN/api/auth/sso/OIDC/PROVIDER_ID/post-logout`         |
| Back-channel logout URI  | `API_ORIGIN/api/auth/sso/OIDC/PROVIDER_ID/backchannel-logout`  |
| Front-channel logout URI | `API_ORIGIN/api/auth/sso/OIDC/PROVIDER_ID/frontchannel-logout` |

**Logout everywhere** uses a verified ID-token hint when available and one-time server-side state. Configure the client's post-logout redirect URI exactly. Logout tokens sent by form-encoded POST must be signed, include matching issuer/audience, `iat`, `exp`, `jti`, the back-channel logout event, and `sub` or `sid`. They must not contain a nonce. Notifications must be issued within five minutes (`iat`) and must not be expired (`exp`), allowing 30 seconds of clock skew. The interval between issuance and expiry may exceed five minutes; a fresh token with a one-hour expiry is accepted. When both subject and session ID are supplied, both must match. Duplicate valid tokens succeed without ending newer sessions.

Front-channel notifications accept `iss` and `sid` together. Without them, only the matching current browser session can be ended; a cookieless notification then does nothing. Attraccess cookies use SameSite=Strict, and third-party cookie restrictions can prevent cookie-only notifications from working. Parameter-based notifications do not require cookies. Enable **back-channel logout** for reliable provider notifications. Only the minimal notification endpoint permits iframe embedding; application pages keep their existing frame policy.

Existing sessions without verified SSO correlation remain valid for local login/logout. If provider verification/discovery is unavailable for a legacy configuration, no untrusted ID-token correlation is recorded. Configure trusted JWKS metadata and sign in again to enable central logout.
