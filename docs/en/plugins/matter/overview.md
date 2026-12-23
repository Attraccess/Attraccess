# Matter

<!-- llms-description: What Matter is, how Attraccess controls plugs, lights, locks and sensors with it, what you need, and the first steps. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Matter is a common language for smart devices. A plug, lamp, lock or sensor with the Matter logo works with Attraccess, whichever brand it is. You can switch machines with it, measure their energy, open doors and show sensor values.

```mermaid
flowchart LR
  accTitle: How Attraccess reaches Matter devices
  app[Attraccess] <--> sidecar[Matter sidecar: the interpreter]
  sidecar <--> plug[Plug]
  sidecar <--> lock[Door lock]
  sidecar <--> sensor[Sensor]
```

The **sidecar** is a small program that runs next to Attraccess. It translates between Attraccess and the devices, so it has to be in the same network as they are.

![A plug with its state, power and energy and the buttons to test it](../../../_media/app/en/matter-device.webp)

## What you need

- Attraccess 2.1 or newer with the **Matter** plugin. It needs no paid licence.
- The **sidecar**. The standard installation with Docker Compose already contains it (see [Operator Guide](plugins/matter/operator.md)).
- Devices with the Matter logo that use **Wi-Fi or a network cable**. Devices that only speak **Thread** can't be added yet.
- For new Wi-Fi devices: Chrome or Edge on a computer or Android phone near the device, or an Attractap reader near it.

## First steps

1. Install the plugin and [restart](plugins/installing-plugins.md#restart-to-apply-changes).
2. Check under **Settings → Matter → Infrastructure** that the sidecar is **Connected**.
3. [Set up Matter](plugins/matter/admin-ui.md#setting-up-matter) once.
4. [Add a device](plugins/matter/commissioning.md).
5. [Use it in a flow](plugins/matter/flow-node.md), for example to switch on a machine when somebody starts it.

> [!WARNING]
> Matter devices are for convenience, **not a safety function**. Never rely on them to protect people or machines.

> [!WARNING]
> If you delete the plugin's **data**, every device has to be reset and added again. Removing or updating only the plugin keeps it. Make a [backup](plugins/matter/backup-restore.md) first.

## Matter terms in plain words

| Term             | Meaning                                                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Fabric**       | The private network of trust between Attraccess and your devices. Every app has its own, and a device can belong to several.             |
| **Sidecar**      | The program that speaks Matter for Attraccess.                                                                                           |
| **Setup code**   | The QR code or the number with 11 or 21 digits on the device or its box. It proves that the device is yours. Attraccess never stores it. |
| **Sharing code** | A code from another app, such as Apple Home, that already controls the device. It is valid for a few minutes.                            |
| **Part**         | One device can have several parts that work on their own, such as the two sockets of a power strip.                                      |
| **Attestation**  | The check whether a device is genuine and certified.                                                                                     |

In the app, the **?** next to a term explains more.

## All pages

| I want to …                                     | Page                                                            |
| ----------------------------------------------- | --------------------------------------------------------------- |
| add, share or remove a device                   | [Adding, Sharing and Removing](plugins/matter/commissioning.md) |
| find my way around the device page and settings | [Devices and Settings](plugins/matter/admin-ui.md)              |
| know what a kind of device can do               | [What Matter Devices Can Do](plugins/matter/profiles.md)        |
| switch, measure and react automatically         | [Devices in Flows](plugins/matter/flow-node.md)                 |
| open doors                                      | [Door Locks](plugins/matter/door-locks.md)                      |
| be warned about empty batteries, smoke or water | [Batteries and Alarms](plugins/matter/batteries.md)             |
| decide who may do what                          | [Permissions](plugins/matter/permissions.md)                    |
| save everything or move to a new server         | [Backup and Restore](plugins/matter/backup-restore.md)          |
| run the sidecar                                 | [Operator Guide](plugins/matter/operator.md)                    |

For developers: [Architecture](plugins/matter/architecture.md) and [Data Model and History](plugins/matter/data-model.md).
