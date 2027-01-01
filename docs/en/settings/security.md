# Security Settings

<!-- llms-description: Who may sign in and register, two-factor and password rules, sign-in throttling, network restriction, the main secret, trusted proxies, approved websites and fail2ban. -->

Under **Settings → Security** you decide who may sign in, how strong passwords must be, and whether machines can be started from outside your local network. The second half of this page is for whoever runs the server.

![The security settings with two-factor requirement and registration](../../_media/app/en/settings-security.webp)

You need the permission **Manage System Settings**. Changes apply when you press **Save** at the bottom of the page.

## The most important steps

1. Set **Two-factor requirement** to **Required for admins**, so a stolen administrator password is not enough.
2. Decide who may create an account, in **Allowed signup domains**.
3. Make sure Attraccess is opened with `https://`. See [SSL Setup](installation/ssl-setup.md).
4. Back up the storage folder with the [main secret](#main-secret) together with the database.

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

Failed attempts count per internet address and per account. This also covers registration, password reset, linking an SSO account and the [identity check](#identity-check-for-account-changes). IPv6 addresses count per /64 network, because one connection usually owns a whole network of them.

A new password that the [password rules](#password-policy) refuse does not count, and neither does an outage of the database or the mail server.

With **Exponential backoff**, the server remembers earlier blocks. With the default times and a multiplier of 2, the first block lasts 15 minutes, the second 30 and the third 60. A block never grows beyond 24 hours, unless your lockout duration is longer. The next block of an account is short again after a successful sign-in, after **Unlock**, or when a full window passes after a block without a new failed attempt. A new failed attempt starts a new window: if it ends without a block, the next block is short again too. For an address with failed attempts under many different names, only the windows matter.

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
> Behind a reverse proxy, set the [trusted proxies](#reverse-proxies-and-the-real-client-ip). Without them, all visitors share one address and therefore one limit.

## Identity check for account changes

Before these changes to their own account, a signed-in person has to prove again who they are:

| Change            | Accepted proof                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------- |
| New password      | The current password, plus the authenticator code if two-factor is on                    |
| New email address | The current password (plus code), a passkey, or a new sign-in at the linked SSO provider |
| New passkey       | Same as for the email address                                                            |

- Changing the password signs the person out on all other devices. A reset by link or by an administrator signs them out everywhere. API tokens stay valid.
- **SSO:** Attraccess asks the provider for a new sign-in, but the provider decides whether it really shows its sign-in page. Set up your provider so that it does.
- If the SSO provider was deleted or SSO is not licensed, a passkey is asked for. A person without one can make the change without a check. An administrator can [disconnect them](user-management/sso-overview.md#disconnect-a-person) so that they use a password again.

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

| Source                       | When to choose it                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Client address** (default) | Almost always. Behind a reverse proxy, also set the [trusted proxies](#reverse-proxies-and-the-real-client-ip). Otherwise every visitor seems to come from the proxy and counts as local. |
| **Request header**           | Your proxy writes the address into a header, for example `X-Real-Ip` (Traefik). If it is missing or holds no address, the person counts as outside. In a list, the last entry counts.     |

> [!WARNING]
> **Request header** is only safe if Attraccess can be reached only through a proxy that overwrites this header. Otherwise anyone can send a false address and appear to be local.

**Example with Traefik:** set the trusted proxies to `1`, choose **Client address**, add your LAN and VPN networks, then switch the restriction on.

---

The rest of this page is for whoever runs the server. The settings are under **Settings → Security** in the card **Connections** and apply without a restart, on other instances within about a minute.

## Session Configuration

**Sign-in cookie lifetime (days)** sets how long a browser keeps the sign-in cookie: 7 days at the start, from 5 minutes (0.004 days) to 400 days. Shorter is safer, but people have to sign in more often. A change applies to new sign-ins.

The sign-in cookie is only sent to Attraccess itself, never along with requests from other websites. This cannot be changed and does not affect SSO.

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

Whether cards without encryption are accepted is set under **Settings → RFID card enrollment**. See [UID-only cards](attractap/rfid-cards.md#uid-only-cards-insecure).

## Reverse proxies and the real client IP

Behind a reverse proxy, every visitor seems to come from the address of the proxy. One person guessing passwords would then block everyone, and the logs would show the same address for all.

```mermaid
flowchart LR
  accTitle: How Attraccess learns the real address
  browser[Browser 203.0.113.7] --> proxy[Reverse proxy]
  proxy -- X-Forwarded-For: 203.0.113.7 --> app[Attraccess with 1 trusted proxy]
```

Under **Trusted proxies**, enter the number of proxies between the visitors and Attraccess:

| Your setup                                | Trusted proxies                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| No reverse proxy                          | leave it empty                                                             |
| One reverse proxy (nginx, Traefik, Caddy) | `1`                                                                        |
| A CDN in front of a reverse proxy         | `2`                                                                        |
| Only certain proxies                      | their addresses, for example `10.0.0.0/8, 172.16.0.0/12`, or `uniquelocal` |

> [!WARNING]
> Don't enter more proxies than you really have, and don't enter `true` (trust every proxy). Otherwise visitors can fake their address and get around all limits.

[Pairing readers](attractap/pairing.md) and [Companion PCs](devices/companion.md) have limits per address too. The proxy must also pass on the `Sec-WebSocket-Protocol` header, which readers need for their encrypted connection.

## Approved websites

Only approved websites may use Attraccess with the sign-in of a browser. All others get no answers and cannot change anything (`403`). This includes other names of your own domain, such as `help.example.com` next to `attraccess.example.com`.

Approved by themselves are:

- the address Attraccess is opened at
- **Application URL** and **Public Internet URL** in **Settings → General**
- the **Separate frontend address** in **Settings → General**, if you entered one

Add further ones under **Approved websites**, with `https://` and without a path or `*`, for example `https://portal.example.com`.

> [!WARNING]
> **Sign-in answers `403` behind your reverse proxy?** This happens when the proxy changes the host name, or when it speaks `https` with the browser but `http` with Attraccess. Sign in at an address that works, for example directly at the server, and set both:
>
> - the **Application URL** under **Settings → General** to the public address, for example `https://attraccess.example.com`
> - the [trusted proxies](#reverse-proxies-and-the-real-client-ip); the proxy must send `X-Forwarded-Proto`, plus `X-Forwarded-Host` if it changes the host name (nginx does not send the latter by default)
>
> The setup wizard works without this: while no user exists, Attraccess accepts its own host name with `http` and `https`.

A refused request is in the server log. `origin` is the website, `served-as` the address Attraccess believes it has:

```text
Refused POST /api/auth/session/local: origin_not_approved (origin=https://attraccess.example.com, served-as=http://attraccess.example.com, sec-fetch-site=same-origin). To approve a website, set it as the application URL (Settings → General) or add it to the approved websites (Settings → Security); behind a reverse proxy, set the trusted proxies there.
```

**Scripts and other programs** are not affected if they send an [API token](developer/api-reference.md) as `Authorization: Bearer <token>`. A script that uses the browser cookie, or a website that uses only an `x-api-key` header, needs an approved address as `Origin`.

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

## SSO account linking and provisioning

- **Linking:** if an SSO sign-in matches an existing account, the person enters its password once. Wrong passwords count towards the same lockout as failed sign-ins. After 3 wrong passwords, the person has to start the SSO sign-in again.
- **Provisioning:** requests of the identity provider (sign out, delete or change users) are throttled per address and provider. Only a missing or wrong secret counts as a failure; after too many of them, the provider gets `429` instead of `401`.

## Auth Audit Log Format

Every sign-in attempt writes one line to the server log, so tools such as fail2ban can read it. Passwords and tokens are never logged.

```
auth.failed type=login outcome=invalid_credentials ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:34:56.000Z reason=bad_password
auth.success type=login outcome=success ip=1.2.3.4 user_id=42 username=alice ts=2026-05-15T12:35:01.000Z
```

| Field      | Meaning                                                                                                                                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start      | `auth.success` or `auth.failed`                                                                                                                                                                                                                                        |
| `type`     | `login`, `register`, `password_reset_request`, `verification_email_resend`, `unverified_email_change`, `password_reset_complete`, `sso_link_account`, `sso_provisioning`, `link_check`                                                                                 |
| `outcome`  | `success`, `invalid_credentials`, `account_locked`, `rate_limited`, `two_factor_required`, `two_factor_invalid`, `email_not_verified`, `account_disabled`, `invalid_token`, `invalid_input`, `unknown_user`, `dependency_failure` (the server failed, not the visitor) |
| `ip`       | Address of the visitor, or `unknown`                                                                                                                                                                                                                                   |
| `user_id`  | Number of the user, or `-`                                                                                                                                                                                                                                             |
| `username` | Name of the user, or `-`. Spaces and quotes become `_`.                                                                                                                                                                                                                |
| `ts`       | Time in UTC                                                                                                                                                                                                                                                            |
| `reason`   | A short reason, only if there is one                                                                                                                                                                                                                                   |

Requests refused by the [email limits](#limits-on-requests-that-send-email) and new passwords refused by the password rules write no such line.

`link_check` is the check of a password reset or invitation link when its page opens. The filter below leaves it out, because opening an old link is no attack.

### Fail2ban regex

fail2ban blocks addresses in the firewall. How to add it to your Docker Compose setup: [Brute-force IP banning](installation/docker-compose.md#brute-force-ip-banning-with-fail2ban). For an installation of your own, this is the filter, for example `/etc/fail2ban/filter.d/attraccess-auth.conf`:

```
failregex = ^.*auth\.failed type=(?:login|register|password_reset_request|verification_email_resend|unverified_email_change|password_reset_complete|sso_link_account) outcome=(?!dependency_failure )\S+ ip=<HOST> .*$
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
> The filter leaves out `sso_provisioning` on purpose. Blocking the address of your identity provider would also stop the sign-outs it sends. It also leaves out `dependency_failure`, so that an outage of the server blocks nobody. If you copied an earlier version of this filter, replace it.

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
