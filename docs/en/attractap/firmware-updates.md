# Firmware Updates

<!-- llms-description: Attractap readers update themselves from your Attraccess server: how it works, how to check the version and what to do when an update hangs. -->

The firmware is the software inside a reader. You don't have to update it yourself: **when you update Attraccess, the readers follow on their own.**

```mermaid
flowchart LR
  accTitle: How a reader gets its update
  a[You update Attraccess] --> b[Reader connects to the server]
  b --> c{Same version?}
  c -- No --> d[Reader loads the new one and restarts]
```

During the update nobody can sign in at the reader for a moment. A Lite shows [blue and white lights](attractap/led-guide.md).

> [!WARNING]
> Don't unplug a reader while it is updating.

## Check the version

Open **Devices** > **Attractap (RFID terminal)**. Every reader shows its version:

![The list of readers; one of them still shows an old and a new version](../../_media/app/en/attractap-readers.webp)

- **One version:** the reader is up to date.
- **Two versions with an arrow, highlighted:** the reader still has the left one and loads the right one the next time it connects.

There is no button for updating a single reader, and you cannot upload a firmware file. Server and readers always belong together.

> [!TIP]
> To try a new version first, connect a spare reader to a test installation of Attraccess.

## Troubleshooting

| Problem                                                                       | Solution                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A reader keeps showing two versions                                           | Check that it is switched on and connected. It only gets the update while it is online. If the connection breaks off, it tries again the next time.                                    |
| A reader says **Update failed**                                               | It restarts on its own and tries again. If this keeps happening, check its network connection.                                                                                         |
| A reader stays dark or silent after the update                                | Wait a few minutes, then unplug it and plug it in again. If that does not help, [install the firmware over USB](attractap/setup.md#step-1-give-the-reader-its-pin-network-and-server). |
| A reader does not update after you updated Attraccess from a very old version | It may have to be [paired again](attractap/pairing.md#after-the-upgrade-every-reader-pairs-again) first.                                                                               |
