# Matter: Devices and Settings

<!-- llms-description: Where Matter is in Attraccess: set it up once, look at, test, rename or remove a device, and what the tabs in the settings are for. -->

> [!NOTE]
> Only available when the **Matter** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Matter has no entry of its own in the sidebar. Its devices are listed with all others, and everything else is a section in the settings.

| I want to …                                 | Where                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| see all Matter devices                      | **Devices → All devices**, filter **Comes from: Matter**                       |
| add a device                                | **Add device → Matter device** (see [Adding](plugins/matter/commissioning.md)) |
| look at, test, rename or remove a device    | The page of the device                                                         |
| check the connection, batteries and network | **Settings → Matter**                                                          |

## Setting up Matter

Do this once, before the first device. It creates the **fabric**, the network of trust that all your devices join.

1. Open **Settings → Matter**.
2. Select **Set up Matter**.
3. Select **Create fabric**.

![The dialog Set up Matter with the button Create fabric](../../../_media/app/en/matter-set-up.webp)

There is nothing to write down: the fabric is stored in the database of Attraccess and is part of every [backup](plugins/matter/backup-restore.md). You need the permission **Manage Matter devices**.

If the button is missing, look at the notice at the top of the page: usually the sidecar is [not connected](#if-the-sidecar-is-not-connected).

## The page of a device

![A plug with its state, power and energy and the buttons to test it](../../../_media/app/en/matter-device.webp)

| Tab                  | What you find there                                                            |
| -------------------- | ------------------------------------------------------------------------------ |
| **Overview**         | Current values, **Read now** and buttons to test it                            |
| **Settings**         | Its name, sharing and removing                                                 |
| **Flows**            | Which flows use it                                                             |
| **Parts · Matter**   | Every part with all values and controls                                        |
| **Details · Matter** | Manufacturer, serial number, software, health, and other apps that control it  |
| **History · Matter** | What happened to it and where it came from: Attraccess, another app or by hand |

A value the device does not report reads **unknown**, never 0.

| Status          | Meaning                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------- |
| **Reachable**   | Everything is fine.                                                                       |
| **Sleeping**    | It saves battery and reports only now and then. This is normal.                           |
| **Stale**       | It has not reported for longer than expected. Check its power and Wi-Fi.                  |
| **Unreachable** | It does not answer. A battery device may take up to about 90 minutes until this is shown. |
| **Faulted**     | It reports a problem, for example a jammed lock.                                          |

### Testing a device

> [!WARNING]
> The controls switch the real device at once. A connected machine may start.

1. Open **Parts · Matter**.
2. Select **Unlock test controls**, tick the box and confirm.
3. Use the controls. Below them you see whether the device confirmed the command.
4. Select **Lock test controls**, or just leave the page.

A door lock asks again every time before it opens. If no answer comes in time, the device may have switched or not. Attraccess never repeats a command from these controls by itself. Only what flows set last is [restored after an interruption](devices/overview.md#after-an-interruption), and never a command to a lock. You need the permission **Send direct Matter commands**.

### Renaming a device

1. Open **Settings** on the page of the device.
2. Change the **Name** and select **Save**.

The name is stored on the device itself, so other apps see it too. The device has to be reachable, and some devices don't allow it. A name can have up to 32 characters, fewer with umlauts.

### Sharing and removing

See [Sharing](plugins/matter/commissioning.md#sharing-a-device) and [Removing a device](plugins/matter/commissioning.md#removing-a-device).

## Settings → Matter

| Tab                  | What you find there                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| **Network**          | The fabric and whether it is set up                                                            |
| **Thread Network**   | Hints on Thread. Attraccess can't add Thread devices yet.                                      |
| **Infrastructure**   | The connection to the sidecar, and when to warn about [batteries](plugins/matter/batteries.md) |
| **Batteries**        | [All batteries](plugins/matter/batteries.md), the emptiest first                               |
| **Health**           | Whether everything runs: sidecar, storage, fabric and devices                                  |
| **Software Updates** | The software version of each device. Install updates with the app of its manufacturer.         |

You only see the tabs you have the [permission](plugins/matter/permissions.md) for.

## If the sidecar is not connected

Then devices can't be read or switched, and a notice at the top says why. Attraccess tries again by itself; **Retry now** tries at once.

| Notice                                 | What to do                                                           |
| -------------------------------------- | -------------------------------------------------------------------- |
| **Matter is not set up**               | Enter the address and token of the sidecar under **Infrastructure**. |
| **Matter sidecar unreachable**         | Check that it runs and that the firewall lets it through.            |
| **Matter sidecar rejected the token**  | Use the same token for Attraccess and the sidecar.                   |
| **Matter sidecar is incompatible**     | Update sidecar and plugin to matching versions.                      |
| **Matter connection is misconfigured** | Check address and certificate.                                       |

The [Operator Guide](plugins/matter/operator.md#if-something-does-not-work) explains each step.
