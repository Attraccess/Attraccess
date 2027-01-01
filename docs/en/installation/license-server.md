# License server and telemetry

<!-- llms-description: What the connection to the license server is for, exactly which data your installation sends, and how to switch it off. -->

Attraccess connects to our license server for its license. Over the same connection it sends one report a day with counts, never with names. Both are on from the start, and both [can be switched off](#opting-out).

```mermaid
flowchart LR
  accTitle: What goes between Attraccess and the license server
  A[Your Attraccess] -->|address, version, daily counts| S[License server]
  S -->|license| A
```

If the server cannot be reached, Attraccess keeps working as before.

> [!WARNING]
> An update from a version without this feature starts the connection by itself. To prevent it, [switch it off](#opting-out) **before** you update.

## Which license you need

Private hobby users and small non-profit organizations that meet the [conditions](getting-started/overview.md#licensing) use the free license. Everyone else, please contact us: [contact@attraccess.com](mailto:contact@attraccess.com).

## Opting out

Set one of these [environment variables](installation/environment-variables.md) and restart Attraccess:

| Variable                       | What it does                                           |
| ------------------------------ | ------------------------------------------------------ |
| `TELEMETRY_ENABLED=false`      | No daily report. The connection for the license stays. |
| `LICENSE_SERVER_ENABLED=false` | No contact with the license server at all.             |

The **License server** card in the settings shows what is switched off.

> [!NOTE]
> Do you have a paid license? Then contact us before you switch the license server off: [contact@attraccess.com](mailto:contact@attraccess.com).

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
- To have the data of your installation deleted, send your instance ID to the operator of the license server. You find it under **Settings → General → License server**.
