# Companion for iPad

<!-- llms-description: Build, sign and install the Companion app on a supervised iPad so that Attraccess locks and unlocks it with a session, and what happens when the app is closed at the end of a session. -->

The **Companion app for iPad** turns an iPad into a [device](devices/overview.md), like the [Companion app on a PC](devices/companion.md). The iPad stays locked on the page of your machine until somebody starts a session. Then it opens and can be used like any other iPad.

```mermaid
sequenceDiagram
  accTitle: An iPad is unlocked by a session and locks itself at the end
  actor P as Person
  participant I as iPad
  participant A as Attraccess
  P->>I: signs in and starts a session
  I->>A: start
  A-->>I: flow says: unlock
  P->>I: uses other apps
  P->>I: opens the Attraccess app again and stops
  I->>A: stop
  A-->>I: flow says: lock
  I-->>A: locked
  A-->>P: session ended
```

> [!IMPORTANT]
> An iPad can only lock itself while the Attraccess app is open. **To stop a session, people have to open the app again.** Otherwise the session keeps running, and may keep costing money.

> [!WARNING]
> So far the app was tested in Apple's simulator only, where the lock is simulated. The lock has **not been tested on a real iPad** yet: see [What is not tested](#what-is-not-tested). Try everything on one iPad before you rely on it.

## What you need

- An iPad with **iPadOS 17 or later**.
- The iPad has to be **supervised**. Supervision is Apple's mode for devices that belong to an organization. Switching it on normally **wipes the iPad**.
- A Mac with **Xcode**, and an Apple account to sign the app. The app is not in the App Store, and there is no signed download.
- An Attraccess server that supports iPads. An older one makes the app say so, and nothing is registered.

## 1. Build and install the app

1. Get the [source code of Attraccess](https://github.com/Attraccess/Attraccess) and go to the folder `apps/companion-ipad`.
2. Copy `Config/Signing.example.xcconfig` to `Config/Signing.xcconfig` and enter the ID of your Apple team.
3. Choose a **bundle ID**, the name iPadOS knows the app by. The default is `com.attraccess.companion.ipad`. If Apple does not let your team use it, set your own as `APP_BUNDLE_ID` in the same file.
4. Open `AttraccessCompanion.xcodeproj` in Xcode, choose your iPad and press **Run**.

Instead of building it, you can sign the unsigned app file (`.ipa`) with a tool of your choice. Every run of the workflow **Companion iPad App** on GitHub keeps one for a limited time.

> [!WARNING]
> **Signatures expire.** With a free Apple account this happens after 7 days, with a paid one when its profile runs out. The app then no longer opens. If that happens during a session, the session cannot be stopped until the app is installed again or somebody [forces the end](#force-the-end). Note the date and install the app again in time.

## 2. Supervise the iPad

With **Apple Configurator** on a Mac: connect the iPad, choose **Prepare** and switch on **Supervise devices**. Save everything you need from the iPad first. Many schools and companies supervise their iPads through a device management (MDM) already.

## 3. Allow the app to lock the iPad

iPadOS lets an app lock the iPad only if a configuration profile names it. Apple calls this **Autonomous Single App Mode**. Save this example as `attraccess.mobileconfig`, replace the two UUIDs (`uuidgen` in the Terminal makes one) and install it on the iPad, with your MDM or with Apple Configurator:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadIdentifier</key>
  <string>org.example.attraccess.ipad</string>
  <key>PayloadUUID</key>
  <string>11111111-1111-4111-8111-111111111111</string>
  <key>PayloadDisplayName</key>
  <string>Attraccess may lock this iPad</string>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>
      <string>com.apple.applicationaccess</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>org.example.attraccess.ipad.restrictions</string>
      <key>PayloadUUID</key>
      <string>22222222-2222-4222-8222-222222222222</string>
      <key>autonomousSingleAppModePermittedAppIDs</key>
      <array>
        <string>com.attraccess.companion.ipad</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
```

The ID in the list has to be **exactly** the bundle ID of the app you installed. If the app cannot lock the iPad, it shows its bundle ID, so that you can compare the two.

> [!WARNING]
> **You may need an MDM.** We could not check whether a profile that was installed with Apple Configurator alone is enough. If it is not, the iPad can only be locked with an MDM.

## 4. Set up the app

1. Open the app and set a **PIN** with at least 4 characters. It opens a locked iPad and the settings of the app. Keep it safe.
2. Enter the address of your Attraccess server and tap **Connect**. If iPadOS asks whether the app may find devices in the local network, allow it.
3. The app registers the iPad, then locks and unlocks it once as a check. If iPadOS refuses, the app says what to look at.
4. In Attraccess, the iPad appears under **Devices** → **All devices**. If you opened **Add device** → **Companion PC or iPad** before the setup, it also appears there. Open it and give it a name you recognize in the tab **Settings**. There you also set its [automatic sign-out](devices/companion.md#change-the-automatic-sign-out).

The app speaks German on an iPad set to German, and English on every other one. The app does not update itself: install new versions the same way.

## 5. Lock and unlock it with sessions

Open the flows of the machine and connect:

1. **Usage started** → **Control device**: the iPad, **Unlock**.
2. **Usage stopped** → **Control device**: the iPad, **Lock**, with **On failure** left on **Fail flow**.

> [!WARNING]
> Do not choose **Log and continue** for an iPad, as you would for a PC. The session would then end while the iPad is still open, and the next person could use it without a session.

To lock the iPad for the first time, choose **Lock** under **Test actions** on its page. For a machine for several people, see [Companion PCs](devices/companion.md#unlock-a-pc-for-a-session).

### The session keeps running until the iPad is locked

With an iPad in the flow that runs at the end, Attraccess ends a session only after the iPad has **confirmed** that it is locked. If it does not:

- The session keeps running, however often somebody tries. The web app and the readers say: **Open the Attraccess app on the iPad, then try again.**
- The same goes for the automatic stop, for example when the time is up or a booking ends. Attraccess tries again every minute. The session **keeps running and may keep costing money** until somebody opens the app.
- The setting [**When a device keeps a session from ending**](resources/maintenance.md#when-a-session-cannot-be-ended) is fixed on **Keep the session running**. Your own choice is kept and applies again when no flow locks an iPad any more.

> [!NOTE]
> This applies to the whole machine: if the power switch in the same flow does not react, the session keeps running, too, instead of ending on the second try.

### Force the end

Introducers, maintainers and people with **Update Resources** can use **Force end**. The session ends at once. If the app is not open, the iPad stays open until somebody opens it; it locks then. If the flow stopped at another device before it reached the iPad, the iPad locks too, even behind a condition.

## What people see

**While the iPad is locked**, it shows the machine in Attraccess. People sign in there and start their session. If flows of several machines control the iPad, they choose the machine from a list. After 30 seconds without input they are signed out again. Without a connection the iPad stays locked and says so.

**While it is unlocked**, people can use all apps. When they open the Attraccess app again, it shows the page of the machine, where they stop the session.

Signing in with a **passkey** is not possible inside the app: the button does not appear. An external login page (SSO) may not work either, so try it with your provider. A user name and password work, and so does a card at a reader.

### Open the iPad with the PIN

Tap the lock at the bottom right, enter the PIN and choose **Open this iPad**. This works without a connection, too. The iPad then ignores Attraccess until you choose **Hand back to the server**. Until then, sessions that lock this iPad cannot be stopped and may keep costing money. After a wrong PIN, the app makes you wait, up to 30 seconds.

## What flows can use

| State      | Value                                       |
| ---------- | ------------------------------------------- |
| **Locked** | Yes or no: what the iPad has confirmed last |

| Action     | What it does                                                      |
| ---------- | ----------------------------------------------------------------- |
| **Lock**   | Locks the iPad on the page of the machine. Done when it confirmed |
| **Unlock** | Opens it. Done when it confirmed                                  |

Outside the start and end of a session, Attraccess remembers an action for an iPad whose app is closed, and carries it out when the app opens. USB devices, the app in the foreground and idle time are not reported.

## When something does not work

| What you see                                                          | Reason and help                                                                                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The iPad is **App not open**                                          | The Attraccess app is not in front. This is normal while somebody uses the iPad                                                                                                             |
| **The app cannot lock this iPad**                                     | It is not supervised, or the profile is missing or names another bundle ID. Correct it, then choose **Check again**. After the setup, this is **Check the lock** in the settings of the app |
| The page of the iPad warns that it cannot lock                        | The same. Sessions cannot end by themselves until this is solved                                                                                                                            |
| **This Attraccess server does not support iPads**                     | Update Attraccess                                                                                                                                                                           |
| **The iPad was opened with the PIN**, and a session cannot be stopped | Open the settings of the app with the PIN and choose **Hand back to the server**. Then stop the session again                                                                               |
| The app does not open any more                                        | Its signature has expired: install it again                                                                                                                                                 |
| **This iPad is no longer registered**                                 | It was deleted in Attraccess. Set it up again with the PIN, and choose the new device in the flows                                                                                          |

## What is not tested

We had no supervised iPad. These points are open, and we are glad about reports:

- whether the profile works without an MDM, and with an app you signed yourself
- locking, unlocking and the refusal on a real iPad
- what happens to the lock after a restart, a crash or an update of the app. Unlock the iPad before you install a new version
- what the power button and messages of iPadOS do while the iPad is locked
