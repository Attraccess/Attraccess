# Companion PCs

<!-- llms-description: Install the Companion app on Windows, macOS or Linux PCs so that Attraccess locks and unlocks them with a session, and use idle time, open programs and USB devices in flows. -->

The **Companion app** turns a PC into a [device](devices/overview.md). The PC next to a laser cutter, for example, stays locked until somebody starts a session at the machine. So nobody without an introduction can use the machine's software, and you don't have to cut the power of the PC, which could damage its files. For an iPad, there is [an app of its own](devices/companion-ipad.md).

```mermaid
sequenceDiagram
  accTitle: A locked PC is unlocked by a session
  actor P as Person
  participant C as Locked PC
  participant A as Attraccess
  P->>C: signs in on the lock screen
  C->>A: start a session
  A-->>C: flow says: unlock
  P->>C: works
  P->>A: ends the session
  A-->>C: flow says: lock
```

## Set up a PC

![The page Add a new Companion PC or iPad with the download buttons, the setup instructions and a PC and an iPad that have just registered](../../_media/app/en/devices-companion.webp)

1. On the PC, open Attraccess → **Devices** → **All devices**, press **Add device** and choose **Companion PC or iPad**. Download the app, install it and start it. On a Mac, see [below](#install-on-a-mac).
2. **Set a PIN** with at least 4 characters. Everyone who looks after the PC needs it: the app asks for it before it opens its settings or quits. Keep it safe.
3. Enter the address of your Attraccess server and press **Connect**. If the page from step 1 is still open, the PC appears there under **New PCs and iPads**. It is in the list of all devices, too.
4. Choose the PC to open its page, and give it a name you recognize in the tab **Settings**. Two PCs cannot have the same name.
5. Tell Attraccess when to lock and unlock it, with a [flow](#unlock-a-pc-for-a-session).

The app speaks German on a PC set to German, and English on every other one. It starts when somebody logs in to the PC, and it installs [updates](#updates-of-the-app) from your Attraccess server by itself.

You need **Update Resources** (`resources.update`) to see the PCs, rename them and change their automatic sign-out. Adding a PC with its downloads, and the hint **Update available**, also need **Manage System Settings** (`system.settings.manage`). Deleting a PC also needs **Delete Resources** (`resources.delete`).

### Install on a Mac

1. Download **macOS (Apple Silicon)** for Macs with an M chip, **macOS (Intel)** for older ones.
2. Unzip the file and move **Attraccess Companion.app** to **Applications**.
3. Open it. macOS blocks it the first time: go to **System Settings** → **Privacy & Security** and choose **Open Anyway**.
4. The app asks for the permission **Accessibility**. Press **Grant** and allow it. Without it, the app cannot block mouse and keyboard while the PC is locked.

On a Mac, the app reports the program in front only if Apple's **Command Line Tools** are installed (`xcode-select --install` in the Terminal). Everything else works without them.

## Unlock a PC for a session

Open the flows of the machine and connect:

1. **Usage started** → **Control device**: the PC, **Unlock**.
2. **Usage stopped** → **Control device**: the PC, **Lock**, with **On failure** set to **Log and continue**. A PC that is switched off then does not keep a session from ending.

On a machine for several people, lock the PC only after the last session: add an [If on `activeSessions.after`](flows/payloads-variables-templates.md#active-sessions-on-shared-machines).

To end a forgotten session, connect **Device event** "Became idle" to [**End active session**](flows/node-types.md#end-usage-session).

## What people see on the PC

**While the PC is locked**, the lock screen covers all screens and shows the machine in Attraccess. People sign in there and start their session. If flows of several machines control the PC, they choose the machine from a list. After 30 seconds without input they are signed out again. You [change this time](#change-the-automatic-sign-out) for each PC.

**While it is unlocked**, only a small icon in the taskbar or menu bar remains:

| Icon  | Meaning                     |
| ----- | --------------------------- |
| Green | Unlocked                    |
| Red   | Locked                      |
| Gray  | No connection to Attraccess |

Its menu has **Open resource panel** (the page of the machine), **Settings** and **Quit**. Both **Settings** and **Quit** ask for the PIN, and the app cannot be quit while the PC is locked. The PC stays locked after a restart.

### Change the automatic sign-out

1. In Attraccess, open **Devices** → **All devices** and choose **Edit** in the ⋮ menu of the PC. To see only PCs, set **Comes from** to **Companion**.
2. Under **Companion**, enter the **Automatic sign-out (seconds)**, from 10 to 3600, and save.

The new time counts from the next time the lock screen loads, so nobody is thrown out. It cannot be switched off: otherwise the next person would work under the name of the one before.

### Unlock without a session

For maintenance, right-click the lock screen, choose **Admin Override…** and enter the PIN. The PC is unlocked and ignores Attraccess until you choose **Disable Admin Override** in the menu of the icon.

### Who used the PIN

The [audit log](settings/audit-log.md#use-of-the-pin-on-pcs-and-ipads) records when somebody enters the PIN, right or wrong, opens the PC with it, ends that again, changes the PIN, disconnects the PC or quits the app. It cannot say who it was. Without a connection, the PC keeps up to 500 entries and sends them later, and quitting the app does not wait for the server. PCs take no photos.

This needs **version 1.9.1** of the app or newer, and a server that knows these entries. Older apps keep working, but leave no entries.

> [!WARNING]
> Locking a PC keeps people from using it by accident. It does not stop a machine that is already running, and it is no protection against somebody who knows how to get around it.

### Settings of the app

| Setting                   | Meaning                                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Idle timeout**          | Minutes without mouse or keyboard until the PC counts as idle. 15 by default, 0 turns it off                                                                                         |
| **Report foreground app** | Tells Attraccess which program is in front                                                                                                                                           |
| **Report USB devices**    | Tells Attraccess when a USB device is connected or disconnected                                                                                                                      |
| **Change PIN**            | Sets a new PIN                                                                                                                                                                       |
| **Disconnect**            | Forgets the server. If entries for the audit log are still waiting, the app says so first. Connecting again registers the PC as a **new** device, which you must choose in the flows |

> [!NOTE]
> The program in front and connected USB devices can be personal data. Tell the people who use the PC, and turn off what you do not need.

## Updates of the app

The app installs a newer version from your Attraccess server by itself and starts again. An update carries the signature of the Attraccess project, and the app installs only updates that have it.

- **While the PC is locked**, nothing is installed. The update is installed after the PC is unlocked.
- **Updates from a server that you build yourself** are not installed automatically: they do not carry this signature, and the app shows the note described below. Install a new version of the app by hand.
- **On a Mac that was set up from a DMG file**, install the app [from the ZIP file](#install-on-a-mac) once by hand. After that it updates itself.
- **On Linux, the update from 1.8 to 1.9** can leave the app closed. Start it once by hand; until then Attraccess cannot lock this PC.

The note **Update not installed: not confirmed as coming from Attraccess** in the menu of the icon means that the server offered an update which the app could not confirm as coming from the Attraccess project. The installed app keeps running and stays connected. Ask the person who runs the server about the new version. If they confirm it, install it by hand. The note stays until a later update can be confirmed, or until you install the new version by hand. Restarting the app removes it only until the server offers the same update again.

## What flows can use

| State                     | Value                                                  |
| ------------------------- | ------------------------------------------------------ |
| **Locked**                | Yes or no: what Attraccess told the PC last            |
| **In use**                | Yes or no: mouse or keyboard used within the idle time |
| **App in the foreground** | The name of the program in front                       |

| Action     | What it does          |
| ---------- | --------------------- |
| **Lock**   | Shows the lock screen |
| **Unlock** | Removes it            |

If the PC is not connected, the action [fails](flows/device-nodes.md#when-a-node-fails), **but Attraccess remembers it**: the PC is locked or unlocked when it connects again. "Done" means that the command was sent; the PC does not confirm it.

### Events

| Event                                                 | `data` contains                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Became idle**, **Became active**                    | `idleSeconds`, usually `platform`                                               |
| **App in the foreground changed**                     | `appName`, `pid`, on macOS also `bundleId`                                      |
| **USB device connected**, **USB device disconnected** | `vendorId`, `productId`, and if known `manufacturer`, `product`, `serialNumber` |

A flow reads them for example as `{{device.data.appName}}`. The filters **Vendor ID** and **Product ID** of the USB events expect decimal numbers. Many tools show hexadecimal ones: `0x0403` is `1027`.

## When something does not work

| What you see                                           | Reason and help                                                                                                            |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| The PC is **Not reachable**                            | It is off, asleep or without a network, or the app does not run. On a Mac, the permission **Accessibility** may be missing |
| The PC is **Unknown**                                  | Attraccess has just started. Wait a minute                                                                                 |
| **No download available**                              | Your server has no app files                                                                                               |
| **Update available** in the settings of a PC           | The app is older than the server's and updates itself once unlocked. If it stays, see [Updates](#updates-of-the-app)       |
| Many PCs, some do not register                         | 20 PCs per network address register within 10 minutes, 60 per hour in total. The rest follow by themselves                 |
| With several API instances, a flow cannot reach the PC | Run a [single instance](devices/overview.md#several-api-instances)                                                         |

**Delete** in the ⋮ menu of a PC, in the list or on its page, ends its connection for good. Flows that use it are named first; their nodes then show an error.
