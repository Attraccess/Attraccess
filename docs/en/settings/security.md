# Security Settings

<!-- llms-description: Security settings for session cookies and authentication, including SameSite, session configuration, the main secret, rate limiting, trusted proxies, approved websites and the network restriction. -->

Attraccess provides several security-related settings for session cookies and authentication. These settings affect how users stay logged in and how the application handles cross-site requests.

## Cookie SameSite Setting

The **Cookie SameSite** setting controls when the browser sends session cookies along with requests. This is important for security and for SSO compatibility.

| Value             | Description                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| **lax** (default) | Cookies are sent with same-site requests and top-level navigations. This is the recommended default. |
| **strict**        | Cookies are only sent with same-site requests. More secure, but **breaks SSO login**.                |
| **none**          | Cookies are sent with all requests, including cross-site. **Requires HTTPS.**                        |

> [!WARNING]
> Setting Cookie SameSite to **strict** will break SSO (OIDC and SAML) login. When a user is redirected back from the identity provider, the browser does not send the session cookie because the redirect is a cross-site navigation. The login will fail.

> [!WARNING]
> Setting Cookie SameSite to **none** requires HTTPS. If your Attraccess instance uses HTTP, the setting automatically falls back to **lax** and a warning is logged. See [SSL Setup](installation/ssl-setup.md) for configuring HTTPS.

### Recommended Configuration

| Scenario                             | Recommended SameSite Value |
| ------------------------------------ | -------------------------- |
| No SSO, HTTP or HTTPS                | `lax` (default)            |
| SSO (OIDC/SAML), HTTPS               | `lax` (default)            |
| Maximum cookie security, no SSO      | `strict`                   |
| Cross-site embedding required, HTTPS | `none`                     |

## Session Configuration

Under **Settings → Security** you set how long a browser keeps the sign-in cookie (**Sign-in cookie lifetime (days)**): 7 days by default, from 5 minutes (0.004 days) to 400 days. A change applies to new sign-ins, without a restart.

## Main secret

Attraccess creates one random secret on its first start, the **main secret**. All other keys are derived from it: the key that encrypts stored credentials, the keys for tokens and sign-in cookies, and one key of its own for every plugin. You do not have to choose, enter or remember it.

It is the file `main-secret` in the folder `secrets` of the storage directory (`/app/storage/secrets/` in the Docker image), readable only by Attraccess. `MAIN_SECRET_DIR` moves the folder, see [Environment Variables](installation/environment-variables.md#storage). The database holds only a check value that says which main secret it belongs to; the secret cannot be read from it.

What is encrypted with it: license keys, SSO provider secrets, two-factor secrets, MQTT, email and payment credentials, the login data of [HTTP devices](devices/http-devices.md#what-is-kept-secret), the secrets of plugins, the keys of [Attractap cards](attractap/rfid-cards.md) and the private keys for [reader pairing](attractap/pairing.md#backup) and [reader firmware](attractap/reader-security.md#back-up).

> [!WARNING]
> **Back up the storage directory together with the database.** Without the main secret Attraccess does not start on an existing database, and none of the values above can be read: enrolled cards can neither be used nor reset by Attraccess, readers have to be paired again and all credentials entered again. See [Backup & Restore](installation/backup-restore.md).

To see the main secret, for example to keep a copy in a password manager:

```bash
docker compose exec attraccess node /app/dist/apps/api/scripts/main-secret.mjs show
```

From a source installation, in the repository root: `node apps/api/scripts/main-secret.mjs show`. Whoever knows the main secret and has a copy of the database can read everything stored in it, so treat it like a password.

### Changing the main secret

You only need this when somebody may have seen the secret. All stored values are encrypted again in one transaction; paired readers and enrolled cards keep working.

1. Stop every Attraccess instance and back up the database **and** the storage directory (see [Backup & Restore](installation/backup-restore.md)). With Docker Compose: `docker compose stop attraccess`.
2. Check that every stored value can be read. This changes nothing:

   ```bash
   docker compose run --rm --no-deps attraccess \
     node /app/dist/apps/api/scripts/main-secret.mjs change --dry-run
   ```

3. Run the same command without `--dry-run`. Attraccess creates the new secret itself.
4. Start Attraccess (`docker compose up -d`) and make a new backup of the database and the storage directory.

From a source installation, run `pnpm nx run api:main-secret -- change --dry-run` in the repository root, with the same `DATABASE_URL`, `STORAGE_ROOT` and `PLUGIN_DIR` as the API, then the same command without `--dry-run`. On a balena device, see [Changing the main secret](installation/balena-setup.md#changing-the-main-secret).

The command refuses to run while Attraccess is running on the database. If it is interrupted, the next start of Attraccess finishes the change. The replaced secret stays in `secrets/previous-secrets.json`, so that older database backups can still be restored.

> [!NOTE]
> Afterwards everyone has to sign in again. API tokens, connected MCP clients and two-factor recovery codes have to be created again.

## UID-only cards

The switch **Allow UID-only cards (insecure)** under **Settings -> RFID card enrollment** is off by default. It lets cheap cards without encryption be used, which can be copied with cheap tools; see [UID-only cards](attractap/rfid-cards.md#uid-only-cards-insecure). Keys of Attractap cards are created and checked by the server only; tapping a card never exposes its key to a reader. (Enrolling and resetting cards is the exception, see [RFID Cards](attractap/rfid-cards.md#which-readers-may-enroll-and-reset-cards).)

## Best Practices

- Always use **HTTPS** in production. See [SSL Setup](installation/ssl-setup.md).
- Keep the default **lax** Cookie SameSite setting unless you have a specific reason to change it.
- Back up the storage directory with the [main secret](#main-secret) together with the database, and protect these backups.
- Adjust the age of the sign-in cookie to your security requirements. Shorter durations are more secure but require users to log in more frequently.

## Auth Rate Limiting and Account Lockout

Failed authentication attempts on login, registration, password reset, verification email resend, changing the email address of an unverified account, SSO account linking, and SSO provisioning endpoints are throttled per IP. Repeated login failures, wrong SSO account-link passwords, wrong passwords when changing an unverified email address, and wrong passwords or authenticator codes when a signed-in user [confirms who they are](#identity-check-for-account-changes) additionally lock the affected account. Settings are admin-tunable from **Settings -> Auth rate limiting**.

| Setting                  | Default | Description                                                                   |
| ------------------------ | ------- | ----------------------------------------------------------------------------- |
| `maxAttempts`            | `5`     | Failed attempts allowed inside the window before throttle / lockout kicks in. |
| `windowSeconds`          | `900`   | Sliding window for counting failures.                                         |
| `lockoutDurationSeconds` | `900`   | Base lockout duration.                                                        |
| `exponentialBackoff`     | `false` | When `true`, lockouts grow by `backoffMultiplier` on each repeat.             |
| `backoffMultiplier`      | `2`     | Multiplier applied to lockout duration on each repeat lockout.                |

Rate limit triggers:

- **`429 Too Many Requests`** with a `Retry-After` header is returned when an IP exceeds the threshold.
- **`423 Locked`** with a `Retry-After` header is returned for a locked account on subsequent login, SSO account-link and identity-check attempts.

A successful login, a successful SSO account link, or an admin unlock clears the lockout. Admin unlock is available via the user management UI.

### Limits on requests that send email

Some requests make Attraccess send an email, for example **Forgot password**. These have their own limits, so nobody can flood a mailbox. They count **every** request, also successful ones, and they are fixed: the settings above do not change them.

| Requests                                                                                              | Limit                         | Counted per                     |
| ----------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------- |
| Password reset, resend verification email, change the address of an unverified account (all together) | 30 in 15 minutes              | client IP (IPv6: `/64` network) |
| Registration                                                                                          | 60 per hour                   | client IP (IPv6: `/64` network) |
| Change the own email address, request the account deletion email (both together)                      | 10 per hour                   | signed-in user                  |
| Password reset emails                                                                                 | 5 per hour and 10 in 24 hours | receiving mailbox               |
| Verification emails                                                                                   | 5 per hour and 10 in 24 hours | receiving mailbox               |
| Project invitations, sent or resent                                                                   | 20 per hour, and 5 per hour   | inviting user, and invited user |

- **Over a sender or project invitation limit** the answer is `429 Too Many Requests` with a `Retry-After` header.
- **Over a mailbox limit**, password reset and resend still give their usual answer, but no email is sent and the newest link stays valid. Registration and changing an email address answer `429` and change nothing. The server log gets a warning without the address.
- Only emails that were really sent count towards a mailbox. Using a reset or verification link starts the count of that mailbox again.
- Users with the permission `users.update` are exempt from the mailbox limit when they change email addresses. Inviting users as an administrator is not limited.
- Requests refused by these limits write no [`AuthAudit` line](#auth-audit-log-format), so fail2ban does not count them.
- The counters live in the memory of the API process. They reset on a restart, and several API instances count separately.

Password reset and resend give everyone the same answer, whether or not an account exists, and answer before the email is sent. If sending fails, the person asking does not see it: check the server log and the [email settings](setup/smtp-email.md). Users who sign in through SSO get no reset email.

> [!IMPORTANT]
> Behind a reverse proxy, set the trusted proxies (see below). Without them all visitors share one client IP, and so one limit: for example 60 registrations per hour for everyone together.

### Identity check for account changes

A signed-in user has to prove who they are again before these changes to their own account:

| Change                | Accepted proof                                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------------- |
| Password              | Always the current password, plus the authenticator code if two-factor authentication is enabled                |
| Email address         | Current password (plus authenticator code), one of the user's passkeys, or a new sign-in at the linked provider |
| Registering a passkey | The same as for the email address                                                                               |

- Changing the password ends every other session of the user. A reset by link or by an administrator ends all of them. API tokens and MCP grants stay valid. A live update stream that is already open runs until it disconnects.
- For SSO users, Attraccess asks the provider for a fresh login (`prompt=login` for OIDC, `ForceAuthn` for SAML). **The provider decides whether it really shows its login screen.** If it skips it, the check only proves that the browser is still signed in there. Configure your provider to respect these requests.
- If the linked provider was deleted or SSO is no longer licensed, the user confirms with a passkey. Without one, the change is allowed without a check, because nothing is left to check against.
- Failed checks are recorded in the [audit log](settings/audit-log.md#account-and-two-factor-policy-changes).

### SSO account linking and provisioning

- **SSO account linking** (the password prompt that appears when an SSO sign-in matches an existing local account) is throttled per IP and target account. Wrong passwords count toward the same account lockout as failed logins, so switching between the two cannot gain extra guesses. A successful link clears the counters.
- **Link tokens are single-use.** A link token stops working after a successful link and after 3 wrong passwords; the user then has to sign in with SSO again.
- **SSO provisioning endpoints** (IdP-initiated logout, user deletion and permission updates) are throttled per IP and provider. Only a missing or wrong provisioning secret counts as a failure. Errors such as an unknown user do not, so a normal IdP is never locked out by them. An IdP configured with a wrong secret receives `429` with a `Retry-After` header instead of `401` after `maxAttempts` failures. Cloud identity providers often send these requests from shared outbound IPs; the throttle then applies to that shared IP for this provider.

### Reverse proxies and the real client IP

Per-IP throttling only works if Attraccess sees the **real client IP**. When it runs behind a reverse proxy (nginx, Traefik, Caddy, a CDN, or the bundled Docker stack), the connection arrives from the proxy, so without configuration every request looks like it comes from the proxy IP. One abusive client would then rate-limit everyone, and the audit log shows the proxy IP for all users.

Enter the **trusted proxies** under **Settings → Security**: usually the number of trusted proxy hops between the client and Attraccess. The client IP is then taken from the `X-Forwarded-For` header added by your proxy. A change applies without a restart, on other API instances within about a minute.

| Deployment                                 | Trusted proxies                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| No reverse proxy (direct)                  | empty (default)                                                               |
| Single reverse proxy (nginx/Traefik/Caddy) | `1`                                                                           |
| CDN in front of a reverse proxy            | `2`                                                                           |
| Specific trusted proxies only              | comma-separated IPs/CIDRs, e.g. `10.0.0.0/8, 172.16.0.0/12`, or `uniquelocal` |

> [!WARNING]
> **Trust only as many hops as actually exist in your deployment.** If you trust more hops than your real proxy chain has, or enter `true` (trust every proxy), clients can forge `X-Forwarded-For` to rotate their apparent IP and evade rate limiting entirely, and appear to be inside an [allowed network](#network-restriction). While the field is empty, Attraccess trusts no forwarding headers (safe default).

The same client IP is used for the limits on [Attractap reader pairing](attractap/pairing.md) requests (per address) and on connections and registrations of [Companion PCs](devices/companion.md). Also make sure the proxy passes the `Sec-WebSocket-Protocol` header, which readers use to select their encrypted connection.

## Network restriction

The **network restriction** allows selected resource actions only from your local network. It is off by default and is configured under **Settings → Security → Network restriction**. Changes apply right away on the instance you save them on; other instances behind the same database pick them up within about a minute (the settings cache).

When it is on, Attraccess decides for every HTTP request whether the caller comes from an **allowed network**. For callers outside it, the actions below are refused with HTTP `403` and the error code `NETWORK_RESTRICTED`, unless one of the caller's roles allows the action from outside. This applies to browser sessions, API tokens and MCP tool calls alike.

| Action                                             | What it covers                                                                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start session                                      | Start a usage session, or [change the project of a running one](resources/usage-tracking.md#changing-the-project-of-a-running-session) (web and API) |
| Take over session                                  | Start a session with takeover                                                                                                                        |
| End session                                        | End a session (your own or another user's)                                                                                                           |
| Open door / Unlock door / Unlatch door / Lock door | The door controls of a resource                                                                                                                      |
| Request supervision                                | Request a supervised start                                                                                                                           |
| Approve supervision                                | Approve a supervised start request (rejecting is never restricted)                                                                                   |

A supervised request that takes over another user's session needs both **Request supervision** and **Take over session**. On an access-only door, an unlock sent through the API opens the door, so it needs **Open door**.

### Settings

| Setting                                   | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Restrict actions to the local network** | Off by default. While it is off, nothing changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Allowed networks**                      | One removable tag per IP address or CIDR range, IPv4 and IPv6, for example `10.0.0.0/8`, `192.168.0.0/16`, `fc00::/7`. Type an entry and press **Add** (or Enter). Several entries separated by commas, semicolons or spaces can be pasted at once. An invalid value is named next to the field and nothing from that input is added; an entry already in the list, in any spelling (`10.0.0.1/8` is `10.0.0.0/8`), is skipped. The list holds at most 200 entries, and the server also rejects and names an invalid entry on save. Text still in the field when you leave it is added, or named if it is not valid. Below the list, quick-add buttons offer the /24 (IPv4) or /64 (IPv6) network of your own connection and your address, the networks of the server's own interfaces, the private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`) and loopback and link-local; a suggestion the list already holds, or that lies within a broader entry, is hidden. Check a suggested network before you add it: a public subnet of the server, or the network of a reverse proxy, makes every caller in it count as local. Switching the restriction on with an empty list fills in the private ranges plus loopback and link-local (`127.0.0.0/8`, `::1/128`, `169.254.0.0/16`, `fe80::/10`); you can remove them before saving. The list must not be empty while the restriction is on. IPv4-mapped IPv6 addresses (`::ffff:10.0.0.5`) are matched as IPv4. |
| **Address source**                        | Where the caller's address comes from, see below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Allowed from outside, per role**        | A table with one row per role and one column per action. A checked box lets the members of that role do the action from outside the allowed network. A user may do an action if **any** of their roles allows it. New roles allow nothing from outside, and administrators are **not** exempt: tick their row as well if they should keep access. The table stays editable while the restriction is off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

The card shows the address Attraccess detects for you and whether it is inside the allowed networks with the saved settings. Check it before you switch the restriction on. Like the other security settings, the card is saved and discarded through the shared bar at the bottom of the page.

### Address source

| Source                       | Behaviour                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Client address** (default) | The address Attraccess resolves for the request. Behind a reverse proxy set the trusted proxies (see [Reverse proxies and the real client IP](#reverse-proxies-and-the-real-client-ip)); without it, every request looks like it comes from the proxy, which is usually a private address, so everyone would count as local. `X-Forwarded-For` is ignored while no proxy is trusted. |
| **Request header**           | The address is read from a header, by default `X-Real-Ip`, which Traefik sets. If the header holds a comma-separated list, the **last** entry counts, the one your nearest proxy wrote. If the header is missing, empty or not an IP address, the caller counts as **outside**.                                                                                                      |

> [!WARNING]
> **Header mode is only safe if Attraccess can be reached only through the proxy that overwrites the header.** If a client can reach Attraccess directly, or the proxy passes a header it received from the client on unchanged, the client can send `X-Real-Ip: 192.168.1.10` and appear to be local. Use **Client address** with the trusted proxies unless you control the network path.

### Example: Traefik

Either let Attraccess read the client address from the proxy, or read the header Traefik sets:

| Setup                        | Attraccess                                                                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Client address (recommended) | Set the trusted proxies to `1` and choose **Client address**.                                                                |
| Request header               | Choose **Request header** with the header name `X-Real-Ip`, and make sure nothing but Traefik can reach the Attraccess port. |

Add your LAN and VPN ranges to **Allowed networks**, for example `192.168.0.0/16`, and then switch the restriction on. Behind Traefik on the same Docker host the proxy itself connects from a private address; that is why the address source matters.

### What is never restricted

Physical readers (Attractap), plugin readers and device integrations, flows and other automations, and reservations start and end sessions as before, whatever the restriction says. Everything else, such as viewing resources, user management and settings, stays reachable from anywhere, so an administrator can always correct the configuration.

A blocked attempt is written to the server log at `warn` level (user, action, resource and detected address). It is not an audit log event. Changes to the network restriction settings and to the role table are audited like other settings changes.

## Approved websites

Only approved websites may use a signed-in browser session. Other websites cannot read API responses, and their data-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) are refused with `403`. This also applies to websites under the same parent domain, for example `help.customer.com` next to `attraccess.customer.com`.

These addresses are approved automatically:

- the address Attraccess is served from (the scheme and `Host` of the request; behind a proxy see the warning below)
- the application URL and the public internet URL from **Settings** (a change applies immediately on the instance where it is saved, and within 60 seconds on other instances)
- the separate frontend address from **Settings → General**, if you entered one

You can approve more websites under **Settings → Security**, as exact origins: scheme, host and optional port, no wildcards, no paths, e.g. `https://portal.example.com`.

The literal origin `null` is never approved. Refused requests are logged as a warning by `CrossSiteWriteGuard`, without cookie or token values:

```text
Refused POST /api/auth/session/local: origin_not_approved (origin=https://attraccess.example.com, served-as=http://attraccess.example.com, sec-fetch-site=same-origin). To approve a website, set it as the application URL (Settings → General) or add it to the approved websites (Settings → Security); behind a reverse proxy, set the trusted proxies there.
```

The reason is `origin_not_approved`, `cross_site_request` (no `Origin`, but the browser marked the request as cross-site) or `cookie_without_origin` (a session cookie without an `Origin`). `served-as` is the address Attraccess thinks it was opened at. If it differs from `origin` only by `http`/`https`, see the reverse proxy warning below.

Not affected:

- requests with an `Authorization: Bearer <token>` header (session or API token). Other schemes, such as `Basic` added by a proxy, do not count.
- sign-in with plain `curl` and no browser headers
- the routes other systems call on purpose: SAML assertion and logout, OIDC back-channel logout, SSO provisioning and the SumUp callback. They authenticate the caller themselves.

> [!NOTE]
> Writes that carry only an `x-api-key` header are still checked. A website calling with an API key from the browser must be one of the approved websites, or use a bearer token instead.

> [!NOTE]
> **Scripts that use the browser cookie** must send an approved `Origin` header on writes. Prefer a bearer token (for example an API token) instead.

> [!WARNING]
> **Reverse proxies:** if your proxy rewrites the host name, or terminates TLS (the browser uses `https`, Attraccess sees `http`), every write from the browser is refused with `403`, including sign-in, unless Attraccess knows the public address:
>
> - set the **Application URL** under **Settings → General** to the public address, e.g. `https://attraccess.example.com`, and
> - set the [trusted proxies](#reverse-proxies-and-the-real-client-ip) and make sure the proxy sends `X-Forwarded-Proto`, plus `X-Forwarded-Host` if it rewrites the host name (nginx does not send `X-Forwarded-Host` by default).
>
> The first-time setup also works through a proxy that only terminates TLS: while no user exists, Attraccess accepts its own host name with `http` and `https`. The address you save there is approved from then on.

### Locked out after a change of address

If the address of Attraccess changes before you entered the new one in Settings, the browser can no longer sign in at the new address. Sign in at the old address and change the **Application URL**. If the old address is gone, change it from a terminal that reaches Attraccess, with the account of an administrator:

```bash
# 1. Sign in; the answer contains "authToken". With two-factor authentication, add "twoFactorCode":"123456".
curl -s http://your-server:3000/api/auth/session/local -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"your-password","tokenLocation":"body"}'

# 2. Set the new address
curl -s -X PATCH http://your-server:3000/api/settings -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <authToken>' -d '{"app":{"url":"https://new-address.example.com"}}'
```

### Renewing a sign-in

`GET /api/auth/session/refresh` no longer exists, so opening a link cannot renew a session. Use `POST /api/auth/session/refresh`:

- Callers using the browser cookie get a new cookie and **no token** in the response.
- Callers sending a bearer token get a new token.

## Auth Audit Log Format

Every auth attempt produces a single-line, space-separated log record under the `AuthAudit` logger context. Field names and order are stable so the log is fail2ban-friendly.

```
auth.failed type=login outcome=invalid_credentials ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:34:56.000Z reason=bad_password
auth.success type=login outcome=success ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:35:01.000Z
```

| Field      | Description                                                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prefix`   | `auth.success` for successes, `auth.failed` otherwise.                                                                                                                                                       |
| `type`     | One of `login`, `register`, `password_reset_request`, `verification_email_resend`, `unverified_email_change`, `password_reset_complete`, `sso_link_account`, `sso_provisioning`.                             |
| `outcome`  | `success`, `invalid_credentials`, `account_locked`, `rate_limited`, `two_factor_required`, `two_factor_invalid`, `email_not_verified`, `account_disabled`, `invalid_token`, `invalid_input`, `unknown_user`. |
| `ip`       | Client IP. Falls back to `unknown` when not resolvable.                                                                                                                                                      |
| `user_id`  | Numeric user id when known, `-` otherwise.                                                                                                                                                                   |
| `username` | Username when known, `-` otherwise. Whitespace and quotes are replaced with `_`.                                                                                                                             |
| `ts`       | ISO 8601 UTC timestamp.                                                                                                                                                                                      |
| `reason`   | Optional short reason tag. Omitted when not set.                                                                                                                                                             |

> Passwords, tokens, and other secrets are never logged.

### Fail2ban regex

A minimal `failregex` for `/etc/fail2ban/filter.d/attraccess-auth.conf`:

```
failregex = ^.*auth\.failed type=(?:login|register|password_reset_request|verification_email_resend|unverified_email_change|password_reset_complete|sso_link_account) outcome=\S+ ip=<HOST> .*$
ignoreregex =
```

Pair with a jail (e.g., `/etc/fail2ban/jail.d/attraccess.local`) that watches the API logs:

```ini
[attraccess-auth]
enabled  = true
filter   = attraccess-auth
logpath  = /var/log/attraccess/api.log
maxretry = 5
findtime = 900
bantime  = 900
```

The shipped Docker Compose stack already wires both files for you behind the `fail2ban` profile — see [Docker Compose installation](installation/docker-compose.md#brute-force-ip-banning-with-fail2ban).

> [!NOTE]
> Failed SSO provisioning requests (a wrong Bearer or `x-api-key` secret) are logged as `auth.failed type=sso_provisioning`, but the shipped filter does not match them. Banning an identity provider's IP would also block its back-channel logout, and Attraccess already throttles these requests itself (`429`). If you want firewall bans for them anyway, add `sso_provisioning` to the `failregex`.

## fail2ban Administration

Once the `fail2ban` Compose profile is running, these commands manage the jail.

### List active bans

```bash
docker compose exec fail2ban fail2ban-client status attraccess-auth
```

Output includes `Currently banned`, `Total banned`, and the `Banned IP list`.

### Unban an IP

```bash
docker compose exec fail2ban fail2ban-client set attraccess-auth unbanip 1.2.3.4
```

### Manually ban an IP

```bash
docker compose exec fail2ban fail2ban-client set attraccess-auth banip 1.2.3.4
```

### Re-tune thresholds

The defaults are read from `F2B_ATTRACCESS_MAXRETRY`, `F2B_ATTRACCESS_FINDTIME`, and `F2B_ATTRACCESS_BANTIME` at container start. Edit `.env.docker-compose` (or your `.env`) and recreate the service:

```bash
docker compose up -d --force-recreate fail2ban
```

For ephemeral tuning without a restart:

```bash
docker compose exec fail2ban fail2ban-client set attraccess-auth maxretry 10
docker compose exec fail2ban fail2ban-client set attraccess-auth findtime 600
docker compose exec fail2ban fail2ban-client set attraccess-auth bantime 3600
```

These live changes are lost on next restart — persist them via env vars for production.

### Inspect the audit log fail2ban is reading

```bash
docker compose logs attraccess | grep -E 'auth\.failed'
```

## See Also

- [Environment Variables](installation/environment-variables.md) -- All configuration options
- [SSL Setup](installation/ssl-setup.md) -- Configure HTTPS
- [SSO Overview](user-management/sso-overview.md) -- Single Sign-On setup
- [Settings Overview](settings/overview.md) -- All system settings
- [Machine List Visibility](settings/overview.md#machine-list-visibility) -- Who can see which machines
