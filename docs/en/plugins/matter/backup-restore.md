# Matter: Backup and Restore

<!-- llms-description: Your normal Attraccess backup already contains Matter. Which key you need to restore it, and what to do with devices after restoring an older backup. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

You don't need a separate backup for Matter. Everything is in the Attraccess database, so your normal [Attraccess backup](installation/backup-restore.md) contains it. The sidecar stores nothing.

```mermaid
flowchart LR
  accTitle: What you need to restore Matter
  db[Database backup] --> restored[All devices are back]
  key[The storage folder with the main secret] --> restored
```

> [!WARNING]
> **A backup only works together with the [main secret](settings/security.md#main-secret) of the same installation**, which is in the storage folder. Back up both together. If you lose it, every device has to be reset and added again.

## Restore

1. [Restore the database and the storage folder](installation/backup-restore.md) of the same backup.
2. Start Attraccess and the sidecar. The sidecar can be new and empty.
3. Open **Settings → Matter → Health** and check that everything is **Healthy**.
4. Check your devices under **Devices → All devices**.

> [!WARNING]
> Never run a restored copy next to the original with the same devices. Both would think that they control them.

## If the backup is older

| What happened after the backup | What to do now                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| You added a device             | It is missing. Reset it to factory settings and [add it again](plugins/matter/commissioning.md). |
| You removed a device           | It is listed again. [Remove it](plugins/matter/commissioning.md#removing-a-device) once more.    |
| A device was used              | The history since the backup is gone. The device keeps working.                                  |

## Moving to a new server

1. Restore the database and the storage folder on the new server.
2. Run a [sidecar](plugins/matter/operator.md) in the same network as the devices.
3. If its address or token has changed, enter the new ones under **Settings → Matter → Infrastructure**.

Backup files that the Matter plugin itself made in the past, with a recovery key, can't be restored any more. See [Upgrading from an earlier Matter release](plugins/matter/operator.md#upgrading-from-an-earlier-matter-release).
