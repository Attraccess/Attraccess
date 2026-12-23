# System Settings

<!-- llms-description: Administrator overview of System Settings: application settings, machine list visibility, resource activity visibility, email and additional settings. -->

The System Settings page lets administrators configure core application behavior. Access it from **Settings** in the sidebar.

## Accessing Settings

1. Click **Settings** in the sidebar
2. The settings page opens with all configuration sections

> [!NOTE]
> You need the **Manage System Configuration** permission to access system settings. See [Permissions](user-management/permissions.md).

<!-- TODO: Screenshot of settings page -->

## Application Settings

General settings for the Attraccess instance:

| Setting                     | Description                                                                                                                                                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Application URL**         | The URL where users access Attraccess. Email links are built from it.                                                                                                                                                                                                                                   |
| **Public Internet URL**     | Public URL for external callbacks, such as payment providers. Only needed if it differs from the application URL.                                                                                                                                                                                       |
| **License keys**            | Your Attraccess license keys. See [License keys](#license-keys).                                                                                                                                                                                                                                        |
| **License server**          | The connection that brings licenses to this instance, and the telemetry note. See [License server](#license-server).                                                                                                                                                                                    |
| **Default system language** | German or English as the fallback for translated content. A supported user preference or browser language takes precedence. Attractap uses the cardholder’s supported language during a session and the system fallback otherwise. Selected during first-time setup; administrators can change it here. |

> [!TIP]
> Only what Attraccess needs before it can open its database, and a few technical options, are [environment variables](installation/environment-variables.md). Everything else is set here and applies without a restart.

### Address, uploads and image cache

Also under **General**:

| Setting                       | Default | Description                                                                                                                                                                                                            |
| ----------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Separate frontend address** | empty   | Only if the web interface is served from another address than the application URL. It is an [approved website](settings/security.md#approved-websites), and SSO logout and the consent page of MCP clients lead there. |
| **Maximum upload size (MB)**  | 10 MB   | Largest image that can be uploaded, at most 100 MB.                                                                                                                                                                    |
| **Image cache (days)**        | 7 days  | How long browsers may keep uploaded resource images, up to 365 days.                                                                                                                                                   |

> [!WARNING]
> **Changing the Application URL has consequences.** Passkeys belong to the address and have to be registered again, SSO providers need the new callback addresses, and licenses are bound to the address. Set up the new address first, then change it here.

## License Keys

Under **General**, **License keys** lists every stored key with its kind (**Community / non-profit** or **Commercial**), the modules it grants, the usage limits it sets and its state. Changing the list requires the **Manage System Settings** (`system.settings.manage`) permission, and every added or removed key is recorded in the [audit log](settings/audit-log.md).

- **Add license key** verifies the key before it is saved. An invalid or expired key is rejected with the reason and nothing is stored. Up to 20 keys can be stored.
- **Use community / non-profit license** adds the key for [non-commercial use](getting-started/overview.md#activation).
- **Remove** is in the row's actions menu.

A key is never shown again after saving; the list identifies it by a short fingerprint. Keep your own copy.

The benefits of all valid keys are combined:

- **Modules:** every module that any of the keys grants.
- **Usage limits:** for users and resources, the most generous value among the keys that set the limit counts. A key that does not set a limit says nothing about it: a key that only grants a module leaves the limits of your other keys as they are. A key that sets a limit to 0 makes it unlimited. A limit that no key sets is unlimited.

A key that becomes invalid or expires grants nothing and is marked in the list; the other keys keep working. Attraccess only refuses to start when keys are stored and none of them is valid. If a change affects which plugins may load, Attraccess restarts automatically (see [License missing](plugins/installing-plugins.md#license-missing)).

**Managed and manual keys.** Each key carries a **Managed** or **Manual** badge. Manual keys are the ones you add here. Managed keys come from the [license server](installation/license-server.md): they appear and disappear by themselves, have no **Remove** action, and do not count against the 20 manual keys.

### License server

Next to the keys, the **License server** card shows the connection (**Registering**, **Connected**, **Connected, checking hourly** or **Unreachable**), the time of the last sync, the instance ID, the version of the key list and the last error, if any. **Sync now** (with the same permission) asks the server immediately. When `LICENSE_SERVER_ENABLED=false`, the card says **Disabled by LICENSE_SERVER_ENABLED**. The card also says whether the daily telemetry report is sent (`TELEMETRY_ENABLED`) and links to [what is sent and how to opt out](installation/license-server.md). Everything keeps working while the server is unreachable.

## Machine List Visibility

Under **General**, **Who can see the machine list** controls who sees which machines exist. Changing it requires the **Manage System Settings** (`system.settings.manage`) permission, and every change is recorded in the [audit log](settings/audit-log.md).

| Option                                  | Who sees a machine                                                                                                                                                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Everyone with Read Resources**        | Everyone with the **Read Resources** (`resources.read`) permission sees all machines.                                                                                                                                                                            |
| **Only people introduced to a machine** | People see the machines they are introduced to (directly or through a group), introduce or maintain (directly or through a group), or currently use, and every machine that allows or requires supervised use. Nobody else learns that the other machines exist. |

Under **Only people introduced to a machine**, machines whose [supervision mode](resources/introductions.md#supervision-mode) is **Supervision allowed** or **Supervision required** stay visible to every signed-in member. Anyone may use such a machine with a supervisor, so people who are not introduced can find it and ask for a supervised session.

Defaults:

- **Fresh installations** start with **Only people introduced to a machine**. A newly registered account sees only the machines that allow or require supervised use until it is introduced to a machine.
- **Upgraded instances** that already have accounts keep **Everyone with Read Resources** until an administrator changes it. The upgrade stores that value once and never overwrites a value you set.

In both modes:

- You need to be signed in. There is no public mode: signed-out requests get `401` and no data.
- Anyone with **Update Resources** (`resources.update`) or **Manage Resource Access** (`resources.access.manage`) sees all machines.
- An introduction that is blocked until retraining still counts, so people see the machine they have to be retrained on. A revoked introduction hides the machine again. While you run a machine, you see it.
- Accounts without **Read Resources**, for example on custom roles, get the **Only people introduced to a machine** view even in the **Everyone with Read Resources** mode.

**Create Resources** (`resources.create`) and **Delete Resources** (`resources.delete`) do not widen the view. A role that holds them without **Update Resources** or **Manage Resource Access** gets the narrowed view: after creating a machine, it gets "not found" for that machine until it is introduced, and deleting a machine it cannot see answers "not found". Give such a role **Update Resources**, or introduce its members to the machines they work on.

A machine hidden from someone answers `404` (resource not found), exactly like a machine that does not exist, on every per-machine address: its page, status, usage, introductions, maintenance, flows, forms and live updates. Lists, the in-use list, resource groups, the dashboard and live updates leave it out, and page counts count only the machines you may see. Resource groups appear only if they contain a machine you may see or you introduce or maintain the group or are introduced to it. The same applies to the machines linked to Attractap readers in the reader list, the machine lists of companion devices and machine references in messages. Contacting a hidden machine's current user answers as if the machine did not exist.

Activity visibility (below) is applied on top: a machine you cannot see never shows up in the in-use list or live updates, whatever the activity setting says.

The official plugins follow the setting too. A machine that is only in hidden resource groups additionally stays hidden in plugins, as before.

- **Reservations:** availability, new bookings, the reservation settings of a machine, the managers' calendar and approvals and calendar feeds leave a hidden machine out or answer "not found". Being allowed to manage a machine's reservations does not by itself make it visible. You keep **your own bookings** on a machine that became hidden: they stay in the **Reservations** calendar with the machine name, you can still open, cancel, confirm or end them early, and your calendar feeds keep them as long as their selection still covers the machine.
- **Status walls:** whoever sets up a wall can only select machines and resource groups they may see, and **all resources** needs someone whose machine list is not narrowed. A selected group shows all its machines, including ones that person may not see, and **all resources** also shows machines that are only in hidden resource groups.

> [!WARNING]
> Plugins from other sources follow the setting only if they use the [visibility methods of the plugin SDK](plugins/developing-plugins.md#machine-visibility). Review them before relying on this setting to hide your equipment list.

> [!NOTE]
> These places deliberately show machines regardless of this setting:
>
> - **Status wall links:** the public link of a status wall shows what the wall was set up with to anyone who has it.
> - **Plugin messages and reader screens:** what plugins, including official ones, show on Attractap readers or send in notifications and emails is not narrowed.
> - **Projects:** a project's usage history and statistics show its members the machines used in the project. This is project data shared with the project's members.
> - **Reports:** the report export (**Export Resource Reports**, `resources.reports.export`) covers every machine.

> [!NOTE]
> Kiosk accounts and printed QR labels open machine pages as a normal account. Under **Only people introduced to a machine**, a kiosk account needs introductions or the **Update Resources** / **Manage Resource Access** permission, and a member who scans a label for a machine they are not introduced to sees the not-found page, unless the machine allows or requires supervised use.

The setting is cached for up to one minute per API instance, so another instance of a multi-instance deployment may apply a change a minute later.

## Resource Activity Visibility

Under **General**, **Who can see resource activity** controls who sees which resources are in use and by whom. Changing it requires the **Manage System Settings** (`system.settings.manage`) permission, and every change is recorded in the [audit log](settings/audit-log.md).

| Option                                     | Who sees a resource's activity                                                                                                                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Everyone with Read Resources** (default) | Everyone with the **Read Resources** (`resources.read`) permission.                                                                                                                                                    |
| **Only people introduced to the resource** | People introduced to the resource (directly or through a group), its introducers and maintainers, and anyone with **Update Resources** (`resources.update`) or **Manage Resource Access** (`resources.access.manage`). |

In both modes:

- You need to be signed in. Signed-out requests get `401` and no data.
- You always see your own running session, and live updates stay open while you run it, showing only that session.
- The names of a resource's introducers and maintainers stay visible to everyone with **Read Resources**, so people who are not yet introduced know who to ask. Email addresses are never shown.

With **Only people introduced to the resource**, everyone else still sees the resource in the catalog, but without activity: it has no entry in the in-use list, status requests answer `403`, and live updates for it are refused. On resources that allow or require [supervised use](resources/introductions.md#supervision-mode), they see only **Available** or **In Use**, without a name.

The setting is stored in the system settings. Instances that never set it behave as **Everyone with Read Resources**, so upgrading needs no migration.

> [!NOTE]
> Scripts and plugins that read the in-use list, introductions or introducers without signing in no longer work. Sign in with an [API token](developer/api-reference.md) instead. Reading the full introduction and introducer lists, and asking about another user's introducer status, requires **Update Resources**, **Manage Resource Access**, or being an introducer of the resource or its group.

## Email Settings

Configure how Attraccess sends emails:

| Setting            | Description                            |
| ------------------ | -------------------------------------- |
| **SMTP Host**      | Hostname of your email server          |
| **SMTP Port**      | Port number for the SMTP connection    |
| **SMTP Secure**    | Whether to use TLS encryption          |
| **SMTP User**      | Username for authentication            |
| **SMTP Password**  | Password for authentication            |
| **Sender Address** | The "From" address for outgoing emails |

For a detailed email setup guide, see [Email / SMTP](setup/smtp-email.md).

## Additional Settings

Depending on your Attraccess version and installed plugins, additional settings sections may be available:

- **Branding** -- Customize the application appearance. See [Branding](setup/branding.md).
- **Email Templates** -- Customize notification emails. See [Email Templates](setup/email-templates.md).
- **Security** -- Sign-in cookie, approved websites, trusted proxies, MCP clients, rate limits and the network restriction. See [Security](settings/security.md).

## Plugin Sections

Plugins that offer devices or administration of their own can add a section to this page, titled with the plugin's name. It holds what concerns the plugin as a whole, for example the **Matter** section (network, Thread, connection to the sidecar, batteries, health, software updates), **Shelly** (the firmware of all devices), **WAGO** (the default MQTT server for new controllers) and **CESentry** (the bundled firmware). Only users with the **Manage System Configuration** permission see these sections. The devices of a plugin themselves are on the [device pages](devices/overview.md#the-device-page), not here.

## See Also

- [Environment Variables](installation/environment-variables.md) -- Technical options outside the settings
- [First-Time Setup](setup/first-time-setup.md) -- Initial configuration wizard
- [Email / SMTP](setup/smtp-email.md) -- Email server setup
- [Branding](setup/branding.md) -- Customize appearance
- [Security](settings/security.md) -- Cookie and session security
