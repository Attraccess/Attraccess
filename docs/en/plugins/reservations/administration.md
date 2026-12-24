# Administering Reservations

<!-- llms-description: How managers and administrators switch reservations on for a machine, set the rules, opening hours, time zone and email texts. -->

> [!NOTE]
> Only available when the **Reservations** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

Reservations are switched on for each machine separately, and each machine has its own rules. Start with the one machine people queue for.

## Installing the plugin

1. Get a licence with the module `reservations` and add it under **Settings → General → License keys** (see [License missing](plugins/installing-plugins.md#license-missing)).
2. Install the plugin **Reservations** from the [marketplace](plugins/installing-plugins.md#install-from-the-marketplace).
3. Check the [time zone](#timezone) of the server.
4. For emails, set up the [email server](setup/smtp-email.md).

If the licence is missing, bookings are not enforced: everybody can start the machines as if there were none.

Booking at an Attractap Touch needs firmware 2.23.0 or newer.

## Enabling reservations for a resource

1. Open the settings of the resource and go to the group **Reservations**.
2. Under **Booking**, switch on **Enable reservations for this resource**.
3. Decide under **Who can book** who may do so.
4. Select **Save**. Each entry of the group is saved on its own.

![The group Reservations in the settings of a resource with its five entries](../../../_media/app/en/reservations-settings.webp)

You need the permission **Update Resources**. The presets suit most machines; these are the settings you may want to change:

| Entry                  | Setting                                                    | Preset                              | Good to know                                        |
| ---------------------- | ---------------------------------------------------------- | ----------------------------------- | --------------------------------------------------- |
| **Booking**            | **Who can book**                                           | Everyone who can start the resource | Or managers only, or any signed-in user             |
|                        | **Bookings need approval by a manager**                    | Off                                 | Applies to managers' own bookings too               |
|                        | **Require check-in**                                       | On                                  | Off: a booking nobody uses stays until its end      |
| **Booking rules**      | **Time step**                                              | 15 min                              | Start and duration follow this grid                 |
|                        | **Minimum duration** / **Maximum duration**                | 15 min / 4 h                        |                                                     |
|                        | **Book at most this many days ahead**                      | 30                                  | Up to 730                                           |
|                        | **Latest booking before start**                            | 0                                   | 0: until the last minute                            |
| **Limits and buffers** | **Buffer before** / **after a booking**                    | 0                                   | Time for cleaning or cooling down                   |
|                        | **Active bookings per user**                               | 3                                   | 0: no limit                                         |
| **Check-in**           | **Check-in grace period**                                  | 15 min                              | After that an unused booking is released            |
|                        | **Early check-in window**                                  | 15 min                              | How early you may start                             |
|                        | **Ask to confirm starting this long before a reservation** | 60 min                              | Others are asked before they start. 0: never        |
|                        | **Handover reminder before a reservation**                 | 15 min                              | Reminds the person at the machine to finish. 0: off |
| **Bookable hours**     | Hours per weekday                                          | None                                | See [below](#bookable-hours)                        |

Changes apply to new bookings. The settings under **Check-in** also apply to existing ones.

### Bookable hours

- No hours at all: the machine can be booked around the clock.
- As soon as one weekday has hours, weekdays without hours are closed for bookings.
- A booking, including its buffers, has to fit into **one** range. With 08:00–12:00 and 12:00–16:00, nobody can book from 11:00 to 13:00. Enter 08:00–16:00 instead.
- For bookings past midnight, let one day end at 24:00 and the next one start at 00:00.
- You can add up to 8 ranges per day.

These hours only limit bookings. Without a booking the machine can still be started at any time.

### Who manages bookings

Everybody with the permission **Update Resources**, and the maintainers and introducers of the machine. They see all bookings, [approve](plugins/reservations/using-reservations.md#approval) them, and can change, cancel or end them.

### Disabling reservations

> [!WARNING]
> If you switch reservations off, all future bookings of the machine are cancelled and the people are told. Attraccess shows how many there are and asks first.

A running booking stays, but no longer keeps anybody from starting.

If you reduce the number of people who can use a machine at the same time, the newest bookings that no longer fit are cancelled as well.

## Maintenance and problems

A maintenance does not cancel bookings. Everybody whose booking is affected gets one message with all affected bookings; you decide whether to cancel them. The same goes if a machine reports a problem and somebody has booked it within the next 24 hours.

## Timezone

Bookings follow the clock of the server. Set `TZ` in the `.env` of the server, for example `TZ=Europe/Berlin`, and restart. Without it, the Docker image uses UTC, and all times are one or two hours off in Central Europe.

## Notification categories

Everybody can switch messages on and off in their notification preferences, separately for app, phone and email: my bookings, approvals, reminders, availability, handover and overrides.

## Email templates

1. Open **Settings → Email → Templates**. The emails of the plugin are marked "Plugin: reservations".
2. Open one and change subject and text. **Variables** shows what you can insert, **Translations** holds the German and English texts.

An update of the plugin never overwrites your templates. To get its newer texts, use **Reset to default**.

## If the plugin does not answer

If the plugin cannot check a booking, for example because of an error, the machine does **not** start: the message is "Temporarily unavailable".

To let people start in that case, open the settings of the resource, go to **Attractap display** and set **If the plugin's check fails** to **Allow the start**. Starts are then possible even if somebody else has booked.

## Audit log

Bookings, decisions, no-shows, changed settings and starts despite a booking are recorded in the [audit log](settings/audit-log.md).

## Single-instance operation

> [!WARNING]
> Run only **one** Attraccess server with this plugin. With two, reminders and check-ins go wrong.

If the server is off when a booking starts, the message that somebody is still using the machine may be missing. A restart does not lose any bookings.
