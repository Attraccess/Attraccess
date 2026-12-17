# Matter: Permissions

<!-- llms-description: Matter and Thread permission keys, their default roles, which key each Matter operation needs, the direct-command confirmation rule, audit behaviour and upgrade notes. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The Matter plugin declares its own permission keys instead of using the broad `system.plugins.manage`. You find
them in the role editor and the API-token picker in the **Matter & Thread** group. How plugin permissions work in general,
including what happens while the plugin is uninstalled, is described in [Permissions](user-management/permissions.md#plugin-permissions).

## Permission keys

| Key                             | Allows                                                                             | Default roles                       |
| ------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------- |
| `matter.devices.read`           | View the connection status, the fabric, devices, their state and history           | `administrator`, `resource-manager` |
| `matter.devices.manage`         | Change the connection settings, create the fabric and rename devices               | `administrator`, `resource-manager` |
| `matter.devices.commission`     | Commission devices, share them with another fabric and remove them from the fabric | `administrator`, `resource-manager` |
| `matter.devices.command-direct` | Send direct test commands to a device, outside of flows                            | `administrator`, `resource-manager` |
| `thread.network.read`           | View the Thread network status and non-secret dataset metadata                     | `administrator`, `resource-manager` |
| `thread.network.manage`         | Set the Thread dataset, manage border routers and export the dataset secret        | `administrator`, `resource-manager` |

The default roles receive the keys once, when the plugin is first loaded on a host. **System Administrator**
(`system-admin`) receives none of them. **Administrator** always holds all of them. Custom roles receive them only
when you add them.

The **Matter** section under **Settings** and the Matter tabs of a device page (**Parts**, **Details**, **History**) are
shown to users holding `matter.devices.read` or `thread.network.read`; **Add device** → **Matter device** and the card
**Fabric and sharing** need `matter.devices.commission`. The Settings page itself needs `system.settings.manage`, and
listing and opening devices needs `resources.update`, as for every device. A user with only `matter.devices.read` sees
the status views but no settings form and no manage controls. Grant `matter.devices.manage` together with
`matter.devices.read`: the pages show the manage controls only to users who hold both.

`matter.devices.manage` amounts to full control of the fabric: it can point Attraccess at another sidecar and create the
fabric. Grant it only to people you would also trust with direct commands. Changing the connection URL or the CA
certificate requires entering the service token again, so the stored token is never sent to a new endpoint.

## Which key each operation needs

Every route answers `403` without its key, before it reads the database or calls the sidecar, and the response
contains no device data, state, credentials, setup payloads or Thread secrets. API tokens work when both the token and
its owner hold the key.

### Available now

| Operation                                                                                                  | Key                                                         |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `GET connection/status`, `GET fabric`                                                                      | `matter.devices.read`                                       |
| `GET nodes`, `GET nodes/:nodeId`, `…/health`, `…/history`, `…/endpoints/:endpointId/state`, `GET profiles` | `matter.devices.read`                                       |
| `GET overview` (every battery and every active alarm in the fabric)                                        | `matter.devices.read`                                       |
| `GET commands/:commandId` (the outcome of a command), `POST …/endpoints/:endpointId/read` ("Read now")     | `matter.devices.read`                                       |
| `POST …/endpoints/:endpointId/commands` (direct commands)                                                  | `matter.devices.command-direct`                             |
| `GET commissioning/readiness` (only whether a fabric is ready: no identifiers)                             | `matter.devices.commission`                                 |
| Start, read, cancel and finish (name) a commissioning session, share a device, remove it from the fabric   | `matter.devices.commission`                                 |
| Override a failed attestation during commissioning                                                         | `matter.devices.commission` **and** `matter.devices.manage` |
| `GET connection` (the settings form with URL and CA; the service token is never returned)                  | `matter.devices.manage`                                     |
| `PUT connection`, `DELETE connection`, `POST connection/reconnect`                                         | `matter.devices.manage`                                     |
| `POST fabric/create`                                                                                       | `matter.devices.manage`                                     |
| `GET battery-settings`, `PUT battery-settings` (battery notification levels)                               | `matter.devices.manage`                                     |
| `PUT nodes/:nodeId/label` (rename a device or part)                                                        | `matter.devices.manage`                                     |

All paths are under `/api/matter/`.

### Planned operations

These operations do not exist yet. Their keys are fixed now, so you can prepare your roles.

| Operation                                       | Key                                                       |
| ----------------------------------------------- | --------------------------------------------------------- |
| OTA update status                               | `matter.devices.read`                                     |
| Approve and apply an OTA update                 | `matter.devices.manage`                                   |
| Thread status and dataset metadata (non-secret) | `thread.network.read`                                     |
| Set the Thread dataset, manage border routers   | `thread.network.manage`                                   |
| Export the Thread dataset secret                | `thread.network.manage`, web session only (no API tokens) |
| Development overrides                           | `matter.devices.manage`                                   |
| Live updates of the Thread network              | `thread.network.read`                                     |

What Matter devices do in [flows](plugins/matter/flow-node.md), receiving a command or giving a value, needs no Matter key:
the flow permissions apply. Sending the same command directly needs `matter.devices.command-direct`. The
[Devices page](devices/overview.md) also shows and tests Matter devices with `resources.update` alone. Renaming a device also needs `matter.devices.manage`, deleting it `matter.devices.commission`.

> [!WARNING]
> Flows and the Devices page are guarded by `resources.update` alone. Anyone who holds it sees every Matter device of the
> fabric, can read the values of every device, can see through a lock's events who or what operated it (the source and
> the user's number in the lock), and can lock or unlock any door lock, with a flow or with a test on the Devices page,
> without holding a Matter key. Grant `resources.update` only to people you would also trust with the doors.

### Confirmation for direct commands

Direct commands that **unlock**, **unbolt** or **power on** a device need an explicit confirmation. In the API the body
must say `confirm: true`, or the command is refused with `confirmation_required`. Power-on is `on`, `toggle` and a
dimmer level above 0; `off` and level 0 need no confirmation. Unlock and unbolt are the door lock's `unlock` and
`unbolt` (see [Matter: Door Locks](plugins/matter/door-locks.md)).

The device page does not ask before every command. Its controls are **locked** until you unlock them in a dialog with a
required checkbox; the unlock is the confirmation for power-on, and it ends when you leave the page. **Unlock** and
**Unbolt** on a door lock ask again in a dialog on every press. A flow has no confirmation step: whoever may edit or
trigger the flow decides.

## Audit

Matter actions are recorded in the [audit log](settings/audit-log.md) with the actor, the affected device or fabric, the
action, its result and a correlation ID shared by related entries. Entries never contain the service token, fabric keys,
setup codes or Thread datasets. The [list of actions](plugins/matter/data-model.md#audit) is in the data model.

- State changes that devices report by themselves are not audited, except the security and health entries of the
  [Actuation History](plugins/matter/data-model.md#actuation-history). Those have the system as actor.
- A [direct command](plugins/matter/data-model.md#direct-commands) is recorded as `matter.command_outcome`: the request
  with the user who sent it, its result as the system with the requester as a detail.
- Denied attempts (`403`) and commands refused before anything was sent are not recorded.

## Upgrade notes

The plugin no longer needs the host permission `TRIGGER_FLOWS`: Attraccess starts the flows of the devices itself.

Before the Matter plugin had its own keys, all Matter features needed `system.plugins.manage`. After the upgrade:

- **Administrator** and **Resource Manager** have full Matter and Thread access.
- Users who reached Matter only through **System Administrator**, or through a custom role with
  `system.plugins.manage`, **lose access** to the Matter pages and its API.

To restore access, create or edit a custom role, add the Matter keys these users need (for example
`matter.devices.read` and `matter.devices.manage`) and assign it to them. For an API token that used
`system.plugins.manage` for Matter, create a new token with the new keys in your account settings and revoke the old
one; the account settings do not change the keys of an existing token.
