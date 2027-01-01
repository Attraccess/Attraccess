# WAGO CC100 Docker Runtime

<!-- llms-description: Day-to-day operation of a WAGO CC100: front panel and live controls, software updates, changing the connection, SSH access and removal. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

This page covers a controller after its [setup](plugins/wago/cc100-commissioning.md). Attraccess installs the runtime on the controller during the setup and keeps it up to date.

## Front panel configuration and live controls

The **Configuration · WAGO** tab of the controller's device page (`/devices/wago/<id>/configuration`) shows all four outputs (DO1–DO4, or X5 DIO1–DIO4 on the `751-9402`) and eight inputs. It also shows the commissioned variant's other terminals (analogue inputs and outputs, RTD, further DIO, CAN or DALI, depending on the model) under **Not supported yet**; they cannot be configured. Name a terminal to use it; clearing its name removes that binding. Terminal and device settings open in side drawers. RS-485 settings are shared across devices, while each Modbus device specifies its address, profile, polling interval, and serial or TCP link. Built-in profiles are read-only; Customize creates an editable copy, including register function codes, address bases and byte/word order.

Edits stay unapplied until **Apply to controller**. **Discard** restores the applied configuration. Applying asks first only when flows would break, and lists the affected parts and flows. The **History · WAGO** tab (`/devices/wago/<id>/history`) lists the versions; **Restore** loads one as unapplied changes. Your edits are kept as a draft on the server, so switching to another tab does not lose them.

Live controls require a current runtime advertising `front-panel-v1` and a matching applied revision. They always use applied channel identities and behavior, including while settings have unapplied edits. Manual commands are acknowledged MQTT commands with `source: "manual"`; the runtime reports `manualOutputChannelIds` in its retained state. The next successful flow command takes over that output. **Release** clears manual ownership without writing hardware or changing its current state; automatic pulse completion and disconnect policies still apply. Release does not restore a previous flow state.

Input inversion affects reported input state, guards and feedback. Modbus switches read coils using FC01 and holding registers using FC03; readback runs in the polling loop rather than blocking configuration acceptance or command acknowledgements. Modbus state is never inferred from a command alone. Polling uses each device's configured interval. The page refreshes received diagnostics every two seconds; this is a live polling view, not a push stream.

## The Controller card

Open the controller's device page and select **Settings**. The **Controller** card shows the status, the model and firmware, the software version with its state, and the connection (IP address and MQTT server). It offers **Change connection**, **Set up again**, **Show root password** and **Remove**.

The software is **up to date**, **updating** (old → new version) or **failed**.

## Software updates

Attraccess ships one runtime version. When a controller reports another version, Attraccess updates it by itself; there is nothing to start. It looks for such controllers about every 30 seconds and updates at most two at once. Only controllers that are online and have SSH access are updated.

The old software keeps working while the new version is transferred. Then the controller is unavailable for a few minutes. Before the old software stops, every output follows its [disconnect setting](#broker-loss). The new software refuses commands until every output is in its safe state.

If the new version does not start and report in, **the controller itself restores the old version**. It does this even when Attraccess cannot reach it, and also after a power cut during the switch.

A failed update shows what went wrong and whether the old version is running again. Attraccess says that it is running only when the controller confirmed it. If the controller could not be reached after the switch began, the card says that the result is not confirmed and updates this when the controller is back. Then choose one of:

- **Try again** repeats the update. Attraccess does not repeat a failed update for the same version by itself; a newer server version is tried automatically.
- **Set up again** installs the controller from scratch (about four minutes). It keeps the name, configuration and flows.
- **Details for support** shows the technical details.

A controller that cannot be reached before anything was changed is not marked as failed. It is updated when it is back.

## Change the connection

**Change connection** opens one dialog with the **IP address** and the **MQTT server**, and one **Save** button.

- **A new MQTT server:** the controller restarts its software and is unavailable for a few minutes. Outputs follow their disconnect settings. If it cannot log in to the new server, it returns to the old server by itself, and the card says why. Nothing is left half changed.
- **A new IP address:** Attraccess accepts it only if the controller there has the same SSH host key. Without another change, the software does not restart. The dialog changes where Attraccess connects; it does not configure the controller's network.
- **The same MQTT server and address:** Attraccess gives the controller a new MQTT password, which restarts the software.

After a change of server, Attraccess deletes the controller's old MQTT login. If it cannot, a notice names the login and the server. It keeps working on that MQTT server until you delete it there.

Updates, connection changes, the setup and removal never run at the same time on one controller.

## SSH access and root password

The setup gives Attraccess one SSH key with root access to each controller, sets a random root password and turns SSH login with a password off. The key and the password are stored encrypted. See the [threat model](plugins/wago/threat-model.md#_7-ssh-access) for what that means.

**Show root password** asks for confirmation, records the reveal in the [audit log](plugins/wago/audit-integration.md) and shows the password. It needs `resources.update` (Update Resources). SSH does not accept the password; it is for local access to the controller.

Before you put the controller into productive use, identify the physical or vendor recovery interface you can use and check that the root password works there. When both SSH access and the server are unavailable, do not assume that SSH, WBM or a serial console still works.

## Controllers set up before this change

A controller that was set up with an earlier version keeps its device, name, configuration, history and flows. Its card says that it needs **Set up again** for software updates and connection changes. Attraccess does not convert it and does not retry anything for it. Choose **Set up again** when it suits you (about four minutes). If Attraccess can no longer log in, reset the controller to its factory settings first: a controller that Attraccess set up usually refuses password logins over SSH. You can also remove such a controller.

## On the controller

The runtime runs in the Docker container `attraccess-wago` on a CC100 `751-9301`, `751-9401`, `751-9402` or `751-9403` with firmware 31 or 32. It does not use CODESYS and accepts no uploaded controller code. Its protocol version is `1.0.0`; the current runtime version is listed under [Compatibility](plugins/wago/production-support.md#compatibility).

- `/etc/attraccess-wago/runtime.env` holds the settings and the MQTT login of the setup.
- `/var/lib/attraccess-wago/state.json` holds the accepted configuration, output state, recent commands and the permanent MQTT login. The directory `/var/lib/attraccess-wago` is mounted into the container.
- Docker's restart policy is `no`. A boot hook starts the container after checking CODESYS, the exclusive access to the outputs and the narrow register access. See [commissioning platform software](plugins/wago/commissioning-platform.md#hardware-and-reboot-boundary).
- The last failed start check is kept in `/etc/attraccess-wago/supervisor.last-error`.

Both files contain credentials. Never copy them into tickets or support bundles. An Attraccess backup does not contain them.

### Enrollment

The setup creates a one-time MQTT login for discovery. The controller announces itself to `attraccess/wago/discovery/<hardware-id>`, Attraccess claims it within 15 minutes, returns a login of its own for this controller and revokes the discovery login.

### MQTT topics

With the default prefix, the runtime uses the topic root:

```text
attraccess/wago/v1/controllers/<hardware-id>/
```

It subscribes with QoS 1 to `configuration/desired` (retained) and `commands` (not retained). It publishes with QoS 1:

- `configuration/reported` (retained), with revision, content hash and validation errors
- `state` (retained), with connection state, accepted revision and hash, and output states
- `heartbeat` every 10 seconds (followed by `state`), with hardware ID, versions, capabilities and a sequence value
- `last-will`, published by the broker when the connection is lost without a disconnect
- `measurements` for configured measurement channels: on change, and at least about every 30 seconds
- `faults` when a measurement read or device write fails
- `acknowledgements` for accepted, duplicate or rejected commands

The controller connects with a 10-second MQTT keepalive and registers the last will. The broker publishes it at the latest about 15 seconds after the controller disappears, and Attraccess then marks the connection as lost at once. A controller without a heartbeat counts as stale after 25 seconds (90 seconds for runtimes without the 10-second heartbeat). Values of a stale controller are not available to flows: reading continues on **Unavailable**, and waiting does not match them.

If the broker refuses the login, for example while it restarts, the runtime tries again after 5, 10, 20 and 40 seconds, then every minute.

The logs are on the controller: `docker logs attraccess-wago`.

## Safety boundary

This runtime is **not safety rated**. It must not be used as an emergency stop, personnel-protection function, or replacement for certified safety circuits. Keep all official emergency-stop and safety circuits independent. A runtime fault, loss of MQTT, container crash, reboot, or configuration error must be treated as an operational fault, not proof of a safe state.

## Controllers in flows

A claimed controller with an applied configuration is a [device](devices/overview.md). You use it in flows with the [device nodes](flows/device-nodes.md), in flows of a resource and in global flows. The settings, outputs and results of the nodes are described there.

Every channel of the applied configuration is a **part** of the controller, with the name you gave it. Disabled channels are marked **(disabled)**.

| Channel         | States                                                            | Actions                                                 |
| --------------- | ----------------------------------------------------------------- | ------------------------------------------------------- |
| Switched output | **Output** (on or off, as the controller last reported it)        | **Turn on / turn off**, with the argument **Output on** |
| Pulsed output   | **Output**                                                        | **Trigger pulse**, with the configured length behind it |
| Digital input   | **Input** (on or off)                                             |                                                         |
| Measurement     | **Measured value** or **Counter reading**, in the configured unit |                                                         |

Every channel also has the event **Fault reported**. `device.data` then contains `code`, `message`, `streamId` and `sequence`.

### Switching outputs

> [!WARNING]
> Operational control only. Not safety rated, not an emergency stop, not personnel protection. See the [safety boundary](plugins/wago/safety-boundary.md).

- An action counts as done when the controller acknowledged it. Attraccess waits up to 30 seconds and never sends a command twice; only [after an interruption](devices/overview.md#after-an-interruption) it restores what flows set last. An acknowledgement says that the controller carried out the command, not that a machine started or stopped.
- A flow follows the **channel**, not a configuration revision. After you rename a channel, change other channels or apply a new revision, it keeps working. It also follows a changed physical assignment, so check that before you apply.
- The action fails before anything is sent when the channel was removed or disabled, is no longer an output, or no longer has the selected behavior. **Apply to controller** lists the affected flows before it changes anything.
- If several flows switch the same output, the last command wins. Attraccess allows this and shows a note.

On the **Inputs & outputs** front panel, select an output terminal to choose its behavior under **When a flow turns it on**: **Stay on until turned off** (switched) or **Pulse, then turn off automatically** (pulsed, with a **Pulse length (seconds)**). **If Attraccess is unreachable** sets its disconnect behavior. You can change an output between switched and pulsed at any time; select **Apply to controller** to send the change to the controller. Pulse duration, operational guards, feedback monitoring, and disconnect behavior belong to the controller configuration. Flows choose when the output is switched; they cannot override those settings or supply a different duration. Guards are checked and configured feedback is monitored for commands of either output behavior.

The version 1 snapshot format is unchanged: the `pulse` capability and a positive `pulse.durationMs` together define pulsed behavior. The command wire actions are `set` (with a boolean `value`) and `pulse`. A set command on a pulsed channel is refused, including set-off. Runtimes also reject incompatible direct MQTT commands with `unsupported_operation`; updating the plugin alone does not update the runtime on a controller. Internal pulse shutdown and the `immediate` and `watchdog` disconnect policies still turn outputs off.

### Reading channels

- All values are the ones the controller **reported last**; a controller cannot be asked. The nodes therefore offer no **Device, now**.
- Values are in the unit you configured for the channel, not in the thousandths the controller sends.
- When the controller is stale or disconnected, or its configuration is not confirmed, its values are **not available**. They are never 0 or off.

For example, let a flow start with **Device state changed** on an input and then read another channel with **Read device state**. To continue only after an input reports the expected state, put **Wait for device** behind **Control device**.

## Recovery

### Broker loss

The runtime marks the state as disconnected when its MQTT connection closes. Each configured output has a disconnect setting:

- `hold`: leave the output unchanged
- `immediate`: switch off at once
- `watchdog`: switch off after the configured timeout, counted from the start of the outage, also across a runtime restart

When the connection returns, pending watchdogs are cancelled. A software update and an MQTT server change apply the same settings. While no runtime process runs, nothing enforces a timeout; a `watchdog` that ends in that time switches its output off when the runtime starts again.

These are operational controls, not safety controls. Restore the broker connection, check the latest heartbeat, then verify the physical outputs before you resume normal operation.

### Rejected configuration

The controller keeps its last accepted configuration. The front panel shows the rejection until the next **Apply to controller**. Correct the settings and apply again. Do not edit the state file on the controller.

### The runtime does not run

Check power, network and broker first. `docker ps -a`, `docker logs attraccess-wago` and `/etc/attraccess-wago/supervisor.last-error` on the controller show why it does not start. Do not start the container with `docker start` or change its restart policy. If it cannot be fixed, choose **Set up again**.

After a controller restart, wait for a new heartbeat and check the outputs before you use them.

## Remove a controller

**Remove** in the **Controller** card (the **Delete** of the device page is not offered for a controller) undoes the setup before Attraccess deletes anything. It requires `resources.update` (Update Resources) and a controller that can be reached and has no other operation running. It:

1. switches every output off, onboard and Modbus, whatever its disconnect setting (`hold` and `watchdog` outputs too);
2. stops and removes the runtime, its image, its state and MQTT login, and the boot hook;
3. allows SSH login with a password again, removes Attraccess's SSH key and resets the root password to the WAGO factory default `wago`.

Then it revokes the MQTT logins and deletes the registration, its configuration history, its setup records and the stored access. IP address and Docker stay, and CODESYS is not re-enabled. The controller can be set up again, also by another Attraccess server, with the factory login. Change that password or keep the controller on a protected network until then.

Removal is never blocked by an MQTT login that cannot be deleted. A notice names the login and the MQTT server; the login **still works on that server until you delete it**. Delete the user and its permissions there.

If a step on the controller fails, removal stops, nothing is deleted in Attraccess, and the message names the step. Every step can be repeated. For a controller that cannot be reached, **Force delete** removes the registration and configuration history and revokes the MQTT logins without touching the controller. The controller then keeps the runtime, Attraccess's key and the generated root password. Attraccess keeps its encrypted access and uses it when the same controller is set up again, but it can no longer show the password: note it with **Show root password** first if you need it. A registration that was never claimed is removed without any access to the controller. Removal and force delete are audited separately.

## For contributors: runtime version

`runtimeVersion` in `apps/plugins/wago/cc100-runtime/manifest.json` must increase when runtime, shared contract or host deployment code changes. The `wago-runtime-version` CI job checks this; run it locally with `node scripts/release/check-wago-runtime-version.mjs origin/main`. Build the runtime locally with `pnpm nx run plugin-wago:install-runtime-dev` (needs Docker Buildx with ARMv7) or start the dev server with `pnpm serve --with-wago-runtime`.
