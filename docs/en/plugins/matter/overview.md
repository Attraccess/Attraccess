# Matter

<!-- llms-description: The Matter plugin connects Attraccess to a separate Matter sidecar that holds the Matter fabric; overview, prerequisites and links to the guides. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **Matter** plugin is the foundation for Matter smart-home device support in Attraccess. It connects to a separate
**Matter sidecar** process, which is the only part that runs the Matter stack. An administrator creates and manages
the Matter fabric, its encrypted backups and recovery from Attraccess. Commissioned devices are listed with their
[standard capability profiles](plugins/matter/profiles.md) (switches, sensors, battery, energy) and normalized values.
Users with `matter.devices.command-direct` can send **test commands** (On, Off, Toggle, dimmer level) to a device from its page or the API; see
[Direct commands](plugins/matter/data-model.md#direct-commands). Flows cannot send commands yet. On/Off is not a
machine-safety control.

## Prerequisites

- Attraccess 2.0 or newer and the `matter` plugin, installed as described in
  [Installing Plugins](plugins/installing-plugins.md). It needs the `PLUGIN_STORAGE` and `MANAGE_SECRETS`
  permissions.
- Upgrading a 1.x (SQLite) installation does not move the plugin's data: the plugin starts empty on PostgreSQL and
  has to be set up again (see [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql)).
- The **Matter sidecar**, a separate Node.js process or container (Node.js `>=26.13.0 <27`) that you build, secure
  and run yourself. Attraccess talks to it with a service token. See the [Operator Guide](plugins/matter/operator.md).
- Network access from the sidecar to your Matter devices (mDNS and UDP) once a fabric exists.

## Where it appears

An admin page under **Devices → Matter** in the sidebar, with tabs for devices, infrastructure (the sidecar connection
settings, the fabric, its backups and recovery), Thread network, commissioning, health and software updates.

## Matter terms in plain words

The admin page explains these terms where they first appear, in one visible sentence. A **?** button next to it opens
more detail; it works with a mouse, touch and the keyboard (Enter or Space).

| Term                  | In plain words                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fabric                | The secure Matter network of your Attraccess installation: the devices that trust it and its keys. Each Matter app has its own fabric, and one device can belong to several at once.                                              |
| Sidecar               | A small separate service that talks Matter to the devices on behalf of Attraccess. It must be on the same network as the devices and keeps the fabric's keys.                                                                     |
| Commissioning         | Adding a Matter device to Attraccess, so Attraccess can control it. Attraccess checks the device, gives it the fabric's keys and reads which parts it has.                                                                        |
| Setup code            | The QR code or 11 or 21 digit number that comes with a new device. It proves you have the device in hand. Attraccess uses it once and never saves it.                                                                             |
| Sharing code          | A temporary code from another Matter app (Apple Home, Google Home, SmartThings, Home Assistant) for a device that app already controls. It works like a setup code for a few minutes. Matter also calls it a manual pairing code. |
| Recovery key          | Encrypts the fabric backups. Keep it somewhere safe outside Attraccess: restoring a backup needs the key it was made with.                                                                                                        |
| Part (endpoint)       | One device can have several parts that work on their own, for example the two sockets of a power strip. Attraccess switches or reads each part separately. In Matter a part is called an endpoint.                                |
| Attestation           | The check of the device's certificate, to make sure it is a genuine, certified Matter device. A device that fails it can only be added with a development override.                                                               |
| Reconciliation        | Compares the devices Attraccess knows with the devices the sidecar has and brings the list up to date. It never deletes a device.                                                                                                 |
| Claimed and unclaimed | Claimed devices are used by your installation and can be used in flows. Unclaimed devices are in the fabric but not in use yet.                                                                                                   |

## In this section

- [Architecture](plugins/matter/architecture.md): plugin plus sidecar, contract, errors and events
- [Administration Page](plugins/matter/admin-ui.md): the tabs under Devices → Matter, permissions, degraded states and the device lifecycle UI
- [Operator Guide](plugins/matter/operator.md): build and start the sidecar, configuration, connecting Attraccess
- [Data Model and Lifecycle](plugins/matter/data-model.md): nodes, endpoints, state and lifecycle
- [Backup and Recovery](plugins/matter/backup-restore.md): encrypted fabric backups and recovery
