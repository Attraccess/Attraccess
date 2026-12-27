# Attraccess Companion for iPad

A native iPadOS app (Swift, SwiftUI, `WKWebView`, no third-party code) that shows the kiosk pages of Attraccess and
locks and unlocks its iPad through Autonomous Single App Mode. It speaks the WebSocket protocol of `apps/companion`,
as platform `ipados`. How to supervise an iPad, allow the lock and use the app is in the user guide:
[docs/en/devices/companion-ipad.md](../../docs/en/devices/companion-ipad.md).

The app is not part of the Nx workspace: it needs a Mac with Xcode 26 or later and its iOS platform.

## Build and test

No Apple account or signing identity is needed for any of these:

```bash
cd apps/companion-ipad
./xcode.sh build                       # for the simulator
xcrun simctl create "Companion iPad" "iPad (A16)"   # once; prints the ID
./xcode.sh test <simulator name or ID>
./xcode.sh ipa                         # build/ipa/AttraccessCompanion-unsigned.ipa
```

To try the app, start a server with `pnpm serve` in the repository root, open `AttraccessCompanion.xcodeproj` in Xcode,
run it in an iPad simulator and enter the address of the frontend, for example `localhost:4200`.

The simulator has no Autonomous Single App Mode, so builds for it (and only those) use a lock that always works. Launch
arguments change what it does. The camera is simulated too, with made-up pictures:

| Argument                 | The simulated iPadOS                            |
| ------------------------ | ----------------------------------------------- |
| `-SimulatedLock refuse`  | refuses to lock, like an iPad without a profile |
| `-SimulatedLock silent`  | never answers                                   |
| `-SimulatedCamera deny`  | says no when the app asks for the camera        |
| `-SimulatedCamera none`  | has no camera                                   |
| `-SimulatedCamera front` | has only a front camera                         |
| `-SimulatedCamera inUse` | uses the cameras for something else             |
| `-SimulatedCamera slow`  | takes no photo in time                          |
| `-AppleLanguages "(de)"` | shows the app in German                         |

**A green simulator says nothing about the real lock or the real cameras.** What has not been checked on an iPad is listed at the end of the
user guide.

## Sign it for your iPad

Copy `Config/Signing.example.xcconfig` to `Config/Signing.xcconfig`, which Git ignores, and enter your team. Set your own
`APP_BUNDLE_ID` there when Apple does not let your team register the default one. The profile on the iPad has to name
exactly that ID. Never commit a team ID, a signing identity or a provisioning profile.

## How it works

| File (`AttraccessCompanion/Core`)          | What it does                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `Companion.swift`                          | The state of the app: setup, locked, unlocked, opened with the PIN                                                      |
| `CompanionConnection`, `CompanionSocket`   | One connection to the server while the app is in front, with retries                                                    |
| `Messages.swift`                           | The messages of the protocol                                                                                            |
| `IpadLock.swift`, `SingleAppMode.swift`    | The lock behind a protocol, so that tests can let it succeed, refuse or stay silent                                     |
| `ServerCheck.swift`                        | Asks `/api/info` whether the server knows iPads, before the app registers                                               |
| `SecretStore.swift`, `Pin.swift`           | ID, token and PIN hash in the Keychain of this device; growing delays after a wrong PIN                                 |
| `PinAudit.swift`, `PinJournal.swift`       | What people do with the PIN, for the audit log: kept in files until the server has it, and the photos after a wrong PIN |
| `PinCamera.swift`, `SystemPinCamera.swift` | The cameras behind a protocol, with a made-up one for tests and the simulator                                           |

Rules worth knowing before a change:

- **Every lock and unlock is answered** with its `commandId` and `locked`, `unlocked` or `refused`. The server ends a
  session only after `locked`, so the app must never report a lock that iPadOS did not confirm.
- After a refused command the app goes back to what the server had asked for before.
- The connection is closed when the app leaves the foreground. The server does not rely on that and waits for answers
  for a limited time only.
- An event with the PIN is written to a file before anything else happens. Neither the camera nor the server may ever hold
  up the PIN screen.
- Nothing about the PIN itself goes into an event: not its length, not its hash.
- iPadOS asks for the camera only while the iPad is not locked.
- The token is never logged.
