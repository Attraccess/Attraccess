# Security Settings

<!-- llms-description: Who may sign in and register, two-factor and password rules, sign-in throttling, network restriction, reverse proxies, approved websites and fail2ban. -->

Under **Settings → Security** you decide who may sign in, how strong passwords must be, and whether machines can be started from outside your local network. The second half of this page is for whoever runs the server.

![The security settings with two-factor requirement and registration](../../_media/app/en/settings-security.webp)

You need the permission **Manage System Settings**. Changes apply when you press **Save** at the bottom of the page.

## The most important steps

1. Set **Two-factor requirement** to **Required for admins**, so a stolen administrator password is not enough.
2. Decide who may create an account, in **Allowed signup domains**.
3. Make sure Attraccess is opened with `https://`. See [SSL Setup](installation/ssl-setup.md).
4. Keep a copy of [`AUTH_SESSION_SECRET`](#card-keys-reader-pairing-keys-and-auth_session_secret) with your backups.

## Two-factor requirement

| Option                     | What happens                                                                      |
| -------------------------- | --------------------------------------------------------------------------------- |
| **Optional**               | Everyone decides for themselves in their account.                                 |
| **Required for admins**    | People with elevated permissions must set up a second factor at the next sign-in. |
| **Required for all users** | Everyone must set up a second factor at the next sign-in.                         |

What a second factor is and how people set it up: [Two-Factor Authentication](user-management/two-factor-auth.md).

## Who may register

**Allowed signup domains** lists the email domains people may use to create an account themselves, for example `example.org`.

| List          | Who may register                                                                 |
| ------------- | -------------------------------------------------------------------------------- |
| Empty         | Nobody. Administrators [create the accounts](user-management/creating-users.md). |
| `example.org` | People with an address ending in `@example.org`                                  |
| `*`           | Everyone                                                                         |

## Password policy

These rules apply whenever somebody sets a new password. Existing passwords stay valid.

| Rule                                   | At the start | Meaning                                                                         |
| -------------------------------------- | ------------ | ------------------------------------------------------------------------------- |
| **Minimum length**                     | 12           | At least 8                                                                      |
| **Maximum length**                     | 128          |                                                                                 |
| **Allow all Unicode characters**       | On           | Off: only plain letters, digits and signs                                       |
| **Require …**                          | Off          | An uppercase letter, a lowercase letter, a digit or a special character         |
| **Check against HIBP breach database** | On           | Refuses passwords known from data leaks. The password itself is never sent out. |
| **Reject common passwords**            | On           | Refuses passwords such as `password123`                                         |
| **Minimum zxcvbn score (0-4)**         | 3            | How hard the password is to guess. 4 is the strictest.                          |
| **Password history size**              | 0 (off)      | Refuses the last passwords of the person                                        |
| **Forced rotation (days)**             | 0 (off)      | Asks for a new password after this many days                                    |

- **Live preview** next to the rules shows whether a password would pass, before you save.
- **Per-role overrides** set other rules for a role, for example longer passwords for administrators.

## Auth Rate Limiting and Account Lockout

Whoever keeps guessing passwords is slowed down. Set the limits under **Sign-in throttling**.

```mermaid
flowchart LR
  accTitle: What happens after wrong passwords
  wrong[Wrong password] --> count{Too many within the window?}
  count -- No --> again[Try again]
  count -- Yes --> locked[Account and address blocked for a while]
```

| Setting                        | Default          | Meaning                                   |
| ------------------------------ | ---------------- | ----------------------------------------- |
| **Max attempts**               | 5                | Failed attempts allowed within the window |
| **Window (seconds)**           | 900 (15 minutes) | How long failed attempts are counted      |
| **Lockout duration (seconds)** | 900 (15 minutes) | How long the block lasts                  |
| **Exponential backoff**        | Off              | Each further block lasts longer           |
| **Backoff multiplier**         | 2                | How much longer: 2 doubles the time       |

Failed attempts count per internet address and per account. This also covers registration, password reset, linking an SSO account and the [identity check](#identity-check-for-account-changes).

A block ends by itself when the lockout duration is over. To let a person in sooner:

1. Open the person under **Users**. While the account is locked, **Security** shows **Locked until** and the time.
2. Click **Unlock**. The person can sign in again at once.

You need **Update Users**, and you cannot unlock yourself or [someone with more permissions than you](user-management/overview.md#users-with-more-permissions-than-you). If an internet address is blocked because of many attempts with different names, that block stays.

### Limits on requests that send email

Some requests send an email, for example **Forgot password**. So that nobody can flood a mailbox, they have fixed limits. Here every request counts, not only failed ones.

| Request                                                                                      | Limit                      | Counted per           |
| -------------------------------------------------------------------------------------------- | -------------------------- | --------------------- |
| Password reset, new verification email, new address for an unverified account (all together) | 30 in 15 minutes           | internet address      |
| Registration                                                                                 | 60 per hour                | internet address      |
| Change your own email address, ask for the account deletion email (both together)            | 10 per hour                | person                |
| Password reset emails                                                                        | 5 per hour, 10 in 24 hours | mailbox               |
| Verification emails                                                                          | 5 per hour, 10 in 24 hours | mailbox               |
| Project invitations                                                                          | 20 per hour                | person who invites    |
| Project invitations                                                                          | 5 per hour                 | person who is invited |

- **No email arrives, although the page says it was sent?** The limit of the mailbox may be reached; the newest link that did arrive still works. The page also gives the same answer whether or not an account exists, and SSO users get no reset email. Otherwise check the [email settings](setup/smtp-email.md).
- Using a link from such an email starts the count of that mailbox again. So does a restart of Attraccess.
- Users who may edit others (**Update Users**) are exempt from the mailbox limit when they change addresses. Inviting users as an administrator is not limited.

> [!WARNING]
> Behind a reverse proxy, set [`TRUST_PROXY`](#reverse-proxies-and-the-real-client-ip). Without it, all visitors share one address and therefore one limit.

## Identity check for account changes

Before these changes to their own account, a signed-in person has to prove again who they are:

| Change            | Accepted proof                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------- |
| New password      | The current password, plus the authenticator code if two-factor is on                    |
| New email address | The current password (plus code), a passkey, or a new sign-in at the linked SSO provider |
| New passkey       | Same as for the email address                                                            |

- Changing the password signs the person out on all other devices. A reset by link or by an administrator signs them out everywhere. API tokens stay valid.
- **SSO:** Attraccess asks the provider for a new sign-in, but the provider decides whether it really shows its sign-in page. Set up your provider so that it does.
- If the SSO provider was deleted or SSO is not licensed, a passkey is asked for. A person without one can make the change without a check.

Failed checks are in the [audit log](settings/audit-log.md#account-and-two-factor-policy-changes).

## Network restriction

The **network restriction** allows actions such as starting a session or opening a door only from your local network. Nobody can then start the laser from home. In return, phones on mobile data are refused too, even right next to the machine. It is off by default. [Who it is worth it for](best-practices/security.md#starting-from-outside)

![The network restriction with allowed networks and the table of roles](../../_media/app/en/settings-network-restriction.webp)

```mermaid
flowchart LR
  accTitle: When an action is allowed
  action[Start session, open door] --> inside{In an allowed network?}
  inside -- Yes --> ok[Allowed]
  inside -- No --> role{Does a role allow it from outside?}
  role -- Yes --> ok
  role -- No --> refused[Refused]
```

1. Go to **Settings → Security → Network restriction**.
2. Look at the address Attraccess shows for you. It must be the one of your device in the local network. If not, set the [address source](#address-source) first.
3. Under **Allowed networks**, add your network, for example `192.168.1.0/24`. The buttons below the list suggest fitting ones.
4. In the table, tick what a role may do from outside.
5. Switch on **Restrict actions to the local network** and press **Save**.

> [!WARNING]
> Administrators are **not** exempt. Tick their row as well if they should keep access from outside. Settings always stay reachable, so you can correct a mistake from anywhere.

| Action                                           | What it covers                                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Start session**                                | Starting, and [changing the project of a running session](resources/usage-tracking.md#changing-the-project-of-a-running-session) |
| **Take over session**                            | Starting while somebody else uses the machine                                                                                    |
| **End session**                                  | Ending your own session or that of somebody else                                                                                 |
| **Open**, **Unlock**, **Unlatch**, **Lock door** | The door buttons of a resource                                                                                                   |
| **Request supervision**                          | Asking for a supervised start. Together with a takeover, **Take over session** is needed too.                                    |
| **Approve supervision**                          | Approving such a request. Rejecting is always possible.                                                                          |

**Never restricted:** card readers, device plugins, flows, reservations, and everything else in the web app. The restriction does apply to API tokens and AI assistants.

**Good to know about allowed networks:**

- Enter single addresses or ranges, IPv4 or IPv6. Several at once are possible, separated by commas or spaces, up to 200 in total.
- If you switch the restriction on with an empty list, the usual private networks are filled in. Remove what you don't need.
- Check suggestions before you add them. The network of a reverse proxy, or a public network of the server, would let everyone in it count as local.

### Address source

This setting says how Attraccess finds out where somebody comes from.

| Source                       | When to choose it                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Client address** (default) | Almost always. Behind a reverse proxy, also set [`TRUST_PROXY`](#reverse-proxies-and-the-real-client-ip). Otherwise every visitor seems to come from the proxy and counts as local.   |
| **Request header**           | Your proxy writes the address into a header, for example `X-Real-Ip` (Traefik). If it is missing or holds no address, the person counts as outside. In a list, the last entry counts. |

> [!WARNING]
> **Request header** is only safe if Attraccess can be reached only through a proxy that overwrites this header. Otherwise anyone can send a false address and appear to be local.

**Example with Traefik:** set `TRUST_PROXY=1` for the Attraccess container, choose **Client address**, add your LAN and VPN networks, then switch the restriction on.

---

The rest of this page is for whoever runs the server. These settings are [environment variables](installation/environment-variables.md) and apply after a restart.

## Session Configuration

| Variable                 | Default     | Meaning                                                                                                            |
| ------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------ |
| `AUTH_SESSION_SECRET`    | none        | **Required.** The main key of your installation. Create a long random one with `openssl rand -hex 32`.             |
| `SESSION_COOKIE_MAX_AGE` | `604800000` | How long people stay signed in, in milliseconds (7 days). Shorter is safer, but people have to sign in more often. |

The sign-in cookie is only sent to Attraccess itself, never along with requests from other websites. This cannot be changed and does not affect SSO.

## Card keys, reader pairing keys and `AUTH_SESSION_SECRET`

`AUTH_SESSION_SECRET` locks everything secret in the database:

```mermaid
flowchart LR
  accTitle: What AUTH_SESSION_SECRET protects
  secret[AUTH_SESSION_SECRET] --> cards[Keys of the cards]
  secret --> readers[Pairing of the readers]
  secret --> other[License keys, SSO, two-factor, MQTT, payment and device logins]
```

> [!WARNING]
> **Back up `AUTH_SESSION_SECRET` together with your database.** Without it, enrolled cards can neither be used nor reset by Attraccess, readers have to be [paired](attractap/pairing.md#backup) again, and all stored passwords and keys have to be entered again.

Whether cards without encryption are accepted is set under **Settings → RFID card enrollment**. See [UID-only cards](attractap/rfid-cards.md#uid-only-cards-insecure).

### Change the secret

Do this only if you must, for example because it leaked. Everybody is signed out.

> [!WARNING]
> The command below converts card keys and reader pairing keys **only**. License keys, SSO provider secrets, two-factor secrets, MQTT and payment credentials and the login data of [HTTP devices](devices/http-devices.md#what-is-kept-secret) cannot be read afterwards and have to be entered again. Attraccess may refuse to start because the license key is unreadable.

1. Stop Attraccess and [back up the database](installation/backup-restore.md). With Docker Compose: `docker compose stop attraccess`.
2. Load both secrets into your shell. Type each one and press Enter. Nothing is shown, and the secrets stay out of your shell history.

   ```bash
   read -rs OLD_AUTH_SESSION_SECRET && export OLD_AUTH_SESSION_SECRET
   read -rs NEW_AUTH_SESSION_SECRET && export NEW_AUTH_SESSION_SECRET
   ```

3. Check that every key can be read with the old secret. `--dry-run` changes nothing.

   ```bash
   docker compose run --rm --no-deps -e OLD_AUTH_SESSION_SECRET -e NEW_AUTH_SESSION_SECRET \
     attraccess node /app/dist/apps/api/scripts/reencrypt-card-keys.mjs --dry-run
   ```

4. Run the same command without `--dry-run`. It converts all keys, or none if one cannot be read, and prints how many it converted.
5. Set `AUTH_SESSION_SECRET` to the new value, for example in your `.env` file.
6. Clear the shell and start Attraccess. Paired readers connect again by themselves.

   ```bash
   unset OLD_AUTH_SESSION_SECRET NEW_AUTH_SESSION_SECRET
   docker compose up -d
   ```

If you run Attraccess from the source code, use `pnpm nx run api:reencrypt-card-keys -- --dry-run` in the repository instead. It needs the same `DATABASE_URL` as the API (and `DATABASE_SCHEMA` and `DATABASE_SSL` if you set them). `--db <url>` names another PostgreSQL database.

## Reverse proxies and the real client IP

Behind a reverse proxy, every visitor seems to come from the address of the proxy. One person guessing passwords would then block everyone, and the logs would show the same address for all.

```mermaid
flowchart LR
  accTitle: How Attraccess learns the real address
  browser[Browser 203.0.113.7] --> proxy[Reverse proxy]
  proxy -- X-Forwarded-For: 203.0.113.7 --> app[Attraccess with TRUST_PROXY=1]
```

Set `TRUST_PROXY` to the number of proxies between the visitors and Attraccess:

| Your setup                                | `TRUST_PROXY`                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| No reverse proxy                          | don't set it                                                               |
| One reverse proxy (nginx, Traefik, Caddy) | `1`                                                                        |
| A CDN in front of a reverse proxy         | `2`                                                                        |
| Only certain proxies                      | their addresses, for example `10.0.0.0/8, 172.16.0.0/12`, or `uniquelocal` |

> [!WARNING]
> Don't enter more proxies than you really have. Otherwise visitors can fake their address and get around all limits.

[Pairing readers](attractap/pairing.md) and [Companion PCs](devices/companion.md) have limits per address too. The proxy must also pass on the `Sec-WebSocket-Protocol` header, which readers need for their encrypted connection.

## Approved websites

Only approved websites may use Attraccess with the sign-in of a browser. All others get no answers and cannot change anything (`403`). This includes other names of your own domain, such as `help.example.com` next to `attraccess.example.com`.

Approved by themselves are:

- the address Attraccess is opened at
- **Application URL** and **Public Internet URL** in **Settings → General**
- `ATTRACCESS_URL`, `ATTRACCESS_FRONTEND_URL` and `ATTRACCESS_PUBLIC_INTERNET_URL`

Add further ones with `ATTRACCESS_TRUSTED_ORIGINS`, separated by commas, with `https://` and without a path or `*`:

```bash
ATTRACCESS_TRUSTED_ORIGINS=https://portal.example.com,https://kiosk.example.com
```

> [!WARNING]
> **Sign-in answers `403` behind your reverse proxy?** This happens when the proxy changes the host name, or when it speaks `https` with the browser but `http` with Attraccess. Do one of these on the server:
>
> - set `ATTRACCESS_URL` to the public address, for example `https://attraccess.example.com`
> - set `TRUST_PROXY`, and let the proxy send `X-Forwarded-Proto`, plus `X-Forwarded-Host` if it changes the host name (nginx does not send the latter by default)

A refused request is in the server log. `origin` is the website, `served-as` the address Attraccess believes it has:

```text
Refused POST /api/auth/session/local: origin_not_approved (origin=https://attraccess.example.com, served-as=http://attraccess.example.com, sec-fetch-site=same-origin). To approve a website, set ATTRACCESS_URL or add it to ATTRACCESS_TRUSTED_ORIGINS; behind a reverse proxy, set TRUST_PROXY.
```

**Scripts and other programs** are not affected if they send an [API token](developer/api-reference.md) as `Authorization: Bearer <token>`. A script that uses the browser cookie, or a website that uses only an `x-api-key` header, needs an approved address as `Origin`.

## SSO account linking and provisioning

- **Linking:** if an SSO sign-in matches an existing account, the person enters its password once. Wrong passwords count towards the same lockout as failed sign-ins. After 3 wrong passwords, the person has to start the SSO sign-in again.
- **Provisioning:** requests of the identity provider (sign out, delete or change users) are throttled per address and provider. Only a missing or wrong secret counts as a failure; after too many of them, the provider gets `429` instead of `401`.

## Auth Audit Log Format

Every sign-in attempt writes one line to the server log, so tools such as fail2ban can read it. Passwords and tokens are never logged.

```
auth.failed type=login outcome=invalid_credentials ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:34:56.000Z reason=bad_password
auth.success type=login outcome=success ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:35:01.000Z
```

| Field      | Meaning                                                                                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start      | `auth.success` or `auth.failed`                                                                                                                                                                             |
| `type`     | `login`, `register`, `password_reset_request`, `verification_email_resend`, `unverified_email_change`, `password_reset_complete`, `sso_link_account`, `sso_provisioning`                                    |
| `outcome`  | `success`, `invalid_credentials`, `account_locked`, `rate_limited`, `two_factor_required`, `two_factor_invalid`, `email_not_verified`, `account_disabled`, `invalid_token`, `invalid_input`, `unknown_user` |
| `ip`       | Address of the visitor, or `unknown`                                                                                                                                                                        |
| `user_id`  | Number of the user, or `-`                                                                                                                                                                                  |
| `username` | Name of the user, or `-`. Spaces and quotes become `_`.                                                                                                                                                     |
| `ts`       | Time in UTC                                                                                                                                                                                                 |
| `reason`   | A short reason, only if there is one                                                                                                                                                                        |

Requests refused by the [email limits](#limits-on-requests-that-send-email) write no such line.

### Fail2ban regex

fail2ban blocks addresses in the firewall. How to add it to your Docker Compose setup: [Brute-force IP banning](installation/docker-compose.md#brute-force-ip-banning-with-fail2ban). For an installation of your own, this is the filter, for example `/etc/fail2ban/filter.d/attraccess-auth.conf`:

```
failregex = ^.*auth\.failed type=(?:login|register|password_reset_request|verification_email_resend|unverified_email_change|password_reset_complete|sso_link_account) outcome=\S+ ip=<HOST> .*$
ignoreregex =
```

And a jail that reads the log, for example `/etc/fail2ban/jail.d/attraccess.local`:

```ini
[attraccess-auth]
enabled  = true
filter   = attraccess-auth
logpath  = /var/log/attraccess/api.log
maxretry = 5
findtime = 900
bantime  = 900
```

> [!NOTE]
> The filter leaves out `sso_provisioning` on purpose. Blocking the address of your identity provider would also stop the sign-outs it sends.

## fail2ban Administration

With the [fail2ban service](installation/docker-compose.md#brute-force-ip-banning-with-fail2ban) running:

| You want to               | Command                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------- |
| See blocked addresses     | `docker compose exec fail2ban fail2ban-client status attraccess-auth`              |
| Unblock an address        | `docker compose exec fail2ban fail2ban-client set attraccess-auth unbanip 1.2.3.4` |
| Block an address yourself | `docker compose exec fail2ban fail2ban-client set attraccess-auth banip 1.2.3.4`   |
| See the failed attempts   | `docker compose logs attraccess \| grep -E 'auth\.failed'`                         |

To change the limits, set `F2B_ATTRACCESS_MAXRETRY`, `F2B_ATTRACCESS_FINDTIME` and `F2B_ATTRACCESS_BANTIME` (times in seconds) in your environment file, then recreate the service:

```bash
docker compose up -d --force-recreate fail2ban
```

## See Also

- [How Much Security Do You Need?](best-practices/security.md)
- [Environment Variables](installation/environment-variables.md)
- [SSL Setup](installation/ssl-setup.md)
- [SSO Overview](user-management/sso-overview.md)
- [Audit log](settings/audit-log.md)
- [Reader security](attractap/reader-security.md)
