# Reservations

<!-- llms-description: The Reservations plugin lets members book a machine for a time window: how a booking runs, what you need and where it appears. -->

> [!NOTE]
> Only available when the **Reservations** plugin is installed. See [Installing Plugins](plugins/installing-plugins.md).

With this plugin members book a machine for a certain time, on the web or at the reader. While a booking runs, nobody else can start the machine.

It is worth it for machines that are often taken: nobody comes for nothing. For machines that are usually free, leave it out. Every booking also blocks the machine for others, even if the person comes late.

![The calendar of the week with a row for each machine and its bookings](../../../_media/app/en/reservations-calendar.webp)

## The life of a booking

```mermaid
flowchart TD
  accTitle: The life of a booking
  book[You choose a time] --> approval{Approval needed?}
  approval -- Yes --> waiting[Waiting for approval]
  waiting -- Manager approves --> confirmed[Confirmed]
  approval -- No --> confirmed
  confirmed --> coming[Two days before: Are you still coming?]
  coming --> start[You start the machine: checked in]
  coming -- Nobody starts it --> released[Released for others]
  start --> done[Completed]
```

If you don't answer the question two days before, the booking simply stays.

## What it does and doesn't do

- It **never ends or takes over** a running session. It only acts when somebody wants to start.
- It is off for every machine until a manager [switches it on](plugins/reservations/administration.md#enabling-reservations-for-a-resource).
- A booking does not allow you to use a machine. You still need the [introduction](resources/introductions.md).

## Where you find it

| Where                           | What                                                         |
| ------------------------------- | ------------------------------------------------------------ |
| The page of a machine           | **This week**: book, your bookings, who is next              |
| **Reservations** in the sidebar | The calendar; managers also find **To approve** here         |
| Your dashboard                  | The tile **Upcoming reservations**, which you add yourself   |
| Attractap reader with a display | When the machine is reserved; on the Touch you can also book |
| Your account page               | **Calendar feeds (iCal)** for your own calendar app          |

## What you need

- A paid licence with the module `reservations`. The free community licence does not include it (see [License missing](plugins/installing-plugins.md#license-missing)). You can add the key next to your community key. Licences: [contact@attraccess.com](mailto:contact@attraccess.com).
- Attraccess 2.1 or newer.
- For emails: a working [email server](setup/smtp-email.md). Without it, messages in the app and on the phone still work.

## Read on

- **Members:** [Using Reservations](plugins/reservations/using-reservations.md)
- **Administrators:** [Administering Reservations](plugins/reservations/administration.md)
- **Developers:** [Reservations API](plugins/reservations/api.md)
