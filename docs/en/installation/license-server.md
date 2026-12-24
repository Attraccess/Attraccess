# License server and telemetry

<!-- llms-description: How licenses reach Attraccess from the license server by themselves, exactly which data your installation sends, and how to switch it off. -->

Attraccess can fetch its licenses from our license server, so nobody has to copy keys. Over the same connection it sends one report a day with counts, never with names. Both are on from the start, and both [can be switched off](#opting-out).

```mermaid
flowchart LR
  accTitle: What goes between Attraccess and the license server
  A[Your Attraccess] -->|address, version, daily counts| S[License server]
  S -->|signed licenses| A
```

Attraccess never depends on it. If the server cannot be reached, everything keeps working with the licenses you have.

> [!WARNING]
> An update from a version without this feature starts the connection by itself. To prevent it, [switch it off](#opting-out) **before** you update.

## How licenses arrive

1. Attraccess registers by itself. You see its **Instance ID** under **Settings → General → License server**, during the [setup](setup/first-time-setup.md#step-3-license) in the license step, and in the notice administrators get while there is no license.
2. Send this ID to whoever gives you the license. They approve your installation and assign the license.
3. The license arrives within seconds. **Sync now** fetches it at once if you don't want to wait.

An extended license replaces the old one by itself, and a withdrawn one disappears. If the change decides whether a plugin may run, Attraccess restarts briefly.

Licenses belong to the **Application URL** in your settings. If you change it, the server issues them for the new address at the next sync.

## Managed and manual keys

| Mark        | Where it comes from                                             | Who removes it                                      |
| ----------- | --------------------------------------------------------------- | --------------------------------------------------- |
| **Managed** | From the license server                                         | Only the license server. There is no delete button. |
| **Manual**  | You [pasted it](settings/overview.md#license-keys). At most 20. | Only you                                            |

Both kinds count together. Keys you pasted earlier stay as they are. To switch over, ask for a license on the server, then remove the manual key.

No internet at all? Switch the license server off and keep pasting keys.

## When a key expires

Its benefits end right away, and plugins that need it stop.

> [!WARNING]
> If keys are stored but **none** of them is valid any more, Attraccess does not start again after the next restart. Add a valid key in time.

## Opting out

Set one of these [environment variables](installation/environment-variables.md) and restart Attraccess:

| Variable                       | What it does                                                    |
| ------------------------------ | --------------------------------------------------------------- |
| `TELEMETRY_ENABLED=false`      | No daily report. Licenses still arrive by themselves.           |
| `LICENSE_SERVER_ENABLED=false` | No contact with the license server at all. You paste your keys. |

The **License server** card in the settings shows what is switched off.

> [!NOTE]
> With the license server off, a managed key that is already there stays until it expires.

## What is sent

### Registration

Once, and again if the server no longer knows your installation: the application URL, the Attraccess version and the version of the protocol.

### Sync

Every hour, when the server reports a change, and when you press **Sync now**, or **Check again** during the setup: the application URL, the Attraccess version and the version of the license list you have. Nothing about users, resources or use.

### Telemetry

At most once a day (UTC). Only counts, totals and facts about the installation. No email address, name, user ID or free text.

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

Installations without a license, and non-profit ones, send this report too.

If the server cannot be reached, Attraccess tries again with growing pauses, from 30 seconds up to one hour.

## Privacy / GDPR

- **The data is not anonymous.** The license server stores each report together with the address of your installation and its instance ID. It also sees the IP address of each request.
- The address usually names an organization. **For private persons and sole traders, address and IP address can be personal data under the GDPR.**
- The operator of the license server is the controller of this data. If it applies to you, mention it in your own privacy notice.
- Reports are deleted automatically after **24 months**.
- To have the data of your installation deleted, send your instance ID to the operator of the license server.
