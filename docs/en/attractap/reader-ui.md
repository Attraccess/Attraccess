# Reader Display

<!-- llms-description: What plugins show and ask on Attractap reader screens, what readers without a screen do instead, the related settings, alerts and the reader's clock. -->

Plugins can use the screen of a reader: they show notes, ask questions and add buttons. The [Reservations](plugins/reservations/overview.md) plugin, for example, shows who has booked a machine and lets people book at the reader. This page is for the people who set up readers.

![A machine on the reader: "Then reserved by Anna" on the card and a Reserve tile come from a plugin](../../_media/attractap/en/resource-page.webp)

## What members see

```mermaid
flowchart TD
  accTitle: What a plugin can do when somebody starts a machine
  tap[Somebody taps Start] --> ask{Plugin checks}
  ask -- All fine --> run[Machine starts]
  ask -- Has a question --> question[Reader asks: start anyway?]
  question -- Start --> run
  question -- Cancel or no answer --> stay[Nothing happens]
  ask -- Not allowed --> refuse[Reader shows the reason]
```

- **Notes** next to a machine, for example "Reserved 14:00–16:00". If the machine is in use or in maintenance, that is shown instead.
- **Buttons and pages**, for example for [reserving](attractap/using-the-reader.md#reserve-a-machine), while somebody is signed in.
- **Questions before the start.** Without an answer nothing starts.
- **Questions after the end**, for example whether the machine is clean. The session is already over then. Without an answer within 15 seconds the plugin takes its own default.

While nobody is signed in, plugin notes never show names or anything personal. The web app asks the same questions before a start.

## Readers without a screen

A Lite cannot show a question. For each machine you decide what happens instead:

1. Open the machine in Attraccess and there **Settings** > **Attractap display**.
2. Choose under **Attractaps without a screen**:

| Setting                            | What happens                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Plugin default** (set at first)  | The plugin decides. If it has no preference, the start is blocked.                                                   |
| **Block the start**                | The machine does not start.                                                                                          |
| **Confirm with a second card tap** | The same person holds up the card a second time to start. Another card cancels. Only on a Lite.                      |
| **Start with a warning**           | The machine starts without a question. The Lite [blinks amber](attractap/led-guide.md#when-a-plugin-has-a-question). |

3. Click **Save**.

Readers with a screen always ask; this setting does not apply to them.

## Admin settings

**For one machine** (**Settings** > **Attractap display** of the machine):

![The reader display settings of a machine](../../_media/app/en/attractap-resource-display.webp)

- **Show widgets on Attractaps:** whether this plugin may show notes and buttons for the machine.
- **If the plugin's check fails:** what happens if the plugin does not answer. **Block the start** is recommended. With **Allow the start** people can use the machine, but nobody checks reservations, for example.

**For one reader** (**⋮** > **Edit** > **Attractap display** in the list of readers):

![The Reader display tab of a reader](../../_media/app/en/attractap-reader-display.webp)

- **Show plugin widgets on this Attractap** works at once. Notes only appear if both switches are on, this one and the one of the machine.
- The list below shows what plugins show here right now. **Not shown** comes with the reason.

## Alerts

If something is wrong, you see it under **Attractap display alerts** at the bottom of **Settings** > **Plugins**, and in the **Attractap display** tab of the reader concerned.

| Alert                          | What it means                                                                                                  | What to do                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Plugin check keeps failing** | The plugin does not answer, and is not asked for a while. The setting **If the plugin's check fails** applies. | It is asked again after a minute; **Clear** does so at once. If it keeps failing, switch off the plugin.     |
| **Plugin failed to load**      | The plugin is not running. **Machines start without its checks and questions.**                                | Look at its error on the plugins page and install it again.                                                  |
| **Attractap keeps crashing**   | Plugin notes are paused on this reader. For questions the setting **Attractaps without a screen** applies.     | They come back after 30 minutes without a crash, or at once with **Clear**. If it goes on, report the crash. |

Clearing an alert about a plugin needs the permission to manage plugins, one about a reader **Update Resources**. The [audit log](settings/audit-log.md) records alerts, changed settings and the decisions of plugins.

## Time and time zone

The reader shows the time in 24-hour format, in the time zone of your **server**, just like emails and reservations. If it is wrong, set `TZ` in the [environment variables](installation/environment-variables.md) of the server. Summer time changes by itself. After a restart the clock appears as soon as the reader is connected.

## Language

After signing in, the reader uses the language of the person. Before that it uses the default language of your installation.

Developers: [Reader UI and start hooks](plugins/developing-plugins.md#reader-ui-and-start-hooks).
