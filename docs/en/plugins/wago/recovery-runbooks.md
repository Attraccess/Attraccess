# WAGO recovery runbooks

<!-- llms-description: Six runbooks for operating the WAGO CC100 integration, such as credential compromise, broker outage and controller replacement. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Six scenarios for operating the WAGO CC100 integration. They link the existing procedures instead of repeating them.

**The setup is destructive and there is no workload backup.** It replaces what is on the controller and disables CODESYS permanently. No runbook here, and nothing in Attraccess, backs up or restores a controller's previous applications or data. Save what you need yourself before the setup.

## 1. Recover the Attraccess configuration and the runtime

**When:** the Attraccess server was restored from a backup, moved or reinstalled, and controllers should keep working.

**Before you start:** the restore needs the **[main secret](settings/security.md#main-secret) of the original**, so restore the storage directory together with the database. The plugin encrypts its stored SSH keys and root passwords with a key derived from that value. With a different main secret they cannot be read.

1. Restore the Attraccess database and files, and start the server. The files include the original main secret (`secrets/`).
2. Keep the MQTT server entry in Attraccess unchanged. Controllers reconnect to the same broker with their saved logins.
3. Wait for heartbeats. Controllers keep their accepted configuration while the server is down. Measurements are not retained: an unchanged reading has no value until the controller publishes it again, within about 30 s plus the device's poll interval ([publication cadence](plugins/wago/measurement-contract.md#publication-cadence)).
4. Compare the **History · WAGO** of each controller with what runs on it. Apply nothing unless they differ.
5. A controller whose stored access cannot be read: SSH refuses passwords there, so reset the controller to its factory settings and then choose **Set up again**.
6. Check for stale controllers and [dropped messages](plugins/wago/diagnostics.md#dropped-messages).

Existing procedure: [runtime recovery](plugins/wago/cc100-runtime.md#recovery).

## 2. Credential compromise

**When:** a controller's MQTT password, enrollment secret or SSH key may have leaked.

1. MQTT password: open **Change connection** on the controller and save with the same server and address. The controller gets a new password and restarts its software. Do this first: the leaked login can command that controller and replace its configuration ([threat model](plugins/wago/threat-model.md#_2-mqtt-authorization)). For a controller that needs **Set up again**, do that instead.
2. Check for old logins named in a notice and delete them on the MQTT server.
3. Enrollment secret: it expires after 15 minutes. **Stop setup** revokes it at once.
4. SSH key: whoever has it has root access to that controller. Choose **Set up again**, which installs a new key and removes every other SSH key of root. Keys of other accounts on the controller stay: check those yourself.
5. Rotate the broker administrator credentials yourself. Attraccess cannot do that.
6. Review the [audit trail](plugins/wago/audit-integration.md).

## 3. Broker outage

**When:** the MQTT broker is down, unreachable or was replaced.

1. Expect commands to time out, and each output to follow its disconnect setting (`hold`, `immediate`, `watchdog`). These are operational controls, not safety controls.
2. Restore the broker with the **same accounts and topic permissions**. Controllers and the server reconnect on their own.
3. Verify the physical outputs before you resume normal operation.
4. Check the latest heartbeat.
5. If the broker was replaced and its accounts are gone, controllers cannot log in. Move each one with **Change connection** to the new MQTT server, or set it up again.
6. Set the broker's maximum message size to 2 MiB. See [production support](plugins/wago/production-support.md#broker-settings).

Existing procedure: [broker loss](plugins/wago/cc100-runtime.md#broker-loss).

## 4. Replace a controller

**When:** a CC100 failed or is being swapped for another unit.

1. Note the old controller's name, channel mapping and configuration **before** you remove it. Removal deletes its configuration history.
2. Make connected equipment safe, then [remove the old controller](plugins/wago/cc100-runtime.md#remove-a-controller). A reachable unit is cleaned up and gets the factory login back. If the unit is dead or unreachable, choose **Remove** anyway. When it has failed, the card also offers **Force delete**, which revokes its MQTT access and leaves the unit untouched (it may need a factory reset before reuse).
3. [Set up](plugins/wago/cc100-commissioning.md) the new CC100. This is **destructive**: it replaces the software and disables CODESYS, and nothing on the unit is backed up.
4. Copy the previous channel configuration to the new controller and apply it. Check the affected flows first.
5. If the new controller rejects the configuration with `configuration_limit_exceeded`, reduce it and apply again. A new or reset controller has no saved accepted configuration, so it checks the limits on every configuration it receives. Example: two built-in 879-3020 meters with all 131 readings enabled exceed the limit of 256 enabled channels; press **Recommended readings only** in each meter's settings and apply again.
6. Update flows that reference the old controller.
7. Verify the physical outputs before you put the controller back to work.

## 5. Runtime upgrade and rollback

**When:** a new runtime version is shipped, or an update failed.

Attraccess [updates controllers by itself](plugins/wago/cc100-runtime.md#software-updates). If the new version does not start and report in, the controller goes back to the old version on its own.

1. Watch the software state in the **Controller** card. At most two updates run at once.
2. After a failed update, check the reason and whether the old version is confirmed to be running. If the controller could not go back to the old version, it tries again at its next start: switch it off and on. Then choose **Try again** or **Set up again**.
3. A controller that needs **Set up again** is not updated until you do that.
4. To return to an earlier configuration, choose **Restore** in the history and **Apply to controller**. Never edit `state.json`.
5. Mixed versions: an older runtime keeps working with a newer server, and the other way round; dropped-message counts appear only for runtimes that report `bounded-messages-v1`.
6. Runtimes older than `0.3.0` publish rejection reports of any size, and the server ignores any controller message over 64 KiB or nested deeper than 8 levels. Update such a controller before you rely on rejection reports.
7. Do not downgrade the server or the runtime to a version without disabled-channel support while any channel is disabled: it rejects the stored configuration ("persisted configuration is invalid"). Before a downgrade, apply a configuration with every channel enabled.

## 6. Disaster recovery

**When:** the server, the broker and possibly controllers are lost together.

1. Rebuild in this order: broker, Attraccess server (restore the database and the storage directory with the original main secret), then controllers.
2. Recreate the broker accounts and topic permissions. Without them controllers cannot log in: move them with **Change connection** if Attraccess can reach them, otherwise set them up again.
3. Controllers that still run keep their accepted configuration and apply their disconnect settings while the broker is missing.
4. Replace a lost controller (scenario 4). Its previous workload cannot be restored.
5. Before you put anything back to work, check every output and the connected equipment.
