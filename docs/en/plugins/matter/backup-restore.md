# Matter: Backup and Restore

<!-- llms-description: Backing up and restoring Matter: the normal Attraccess database backup contains the whole fabric; the host secret key is required; what happens after restoring an older backup. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Matter has **no backup of its own**. The Matter fabric is stored in the Attraccess PostgreSQL database, so the normal [Attraccess backup](installation/backup-restore.md) (`pg_dump`) covers Matter completely. The sidecar keeps nothing on disk, so there is nothing to back up there.

> [!WARNING]
> The Matter values in the database are encrypted with a key derived from the [main secret](settings/security.md#main-secret) of Attraccess, which is in the storage directory. **A backup is only usable with the main secret of the same installation.** Back up the database and the storage directory together. Without the main secret the fabric cannot be read any more, and every device has to be factory-reset and commissioned again.

## What is in the database backup

- The Matter fabric with its keys, and everything else matter.js and the sidecar keep (encrypted).
- The connection settings: sidecar URL, service token (encrypted) and CA certificate.
- The history bookkeeping.
- The audit log with the Matter history.

Attraccess has no device names of its own: a device's name is the NodeLabel stored on the device, so restoring a backup does not rename any device. The encrypted matter.js storage only holds a copy of it.

## Restore

1. Restore the database and the storage directory as described in [Backup and Restore](installation/backup-restore.md).
2. Start Attraccess. It connects to the sidecar and attaches the storage. The sidecar needs no data of its own, so a new, empty sidecar works too.
3. Check **Devices → All devices** (filter **Comes from** = **Matter**) and **Settings → Matter**.

The sidecar advances its message counters and node ID allocator every time the storage is attached. A restored, older database therefore never reuses a counter or node ID.

### After restoring an older backup

A backup is a snapshot in time:

- **Devices that joined later are lost.** They still hold the Attraccess fabric. Factory-reset them and commission them again.
- **Devices removed later are listed again.** Remove them with **Force remove from fabric** if they do not answer.
- History entries written after the backup are gone, because the audit log is in the same database.

> [!WARNING]
> Do not run a restored copy of the database against your devices while the original is still running. Both would use the same fabric.

## Moving to a new server

Restore the database and the storage directory. Run a sidecar on the same network as the devices. If its address or token changed, enter the new ones under **Settings → Matter → Infrastructure**.

## Backups made by earlier releases

Earlier releases of the Matter plugin made their own encrypted backup files with a recovery key. **Those files cannot be restored any more.** See [Upgrading from an earlier Matter release](plugins/matter/operator.md#upgrading-from-an-earlier-matter-release).

See also: [Attraccess backup and restore](installation/backup-restore.md), the [operator guide](plugins/matter/operator.md) and the [data model](plugins/matter/data-model.md).
