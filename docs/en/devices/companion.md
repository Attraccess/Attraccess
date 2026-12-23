# Companion PCs

<!-- llms-description: Connect Windows, macOS and Linux PCs with the Companion app and use them as devices in flows: lock and unlock, idle, app in the foreground, USB devices, and the limits. -->

The Companion app runs on a PC and connects it to Attraccess. The PC is then a [device](devices/overview.md): flows can lock and unlock it, and react when it is idle, when another program is opened or when a USB device is plugged in. Typical use: the PC at a laser cutter or a CAD workstation is unlocked only while somebody has a session.

## Connect a PC

1. Open **Devices** → **Companion** (`/devices/companion`). You need **Manage Resources**.
2. Download the app for Windows, macOS or Linux, install it on the PC and start it. On macOS:
   1. Download the file that fits your Mac: **macOS (Apple Silicon)** for Macs with an M chip, **macOS (Intel)** for older Macs.
   2. Unzip it and move **Attraccess Companion.app** to your **Applications** folder.
   3. The app is not notarized by Apple, so macOS blocks it on first launch. Try to open it once, then go to **System Settings** → **Privacy & Security** and choose **Open Anyway**.
3. Enter the address of your Attraccess server in the setup wizard. The PC registers itself and appears in the table **Registered Devices**.
4. Open the menu in its row and choose **Edit** to give it a name you recognize.

When you set up many PCs at once, up to 20 PCs with the same IP address register within 10 minutes, and up to 60 per hour in total. The others wait and try again by themselves. Leave the app running on them until setup is complete.

A Mac with a Companion app installed from the earlier DMG does not update itself to the ZIP version. Install the ZIP once as in step 2 and replace the app in **Applications**; later updates install by themselves.

The PC is now under **Devices** → **All devices** and in the device list of every flow node. It keeps its place in flows when you rename it.

**Delete** ends the connection and the PC can no longer connect. Flow nodes that use it show an error and fail.

## Automatic sign-out at the lock screen

People sign in at the lock screen of the PC to start a session. When nobody uses the lock screen for 30 seconds, it signs them out. Change the time for each PC with **Edit** in its row: 10 to 3600 seconds. It cannot be switched off. The new time applies the next time the lock screen loads, without restarting the app.

## Language

The app is in German on a PC set to German, and in English on every other one.

## What flows can use

### States

| State                     | Values                                                                        |
| ------------------------- | ----------------------------------------------------------------------------- |
| **Locked**                | Yes or no. This is what Attraccess told the PC last, not a look at its screen |
| **In use**                | Yes or no: whether somebody used mouse or keyboard within the idle time       |
| **App in the foreground** | The name of the program in front                                              |

The PC reports these values by itself. It cannot be asked, so **Read device state** always gives the last reported value. After the PC connects, **In use** and **App in the foreground** are not available until its first report. "Not available" is not "not in use".

### Events

| Event                                                 | `data` contains                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Became idle**, **Became active**                    | `idleSeconds`, usually `platform`                                               |
| **App in the foreground changed**                     | `appName`, `pid`, on macOS also `bundleId`                                      |
| **USB device connected**, **USB device disconnected** | `vendorId`, `productId`, and if known `manufacturer`, `product`, `serialNumber` |

In a flow you read them for example as `{{device.data.appName}}`. The USB events have the filters **Vendor ID (decimal)** and **Product ID (decimal)**. Tools often show these IDs as hexadecimal numbers: convert them first (`0x0403` is `1027`).

The PC counts as idle after 15 minutes without input. You change this in the **Settings** of the app, in its menu in the system tray. There you also turn off what the PC should not report.

> [!NOTE]
> The name of the program in front and connected USB devices can be personal data. Tell the people who use the PC, and turn off what you do not need.

### Actions

| Action     | What it does                                               |
| ---------- | ---------------------------------------------------------- |
| **Lock**   | Shows the lock screen of the Companion app over everything |
| **Unlock** | Removes it                                                 |

The PC does not confirm. **Done** means that the command was sent to a connected PC. If the PC is not connected, the node takes the failure (see [When a node fails](flows/device-nodes.md#when-a-node-fails)), **but Attraccess remembers the command**: the PC is locked or unlocked when it connects again. `device.data.delivered` is `true` or `false` accordingly.

> [!WARNING]
> Locking a PC keeps people from using it by accident. It does not stop a machine that is already running, and it is no protection against somebody who knows how to get around it.

## Example: unlock a PC for a session

1. **Usage started** → **Control device**: the PC, **Unlock**.
2. **Usage stopped** → **Control device**: the PC, **Lock**, with **On failure** set to **Log and continue**. A PC that is switched off then does not keep a session from ending, and it is locked when it comes back.

On a machine for several people, lock the PC only after the last session: add an [If on `activeSessions.after`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines).

To end a forgotten session, connect **Device event** "Became idle" to [**End active session**](flows/node-types.md#end-usage-session).

## Status of a PC

| Status            | Meaning                                                              |
| ----------------- | -------------------------------------------------------------------- |
| **Reachable**     | The app is connected                                                 |
| **Not reachable** | The PC is off, asleep or without a network, or the app does not run  |
| **Unknown**       | Attraccess started less than a minute ago and the PC is not back yet |

## Several API instances

A PC is connected to exactly **one** Attraccess API instance. With several instances, a flow that runs on another one cannot reach the PC. Run a single API instance when you use Companion PCs.

## See Also

- [Devices](devices/overview.md) -- What a device is
- [Device Nodes](flows/device-nodes.md) -- Use PCs in flows
- [Branding](setup/branding.md) -- Colors of the Companion app
