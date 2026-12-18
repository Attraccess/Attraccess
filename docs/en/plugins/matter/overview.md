# Matter

<!-- llms-description: The Matter plugin connects Attraccess to a separate Matter sidecar that talks to Matter devices; overview, prerequisites and links to the guides. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

The **Matter** plugin is the foundation for Matter smart-home device support in Attraccess. It connects to a separate
**Matter sidecar** process, which is the only part that runs the Matter stack. The Matter fabric is stored in the
Attraccess database. Commissioned devices are listed live with their
[standard capability profiles](plugins/matter/profiles.md) (switches, sensors, battery, energy) and normalized values.
Users with `matter.devices.command-direct` can send **test commands** (On, Off, Toggle, dimmer level) to a device from
its page or the API; see [Direct commands](plugins/matter/data-model.md#direct-commands). In
[flows](plugins/matter/flow-node.md) you control the devices, start from them, read their values and wait for them, for
example to bill a session from an energy counter. On/Off is not a machine-safety control.

> [!WARNING]
> **Deleting the plugin's data deletes the Matter fabric for good.** Uninstalling the plugin keeps its data, and so the
> fabric, however it was installed; installing it again continues with it. Only when you also choose to delete the
> plugin's data (in the removal dialog or later under **Data of removed plugins**) is the fabric deleted, and every
> device then has to be factory-reset. The Matter data is protected: deleting it needs the plugin name typed as
> confirmation. Take a [database backup](plugins/matter/backup-restore.md) first. Disabling or upgrading the plugin keeps
> the fabric. See [Disable, upgrade and uninstall](plugins/matter/data-model.md#disable-upgrade-and-uninstall).

## Prerequisites

- Attraccess 2.1.0-beta.0 or newer and the `matter` plugin, installed as described in
  [Installing Plugins](plugins/installing-plugins.md). It needs the permissions `PLUGIN_STORAGE` and `MANAGE_SECRETS`,
  `SEND_NOTIFICATIONS` and `READ_USERS` for battery notices, and `BLE_TRANSPORT` for commissioning over Bluetooth.
  Automatic updates never install a version that asks for more permissions than you approved: an administrator has to
  approve it first.
- Upgrading a 1.x (SQLite) installation does not move the plugin's data: the plugin starts empty on PostgreSQL and
  has to be set up again (see [Moving from SQLite to PostgreSQL](installation/updating.md#moving-from-sqlite-to-postgresql)).
- The **Matter sidecar**, a separate Node.js process or container (Node.js `>=26.13.0 <27`) that you build, secure
  and run yourself. Attraccess talks to it with a service token, over loopback or TLS. See the
  [Operator Guide](plugins/matter/operator.md).
- Network access from the sidecar to your Matter devices (mDNS and UDP) once a fabric exists.

## Where it appears

Matter has no sidebar item. Its devices are in the list of all devices (**Devices → All devices**, filter **Comes from** =
**Matter**), are added with **Add device** → **Matter device** and have the usual device page with the extra tabs
**Parts**, **Details** and **History**. What concerns Matter as a whole is the **Matter** section under **Settings**, with
tabs for the network (the fabric), Thread network, infrastructure (the sidecar connection settings), batteries, health
and software updates.

## On the resource page

People with **Manage Resources** see the Matter devices that a resource's flows use in the tile [Devices](devices/overview.md#devices-on-the-resource-page) of its detail page. **Needs attention** shows a device that is not reachable, has not reported in time, reports a fault or an alarm, has a weak battery or is no longer in the fabric. A sleeping device (one that saves power and reports rarely) is fine.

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
- [Devices in Flows](plugins/matter/flow-node.md): parts, values, lock events and commands in flows
- [Administration Page](plugins/matter/admin-ui.md): where Matter's pieces are (device pages and the Settings section), permissions and degraded states
- [Operator Guide](plugins/matter/operator.md): build and start the sidecar, configuration, connecting Attraccess
- [Data Model and History](plugins/matter/data-model.md): devices, names, state, commands and history
- [Backup and Restore](plugins/matter/backup-restore.md): Matter is part of the Attraccess database backup
