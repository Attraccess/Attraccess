# License server and telemetry

<!-- llms-description: How Attraccess receives, extends and removes licenses from the license server, exactly which data an instance sends and how to opt out. -->

Attraccess instances can get their licenses online from the Attraccess license server. A new, extended or changed license arrives by itself, and a removed one leaves the instance the next time it connects. The same connection sends a daily telemetry report. Every instance keeps working fully offline.

> [!IMPORTANT]
> **Upgrading to a version with this feature starts the connection without anyone doing anything.** After the upgrade, the instance registers at `https://license.attraccess.org` in the background and sends one telemetry report per day. To prevent this, set the [environment variables](#opting-out) **before** you update (see [Updating](installation/updating.md#license-server-and-telemetry-after-an-upgrade)).

## How licenses arrive

1. The instance registers at the license server once. It sends its URL and version and gets an **instance ID** and a secret back. **Settings → General → License server** shows the instance ID; the secret is never shown.
2. The operator of the license server marks the instance as **verified** and assigns a license to it. Only verified instances get licenses.
3. The server tells the instance that its licenses changed (through a connection the instance opens itself), and the instance fetches a signed list of keys. This happens within seconds. As a fallback the instance asks once an hour, and **Sync now** asks immediately.
4. Extending or changing a license on the server replaces its key in the list. Removing a license, or unverifying the instance, removes the key at the next connection.

The list is signed. Attraccess checks the signature with the public key built into the software, and applies a list only when it is for this instance and newer than the one it has. Each key is still verified on its own, exactly like a pasted key. If a change affects which plugins load (for example Reservations), Attraccess restarts automatically, as for a pasted key.

The URL the instance reports is the **Application URL** in the settings. Licenses are bound to it. When it changes, the server issues the keys again for the new URL at the next sync.

## Managed and manual keys

**Settings → General → License keys** marks every key as **Managed** or **Manual**.

- **Manual** keys are the ones you paste. They are never changed by the license server, and you remove them yourself. Up to 20 can be stored.
- **Managed** keys come from the license server. You cannot remove them in Attraccess (the API refuses with `LICENSE_KEY_MANAGED`); the license server removes them. They do not count against the 20 manual keys.

Both kinds count together, like several manual keys do (see [License keys](settings/overview.md#license-keys)).

**Existing customers:** your keys stay manual and keep working unchanged. To move over, ask for your instance to be verified and a license assigned on the server, then remove the manual key.

**Air-gapped installs** can opt out and keep pasting keys.

## What is sent

The instance sends data only to the license server (`LICENSE_SERVER_URL`).

### Registration (once, and again if the server no longer knows the instance)

| Field             | Content                                           |
| ----------------- | ------------------------------------------------- |
| `url`             | The application URL from the settings, or nothing |
| `version`         | The Attraccess version                            |
| `protocolVersion` | The version of this protocol                      |

The server also sees the IP address of the request.

### Sync (every hour, on a change notice and on **Sync now**)

| Field                 | Content                                           |
| --------------------- | ------------------------------------------------- |
| `url`                 | The application URL from the settings, or nothing |
| `version`             | The Attraccess version                            |
| `knownKeyListVersion` | The version of the key list the instance has      |

The request is authenticated with the instance secret. Nothing about your users, resources or usage is in it.

### Telemetry (at most once per UTC day)

Only counts, totals and install facts. No email address, name, user ID or free text is ever part of it.

| Field                       | Content                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------- |
| `protocolVersion`           | The version of this protocol                                                              |
| `day`                       | The UTC day the activity totals are about: the previous UTC day (`YYYY-MM-DD`)            |
| `install.attraccessVersion` | The Attraccess version                                                                    |
| `install.method`            | How Attraccess is installed: `docker`, `balena` or `other`                                |
| `install.nodeVersion`       | The Node.js version                                                                       |
| `install.uptimeSeconds`     | Seconds since the API started                                                             |
| `install.language`          | The default system language                                                               |
| `size.users`                | Number of users                                                                           |
| `size.resources`            | Number of resources                                                                       |
| `size.readers`              | Number of Attractap readers                                                               |
| `size.groups`               | Number of groups                                                                          |
| `size.plugins`              | The installed plugins, each as `name` and `version`                                       |
| `activity.usageSessions`    | Number of usage sessions started on `day`                                                 |
| `activity.usageMinutes`     | Total minutes of those sessions                                                           |
| `activity.cardSignIns`      | Number of cards a reader saw on `day`                                                     |
| `activity.activeUsers`      | Number of users who used a resource on `day`                                              |
| `license.state`             | `non-profit`, `commercial` or `none`                                                      |
| `license.modules`           | The licensed modules                                                                      |
| `license.usage.users`       | The number of users (`count`) and the user limit (`limit`, `null` when unlimited)         |
| `license.usage.resources`   | The number of resources (`count`) and the resource limit (`limit`, `null` when unlimited) |

The server answers a second report for the same day with "already received"; the instance treats that as success. Instances that are not verified (open-source and non-profit installations included) send telemetry as well.

## How often

- Registration: once.
- Sync: when the server notifies the instance, every hour, and on **Sync now**.
- Telemetry: at most once per UTC day. After a failure it tries again with the next hourly sync.
- If the server cannot be reached, the instance keeps what it has, shows **Unreachable** with the last sync time, and tries again with growing pauses (30 seconds up to one hour). It never delays the start or any request.

## Opting out

| Variable                 | Default                          | Effect                                                                                                                                |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false` turns off registration, sync, the event connection and telemetry. The instance makes no request to the license server at all. |
| `TELEMETRY_ENABLED`      | `true`                           | `false` sends no telemetry. The license sync keeps working.                                                                           |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.org` | The address of the license server.                                                                                                    |

Settings → General → License server says **Disabled by LICENSE_SERVER_ENABLED** when the license server is off, and whether telemetry is on or off.

> [!NOTE]
> With the license server off, nothing removes a managed key that is already stored: it keeps granting its benefits until it expires. To have withdrawn licenses removed, turn the license server on until one sync has run.

## When a key expires

A license key that expires while Attraccess runs stops granting its benefits right away, and the plugins that need it are re-evaluated, without waiting for a restart. Attraccess still refuses to start when keys are stored and none of them is valid. That includes an offline instance whose only managed key has expired.

## Privacy / GDPR

- **The data is not anonymous.** The license server stores every report together with the URL of the instance and a stable instance ID. The server also sees the IP address of each request.
- For companies, associations and others, the URL usually names an organization. **For hobbyists and sole traders the URL and IP address can be personal data under the GDPR.** The license server's operator is the controller of this data; mention it in your own privacy notice if that applies to you.
- Telemetry contains counts, totals and install facts only, never email addresses, names, user IDs or free text.
- **Retention: 24 months.** Reports are deleted automatically after that.
- **Upgrading starts the connection by itself.** An instance that is updated to this version contacts the license server without anyone acting, unless it is switched off with the environment variables above before.
- To stop it: set `TELEMETRY_ENABLED=false` (no telemetry, licenses still sync) or `LICENSE_SERVER_ENABLED=false` (no contact at all). To have the data stored for an instance deleted, contact the operator of the license server with the instance ID.
