# Matter

<!-- llms-description: The Matter plugin connects Attraccess to a separate Matter sidecar that talks to Matter devices; overview, prerequisites and links to the guides. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **Matter** plugin is the foundation for Matter smart-home device support in Attraccess. It connects to a separate
**Matter sidecar** process, which is the only part that runs the Matter stack. The Matter fabric is stored in the
Attraccess database. Commissioned devices are listed live with their
[standard capability profiles](plugins/matter/profiles.md) (switches, sensors, battery, energy) and normalized values.
Users with `matter.devices.command-direct` can send **test commands** (On, Off, Toggle, dimmer level) to a device from
its page or the API; see [Direct commands](plugins/matter/data-model.md#direct-commands). Flows control devices,
start from them, read their values and wait for them with the [Matter flow nodes](plugins/matter/flow-node.md), for
example to bill a session from an energy counter. On/Off is not a machine-safety control.

> [!WARNING]
> **Deleting the plugin's data deletes the Matter fabric for good.** Uninstalling the plugin keeps its data, and so the
> fabric, however it was installed; installing it again continues with it. Only when you also choose to delete the
> plugin's data (in the removal dialog or later under **Data of removed plugins**) is the fabric deleted, and every
> device then has to be factory-reset. The Matter data is protected: deleting it needs the plugin name typed as
> confirmation. Take a [database backup](plugins/matter/backup-restore.md) first. Disabling or upgrading the plugin keeps
> the fabric. See [Disable, upgrade and uninstall](plugins/matter/data-model.md#disable-upgrade-and-uninstall).

## Prerequisites

- Attraccess 2.0 or newer and the `matter` plugin, installed as described in
  [Installing Plugins](plugins/installing-plugins.md). It needs the `PLUGIN_STORAGE` and `MANAGE_SECRETS`
  permissions, `SEND_NOTIFICATIONS` and `READ_USERS` for battery notices, and `TRIGGER_FLOWS`, with which
  devices start flows and the [resource page](#on-the-resource-page) finds the devices a resource's flows use. Version 0.5.3 adds the last three:
  an administrator has to approve them when updating, because automatic updates never install a version that asks for
  more permissions. Until then, the instance stays on the old version.
- Upgrading a 1.x (SQLite) installation does not move the plugin's data: the plugin starts empty on PostgreSQL and
  has to be set up again (see [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql)).
- The **Matter sidecar**, a separate Node.js process or container (Node.js `>=26.13.0 <27`) that you build, secure
  and run yourself. Attraccess talks to it with a service token, over loopback or TLS. See the
  [Operator Guide](plugins/matter/operator.md).
- Network access from the sidecar to your Matter devices (mDNS and UDP) once a fabric exists.

## Where it appears

An admin page under **Devices → Matter** in the sidebar, with tabs for devices, infrastructure (the sidecar connection
settings and the fabric), Thread network, commissioning, health and software updates.

## On the resource page

If the flows of a resource use a [Matter flow node](plugins/matter/flow-node.md), people with `resources.update`
**and** `matter.devices.read` get a **Matter devices** tile in the region **Running this machine** of its
[detail page](resources/resource-details.md). The tile says **Online**, **N of M offline** in red, or how many problems
there are, and names the devices. Its link opens the device page when the resource uses one device, otherwise the
**Devices** tab.

**Needs attention** lists, each with a button that leads to the fix:

| Item                                                                         | Colour | Button                  |
| ---------------------------------------------------------------------------- | ------ | ----------------------- |
| **… not reachable** (last sign of life) or **… reports a fault** (the fault) | red    | the device page         |
| **… has not reported in time** (stale)                                       | yellow | the device page         |
| **Battery of … needs attention** (charge)                                    | yellow | the device page         |
| **A flow uses a Matter device that is no longer in the fabric**              | yellow | the flow, node selected |

A sleeping device (one that saves power and reports rarely) counts as fine, and a device whose health is unknown is
not a problem either. While the sidecar is not connected, every device shows **Health unknown**, never offline, and the
drawer says why.

The drawer lists every device with its product, its health and its last sign of life, the flows that use it (each a link
to its node in the flow editor), and the devices that flows still name but that left the fabric. The tile refreshes
every 10 seconds.

Only the resource's own flows count, switched-off flows included; global flows do not. Nothing is stored for this: the
fabric remains the only record of the devices, and the node's settings are the only link to the resource.

## Matter terms in plain words

The admin page explains these terms where they first appear, in one visible sentence. A **?** button next to it opens
more detail; it works with a mouse, touch and the keyboard (Enter or Space).

| Term            | In plain words                                                                                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fabric          | The secure Matter network of your Attraccess installation: the devices that trust it and its keys. Each Matter app has its own fabric, and one device can belong to several at once.                                              |
| Sidecar         | A small separate service that talks Matter to the devices on behalf of Attraccess. It must be on the same network as the devices. It stores nothing itself.                                                                       |
| Commissioning   | Adding a Matter device to Attraccess, so Attraccess can control it. Attraccess checks the device, gives it the fabric's keys and reads which parts it has.                                                                        |
| Setup code      | The QR code or 11 or 21 digit number that comes with a new device. It proves you have the device in hand. Attraccess uses it once and never saves it.                                                                             |
| Sharing code    | A temporary code from another Matter app (Apple Home, Google Home, SmartThings, Home Assistant) for a device that app already controls. It works like a setup code for a few minutes. Matter also calls it a manual pairing code. |
| Part (endpoint) | One device can have several parts that work on their own, for example the two sockets of a power strip. Attraccess switches or reads each part separately. In Matter a part is called an endpoint.                                |
| Attestation     | The check of the device's certificate, to make sure it is a genuine, certified Matter device. A device that fails it can only be added with a development override.                                                               |

## In this section

- [Architecture](plugins/matter/architecture.md): who owns what, the contract, errors and events
- [Administration Page](plugins/matter/admin-ui.md): the tabs under Devices → Matter, permissions and degraded states
- [Operator Guide](plugins/matter/operator.md): build and start the sidecar, configuration, connecting Attraccess
- [Data Model and History](plugins/matter/data-model.md): devices, names, state, commands and history
- [Backup and Restore](plugins/matter/backup-restore.md): Matter is part of the Attraccess database backup
