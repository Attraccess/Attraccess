# WAGO recovery runbooks

<!-- llms-description: Six runbooks for operating the WAGO CC100 integration, such as credential compromise, broker outage and controller replacement. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Six scenarios for operating the WAGO CC100 integration. They link the existing procedures instead of repeating
them.

**Commissioning is destructive and there is no workload backup.** Installing the runtime replaces what is on the
controller and disables CODESYS permanently. No runbook here, and nothing in Attraccess, backs up or restores a
controller's previous applications or data. Save what you need yourself before commissioning.

## 1. Recover the Attraccess configuration and the runtime

**When:** the Attraccess server was restored from a backup, moved, or reinstalled, and controllers should keep working.

**Before you start:** the server restore needs the **same `AUTH_SESSION_SECRET`** as the original. The plugin encrypts
its stored secrets (managed SSH access, network-change payloads, credential-rotation recovery copies) with a key
derived from that value and the plugin ID (`apps/api/src/encryption/encryption.service.ts`,
`getPluginEncryptionKey`). With a different secret those rows cannot be decrypted and the affected controllers need
re-enrolment. Other server secrets are not needed to read WAGO data.

1. Restore the Attraccess database and files, and start the server with the original `AUTH_SESSION_SECRET`.
2. Keep the MQTT server entry configured in Attraccess unchanged. Controllers reconnect to the same broker with their saved credentials.
3. Wait for heartbeats. The server rebuilds its picture from heartbeats and retained state; controllers keep their accepted configuration while the server is down. Measurements are not retained: an unchanged reading has no value until the controller publishes it again, within about 30 s plus the device's poll interval ([publication cadence](plugins/wago/measurement-contract.md#publication-cadence)).
4. Compare each controller's applied revision with the published one under **Configuration · WAGO**. Publish nothing unless they differ.
5. A controller whose managed access cannot be decrypted: a normal removal stops, so use **Force delete**. The CC100 keeps its generated root password, which Attraccess can no longer reveal: reset it to factory settings before commissioning it again, see [scenario 4](#_4-replace-a-controller).
6. After the restore, check [diagnostics](plugins/wago/diagnostics.md) for stale controllers and for the dropped-message counters.

Existing procedure: [runtime recovery](plugins/wago/cc100-runtime.md#recovery) (container crash, reboot, invalid configuration).

## 2. Credential compromise

**When:** a controller's broker password, its enrollment secret or its SSH key may have leaked.

1. Rotate the controller's broker credential. There is no button for this in the interface: a resource manager with `resources.update` (Update Resources) calls `POST /api/wago/controllers/<id>/credentials/rotate` (`<id>` is the controller's numeric Attraccess ID) with the body `{"confirm": true}` as explicit consent. The runtime must advertise `credential-rotation-v1`. Details: [credential rotation](plugins/wago/credential-rotation.md). Until the controller ACL is narrowed (ATT-1057), the leaked credential can command that controller and replace its configuration ([threat model](plugins/wago/threat-model.md#_2-mqtt-authorization)), so rotate first.
2. If the rotation times out, retry it with `{"confirm": true, "retry": true}`: the saved credential and token are reused, the broker is not rotated again.
3. If the runtime does not advertise the capability, update it first (scenario 5). A controller claimed by an older version gets what it needs with its first rotation, over managed SSH, which restarts the runtime once. Without managed access, remove it and commission it again; if removal stops because managed access is missing, use **Force delete** (the CC100 may then need a factory reset).
4. Revoke a compromised unclaimed enrollment by cancelling the session. The enrollment credential also expires after 15 minutes; **Start enrollment again** issues a new one for an installed runtime that has not connected yet.
5. A leaked management SSH key cannot be replaced in place: [remove the controller](plugins/wago/cc100-runtime.md#remove-a-controller) and commission it again, which creates a new key. For a commissioning session without a registered controller, use **Restore previous SSH access (audited)** and commission again.
6. Rotate the broker administrator credentials yourself. Attraccess cannot do that.
7. Review the audit trail: [audit integration](plugins/wago/audit-integration.md).

The threat model lists what an attacker with a controller credential can and cannot do:
[threat model](plugins/wago/threat-model.md#_2-mqtt-authorization).

## 3. Broker outage

**When:** the MQTT broker is down, unreachable, or was replaced.

1. Expect commands to time out as for an offline controller, and expect each output to follow its disconnect policy (`hold`, `immediate`, `watchdog`). These are operational controls, not safety controls.
2. Restore the broker with the **same accounts and topic policies**. Controllers and the server reconnect on their own.
3. Verify the physical outputs before resuming normal operation.
4. Check retained state and the latest heartbeat in [diagnostics](plugins/wago/diagnostics.md).
5. If the broker was replaced and its accounts are gone, controllers cannot authenticate. Re-enrol each one (scenario 4).
6. Set the broker's maximum message size to 2 MiB. See [production support](plugins/wago/production-support.md#broker-settings).

Existing procedure: [broker loss](plugins/wago/cc100-runtime.md#broker-loss).

## 4. Replace a controller

**When:** a CC100 failed, or is being swapped for another unit.

1. Note the old controller's name, channel mapping and configuration **before** you remove it. Removal deletes its configuration revisions.
2. Make connected equipment safe, then [remove the old controller](plugins/wago/cc100-runtime.md#remove-a-controller). A reachable unit is cleaned up: runtime, image, credentials and managed SSH are removed and the factory root password is restored; the IP address and Docker stay. If the unit is dead or unreachable, removal stops; then use **Force delete**, which revokes its MQTT access and leaves the unit untouched (it may need a factory reset before reuse).
3. Commission the new CC100 with the guided workflow. This is **destructive**: it replaces the software and disables CODESYS, and nothing on the unit is backed up.
4. Copy the previous channel configuration to the new controller and publish it as a new revision. Review flow impact first.
5. If the new controller rejects the configuration with `configuration_limit_exceeded`, reduce it and publish a new revision. A new or reset controller has no saved accepted configuration, so it checks the configuration limits on every revision it receives, including a retained one published before those limits existed. A controller that already runs that revision skips them only because the revision and hash equal its saved one. Example: two built-in 879-3020 meters with all 131 readings enabled exceed the limit of 256 enabled channels; press **Recommended readings only** in each meter's settings and publish again.
6. Update flows that reference the old controller.
7. Verify the physical outputs before putting the controller back to work.

## 5. Runtime upgrade and rollback

**When:** a new runtime version is released, or a controller reports a software mismatch.

**After a server update that ships a new runtime:** managed CC100s update once, automatically. The installed runtime keeps
working until switch-over; outputs then follow their disconnect policies until the new runtime is confirmed
(`runtime-update-gate-v1`). **Unmanaged CC100s** (installed by hand, or enrolled before managed updates) are not updated
until someone updates them by hand.

1. Managed controller: let reconciliation run, or watch the **Software update** status. At most two updates run at once.
2. A failed update rolls back to the retained predecessor. Check the **Controller** card on the controller's **Settings** tab for the classified reason.
3. From switch-over until the server confirms the new image, commands are refused and outputs follow their disconnect policies; failed shutdowns keep readiness false and are retried.
4. Unmanaged controller: remove it and commission it again with the guided workflow (it is not migrated automatically), or follow the manual image steps in [runtime: roll back an image](plugins/wago/cc100-runtime.md#roll-back-an-image-or-configuration) with the new digest. Keep the previous digest and state volume until the new image is accepted.
5. Roll back a configuration by publishing the previous snapshot as a new revision. Never edit `state.json`.
6. Mixed versions: an older runtime keeps working with a newer server, and the other way round; drop counters appear only for runtimes advertising `bounded-messages-v1`.
7. Update runtimes older than `0.3.0` before relying on rejection reports. They publish rejection reports of any size, and the server ignores any controller message over 64 KiB or nested deeper than 8 levels. A very large rejection from such a runtime leaves the revision shown as published with no rejection.
8. Do not downgrade the server or the runtime to a version without disabled-channel (`enabled`) support while any channel is disabled: it rejects the stored configuration ("persisted configuration is invalid"). Before downgrading, publish a revision with every channel enabled, for example by rolling back to a revision from before readings were disabled.

## 6. Disaster recovery

**When:** the server, the broker and possibly controllers are lost together.

1. Rebuild in this order: broker, Attraccess server (restore the database and the original `AUTH_SESSION_SECRET`), then controllers.
2. Recreate the broker accounts and topic policies. Without them controllers cannot authenticate; recreate them through credential rotation if the controller is reachable, otherwise re-enrol.
3. Controllers that still run keep their accepted configuration and apply their disconnect policy while the broker is missing.
4. For a controller that was lost, replace it (scenario 4). Its previous workload cannot be restored.
5. Before putting anything back to work, check every output and the connected equipment.
