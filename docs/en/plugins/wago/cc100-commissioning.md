# Guided WAGO CC100 Commissioning

<!-- llms-description: How to set up a WAGO CC100 controller in Attraccess: find it on the network, confirm, wait, and what to do when the setup fails. -->

> [!NOTE]
> Only available when the **WAGO** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Use this guide to commission a WAGO CC100 `751-9301`, `751-9401`, `751-9402` or `751-9403` (see [Supported controller variants](#supported-controller-variants)) into an on-premises, air-gapped Attraccess installation. The local Attraccess server and controller must be on the same private network.

Setting up a controller takes two screens and then about 25 minutes of waiting.

> [!WARNING]
> The setup erases the controller. Its current program stops for good, CODESYS is permanently disabled and other workloads may be removed. Attraccess does not back up or restore anything. Switch off the equipment connected to the controller first.

## Safety boundary

The CC100 runtime is not safety rated. It is not an emergency stop, personnel-protection function, or replacement for certified safety circuits. Keep safety circuits independent of the controller and have a qualified person verify the physical assembly before you connect equipment or put it into operation.

## Supported controller variants

Attraccess reads the controller's identity after the SSH login and before it changes anything: `/etc/os-release`, `/etc/REVISIONS`, and the device-tree `model` and `compatible` entries under `/sys/firmware/devicetree/base/`. The model string and the first `compatible` entry must form one of the known pairs below; any other combination is refused as an unrecognised model. The detected model is stored with the controller and shown in the interface, for example "WAGO CC100 751-9403". Controllers set up before variant detection existed are recorded as `751-9301`.

| Order number                   | Device-tree model                    | First `compatible` entry              | Onboard I/O                                                                                                                    | Status in Attraccess                           |
| ------------------------------ | ------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `751-9301`                     | `CC100-751-9301`                     | `wago,stm32mp151-cc100-751_9301-1011` | 8 DI (X12), 4 DO 0.5 A (X5), 2 AI 0-10 V (X14), 2 AO 0-10 V (X6), 2 RTD Pt1000/Ni1000 (X13), RS-485 (X11), 2 Ethernet, microSD | Supported                                      |
| `751-9401`                     | `CC100-751-9401`                     | `wago,stm32mp151-cc100-751_9301-1013` | As `751-9301`, plus CAN/CANopen on X8                                                                                          | Supported (same DI/DO registers as `751-9301`) |
| `751-9402`, `751-9402/000-001` | `CC100-751-9401` (WAGO firmware bug) | `wago,stm32mp151-cc100-751_9301-1012` | 8 DI, 8 configurable DIO (X5), 2 AI, 2 AIO, 2 RTD, 2 RS-485 (X8, X11), TPM, USB-C                                              | Supported; X5 outputs need the X5 field supply |
| `751-9403`                     | `CC100-751-9403`                     | `wago,stm32mp151-cc100-751_9301-1018` | 8 DI, 4 DO, no AI, 2 AO, 2 RTD, RS-485, DALI (X14)                                                                             | Supported                                      |

The `751-9402` firmware reports the `751-9401` model string; Attraccess tells the two apart by the `-1012` `compatible` entry. Only the `wago,` vendor prefix, `cc100` and this DEVCONF suffix of the `compatible` entry are compared; the entries in the table come from the FW28 and FW30 images. The `751-9412/000-001` "Secure CC100" uses a separate firmware line and is not supported. Any other model is refused.

All supported variants must run firmware `04.09.01(31)` or `04.10.06(32)`; see [FW31 support boundaries](plugins/wago/fw31-support.md#firmware-policy-for-all-variants). `751-9301`, `751-9401` and `751-9403` share the same digital input and output registers, so Attraccess drives all three with the same runtime hardware profile. On each of them you can configure DI1 to DI8, DO1 to DO4 and Modbus RTU over RS-485. The front panel shows the variant's other terminals (analogue inputs and outputs, RTD, CAN, DALI) under **Not supported yet**; they cannot be configured.

The `751-9402` runs its onboard I/O on a Cortex-M4 coprocessor. Linux reaches it through the shared-memory device `UIO_SHM` (link `/dev/ONBOARD_IO`). The Attraccess runtime drives that shared memory directly, using the same protocol as WAGO's firmware library (version 3, identical in firmware 31 and 32). The setup passes `/dev/ONBOARD_IO` into the runtime container. On the `751-9402` you can configure:

- X12 DI1 to DI8 as inputs.
- X5 DIO1 to DIO4 as digital outputs. They are the same four output channels as DO1 to DO4 on the other variants.
- Modbus RTU over RS-485 on X11.

The direction of a DIO terminal cannot be chosen yet; DIO1–DIO4 are outputs only. The shared-memory layout of the `751-9402` is documented in the repository's `apps/plugins/wago/cc100-runtime/HARDWARE.md`.

X5 DIO5 to DIO8, the analogue inputs, AIO1 and AIO2, RTD/PT1 and PT2, and RS-485 on X8 are shown under **Not supported yet**.

> [!WARNING]
> The X5 outputs of the `751-9402` switch the 24 V field supply on X5 Uin+ (pin 1) and 0 V (pin 2). Without that supply the outputs stay off; the controller and its inputs still work. The `751-9301` does not need it.

While the Attraccess runtime holds the coprocessor's write permission, WAGO's I/O check in WBM cannot take control of the outputs. This is WAGO's own exclusivity rule. Removing the controller from Attraccess releases it.

## Before you start

- Connect the controller to power and, at X1 or X2, to the same private network as Attraccess (`10.0.0.0/8`, `172.16.0.0/12` or `192.168.0.0/16`). A controller needs up to two minutes to start.
- Give it a fixed IPv4 address (a static address or a DHCP reservation for its MAC address). Attraccess keeps reaching it at the address used during the setup.
- The controller needs firmware `04.09.01(31)` or `04.10.06(32)`; see [FW31 support boundaries](plugins/wago/fw31-support.md#firmware-policy-for-all-variants).
- Choose the MQTT server the controller uses in the WAGO settings (**Default MQTT server**). If only one MQTT server is configured, it is used. The controller must be able to reach it, so it cannot be `localhost`. With TLS and a private CA, import the CA certificate in the MQTT server settings.
- The controller needs about 100 MB of free space and must start from its internal memory. A controller that starts from a microSD card is refused: switch it off, remove the card and switch it on again.
- The controller needs no Internet access and no container registry. The software it runs comes with the Attraccess server. For local development, run `pnpm nx run plugin-wago:install-runtime-dev` once and restart the API, or start the dev server with `pnpm serve --with-wago-runtime`.

## Commission a controller

1. Open **Devices → All devices → Add device → WAGO controller**. Attraccess searches the network by itself and shows a card for every controller it finds. Select yours and choose **Continue**.
2. If the factory password and any login Attraccess kept do not work, Attraccess asks for the password that is set on the controller. It is used for this setup only and is never saved. A controller that was set up before, by another Attraccess installation too, has such a password. If nobody knows it, reset the controller to factory settings.
3. Attraccess checks the model, the firmware, the storage and whether the controller reaches the MQTT server. Nothing on the controller has been changed at this point. Use **Make its light blink** to see which controller you are about to set up, enter a **Name** and choose **Erase and set up**.
4. Wait. The page shows the progress through four steps: checking, preparing, installing and connecting. You can leave the page; you are notified when the setup is done or has failed. Keep the controller switched on.
5. Choose **Set up connections** to tell Attraccess what is connected to each input and output, or **Later**. Check that each configured input and output is the terminal you expect before you connect equipment.

### Return to a setup

Open **Add device → WAGO controller** again. Running and failed setups are listed under **Unfinished setups**; choose **Open** to see the progress or what to do next. The notification about a failed setup opens it too.

### If your controller is not listed

Choose **Not listed?** and enter its address. A field for the network range appears only when Attraccess cannot work out which network to search, for example when it runs in a container and no address in your network is configured. An entered range may be at most a `/22`, for example `192.168.0.0/22`. Attraccess searches at most 4096 addresses.

Only private IPv4 addresses work: `10.0.0.0/8`, `172.16.0.0/12` and `192.168.0.0/16`. Link-local addresses (`169.254.x.x`) are not supported.

A controller that Attraccess already manages is shown as **Already set up** and cannot be chosen. If it got a new address, Attraccess still recognises it and refuses to set it up again. [Change its address in its settings](plugins/wago/cc100-runtime.md#change-the-mqtt-server-or-stored-ssh-address) instead.

Attraccess recognises a WAGO controller by its web page. It sends no login to a device it has not recognised, and none before you have selected it.

### Stop a setup

**Stop setup** works at any time. Before the controller is erased, nothing has changed. After that, Attraccess removes what it installed and leaves a login you know: the factory password, or the password the controller had. The previous program does not come back.

If the controller cannot be cleaned up, for example because it cannot be reached, the setup is closed anyway. The controller may then still have the random root password of the setup, so you may not be able to log in to it. The next setup in this Attraccess removes what is left; otherwise reset the controller to factory settings.

A restart of Attraccess does not lose a setup: it continues by itself.

## Error messages

A failed setup says what happened and what to do, and offers one main button. **Try again** removes the leftovers of the earlier attempt by itself. **Details for support** shows the step, a reason code, the model, firmware, address and time, with a **Copy** button. The same reason is in the server log. Passwords, keys and controller output are never part of it.

| Reason code                                                                                  | What to do                                                                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `controller-unreachable`                                                                     | Check power and network cable, wait two minutes, then try again.                                                                      |
| `not-a-wago-controller`                                                                      | The device at this address is not a WAGO controller. Check the address.                                                               |
| `unsupported-model`, `unsupported-firmware`                                                  | Use a supported model and firmware 31 or 32.                                                                                          |
| `password-refused`                                                                           | Enter the password that is set on the controller. If you do not know it, reset the controller to factory settings.                    |
| `already-set-up`                                                                             | If only the address changed, change it in the controller's settings. To set the controller up again, remove it from Attraccess first. |
| `controller-changed`                                                                         | **Try again** met another controller at this address, or the controller was reset. Search again and select the controller.            |
| `controller-tools`                                                                           | Reset the controller to factory settings, then try again.                                                                             |
| `login-rights`                                                                               | Use `root` or a user that may use `sudo`.                                                                                             |
| `not-enough-storage`                                                                         | Free space on the controller or reset it to factory settings, then try again.                                                         |
| `sd-card`                                                                                    | The controller starts from a microSD card. Switch it off, remove the card, switch it on again, then try again.                        |
| `mqtt-not-chosen`                                                                            | Choose a default MQTT server in the WAGO settings.                                                                                    |
| `mqtt-invalid`, `mqtt-certificate`                                                           | Correct the MQTT server settings or its certificate.                                                                                  |
| `mqtt-no-provisioner`                                                                        | Check that the MQTT server runs and has credential management set up.                                                                 |
| `mqtt-localhost`, `mqtt-unresolvable`, `mqtt-unreachable`                                    | Use an address the controller can reach, and check port and firewall.                                                                 |
| `runtime-missing`                                                                            | Update or reinstall the WAGO plugin.                                                                                                  |
| `codesys-stop-failed`, `docker-start-timeout`, `host-key-replacement`, `service-not-started` | Switch the controller off and on, wait two minutes, then try again.                                                                   |
| `clock`                                                                                      | Set the time on the controller and the server.                                                                                        |
| `transfer-failed`, `connect-timeout`, `secure-access-failed`                                 | Check the network and the MQTT server, keep the controller on, then try again.                                                        |
| `controller-busy`                                                                            | Wait until the other action on this controller is done.                                                                               |
| `interrupted-by-update`                                                                      | Attraccess was updated during the setup. Try again.                                                                                   |
| `step-failed`                                                                                | Try again. If it keeps happening, send the details to support.                                                                        |

## What happens on the controller

After you choose **Erase and set up**, Attraccess:

1. installs a temporary login key of its own, so your password does not have to be kept,
2. removes what an earlier setup or an earlier Attraccess server left,
3. replaces [factory host keys](#factory-host-keys),
4. stops and permanently disables CODESYS and prepares Docker and the narrow access to the onboard I/O,
5. transfers the Attraccess runtime, checks the controller's clock, starts the runtime with a one-time MQTT login, creates a dedicated management account and sets a new random root password, which Attraccess stores encrypted,
6. registers the controller, waits for its live values, removes the temporary key and, as the last step, ends root login with a password over SSH. The controller restarts for this; the setup is done when its live values arrive again.

The MQTT login is created only after the software has been transferred. A registered controller whose setup did not finish keeps its device, name and configuration when it is set up again. If Attraccess still has access from managing the controller before, for example after a **Force delete**, the setup uses it to log in.

### Factory host keys

WAGO's firmware ships the same public placeholder SSH host keys on every controller. Firmware `04.09.01(31)` never replaces them; firmware `04.10.06(32)` replaces them when it starts, except on the first start after a firmware update. Attraccess never keeps one of them: the setup creates new keys on the controller.

The first key Attraccess sees is the one it trusts from then on. What that means is described in the [threat model](plugins/wago/threat-model.md).

### Recover after latched containment

The boot hook on the controller keeps the runtime enabled after a failed check and retries once containment is verified; the last failure is in `/etc/attraccess-wago/supervisor.last-error`. Hooks installed by older releases removed the enablement and stay disabled. In that case [remove the controller](plugins/wago/cc100-runtime.md#remove-a-controller) and set it up again. Removing also deletes its configuration revisions, so note the configuration first.

## After the setup

- Live values, configuration, commands, runtime updates, credential rotation, MQTT server or address changes and removal are on the controller's device page.
- **Recovery tools** in the **Controller** card on the controller's **Settings** tab reveals the root password (recorded in the audit log), retries the access or retries a runtime update.
- Keep the clocks of controller and server synchronized with NTP. Attraccess accepts up to five seconds of positive clock skew; a controller with a clock that is further off can appear offline.

### Configuration through the API

The following endpoints are **developer integration references only** and require `resources.update`:

1. Save the complete Desired Configuration to `POST /api/wago/controllers/:id/configuration/draft` with `{ "snapshot": { ... } }`. A draft saved through the UI is also valid input to the following steps.
2. Validate it with `POST /api/wago/controllers/:id/configuration/validate`. Stop and correct every returned validation error.
3. Review the resulting changes with `POST /api/wago/controllers/:id/configuration/review`. Confirm the returned `diff` is intended and retain the returned draft `reviewedHash`.
4. Publish the reviewed draft with `POST /api/wago/controllers/:id/configuration/publish`. Record the returned `revision` and `contentHash`; Attraccess publishes that Desired Configuration to the controller.
5. Poll `GET /api/wago/controllers/:id/configuration/revisions` until the recorded revision has `state: "applied"`, a non-empty `reportedAt`, and the same `contentHash` returned at publish. If its state is `rejected`, stop, correct the complete Desired Configuration, and repeat the workflow with a new revision.

Also confirm a current heartbeat and the expected runtime version. An applied configuration report proves acceptance of that revision, not physical hardware readiness or output feedback. Do not operate equipment based on an API response alone.

## Current release limitations

- A setup that succeeded does not say anything about the physical wiring. Verify every output before you connect equipment.
- Preexisting CODESYS applications and other workloads are not preserved.
- Custom runtime uploads are not supported.
