# Attractap Lite LED Guide

<!-- llms-description: How to use the Attractap Lite without a screen, and what every colour and movement of its light ring means. -->

The Attractap Lite has no screen. It answers with its ring of lights and a beep. This page shows how to use it and what each light means.

## Use the reader

| You want to                     | Do this                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Start the machine**           | Hold up your card **briefly** and take it away.                                                                 |
| **Stop the machine**            | Hold your card against the reader until it **beeps and flashes yellow** (about 1.5 seconds). Then take it away. |
| **Unlock a door**               | Hold up your card briefly.                                                                                      |
| **Lock a door**                 | Hold your card there until the beep and the yellow flash, then take it away.                                    |
| **Open a door for access only** | Hold up your card, briefly or longer.                                                                           |

Something happens only when you **take the card away**. Green means that it worked, red that it did not.

> [!NOTE]
> On a machine for one person at a time, holding the card longer can also end the session of **somebody else**, if you are a resource manager, introducer or maintainer of the machine or supervise that session. On a shared machine you only end your own.

## Every day

| Light                                                                       | What it means                                                                                                                       |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| ![Ring with green parts that breathe](../../_media/attractap/led-ready.svg) | **Green, breathing:** ready. Hold up your card.                                                                                     |
| ![Light blue dot that runs fast](../../_media/attractap/led-card.svg)       | **Light blue dot, fast:** your card is being checked.                                                                               |
| ![Whole ring yellow, flashing](../../_media/attractap/led-hold.svg)         | **Yellow flash and a beep:** you have held the card long enough. Take it away to stop or lock.                                      |
| ![Whole ring green](../../_media/attractap/led-ok.svg)                      | **Green flash and a beep:** done.                                                                                                   |
| ![Whole ring red, flashing](../../_media/attractap/led-error.svg)           | **Three red flashes and an error tone:** that did not work. The card is unknown, you need an introduction, or the machine is taken. |

## When a plugin has a question

Some plugins, for example [reservations](plugins/reservations/overview.md), want to ask something before the start. The Lite cannot show a question, so it does this:

| Light                                                                 | What it means                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| ![Amber ring that empties](../../_media/attractap/led-again.svg)      | **Amber ring that empties, one beep:** hold up the **same card** again before the ring is empty. Then the machine starts. |
| ![Half of the ring amber](../../_media/attractap/led-refused.svg)     | **Half ring in amber, then red:** the start was refused, for example because somebody has a reservation.                  |
| ![Whole ring amber, blinking](../../_media/attractap/led-warning.svg) | **Amber blinking, one beep:** the machine has started, but there is something to note. Look in Attraccess.                |

Administrators choose what happens under [Readers without a screen](attractap/reader-ui.md#readers-without-a-screen).

## During setup and when something is wrong

| Light                                                                                 | What it means                                                                                                | What to do                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ![Blue dot with a tail that runs around](../../_media/attractap/led-starting.svg)     | **Blue dot that runs around:** starting or connecting                                                        | Wait. If it goes on for minutes, check the network cable and the server.                                                                                                       |
| ![Three dots in red and orange](../../_media/attractap/led-setup.svg)                 | **Three dots in red and orange:** not set up yet                                                             | [Set up the reader](attractap/setup.md)                                                                                                                                        |
| ![Whole ring blue, pulsing twice](../../_media/attractap/led-bluetooth.svg)           | **Blue, two pulses again and again:** Bluetooth setup is open. Steady blue: a browser is connected.          | [Set it up over Bluetooth](attractap/setup.md#set-up-over-bluetooth)                                                                                                           |
| ![Eight coloured parts, one of them blinking](../../_media/attractap/led-pairing.svg) | **Eight colours, one of them blinks:** waiting for approval                                                  | [Compare the colours and approve](attractap/pairing.md#lite-readers-led-pattern)                                                                                               |
| ![Whole ring white, breathing](../../_media/attractap/led-pairing-wait.svg)           | **White, breathing:** the colours for pairing are on their way                                               | Wait a moment.                                                                                                                                                                 |
| ![Whole ring orange, blinking](../../_media/attractap/led-no-resources.svg)           | **Orange, whole ring blinks:** no machine or door assigned                                                   | [Assign one](attractap/setup.md#step-3-assign-resources-to-the-reader)                                                                                                         |
| ![Blue and white lights in turn](../../_media/attractap/led-update.svg)               | **Blue and white, still:** the reader is updating                                                            | **Don't unplug it.** Wait until it is green again.                                                                                                                             |
| ![Whole ring red, flashing](../../_media/attractap/led-error.svg)                     | **Red blinks without a card, 1 to 5 times, then a pause:** the reader does not connect, or a part is missing | Count the blinks and look them up in the [connection help](attractap/connection-help.md#blink-counts-of-the-lite). On a reader that is not paired yet, two blue pulses follow. |

Too bright? Change **LED Brightness** in the [settings of the reader](attractap/setup.md#change-the-settings-later).
